using System.Net;
using System.Text.RegularExpressions;
using Atlas.Server.Features.Access.Domain;
using Atlas.Server.Features.Jobs;
using Atlas.Server.Features.ModuleSettings.Contracts;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Platform.Localization;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace Atlas.Server.Tests.Platform;

/// <summary>The texts the administration shows from the server's own definitions. A missing English text answers in Czech and nobody notices
/// (<see cref="ErrorTexts"/>), so a new job, module, access kind or reason of a run fails here until it has one in <c>Platform/Localization/en</c>.</summary>
public sealed partial class EnglishTextsTests
{
    [PostgreSqlFact]
    public async Task Every_job_service_module_and_access_kind_has_its_English_text()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_english_texts_");
        await using var scope = site.Services.CreateAsyncScope();
        var shown = new List<string>();
        shown.AddRange(site.Services.GetServices<IJobDefinition>().SelectMany(job => new[] { job.Title, job.Description }));
        shown.AddRange(SystemServices.All.SelectMany(service => new[] { service.Title, service.Description }));
        shown.AddRange(site.Services.GetServices<ModuleSettingsDescriptor>().SelectMany(module => new[] { module.Title, module.Description }));
        shown.AddRange(scope.ServiceProvider.GetServices<IAccessKind>().Select(kind => kind.Descriptor)
            .SelectMany(kind => kind.Levels.Select(level => level.Description).Append(kind.One).Append(kind.Many)));
        AssertTranslated(shown);
    }

    [Fact]
    public void Every_reason_of_a_job_run_has_its_English_text()
    {
        var root = Path.Combine(ErrorTextsTests.RepositoryRoot(), "src", "Atlas.Server");
        var code = Directory.EnumerateFiles(root, "*.cs", SearchOption.AllDirectories)
            .Where(path => !path.Contains($"{Path.DirectorySeparatorChar}obj{Path.DirectorySeparatorChar}"))
            .SelectMany(path => RequestedRun().Matches(File.ReadAllText(path)));
        var migrations = Directory.EnumerateFiles(Path.Combine(root, "Persistence", "Migrations"), "*.sql")
            .SelectMany(path => InsertedRun().Matches(File.ReadAllText(path)).SelectMany(insert => SqlReason().Matches(insert.Value)));
        var reasons = code.Concat(migrations).Select(match => match.Groups[1].Value).ToList();
        Assert.Contains("Plánovaný běh", reasons);
        Assert.Contains("Aktualizace na verzi 5.3.2", reasons);
        AssertTranslated(reasons);
    }

    [PostgreSqlFact]
    public async Task The_administration_answers_an_English_reader_in_English()
    {
        await using var site = await AtlasHttpSite.CreateAsync("atlas_english_answers_");
        using var admin = site.Client();
        await site.CompleteSetupAsync(admin);
        var space = await AtlasHttpSite.OwnSpaceAsync(admin, "Stránky");
        admin.DefaultRequestHeaders.Add("Accept-Language", "en");

        var mine = await AtlasHttpSite.Json(await admin.GetAsync("/api/access/me"), HttpStatusCode.OK);
        var wiki = mine["entries"]!.AsArray().Single(entry => (string?)entry!["kind"] == "wiki")!;
        Assert.Equal(("Whole wiki", "Wiki admin"), ((string?)wiki["title"], (string?)wiki["sources"]![0]!["label"]));
        var access = await AtlasHttpSite.Json(await admin.GetAsync($"/api/access/resources/space/{space}"), HttpStatusCode.OK);
        Assert.StartsWith("Stránky", (string?)access["resource"]!["title"]);
        Assert.Equal(("Wiki admins", "They have access to every space"), ((string?)access["automatic"]![0]!["label"], (string?)access["automatic"]![0]!["detail"]));

        var modules = await AtlasHttpSite.Json(await admin.GetAsync("/api/admin/modules"), HttpStatusCode.OK);
        Assert.Contains("Company sign-in", modules["items"]!.AsArray().Select(module => (string?)module!["title"]));

        await using (var scope = site.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<IJobRunner>().RunToEndAsync("retention", "Plánovaný běh");
        }
        var runs = await AtlasHttpSite.Json(await admin.GetAsync("/api/admin/jobs/retention/runs"), HttpStatusCode.OK);
        var run = runs["runs"]!.AsArray().First(item => (string?)item!["reason"] != "test")!;
        Assert.Equal("Scheduled run", (string?)run["reason"]);
        Assert.Equal("Scheduled run", (string?)(await AtlasHttpSite.Json(await admin.GetAsync($"/api/admin/jobs/retention/runs/{run["id"]}"), HttpStatusCode.OK))["run"]!["reason"]);
        var outbox = (await AtlasHttpSite.Json(await admin.GetAsync("/api/admin/jobs"), HttpStatusCode.OK))["systemServices"]!.AsArray()
            .Single(service => (string?)service!["id"] == SystemServices.Outbox)!;
        Assert.Matches(@"^\d+ waiting, \d+ dead$", (string?)outbox["detail"]);
    }

    private static void AssertTranslated(IEnumerable<string> texts)
    {
        var missing = texts.Distinct().Where(text => !ErrorTexts.EnglishTexts.ContainsKey(text)).ToArray();
        Assert.True(missing.Length == 0, "Texts without English (add them to src/Atlas.Server/Platform/Localization/en):\n" + string.Join("\n", missing));
    }

    /// <summary>The reason a run is requested with: the first plain literal of the call (a job's id is a constant). „Spustil(a) …“ has a pattern in JobTexts.</summary>
    [GeneratedRegex(""""\b(?:RequestAsync|QueueAsync|QueueToRunAsync)\((?:[^()";$]|\([^()]*\))*"([^"]+)(?=")"""")]
    private static partial Regex RequestedRun();

    [GeneratedRegex("""INSERT INTO "JobRun"[^;]*""")]
    private static partial Regex InsertedRun();

    /// <summary>Only a reason is a sentence; ids, triggers and states are one word.</summary>
    [GeneratedRegex(@"'(\p{Lu}[^']* [^']*)'")]
    private static partial Regex SqlReason();
}
