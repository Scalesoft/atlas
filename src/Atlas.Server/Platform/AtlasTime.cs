namespace Atlas.Server.Platform;

/// <summary>The time zone Atlas counts days in and shows times of.</summary>
public static class AtlasTime
{
    public const string ZoneId = "Europe/Prague";

    public static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById(ZoneId);
}
