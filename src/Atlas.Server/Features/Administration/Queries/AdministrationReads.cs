using Atlas.Server.Features.Administration.Contracts;
using NHibernate.Linq;
using Atlas.Server.Features.Hub.Domain;
using Atlas.Server.Features.Administration.Domain;
using Atlas.Server.Features.Search.Domain;
using NHibernate;
using NHibernate.Criterion;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Administration.Queries;

internal static class AdministrationReads
{
    /// <summary>Every administration list is capped at the same page size the ADO.NET slice used.</summary>
    public const int PageLimit = 1000;

    /// <summary>Every typed word in the display name or the username, case and diacritics aside („novakova“ finds „Nováková“), as the
    /// other people lookups compare (SearchText.LookupWords). PostgreSQL's default LIKE escape is the backslash, so a typed %, _ or \
    /// matches itself. Null when nothing is typed.</summary>
    public static ICriterion? Search(string? text, string? account = null)
    {
        var words = SearchText.LookupWords(text);
        if (words.Length == 0) return null;
        var all = Restrictions.Conjunction();
        foreach (var word in words)
        {
            var pattern = "%" + word.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
            all.Add(Restrictions.Or(Restrictions.Like(Folded(Of(account, "DisplayName")), pattern), Restrictions.Like(Folded(Of(account, "Username")), pattern)));
        }
        return all;
    }

    /// <summary>lower(unaccent(property)): a name as the search folds it (the escaped pattern keeps PostgreSQL's backslash escape).</summary>
    private static string Of(string? alias, string property) => alias is null ? property : alias + "." + property;

    private static IProjection Folded(string property) => Projections.SqlFunction("lower", NHibernateUtil.String,
        Projections.SqlFunction("unaccent", NHibernateUtil.String, Projections.Property(property)));

    public static async Task<UserSummary> UserAsync(ISession session, Guid id, CancellationToken ct)
    {
        var user = await session.QueryOver<AdministrationUserView>().Where(x => x.Id == id).SingleOrDefaultAsync(ct);
        return user?.ToSummary() ?? throw new ApiException(404, "Uživatel nebyl nalezen.");
    }

    public static async Task<GroupSummary> GroupAsync(ISession session, Guid id, CancellationToken ct)
    {
        var group = (await GroupsAsync(session, id, 1, ct)).SingleOrDefault();
        return group?.ToSummary() ?? throw new ApiException(404, "Skupina nebyla nalezena.");
    }

    /// <summary>Groups by name with their current revision and, when bound, the Hub connection's address; one group or all of them.
    /// The open connection revisions are few and read beside, in the same round trip.</summary>
    public static async Task<IReadOnlyList<AdministrationGroupView>> GroupsAsync(ISession session, Guid? id, int take, CancellationToken ct)
    {
        var groups = (from g in session.Query<UserGroup>()
                      join r in session.Query<UserGroupRevision>() on g.Id equals r.GroupId
                      join b in session.Query<HubGroupBinding>() on g.Id equals b.GroupId into bound
                      from b in bound.DefaultIfEmpty()
                      where r.ActiveTo == null && (id == null || g.Id == id)
                      orderby g.Name, g.Id
                      select new { g.Id, g.Name, r.ActiveFrom, ConnectionId = (Guid?)b.ConnectionId, b.ExternalGroupId }).Take(take).ToFuture();
        var hubs = session.Query<HubConnectionRevision>().Where(h => h.ActiveTo == null).Select(h => new { h.ConnectionId, h.BaseUrl }).ToFuture();
        var rows = (await groups.GetEnumerableAsync(ct)).ToList();
        var addresses = (await hubs.GetEnumerableAsync(ct)).ToDictionary(h => h.ConnectionId, h => h.BaseUrl);
        return rows.Select(x => new AdministrationGroupView
        {
            Id = x.Id, Name = x.Name, ActiveFrom = x.ActiveFrom, Source = x.ConnectionId is null ? "local" : "hub",
            HubBaseUrl = x.ConnectionId is { } connection ? addresses.GetValueOrDefault(connection) : null, ExternalGroupId = x.ExternalGroupId,
        }).ToList();
    }

    /// <summary>Subselect projections live in the identity map: a second query would return the instance loaded before the write,
    /// with its old version. Flush the pending mutation, then drop the map, exactly like the raw slice cleared its session.</summary>
    public static async Task RefreshAsync(ISession session, CancellationToken ct)
    {
        await session.FlushAsync(ct);
        session.Clear();
    }
}
