using Atlas.Server.Features.Projector.Domain;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Projector.Persistence;

public sealed class ProjectorCatalogEventMap : ClassMapping<ProjectorCatalogEvent>
{
    public ProjectorCatalogEventMap()
    {
        Table("`ProjectorCatalogEvent`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.PageId);
        Property(x => x.ActorId);
        Property(x => x.IsCatalog);
        Property(x => x.Channel);
        Property(x => x.ApiTokenId);
        // The column default writes it (clock_timestamp()).
        Property(x => x.OccurredAt, m => { m.Type(NHibernate.NHibernateUtil.UtcDateTime); m.Insert(false); m.Update(false); });
    }
}
