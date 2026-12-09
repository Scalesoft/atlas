namespace Atlas.Server.Features.Auth.Domain;

/// <summary>An interval of an account's AI preferences (CurrentAiPreference); the open one is current. Closed by its writer, never changed.</summary>
public class UserAiPreference
{
    public virtual Guid Id { get; set; }
    public virtual Guid UserId { get; set; }
    public virtual string EditorSuggestions { get; set; } = "on";
    /// <summary>A JSON array of suggestion types.</summary>
    public virtual string DisabledSuggestionTypesJson { get; set; } = "[]";
    public virtual string SearchAnswer { get; set; } = "auto";
    public virtual string AssistantScope { get; set; } = "context";
    public virtual DateTime ActiveFrom { get; set; }
    public virtual DateTime? ActiveTo { get; set; }
}
