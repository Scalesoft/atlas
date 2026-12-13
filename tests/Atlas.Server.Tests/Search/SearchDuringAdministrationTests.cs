using Npgsql;
using Atlas.Server.Platform.Persistence;
using Atlas.Server.Features.Search.Contracts;
using Atlas.Server.Features.Search.Queries;
using Atlas.Server.Tests.Platform;
using Xunit;

namespace Atlas.Server.Tests.Search;

/// <summary>
/// Search is a read: it answers from one snapshot of the database and waits for no administration. A restore, a backup import or a
/// change of users and access holds the content lock exclusively for as long as it runs; search answered 503 („Hledání trvalo příliš
/// dlouho“) and similar pages nothing once that took longer than its 2 s statement timeout.
/// </summary>
public sealed class SearchDuringAdministrationTests
{
    private const long ContentLock = 731145012;

    [PostgreSqlFact]
    public async Task Search_and_similar_pages_answer_while_an_administration_holds_the_content_lock()
    {
        // Isolated: the test holds the database-wide content lock, which would hold up every test writing on a shared database.
        await using var f = await SearchFixture.CreateAsync(isolated: true);
        var page = await f.Create("Kalibrace přístrojů");
        Assert.Contains((await f.Find(f.Writer, "Kalibrace")).Items, hit => hit.Id == page.Id);

        await using var administration = new NpgsqlConnection(f.ConnectionString);
        await administration.OpenAsync();
        await using var transaction = await administration.BeginTransactionAsync();
        await using (var exclusive = new NpgsqlCommand("SELECT pg_advisory_xact_lock(@key)", administration, transaction))
        {
            exclusive.Parameters.AddWithValue("key", ContentLock);
            await exclusive.ExecuteNonQueryAsync();
        }

        var found = await f.Find(f.Writer, "Kalibrace").WaitAsync(TimeSpan.FromSeconds(10));
        var similar = await f.As<SimilarPagesResponse>(f.Writer, new FindSimilarPages("Kalibrace přístrojů v dílně", null, null, 3))
            .WaitAsync(TimeSpan.FromSeconds(10));

        Assert.Contains(found.Items, hit => hit.Id == page.Id);
        Assert.Contains(similar.Items, hit => hit.Id == page.Id);
        await transaction.RollbackAsync();
    }

    /// <summary>A snapshot read's statements see one snapshot (REPEATABLE READ) and its session writes back no entity it loaded; every
    /// other message keeps READ COMMITTED and writable entities.</summary>
    [PostgreSqlFact]
    public async Task A_snapshot_read_runs_in_one_snapshot_and_other_messages_do_not()
    {
        await using var host = await AtlasTestHost.CreateAsync("atlas_snapshot_read_");

        Assert.Equal("repeatable read, read-only entities", await host.InvokeAsync<string>(new SnapshotIsolationProbe()));
        Assert.Equal("read committed, writable entities", await host.InvokeAsync<string>(new IsolationProbe()));
    }
}

public sealed record SnapshotIsolationProbe : ISnapshotRead;

public sealed record IsolationProbe;

public static class IsolationProbeHandler
{
    public static Task<string> Handle(SnapshotIsolationProbe probe, NHibernate.ISession session) => Isolation(session);

    public static Task<string> Handle(IsolationProbe probe, NHibernate.ISession session) => Isolation(session);

    private static async Task<string> Isolation(NHibernate.ISession session)
        => await session.CreateSQLQuery("SHOW transaction_isolation").UniqueResultAsync<string>()
            + (session.DefaultReadOnly ? ", read-only entities" : ", writable entities");
}
