using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Vaults.Domain;

namespace Atlas.Server.Features.Vaults.Persistence;

public sealed class VaultLocationRevisionMap : ClassMapping<VaultLocationRevision>
{
    public VaultLocationRevisionMap()
    {
        Table("`VaultLocationRevision`");
        // Closing an interval writes "ActiveTo" alone: the runtime database role may update nothing else (RuntimeDatabaseRole).
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.LocationId);
        Property(x => x.Name);
        Property(x => x.Kind);
        Property(x => x.Root);
        Property(x => x.Username);
        Property(x => x.Domain);
        Property(x => x.HasPassword);
        Property(x => x.PasswordChanged);
        Property(x => x.ArchivedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ChangedBy);
        Property(x => x.ActiveFrom, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ActiveTo, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
