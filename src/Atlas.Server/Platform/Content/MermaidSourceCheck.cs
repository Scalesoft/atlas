using System.Globalization;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Atlas.Server.Platform.Content;

/// <summary>
/// What the server can tell of a Mermaid source without Mermaid, which needs JavaScript the server does not run: the most common mistakes
/// that make Mermaid refuse a diagram, in the words of the editor's own diagnostics (plugins/diagrams/problems.ts, runtimeStrings.ts). A
/// structural check, not a parser: it finds no problem in a source Mermaid draws (tests/fixtures/content/mermaid-check.json, held against
/// Mermaid by the editor's serverCheck.mermaid.test.ts), and a source it passes may still be refused, which the editor shows at its line.
/// MCP writes report what it finds as warnings and save the diagram all the same, like every other content warning.
/// </summary>
public static partial class MermaidSourceCheck
{
    public sealed record Problem(int Line, string Message);

    private const string UnknownType = "První řádek neurčuje typ diagramu. Začněte třeba „flowchart LR“, „sequenceDiagram“ nebo „gantt“.";
    private const string TwoDiagrams = "Zdroj obsahuje dva diagramy, druhý začíná tady. Nejspíš se vložil podruhé; ponechte jeden.";
    private const string EndNode = "Uzel „end“ (malými písmeny) Mermaid čte jako konec bloku; pojmenujte ho jinak, třeba „End“.";
    private const string LoneEnd = "„end“ uzavírá blok (subgraph), který tu nezačal.";

    /// <summary>The problems of a source, each at its 1-based line; none for a source this check sees no mistake in.</summary>
    public static IReadOnlyList<Problem> Problems(string source)
    {
        var lines = source.Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n').Split('\n');
        var first = Array.FindIndex(lines, line => !Comment().IsMatch(line));
        if (first < 0)
        {
            return [];
        }
        // Mermaid tells the kind by how the text (without its comments) begins (its detectors, Mermaid 12.3), one kind by a word anywhere.
        if (!DiagramStart().IsMatch(lines[first]) && !C4Anywhere().IsMatch(source))
        {
            return [new Problem(first + 1, UnknownType)];
        }
        var problems = new List<Problem>();
        var header = lines[first].Trim();
        var flowchart = FlowchartStart().IsMatch(lines[first]);
        var mindmap = header.StartsWith("mindmap", StringComparison.Ordinal);
        var depth = 0;
        for (var index = first + 1; index < lines.Length; index++)
        {
            var line = lines[index];
            if (Comment().IsMatch(line))
            {
                continue;
            }
            // The text form a copied block brings along, a flowchart's header with a direction, or the first line again: a second diagram.
            if (line.Trim() == "Diagram (Mermaid):" || FlowchartHeader().IsMatch(line) || line.Trim() == header)
            {
                problems.Add(new Problem(index + 1, TwoDiagrams));
                break;
            }
            if (flowchart || mindmap)
            {
                if (QuoteLabels(line, pipes: flowchart) is { } quoted)
                {
                    problems.Add(new Problem(index + 1, $"Text se závorkou dejte do uvozovek, třeba {quoted.Trim()}."));
                }
            }
            if (!flowchart)
            {
                continue;
            }
            if (Subgraph().IsMatch(line))
            {
                depth++;
            }
            else if (BlockEnd().IsMatch(line))
            {
                if (depth == 0)
                {
                    problems.Add(new Problem(index + 1, LoneEnd));
                }
                depth = Math.Max(0, depth - 1);
            }
            else if (!Statement().IsMatch(line) && EndAsNode().IsMatch(line))
            {
                problems.Add(new Problem(index + 1, EndNode));
            }
        }
        return problems;
    }

    /// <summary>
    /// The problems of every <c>```mermaid</c> block of Markdown as an agent wrote it, each at its line of that Markdown: the warnings of a
    /// write that saves the diagram all the same.
    /// </summary>
    public static IEnumerable<string> MarkdownWarnings(string? markdown)
    {
        var lines = (markdown ?? "").Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');
        for (var index = 0; index < lines.Length; index++)
        {
            var open = MermaidFence().Match(lines[index]);
            if (!open.Success)
            {
                continue;
            }
            var fence = open.Groups["fence"].Value;
            var indent = open.Groups["indent"].Length;
            var source = new StringBuilder();
            var start = index;
            for (index++; index < lines.Length && !IsClosing(lines[index], fence); index++)
            {
                // CommonMark: the opening fence's indentation is taken from each content line.
                var line = lines[index];
                var taken = 0;
                while (taken < indent && taken < line.Length && line[taken] == ' ')
                {
                    taken++;
                }
                source.Append(line, taken, line.Length - taken).Append('\n');
            }
            foreach (var problem in Problems(source.ToString()))
            {
                yield return $"Diagram Mermaid na řádku {(start + 1 + problem.Line).ToString(CultureInfo.InvariantCulture)} se nejspíš nenakreslí: {problem.Message}";
            }
        }
    }

    /// <summary>
    /// The problems of every diagram in an editor node (a board's block) as „řádek N: …“, N a line of its source: its text, or the source of
    /// its data when it was stored before diagrams had text.
    /// </summary>
    public static IEnumerable<string> NodeProblems(JsonNode? node)
    {
        if (node is not JsonObject value)
        {
            yield break;
        }
        if (value["type"]?.GetValue<string>() == "diagram")
        {
            var content = value["content"] as JsonArray;
            var source = content is { Count: > 0 }
                ? string.Concat(content.Select(child => child?["text"]?.GetValue<string>() ?? ""))
                : value["attrs"]?["data"]?["source"]?.GetValue<string>() ?? "";
            foreach (var problem in Problems(source))
            {
                yield return $"řádek {problem.Line.ToString(CultureInfo.InvariantCulture)}: {problem.Message}";
            }
            yield break;
        }
        foreach (var child in value["content"] as JsonArray ?? [])
        {
            foreach (var problem in NodeProblems(child))
            {
                yield return problem;
            }
        }
    }

