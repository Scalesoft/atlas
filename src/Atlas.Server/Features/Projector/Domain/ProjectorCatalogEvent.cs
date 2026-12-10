namespace Atlas.Server.Features.Projector.Domain;

/// <summary>The audit of a page marked as or removed from its space's catalog; append-only, never erased with the page.</summary>
public class ProjectorCatalogEvent
{
    public virtual long Id { get; set; }
    public virtual Guid PageId { get; set; }
    public virtual Guid ActorId { get; set; }
    public virtual bool IsCatalog { get; set; }
    public virtual string Channel { get; set; } = "";
    public virtual Guid? ApiTokenId { get; set; }
    public virtual DateTime OccurredAt { get; set; }
}
