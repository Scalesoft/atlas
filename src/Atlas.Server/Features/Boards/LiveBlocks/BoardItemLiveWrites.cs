using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.Domain;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Features.Boards.LiveBlocks.Queries;
using Atlas.Server.Platform.Objects;
using NHibernate.Linq;
using Wolverine;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Boards.LiveBlocks;

/// <param name="Block">The item's props.block as the board holds it now (JSON).</param>
public sealed record BlockDocument(Guid ItemId, Guid Generation, long Sequence, long LastSavedSequence, string? Block);
public sealed record BlockDocuments(IReadOnlyList<BlockDocument> Documents);
public sealed record BoardItemBlocks(IReadOnlyDictionary<Guid, string> Blocks);
public sealed record BoardItemBlockDocument(string? Document, string? SchemaJson);

public sealed class BoardItemLiveWritesHandler(ISession session, ICurrentActor actor, BoardObjectType boards)
{
    /// <summary>
    /// None for a batch the actor may not make on the board (its own refusal follows, having taken nothing: no gate, no propagation),
    /// for an operation the board already has (a replay writes nothing) and for items of another board; the documents of the board's
    /// own blocks otherwise.
    /// </summary>
    public async Task<BlockDocuments> Handle(GetBlockDocuments query, CancellationToken ct)
    {
        if (query.OperationId is { } operation
            && await session.Query<BoardOperation>().AnyAsync(x => x.BoardId == query.BoardId && x.OperationId == operation, ct))
        {
            return new BlockDocuments([]);
        }
        if (await boards.AuthorizeAsync(new ObjectActor(await actor.RequireAsync(ct)), query.BoardId, ct) != ObjectAccess.Write)
        {
            return new BlockDocuments([]);
        }
        var items = (await session.Query<BoardItem>()
                .Where(x => x.BoardId == query.BoardId && !x.IsDeleted && Uuids.In(x.Id, query.ItemIds))
                .Select(x => new { x.Id, x.PropsJson }).ToListAsync(ct))
            .ToDictionary(x => x.Id, x => JsonNode.Parse(x.PropsJson)?["block"]?.ToJsonString());
        var ids = items.Keys.ToArray();
        return new BlockDocuments((await session.Query<BoardItemCollaboration>().Where(x => Uuids.In(x.ItemId, ids))
                .Select(x => new { x.ItemId, x.Generation, x.Sequence, x.LastSavedSequence }).ToListAsync(ct))
            .Select(x => new BlockDocument(x.ItemId, x.Generation, x.Sequence, x.LastSavedSequence, items[x.ItemId])).ToArray());
    }

    public async Task<BoardItemBlocks> Handle(GetBoardItemBlocks query, CancellationToken ct)
        => new((await session.Query<BoardItem>().Where(x => Uuids.In(x.Id, query.ItemIds)).Select(x => new { x.Id, x.PropsJson }).ToListAsync(ct))
            .Select(x => (x.Id, Block: JsonNode.Parse(x.PropsJson)?["block"]?.ToJsonString()))
            .Where(x => x.Block is not null)
            .ToDictionary(x => x.Id, x => x.Block!));

