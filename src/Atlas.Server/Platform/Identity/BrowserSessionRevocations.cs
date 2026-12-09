using System.Security.Claims;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Identity;

/// <summary>Durable sign-out facts. A session stays revoked even after sliding cookie renewal or a server restart.</summary>
public static class BrowserSessionRevocations
{
    public static Guid? SessionId(ClaimsPrincipal? principal)
    {
        return Guid.TryParse(principal?.FindFirstValue("atlas_session"), out var id) ? id : null;
    }

    public static Task<bool> IsRevokedAsync(ISession session, Guid sessionId, CancellationToken ct)
    {
        return session.Query<RevokedBrowserSession>().AnyAsync(x => x.Id == sessionId, ct);
    }
}
