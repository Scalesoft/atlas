using Atlas.Server.Features.Pages.Commands;
using Atlas.Server.Platform.Jobs;
using Wolverine;

namespace Atlas.Server.Features.Pages;

/// <summary>
/// The 5.4.0 release candidate saved a page of an older release as a new, unpublished revision when a writer opened it: the same document in
/// the editor's form (another envelope and plugin declarations, no default attributes, merged text, a paragraph after a final block), so
/// readers' pages showed changes to publish nobody made. Migration 2026121330 requests one run where a page's working revision is not its
/// published one; each batch (<see cref="HealPublicationsHandler"/>, its own transaction holding the checkpoint) carries the publication over
/// to a working revision that is the published page in another form, as a save that returns to the published page does, and touches nothing
/// else. It reads the current state, so another run (Úlohy „Spustit teď“, atlas_run_job, a restore of an older backup) moves only what is
/// still left; a real unpublished change stays unpublished.
/// </summary>
public sealed class PublicationHealJob : IJobDefinition
{
    public const string JobId = "pages.publication-heal";

    public string Id => JobId;

    public string Title => "Oprava publikace stránek otevřených bez úprav";

    public string Description => "Přesune publikaci stránky na její pracovní verzi, když je to tentýž dokument jako publikovaná verze, jen v podobě editoru (kandidát 5.4.0 ji uložil při pouhém otevření stránky starší verze); obsah ani historii nemění.";

    public async Task RunAsync(JobContext context, CancellationToken ct)
    {
        var bus = context.Services.GetRequiredService<IMessageBus>();
        PublicationHealRound round;
        do
        {
            // A step reads a stop request at once, the heartbeat only every 30 s; it stores the checkpoint as it is.
            await context.StepAsync((session, token) => HealPublicationsHandler.ProgressAsync(session, context.RunId, token), ct);
            ct.ThrowIfCancellationRequested();
            round = await bus.InvokeAsync<PublicationHealRound>(new HealPublications(context.RunId), ct);
            context.Summarize(round.Progress);
        }
        while (round.Read > 0);
        context.Log.LogInformation("Oprava publikace skončila: {Pages} publikovaných stránek, publikace přesunuta u {Healed}.", round.Progress.Pages, round.Progress.Healed);
    }
}
