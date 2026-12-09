using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Platform.Identity.Persistence;

public sealed class RevokedBrowserSessionMap : ClassMapping<RevokedBrowserSession>
{
    public RevokedBrowserSessionMap()
    {
        Table("`RevokedBrowserSession`");
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.UserId);
        // The column default writes it (now()); never re-read after the insert.
        Property(x => x.RevokedAt, m => { m.Type(NHibernateUtil.UtcDateTime); m.Insert(false); m.Update(false); });
    }
}
