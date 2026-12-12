using System.Text.Json.Nodes;
using Atlas.Server.Platform.Content;

namespace Atlas.Server.Features.Boards.LiveBlocks;

/// <summary>
/// An item's text (F3) as its live document's <c>doc</c> node: the Markdown read by the strict parser that reads the editor's Markdown for
/// MCP (§ 4 P3/P4), so a text written beside the document reaches it as one update instead of ending it. Links stay as written: the board
/// already shows them to its readers, and a page reference resolves its title with each viewer's rights; <c>[[Název]]</c> stays text.
/// </summary>
public static class BoardItemTextDocument
{
    private static readonly MergeContext Context = new(_ => PageLinkResolution.None, _ => true, () => Guid.NewGuid().ToString());

    /// <exception cref="ApiException">The text holds what a new document may not (a component placeholder, a password reference).</exception>
    /// <exception cref="InvalidDataException">The server reads the text otherwise than it is written (a link it keeps only as text, an image, a
    /// warning of its reader): the document ends instead, and its editors read the text again with the editor's own reader.</exception>
    public static string Document(string kind, string markdown)
    {
        var converted = RichMarkdownMerge.CreateDocument(markdown, Context);
        if (converted.Warnings.Count > 0 || BoardItemText.FromProjection(kind, converted.Markdown) != BoardItemText.FromProjection(kind, markdown))
        {
            throw new InvalidDataException("The server reads this text otherwise than the editor does.");
        }
        return JsonNode.Parse(converted.ContentJson)!["document"]!.ToJsonString();
    }
}
