using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Auth.Developer.Queries;

public sealed class FindDeveloperAccountHandler
{
    private readonly ISession m_session;

    public FindDeveloperAccountHandler(ISession session)
    {
        m_session = session;
    }

    public async Task<UserAccount> Handle(FindDeveloperAccount query, CancellationToken ct)
    {
        if (await m_session.GetAsync<Workspace>(1, ct) is null)
        {
            throw new ApiException(409, "Nejprve dokončete úvodní nastavení.", "setup_required");
        }
        // The account's age is its first revision (the history row is written beside it on insert); the id only breaks ties, so the
        // choice stays the same from one sign-in to the next.
        var id = await m_session.Query<UserAccount>().Where(u => u.IsActive && u.IsWikiAdmin)
            .OrderBy(u => m_session.Query<UserAccountRevision>().Where(r => r.UserId == u.Id).Min(r => (DateTime?)r.ActiveFrom)).ThenBy(u => u.Id)
            .Select(u => (Guid?)u.Id).FirstOrDefaultAsync(ct);
        return id is { } found
            ? await m_session.GetAsync<UserAccount>(found, ct)
            : throw new ApiException(409, "Wiki nemá žádného aktivního správce, za kterého by se šlo přihlásit.", "no_admin");
    }
}
