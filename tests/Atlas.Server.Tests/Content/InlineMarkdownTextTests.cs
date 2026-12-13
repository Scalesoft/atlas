using Atlas.Server.Features.Backups.Git;
using Atlas.Server.Features.ContentExport;
using Atlas.Server.Platform.Content;
using Xunit;

namespace Atlas.Server.Tests.Content;

/// <summary>
/// A page's or board's title is a line of inline Markdown; where only text fits (a file name, a PDF's running header, CSV, the labels
/// text is recognized by) it is its plain projection, as the web's `plainTitle`: marks, escapes and a link's address are gone, a start
/// that would open a block stays text.
/// </summary>
public sealed class InlineMarkdownTextTests
{
    [Theory]
    [InlineData("Audit – **komponenty** a `kód`", "Audit – komponenty a kód")]
    [InlineData("Plán [vydání](https://example.test/plan) \\*hvězda\\*", "Plán vydání *hvězda*")]
    [InlineData("# Není nadpis", "# Není nadpis")]
    [InlineData("C_funkce a C#", "C_funkce a C#")]
    // The editor reads no raw HTML (html: false) and writes < > & as entities; strike is one of the line's marks.
    [InlineData("Optional<T> a Vector<int>", "Optional<T> a Vector<int>")]
    [InlineData("A -&gt; B &amp; C", "A -> B & C")]
    [InlineData("~~starý~~ název", "starý název")]
    [InlineData("1. Úvod", "1. Úvod")]
    public void A_title_reads_as_its_text(string title, string plain) => Assert.Equal(plain, InlineMarkdownText.Plain(title));

    [Fact]
    public void A_file_name_holds_the_words_of_a_formatted_title_not_its_marks_or_addresses()
    {
        Assert.Equal("Audit – komponenty a kód", ContentExportNames.Stem(InlineMarkdownText.Plain("Audit – **komponenty** a `kód`"), "stranka"));
        Assert.Equal("plan-vydani", GitBackupLayout.Slug(InlineMarkdownText.Plain("Plán [vydání](https://example.test/plan)")));
    }
}
