using Atlas.Server.Features.Notifications.Domain;
using NHibernate;
using NHibernate.Mapping.ByCode;
using NHibernate.Mapping.ByCode.Conformist;

namespace Atlas.Server.Features.Notifications.Persistence;

public sealed class NotificationMap : ClassMapping<Notification>
{
    public NotificationMap()
    {
        Table("`Notification`");
        // The producer merges events into a row in one statement (NotificationRequestedHandler); a read changes only ReadAt.
        DynamicUpdate(true);
        Id(x => x.Id, m => { m.Column("`Id`"); m.Generator(Generators.Assigned); });
        Property(x => x.RecipientId);
        Property(x => x.Kind);
        Property(x => x.SubjectId);
        Property(x => x.Anchor);
        Property(x => x.AggregationKey);
        Property(x => x.ActorId);
        Property(x => x.EventCount);
        Property(x => x.LastMessageId);
        Property(x => x.CreatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.UpdatedAt, m => m.Type(NHibernateUtil.UtcDateTime));
        Property(x => x.ReadAt, m => m.Type(NHibernateUtil.UtcDateTime));
    }
}

public sealed class NotificationPreferenceMap : ClassMapping<NotificationPreference>
{
    public NotificationPreferenceMap()
    {
        Table("`NotificationPreference`");
        Mutable(false);
        ComposedId(m =>
        {
            m.Property(x => x.UserId, p => p.Column("`UserId`"));
            m.Property(x => x.Kind, p => p.Column("`Kind`"));
        });
    }
}
