using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Hub.Domain;

namespace Atlas.Server.Features.Hub.Persistence;

public sealed class HubChangeMap : ClassMapping<HubChange>
{
    public HubChangeMap()
    {
        Table("`HubChange`");
        Mutable(false);
        DynamicInsert(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.ConnectionId);
        Property(x => x.GroupId);
        Property(x => x.UserId);
        Property(x => x.ExternalIdentityId);
        Property(x => x.ExternalUserId, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.ConnectionRevisionId);
        Property(x => x.BindingRevisionId);
        Property(x => x.PreviousState);
        Property(x => x.CurrentState);
        Property(x => x.Reason);
    }
}
