using System.Globalization;

namespace Atlas.Server.Platform;

/// <summary>
/// The one alphabetical order of names and titles in a list held whole in memory: Czech (ch after h, diacritics), numbers by value,
/// ignoring case. Never the current culture, which nothing sets: it is the operating system's. A list SQL pages is sorted by the
/// database, by code point (docs/operations.md, „Kolace databáze“).
/// </summary>
public static class CzechOrder
{
    public static readonly StringComparer Titles = StringComparer.Create(CultureInfo.GetCultureInfo("cs-CZ"), CompareOptions.IgnoreCase | CompareOptions.NumericOrdering);
}
