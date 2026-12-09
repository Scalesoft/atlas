using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.PageAccess.Domain;

namespace Atlas.Server.Features.PageAccess.Persistence;

public sealed class PageOpeningMap : ClassMapping<PageOpening>
{
    public PageOpeningMap()
    {
        Table("`PageAccessEvent`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.PageId);
        Property(x => x.RevisionId);
        Property(x => x.ActorId);
        Property(x => x.ShareLinkId);
        Property(x => x.Action);
        Property(x => x.Channel);
        Property(x => x.ApiTokenId);
        // The column default writes it (clock_timestamp()).
        Property(x => x.OccurredAt, m => { m.Type(NHibernate.NHibernateUtil.UtcDateTime); m.Insert(false); m.Update(false); });
    }
}
