using System.Text.RegularExpressions;
using Atlas.Server.Features.Access.Contracts;
using Atlas.Server.Features.Access.Domain;
using Atlas.Server.Platform.Localization;

namespace Atlas.Server.Features.Access;

/// <summary>
/// The words the access layer itself puts into its answers, in the request's language (as <c>JobTexts</c>): fixed texts by the Czech
/// text as the key (<see cref="ErrorTexts"/>), counted and named ones by their pattern. Names of people, groups, spaces and objects
/// are never translated.
/// </summary>
public static partial class AccessTexts
{
    private static readonly (Regex Pattern, string English)[] Patterns =
    [
        (SpaceAdmin(), "Admin of space $1"),
        (SpaceRoleOf(), "From a role in the space ($1)"),
        (OwnerOnly(), "$1: only they share it, change access and delete it"),
        (OneMember(), "1 member"), (Members(), "$1 members"),
        (OneInheriting(), "1 page inherits the access of the space"), (Inheriting(), "$1 pages inherit the access of the space"),
        (OneSecret(), "1 secret"), (Secrets(), "$1 secrets"),
        (OneProject(), "1 project"), (Projects(), "$1 projects")
    ];

    public static PrincipalAccess Translate(PrincipalAccess access, string language)
        => language != RequestLanguage.English ? access : access with
        {
            Principal = access.Principal.Kind == AccessPrincipal.Group
                ? access.Principal with { Detail = Text(language, access.Principal.Detail) }
                : access.Principal,
            Entries = access.Entries.Select(entry => entry with
            {
                Title = entry.Kind == "wiki" ? Text(language, entry.Title)! : entry.Title,
                ParentTitle = entry.Kind == "item" ? Text(language, entry.ParentTitle) : entry.ParentTitle,
                Note = Note(language, entry.Note),
                Sources = Sources(language, entry.Sources)
            }).ToArray()
        };

    public static ResourceAccess Translate(ResourceAccess access, string language)
        => language != RequestLanguage.English ? access : access with
        {
            Resource = Translate(access.Resource, language),
            Automatic = access.Automatic.Select(row => row with { Label = Text(language, row.Label)!, Detail = Text(language, row.Detail)! }).ToArray(),
            Entries = access.Entries.Select(entry => entry with
            {
                Subject = entry.Subject.Kind == AccessPrincipal.Group
                    ? entry.Subject with { Detail = Text(language, entry.Subject.Detail) }
                    : entry.Subject,
                Sources = Sources(language, entry.Sources)
            }).ToArray()
        };

    public static AccessResource Translate(AccessResource resource, string language)
        => language != RequestLanguage.English ? resource : resource with
        {
            ParentTitle = resource.Kind == "item" ? Text(language, resource.ParentTitle) : resource.ParentTitle,
            Note = Note(language, resource.Note)
        };

    // A group source is labelled by the group's name; every other label is the server's own.
    private static IReadOnlyList<AccessEntrySource> Sources(string language, IReadOnlyList<AccessEntrySource> sources)
        => sources.Select(source => source.Via == AccessSources.Group ? source : source with { Label = Text(language, source.Label)! }).ToArray();

    // A token's note joins several words with " · " ("Čte · Zapisuje · MCP").
    private static string? Note(string language, string? note)
        => note is null ? null : string.Join(" · ", note.Split(" · ").Select(part => Text(language, part)));

    private static string? Text(string language, string? czech)
    {
        if (string.IsNullOrEmpty(czech))
        {
            return czech;
        }
        foreach (var (pattern, english) in Patterns)
        {
            if (pattern.IsMatch(czech))
            {
                return pattern.Replace(czech, english);
            }
        }
        return ErrorTexts.Translate(language, czech);
    }

    [GeneratedRegex("^Správce prostoru (.+)$")] private static partial Regex SpaceAdmin();
    [GeneratedRegex(@"^Z role v prostoru \((.+)\)$")] private static partial Regex SpaceRoleOf();
    [GeneratedRegex("^(.+): jediný sdílí, mění přístupy a maže$")] private static partial Regex OwnerOnly();
    [GeneratedRegex("^1 člen$")] private static partial Regex OneMember();
    [GeneratedRegex(@"^(\d+) (?:členové|členů)$")] private static partial Regex Members();
    [GeneratedRegex("^1 stránka přebírá přístup prostoru$")] private static partial Regex OneInheriting();
    [GeneratedRegex(@"^(\d+) (?:stránky přebírají|stránek přebírá) přístup prostoru$")] private static partial Regex Inheriting();
    [GeneratedRegex("^1 heslo$")] private static partial Regex OneSecret();
    [GeneratedRegex(@"^(\d+) (?:hesla|hesel)$")] private static partial Regex Secrets();
    [GeneratedRegex("^1 projekt$")] private static partial Regex OneProject();
    [GeneratedRegex(@"^(\d+) (?:projekty|projektů)$")] private static partial Regex Projects();
}
