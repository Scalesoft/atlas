using Atlas.Server.Platform.Persistence;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Platform.Objects;

/// <summary>The audit of one permanent delete (ObjectPurge.AuditAsync): append-only, referenced by the access audit (IntegrityRules).</summary>
public class ObjectPurgeEvent
{
    public virtual Guid Id { get; set; }
    public virtual Guid ObjectId { get; set; }
    public virtual string TypeId { get; set; } = "";
    public virtual string Scope { get; set; } = "";
    public virtual Guid? SpaceId { get; set; }
    public virtual string? Title { get; set; }
    public virtual Guid PurgedById { get; set; }
    public virtual DateTime PurgedAt { get; set; }
    public virtual string? Detail { get; set; }
}

public sealed class ObjectPurgeEventMap : ClassMapping<ObjectPurgeEvent>
{
    public ObjectPurgeEventMap()
    {
        Table("`ObjectPurgeEvent`");
        Mutable(false);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.ObjectId);
        Property(x => x.TypeId);
        Property(x => x.Scope);
        Property(x => x.SpaceId);
        Property(x => x.Title);
        Property(x => x.PurgedById);
        Property(x => x.PurgedAt, m => m.Type(NHibernate.NHibernateUtil.UtcDateTime));
        Property(x => x.Detail, m => m.Type<JsonbText>());
    }
}
