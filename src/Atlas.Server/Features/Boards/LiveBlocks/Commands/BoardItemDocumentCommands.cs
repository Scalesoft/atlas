using Atlas.Markdown.Sync;
using Atlas.Server.Platform.Events;

namespace Atlas.Server.Features.Boards.LiveBlocks.Commands;

// The messages that change a board block's live document (F2): Commands, so their commit is durable and an expected refusal is quiet.
public sealed record OpenBoardItemCollaboration(Guid BoardId, Guid ItemId, MarkdownDocumentSchema Schema);
public sealed record BindBoardItemSchema(Guid ItemId, Guid Generation, MarkdownDocumentSchema? Schema);
public sealed record AppendBoardItemUpdate(Guid ItemId, Guid Generation, Guid ClientUpdateId, Guid AuthorId, DateTimeOffset ReceivedAtUtc, byte[] Update);
public sealed record FlushBoardItemDocument(Guid ItemId, Guid Generation, byte[] State, long CoveredSequence);
public sealed record MarkBoardItemSaved(Guid ItemId, Guid Generation, long Sequence);
public sealed record DropBoardItemDocument(Guid ItemId, Guid Generation);
/// <summary>Propagate what people typed in a block's live document into its props.block: keyed by the block, one at a time.</summary>
public sealed record PropagateBoardItem(Guid ItemId, Guid Generation) : IOutboxMessage;
/// <summary>The last peer left a block's document (BoardItemCollaborationStore.LastPeerLeftAsync).</summary>
public sealed record RequestBoardItemPropagation(Guid ItemId, Guid Generation);
