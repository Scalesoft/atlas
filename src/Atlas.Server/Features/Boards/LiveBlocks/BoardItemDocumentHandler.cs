using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Domain;
using Atlas.Server.Platform.Events;
using Atlas.Server.Platform.Objects;
using NHibernate;
using NHibernate.Criterion;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Boards.LiveBlocks;

public sealed record OpenBoardItemCollaboration(Guid BoardId, Guid ItemId, MarkdownDocumentSchema Schema);
public sealed record AuthorizeBoardItemCollaborator(Guid ItemId, Guid Generation, Guid UserId, Guid? SessionId);
public sealed record LoadBoardItemDocument(Guid ItemId, Guid Generation);
public sealed record BindBoardItemSchema(Guid ItemId, Guid Generation, MarkdownDocumentSchema? Schema);
public sealed record AppendBoardItemUpdate(Guid ItemId, Guid Generation, Guid ClientUpdateId, Guid AuthorId, DateTimeOffset ReceivedAtUtc, byte[] Update);
public sealed record FlushBoardItemDocument(Guid ItemId, Guid Generation, byte[] State, long CoveredSequence);
public sealed record HasBoardItemExternalChange(Guid ItemId, Guid Generation);

/// <summary>A block's live document, from its first edit to its last (F2): opening it, who joins it and the relay's store of it.</summary>
public sealed class BoardItemDocumentHandler(ISession session, BoardAccess access, BoardObjectType boards, Outbox outbox)
{
    /// <summary>Covered updates kept as idempotency receipts of a retried send: the newest, at most this many and this many bytes, as a
    /// page keeps its own (CollaborationLog). The bytes matter: a receipt is the update itself, and the document's limit does not count
    /// what a snapshot covers.</summary>
    internal const int ReceiptCapacity = 256;
    internal const long ReceiptBytes = BoardItemDocumentKind.MaxDocumentBytes;

    /// <summary>The block's document a writer of the board edits, born at its first edit. The editor's schema is bound when the server
    /// seeds it (the endpoint, after this commits); the block's document is returned for that seed.</summary>
    public async Task<BoardItemCollaborationSession> Handle(OpenBoardItemCollaboration command, CancellationToken ct)
    {
        try
        {
            CollaborationSchema.RequireAcceptable(DocumentSchemaCompatibility.Normalize(command.Schema ?? throw new InvalidDataException()));
        }
        catch (Exception error) when (error is InvalidDataException or DocumentSchemaException)
        {
            throw new ApiException(400, "Editor bloku poslal schéma dokumentu, které Atlas nezná.", "invalid_schema");
        }
        await access.OpenAsync(command.BoardId, forEdit: true, null, ct);
        var item = await session.GetAsync<BoardItem>(command.ItemId, LockMode.Upgrade, ct);
        var block = item is { IsDeleted: false, Kind: BoardItemKinds.Block } && item.BoardId == command.BoardId
            ? JsonNode.Parse(item.PropsJson)?["block"] as JsonObject
            : null;
        var document = block is null ? null : BoardProps.BlockDocument(block);
        if (document is null)
        {
            throw new ApiException(404, "Blok na tabuli nebyl nalezen.");
        }
        var state = await session.GetAsync<BoardItemCollaboration>(command.ItemId, LockMode.Upgrade, ct);
        if (state is null)
        {
            state = new BoardItemCollaboration { ItemId = command.ItemId, Generation = Guid.NewGuid() };
            await session.SaveAsync(state, ct);
        }
        return new BoardItemCollaborationSession(new BoardItemDocumentId(state.ItemId, state.Generation).ToString(), state.Generation, document);
    }

    public async Task<CollaboratorAuthorization> Handle(AuthorizeBoardItemCollaborator query, CancellationToken ct)
    {
        var actor = await session.GetAsync<UserAccount>(query.UserId, ct);
        if (actor is null || !actor.IsActive
            || query.SessionId is { } sessionId && await BrowserSessionRevocations.IsRevokedAsync(session, sessionId, ct))
        {
            return CollaboratorAuthorization.Denied;
        }
        var item = await session.GetAsync<BoardItem>(query.ItemId, ct);
        if (item is not { IsDeleted: false } || await boards.AuthorizeAsync(new ObjectActor(actor), item.BoardId, ct) != ObjectAccess.Write)
        {
            return CollaboratorAuthorization.Denied;
        }
        var generation = await session.QueryOver<BoardItemCollaboration>()
            .Where(x => x.ItemId == query.ItemId)
            .Select(x => x.Generation)
            .SingleOrDefaultAsync<Guid?>(ct);
        return generation == query.Generation ? new CollaboratorAuthorization(true, actor.SecurityStamp, true) : CollaboratorAuthorization.Denied;
    }

