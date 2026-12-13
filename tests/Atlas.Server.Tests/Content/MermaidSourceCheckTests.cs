using System.Text.Json.Nodes;
using Atlas.Server.Platform.Content;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// The server's structural Mermaid check (it has no JavaScript to run Mermaid itself): the shared cases, which the editor's
/// serverCheck.mermaid.test.ts holds against Mermaid (no warning for a diagram Mermaid draws), and where its warnings point in what an
/// agent wrote.
/// </summary>
public sealed class MermaidSourceCheckTests
{
    public static TheoryData<string, string, int[]> Cases()
    {
        var cases = new TheoryData<string, string, int[]>();
        var fixture = JsonNode.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "fixtures", "content", "mermaid-check.json")))!;
        foreach (var item in fixture["cases"]!.AsArray())
        {
            cases.Add(item!["name"]!.GetValue<string>(), item["source"]!.GetValue<string>(), item["lines"]!.AsArray().Select(x => x!.GetValue<int>()).ToArray());
        }
        return cases;
    }

    [Theory]
    [MemberData(nameof(Cases))]
    public void Finds_the_lines_of_the_common_mistakes_and_nothing_in_a_diagram_Mermaid_draws(string name, string source, int[] lines)
    {
        Assert.True(lines.SequenceEqual(MermaidSourceCheck.Problems(source).Select(x => x.Line)), name);
    }

    [Fact]
    public void Says_what_to_write_instead_at_the_line_of_the_written_Markdown()
    {
        var warnings = MermaidSourceCheck.MarkdownWarnings("# Postup\n\nText.\n\n```mermaid caption=\"Tok\"\nflowchart LR\n  A --> B[Krok (1)]\n```\n\n~~~mermaid\nsequenceDiagram\n  A->>B: x\n~~~\n");
        var warning = Assert.Single(warnings);
        Assert.Equal("Diagram Mermaid na řádku 7 se nejspíš nenakreslí: Text se závorkou dejte do uvozovek, třeba A --> B[\"Krok (1)\"].", warning);
        Assert.Empty(MermaidSourceCheck.MarkdownWarnings("```js\nflow LR\n```\n\n    ```mermaid\n    flow\n    ```\n"));
        // A board's diagram block: the editor's node, its source as its text.
        var node = JsonNode.Parse("""{"type":"diagram","attrs":{"data":{"version":1,"caption":""}},"content":[{"type":"text","text":"flow LR\n  A --> B"}]}""")!;
        Assert.Equal(["řádek 1: První řádek neurčuje typ diagramu. Začněte třeba „flowchart LR“, „sequenceDiagram“ nebo „gantt“."], MermaidSourceCheck.NodeProblems(node));
    }
}
