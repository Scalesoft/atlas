using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Security.Domain;

/// <summary>
/// The history of the security configuration (SecurityConfigurationRevision) and of trusted addresses (TrustedAddressRevision) with
/// their audit, written in the transaction of the change with the actor the caller passes. A writer calls these after changing the
/// entity and before the session flushes it. Was TR_SecurityConfiguration_History, TR_TrustedAddress_History and their audit triggers
/// until 3.6 (migration 2026110942); SecurityAuditPinTests keeps the rows as the triggers wrote them. The version rules themselves
/// (a change increments Version by one) are IntegrityRules'.
/// </summary>
public static class SecurityHistory
{
    /// <summary>A new configuration version: its revision, and security.proxy_hops_changed when the hop limit differs from the
    /// previous version's. Nothing when Version did not change.</summary>
    public static async Task ConfigurationAsync(ISession session, SecurityConfiguration configuration, Guid? actorId, CancellationToken ct)
    {
        if (session.ChangedProperties(configuration) is { } changed && !changed.Contains(nameof(SecurityConfiguration.Version)))
        {
            return;
        }
        await session.FlushAsync(ct);
        var revisionId = Guid.NewGuid();
        var previous = await TemporalHistory.AppendAsync(session, r => true, (SecurityConfiguration c) => c.Id == configuration.Id,
            new SecurityConfigurationRevision { Id = revisionId, Version = configuration.Version, ProxyHopLimit = configuration.ProxyHopLimit, ChangedBy = actorId }, ct);
        if (previous is not null && previous.Version == configuration.Version - 1 && previous.ProxyHopLimit != configuration.ProxyHopLimit)
        {
            await AccessAuditLog.RecordAsync(session, actorId, "security.proxy_hops_changed", AccessAuditLog.SecurityRevision, revisionId, ct);
        }
    }

    /// <summary>A new or changed trusted address: its revision, with the configuration version the change activated (flush the new
    /// version first), and trusted_network.* or trusted_proxy.* created, updated or removed (archived). Nothing when it did not change.</summary>
    public static async Task AddressAsync(ISession session, TrustedAddress address, Guid? actorId, CancellationToken ct)
    {
        if (session.ChangedProperties(address) is { Count: 0 })
        {
            return;
        }
        await session.FlushAsync(ct);
        // The address and the configuration version its change activated were just flushed; the revision copies them as written.
        var version = (await session.GetAsync<SecurityConfiguration>((short)1, ct))?.Version
            ?? throw new InvalidOperationException("The security configuration is missing.");
        var revisionId = Guid.NewGuid();
        var previous = await TemporalHistory.AppendAsync(session, r => r.AddressId == address.Id, (TrustedAddress a) => a.Id == address.Id, new TrustedAddressRevision
        {
            Id = revisionId, AddressId = address.Id, Purpose = address.Purpose, Name = address.Name, Kind = address.Kind, Range = address.Range,
            IsActive = address.IsActive, ArchivedAt = address.ArchivedAt, ConfigurationVersion = version, ChangedBy = actorId,
        }, ct);
        var action = (address.Purpose == TrustedAddress.NetworkPurpose ? "trusted_network." : "trusted_proxy.")
            + (previous is null ? "created" : address.ArchivedAt is not null ? "removed" : "updated");
        await AccessAuditLog.RecordAsync(session, actorId, action, AccessAuditLog.TrustedAddressRevision, revisionId, ct);
    }
}
