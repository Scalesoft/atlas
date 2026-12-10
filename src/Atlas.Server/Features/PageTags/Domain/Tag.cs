namespace Atlas.Server.Features.PageTags.Domain;

public class Tag
{
    public virtual Guid Id { get; set; }
    public virtual string Name { get; set; } = "";
    public virtual string NormalizedName { get; set; } = "";
    public virtual DateTime CreatedAt { get; set; }
    public virtual Guid CreatedById { get; set; }
    /// <summary>The tag this one went into (a merge of skills); its pages and readers then name that one.</summary>
    public virtual Guid? MergedIntoId { get; set; }
    /// <summary>The topic's own category (null: it inherits one or is „Nezařazeno“).</summary>
    public virtual Guid? CategoryId { get; set; }
}
