namespace Atlas.Server.Features.Notifications.Domain;

/// <summary>One item of an account's inbox: the events of one aggregation key, counted until it is read (inbox spec §3).</summary>
public class Notification
{
    public virtual Guid Id { get; set; }
    public virtual Guid RecipientId { get; set; }
    public virtual string Kind { get; set; } = "";
    public virtual Guid SubjectId { get; set; }
    public virtual string? Anchor { get; set; }
    public virtual string AggregationKey { get; set; } = "";
    public virtual Guid? ActorId { get; set; }
    public virtual int EventCount { get; set; }
    public virtual Guid? LastMessageId { get; set; }
    public virtual DateTime CreatedAt { get; set; }
    public virtual DateTime UpdatedAt { get; set; }
    public virtual DateTime? ReadAt { get; set; }
}

/// <summary>A kind of notification the account switched off; no row is on.</summary>
public class NotificationPreference
{
    public virtual Guid UserId { get; set; }
    public virtual string Kind { get; set; } = "";

    public override bool Equals(object? obj) => obj is NotificationPreference other && other.UserId == UserId && other.Kind == Kind;

    public override int GetHashCode() => HashCode.Combine(UserId, Kind);
}
