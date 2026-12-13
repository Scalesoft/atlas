using System.Text.RegularExpressions;

namespace Atlas.Server.Platform.Content;

/// <summary>
/// The plain text of one line of inline Markdown: a page's or a board's title, a contact's name (AGENTS.md „Every text of every object
/// is Markdown“). A start that would open a block stays text, as the web renders the line (escapeInlineMarkdown in boardMarkdownText.ts,
/// plainTitle in relationsApi.ts). For what Markdown cannot carry: sorting, file names, a PDF's running header, CSV, recognition labels.
/// </summary>
public static partial class InlineMarkdownText
{
    // As the editor reads a line: no raw HTML (`Optional<T>` is text), strike (`~~a~~`) is a mark.
    private static readonly Markdig.MarkdownPipeline Pipeline = Markdig.MarkdownExtensions.UseEmphasisExtras(Markdig.MarkdownExtensions.DisableHtml(new Markdig.MarkdownPipelineBuilder())).Build();

    public static string Plain(string? line)
    {
        line ??= "";
        var escaped = ThematicBreak().IsMatch(line) ? "\\" + line : OrderedStart().Replace(BlockStart().Replace(line, "$1\\$2"), "$1\\$2");
        return Whitespace().Replace(Markdig.Markdown.ToPlainText(escaped, Pipeline), " ").Trim();
    }

    [GeneratedRegex(@"^(\s*)(#{1,6}(?=\s|$)|>|[-+*](?=\s)|```|~~~)")]
    private static partial Regex BlockStart();

    [GeneratedRegex(@"^(\s*\d+)([.)])(?=\s)")]
    private static partial Regex OrderedStart();

    [GeneratedRegex(@"^\s*([-*_])(\s*\1){2,}\s*$")]
    private static partial Regex ThematicBreak();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
