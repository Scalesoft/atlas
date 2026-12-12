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
    public static string Document(string markdown)
        => JsonNode.Parse(RichMarkdownMerge.CreateDocument(markdown, Context).ContentJson)!["document"]!.ToJsonString();
}