    public async Task<StoredDocument> Handle(LoadBoardItemDocument query, CancellationToken ct)
    {
        var (item, state) = await LockAsync(query.ItemId, query.Generation, ct);
        var logs = (await session.QueryOver<BoardItemCollaborationUpdate>()
                .Where(x => x.ItemId == query.ItemId && x.Generation == query.Generation)
                .OrderBy(x => x.Sequence).Asc
                .ListAsync(ct))
            .Select(row => new LogUpdate(row.Sequence, row.ClientUpdateId, row.UserId.ToString(), new DateTimeOffset(row.ReceivedAt), row.Payload))
            .ToArray();
        var stored = state.State;
        // Unseeded (the server's seed failed): the editor that joins first seeds it from the block, as the hub's fallback does a page.
        var seed = stored is null && JsonNode.Parse(item.PropsJson)?["block"] is JsonObject block ? BoardProps.BlockDocument(block) : null;
        using var seedDocument = seed is null ? null : JsonDocument.Parse(seed);
        return new StoredDocument(stored?.ToArray(), logs.Where(update => update.Seq > state.SnapshotSequence).ToArray(), state.Sequence,
            stored is null ? "" : null, false, logs.ToDictionary(update => update.ClientUpdateId, update => update.Seq))
        {
            Schema = CollaborationSchema.Deserialize(state.SchemaJson),
            SeedEditorJson = seedDocument?.RootElement.Clone(),
            RecentUpdates = logs.ToDictionary(update => update.ClientUpdateId, update => new StoredRecentUpdate(update.Seq, update.Update.ToArray()))
        };
    }

    /// <summary>A block's document is always versioned: it is born with the block editor's schema, which every later join must match.</summary>
    public async Task<BoundSchema> Handle(BindBoardItemSchema command, CancellationToken ct)
    {
        CollaborationSchema.RequireAcceptable(command.Schema);
        var (_, state) = await LockAsync(command.ItemId, command.Generation, ct);
        if (state.SchemaJson is null)
        {
            if (command.Schema is null)
            {
                throw new DocumentSchemaException("A board block's live document needs a versioned schema.");
            }
            state.SchemaJson = JsonSerializer.Serialize(command.Schema);
            state.UpdatedAt = DateTime.UtcNow;
        }
        else
        {
            DocumentSchemaCompatibility.EnsureCompatible(CollaborationSchema.Deserialize(state.SchemaJson), command.Schema);
        }
        return new BoundSchema(command.Schema);
    }

    public async Task<AppendUpdateResult> Handle(AppendBoardItemUpdate command, CancellationToken ct)
    {
        var (item, state) = await LockAsync(command.ItemId, command.Generation, ct);
        // The hub checks the connection's stamp; the store rechecks current rights at the write boundary, without the board's row.
        if (await session.GetAsync<UserAccount>(command.AuthorId, ct) is not { IsActive: true } author
            || await boards.AuthorizeAsync(new ObjectActor(author), item.BoardId, ct) != ObjectAccess.Write)
        {
            throw BoardErrors.ReadOnly();
        }
        var previous = await session.QueryOver<BoardItemCollaborationUpdate>()
            .Where(x => x.ItemId == command.ItemId && x.Generation == command.Generation && x.ClientUpdateId == command.ClientUpdateId)
            .SingleOrDefaultAsync(ct);
        if (previous is not null)
        {
            return previous.Payload.AsSpan().SequenceEqual(command.Update)
                ? new AppendUpdateResult(previous.Sequence, true)
                : throw new InvalidDataException("An update identifier cannot be reused with a different payload.");
        }
        // The first unsaved update: its block is written into the board this long after it (BoardItemPropagation); every 64th one asks
        // again, so a propagation that failed (a refused block, a lost author) is tried again while people type, not only when they leave.
        if (state.Sequence <= state.LastSavedSequence || (state.Sequence - state.LastSavedSequence) % 64 == 0)
        {
            outbox.Enqueue(new PropagateBoardItem(command.ItemId, command.Generation), command.ItemId.ToString(), BoardItemPropagationHandler.Delay);
        }
        state.Sequence = checked(state.Sequence + 1);
        state.UpdatedAt = DateTime.UtcNow;
        await session.SaveAsync(new BoardItemCollaborationUpdate
        {
            ItemId = command.ItemId,
            Generation = command.Generation,
            Sequence = state.Sequence,
            ClientUpdateId = command.ClientUpdateId,
            UserId = command.AuthorId,
            ReceivedAt = command.ReceivedAtUtc.UtcDateTime,
            Payload = command.Update
        }, ct);
        return new AppendUpdateResult(state.Sequence, false);
    }

