using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Platform.Identity;

/// <summary>A revision of whether a page has access of its own (PageAccessModeHistory): append-only, only its ActiveTo is written once to close it (TemporalHistory).</summary>
public class PageAccessModeRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid PageId { get; set; }
    public virtual bool OwnAccess { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
