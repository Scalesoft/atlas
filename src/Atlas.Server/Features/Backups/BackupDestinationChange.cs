using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Backups;

/// <summary>A changed backup destination or an archive download, behind its access audit event; append-only, its time the database's.</summary>
public class BackupDestinationChange
{
    public virtual long Id { get; set; }
    public virtual Guid ActorId { get; set; }
    public virtual string Kind { get; set; } = "";
    public virtual string Destination { get; set; } = "";
    public virtual DateTime OccurredAt { get; set; }
}

public sealed class BackupDestinationChangeMap : ClassMapping<BackupDestinationChange>
{
    public BackupDestinationChangeMap()
    {
        Table("`BackupDestinationChange`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Identity); });
        Property(x => x.ActorId);
        Property(x => x.Kind);
        Property(x => x.Destination);
        // The column default writes it (clock_timestamp()).
        Property(x => x.OccurredAt, m => { m.Type(NHibernateUtil.UtcDateTime); m.Insert(false); m.Update(false); });
    }
}
