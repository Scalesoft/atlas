using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Features.Hub.Domain;

/// <summary>A revision of a group's Hub binding (HubHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class HubGroupBindingRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid GroupId { get; set; }
    public virtual Guid ConnectionId { get; set; }
    public virtual string ExternalGroupId { get; set; } = "";
    public virtual bool Enabled { get; set; }
    public virtual bool GrantsWikiAdmin { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
