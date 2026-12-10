using Atlas.Server.Platform.Jobs;
using Microsoft.Extensions.Logging.Abstractions;
using NHibernate.Criterion;
using Xunit;

namespace Atlas.Server.Tests.Platform;

/// <summary>The dialect's percentile, UTC day and duration (contentious case 7 of docs/persistence-queryover-plan.md), each rendered in a
/// criteria query and run on PostgreSQL over job runs.</summary>
public sealed class DialectFunctionTests
{
    private static readonly DateTime Base = new(2026, 3, 10, 12, 0, 0, DateTimeKind.Utc);

    [PostgreSqlFact]
    public async Task Percentile_utc_day_and_seconds_between_answer_as_PostgreSQL_does()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_dialect_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        using (var seed = database.OpenSession())
        using (var transaction = seed.BeginTransaction())
        {
            // Durations 1..4 s for one job, 1..20 s for another; one run of 26 h 0.25 s; one run just after midnight in Prague.
            foreach (var (job, seconds) in Enumerable.Range(1, 4).Select(s => ("even", (double)s))
                         .Concat(Enumerable.Range(1, 20).Select(s => ("twenty", (double)s))).Append(("long", 26 * 3600 + 0.25)))
            {
                await seed.SaveAsync(Run(job, Base, Base.AddSeconds(seconds)));
            }
            // 23:30 UTC on 10 March is 00:30 on 11 March in Prague (UTC+1).
            await seed.SaveAsync(Run("midnight", new DateTime(2026, 3, 10, 23, 0, 0, DateTimeKind.Utc), new DateTime(2026, 3, 10, 23, 30, 0, DateTimeKind.Utc)));
            await transaction.CommitAsync();
        }
        using var session = database.OpenSession();
        using var read = session.BeginTransaction();
        await session.CreateSQLQuery("SET LOCAL TIME ZONE 'Europe/Prague'").ExecuteUpdateAsync();
        var duration = DatabaseAggregates.SecondsBetween(Projections.Property<JobRun>(r => r.StartedAt), Projections.Property<JobRun>(r => r.FinishedAt));

        async Task<double?> PercentileAsync(double p, string job) => await session.QueryOver<JobRun>().Where(r => r.JobId == job)
            .Select(DatabaseAggregates.Percentile(p, duration)).SingleOrDefaultAsync<double?>();
        Assert.Equal(2.5, await PercentileAsync(0.5, "even"));
        Assert.Equal(19.05, (await PercentileAsync(0.95, "twenty"))!.Value, 6);
        Assert.Null(await PercentileAsync(0.5, "none"));
        Assert.Throws<ArgumentOutOfRangeException>(() => DatabaseAggregates.Percentile(1.5, duration));

        Assert.Equal(26 * 3600 + 0.25, await session.QueryOver<JobRun>().Where(r => r.JobId == "long").Select(duration).SingleOrDefaultAsync<double>());
        var day = await session.QueryOver<JobRun>().Where(r => r.JobId == "midnight")
            .Select(DatabaseAggregates.UtcDay(Projections.Property<JobRun>(r => r.FinishedAt))).SingleOrDefaultAsync<DateTime>();
        Assert.Equal(new DateTime(2026, 3, 10), day.Date);
    }

    private static JobRun Run(string job, DateTime started, DateTime finished) => new()
    {
        JobId = job, State = JobStates.Succeeded, QueuedAt = started, StartedAt = started, FinishedAt = finished,
    };
}
