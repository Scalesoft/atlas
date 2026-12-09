using Atlas.Server.Features.Pages.Commands;
using Atlas.Server.Platform.Jobs;
using Wolverine;

namespace Atlas.Server.Features.Pages;

/// <summary>
/// The 5.4 conversion of stored diagrams to today's shape (diagrams 4, docs/background-jobs.md „Migrace dat mezi verzemi“): migration
/// 2026120910 requests one run where a current revision holds a diagram with its source in the data. Batches of
/// <see cref="ConvertDiagramSourcesHandler"/>, each its own transaction holding the checkpoint, while there is work; a stop request ends
/// the run before the next batch and what committed stays. It rebuilds from the current state, so another run (Úlohy „Spustit teď“,
/// atlas_run_job, e.g. after the restore of an older backup) changes only what is still in the old shape.
/// </summary>
public sealed class DiagramSourceJob : IJobDefinition
{
    public const string JobId = "pages.diagram-source";

    public string Id => JobId;

    public string Title => "Převod zdroje diagramů na text";

    public string Description => "Přesune zdroj diagramu Mermaid z údajů bloku do jeho textu, aby se souběžné psaní dvou lidí slučovalo po znacích (5.4); převede pracovní a publikovanou verzi stránek, historie stránek zůstává, jak byla.";

    public async Task RunAsync(JobContext context, CancellationToken ct)
    {
        var bus = context.Services.GetRequiredService<IMessageBus>();
        DiagramSourceRound round;
        do
        {
            // A step reads a stop request at once, the heartbeat only every 30 s; it stores the checkpoint as it is.
            await context.StepAsync((session, token) => ConvertDiagramSourcesHandler.ProgressAsync(session, context.RunId, token), ct);
            ct.ThrowIfCancellationRequested();
            round = await bus.InvokeAsync<DiagramSourceRound>(new ConvertDiagramSources(context.RunId), ct);
            context.Summarize(round.Progress);
        }
        while (round.Pages > 0);
        context.Log.LogInformation("Převod skončil: {Pages} stránek, převedeno {Revisions} verzí, odloženo {Deferred} stránek, ponecháno {Refused} verzí.",
            round.Progress.Pages, round.Progress.Revisions, round.Progress.Deferred, round.Progress.Refused);
    }
}
