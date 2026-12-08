using System.Text.Json.Nodes;
using Atlas.Server.Platform.Content;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// The server's half of the Markdown contract (docs/markdown/analysis-source-5.4.md §5): the editor's conformance corpus
/// (tests/fixtures/content/conformance.json, every node and mark in every context with hostile texts) goes through the path
/// MCP and the API write with, the projection with its ⟦c:N⟧ placeholders and the merge back, and comes back unchanged.
/// The writer's parity with the editor is EditorMarkdownWriterParityTests; the editor's reader is the web golden test.
/// </summary>
public sealed class MarkdownConformanceTests
{
    public static TheoryData<string> Documents()
    {
        var data = new TheoryData<string>();
        foreach (var item in Corpus())
        {
            data.Add(item["name"]!.GetValue<string>());
        }
        return data;
    }

    [Theory]
    [MemberData(nameof(Documents))]
    public void Unchanged_projection_merges_back_as_the_same_page(string name)
    {
        var content = Corpus().Single(entry => entry["name"]!.GetValue<string>() == name)["content"]!.AsObject();
        // MCP refuses any `:secret{` in what it writes (secret_directive_forbidden), plain text included, by design.
        var document = RichDocument.Parse(content.ToJsonString().Replace(":secret{secretId=1}", ":secret(secretId=1)", StringComparison.Ordinal));
        var projection = Project(document);

        var merged = RichMarkdownMerge.ReplaceAll(document, projection, projection.Markdown,
            new MergeContext(_ => PageLinkResolution.None, _ => false, () => Guid.NewGuid().ToString()));

        Assert.Equal(projection.Markdown, Project(RichDocument.Parse(merged.ContentJson)).Markdown);
        Assert.Empty(merged.Warnings);
    }

    private static ContentProjection Project(RichDocument document)
    {
        return RichMarkdownProjection.Project(document, new ProjectionOptions(1, _ => null));
    }

    private static IEnumerable<JsonObject> Corpus()
    {
        return JsonNode.Parse(File.ReadAllText(EditorMarkdownWriterParityTests.Fixture("conformance.json")))!.AsArray().Select(item => item!.AsObject());
    }
}
