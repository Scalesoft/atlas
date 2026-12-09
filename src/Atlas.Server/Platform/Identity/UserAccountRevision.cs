using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Platform.Identity;

/// <summary>A revision of an account's metadata (AccountHistory): append-only, only its ActiveTo is written once to close it.</summary>
public class UserAccountRevision : IRevision
{
    public virtual Guid Id { get; set; }
    public virtual Guid UserId { get; set; }
    public virtual string Username { get; set; } = "";
    public virtual string DisplayName { get; set; } = "";
    public virtual string? Email { get; set; }
    public virtual bool IsActive { get; set; }
    public virtual bool IsWikiAdmin { get; set; }
    public virtual Guid? ChangedBy { get; set; }
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
