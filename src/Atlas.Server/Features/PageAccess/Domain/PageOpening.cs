namespace Atlas.Server.Features.PageAccess.Domain;

/// <summary>A delivery of a page to a reader or through a share link (PageAccessAudit): a PageAccessEvent row, append-only; its time is
/// the database's (column default).</summary>
public class PageOpening
{
    public virtual long Id { get; set; }
    public virtual Guid PageId { get; set; }
    public virtual Guid RevisionId { get; set; }
    public virtual Guid? ActorId { get; set; }
    public virtual Guid? ShareLinkId { get; set; }
    public virtual string Action { get; set; } = "";
    public virtual string? Channel { get; set; }
    public virtual Guid? ApiTokenId { get; set; }
    public virtual DateTime OccurredAt { get; set; }
}
