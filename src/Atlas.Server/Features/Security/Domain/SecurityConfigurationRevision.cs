using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Security.Domain;

/// <summary>A revision of a security configuration version (SecurityHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class SecurityConfigurationRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual long Version { get; set; }
    public virtual short ProxyHopLimit { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
