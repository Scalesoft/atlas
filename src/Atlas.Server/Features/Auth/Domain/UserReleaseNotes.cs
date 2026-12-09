namespace Atlas.Server.Features.Auth.Domain;

/// <summary>The newest release whose notes the account has seen („Co je nového“); one row per account.</summary>
public class UserReleaseNotes
{
    public virtual Guid UserId { get; set; }
    public virtual string SeenVersion { get; set; } = "";
}
