namespace Atlas.Server.Features.PageDecorations.Domain;

public class PageDecoration
{
    public virtual Guid PageId { get; set; }
    public virtual Guid RevisionId { get; set; }
    public virtual string? Icon { get; set; }
    public virtual string? Color { get; set; }
    /// <summary>5.3 header image: Inherit (the space's setting), Catalog (a drawing, <see cref="HeaderCatalogKey"/>), Attachment (an image
    /// attached to this page, <see cref="HeaderAttachmentId"/>, shown as it is unless <see cref="HeaderTinted"/>) or None.</summary>
    public virtual PageHeaderImage HeaderImage { get; set; } = PageHeaderImage.Inherit;
    public virtual string? HeaderCatalogKey { get; set; }
    public virtual Guid? HeaderAttachmentId { get; set; }
    public virtual bool HeaderTinted { get; set; }
}

public enum PageHeaderImage { Inherit, Catalog, Attachment, None }
