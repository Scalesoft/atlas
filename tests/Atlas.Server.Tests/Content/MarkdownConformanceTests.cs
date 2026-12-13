using System.Text.Json.Nodes;
using Atlas.Server.Platform.Content;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// The server's half of the Markdown contract (docs/markdown/analysis-source-5.4.md §5): every sample of the editor's
/// conformance corpus (tests/fixtures/content/conformance.json: each inline node, mark and hostile text in every context)
/// goes through the path MCP and the API write with, the projection with its ⟦c:N⟧ placeholders and the merge back.
/// A sample's block is text in the projection, not one opaque placeholder, and an edit of its last word changes that word
/// and nothing else: the edited block is read from Markdown, so the merge keeping the original cannot answer for it.
/// The writer's parity with the editor is EditorMarkdownWriterParityTests.
/// </summary>
public sealed class MarkdownConformanceTests
{
    /// <summary>
    /// What the projection still shows as an opaque block, with the reason; the list only shrinks (a fixed entry fails too).
    /// Underline is a token of the contract: Markdown has no form for it.
    /// </summary>
    private static readonly Dictionary<string, string> Pending = new(StringComparer.Ordinal)
    {
        ["\"underline\""] = "Token: Markdown has no underline.",
    };

    public static TheoryData<string> Documents()
    {
        var data = new TheoryData<string>();
        foreach (var item in Corpus().Where(item => item["name"]!.GetValue<string>() != "blocks"))
        {
            data.Add(item["name"]!.GetValue<string>());
        }
        return data;
    }

    [Theory]
    [MemberData(nameof(Documents))]
    public void Each_sample_is_text_in_the_projection_and_an_edit_changes_that_word_and_nothing_else(string name)
    {
        // MCP refuses any `:secret{` in what it writes (secret_directive_forbidden), plain text included, by design.
        var content = JsonNode.Parse(Corpus().Single(entry => entry["name"]!.GetValue<string>() == name)["content"]!.ToJsonString()
            .Replace(":secret{secretId=1}", ":secret(secretId=1)", StringComparison.Ordinal))!.AsObject();
        var failures = new List<string>();
        var pending = new HashSet<string>(StringComparer.Ordinal);
        foreach (var sample in Samples(content))
        {
            var json = sample.ToJsonString();
            var listed = Pending.Keys.FirstOrDefault(key => json.Contains(key, StringComparison.Ordinal));
            var document = RichDocument.Parse(json);
            var projection = Project(document);
            if (projection.Markdown.Split('\n').Any(line => line.StartsWith('⟦') && line.EndsWith('⟧')))
            {
                if (listed is null)
                {
                    failures.Add("opaque: " + json);
                }
                else
                {
                    pending.Add(listed);
                }
                continue;
            }
            var edited = JsonNode.Parse(json)!;
            var last = Nodes(edited["document"]!).Last(node => node["type"]?.GetValue<string>() == "text" && node["text"]!.GetValue<string>().EndsWith("po.", StringComparison.Ordinal));
            last["text"] = last["text"]!.GetValue<string>()[..^3] + "potom.";
            // The edited page's projection is the original's with that word changed: its placeholders are numbered the same.
            var merged = RichMarkdownMerge.ReplaceAll(document, projection, Project(RichDocument.Parse(edited.ToJsonString())).Markdown,
                new MergeContext(_ => PageLinkResolution.None, _ => false, () => Guid.NewGuid().ToString()));
            // A space at the edge of bold or italic is written outside the mark, which nobody sees (the editor's test compares the same).
            if (!RichDocument.StructurallyEqual(WithoutHeadingIds(Expelled(edited["document"]!)), WithoutHeadingIds(JsonNode.Parse(merged.ContentJson)!["document"]!)))
            {
                failures.Add("edit: " + json + "\n  became " + JsonNode.Parse(merged.ContentJson)!["document"]!.ToJsonString());
            }
        }
        Assert.True(failures.Count == 0, string.Join("\n", failures));
    }

    [Fact]
    public void Every_pending_entry_still_happens()
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in Corpus().Where(item => item["name"]!.GetValue<string>() != "blocks"))
        {
            var content = JsonNode.Parse(item["content"]!.ToJsonString().Replace(":secret{secretId=1}", ":secret(secretId=1)", StringComparison.Ordinal))!.AsObject();
            foreach (var sample in Samples(content))
            {
                var json = sample.ToJsonString();
                var listed = Pending.Keys.FirstOrDefault(key => json.Contains(key, StringComparison.Ordinal));
                if (listed is not null && Project(RichDocument.Parse(json)).Markdown.Split('\n').Any(line => line.StartsWith('⟦') && line.EndsWith('⟧')))
                {
                    seen.Add(listed);
                }
            }
        }
        Assert.Equal([], Pending.Keys.Where(key => !seen.Contains(key)).ToList());
    }

    /// <summary>The corpus document's samples one by one: a list, quote or alert per item, a table per row.</summary>
    private static IEnumerable<JsonObject> Samples(JsonObject content)
    {
        foreach (var block in content["document"]!["content"]!.AsArray().Skip(1))
        {
            var type = block!["type"]!.GetValue<string>();
            IEnumerable<JsonNode> blocks = type switch
            {
                "bulletList" or "orderedList" or "taskList" or "blockquote" or "callout" => block["content"]!.AsArray().Select(item =>
                {
                    var one = new JsonObject { ["type"] = type, ["content"] = new JsonArray(item!.DeepClone()) };
                    if (block["attrs"] is { } attrs)
                    {
                        one["attrs"] = attrs.DeepClone();
                    }
                    return (JsonNode)one;
                }),
                "table" => block["content"]!.AsArray().Skip(1).Select(row =>
                    (JsonNode)new JsonObject { ["type"] = "table", ["content"] = new JsonArray(block["content"]![0]!.DeepClone(), row!.DeepClone()) }),
                _ => [block.DeepClone()],
            };
            foreach (var one in blocks)
            {
                yield return new JsonObject
                {
                    ["format"] = "atlas-rich", ["version"] = 1, ["plugins"] = content["plugins"]!.DeepClone(),
                    ["document"] = new JsonObject { ["type"] = "doc", ["content"] = new JsonArray(one) },
                };
            }
        }
    }

    private static JsonNode Expelled(JsonNode node)
    {
        var copy = RichMarkdownProjection.WithSpacesOutsideMarks(node);
        foreach (var (child, index) in (copy["content"] as JsonArray ?? []).Select((child, index) => (child, index)).ToList())
        {
            copy["content"]![index] = Expelled(child!);
        }
        return copy;
    }

    private static IEnumerable<JsonObject> Nodes(JsonNode node)
    {
        yield return node.AsObject();
        foreach (var child in node["content"]?.AsArray() ?? [])
        {
            foreach (var descendant in Nodes(child!))
            {
                yield return descendant;
            }
        }
    }

    /// <summary>
    /// A heading without an id gets one from the merge, as a new heading does, and a list read from Markdown says whether
    /// it is tight (as the page source compares, session.ts `comparable`).
    /// </summary>
    private static JsonNode WithoutHeadingIds(JsonNode document)
    {
        var copy = document.DeepClone();
        foreach (var node in Nodes(copy))
        {
            node["attrs"]?.AsObject().Remove("headingId");
            node["attrs"]?.AsObject().Remove("tight");
            if (node["attrs"] is JsonObject { Count: 0 })
            {
                node.Remove("attrs");
            }
        }
        return copy;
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
