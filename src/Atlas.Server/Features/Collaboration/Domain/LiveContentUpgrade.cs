using System.Text.Json;
using System.Text.Json.Nodes;
using Atlas.Markdown.Sync;
using Atlas.Server.Platform.Content;

namespace Atlas.Server.Features.Collaboration.Domain;

/// <summary>
/// atlas-requirements 3 → 4 (shape §6), diagrams 3 → 4 and charts 1 → 2 in a live document. OpenCollaboration moves a live state of a previous host schema,
/// unsaved edits included, to a new generation unchanged (<see cref="CollaborationSchema.UpgradeKnownSchema"/>); its requirements still name
/// their party in the facts line, its diagrams keep their source and its charts their grid in the attribute. After the commit, the server moves
/// them as the editor's own migrations do (<see cref="RequirementHeadings.MoveParty"/>, the diagram and chart rules of
/// <see cref="LegacyDocumentRepair"/>), as one live write of
/// the channel system, so MCP and readers read the new shape before any editor loads the document. MoveParty moves nothing on a version-4
/// document and only sets attributes, so this and the web's migration converge; a diagram's source only the server moves into its text and a
/// chart's grid into its rows (the editor's live migration leaves them), as inserted content would not converge: two writers would leave it twice.
/// Every update names an account (CollaborationUpdate.UserId): the one whose unsaved edits it converts, or the one who opened the page when a
/// snapshot covers them all; the channel says it was the system.
/// </summary>
public sealed class LiveContentUpgrade(LiveDocumentWriter writer, ILiveWriteAuthority authority, ILogger<LiveContentUpgrade> log)
{
    private static readonly YjsDocumentMaterializer Host = new(HostDocumentValidator.Instance.Schema, maxPayloadBytes: 16L * 1024 * 1024);

    /// <returns>True when it appended the conversion.</returns>
    /// <param name="opener">The account that opened the page: the conversion's author when no update after the snapshot names one.</param>
    public async Task<bool> ConvertAsync(string documentId, Guid opener, CancellationToken ct)
    {
        try
        {
            await using var hold = await writer.HoldAsync(documentId, ct);
            if (hold is null)
            {
                return false;
            }
            var document = JsonNode.Parse(Host.Materialize(hold.Snapshot, hold.Updates.Select(update => (ReadOnlyMemory<byte>)update).ToArray()))!.AsObject();
            var schema = hold.Schema ?? CollaborationSchema.KnownHostSchemas[^1];
            var moved = document["content"] is JsonArray content && RequirementHeadings.MoveParty(content);
            // Of the content migrations only the diagrams' and charts' move: the others stay the editor's own (its snapshotter, one writer).
            var repaired = false;
            foreach (var block in Modules(document).ToList())
            {
                repaired |= LegacyDocumentRepair.Repair(block);
            }
            var author = hold.AuthorAfter(0) ?? opener.ToString();
            if (!moved && !repaired)
            {
                // The stored projection is the previous editor's, which this editor's save never equals (collaboration_conflict in the
                // 3.5.2 → 3.6 upgrade test): the head is projected again as this host reads it. A conversion appends an update instead,
                // whose snapshot the snapshotter pushes.
                await hold.AdoptAsync(await authority.CheckpointAsync(schema, hold.Snapshot, hold.Updates, hold.Sequence, ct), ct);
                return false;
            }
            using var target = JsonDocument.Parse(document.ToJsonString());
            var update = await authority.WriteAsync(schema, hold.Snapshot, hold.Updates, target.RootElement, hold.Sequence + 1, ct);
            await hold.AppendAsync(new CollabUser(author, "Atlas"), update, new UpdateOrigin(RequestChannel.System.Code), ct);
            log.LogInformation("Live document {DocumentId} moved to the current content shape (requirements: the party in the heading; diagrams: the source as text; charts: the grid as rows)", documentId);
            return true;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Nothing is lost either way: the editor moves the requirements' party on load, a diagram reads and saves in either shape, and
            // its stored revisions are moved by the job and on read.
            log.LogWarning(error, "The server could not move live document {DocumentId} to the current content shape", documentId);
            return false;
        }
    }

    private static IEnumerable<JsonObject> Modules(JsonNode? node) => node is not JsonObject value ? []
        : RichDocument.TypeOf(value) is "diagram" or "chart" ? [value] : (value["content"] as JsonArray ?? []).SelectMany(Modules);
}
