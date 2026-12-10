namespace Atlas.Server.Features.Collaboration.Domain;

/// <summary>A password reference the collaboration guard admitted into a generation of a page's live state (<see cref="CollaborationSecretReferences"/>).</summary>
public class CollaborationSecretReference
{
    public virtual Guid PageId { get; set; }
    public virtual Guid Generation { get; set; }
    public virtual Guid SecretId { get; set; }

    public override bool Equals(object? obj)
    {
        return obj is CollaborationSecretReference other && other.PageId == PageId && other.Generation == Generation && other.SecretId == SecretId;
    }

    public override int GetHashCode()
    {
        return HashCode.Combine(PageId, Generation, SecretId);
    }
}
