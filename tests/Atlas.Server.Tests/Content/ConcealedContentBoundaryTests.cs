using System.Text.Json.Nodes;
using Atlas.Server.Features.Search.Domain;
using Atlas.Server.Platform.Content;
using Atlas.Server.Platform.Validation;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// Where the page's text goes since its Markdown carries the concealed block (<c>&gt; [!a-concealed]</c>) and the whole OpenAPI
/// specification (5.4, P8): concealed content reaches nobody it did not reach before (models never: the MCP projection keeps it a
/// placeholder as the AI index leaves it out), a specification is not sent or counted twice, and readers' copies leave the uploader out.
/// </summary>
public sealed class ConcealedContentBoundaryTests
{
    private const string Hidden = "Tajná odpověď je 42";

    private static JsonObject Api(string source, string uploader = "Jana Nováková") => new()
    {
        ["type"] = "openapi",
        ["attrs"] = new JsonObject { ["data"] = new JsonObject { ["version"] = 1, ["filename"] = "billing.yaml", ["mode"] = "reference", ["uploadedBy"] = uploader, ["source"] = source } },
    };

    private static JsonObject Concealed() => RichNodes.Node("concealedContent", [RichNodes.Node("paragraph", RichNodes.Text(Hidden))],
        new JsonObject { ["reveal"] = "button", ["reconcealAfterMs"] = 1500, ["completeAtPercent"] = 70 });

    private static JsonObject Document(params JsonObject[] blocks) => new() { ["type"] = "doc", ["content"] = new JsonArray([RichNodes.Node("paragraph", RichNodes.Text("Úvod.")), .. blocks]) };

    private static string Envelope(JsonObject document) => new JsonObject
    {
        ["format"] = "atlas-rich", ["version"] = 1, ["document"] = document,
        ["plugins"] = new JsonArray(new JsonObject { ["id"] = "concealed", ["version"] = 2 }, new JsonObject { ["id"] = "openapi", ["version"] = 1 }),
    }.ToJsonString();

    private const string Spec = "openapi: 3.1.0\ninfo:\n  title: Fakturace\n  version: '2.1'\npaths:\n  /invoices:\n    get:\n      summary: Seznam faktur\n";

    [Fact]
    public void A_model_reading_through_MCP_sees_a_concealed_block_as_a_placeholder_and_can_still_write_one()
    {
        var projection = RichMarkdownProjection.Project(RichDocument.Parse(Envelope(Document(Concealed()))), new ProjectionOptions(1, _ => null));

        Assert.DoesNotContain(Hidden, projection.Markdown, StringComparison.Ordinal);
        Assert.Equal(["concealedContent"], projection.Components.Select(x => x.Type));
        Assert.DoesNotContain(Hidden, projection.Components[0].Text ?? "", StringComparison.Ordinal);
        Assert.DoesNotContain(Hidden, OutboundDocument.AiText(Envelope(Document(Concealed()))), StringComparison.Ordinal);
        // Writing one stays open (atlas_get_syntax component=concealed).
        Assert.Equal("concealedContent", RichDocument.TypeOf(MarkdownToRich.Parse("> [!a-concealed]\n> Nová tajenka.", MarkdownToRich.PagePlugins, strict: true).Blocks[0]));
    }

