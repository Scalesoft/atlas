using Atlas.Server.Features.Skills;
using Xunit;

namespace Atlas.Server.Tests.Skills;

/// <summary>Znalosti 5.3 (docs/atlas-5.3-plan.md §2.2, §3, §4.1): reading a query without a model and the knowledge score.</summary>
public sealed class SkillRankingTests
{
    [Trait("Category", "Smoke")]
    [Theory]
    [InlineData("informované souhlasy", "kdo zná informovaných souhlasech", true)]
    [InlineData("C#", "Csharp", true)]
    [InlineData("C#", "c sharp a .NET", true)]
    [InlineData("C++", "C plus plus", true)]
    [InlineData(".NET", "dotnet", true)]
    [InlineData("Portál pacienta", "souhlasy v Portálu pacienta", true)]
    [InlineData("C#", "c-sharp", true)]
    [InlineData(".NET", "Kubernetes", false)]
    [InlineData(".NET", "network", false)]
    [InlineData("Vue", "vue.js", false)]
    [InlineData("Informované souhlasy", "souhlasy", false)]
    public void A_query_names_a_topic_by_its_words_their_Czech_forms_and_the_composite_key(string name, string query, bool named)
        => Assert.Equal(named, SkillRanking.Names(name, SkillRanking.Words(SkillRanking.Plain(query))));

    [Fact]
    public void The_exact_name_comes_before_one_named_by_a_words_stem()
    {
        var words = SkillRanking.Words(SkillRanking.Plain("JavaScript"));
        Assert.True(SkillRanking.Names("Java", words) && SkillRanking.Names("JavaScript", words));
        Assert.True(SkillRanking.ExactWords("JavaScript", words) > SkillRanking.ExactWords("Java", words));
    }

    [Theory]
    [InlineData("Informované souhlasy", "souhlasy", true)]
    [InlineData("Informované souhlasy", "souhlas", true)]
    [InlineData("Informované souhlasy", "souhlasy pacientů", false)]
    [InlineData("Kubernetes", "v", false)]
    public void Without_a_topic_named_in_full_one_whose_words_hold_the_query_is_taken(string name, string query, bool covered)
        => Assert.Equal(covered, SkillRanking.Covers(name, SkillRanking.Words(SkillRanking.Plain(query))));

    [Fact]
    public void A_higher_and_fresher_level_wins_and_a_record_without_one_counts_as_two()
    {
        var now = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        Assert.True(SkillRanking.Knowledge(5, now.AddMonths(-2), now) > SkillRanking.Knowledge(4, now.AddMonths(-2), now));
        Assert.True(SkillRanking.Knowledge(4, now.AddMonths(-1), now) > SkillRanking.Knowledge(4, now.AddMonths(-30), now));
        Assert.Equal(SkillRanking.Knowledge(2, now, now), SkillRanking.Knowledge(null, now, now));
        // Older never drops below half: 5 two years ago still beats a fresh 2.
        Assert.True(SkillRanking.Knowledge(5, now.AddYears(-2), now) > SkillRanking.Knowledge(2, now, now));
        Assert.Equal(4, SkillRanking.LevelAsked(SkillRanking.Words(SkillRanking.Plain("expert na souhlasy"))));
    }

    [Fact]
    public void Exact_beats_narrower_beats_a_close_related_topic_and_the_asked_product_beats_general_knowledge()
    {
        Assert.True(SkillRanking.Relevance("exact", null) > SkillRanking.Relevance("narrower", null));
        Assert.Equal(0.81, SkillRanking.Relevance("related", 0.9), 3);
        Assert.Equal(0.8, SkillRanking.Relevance("broader", 0.5), 3);
        var product = Guid.NewGuid();
        Assert.Equal(1, SkillRanking.ContextWeight(product, product, null));
        Assert.Equal(0.9, SkillRanking.ContextWeight(product, null, null));
        Assert.Equal(0.7744, SkillRanking.ContextWeight(product, Guid.NewGuid(), 0.88), 4);
        Assert.Equal(0.5, SkillRanking.ContextWeight(product, Guid.NewGuid(), 0.3));
    }
}
