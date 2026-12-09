using System.Linq.Expressions;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Persistence;

/// <summary>A row of a history: an interval [ActiveFrom, ActiveTo), open while ActiveTo is null.</summary>
public interface IRevision
{
    DateTime ActiveFrom { get; set; }

    DateTime? ActiveTo { get; set; }
}

/// <summary>
/// Appends a revision to a history the way its SQL did (UPDATE … SET "ActiveTo" = greatest(clock_timestamp(), "ActiveFrom" + 1 µs)
/// RETURNING, then INSERT … COALESCE(boundary, clock_timestamp())): the open revision closes at the database's wall clock, never before
/// one microsecond after it began, and the next one begins where it ends. Wall clock, not the transaction's: a transaction may append
/// to one history more than once.
/// </summary>
/// <remarks>
/// The caller holds the owner's row (it flushed its change of the owner, or locked it) before it appends, so two writers of one history
/// never read the same open revision; the unique index of the open revision and the no-overlap constraint of every history refuse
/// it if they ever did. The closing is flushed before the next revision is saved: NHibernate inserts before it updates, and the next
/// revision would meet the open one in both.
/// </remarks>
public static class TemporalHistory
{
    /// <summary>Closes the owner's open revision, if any, and saves <paramref name="next"/> from its end; the closed revision. The clock
    /// is read from the <paramref name="owner"/> row in the same round trip: it exists, the revision references it, and a query needs a FROM.</summary>
    /// <param name="unchanged">When the open revision already says what <paramref name="next"/> would, nothing is written.</param>
    public static async Task<TRevision?> AppendAsync<TRevision, TOwner>(ISession session, Expression<Func<TRevision, bool>> ofOwner,
        Expression<Func<TOwner, bool>> owner, TRevision next, CancellationToken ct, Func<TRevision, bool>? unchanged = null)
        where TRevision : class, IRevision
    {
        var open = session.Query<TRevision>().Where(ofOwner).Where(r => r.ActiveTo == null).ToFuture();
        var clock = DatabaseWallClock.Future(session, owner);
        var previous = (await open.GetEnumerableAsync(ct)).SingleOrDefault();
        var now = await clock.GetValueAsync(ct) ?? throw new InvalidOperationException("The owner of the history does not exist.");
        if (previous is not null && unchanged?.Invoke(previous) == true)
        {
            return previous;
        }
        if (previous is not null)
        {
            previous.ActiveTo = Max(DateTime.SpecifyKind(now, DateTimeKind.Utc), previous.ActiveFrom.AddTicks(TimeSpan.TicksPerMicrosecond));
            await session.FlushAsync(ct);
        }
        next.ActiveFrom = previous?.ActiveTo ?? DateTime.SpecifyKind(now, DateTimeKind.Utc);
        next.ActiveTo = null;
        await session.SaveAsync(next, ct);
        return previous;
    }

    private static DateTime Max(DateTime a, DateTime b) => a > b ? a : b;
}

/// <summary>clock_timestamp(): the database's wall clock, which moves within a transaction (current_timestamp does not).</summary>
public static class DatabaseWallClock
{
    /// <summary>The clock as a future, read with the next query of the session from one existing <paramref name="row"/>.</summary>
    public static NHibernate.IFutureValue<DateTime?> Future<TRow>(ISession session, Expression<Func<TRow, bool>> row)
        => session.Query<TRow>().Where(row).Select(x => (DateTime?)ClockTimestamp()).ToFutureValue();

    [LinqExtensionMethod("clock_timestamp")]
    private static DateTime ClockTimestamp() => throw new NotSupportedException("The database clock is read in a query only.");
}
