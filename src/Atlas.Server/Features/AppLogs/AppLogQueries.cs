using Atlas.Server.Features.Administration;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Logs;
using NHibernate.Linq;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.AppLogs;

/// <param name="Level">The least level: trace, debug, information, warning, error, critical.</param>
/// <param name="Category">A prefix of the category (the logger's type name).</param>
/// <param name="Q">Text in the message or the exception, any case.</param>
/// <param name="TraceId">The request's trace id.</param>
/// <param name="Exception">Only lines with an exception.</param>
/// <param name="JobRunId">The lines of one background job run.</param>
public sealed record AppLogFilter(string? Level = null, string? Category = null, string? Q = null, string? TraceId = null, bool? Exception = null,
    DateTime? From = null, DateTime? To = null, long? JobRunId = null);

/// <summary>A page of the server's log, newest first: older than <paramref name="Before"/>, or with <paramref name="After"/> the newest lines
/// above it (the live tail). With neither, the newest lines and the summary.</summary>
public sealed record ListAppLog(AppLogFilter Filter, long? Before = null, long? After = null, int Take = AppLogQueryHandler.DefaultTake);

/// <param name="Exception">The exception's whole text (inner ones and stack), redacted and capped.</param>
/// <param name="JobId">The job of <paramref name="JobRunId"/>, with <paramref name="JobTitle"/>; null once the run aged out.</param>
public sealed record AppLogEntryView(long Id, DateTime At, string Level, string Category, int? EventId, string Message, string? ExceptionType,
    string? ExceptionMessage, string? Exception, string? TraceId, Guid? UserId, long? JobRunId, string? JobId, string? JobTitle);

/// <param name="Dropped">Lines this server process dropped since its start because the queue was full.</param>
public sealed record AppLogSummary(int ErrorsHour, int WarningsHour, int ErrorsDay, int WarningsDay, long Dropped);

/// <param name="More">With <c>before</c> (or neither), older lines exist; with <c>after</c>, more new lines arrived than came: a gap, so the
/// page replaces what the reader holds.</param>
public sealed record AppLogPage(IReadOnlyList<AppLogEntryView> Entries, bool More, AppLogSummary? Summary);

/// <summary>The server's log (Správa wiki → Systémový log, /api/v1/logs, atlas_read_logs) for a wiki administrator, Hub ones included:
/// one round trip for a page and its summary (futures), whatever the log holds. IServiceProvider: the queue exists in the server only, and the
/// titles of the jobs are their definitions'.</summary>
public sealed class AppLogQueryHandler(ISession session, AdministrationAccess administration, IServiceProvider services)
{
    public const int DefaultTake = 100, MaxTake = 1000;

    public async Task<AppLogPage> Handle(ListAppLog query, CancellationToken ct)
    {
        await administration.RequireWikiAdminAsync(ct);
        var take = Math.Clamp(query.Take, 1, MaxTake);
        var lines = Where(session.Query<AppLogLine>(), query.Filter);
        if (query.Before is { } before)
        {
            lines = lines.Where(l => l.Id < before);
        }
        if (query.After is { } after)
        {
            lines = lines.Where(l => l.Id > after);
        }
        // The page and, for the first one, the summary in one round trip.
        var page = (from l in lines
                    join r in session.Query<JobRun>() on l.JobRunId equals (long?)r.Id into runs
                    from r in runs.DefaultIfEmpty()
                    orderby l.Id descending
                    select new { Line = l, r.JobId }).Take(take + 1).ToFuture();
        var summary = query.Before is null && query.After is null ? Summary() : null;
        var rows = (await page.GetEnumerableAsync(ct)).ToList();
        var titles = services.GetServices<IJobDefinition>().ToDictionary(definition => definition.Id, definition => definition.Title, StringComparer.Ordinal);
        var entries = rows.Take(take).Select(row => new AppLogEntryView(row.Line.Id, DateTime.SpecifyKind(row.Line.At, DateTimeKind.Utc),
            ((LogLevel)row.Line.Level).ToString().ToLowerInvariant(), row.Line.Category, row.Line.EventId, row.Line.Message, row.Line.ExceptionType,
            row.Line.ExceptionMessage, row.Line.Exception, row.Line.TraceId, row.Line.UserId, row.Line.JobRunId, row.JobId,
            row.JobId is { } job ? titles.GetValueOrDefault(job) ?? job : null)).ToList();
        return new AppLogPage(entries, rows.Count > take, summary is null ? null : await summary(ct));
    }

