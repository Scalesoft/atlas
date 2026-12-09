using System.Security.Claims;
using Atlas.Server.Features.Security.Domain;
using Atlas.Server.Features.Security.Reauth;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Security.Commands;

/// <summary>
/// Sign-out durably revokes its browser session and ends its re-authentication window. The account lock serializes it with
/// protected operations; after commit, live collaboration revalidates the retained session proof.
/// </summary>
public sealed class EndReauthWindowHandler
{
    private readonly ISession m_session;
    private readonly IHttpContextAccessor m_http;
    private readonly IAtlasLocks m_locks;
    private readonly AccessChanges m_accessChanges;

    public EndReauthWindowHandler(ISession session, IHttpContextAccessor http, IAtlasLocks locks, AccessChanges accessChanges)
    {
        m_session = session;
        m_http = http;
        m_locks = locks;
        m_accessChanges = accessChanges;
    }

    public async Task Handle(EndReauthWindow command, CancellationToken ct)
    {
        var sessionId = ReauthProofs.SessionOf(m_http.HttpContext);
        if (sessionId is null || !Guid.TryParse(m_http.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
        {
            return;
        }
        await m_locks.AcquireContentSharedAsync(ct);
        if (!await m_locks.LockAccountForUpdateAsync(userId, ct))
        {
            return;
        }
        if (Guid.TryParse(sessionId, out var browserSessionId))
        {
            // Once: the account row held above serializes sign-outs of the account's sessions.
            if (await m_session.GetAsync<RevokedBrowserSession>(browserSessionId, ct) is null)
            {
                await m_session.SaveAsync(new RevokedBrowserSession { Id = browserSessionId, UserId = userId }, ct);
            }
            m_accessChanges.Changed();
        }
        await m_session.Query<ReauthChallenge>()
            .Where(x => x.UserId == userId && x.SessionId == sessionId && x.VerifiedAt != null && x.WindowClosedAt == null)
            .UpdateBuilder().Set(x => x.WindowClosedAt, x => DatabaseTime.Transaction()).UpdateAsync(ct);
    }
}
