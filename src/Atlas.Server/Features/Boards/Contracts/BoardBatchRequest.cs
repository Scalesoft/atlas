using Atlas.Markdown.Sync;

namespace Atlas.Server.Features.Boards.Contracts;

/// <summary>One gesture: a client-chosen operation id (the retry key) and 1–200 changes, applied all or none.</summary>
/// <param name="Schema">The web's block editor schema, which a web batch that writes a block's node names (<see cref="LiveBlocks.BoardBlockSchemaGuard"/>).</param>
public sealed record BoardBatchRequest(Guid? OperationId, IReadOnlyList<BoardChange>? Changes, MarkdownDocumentSchema? Schema = null);
