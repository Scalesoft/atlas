using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Hub.Domain;

/// <summary>
/// The Hub's audit facts (HubChange, each with its AccessAuditEvent) and the history of its group bindings (HubGroupBindingRevision),
/// written in the transaction of the change with the actor the caller passes (null: the synchronization). Writers call these after
/// changing the entity and before the session flushes it. Was TR_HubConnectionRevision_Audit, TR_HubGroupBinding_History,
/// TR_HubGroupBindingRevision_Audit, TR_HubIdentityState_Audit and the issuer guard until 3.6 (migration 2026110943); HubAuditPinTests
/// keeps the rows as the triggers wrote them. The identity rules of bindings and identity states are IntegrityRules'.
/// </summary>
public static class HubHistory
{
    /// <summary>A new connection revision (the caller saved it, not flushed): connection.created or connection.updated, by its author.
    /// A connection keeps its issuer: a revision of another issuer is refused, under the connection's row lock.</summary>
    public static async Task ConnectionAsync(ISession session, HubConnectionRevision revision, CancellationToken ct)
    {
        await session.FlushAsync(ct);
        // Revisions of one connection are serialized on its identity row, the first one included.
        await session.GetForUpdateAsync<HubConnection>(revision.ConnectionId, ct);
        var issuers = await session.QueryOver<HubConnectionRevision>().Where(x => x.ConnectionId == revision.ConnectionId && x.Id != revision.Id)
            .Select(x => x.Issuer).ListAsync<string>(ct);
        if (issuers.Any(issuer => issuer != revision.Issuer))
        {
            throw new InvalidOperationException("A Hub connection cannot change issuer");
        }
        await RecordAsync(session, revision.ChangedById, "hub.connection.changed", new HubChange
        {
            ConnectionId = revision.ConnectionId, ConnectionRevisionId = revision.Id, Reason = issuers.Count > 0 ? "connection.updated" : "connection.created",
        }, ct);
    }

    /// <summary>A new or changed binding: its revision and binding.attached or binding.updated. Nothing when it did not change.</summary>
    public static async Task BindingAsync(ISession session, HubGroupBinding binding, Guid? actorId, CancellationToken ct)
    {
        // Compared with the current revision, not the session: the binding was just flushed, the revision copies it as written.
        await session.FlushAsync(ct);
        var revisionId = Guid.NewGuid();
        var previous = await TemporalHistory.AppendAsync(session, r => r.GroupId == binding.GroupId, (HubGroupBinding b) => b.GroupId == binding.GroupId,
            new HubGroupBindingRevision
            {
                Id = revisionId, GroupId = binding.GroupId, ConnectionId = binding.ConnectionId, ExternalGroupId = binding.ExternalGroupId,
                Enabled = binding.Enabled, GrantsWikiAdmin = binding.GrantsWikiAdmin, ChangedBy = actorId,
            }, ct,
            unchanged: open => open.ConnectionId == binding.ConnectionId && open.ExternalGroupId == binding.ExternalGroupId
                && open.Enabled == binding.Enabled && open.GrantsWikiAdmin == binding.GrantsWikiAdmin);
        if (previous is not null && previous.ActiveTo is null)
        {
            return;
        }
        await RecordAsync(session, actorId, "hub.binding.changed", new HubChange
        {
            ConnectionId = binding.ConnectionId, GroupId = binding.GroupId, BindingRevisionId = revisionId,
            Reason = previous is null ? "binding.attached" : "binding.updated",
        }, ct);
    }

    /// <summary>An observed identity whose upstream account state changed from <paramref name="previous"/> (null: a new state, audited
    /// unless unverified): identity.observed with the previous and current state.</summary>
    public static async Task IdentityAsync(ISession session, HubIdentityState state, HubUpstreamAccountState? previous, Guid? actorId,
        CancellationToken ct)
    {
        if (state.UpstreamAccountState == (previous ?? HubUpstreamAccountState.Unverified))
        {
            return;
        }
        await session.FlushAsync(ct);
        await RecordAsync(session, actorId, "hub.identity.changed", new HubChange
        {
            ConnectionId = state.ConnectionId, UserId = state.UserId, ExternalIdentityId = state.ExternalIdentityId, ExternalUserId = state.ExternalUserId,
            PreviousState = (short?)previous, CurrentState = (short)state.UpstreamAccountState, Reason = "identity.observed",
        }, ct);
    }

    private static async Task RecordAsync(ISession session, Guid? actorId, string action, HubChange change, CancellationToken ct)
    {
        await session.SaveAsync(change, ct);
        await AccessAuditLog.RecordAsync(session, actorId, action, AccessAuditLog.HubChange, change.Id, ct);
    }
}
