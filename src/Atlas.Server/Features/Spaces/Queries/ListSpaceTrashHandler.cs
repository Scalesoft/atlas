using Atlas.Server.Features.Spaces.Commands;
using Atlas.Server.Features.Spaces.Contracts;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Features.Spaces.Domain;
using Atlas.Server.Features.Vaults.Domain;
using NHibernate;
using NHibernate.Criterion;
using NHibernate.SqlCommand;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Spaces.Queries;

public sealed record ListSpaceTrash;

/// <summary>Správa wiki → Koš prostorů: the trashed spaces, newest first, with who trashed them, how many pages come back
/// and the vaults a permanent delete would destroy (its confirmation names them).</summary>
public sealed class ListSpaceTrashHandler
{
    private const int MaxSpaces = 200;
    private readonly ISession m_session;
    private readonly IContentAccess m_access;

    public ListSpaceTrashHandler(ISession session, IContentAccess access)
    {
        m_session = session;
        m_access = access;
    }

    public async Task<IReadOnlyList<TrashedSpaceItem>> Handle(ListSpaceTrash query, CancellationToken ct)
    {
        await new SpaceRoles(m_session).RequireWikiAdminAsync(await m_access.LockActorAsync(null, ct), ct, TrashSpaceHandler.WikiAdminOnly);
        // One round trip: the trashed spaces, the pages of each one's trash batch and the vaults a permanent delete would destroy.
        Space space = null!;
        UserAccount trasher = null!;
        var spaces = m_session.QueryOver(() => space)
            .JoinEntityAlias(() => trasher, () => trasher.Id == space.TrashedById, JoinType.InnerJoin)
            .Where(() => space.TrashedAt != null && space.PurgedAt == null)
            .OrderBy(() => space.TrashedAt).Desc.ThenBy(() => space.Id).Asc
            .Select(Projections.Property(() => space.Id), Projections.Property(() => space.Name), Projections.Property(() => space.Icon),
                Projections.Property(() => space.Color), Projections.Property(() => space.TrashedAt), Projections.Property(() => space.TrashedById),
                Projections.Property(() => trasher.DisplayName))
            .Take(MaxSpaces).Future<object[]>();
        Page page = null!;
        Space pageSpace = null!;
        var pages = m_session.QueryOver(() => page)
            .JoinEntityAlias(() => pageSpace, () => pageSpace.Id == page.SpaceId && page.TrashBatchId == pageSpace.TrashBatchId, JoinType.InnerJoin)
            .Where(() => pageSpace.TrashedAt != null && pageSpace.PurgedAt == null && page.PurgedAt == null)
            .Select(Projections.Group(() => page.SpaceId), Projections.RowCount())
            .Future<object[]>();
        Vault vault = null!;
        Space vaultSpace = null!;
        var vaults = m_session.QueryOver(() => vault)
            .JoinEntityAlias(() => vaultSpace, () => vaultSpace.Id == vault.SpaceId, JoinType.InnerJoin)
            .Where(() => vaultSpace.TrashedAt != null && vaultSpace.PurgedAt == null && vault.ArchivedAt == null)
            .OrderBy(Projections.SqlFunction("lower", NHibernateUtil.String, Projections.Property(() => vault.Name))).Asc.ThenBy(() => vault.Id).Asc
            .Select(Projections.Property(() => vault.SpaceId), Projections.Property(() => vault.Name))
            .Future<object[]>();
        var counts = (await pages.GetEnumerableAsync(ct)).ToDictionary(x => (Guid)x[0], x => (int)x[1]);
        var names = (await vaults.GetEnumerableAsync(ct)).ToLookup(x => (Guid)x[0], x => (string)x[1]);
        return (await spaces.GetEnumerableAsync(ct)).Select(x => new TrashedSpaceItem((Guid)x[0], (string)x[1], (string)x[2], (string)x[3],
            DateTime.SpecifyKind((DateTime)x[4], DateTimeKind.Utc), (Guid)x[5], (string)x[6], counts.GetValueOrDefault((Guid)x[0]),
            [.. names[(Guid)x[0]]])).ToArray();
    }
}
