namespace Atlas.Server.Features.ApiActivity.Domain;

/// <summary>A recorded API, MCP or assistant call (ApiActivity), read for the activity summary; written in SQL text with its audit
/// event in one statement (RecordApiActivityHandler).</summary>
public class ApiActivityRecord
{
    public virtual long Id { get; set; }
    public virtual DateTime OccurredAt { get; set; }
    public virtual Guid ActorId { get; set; }
    public virtual Guid? TokenId { get; set; }
    public virtual string Channel { get; set; } = "";
    public virtual string Operation { get; set; } = "";
    public virtual Guid? PageId { get; set; }
    public virtual Guid? SpaceId { get; set; }
    public virtual string Outcome { get; set; } = "";
    public virtual int? ResultVersion { get; set; }
    public virtual string? RequestId { get; set; }
}
