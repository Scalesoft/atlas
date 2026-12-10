namespace Atlas.Server.Features.Boards.LiveBlocks.Queries;

// The messages that read a board block's live document and its block (F2).
public sealed record AuthorizeBoardItemCollaborator(Guid ItemId, Guid Generation, Guid UserId, Guid? SessionId);
public sealed record LoadBoardItemDocument(Guid ItemId, Guid Generation);
public sealed record HasBoardItemExternalChange(Guid ItemId, Guid Generation);
/// <summary>The live documents of <paramref name="ItemIds"/> a batch of <paramref name="BoardId"/> may write into.</summary>
public sealed record GetBlockDocuments(Guid BoardId, Guid? OperationId, Guid[] ItemIds);
public sealed record GetBoardItemBlocks(Guid[] ItemIds);
public sealed record GetBoardItemBlockDocument(Guid ItemId);
/// <summary>A block's document as its propagation reads it: its board, what it saved, and who to write as.</summary>
public sealed record GetBoardItemHead(Guid ItemId, Guid Generation);
