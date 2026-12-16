using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Features.Collaboration.Domain;
using Atlas.Server.Platform.Content;

namespace Atlas.Server.Features.Pages.Domain;

/// <summary>Whether two stored forms of a page's content are the same page (SavePageHandler, PagePublications.HealAsync).</summary>
public static class PageDocuments
{
    /// <summary>
    /// The same document is the same page (D-M2), compared in its canonical form (<see cref="RichDocument.Canonical"/>): a stored revision
    /// written by another serializer, with its attributes at their default, a link's fixed target and rel or adjacent text of the same
    /// marks in two nodes (an older release stored them so, the editor keeps them as one), and the legacy envelope name, does not make an
    /// unchanged save a new revision. A live save (<paramref name="live"/>) declares the editor's plugins whatever the stored revision
    /// declared (an API write or an older release declared fewer): the session seeded from that revision, so its declarations are no
    /// change either, and neither is what opening it normalized (<see cref="BrowserSeed.Prepare"/>: the trailing paragraph after a final
    /// block, the table repair, the chart references), which a writer's editor checkpoints with nobody typing.
    /// </summary>
    public static bool Same(string stored, string requested, bool live)
    {
        if (stored == requested)
        {
            return true;
        }
        try
        {
            var before = JsonNode.Parse(stored, documentOptions: MarkdownDocumentValidator.JsonOptions);
            var after = JsonNode.Parse(requested, documentOptions: MarkdownDocumentValidator.JsonOptions);
            if (before is not JsonObject { } storedEnvelope || after is not JsonObject { } requestedEnvelope
                || !JsonNode.DeepEquals(Envelope(storedEnvelope, live), Envelope(requestedEnvelope, live)))
            {
                return false;
            }
            var document = RichDocument.Canonical(requestedEnvelope["document"]);
            if (JsonNode.DeepEquals(RichDocument.Canonical(storedEnvelope["document"]), document))
            {
                return true;
            }
            return live && storedEnvelope["document"] is JsonObject opened
                && JsonNode.DeepEquals(RichDocument.Canonical(BrowserSeed.Prepare((JsonObject)opened.DeepClone())), document);
        }
        catch (Exception ex) when (ex is JsonException or InvalidDataException)
        {
            return false;
        }
    }

    /// <summary>The envelope around the document as it counts: the legacy format name is the format, a live save's plugins do not count.</summary>
    private static JsonObject Envelope(JsonObject envelope, bool live)
    {
        var result = new JsonObject();
        foreach (var (key, value) in envelope)
        {
            if (key == "document" || (live && key == "plugins"))
            {
                continue;
            }
            result[key] = key == "format" && value is JsonValue name && name.TryGetValue<string>(out var format) && MarkdownDocumentValidator.IsFormat(format)
                ? MarkdownDocumentValidator.Format
                : value?.DeepClone();
        }
        return result;
    }
}
