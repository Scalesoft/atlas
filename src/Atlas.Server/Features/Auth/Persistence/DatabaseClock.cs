using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Auth.Persistence;

/// <summary>
/// The database clock for rows whose CHECK constraints compare timestamps written by different
/// transactions (recovery and activation tokens): current_timestamp, the dialect's now(), the timestamp
/// of the current transaction; one read per handler keeps a single consistent value.
/// </summary>
public static class DatabaseClock
{
    public static async Task<DateTime> NowAsync(ISession session, CancellationToken ct)
    {
        // A query needs a from clause, and the singleton Workspace row is the one that always
        // exists after setup. No row means no installation: fail loudly rather than hand the caller
        // default(DateTime), which would make every expiry comparison pass.
        var now = await session.Query<Workspace>().Where(w => w.Id == 1).Select(w => (DateTime?)TransactionTimestamp()).SingleOrDefaultAsync(ct)
            ?? throw new ApiException(503, "Wiki ještě nebyla nastavena.");
        return DateTime.SpecifyKind(now, DateTimeKind.Utc);
    }

    [LinqExtensionMethod("current_timestamp")]
    private static DateTime TransactionTimestamp() => throw new NotSupportedException("The database clock is read in a query only.");
}
