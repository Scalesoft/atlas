namespace Atlas.Server.Platform.Identity;

/// <summary>A signed-out browser session (BrowserSessionRevocations); its time is the database's (column default).</summary>
public class RevokedBrowserSession
{
    public virtual Guid Id { get; set; }
    public virtual Guid UserId { get; set; }
    public virtual DateTime RevokedAt { get; set; }
}
