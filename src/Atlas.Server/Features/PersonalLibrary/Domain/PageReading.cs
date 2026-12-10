namespace Atlas.Server.Features.PersonalLibrary.Domain;

/// <summary>One counted read of a page by an account (readership): at most one a minute per account and page.</summary>
public class PageReading
{
    public virtual Guid Id { get; set; }
    public virtual Guid PageId { get; set; }
    public virtual Guid UserId { get; set; }
    public virtual DateTime ViewedAt { get; set; }
}