    private static bool IsClosing(string line, string fence)
    {
        var trimmed = line.TrimStart(' ');
        return line.Length - trimmed.Length <= 3 && trimmed.TrimEnd().Length >= fence.Length && trimmed.TrimEnd().All(c => c == fence[0]);
    }

    /// <summary>
    /// The line with quotes around each label that holds a parenthesis Mermaid would read as a shape: after a node's id in <c>[…]</c> and
    /// <c>{…}</c> (not a cylinder <c>[(…)]</c>, whose parentheses are its shape), and a link's <c>|…|</c> text taken pair by pair. Null
    /// when it has none. The editor's quoteLabels (problems.ts) offers the same fix once Mermaid refused the line.
    /// </summary>
    private static string? QuoteLabels(string line, bool pipes)
    {
        var spans = new List<(int Start, int End)>();
        foreach (var (open, close) in new[] { ('[', ']'), ('{', '}') })
        {
            for (var at = line.IndexOf(open); at >= 0; at = line.IndexOf(open, at + 1))
            {
                var end = line.IndexOfAny(['"', close], at + 1);
                if (end < 0 || line[end] != close || at == 0 || !(char.IsLetterOrDigit(line[at - 1]) || line[at - 1] is '_' or '-'))
                {
                    continue;
                }
                var label = line[(at + 1)..end];
                if (label.IndexOfAny(['(', ')']) >= 0 && !(open == '[' && label.StartsWith('(') && label.EndsWith(')')))
                {
                    spans.Add((at + 1, end));
                }
                at = end;
            }
        }
        // A pipe inside a quoted node label is its text, no link's: the quoted spans are blanked before the pipes are paired.
        var bare = QuotedSpan().Replace(line, match => new string(' ', match.Length));
        for (var at = pipes ? bare.IndexOf('|') : -1; at >= 0; at = bare.IndexOf('|', at + 1))
        {
            var end = bare.IndexOf('|', at + 1);
            if (end < 0)
            {
                break;
            }
            var label = line[(at + 1)..end];
            if (!label.Contains('"', StringComparison.Ordinal) && label.IndexOfAny(['(', ')']) >= 0)
            {
                spans.Add((at + 1, end));
            }
            at = end;
        }
        if (spans.Count == 0)
        {
            return null;
        }
        var result = new StringBuilder(line);
        foreach (var (start, end) in spans.OrderByDescending(x => x.Start))
        {
            result.Insert(end, '"').Insert(start, '"');
        }
        return result.ToString();
    }

    [GeneratedRegex("\"[^\"]*\"")]
    private static partial Regex QuotedSpan();

    [GeneratedRegex(@"^\s*(?:%%.*)?$")]
    private static partial Regex Comment();

    [GeneratedRegex(@"^\s*(?:graph|flowchart|agentflow-beta\b|swimlane-beta\b|erDiagram|gitGraph|gantt|info|pie|quadrantChart|xychart|requirement|sequenceDiagram|classDiagram|stateDiagram|journey|timeline|mindmap|kanban|sankey|packet|radar-beta|block|treeView-beta|architecture|eventmodeling|venn-beta|treemap|usecase-beta(?:\s|$)|cynefin-beta(?:[\s:]|$)|C4Context|(?i:ishikawa(?:-beta)?\b|wardley-beta|railroad-(?:ebnf-|abnf-|peg-)?beta))")]
    private static partial Regex DiagramStart();

    // Mermaid's C4 detector (`/^\s*C4Context|C4Container|…/`) finds the other four anywhere in the text.
    [GeneratedRegex("C4Container|C4Component|C4Dynamic|C4Deployment")]
    private static partial Regex C4Anywhere();

    [GeneratedRegex(@"^\s*(?:graph|flowchart)")]
    private static partial Regex FlowchartStart();

    [GeneratedRegex(@"^\s*(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\s*;?\s*$")]
    private static partial Regex FlowchartHeader();

    [GeneratedRegex(@"^\s*subgraph\b")]
    private static partial Regex Subgraph();

    [GeneratedRegex(@"^\s*end\s*;?\s*$")]
    private static partial Regex BlockEnd();

    [GeneratedRegex(@"^\s*(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b")]
    private static partial Regex Statement();

    // `end` where a node stands: at the start of a link or after `&`, or after a link's head (`-->`, `---`, `-.->`, `==>`, `--x`), not as
    // the text of a link written between its dashes (`A -- end --> B`) or between pipes.
    [GeneratedRegex(@"(?:^\s*|&\s*|(?:[-=.][>xo]|-{3,}|={3,}|\.-)\s*)end(?=\s*(?:$|;|&|<?[-=.]{2,}|[-=.][>xo]))")]
    private static partial Regex EndAsNode();

    [GeneratedRegex(@"^(?<indent> {0,3})(?<fence>`{3,}|~{3,})[ \t]*mermaid(?:[ \t][^\n]*)?$", RegexOptions.IgnoreCase)]
    private static partial Regex MermaidFence();
}