    /// <summary>The item's live document content as the board holds it now: a block's node, or a text's Markdown read as the editor's (F3).</summary>
    public async Task<BoardItemBlockDocument> Handle(GetBoardItemBlockDocument query, CancellationToken ct)
    {
        var item = await session.GetAsync<BoardItem>(query.ItemId, ct);
        var document = item is not { IsDeleted: false } ? null
            : JsonNode.Parse(item.PropsJson)?["block"] is JsonObject block ? BoardProps.BlockDocument(block)
            : BoardItemText.IsLive(item.Kind) ? BoardItemTextDocument.Document(item.Kind, item.Text ?? "")
            : null;
        return new(document, (await session.GetAsync<BoardItemCollaboration>(query.ItemId, ct))?.SchemaJson);
    }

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
/// A batch that writes the props.block of a block someone is editing (the board's Zpět, a requirement's controls at rest, MCP, an older
/// editor), or the text of a note, text or shape someone types in (F3), writes into its live document instead of ending it (F2, analysis
/// § 2.3), as LivePageWrites does a page's:
/// <list type="number">
/// <item>Only a batch the actor may make on the board, for the board's own blocks; anything else goes to its own refusal untouched.</item>
/// <item>The document gate first, then the people's unsaved typing propagated as theirs; typing that cannot be saved refuses the write
/// (409 <c>collaboration_unsaved</c>), never discarded. Typing of a text the board could never store (longer than the item takes) does
/// not refuse a write of that text: the written text replaces it (<see cref="UnstorableAsync"/>), else the note stayed shut to every write.</item>
/// <item>The batch's block is taken as a change against the block the board held before the typing was saved (<see cref="BoardProps.MergeBlock"/>):
/// a whole block from a view that lags the typing changes only what its author changed.</item>
/// <item>After the commit, the block (a text's Markdown read as the editor's, <see cref="BoardItemTextDocument"/>) as one update of the
/// document; when that cannot be made the document ends (its editors rejoin from the new block), and they are told once every gate is released.</item>
/// </list>
/// </summary>
public sealed class BoardItemLiveWrites(LiveDocumentWriter writer, IMessageBus bus, BoardItemPropagation propagation, DocumentAccessCoordinator documents,
    ICurrentActor actor, IRequestChannel channel, IServiceProvider services, ILogger<BoardItemLiveWrites> log)
{
    public async Task<T> RunAsync<T>(Guid boardId, Guid? operationId, IReadOnlyList<BoardChange>? changes, Func<IReadOnlyList<BoardChange>?, Task<T>> write,
        CancellationToken ct)
    {
        // A block the batch also deletes is not held: its document ends with it, its editors told after the commit.
        var texts = (changes ?? []).Where(change => change is { Type: "set", ItemId: not null, Text: not null }).Select(change => change.ItemId!.Value).ToHashSet();
        var blocks = (changes ?? []).Where(BoardItemDocuments.Writes)
            .Select(change => change.ItemId!.Value)
            .Except((changes ?? []).Where(change => change is { Type: "delete", ItemId: not null }).Select(change => change.ItemId!.Value))
            .Distinct().ToArray();
        if (blocks.Length == 0 || BoardItemLiveWriteScope.Current is not null || services.GetService<ILiveWriteAuthority>() is not { } authority)
        {
            return await write(changes);
        }
        // Live: someone is in it or it holds typing not yet in the block; any other document the batch simply ends.
        var live = (await bus.InvokeAsync<BlockDocuments>(new GetBlockDocuments(boardId, operationId, blocks), ct)).Documents
            .Where(document => document.Sequence > document.LastSavedSequence
                || writer.HasPeers(new BoardItemDocumentId(document.ItemId, document.Generation).ToString()))
            .OrderBy(document => document.ItemId)
            .ToArray();
        if (live.Length == 0)
        {
            return await write(changes);
        }
        var holds = new List<(BoardItemDocumentId Id, LiveDocumentHold Hold)>();
        var ended = new HashSet<string>(StringComparer.Ordinal);
        using var scope = BoardItemLiveWriteScope.Use(new HashSet<BoardItemDocumentId>());
        try
        {
            foreach (var document in live)
            {
                var id = new BoardItemDocumentId(document.ItemId, document.Generation);
                if (await HoldAsync(id, ct) is { } hold)
                {
                    holds.Add((id, hold));
                    scope.Hold(id);
                }
            }
            foreach (var (id, hold) in holds)
            {
                // Typing over the limit gives way to a written text only with nobody in the document: an editor may be shortening it right now.
                if (!await propagation.PropagateHeldAsync(hold, id, authority, ct)
                    && !(texts.Contains(id.ItemId) && !writer.HasPeers(id.ToString()) && await UnstorableAsync(id, hold, authority, ct)))
                {
                    throw new ApiException(409, CollaborationCheckpoints.UnsavedMessage, "collaboration_unsaved");
                }
            }
            var merged = await MergeAsync(changes!, live.Where(document => holds.Any(held => held.Id.ItemId == document.ItemId)).ToArray(), ct);
            var result = await write(merged);
            var author = new CollabUser(actor.Claimed().Id.ToString(), "");
            var current = channel.Current;
            foreach (var (id, hold) in holds)
            {
                // After the commit: not the request's token, or a client that left would leave the block and its document apart.
                if (!await AppendAsync(id, hold, author, new UpdateOrigin(current.Code, current.ApiTokenId, current.ConversationId), authority))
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
            // Their editors are told once the gates are released: the refresh takes each document's gate (and the batch's own ended ones).
            ended.UnionWith(scope.Dropped);
            if (ended.Count > 0)
            {
                await documents.RefreshDocumentsAsync(ended.Contains, CancellationToken.None);
            }
        }
    }

    /// <summary>Whether the held text's typing is one the board can never store as the item's text (longer than it takes): then nothing
    /// that could be saved is lost when a write of the text replaces it. False when that cannot be told (the write is refused then).</summary>
    private async Task<bool> UnstorableAsync(BoardItemDocumentId id, LiveDocumentHold hold, ILiveWriteAuthority authority, CancellationToken ct)
    {
        try
        {
            var head = await bus.InvokeAsync<BoardItemHead?>(new GetBoardItemHead(id.ItemId, id.Generation), ct);
            var schema = hold.Schema ?? CollaborationSchema.Deserialize(head?.SchemaJson);
            if (schema is null || head?.TextKind is not { } kind)
            {
                return false;
            }
            var snapshot = await authority.CheckpointAsync(schema, hold.Snapshot, hold.Updates, hold.Sequence, ct);
            return BoardItemText.FromProjection(kind, snapshot.Projections.Markdown) is null;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            log.LogWarning(error, "Whether the typing of board item {ItemId} can be stored could not be told; the write is refused", id.ItemId);
            return false;
        }
    }

    /// <summary>The document under its gate; none when it went meanwhile or an editor is seeding it (nothing typed yet to keep).</summary>
    private async Task<LiveDocumentHold?> HoldAsync(BoardItemDocumentId id, CancellationToken ct)
    {
        try
        {
            return await writer.HoldAsync(id.ToString(), ct);
        }
        catch (ApiException error) when (error.Code == CollaborationErrors.SupersededCode)
        {
            return null;
        }
        catch (InvalidOperationException error) when (error.Message.StartsWith("[RETRY]", StringComparison.Ordinal))
        {
            return null;
        }
    }

    /// <summary>The batch with each held block's change taken against the block the board held before the typing was saved.</summary>
    private async Task<IReadOnlyList<BoardChange>> MergeAsync(IReadOnlyList<BoardChange> changes, IReadOnlyList<BlockDocument> held, CancellationToken ct)
    {
        if (held.Count == 0)
        {
            return changes;
        }
        var before = held.Where(document => document.Block is not null).ToDictionary(document => document.ItemId, document => JsonNode.Parse(document.Block!) as JsonObject);
        var now = (await bus.InvokeAsync<BoardItemBlocks>(new GetBoardItemBlocks(before.Keys.ToArray()), ct)).Blocks;
        return changes.Select(change => change is { Type: "set", ItemId: { } item, Props: { } props } && props["block"] is JsonObject block
                && before.TryGetValue(item, out var original) && original is not null && now.TryGetValue(item, out var saved)
            ? change with { Props = With(props, BoardProps.MergeBlock(original, block, JsonNode.Parse(saved)!.AsObject())) }
            : change).ToArray();

        static JsonObject With(JsonObject props, JsonObject block)
        {
            var copy = props.DeepClone().AsObject();
            copy["block"] = block;
            return copy;
        }
    }

    /// <summary>After the batch's commit: its block as one update of the held document; false when the document ended instead.</summary>
    private async Task<bool> AppendAsync(BoardItemDocumentId id, LiveDocumentHold hold, CollabUser author, UpdateOrigin origin, ILiveWriteAuthority authority)
    {
        try
        {
            var block = await bus.InvokeAsync<BoardItemBlockDocument>(new GetBoardItemBlockDocument(id.ItemId), CancellationToken.None);
            using var document = JsonDocument.Parse(block.Document ?? throw new InvalidOperationException("The block went with the batch."));
            // A document nobody joined since it was loaded knows its schema from its row only.
            var schema = hold.Schema ?? CollaborationSchema.Deserialize(block.SchemaJson) ?? throw new InvalidOperationException("The document has no schema.");
            var update = await authority.WriteAsync(schema, hold.Snapshot, hold.Updates, document.RootElement, hold.Sequence + 1, CancellationToken.None);
            var sequence = await hold.AppendAsync(author, update, origin, CancellationToken.None);
            await bus.InvokeAsync(new MarkBoardItemSaved(id.ItemId, id.Generation, sequence), CancellationToken.None);
            return true;
        }
        catch (Exception error)
        {
            log.LogWarning(error, "A batch's block could not be written into the live document of board block {ItemId}; the document ends", id.ItemId);
            await bus.InvokeAsync(new DropBoardItemDocument(id.ItemId, id.Generation), CancellationToken.None);
            return false;
        }
    }
}

/// <summary>A live write running a batch (<see cref="BoardItemDocuments.SettleAsync"/>): the documents it holds stay, and those the batch
/// ends are told only after the live write released its gates (an after-commit refresh inside the batch waited for a gate a concurrent
/// live write held while it waited for one of these: a deadlock).</summary>
public sealed class BoardItemLiveWriteScope : IDisposable
{
    private static readonly AsyncLocal<BoardItemLiveWriteScope?> s_current = new();
    private readonly HashSet<BoardItemDocumentId> m_held;
    private readonly BoardItemLiveWriteScope? m_previous;

    private BoardItemLiveWriteScope(HashSet<BoardItemDocumentId> held, BoardItemLiveWriteScope? previous)
    {
        m_held = held;
        m_previous = previous;
    }

    public static BoardItemLiveWriteScope? Current => s_current.Value;

    /// <summary>The ids of the documents the batch ended.</summary>
    public HashSet<string> Dropped { get; } = new(StringComparer.Ordinal);

    public bool Holds(BoardItemDocumentId id) => m_held.Contains(id);

    internal void Hold(BoardItemDocumentId id) => m_held.Add(id);

    public static BoardItemLiveWriteScope Use(HashSet<BoardItemDocumentId> held)
    {
        var scope = new BoardItemLiveWriteScope(held, s_current.Value);
        s_current.Value = scope;
        return scope;
    }

    public void Dispose() => s_current.Value = m_previous;
}
