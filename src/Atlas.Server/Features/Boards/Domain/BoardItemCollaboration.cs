namespace Atlas.Server.Features.Boards.Domain;

/// <summary>
/// The live document of a board block (F2, <c>board-item:{ItemId}:{Generation}</c>): born at the block's first edit, dropped with
/// the block or when something other than the document rewrites its <c>props.block</c>. The block's content is still its
/// <c>props.block</c>; this row holds only the Yjs state between the propagations into it.
/// </summary>
public class BoardItemCollaboration
{
    public virtual Guid ItemId { get; set; }
    public virtual Guid Generation { get; set; }
    public virtual long Sequence { get; set; }
    public virtual long SnapshotSequence { get; set; }
    /// <summary>The sequence propagated into the item's <c>props.block</c>: everything above it is unsaved.</summary>
    public virtual long LastSavedSequence { get; set; }
    public virtual string? SchemaJson { get; set; }
    /// <summary>The stored Yjs state at <see cref="SnapshotSequence"/>; null until the document is seeded.</summary>
    public virtual byte[]? State { get; set; }
    public virtual DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>One durable update of a block's live document. The composite key is the identifier, so NHibernate needs value equality.</summary>
public class BoardItemCollaborationUpdate
{
    public virtual Guid ItemId { get; set; }
    public virtual Guid Generation { get; set; }
    public virtual long Sequence { get; set; }
    public virtual Guid ClientUpdateId { get; set; }
    public virtual Guid UserId { get; set; }
    public virtual DateTime ReceivedAt { get; set; }
    public virtual byte[] Payload { get; set; } = [];

    public override bool Equals(object? obj)
    {
        return obj is BoardItemCollaborationUpdate other && other.ItemId == ItemId && other.Generation == Generation && other.Sequence == Sequence;
    }

    public override int GetHashCode()
    {
        return HashCode.Combine(ItemId, Generation, Sequence);
    }
}
