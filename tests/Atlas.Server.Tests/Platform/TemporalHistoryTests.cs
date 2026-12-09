using Microsoft.Extensions.Logging.Abstractions;
using NHibernate.Linq;
using Xunit;

namespace Atlas.Server.Tests.Platform;

public sealed class TemporalHistoryTests
{
    /// <summary>
    /// Appends close the open revision at the wall clock and open the next one where it ends, also twice in one transaction (the
    /// transaction's own clock would not move); exactly one revision stays open (TemporalHistory, here through AccountHistory).
    /// </summary>
    [PostgreSqlFact]
    public async Task Appends_in_one_transaction_make_contiguous_rising_intervals_with_one_open_revision()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_temporal_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        var user = new UserAccount { Id = Guid.NewGuid(), Username = "temporal", DisplayName = "Temporal" };
        using (var session = database.OpenSession())
        using (var transaction = session.BeginTransaction())
        {
            await session.SaveAsync(user);
            await session.FlushAsync();
            await AccountHistory.RecordAsync(session, user, null, CancellationToken.None, created: true);
            user.DisplayName = "Temporal 2";
            await AccountHistory.RecordAsync(session, user, user.Id, CancellationToken.None);
            user.DisplayName = "Temporal 3";
            await AccountHistory.RecordAsync(session, user, user.Id, CancellationToken.None);
            await transaction.CommitAsync();
        }
        using var read = database.OpenSession();
        var revisions = await read.Query<UserAccountRevision>().Where(r => r.UserId == user.Id).OrderBy(r => r.ActiveFrom).ToListAsync();
        Assert.Equal(["Temporal", "Temporal 2", "Temporal 3"], revisions.Select(r => r.DisplayName));
        Assert.Equal([null, user.Id, user.Id], revisions.Select(r => r.ChangedBy));
        Assert.Equal(revisions[0].ActiveTo, revisions[1].ActiveFrom);
        Assert.Equal(revisions[1].ActiveTo, revisions[2].ActiveFrom);
        Assert.All(revisions.Take(2), r => Assert.True(r.ActiveTo > r.ActiveFrom));
        // The wall clock moved between the appends (round trips apart): far more than the one-microsecond floor the transaction's own clock
        // would leave.
        Assert.True(revisions[2].ActiveFrom - revisions[0].ActiveFrom > TimeSpan.FromTicks(10 * TimeSpan.TicksPerMicrosecond));
        Assert.Null(revisions[2].ActiveTo);
    }
}
