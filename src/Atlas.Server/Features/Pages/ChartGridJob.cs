using Atlas.Server.Features.Pages.Commands;
using Atlas.Server.Platform.Jobs;
using Wolverine;

namespace Atlas.Server.Features.Pages;

/// <summary>
/// The 5.4 conversion of stored charts to today's shape (charts 2, docs/background-jobs.md „Migrace dat mezi verzemi“): migration 2026121310
/// requests one run where a current revision or a board block holds a chart with its grid in the data. Batches of
/// <see cref="ConvertChartGridsHandler"/>, each its own transaction holding the checkpoint, while there is work; a stop request ends the run
/// before the next batch and what committed stays. It rebuilds from the current state, so another run (Úlohy „Spustit teď“, atlas_run_job,
/// e.g. after the restore of an older backup) changes only what is still in the old shape.
/// </summary>
public sealed class ChartGridJob : IJobDefinition
{
    public const string JobId = "pages.chart-grid";

    public string Id => JobId;

    public string Title => "Převod dat grafů na buňky";

    public string Description => "Přesune data grafu z údajů bloku do jeho řádků a buněk, aby se souběžné úpravy dvou lidí v různých buňkách sloučily (5.4); převede pracovní a publikovanou verzi stránek a bloky na tabulích, historie zůstává, jak byla.";

    public async Task RunAsync(JobContext context, CancellationToken ct)
    {
        var bus = context.Services.GetRequiredService<IMessageBus>();
        ChartGridRound round;
        do
        {
            // A step reads a stop request at once, the heartbeat only every 30 s; it stores the checkpoint as it is.
            await context.StepAsync((session, token) => ConvertChartGridsHandler.ProgressAsync(session, context.RunId, token), ct);
            ct.ThrowIfCancellationRequested();
            round = await bus.InvokeAsync<ChartGridRound>(new ConvertChartGrids(context.RunId), ct);
            context.Summarize(round.Progress);
        }
        while (round.Read > 0);
        context.Log.LogInformation("Převod skončil: {Pages} stránek, převedeno {Revisions} verzí, odloženo {Deferred} stránek, ponecháno {Refused} verzí, převedeno {Items} bloků na tabulích.",
            round.Progress.Pages, round.Progress.Revisions, round.Progress.Deferred, round.Progress.Refused, round.Progress.Items);
    }
}
