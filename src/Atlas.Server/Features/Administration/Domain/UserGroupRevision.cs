using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Administration.Domain;

/// <summary>A revision of a group's name (GroupHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class UserGroupRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid GroupId { get; set; }
    public virtual string Name { get; set; } = "";
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
