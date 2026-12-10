using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.Domain;
using NHibernate.Linq;
using Wolverine;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Boards.LiveBlocks;

public sealed record GetBlockDocuments(Guid[] ItemIds);
public sealed record BlockDocument(Guid ItemId, Guid Generation, long Sequence, long LastSavedSequence);
public sealed record BlockDocuments(IReadOnlyList<BlockDocument> Documents);
public sealed record GetBoardItemBlockDocument(Guid ItemId);
public sealed record BoardItemBlockDocument(string? Document, string? SchemaJson);
public sealed record MarkBoardItemSaved(Guid ItemId, Guid Generation, long Sequence);
public sealed record DropBoardItemDocument(Guid ItemId, Guid Generation);

public sealed class BoardItemLiveWritesHandler(ISession session)
{
    public async Task<BlockDocuments> Handle(GetBlockDocuments query, CancellationToken ct)
        => new((await session.Query<BoardItemCollaboration>().Where(x => Uuids.In(x.ItemId, query.ItemIds))
            .Select(x => new { x.ItemId, x.Generation, x.Sequence, x.LastSavedSequence }).ToListAsync(ct))
            .Select(x => new BlockDocument(x.ItemId, x.Generation, x.Sequence, x.LastSavedSequence)).ToArray());

    public async Task<BoardItemBlockDocument> Handle(GetBoardItemBlockDocument query, CancellationToken ct)
        => new(await session.GetAsync<BoardItem>(query.ItemId, ct) is { IsDeleted: false } item && JsonNode.Parse(item.PropsJson)?["block"] is JsonObject block
                ? BoardProps.BlockDocument(block)
                : null,
            (await session.GetAsync<BoardItemCollaboration>(query.ItemId, ct))?.SchemaJson);

    public async Task Handle(MarkBoardItemSaved command, CancellationToken ct)
    {
        if (await session.GetAsync<BoardItemCollaboration>(command.ItemId, ct) is { } state && state.Generation == command.Generation)
        {
            state.LastSavedSequence = Math.Max(state.LastSavedSequence, Math.Min(command.Sequence, state.Sequence));
        }
    }

    public async Task Handle(DropBoardItemDocument command, CancellationToken ct)
    {
        if (await session.GetAsync<BoardItemCollaboration>(command.ItemId, ct) is { } state && state.Generation == command.Generation)
        {
            await session.DeleteAsync(state, ct);
        }
    }
}

