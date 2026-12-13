using Atlas.Server.Features.Search;
using Atlas.Server.Platform.Persistence;

namespace Atlas.Server.Tests.Search;

/// <summary>search.documents-rebuild over a database a test migrated itself, batch by batch as the job runs it, without a host.</summary>
internal static class SearchRebuild
{
    public static async Task AllAsync(string connectionString)
    {
        using var factory = AtlasDatabase.CreateSessionFactory(connectionString);
        var progress = new SearchDocumentsRebuildJob.RebuildProgress(null, 0);
        while (true)
        {
            using var session = factory.OpenSession();
            using var transaction = session.BeginTransaction();
            var next = await SearchDocumentsRebuildJob.RunBatchAsync(session, progress, CancellationToken.None);
            await transaction.CommitAsync();
            if (next.Pages == progress.Pages)
            {
                return;
            }
            progress = next;
        }
    }
}
