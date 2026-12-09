namespace Atlas.Server.Features.Hub.Domain;

/// <summary>A Hub change behind an access audit event (HubHistory): a connection revision, a binding revision or an observed identity;
/// append-only, its id the audit's target.</summary>
public class HubChange
{
    public virtual long Id { get; set; }
    public virtual Guid ConnectionId { get; set; }
    public virtual Guid? GroupId { get; set; }
    public virtual Guid? UserId { get; set; }
    public virtual Guid? ExternalIdentityId { get; set; }
    public virtual string? ExternalUserId { get; set; }
    public virtual Guid? ConnectionRevisionId { get; set; }
    public virtual Guid? BindingRevisionId { get; set; }
    public virtual short? PreviousState { get; set; }
    public virtual short? CurrentState { get; set; }
    public virtual string Reason { get; set; } = "";
}