    /// <summary>The warnings and errors of the last hour and day, as futures read with the page; the lines carry the application's time.</summary>
    private Func<CancellationToken, Task<AppLogSummary>> Summary()
    {
        var now = DateTime.UtcNow;
        var hour = now.AddHours(-1);
        var day = now.AddHours(-24);
        var lines = session.Query<AppLogLine>().Where(l => l.Level >= 3 && l.At >= day);
        var errorsHour = lines.Where(l => l.Level >= 4 && l.At >= hour).ToFutureValue(q => q.Count());
        var warningsHour = lines.Where(l => l.Level == 3 && l.At >= hour).ToFutureValue(q => q.Count());
        var errorsDay = lines.Where(l => l.Level >= 4).ToFutureValue(q => q.Count());
        var warningsDay = lines.Where(l => l.Level == 3).ToFutureValue(q => q.Count());
        return async ct => new AppLogSummary(await errorsHour.GetValueAsync(ct), await warningsHour.GetValueAsync(ct), await errorsDay.GetValueAsync(ct),
            await warningsDay.GetValueAsync(ct), services.GetService<AppLogQueue>()?.Dropped ?? 0);
    }

    private static IQueryable<AppLogLine> Where(IQueryable<AppLogLine> lines, AppLogFilter filter)
    {
        if (!string.IsNullOrWhiteSpace(filter.Level))
        {
            if (!Enum.TryParse<LogLevel>(filter.Level, true, out var level) || level == LogLevel.None || int.TryParse(filter.Level, out _))
            {
                throw new ApiException(400, "Neznámá úroveň logu; použijte trace, debug, information, warning, error nebo critical.", "invalid_level");
            }
            var least = (short)level;
            lines = lines.Where(l => l.Level >= least);
        }
        if (!string.IsNullOrWhiteSpace(filter.Category))
        {
            var prefix = Like(filter.Category.Trim()) + "%";
            lines = lines.Where(l => NHibernate.Linq.SqlMethods.Like(l.Category, prefix));
        }
        if (!string.IsNullOrWhiteSpace(filter.Q))
        {
            // Any case: lower() on both sides, as ILIKE compares.
            var q = "%" + Like(filter.Q.Trim()).ToLowerInvariant() + "%";
            lines = lines.Where(l => NHibernate.Linq.SqlMethods.Like(l.Message.ToLower(), q) || NHibernate.Linq.SqlMethods.Like(l.Exception!.ToLower(), q));
        }
        if (!string.IsNullOrWhiteSpace(filter.TraceId))
        {
            var trace = filter.TraceId.Trim();
            lines = lines.Where(l => l.TraceId == trace);
        }
        if (filter.JobRunId is { } run)
        {
            lines = lines.Where(l => l.JobRunId == run);
        }
        if (filter.Exception == true)
        {
            lines = lines.Where(l => l.ExceptionType != null);
        }
        if (filter.From is { } from)
        {
            var since = from.ToUniversalTime();
            lines = lines.Where(l => l.At >= since);
        }
        if (filter.To is { } to)
        {
            var until = to.ToUniversalTime();
            lines = lines.Where(l => l.At < until);
        }
        return lines;
    }

    /// <summary>The text of a LIKE pattern, its wildcards literal (PostgreSQL's default escape is the backslash).</summary>
    private static string Like(string text) => text.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
}
