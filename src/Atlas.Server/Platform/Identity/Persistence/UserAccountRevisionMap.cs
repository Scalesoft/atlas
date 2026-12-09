using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Platform.Identity.Persistence;

public sealed class UserAccountRevisionMap : ClassMapping<UserAccountRevision>
{
    public UserAccountRevisionMap()
    {
        Table("`UserAccountRevision`");
        // Closing an interval writes "ActiveTo" alone: the runtime database role may update nothing else (RuntimeDatabaseRole).
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.UserId);
        Property(x => x.Username);
        Property(x => x.DisplayName);
        Property(x => x.Email);
        Property(x => x.IsActive);
        Property(x => x.IsWikiAdmin);
        Property(x => x.ChangedBy);
        Property(x => x.ActiveFrom, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ActiveTo, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
