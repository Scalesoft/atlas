using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Security.Domain;

/// <summary>A revision of a trusted address (SecurityHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class TrustedAddressRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid AddressId { get; set; }
    public virtual string Purpose { get; set; } = "";
    public virtual string Name { get; set; } = "";
    public virtual string? Kind { get; set; }
    public virtual string Range { get; set; } = "";
    public virtual bool IsActive { get; set; }
    public virtual DateTime? ArchivedAt { get; set; }
    public virtual long ConfigurationVersion { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