/// <summary>
/// A batch that writes the props.block of a block someone is editing (the board's Zpět, MCP, an older editor) writes into its live
/// document instead of ending it (F2, analysis § 2.3), as LivePageWrites does a page's: the document gate first, then the people's
/// unsaved typing propagated as theirs, then the batch, then its block as one update of the document. When that update cannot be
/// made, the document ends as a batch beside it would end it (its editors rejoin from the new block).
/// </summary>
public sealed class BoardItemLiveWrites(LiveDocumentWriter writer, IMessageBus bus, BoardItemPropagation propagation, DocumentAccessCoordinator documents,
    ICurrentActor actor, IRequestChannel channel, IServiceProvider services, ILogger<BoardItemLiveWrites> log)
{
    public async Task<T> RunAsync<T>(IReadOnlyList<BoardChange>? changes, Func<Task<T>> write, CancellationToken ct)
    {
        // A block the batch also deletes is not held: its document ends with it, and its editors are told after the commit, which
        // takes the document's gate (BoardItemDocuments.SettleAsync).
        var blocks = (changes ?? []).Where(change => change is { Type: "set", ItemId: not null, Props: { } props } && props.ContainsKey("block"))
            .Select(change => change.ItemId!.Value)
            .Except((changes ?? []).Where(change => change is { Type: "delete", ItemId: not null }).Select(change => change.ItemId!.Value))
            .Distinct().ToArray();
        if (blocks.Length == 0 || BoardItemLiveWriteScope.Current is not null || services.GetService<ILiveWriteAuthority>() is not { } authority)
        {
            return await write();
        }
        // Live: someone is in it or it holds typing not yet in the block; any other document the batch simply ends.
        var live = (await bus.InvokeAsync<BlockDocuments>(new GetBlockDocuments(blocks), ct)).Documents
            .Where(document => document.Sequence > document.LastSavedSequence
                || writer.HasPeers(new BoardItemDocumentId(document.ItemId, document.Generation).ToString()))
            .Select(document => new BoardItemDocumentId(document.ItemId, document.Generation))
            .OrderBy(id => id.ItemId)
            .ToArray();
        if (live.Length == 0)
        {
            return await write();
        }
        var holds = new List<(BoardItemDocumentId Id, LiveDocumentHold Hold)>();
        var ended = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var id in live)
            {
                try
                {
                    if (await writer.HoldAsync(id.ToString(), ct) is { } hold)
                    {
                        holds.Add((id, hold));
                    }
                }
                catch (ApiException error) when (error.Code == CollaborationErrors.SupersededCode)
                {
                    // ended meanwhile: the batch ends nothing more
                }
            }
            foreach (var (id, hold) in holds)
            {
                await propagation.PropagateHeldAsync(hold, id, authority, ct);
            }
            T result;
            using (BoardItemLiveWriteScope.Use(holds.Select(held => held.Id).ToHashSet()))
            {
                result = await write();
            }
            var author = new CollabUser(actor.Claimed().Id.ToString(), "");
            var current = channel.Current;
            foreach (var (id, hold) in holds)
            {
                if (!await AppendAsync(id, hold, author, new UpdateOrigin(current.Code, current.ApiTokenId, current.ConversationId), authority, ct))
                {
                    ended.Add(id.ToString());
                }
            }
            return result;
        }
        finally
        {
            foreach (var (_, hold) in holds)
            {
                await hold.DisposeAsync();
            }
            // Its editors are told once the gates are released: the refresh takes each document's gate.
            if (ended.Count > 0)
            {
                await documents.RefreshDocumentsAsync(ended.Contains, CancellationToken.None);
            }
        }
    }

    /// <summary>After the batch's commit: its block as one update of the held document; false when the document ended instead.</summary>
    private async Task<bool> AppendAsync(BoardItemDocumentId id, LiveDocumentHold hold, CollabUser author, UpdateOrigin origin, ILiveWriteAuthority authority,
        CancellationToken ct)
    {
        try
        {
            var block = await bus.InvokeAsync<BoardItemBlockDocument>(new GetBoardItemBlockDocument(id.ItemId), ct);
            using var document = JsonDocument.Parse(block.Document ?? throw new InvalidOperationException("The block went with the batch."));
            // A document nobody joined since it was loaded knows its schema from its row only.
            var schema = hold.Schema ?? CollaborationSchema.Deserialize(block.SchemaJson) ?? throw new InvalidOperationException("The document has no schema.");
            var update = await authority.WriteAsync(schema, hold.Snapshot, hold.Updates, document.RootElement, hold.Sequence + 1, ct);
            var sequence = await hold.AppendAsync(author, update, origin, ct);
            await bus.InvokeAsync(new MarkBoardItemSaved(id.ItemId, id.Generation, sequence), ct);
            return true;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            log.LogWarning(error, "A batch's block could not be written into the live document of board block {ItemId}; the document ends", id.ItemId);
            await bus.InvokeAsync(new DropBoardItemDocument(id.ItemId, id.Generation), ct);
            return false;
        }
    }
}

/// <summary>The documents a live write holds: the batch it runs keeps them (<see cref="BoardItemDocuments.SettleAsync"/>).</summary>
public sealed class BoardItemLiveWriteScope
{
    private static readonly AsyncLocal<BoardItemLiveWriteScope?> s_current = new();
    private readonly IReadOnlySet<BoardItemDocumentId> m_held;

    private BoardItemLiveWriteScope(IReadOnlySet<BoardItemDocumentId> held)
    {
        m_held = held;
    }

    public static BoardItemLiveWriteScope? Current => s_current.Value;

    public bool Holds(BoardItemDocumentId id) => m_held.Contains(id);

    public static IDisposable Use(IReadOnlySet<BoardItemDocumentId> held)
    {
        var previous = s_current.Value;
        s_current.Value = new BoardItemLiveWriteScope(held);
        return new Restore(previous);
    }

    private sealed class Restore(BoardItemLiveWriteScope? previous) : IDisposable
    {
        public void Dispose() => s_current.Value = previous;
    }
}
