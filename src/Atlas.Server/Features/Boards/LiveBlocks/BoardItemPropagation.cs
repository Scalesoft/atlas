using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Commands;
using Atlas.Server.Features.Boards.Contracts;
using Atlas.Server.Features.Boards.Domain;
using Atlas.Server.Features.Boards.LiveBlocks.Commands;
using Atlas.Server.Features.Boards.LiveBlocks.Queries;
using Atlas.Server.Platform.Events;
using Atlas.Server.Platform.Objects;
using NHibernate;
using NHibernate.Linq;
using Wolverine;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Boards.LiveBlocks;



/// <param name="Author">Who typed last of what is unsaved and may still write the board (from the durable log: the document in memory drops
/// what a snapshot covers); one who lost the board meanwhile hands it to the next of the tail, as LiveCheckpoints does a page's.
/// <paramref name="AuthorStamp"/> null when nobody of the tail may.</param>
/// <param name="TextKind">The kind of the item whose text the document is (F3, <see cref="BoardItemText"/>); null for a block's props.block.</param>
public sealed record BoardItemHead(Guid BoardId, long Sequence, long LastSavedSequence, string? SchemaJson, Guid? Author, string? AuthorStamp, string? TextKind = null);

// IServiceProvider, not IServiceScopeFactory: the generated handler holds Wolverine's own scope factory (LiveCheckpointsHandler).
public sealed class BoardItemPropagationHandler(ISession session, Outbox outbox, BoardObjectType boards, IServiceProvider services)
{
    /// <summary>A block's edits reach its viewers this long after the first unsaved one (its writers see them at once).</summary>
    internal static readonly TimeSpan Delay = TimeSpan.FromSeconds(3);

    public async Task Handle(RequestBoardItemPropagation command, CancellationToken ct)
    {
        if (await Handle(new GetBoardItemHead(command.ItemId, command.Generation), ct) is { } head && head.Sequence > head.LastSavedSequence)
        {
            outbox.Enqueue(new PropagateBoardItem(command.ItemId, command.Generation), command.ItemId.ToString());
        }
    }

    public async Task Handle(PropagateBoardItem command, CancellationToken ct)
    {
        await using var scope = services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<BoardItemPropagation>().RunAsync(new BoardItemDocumentId(command.ItemId, command.Generation), ct);
    }

    public async Task<BoardItemHead?> Handle(GetBoardItemHead query, CancellationToken ct)
    {
        var state = await session.GetAsync<BoardItemCollaboration>(query.ItemId, ct);
        var item = state?.Generation == query.Generation ? await session.GetAsync<BoardItem>(query.ItemId, ct) : null;
        if (state is null || item is not { IsDeleted: false })
        {
            return null;
        }
        var authors = state.Sequence > state.LastSavedSequence
            ? await session.Query<BoardItemCollaborationUpdate>()
                .Where(x => x.ItemId == query.ItemId && x.Generation == query.Generation && x.Sequence > state.LastSavedSequence)
                .GroupBy(x => x.UserId).Select(group => new { Author = group.Key, Last = group.Max(x => x.Sequence) })
                .OrderByDescending(x => x.Last).Select(x => x.Author).ToListAsync(ct)
            : [];
        UserAccount? author = null;
        foreach (var id in authors)
        {
            if (await session.GetAsync<UserAccount>(id, ct) is { IsActive: true } account
                && await boards.AuthorizeAsync(new ObjectActor(account), item.BoardId, ct) == ObjectAccess.Write)
            {
                author = account;
                break;
            }
        }
        return new BoardItemHead(item.BoardId, state.Sequence, state.LastSavedSequence, state.SchemaJson, author?.Id ?? authors.Cast<Guid?>().FirstOrDefault(),
            author?.SecurityStamp, BoardItemText.IsLive(item.Kind) ? item.Kind : null);
    }
}

