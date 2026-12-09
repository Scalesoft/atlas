using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Vaults.Domain;

/// <summary>A revision of a vault location, without its password (VaultLocationHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class VaultLocationRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid LocationId { get; set; }
    public virtual string Name { get; set; } = "";
    public virtual string Kind { get; set; } = "";
    public virtual string Root { get; set; } = "";
    public virtual string Username { get; set; } = "";
    public virtual string Domain { get; set; } = "";
    public virtual bool HasPassword { get; set; }
    public virtual bool PasswordChanged { get; set; }
    public virtual DateTime? ArchivedAt { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
