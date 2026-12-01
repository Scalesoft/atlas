using Atlas.Server.Features.Ai.Settings;
using Atlas.Server.Features.Skills;
using Atlas.Server.Platform.Jobs;
using Atlas.Server.Tests.AiIndex;
using Atlas.Server.Tests.Platform;
using Microsoft.Extensions.DependencyInjection;
using NHibernate;
using Xunit;

namespace Atlas.Server.Tests.Skills;

/// <summary>Index témat (docs/atlas-5.3-plan.md §3): the job embeds the existing topics of the active generation and keeps their neighbours from
/// 0.70 on; a second run embeds nothing and changes nothing; a changed topic is embedded again alone.</summary>
public sealed class TopicIndexJobTests
{
    [PostgreSqlFact]
    public async Task Existing_topics_get_vectors_and_neighbours_and_a_second_run_changes_nothing()
    {
        await using var f = await IndexFixture.CreateAsync();
        await f.ActiveIndexAsync();
        // The fake model reads the two names of consent as one concept: identical vectors, the closest neighbours.
        f.Fake.Meaning = text => text.Contains("souhlasy", StringComparison.OrdinalIgnoreCase) || text.Contains("Consent", StringComparison.Ordinal) ? "souhlasy pacientu" : text;
        using (var session = f.Host.OpenSession())
        {
            await session.CreateSQLQuery("""
                INSERT INTO "Tag"("Id","Name","NormalizedName","CreatedAt","CreatedById") VALUES
                  (gen_random_uuid(), 'Informované souhlasy', 'informované souhlasy', now(), :actor),
                  (gen_random_uuid(), 'Consent management', 'consent management', now(), :actor),
                  (gen_random_uuid(), 'Kubernetes', 'kubernetes', now(), :actor)
                """).SetParameter("actor", f.Admin.Id).ExecuteUpdateAsync();
        }
        var runner = f.Host.Services.GetRequiredService<IJobRunner>();
        int Calls() => f.Fake.Calls.Count(x => x.Task == AiTaskCatalog.IndexEmbed);

        var before = Calls();
        await runner.RunToEndAsync(TopicIndexJob.JobId, "Test");
        Assert.Equal("succeeded", await ScalarAsync<string>(f, """SELECT "State" FROM "JobRun" WHERE "JobId" = 'skills.topic-index' ORDER BY "Id" DESC LIMIT 1"""));
        Assert.Equal(3L, await ScalarAsync<long>(f, """SELECT count(*) FROM "TopicEmbedding" """));
        var pairs = await NeighboursAsync(f);
        Assert.Contains("Consent management→Informované souhlasy", pairs);
        Assert.Contains("Informované souhlasy→Consent management", pairs);
        Assert.DoesNotContain(pairs, x => x.Contains("Kubernetes", StringComparison.Ordinal));

        // Nothing changed: no call to the model, the same lists.
        var calls = Calls();
        Assert.True(calls > before);
        await runner.RunToEndAsync(TopicIndexJob.JobId, "Test");
        Assert.Equal(calls, Calls());
        Assert.Equal(pairs, await NeighboursAsync(f));

        // An alias changes the topic's text: that topic alone is embedded again.
        using (var session = f.Host.OpenSession())
        {
            await session.CreateSQLQuery("""
                INSERT INTO "TagAlias"("Id","TagId","Name","NormalizedName","CreatedAt","CreatedById")
                SELECT gen_random_uuid(), "Id", 'k8s', 'k8s', now(), :actor FROM "Tag" WHERE "Name" = 'Kubernetes'
                """).SetParameter("actor", f.Admin.Id).ExecuteUpdateAsync();
        }
        await runner.RunToEndAsync(TopicIndexJob.JobId, "Test");
        Assert.Equal(["passage: Kubernetes. Také: k8s."], f.Fake.Calls.Where(x => x.Task == AiTaskCatalog.IndexEmbed).Skip(calls).SelectMany(x => x.Inputs));
    }

    private static async Task<T> ScalarAsync<T>(IndexFixture f, string sql)
    {
        using var session = f.Host.OpenSession();
        return await session.CreateSQLQuery(sql).UniqueResultAsync<T>();
    }

    private static async Task<List<string>> NeighboursAsync(IndexFixture f)
    {
        using var session = f.Host.OpenSession();
        return (await session.CreateSQLQuery("""
            SELECT a."Name" || '→' || b."Name" AS pair FROM "TopicNeighbor" n JOIN "Tag" a ON a."Id" = n."TagId" JOIN "Tag" b ON b."Id" = n."NeighborTagId" ORDER BY 1
            """).AddScalar("pair", NHibernateUtil.String).ListAsync<string>()).ToList();
    }
}
