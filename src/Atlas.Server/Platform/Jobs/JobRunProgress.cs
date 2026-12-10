using System.Text.Json;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Platform.Jobs;

/// <summary>The checkpoint a handler keeps in its job run's Progress (a run whose batches are commands of their own, each in its own
/// transaction): read and written through the mapped run, in the handler's session.</summary>
public static class JobRunProgress
{
    public static async Task<T> ReadAsync<T>(ISession session, long runId, T empty, CancellationToken ct)
        => await session.QueryOver<JobRun>().Where(x => x.Id == runId).Select(x => x.Progress).SingleOrDefaultAsync<string?>(ct) is { } json
            ? JsonSerializer.Deserialize<T>(json, JsonSerializerOptions.Web)!
            : empty;

    public static Task WriteAsync<T>(ISession session, long runId, T progress, CancellationToken ct)
        => session.Query<JobRun>().Where(x => x.Id == runId)
            .UpdateBuilder().Set(x => x.Progress, JsonSerializer.Serialize(progress, JsonSerializerOptions.Web)).UpdateAsync(ct);
}
