using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace Atlas.Server.Features.Skills;

/// <summary>
/// Znalosti 5.3 (docs/atlas-5.3-plan.md §2.2, §3, §4.1): the knowledge score, the thresholds of related topics, the weights of a narrower,
/// broader, related topic and of a product, and reading a query without a model (words, Czech word endings, the composite key).
/// </summary>
public static partial class SkillRanking
{
    /// <summary>From this similarity a neighbour's people are found too (after the exact ones, „Příbuzné téma · 0,90“).</summary>
    public const double Related = 0.80;

    /// <summary>From this similarity a neighbour is a topic suggestion only; below nothing (owner decision 8).</summary>
    public const double Suggestion = 0.70;

    /// <summary>A record without a level counts as „Prakticky“ in the order (it is never a number anybody sees).</summary>
    public const int UnratedLevel = 2;

    /// <summary>L × (0.5 + 0.5·e^(−months/24)): a higher and fresher level wins; a record with no date the reader may see counts as fresh.</summary>
    public static double Knowledge(int? level, DateTime? updatedAt, DateTime now)
    {
        var months = updatedAt is { } at ? Math.Max(0, (now - at).TotalDays / 30.44) : 0;
        return Math.Round((level ?? UnratedLevel) * (0.5 + 0.5 * Math.Exp(-months / 24)), 4);
    }

    /// <summary>How much a skill in a topic tells about the asked one: 1 the topic, 0.9 a narrower one by hand, a broader one by hand
    /// max(0.8, s²), a related one s² (0.90 → 0.81).</summary>
    public static double Relevance(string relation, double? similarity) => relation switch
    {
        "exact" => 1,
        "narrower" => 0.9,
        "broader" => Math.Max(0.8, Math.Pow(similarity ?? 0, 2)),
        _ => Math.Pow(similarity ?? 0, 2),
    };

    /// <summary>A skill in product <paramref name="skill"/> for a query about product <paramref name="asked"/> (plan §2.4): the same 1, in
    /// general 0.9, an overlapping product s², another product 0.5; nothing asked 1.</summary>
    public static double ContextWeight(Guid? asked, Guid? skill, double? similarity) => asked is null ? 1
        : skill == asked ? 1 : skill is null ? 0.9 : Math.Max(0.5, Math.Pow(similarity ?? 0, 2));

    /// <summary>Words that ask for a high level („expert na souhlasy“ → 4+).</summary>
    private static readonly HashSet<string> Experts = ["expert", "experta", "experti", "expertka", "odbornik", "odbornika", "odbornice", "specialista", "specialistu",
        "zkuseny", "zkuseneho", "senior"];

    /// <summary>Lower case without diacritics (the C# side of public.unaccent).</summary>
    public static string Plain(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return "";
        }
        var decomposed = value.ToLowerInvariant().Normalize(NormalizationForm.FormD);
        return new string(decomposed.Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray());
    }

    /// <summary>The composite key of <see cref="SkillStore.Fold"/> for plain text: „sharp“ after one letter is #, „plus plus“ ++, „dot net“ net,
    /// then only letters, digits, # and +.</summary>
    public static string Key(string plain)
    {
        var text = Sharp().Replace(plain, "$1#");
        text = PlusPlus().Replace(text, "$1++");
        text = DotNet().Replace(text, "net");
        return NotKey().Replace(text, "");
    }

    /// <summary>The words of plain text: letters and digits with # + and inner dots („vue.js“), a trailing dot dropped.</summary>
    public static string[] Words(string plain) => WordSplit().Split(plain).Select(w => w.TrimEnd('.')).Where(w => w.Length > 0).ToArray();

    /// <summary>Czech endings change („souhlasy“, „souhlasech“): a word of five letters or more matches by all but its last three, at least four.</summary>
    public static string Stem(string word) => word.Length <= 4 ? word : word[..Math.Max(4, word.Length - 3)];

    /// <summary>Whether the query's <paramref name="words"/> name <paramref name="name"/>: every word of the name is a query word or, longer than
    /// three letters, begins a query word by its stem; a name with #, + or a dot also when its composite key equals the key of one to three
    /// consecutive query words (Csharp and C sharp name C#, dotnet names .NET; Kubernetes does not name .NET).</summary>
    public static bool Names(string name, string[] words)
    {
        var plain = Plain(name);
        var own = Words(plain);
        if (own.Length > 0 && own.All(w => words.Any(q => q == w || w.Length > 3 && q.StartsWith(Stem(w), StringComparison.Ordinal))))
        {
            return true;
        }
        var folded = Key(plain);
        if (name.IndexOfAny(['#', '+', '.']) < 0 || folded.Length < 2)
        {
            return false;
        }
        for (var i = 0; i < words.Length; i++)
        {
            for (var n = 1; n <= 3 && i + n <= words.Length; n++)
            {
                if (Key(string.Join(' ', words[i..(i + n)])) == folded)
                {
                    return true;
                }
            }
        }
        return false;
    }

    /// <summary>How many words of <paramref name="name"/> the query has exactly: the exact name before one named by a word's stem
    /// („JavaScript“ names JavaScript before Java).</summary>
    public static int ExactWords(string name, string[] words) => Words(Plain(name)).Count(words.Contains);

    /// <summary>Whether every word of the query (three letters or more) is a word of <paramref name="name"/> in some Czech form: „souhlasy“ is
    /// in „Informované souhlasy“. The fallback when no topic is named in full.</summary>
    public static bool Covers(string name, string[] words)
    {
        var own = Words(Plain(name));
        var asked = words.Where(w => w.Length >= 3).ToArray();
        return asked.Length > 0 && asked.All(q => own.Any(w => w == q || w.Length > 3 && q.StartsWith(Stem(w), StringComparison.Ordinal)
            || q.Length > 3 && w.StartsWith(Stem(q), StringComparison.Ordinal)));
    }

    /// <summary>4 when the query asks for an expert, else 0 (no level asked).</summary>
    public static int LevelAsked(string[] words) => words.Any(Experts.Contains) ? 4 : 0;

    [GeneratedRegex(@"\b([a-z])[^a-z0-9]*sharp\b")]
    private static partial Regex Sharp();

    [GeneratedRegex(@"\b([a-z])[^a-z0-9]*plus[^a-z0-9]*plus\b")]
    private static partial Regex PlusPlus();

    [GeneratedRegex(@"\bdot[^a-z0-9]*net\b")]
    private static partial Regex DotNet();

    [GeneratedRegex("[^a-z0-9#+]+")]
    private static partial Regex NotKey();

    [GeneratedRegex(@"[^a-z0-9#+.]+")]
    private static partial Regex WordSplit();
}
