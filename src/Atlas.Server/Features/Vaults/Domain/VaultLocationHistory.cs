using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Vaults.Domain;

/// <summary>
/// The history of a vault location (VaultLocationRevision), written in the transaction of the change with the actor the caller passes.
/// The protected password is not copied: a revision records whether one is stored and whether this change replaced it. A writer calls
/// <see cref="RecordAsync"/> after changing the location and before the session flushes it. Was TR_VaultLocation_History until 3.6
/// (migration 2026110942); SecurityAuditPinTests keeps the rows as the trigger wrote them.
/// </summary>
public static class VaultLocationHistory
{
    public static async Task RecordAsync(ISession session, VaultLocation location, Guid? actorId, CancellationToken ct)
    {
        var changed = session.ChangedProperties(location);
        if (changed is { Count: 0 })
        {
            return;
        }
        await session.FlushAsync(ct);
        // The location was just flushed: the revision copies it as it is written, never its password.
        await TemporalHistory.AppendAsync(session, r => r.LocationId == location.Id, (VaultLocation l) => l.Id == location.Id, new VaultLocationRevision
        {
            Id = Guid.NewGuid(), LocationId = location.Id, Name = location.Name, Kind = location.Kind, Root = location.Root, Username = location.Username,
            Domain = location.Domain, HasPassword = location.ProtectedPassword is not null,
            PasswordChanged = changed?.Contains(nameof(VaultLocation.ProtectedPassword)) == true, ArchivedAt = location.ArchivedAt, ChangedBy = actorId,
        }, ct);
    }
}
