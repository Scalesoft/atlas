using System.Text.Json;
using NHibernate.Linq;
using Atlas.Server.Features.Auth.Domain;
using Atlas.Server.Features.Auth.Contracts;
using NHibernate;
using ISession = NHibernate.ISession;

namespace Atlas.Server.Features.Auth.Queries;

/// <summary>A user's current AI preferences. Never stored means the defaults. Native SQL because the type list is jsonb.</summary>
public static class CurrentAiPreference
{
    public const string On = "on";
    public static readonly string[] Modes = [On, "rules", "off"];
    /// <summary>The suggestion types of the editor-assist catalogue, in catalogue order.</summary>
    public static readonly string[] SuggestionTypes = ["contact", "page-link", "issue", "structure", "link-mention"];

    public const string DefaultSearchAnswer = "auto";
    public const string DefaultAssistantScope = "context";
    public static readonly string[] SearchAnswers = [DefaultSearchAnswer, "ask", "never"];
    public static readonly string[] AssistantScopes = [DefaultAssistantScope, "wiki"];

    public sealed record Row(string EditorSuggestions, string[] DisabledSuggestionTypes, DateTime ActiveFrom, string SearchAnswer = DefaultSearchAnswer, string AssistantScope = DefaultAssistantScope);

    public static async Task<Row?> LoadAsync(ISession session, Guid userId, CancellationToken ct)
    {
        var row = await session.Query<UserAiPreference>().Where(p => p.UserId == userId && p.ActiveTo == null)
            .Select(p => new { p.EditorSuggestions, p.DisabledSuggestionTypesJson, p.ActiveFrom, p.SearchAnswer, p.AssistantScope })
            .SingleOrDefaultAsync(ct);
        if (row is null)
        {
            return null;
        }
        var types = JsonSerializer.Deserialize<string[]>(row.DisabledSuggestionTypesJson) ?? [];
        return new Row(row.EditorSuggestions, types, DateTime.SpecifyKind(row.ActiveFrom, DateTimeKind.Utc), row.SearchAnswer, row.AssistantScope);
    }

    public static AiPreferencesView ToView(Row? row)
        => new(row?.EditorSuggestions ?? On, row?.DisabledSuggestionTypes ?? [], row is null ? null : AdministrationVersion.Format(row.ActiveFrom),
            row?.SearchAnswer ?? DefaultSearchAnswer, row?.AssistantScope ?? DefaultAssistantScope);
}
