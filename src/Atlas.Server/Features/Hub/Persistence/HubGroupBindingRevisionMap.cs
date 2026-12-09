using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Hub.Domain;

namespace Atlas.Server.Features.Hub.Persistence;

public sealed class HubGroupBindingRevisionMap : ClassMapping<HubGroupBindingRevision>
{
    public HubGroupBindingRevisionMap()
    {
        Table("`HubGroupBindingRevision`");
        // Closing an interval writes "ActiveTo" alone: the runtime database role may update nothing else (RuntimeDatabaseRole).
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.GroupId);
        Property(x => x.ConnectionId);
        Property(x => x.ExternalGroupId, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.Enabled);
        Property(x => x.GrantsWikiAdmin);
        Property(x => x.ChangedBy);
        Property(x => x.ActiveFrom, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ActiveTo, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
