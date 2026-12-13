using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Atlas.Server.Platform.Content;

/// <summary>
/// The bare links the editor's reader sees in a word (markdown-it's linkify-it 5 with its default options, as markdownImportSyntax.ts
/// <c>inBareLink</c> asks it): addresses with a scheme (<c>https:</c>, <c>ftp:</c>, <c>//</c>, <c>mailto:</c>), domains with a known top-level
/// domain and e-mail addresses. The patterns are the editor's own, compiled from that linkify instance into
/// src/Atlas.Markdown/schema/linkify-patterns.json (src/schema/linkify.test.ts); <see cref="Match"/> is linkify-it's <c>match</c>.
/// </summary>
public static class BareLinks
{
    private const string Resource = "Atlas.Server.Platform.Content.linkify-patterns.json";

    private static readonly Lazy<Patterns> Compiled = new(Load);

    private sealed record Patterns(Regex SchemaSearch, Regex Http, Regex NoHttp, Regex Mailto, Regex LinkFuzzy, Regex EmailFuzzy);

    /// <summary>The links of <paramref name="text"/> as linkify-it finds them: each its start and end (exclusive), in order, none overlapping.</summary>
    public static IReadOnlyList<(int Index, int LastIndex)> Match(string text)
    {
        // JavaScript folds no sign into a letter without the u flag (K, Å); .NET folds them into k and å. One letter that folds to
        // nothing ASCII stands for them, at the same place.
        text = text.Replace('\u212A', '\u0416').Replace('\u212B', '\u0416');
        var patterns = Compiled.Value;
        var schemed = new List<(int Index, int LastIndex)>();
        for (var match = patterns.SchemaSearch.Match(text); match.Success; match = Next(patterns.SchemaSearch, text, match))
        {
            var position = match.Index + match.Length;
            var length = Validate(patterns, text, match.Groups[2].Value.ToLowerInvariant(), position);
            if (length > 0)
            {
                schemed.Add((match.Index + match.Groups[1].Length, position + length));
            }
        }
        var emails = Fuzzy(patterns.EmailFuzzy, text);
        var links = Fuzzy(patterns.LinkFuzzy, text);
        var result = new List<(int Index, int LastIndex)>();
        int a = 0, b = 0, c = 0, last = 0;
        while (true)
        {
            // linkify-it `choose`: the earliest, and of two at one place the longer; schemed before e-mail before link on a tie.
            (int Index, int LastIndex)? best = null;
            var from = -1;
            foreach (var (candidate, list) in new[] { (a < schemed.Count ? schemed[a] : ((int, int)?)null, 0), (b < emails.Count ? emails[b] : null, 1), (c < links.Count ? links[c] : null, 2) })
            {
                if (candidate is not { } item)
                {
                    continue;
                }
                if (best is not { } chosen || item.Item1 < chosen.Index || (item.Item1 == chosen.Index && item.Item2 > chosen.LastIndex))
                {
                    best = item;
                    from = list;
                }
            }
            if (best is not { } next)
            {
                return result;
            }
            _ = from switch { 0 => a++, 1 => b++, _ => c++ };
            if (next.Index < last)
            {
                continue;
            }
            result.Add(next);
            last = next.LastIndex;
        }
    }

    /// <summary>Whether the two characters at <paramref name="position"/> of <paramref name="word"/> lie in one of its bare links (<c>inBareLink</c>).</summary>
    public static bool Covers(string word, int position)
    {
        return word.AsSpan().IndexOfAny('.', ':', '@') >= 0 && Match(word).Any(link => link.Index < position + 2 && position < link.LastIndex);
    }

    private static Match Next(Regex regex, string text, Match previous)
    {
        // A JavaScript global regex goes on from the end of its match (one further after an empty one).
        var start = previous.Index + Math.Max(previous.Length, 1);
        return start > text.Length ? System.Text.RegularExpressions.Match.Empty : regex.Match(text, start);
    }

    private static List<(int Index, int LastIndex)> Fuzzy(Regex regex, string text)
    {
        var found = new List<(int Index, int LastIndex)>();
        for (var match = regex.Match(text); match.Success; match = Next(regex, text, match))
        {
            found.Add((match.Index + match.Groups[1].Length, match.Index + match.Length));
        }
        return found;
    }

    /// <summary>linkify-it's schema validators: the length of the link after its schema at <paramref name="position"/>, or 0.</summary>
    private static int Validate(Patterns patterns, string text, string schema, int position)
    {
        var tail = text[position..];
        switch (schema)
        {
            case "http:" or "https:" or "ftp:":
                return patterns.Http.Match(tail) is { Success: true } http ? http.Length : 0;
            case "//":
                if (patterns.NoHttp.Match(tail) is not { Success: true } noHttp || (position >= 3 && text[position - 3] is ':' or '/'))
                {
                    return 0;
                }
                return noHttp.Length;
            case "mailto:":
                return patterns.Mailto.Match(tail) is { Success: true } mailto ? mailto.Length : 0;
            default:
                return 0;
        }
    }

    private static Patterns Load()
    {
        using var stream = typeof(BareLinks).Assembly.GetManifestResourceStream(Resource)
            ?? throw new InvalidOperationException("The linkify patterns are not embedded.");
        var linkify = JsonNode.Parse(stream)!["linkify"]!;
        // JavaScript semantics: ASCII \d \w \s; case folding of the invariant culture (a regex takes the culture it is built in, and
        // ECMAScript mode refuses CultureInvariant); a timeout bounds a pathological word.
        var culture = System.Globalization.CultureInfo.CurrentCulture;
        System.Globalization.CultureInfo.CurrentCulture = System.Globalization.CultureInfo.InvariantCulture;
        try
        {
            Regex Compile(string name) => new(linkify[name]!.GetValue<string>(), RegexOptions.ECMAScript | RegexOptions.IgnoreCase, TimeSpan.FromSeconds(1));
            return new Patterns(Compile("schemaSearch"), Compile("http"), Compile("noHttp"), Compile("mailto"), Compile("linkFuzzy"), Compile("emailFuzzy"));
        }
        finally
        {
            System.Globalization.CultureInfo.CurrentCulture = culture;
        }
    }
}
