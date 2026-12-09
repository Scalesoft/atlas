using Atlas.Server.Features.Auth.OpenIdConnect.Domain;
using Atlas.Server.Features.Hub.Domain;
using Atlas.Server.Features.Hub.Persistence;
using Atlas.Server.Features.Hub.Contracts;
using ISession = NHibernate.ISession;
using NHibernate.Linq;

namespace Atlas.Server.Features.Hub.Queries;

public sealed record FindHubLoginIdentity(Guid UserId, string Issuer, string Subject);
public sealed record ListDueHubIdentities;

/// <summary>When an identity is next due (HubIdentityJob's data schedule): now when <see cref="ListDueHubIdentities"/> lists one, else
/// the earliest NextAttemptAt of the verified ones; null without an enabled connection or identities.</summary>
public sealed record NextHubIdentityDue;
public sealed record GetHubHealth;

public sealed class HubIdentityQueriesHandler(ISession session)
{
    public async Task<HubHealthView?> Handle(GetHubHealth query, CancellationToken ct)
    {
        var config = await HubReads.CurrentAsync(session, ct);
        return config is null ? null : await HubSettingsReader.HealthAsync(session, config, ct);
    }

    public async Task<Guid?> Handle(FindHubLoginIdentity query, CancellationToken ct)
    {
        var connection = await HubReads.CurrentAsync(session, ct);
        if (connection is null || connection.Mode == HubConnectionMode.Disabled || connection.Issuer != query.Issuer) return null;
        var identity = await session.QueryOver<ExternalIdentity>()
            .Where(x => x.UserId == query.UserId && x.Issuer == query.Issuer && x.Subject == query.Subject && x.ActiveTo == null)
            .SingleOrDefaultAsync(ct);
        return identity?.Id;
    }

    public async Task<IReadOnlyList<Guid>> Handle(ListDueHubIdentities query, CancellationToken ct)
    {
        var connection = await HubReads.CurrentAsync(session, ct);
        if (connection is null || connection.Mode == HubConnectionMode.Disabled) return [];
        var now = await HubReads.NowAsync(session, ct);
        var active = session.Query<UserAccount>().Where(u => u.IsActive).Select(u => u.Id);
        var waiting = session.Query<HubIdentityState>().Where(s => s.ConnectionId == connection.ConnectionId
            && s.LastAttemptAt >= connection.ActiveFrom && s.NextAttemptAt > now);
        return (await session.Query<ExternalIdentity>()
            .Where(e => e.ActiveTo == null && e.Issuer == connection.Issuer && active.Contains(e.UserId)
                && !waiting.Any(s => s.ExternalIdentityId == e.Id))
            .OrderBy(e => e.Id).Select(e => e.Id).Take(HubSynchronizer.DueBatch).ToListAsync(ct)).ToArray();
    }

    public async Task<DateTime?> Handle(NextHubIdentityDue query, CancellationToken ct)
    {
        if ((await Handle(new ListDueHubIdentities(), ct)).Count > 0) return await HubReads.NowAsync(session, ct);
        var connection = await HubReads.CurrentAsync(session, ct);
        if (connection is null || connection.Mode == HubConnectionMode.Disabled) return null;
        var active = session.Query<UserAccount>().Where(u => u.IsActive).Select(u => u.Id);
        return await (from s in session.Query<HubIdentityState>()
                      join e in session.Query<ExternalIdentity>() on s.ExternalIdentityId equals e.Id
                      where e.ActiveTo == null && e.Issuer == connection.Issuer && active.Contains(e.UserId)
                          && s.ConnectionId == connection.ConnectionId && s.LastAttemptAt >= connection.ActiveFrom
                      select s.NextAttemptAt).MinAsync(ct);
    }
}