    public async Task<FlushResult> Handle(FlushBoardItemDocument command, CancellationToken ct)
    {
        BoardItemCollaboration state;
        try
        {
            (_, state) = await LockAsync(command.ItemId, command.Generation, ct);
        }
        catch (ApiException error) when (error.Status == 409)
        {
            return FlushResult.Superseded; // the block went, or its props.block was rewritten: nothing of this generation is kept
        }
        if (command.CoveredSequence > state.Sequence)
        {
            throw new InvalidOperationException("Snapshot sequence is outside the persisted document range.");
        }
        if (command.CoveredSequence < state.SnapshotSequence)
        {
            return FlushResult.Superseded;
        }
        state.State = command.State;
        state.SnapshotSequence = command.CoveredSequence;
        state.UpdatedAt = DateTime.UtcNow;
        // Newest first, so both bounds are downward closed: the first sequence past either goes with everything below it; never the tail.
        var sizes = await session.QueryOver<BoardItemCollaborationUpdate>()
            .Where(x => x.ItemId == command.ItemId && x.Generation == command.Generation)
            .OrderBy(x => x.Sequence).Desc
            .Select(Projections.Property<BoardItemCollaborationUpdate>(x => x.Sequence),
                Projections.SqlFunction("octet_length", NHibernateUtil.Int64, Projections.Property<BoardItemCollaborationUpdate>(x => x.Payload)))
            .ListAsync<object[]>(ct);
        long bytes = 0;
        var past = sizes.Select((row, index) => (Sequence: (long)row[0], Ordinal: index + 1, Bytes: bytes += (long)row[1]))
            .FirstOrDefault(entry => entry.Ordinal > ReceiptCapacity || entry.Bytes > ReceiptBytes);
        var bound = Math.Min(command.CoveredSequence, past.Sequence);
        if (past.Ordinal > 0 && bound > 0)
        {
            await session.FlushAsync(ct);
            await session.Query<BoardItemCollaborationUpdate>()
                .Where(x => x.ItemId == command.ItemId && x.Generation == command.Generation && x.Sequence <= bound)
                .DeleteAsync(ct);
        }
        return FlushResult.None;
    }

    public async Task<ExternalChange> Handle(HasBoardItemExternalChange query, CancellationToken ct)
    {
        var item = await session.GetAsync<BoardItem>(query.ItemId, ct);
        var generation = await session.QueryOver<BoardItemCollaboration>()
            .Where(x => x.ItemId == query.ItemId)
            .Select(x => x.Generation)
            .SingleOrDefaultAsync<Guid?>(ct);
        return new ExternalChange(item is not { IsDeleted: false } || generation != query.Generation);
    }

    /// <summary>The block's row, then its document of one generation, as LiveDocument locks a page's: never the board's row, so writing
    /// in a block does not wait for someone dragging other items.</summary>
    private async Task<(BoardItem Item, BoardItemCollaboration State)> LockAsync(Guid itemId, Guid generation, CancellationToken ct)
    {
        if (await session.GetForUpdateAsync<BoardItem>(itemId, ct) is not { IsDeleted: false } item
            || await session.GetAsync<Board>(item.BoardId, ct) is not { IsTrashed: false })
        {
            throw CollaborationErrors.Stale();
        }
        var state = await session.GetAsync<BoardItemCollaboration>(itemId, LockMode.Upgrade, ct);
        return state is null || state.Generation != generation ? throw CollaborationErrors.Stale() : (item, state);
    }
}