/// <summary>
/// A block's live document into its props.block (F2), as a page's server checkpoint stores a live page (LiveCheckpoints): under the
/// document gate, the head materialized by the authority, reduced to the one node a board stores (a text's, F3: its Markdown as the
/// item's text), written as a batch of the person who typed last on the web. The batch is the board's, so its viewers, search and references follow it; it keeps the document
/// (<see cref="BoardItemPropagationScope"/>). Idempotent: nothing when everything is saved or the document went.
/// </summary>
public sealed class BoardItemPropagation(LiveDocumentWriter writer, IMessageBus bus, IServiceScopeFactory scopes, IServiceProvider services,
    ILogger<BoardItemPropagation> log)
{
    public async Task RunAsync(BoardItemDocumentId id, CancellationToken ct)
    {
        if (services.GetService<ILiveWriteAuthority>() is not { } authority)
        {
            return;
        }
        LiveDocumentHold? hold;
        try
        {
            hold = await writer.HoldAsync(id.ToString(), ct);
        }
        catch (ApiException error) when (error.Code == CollaborationErrors.SupersededCode)
        {
            return; // the block went, or its props.block was rewritten beside the document
        }
        await using (hold)
        {
            if (hold is not null)
            {
                await PropagateHeldAsync(hold, id, authority, ct);
            }
        }
    }

    /// <summary>The held document's unsaved edits into the block; false when they could not be written (they stay in the log).</summary>
    internal async Task<bool> PropagateHeldAsync(LiveDocumentHold hold, BoardItemDocumentId id, ILiveWriteAuthority authority, CancellationToken ct)
    {
        var head = await bus.InvokeAsync<BoardItemHead?>(new GetBoardItemHead(id.ItemId, id.Generation), ct);
        if (head is null || head.LastSavedSequence >= hold.Sequence)
        {
            return true;
        }
        var (author, stamp) = (head.Author ?? Guid.Empty, head.AuthorStamp);
        try
        {
            // A document nobody joined since it was loaded knows its schema from its row only.
            var schema = hold.Schema ?? CollaborationSchema.Deserialize(head.SchemaJson)!;
            var snapshot = await authority.CheckpointAsync(schema, hold.Snapshot, hold.Updates, hold.Sequence, ct);
            var change = head.TextKind is { } kind
                ? BoardItemText.FromProjection(kind, snapshot.Projections.Markdown) is { } text ? new BoardChange("set", ItemId: id.ItemId, Text: text) : null
                : BoardProps.StoredNode(snapshot.Projections.EditorJson) is { } node ? new BoardChange("set", ItemId: id.ItemId, Props: new JsonObject { ["block"] = node }) : null;
            if (stamp is null || change is null)
            {
                log.LogInformation("The live edits of board item {ItemId} were not propagated (no author of the tail active and a writer of the board (newest {Author}), the document not one block or a text longer than the board takes)",
                    id.ItemId, author);
                return false;
            }
            await WriteAsync(head.BoardId, id, hold.Sequence, author, stamp, change, ct);
            return true;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            log.LogWarning(error, "The live edits of board block {ItemId} could not be propagated into the board", id.ItemId);
            return false;
        }
    }

    /// <summary>The batch as the author on the web, in a flow of its own (no request), as LivePageWrites saves a page for its people.</summary>
    private async Task WriteAsync(Guid boardId, BoardItemDocumentId id, long sequence, Guid author, string stamp, BoardChange change, CancellationToken ct)
    {
        var batch = new ApplyBoardBatch(boardId, Guid.NewGuid(), [change]);
        Task written;
        using (ExecutionContext.SuppressFlow())
        {
            written = Task.Run(async () =>
            {
                using var acting = ActingAccount.Use(author, stamp, RequestChannel.Web);
                using var propagating = BoardItemPropagationScope.Use(id, sequence);
                await using var scope = scopes.CreateAsyncScope();
                await scope.ServiceProvider.GetRequiredService<IMessageBus>().InvokeAsync<BoardBatchResult>(batch, ct);
            }, ct);
        }
        await written;
    }
}

/// <summary>The propagation of a block's document at <see cref="Sequence"/> is the batch being written: it saves the document, it does
/// not end it (<see cref="BoardItemDocuments.SettleAsync"/>).</summary>
public sealed class BoardItemPropagationScope
{
    private static readonly AsyncLocal<BoardItemPropagationScope?> s_current = new();

    private BoardItemPropagationScope(BoardItemDocumentId document, long sequence)
    {
        Document = document;
        Sequence = sequence;
    }

    public BoardItemDocumentId Document { get; }
    public long Sequence { get; }
    public static BoardItemPropagationScope? Current => s_current.Value;

    public static IDisposable Use(BoardItemDocumentId document, long sequence)
    {
        var previous = s_current.Value;
        s_current.Value = new BoardItemPropagationScope(document, sequence);
        return new Restore(previous);
    }

    private sealed class Restore(BoardItemPropagationScope? previous) : IDisposable
    {
        public void Dispose() => s_current.Value = previous;
    }
}

