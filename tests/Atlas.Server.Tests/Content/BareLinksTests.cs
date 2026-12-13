using System.Text.Json.Nodes;
using Atlas.Server.Platform.Content;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// The server sees the bare links the editor's reader sees, and so reads a hand-written <c>==</c> in one as the editor does (5.4): the cases
/// of src/Atlas.Markdown/schema/linkify-patterns.json, which the editor writes from its own linkify (src/schema/linkify.test.ts).
/// </summary>
public sealed class BareLinksTests
{
    [Fact]
    public void Finds_the_links_the_editor_finds_in_a_word()
    {
        var failures = new List<string>();
        foreach (var item in Cases()["words"]!.AsArray())
        {
            var word = item!["word"]!.GetValue<string>();
            var expected = item["links"]!.AsArray().Select(link => (link![0]!.GetValue<int>(), link[1]!.GetValue<int>())).ToList();
            var found = BareLinks.Match(word).ToList();
            if (!expected.SequenceEqual(found))
            {
                failures.Add($"{word}: {string.Join(",", found)} instead of {string.Join(",", expected)}");
            }
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public void Reads_a_paragraph_with_bare_links_and_highlights_as_the_editor()
    {
        var failures = new List<string>();
        foreach (var item in Cases()["paragraphs"]!.AsArray())
        {
            var markdown = item!["markdown"]!.GetValue<string>();
            var read = MarkdownToRich.Parse(markdown, MarkdownToRich.PagePlugins).Blocks[0]!["content"];
            if (!RichDocument.StructurallyEqual(read, item["content"]))
            {
                failures.Add($"{markdown}: {read?.ToJsonString()} instead of {item["content"]!.ToJsonString()}");
            }
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public void A_long_word_of_many_highlight_marks_reads_in_linear_time()
    {
        // Found by the review of 5.4: every == looked for the links of its word anew and every opener scanned to the end for a closer.
        var markdown = string.Join("\n\n", Enumerable.Repeat("a.cz/" + string.Concat(Enumerable.Repeat("x==", 600)), 100));
        var watch = System.Diagnostics.Stopwatch.StartNew();
        MarkdownToRich.Parse(markdown, MarkdownToRich.PagePlugins);
        Assert.True(watch.ElapsedMilliseconds < 3000, $"{watch.ElapsedMilliseconds} ms");
    }

    private static JsonNode Cases()
    {
        using var stream = typeof(BareLinks).Assembly.GetManifestResourceStream("Atlas.Server.Platform.Content.linkify-patterns.json")!;
        return JsonNode.Parse(stream)!;
    }
}
