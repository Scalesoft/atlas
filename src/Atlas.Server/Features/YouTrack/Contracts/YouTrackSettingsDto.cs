namespace Atlas.Server.Features.YouTrack.Contracts;

/// <param name="ProjectKeys">The projects' short names by ID, as the last answer of YouTrack gave them: what the settings offer and show instead of the IDs.</param>
public sealed record YouTrackSettingsDto(bool ModuleEnabled, bool Enabled, string BaseUrl, bool HasToken, string? Version,
    YouTrackSpace[] Spaces, YouTrackSpaceProjects[] SpaceProjects, string Status, IReadOnlyDictionary<string, string> ProjectKeys);