/// <summary>What a batch does to the live documents of the blocks it rewrites or deletes (F2), and of the texts (F3).</summary>
public static class BoardItemDocuments
{
    /// <summary>The change writes what a live document holds: a block's props.block, or an item's text.</summary>
    public static bool Writes(BoardChange change) => change is { Type: "set", ItemId: not null } && (change.Text is not null || change.Props?.ContainsKey("block") == true);

    /// <summary>
    /// A block's document holds what its editors type; a props.block (or a text, F3) written beside it (an editor without one, a delete) ends
    /// it, so its peers rejoin a document started from the new block: the row goes now and, after the commit, its peers are told (their access
    /// is refreshed, the authorizer finds no generation). A live write keeps the documents it holds and writes into them. The document's own
    /// propagation only marks what it saved.
    /// <para>Edits not yet in the block are never deleted with the document: a delete keeps the row of a document that still has some
    /// (its peers are told all the same), so restoring the item brings them back and asks for their propagation; a block written beside
    /// them is refused (409 <c>collaboration_unsaved</c>).</para>
    /// </summary>
    public static async Task SettleAsync(ISession session, AccessChanges access, DocumentAccessCoordinator documents, Outbox outbox,
        IReadOnlyList<BoardChange> changes, CancellationToken ct)
    {
        var touched = changes.Where(change => change.ItemId is not null && (change.Type is "delete" or "restore" || Writes(change)))
            .Select(change => change.ItemId!.Value).Distinct().ToArray();
        if (touched.Length == 0)
        {
            return;
        }
        var propagated = BoardItemPropagationScope.Current;
        var live = BoardItemLiveWriteScope.Current;
        var dropped = new HashSet<string>(StringComparer.Ordinal);
        // The items' rows, then the documents', as an append locks them (BoardItemDocumentHandler.LockAsync): what is decided below holds
        // until the commit. A document is born under the board's row, which the batch holds.
        var states = new List<BoardItemCollaboration>();
        foreach (var itemId in await session.Query<BoardItemCollaboration>().Where(x => Uuids.In(x.ItemId, touched)).Select(x => x.ItemId).ToListAsync(ct))
        {
            // Not GetForUpdateAsync: it would read the item again and lose what the batch has just written into it.
            await session.GetAsync<BoardItem>(itemId, LockMode.Upgrade, ct);
            if (await session.GetForUpdateAsync<BoardItemCollaboration>(itemId, ct) is { } state)
            {
                states.Add(state);
            }
        }
        // A propagation of a generation that ended meanwhile (a batch beside the document) writes nothing over the batch that ended it.
        if (propagated is not null && touched.Contains(propagated.Document.ItemId)
            && !states.Any(state => state.ItemId == propagated.Document.ItemId && state.Generation == propagated.Document.Generation))
        {
            throw CollaborationErrors.Stale();
        }
        foreach (var state in states)
        {
            var id = new BoardItemDocumentId(state.ItemId, state.Generation);
            var deleted = changes.Any(change => change.Type == "delete" && change.ItemId == state.ItemId);
            if (propagated?.Document == id && !deleted)
            {
                state.LastSavedSequence = Math.Max(state.LastSavedSequence, Math.Min(propagated.Sequence, state.Sequence));
                continue;
            }
            var unsaved = state.Sequence > state.LastSavedSequence;
            if (!deleted && !changes.Any(change => Writes(change) && change.ItemId == state.ItemId))
            {
                if (unsaved) // a restored item whose document kept its edits
                {
                    outbox.Enqueue(new PropagateBoardItem(state.ItemId, state.Generation), state.ItemId.ToString());
                }
                continue;
            }
            if (live?.Holds(id) == true && !deleted)
            {
                if (await live.WriteAsync(session, state, ct))
                {
                    continue; // the batch's block (or text) is the document's next update, in this transaction
                }
                unsaved = false; // the live write has saved the typing, or found it one the board never takes
            }
            if (unsaved && !deleted)
            {
                throw new ApiException(409, CollaborationCheckpoints.UnsavedMessage, "collaboration_unsaved");
            }
            dropped.Add(id.ToString());
            if (!unsaved)
            {
                await session.DeleteAsync(state, ct);
            }
        }
        if (live is not null)
        {
            live.Dropped.UnionWith(dropped); // told by the live write once it released its gates
        }
        else if (dropped.Count > 0)
        {
            access.AfterCommit(() => documents.RefreshDocumentsAsync(dropped.Contains));
        }
    }
}
