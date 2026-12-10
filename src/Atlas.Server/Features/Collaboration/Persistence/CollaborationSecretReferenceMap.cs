using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Collaboration.Domain;

namespace Atlas.Server.Features.Collaboration.Persistence;

public sealed class CollaborationSecretReferenceMap : ClassMapping<CollaborationSecretReference>
{
    public CollaborationSecretReferenceMap()
    {
        Table("`CollaborationSecretReference`");
        ComposedId(id =>
        {
            id.Property(x => x.PageId, m => m.Column("`PageId`"));
            id.Property(x => x.Generation, m => m.Column("`Generation`"));
            id.Property(x => x.SecretId, m => m.Column("`SecretId`"));
        });
    }
}
