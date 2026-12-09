using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.ApiActivity.Domain;

namespace Atlas.Server.Features.ApiActivity.Persistence;

public sealed class ApiActivityRecordMap : ClassMapping<ApiActivityRecord>
{
    public ApiActivityRecordMap()
    {
        Table("`ApiActivity`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.OccurredAt, m => { m.Type(NHibernateUtil.UtcDateTime); m.Insert(false); m.Update(false); });
        Property(x => x.ActorId);
        Property(x => x.TokenId);
        Property(x => x.Channel);
        Property(x => x.Operation);
        Property(x => x.PageId);
        Property(x => x.SpaceId);
        Property(x => x.Outcome);
        Property(x => x.ResultVersion);
        Property(x => x.RequestId);
    }
}
