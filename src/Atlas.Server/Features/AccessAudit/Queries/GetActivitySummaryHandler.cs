using Atlas.Server.Features.AccessAudit.Contracts;
using Atlas.Server.Features.ApiActivity.Domain;
using Atlas.Server.Features.PageAccess.Domain;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.AccessAudit.Queries;

public sealed class GetActivitySummaryHandler(ISession session, IContentAccess access, TimeProvider clock)
{
    // Outcomes that are not failures: success, and the assistant proposal states (AiProposalStore).
    private static readonly string[] NotFailures = ["ok", "pending", "applied", "declined", "expired", "superseded"];
    private const string UnknownAccount = "Neznámý účet";

    public async Task<ActivitySummary> Handle(GetActivitySummary query, CancellationToken ct)
    {
        if (query.Days is < 1 or > 3650)
        {
            throw new ApiException(400, "Období lze zadat na 1 až 3650 dní.");
        }
        var actor = await access.LockActorAsync(null, ct);
        if (!await EffectiveWikiAdmin.IsAdminAsync(session, actor, ct))
        {
            throw new ApiException(403, "Přehled aktivity je dostupný pouze správci wiki.");
        }
        DateTime? from = query.Days is { } days ? clock.GetUtcNow().UtcDateTime.AddDays(-days) : null;
        var revisions = session.Query<PageRevision>();
        var calls = session.Query<ApiActivityRecord>();
        var opened = session.Query<PageOpening>().Where(o => o.Action == "page.opened" && o.Channel != null);
        if (from is { } since)
        {
            revisions = revisions.Where(r => r.ActiveFrom >= since);
            calls = calls.Where(a => a.OccurredAt >= since);
            opened = opened.Where(o => o.OccurredAt >= since);
        }

        // Nine independent reads in one round trip.
        var revisionChannels = revisions.GroupBy(r => r.Channel).Select(g => new { g.Key, N = g.LongCount() })
            .OrderByDescending(x => x.N).ThenBy(x => x.Key).ToFuture();
        var opens = opened.GroupBy(o => o.Channel!).Select(g => new { g.Key, N = g.LongCount() })
            .OrderByDescending(x => x.N).ThenBy(x => x.Key).ToFuture();
        var toolChannels = calls.GroupBy(a => a.Channel).Select(g => new { g.Key, N = g.LongCount() })
            .OrderByDescending(x => x.N).ThenBy(x => x.Key).ToFuture();
        var aiAssisted = revisions.Where(r => r.AiAssisted).ToFutureValue(q => q.LongCount());
        var failures = calls.Where(a => !NotFailures.Contains(a.Outcome)).ToFutureValue(q => q.LongCount());
        var editors = (from r in revisions
                       join u in session.Query<UserAccount>() on r.AuthorId equals u.Id into named
                       from u in named.DefaultIfEmpty()
                       group r by new { Id = r.AuthorId, Name = u.DisplayName ?? UnknownAccount } into g
                       orderby g.LongCount() descending, g.Key.Name
                       select new { g.Key.Id, g.Key.Name, N = g.LongCount() }).Take(5).ToFuture();
        var users = (from a in calls
                     join u in session.Query<UserAccount>() on a.ActorId equals u.Id into named
                     from u in named.DefaultIfEmpty()
                     group a by new { Id = a.ActorId, Name = u.DisplayName ?? UnknownAccount } into g
                     orderby g.LongCount() descending, g.Key.Name
                     select new { g.Key.Id, g.Key.Name, N = g.LongCount() }).Take(5).ToFuture();
        var tools = calls.GroupBy(a => new { a.Channel, a.Operation }).Select(g => new { g.Key.Channel, g.Key.Operation, Calls = g.LongCount() })
            .OrderByDescending(x => x.Calls).ThenBy(x => x.Channel).ThenBy(x => x.Operation).Take(8).ToFuture();
        // The failures per tool apart: NHibernate cannot translate a conditional inside a grouped Sum. Few channel and operation pairs exist.
        var toolFailures = calls.Where(a => !NotFailures.Contains(a.Outcome)).GroupBy(a => new { a.Channel, a.Operation })
            .Select(g => new { g.Key.Channel, g.Key.Operation, N = g.LongCount() }).ToFuture();

        var revisionCounts = (await revisionChannels.GetEnumerableAsync(ct)).Select(x => new ActivityCount(x.Key, Clamp(x.N))).ToArray();
        var openCounts = (await opens.GetEnumerableAsync(ct)).Select(x => new ActivityCount(x.Key, Clamp(x.N))).ToArray();
        var toolCounts = (await toolChannels.GetEnumerableAsync(ct)).Select(x => new ActivityCount(x.Key, Clamp(x.N))).ToArray();
        var topEditors = (await editors.GetEnumerableAsync(ct)).Select(x => new ActivityPerson(x.Id, x.Name, Clamp(x.N))).ToArray();
        var topUsers = (await users.GetEnumerableAsync(ct)).Select(x => new ActivityPerson(x.Id, x.Name, Clamp(x.N))).ToArray();
        var failed = (await toolFailures.GetEnumerableAsync(ct)).ToDictionary(x => (x.Channel, x.Operation), x => x.N);
        var topTools = (await tools.GetEnumerableAsync(ct))
            .Select(x => new ActivityTool(x.Channel, x.Operation, Clamp(x.Calls), Clamp(failed.GetValueOrDefault((x.Channel, x.Operation))))).ToArray();
        return new ActivitySummary(from, Total(revisionCounts), Clamp(await aiAssisted.GetValueAsync(ct)), revisionCounts, topEditors, openCounts,
            Total(toolCounts), Clamp(await failures.GetValueAsync(ct)), toolCounts, topTools, topUsers);

        static int Clamp(long value) => (int)Math.Min(value, int.MaxValue);
        static int Total(ActivityCount[] counts) => (int)Math.Min(counts.Sum(x => (long)x.Count), int.MaxValue);
    }
}
