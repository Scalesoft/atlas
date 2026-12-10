using Atlas.Server.Platform.Events;
using Atlas.Server.Features.Pages.Domain;
using Atlas.Server.Platform.Resources;
using NHibernate;
using NHibernate.Criterion;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Entities.Commands;

/// <summary>The catalog's full rebuild in one transaction (<see cref="EntityCatalogRebuildJob"/>): ContentRevised <c>rebuild</c> of every
/// resource that holds a contact: every contact, and every page whose working or published revision mentions one.</summary>
public sealed record AnnounceCatalogRebuild;

public sealed class AnnounceCatalogRebuildHandler(ISession session, Outbox outbox)
{
    /// <returns>How many resources were announced.</returns>
    public async Task<int> Handle(AnnounceCatalogRebuild command, CancellationToken ct)
    {
        ContentResource resource = null!;
        Page page = null!;
        PageRevision revision = null!;
        // A page whose working or published revision holds a contact snapshot (a cheap text test; the refresh reads them for real).
        var holdsContact = QueryOver.Of(() => revision)
            .JoinEntityAlias(() => page, () => page.Id == revision.PageId && (revision.ActiveTo == null || revision.Id == page.PublishedRevisionId),
                NHibernate.SqlCommand.JoinType.InnerJoin)
            .Where(() => page.Id == resource.Id)
            .And(Restrictions.Like(Projections.Property(() => revision.ContentJson), "\"contact", MatchMode.Anywhere))
            .Select(_ => revision.Id);
        var resources = await session.QueryOver(() => resource)
            .Where(Restrictions.Or(Restrictions.Where(() => resource.TypeId == "atlas.contact"),
                Restrictions.And(Restrictions.Where(() => resource.TypeId == "atlas.page"), Subqueries.Exists(holdsContact.DetachedCriteria))))
            .OrderBy(() => resource.Id).Asc
            .Select(Projections.Property(() => resource.Id), Projections.Property(() => resource.TypeId)).ListAsync<object[]>(ct);
        foreach (var announced in resources)
        {
            outbox.ContentRebuilt((Guid)announced[0], (string)announced[1]);
        }
        return resources.Count;
    }
}
