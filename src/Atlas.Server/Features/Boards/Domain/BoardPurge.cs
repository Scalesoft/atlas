using Atlas.Server.Platform.Objects;
using Atlas.Server.Platform.Resources;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Boards.Domain;

/// <summary>The rows of permanently deleted boards (unified trash spec §2): the shared traces of the object (ObjectPurge), then its
/// search document, operation log, items, the board and its envelope (ContentRowEffects, with the board's delete). The caller audits.</summary>
public static class BoardPurge
{
    public static async Task DeleteAsync(ISession session, IReadOnlyCollection<Guid> ids, Guid actorId, CancellationToken ct)
    {
        if (ids.Count == 0)
        {
            return;
        }
        await ObjectPurge.ForgetAsync(session, ids, actorId, ct);
        var boards = ids.ToArray();
        await session.Query<BoardSearchDocument>().Where(x => Uuids.In(x.BoardId, boards)).DeleteAsync(ct);
        await session.Query<BoardOperation>().Where(x => Uuids.In(x.BoardId, boards)).DeleteAsync(ct);
        await session.Query<BoardItem>().Where(x => Uuids.In(x.BoardId, boards)).DeleteAsync(ct);
        foreach (var board in await session.QueryOver<Board>().Where(new UuidIn(nameof(Board.Id), boards)).ListAsync(ct))
        {
            await session.DeleteAsync(board, ct);
        }
        // Gone before the caller's next statement (a page purge deletes the boards' pages next).
        await session.FlushAsync(ct);
    }
}

/// <summary>The boards of permanently deleted pages and spaces, with the module on or off (ARCH3-2): those under the pages that went to
/// the trash with their batch, a page's own board whatever its batch, and a live one left under them while the module was off; with a
/// whole space every board of it.</summary>
public sealed class BoardPagePurge(ISession session) : IContentPurgeParticipant
{
    public string Counted => "boards";

    public async Task<int> PurgeAsync(Guid spaceId, IReadOnlyCollection<Guid> pageIds, Guid? batchId, Guid actorId, CancellationToken ct)
    {
        if (batchId is not null && pageIds.Count == 0)
        {
            return 0;
        }
        var query = session.QueryOver<Board>().Where(x => x.SpaceId == spaceId);
        if (batchId is { } batch)
        {
            query = query.And(new UuidIn(nameof(Board.ParentPageId), pageIds)).And(x => x.TrashBatchId == batch || x.Purpose != null || !x.IsTrashed);
        }
        var ids = await query.Select(x => x.Id).ListAsync<Guid>(ct);
        await BoardPurge.DeleteAsync(session, ids.ToList(), actorId, ct);
        return ids.Count;
    }
}
