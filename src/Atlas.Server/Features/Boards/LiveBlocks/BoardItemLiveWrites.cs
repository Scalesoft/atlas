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
/// not refuse a write of that text: the written text replaces it (<see cref="UnstorableAsync"/>), else the note stayed shut to every write.
/// A delete is a write too, so undoing it gives back what was typed; one is never refused over typing that cannot be saved.</item>
/// <item>The batch's block is taken as a change against the block the board held before the typing was saved (<see cref="BoardProps.MergeBlock"/>):
/// a whole block from a view that lags the typing changes only what its author changed.</item>
/// <item>In the batch's own transaction, the block (a text's Markdown read as the editor's, <see cref="BoardItemTextDocument"/>) as one
/// update of the document's durable log (<see cref="BoardItemLiveWriteScope.WriteAsync"/>): the board and the document commit together,
/// so a crash after the commit leaves no document behind its block (the next keystroke wrote the older block back). After the commit the
/// update reaches the document in memory and its peers; when it cannot be made the document ends (its editors rejoin from the new block),
/// and they are told once every gate is released.</item>
/// </list>
/// </summary>
public sealed class BoardItemLiveWrites(LiveDocumentWriter writer, IMessageBus bus, BoardItemPropagation propagation, DocumentAccessCoordinator documents,
    ICurrentActor actor, IRequestChannel channel, IServiceProvider services, ILogger<BoardItemLiveWrites> log)
{
    public async Task<T> RunAsync<T>(Guid boardId, Guid? operationId, IReadOnlyList<BoardChange>? changes, Func<IReadOnlyList<BoardChange>?, Task<T>> write,
        CancellationToken ct)
    {
        var texts = (changes ?? []).Where(change => change is { Type: "set", ItemId: not null, Text: not null }).Select(change => change.ItemId!.Value).ToHashSet();
        var deleted = (changes ?? []).Where(change => change is { Type: "delete", ItemId: not null }).Select(change => change.ItemId!.Value).ToHashSet();
        var blocks = (changes ?? []).Where(BoardItemDocuments.Writes).Select(change => change.ItemId!.Value).Union(deleted).ToArray();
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
        var author = new CollabUser(actor.Claimed().Id.ToString(), "");
        using var scope = BoardItemLiveWriteScope.Use(actor.Claimed().Id, authority, log);
        try
        {
            foreach (var document in live)
            {
                var id = new BoardItemDocumentId(document.ItemId, document.Generation);
                if (await HoldAsync(id, ct) is { } hold)
                {
                    holds.Add((id, hold));
                    scope.Hold(id, hold);
                }
            }
            foreach (var (id, hold) in holds)
            {
                // A delete keeps what cannot be saved in the document's row (BoardItemDocuments.SettleAsync).
                // Typing over the limit gives way to a written text only with nobody in the document: an editor may be shortening it right now.
                if (!await propagation.PropagateHeldAsync(hold, id, authority, ct)
                    && !deleted.Contains(id.ItemId)
                    && !(texts.Contains(id.ItemId) && !writer.HasPeers(id.ToString()) && await UnstorableAsync(id, hold, authority, ct)))
                {
                    throw new ApiException(409, CollaborationCheckpoints.UnsavedMessage, "collaboration_unsaved");
                }
            }
            var merged = await MergeAsync(changes!, live.Where(document => holds.Any(held => held.Id.ItemId == document.ItemId)).ToArray(), ct);
            // A failure after the commit leaves the document in memory behind its durable log: its next append reloads it (CommitDurableAsync).
            var result = await write(merged);
            var current = channel.Current;
            foreach (var (id, hold) in holds)
            {
                // After the commit: not the request's token, or a client that left would leave the block and its document apart.
                if (!await AppendAsync(id, hold, scope, author, new UpdateOrigin(current.Code, current.ApiTokenId, current.ConversationId)))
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

    /// <summary>After the batch's commit: the update it stored as one of the held document in memory, relayed to its peers (the store
    /// answers it as a duplicate); false when the batch ended the document instead or the update cannot be admitted (the document ends).</summary>
    private async Task<bool> AppendAsync(BoardItemDocumentId id, LiveDocumentHold hold, BoardItemLiveWriteScope scope, CollabUser author, UpdateOrigin origin)
    {
        if (!scope.Written.TryGetValue(id, out var written))
        {
            return false;
        }
        try
        {
            await hold.AppendAsync(author, written.Update, origin, CancellationToken.None, written.UpdateId);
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

/// <summary>A live write running a batch (<see cref="BoardItemDocuments.SettleAsync"/>): the documents it holds stay and get the batch's
/// block in its transaction (<see cref="WriteAsync"/>), and those the batch ends are told only after the live write released its gates
/// (an after-commit refresh inside the batch waited for a gate a concurrent live write held while it waited for one of these: a deadlock).</summary>
public sealed class BoardItemLiveWriteScope : IDisposable
{
    private static readonly AsyncLocal<BoardItemLiveWriteScope?> s_current = new();
    private readonly Dictionary<BoardItemDocumentId, LiveDocumentHold> m_held = [];
    private readonly Guid m_author;
    private readonly ILiveWriteAuthority? m_authority;
    private readonly ILogger? m_log;
    private readonly BoardItemLiveWriteScope? m_previous;

    private BoardItemLiveWriteScope(Guid author, ILiveWriteAuthority? authority, ILogger? log, BoardItemLiveWriteScope? previous)
    {
        m_author = author;
        m_authority = authority;
        m_log = log;
        m_previous = previous;
    }

    public static BoardItemLiveWriteScope? Current => s_current.Value;

    /// <summary>The ids of the documents the batch ended.</summary>
    public HashSet<string> Dropped { get; } = new(StringComparer.Ordinal);

    /// <summary>The update the batch stored in each held document's log, with its id, for the document in memory after the commit.</summary>
    public Dictionary<BoardItemDocumentId, (Guid UpdateId, byte[] Update)> Written { get; } = [];

    public bool Holds(BoardItemDocumentId id) => m_held.ContainsKey(id);

    public void Hold(BoardItemDocumentId id, LiveDocumentHold hold) => m_held[id] = hold;

    /// <param name="author">Who writes the batch: the author of the updates it stores.</param>
    public static BoardItemLiveWriteScope Use(Guid author = default, ILiveWriteAuthority? authority = null, ILogger? log = null)
    {
        var scope = new BoardItemLiveWriteScope(author, authority, log, s_current.Value);
        s_current.Value = scope;
        return scope;
    }

    /// <summary>
    /// In the batch's transaction, after it applied its items: the held document's next update turning it into the item's block (a text's
    /// Markdown read as the editor's), stored in its log and marked saved. False when it cannot be made: the batch ends the document.
    /// </summary>
    internal async Task<bool> WriteAsync(ISession session, BoardItemCollaboration state, CancellationToken ct)
    {
        var id = new BoardItemDocumentId(state.ItemId, state.Generation);
        // Under the gate the document in memory is its durable head; anything else and the update would not follow from what is stored.
        if (m_authority is null || !m_held.TryGetValue(id, out var hold) || hold.Sequence != state.Sequence)
        {
            return false;
        }
        try
        {
            var item = await session.GetAsync<BoardItem>(state.ItemId, ct);
            using var document = JsonDocument.Parse(DocumentOf(item) ?? throw new InvalidOperationException("The item holds no live document."));
            // A document nobody joined since it was loaded knows its schema from its row only.
            var schema = hold.Schema ?? CollaborationSchema.Deserialize(state.SchemaJson) ?? throw new InvalidOperationException("The document has no schema.");
            var update = await m_authority.WriteAsync(schema, hold.Snapshot, hold.Updates, document.RootElement, hold.Sequence + 1, ct);
            var updateId = Guid.NewGuid();
            state.Sequence = checked(hold.Sequence + 1);
            state.LastSavedSequence = state.Sequence;
            state.UpdatedAt = DateTime.UtcNow;
            await session.SaveAsync(new BoardItemCollaborationUpdate
            {
                ItemId = state.ItemId, Generation = state.Generation, Sequence = state.Sequence, ClientUpdateId = updateId, UserId = m_author,
                ReceivedAt = state.UpdatedAt, Payload = update
            }, ct);
            Written[id] = (updateId, update);
            return true;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            m_log?.LogWarning(error, "A batch's block could not be written into the live document of board item {ItemId}; the document ends", state.ItemId);
            return false;
        }
    }

    /// <summary>The item's live document content as the batch leaves it: a block's node, or a text's Markdown read as the editor's (F3).</summary>
    /// <exception cref="InvalidDataException">The server reads the text otherwise than the editor (<see cref="BoardItemTextDocument"/>).</exception>
    private static string? DocumentOf(BoardItem? item)
        => item is not { IsDeleted: false } ? null
            : JsonNode.Parse(item.PropsJson)?["block"] is JsonObject block ? BoardProps.BlockDocument(block)
            : BoardItemText.IsLive(item.Kind) ? BoardItemTextDocument.Document(item.Kind, item.Text ?? "")
            : null;

    public void Dispose() => s_current.Value = m_previous;
}
