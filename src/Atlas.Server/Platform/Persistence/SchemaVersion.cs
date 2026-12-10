using NHibernate;
using NHibernate.Linq;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Persistence;

/// <summary>An applied schema migration (the migrator writes them); read for the newest version.</summary>
public class SchemaVersion
{
    public virtual long Version { get; set; }
    public virtual DateTime AppliedAt { get; set; }

    /// <summary>The newest applied version; 0 before any.</summary>
    public static async Task<long> CurrentAsync(ISession session, CancellationToken ct)
        => await session.Query<SchemaVersion>().MaxAsync(x => (long?)x.Version, ct) ?? 0;
}

public sealed class SchemaVersionMap : ClassMapping<SchemaVersion>
{
    public SchemaVersionMap()
    {
        Table("`SchemaVersion`");
        Mutable(false);
        Id(x => x.Version, m => { m.Column("`Version`"); m.Generator(Generators.Assigned); });
        Property(x => x.AppliedAt, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}
