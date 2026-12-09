using Microsoft.Extensions.Logging.Abstractions;
using NHibernate.Linq;
using Xunit;

namespace Atlas.Server.Tests.Platform;

public sealed class FuturesTests
{
    /// <summary>
    /// Independent reads as futures (LINQ and QueryOver together) are one round trip, also once the session's connection auto-prepares
    /// them and after a command on it failed (PreparedStatements).
    /// </summary>
    [PostgreSqlFact]
    public async Task Independent_reads_as_futures_are_one_round_trip_also_prepared_and_after_a_failed_command()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_futures_");
        using var database = new AtlasDatabase(schema.Configuration, NullLogger<AtlasDatabase>.Instance);
        await database.InitializeAsync(CancellationToken.None);
        var user = new UserAccount { Id = Guid.NewGuid(), Username = "futures", DisplayName = "Futures" };
        var spaceId = Guid.NewGuid();
        using (var seed = database.OpenSession())
        using (var seedTransaction = seed.BeginTransaction())
        {
            await seed.SaveAsync(user);
            await seed.SaveAsync(new Space { Id = spaceId, Name = "S" });
            await seedTransaction.CommitAsync();
        }
        using var session = database.OpenSession();
        for (var run = 0; run < 4; run++)
        {
            if (run == 3)
            {
                using var failing = session.BeginTransaction();
                await Assert.ThrowsAnyAsync<Exception>(() => session.CreateSQLQuery("SELECT 1/0").ListAsync());
            }
            using var transaction = session.BeginTransaction();
            using var recording = SqlRecording.Start();
            var users = session.Query<UserAccount>().Where(u => u.Id == user.Id).Select(u => u.DisplayName).ToFuture();
            var space = session.QueryOver<Space>().Where(s => s.Id == spaceId).Select(s => s.Name).FutureValue<string>();
            Assert.Equal("S", await space.GetValueAsync());
            Assert.Equal(["Futures"], await users.GetEnumerableAsync());
            Assert.Single(recording.Statements);
            await transaction.CommitAsync();
        }
    }
}
