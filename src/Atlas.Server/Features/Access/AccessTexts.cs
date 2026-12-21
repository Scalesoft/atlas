using Atlas.Server.Features.Access.Contracts;
using Atlas.Server.Features.Access.Domain;
using Atlas.Server.Platform.Localization;

namespace Atlas.Server.Features.Access;

/// <summary>The labels and notes of who has access and why, in the request's language: the kinds say them in Czech, the endpoints translate the
/// answer (as <c>JobTexts</c> does). The names of people, groups, spaces and vaults in them stay as they are.</summary>
public static class AccessTexts
{
    /// <summary>What the kinds fill with a name or a count (AccessSources, AccessNotes and the sources of the kinds). The longer of two that match comes first.</summary>
    private static readonly string[] Templates =
    [
        "Správce prostoru {space}", "Z role v prostoru ({name})", "Z trezoru {vault} ({name})", "Z trezoru {vault}", "Sdílí {owner}", "{owner}: jediný sdílí, mění přístupy a maže",
        "{count} člen", "{count} členové", "{count} členů",
        "{count} stránka přebírá přístup prostoru", "{count} stránky přebírají přístup prostoru", "{count} stránek přebírá přístup prostoru",
        "{count} heslo", "{count} hesla", "{count} hesel", "{count} projekt", "{count} projekty", "{count} projektů"
    ];

    public static PrincipalAccess Translate(PrincipalAccess access, string language) => language != RequestLanguage.English ? access : access with
    {
        Principal = access.Principal.Kind == AccessPrincipal.Group ? access.Principal with { Detail = Text(access.Principal.Detail) } : access.Principal,
        Entries = access.Entries.Select(entry => entry with
        {
            Title = entry.ResourceId == "wiki" ? Text(entry.Title)! : entry.Title,
            ParentTitle = Parent(entry.Kind, entry.ParentTitle),
            Note = Note(entry.Note),
            Sources = Sources(entry.Sources)
        }).ToList()
    };

    public static ResourceAccess Translate(ResourceAccess access, string language) => language != RequestLanguage.English ? access : access with
    {
        Resource = Translate(access.Resource, language),
        Automatic = access.Automatic.Select(row => row with { Label = Text(row.Label)!, Detail = Text(row.Detail)! }).ToList(),
        Entries = access.Entries.Select(entry => entry with
        {
            Subject = entry.Subject.Kind == AccessPrincipal.Group ? entry.Subject with { Detail = Text(entry.Subject.Detail) } : entry.Subject,
            Sources = Sources(entry.Sources)
        }).ToList()
    };

    public static AccessResource Translate(AccessResource resource, string language) => language != RequestLanguage.English ? resource : resource with
    {
        ParentTitle = Parent(resource.Kind, resource.ParentTitle), Note = Note(resource.Note)
    };

    /// <summary>Where an item is said by a word of the server; above every other kind is a name.</summary>
    private static string? Parent(string kind, string? title) => kind == "item" ? Text(title) : title;

    /// <summary>A note joins several words: „Čte · Zapisuje · REST API“ of a token.</summary>
    private static string? Note(string? note) => note is null ? null : string.Join(" · ", note.Split(" · ").Select(Text));

    /// <summary>The label of a group source is the group's name.</summary>
    private static List<AccessEntrySource> Sources(IReadOnlyList<AccessEntrySource> sources)
        => sources.Select(source => source.Via == AccessSources.Group ? source : source with { Label = Text(source.Label)! }).ToList();

    private static string? Text(string? czech) => czech is null ? null : ErrorTexts.TranslateFilled(RequestLanguage.English, czech, Templates);
}
