using FluentMigrator;
using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;
using Atlas.Server.Features.Boards.Domain;

namespace Atlas.Server.Features.Boards.Persistence;

[Migration(2026121010, "The live document of a board block and its update log")]
public sealed class BoardItemCollaborationMigration() : EmbeddedSchemaMigration("2026121010_board_item_collaboration.sql");

public sealed class BoardItemCollaborationMap : ClassMapping<BoardItemCollaboration>
{
    public BoardItemCollaborationMap()
    {
        Table("`BoardItemCollaboration`");
        DynamicUpdate(true); // moving a sequence does not rewrite the state
        Id(x => x.ItemId, m =>
        {
            m.Column("`ItemId`");
            m.Generator(Generators.Assigned);
        });
        Property(x => x.Generation);
        Property(x => x.Sequence);
        Property(x => x.SnapshotSequence);
        Property(x => x.LastSavedSequence);
        Property(x => x.SchemaJson, m => m.Type(NHibernateUtil.StringClob));
        Property(x => x.State, m => { m.Type(NHibernateUtil.BinaryBlob); m.Lazy(true); });
        Property(x => x.UpdatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}

public sealed class BoardItemCollaborationUpdateMap : ClassMapping<BoardItemCollaborationUpdate>
{
    public BoardItemCollaborationUpdateMap()
    {
        Table("`BoardItemCollaborationUpdate`");
        ComposedId(id =>
        {
            id.Property(x => x.ItemId, m => m.Column("`ItemId`"));
            id.Property(x => x.Generation, m => m.Column("`Generation`"));
            id.Property(x => x.Sequence, m => m.Column("`Sequence`"));
        });
        Property(x => x.ClientUpdateId);
        Property(x => x.UserId);
        Property(x => x.ReceivedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.Payload, m => m.Type(NHibernateUtil.BinaryBlob));
    }
}
