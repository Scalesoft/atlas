using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Administration.Domain;

/// <summary>
/// The history of a group (UserGroupRevision) and its audit (group.created, group.renamed), in the transaction of the change with the
/// actor the caller passes. A writer of UserGroup calls <see cref="RecordAsync"/> after changing the entity and before the session
/// flushes it. Was TR_UserGroup_History and TR_UserGroupRevision_Audit until 3.6 (migration 2026110941).
/// </summary>
public static class GroupHistory
{
    public static async Task RecordAsync(ISession session, UserGroup group, Guid? actorId, CancellationToken ct)
    {
        if (session.ChangedProperties(group) is { Count: 0 })
        {
            return;
        }
        await session.FlushAsync(ct);
        var revisionId = Guid.NewGuid();
        var previous = await TemporalHistory.AppendAsync(session, r => r.GroupId == group.Id, (UserGroup g) => g.Id == group.Id,
            new UserGroupRevision { Id = revisionId, GroupId = group.Id, Name = group.Name, ChangedBy = actorId }, ct);
        if (previous is null || previous.Name != group.Name)
        {
            await AccessAuditLog.RecordAsync(session, actorId, previous is null ? "group.created" : "group.renamed", AccessAuditLog.GroupRevision, revisionId, ct);
        }
    }
}