    [Fact]
    public void A_model_gets_a_specification_once_and_without_its_uploader()
    {
        var text = OutboundDocument.AiText(Envelope(Document(Api(Spec))));

        Assert.DoesNotContain("a-openapi", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Jana Nováková", text, StringComparison.Ordinal);
        Assert.Equal(1, text.Split("Seznam faktur").Length - 1);
    }

    [Fact]
    public void A_specification_in_a_table_cell_or_a_callout_reaches_a_model_and_a_snippet_as_a_top_level_one()
    {
        var cell = RichNodes.Node("table", [RichNodes.Node("tableRow", [RichNodes.Node("tableHeader", [RichNodes.Node("paragraph", RichNodes.Text("A"))])]),
            RichNodes.Node("tableRow", [RichNodes.Node("tableCell", [RichNodes.Node("paragraph", RichNodes.Text("x")), Api(Spec)])])]);
        var text = OutboundDocument.AiText(Envelope(Document(cell)));
        Assert.DoesNotContain("Jana Nováková", text, StringComparison.Ordinal);
        Assert.Equal(1, text.Split("Seznam faktur").Length - 1);

        foreach (var holder in new[] { RichNodes.Node("callout", [Api(Spec)], new JsonObject { ["variant"] = "note" }), (JsonObject)cell.DeepClone(),
            RichNodes.Node("bulletList", [RichNodes.Node("listItem", [RichNodes.Node("paragraph", RichNodes.Text("Bod")), Api(Spec)])]) })
        {
            var markdown = EditorMarkdownWriter.Write(Document(holder));
            var excerpt = SearchText.Excerpt(markdown, 100_000);
            Assert.DoesNotContain("Jana Nováková", excerpt, StringComparison.Ordinal);
            Assert.DoesNotContain("a-openapi", excerpt, StringComparison.Ordinal);
            Assert.Contains("Seznam faktur", excerpt, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void Search_snippets_show_neither_the_concealed_marker_nor_the_uploader_of_a_specification()
    {
        var markdown = EditorMarkdownWriter.Write(Document(Concealed(), Api(Spec)));
        Assert.Contains("[!a-concealed]", markdown, StringComparison.Ordinal);

        var concealed = SearchText.Snippet(markdown, "odpověď");
        var api = SearchText.Snippet(markdown, "faktur");

        // The concealed text was in snippets before 5.4 as well (readers may reveal it); its marker and settings are not text.
        Assert.Contains(Hidden, concealed, StringComparison.Ordinal);
        Assert.DoesNotContain("a-concealed", concealed, StringComparison.Ordinal);
        Assert.DoesNotContain("reveal", concealed, StringComparison.Ordinal);
        Assert.Contains("Seznam faktur", api, StringComparison.Ordinal);
        Assert.DoesNotContain("Jana Nováková", SearchText.Excerpt(markdown, 100_000), StringComparison.Ordinal);
    }

    [Fact]
    public void A_specification_counts_in_its_own_limit_and_the_JSON_not_in_the_text_of_the_page()
    {
        // Two specifications near their 512 KiB limit: the page saved before 5.4, whose Markdown held their summaries only.
        var large = "openapi: 3.1.0\ninfo:\n  title: Velké API\n  version: '1'\npaths: {}\n# " + new string('x', 510_000) + "\n";
        var json = Envelope(Document(Api(large, "Jan"), Api(large.Replace("Velké", "Druhé", StringComparison.Ordinal), "Jan")));

        var (_, markdown) = Rules.ValidateDocument(json);

        Assert.True(markdown.Length > Rules.MaxDocumentMarkdownLength);
        // Inside a callout too, where its lines carry the quote's prefix (review of 5.4), and through the MCP write path.
        var callout = RichNodes.Node("callout", [Api(large, "Jan"), Api(large.Replace("Velké", "Druhé", StringComparison.Ordinal), "Jan")], new JsonObject { ["variant"] = "note" });
        var (_, quoted) = Rules.ValidateDocument(Envelope(Document(callout)));
        Assert.StartsWith("> ```a-openapi", quoted[quoted.IndexOf("> ```", StringComparison.Ordinal)..], StringComparison.Ordinal);
        Assert.Equal("callout", RichDocument.TypeOf(JsonNode.Parse(RichMarkdownMerge.CreateDocument(quoted, new MergeContext(_ => PageLinkResolution.None, _ => false, () => Guid.NewGuid().ToString())).ContentJson)!["document"]!["content"]![1]));
        Assert.Throws<ApiException>(() => Rules.ValidateDocument(Envelope(Document(RichNodes.Node("paragraph", RichNodes.Text(new string('y', Rules.MaxDocumentMarkdownLength + 1)))))));
    }
}
