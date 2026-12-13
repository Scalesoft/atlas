using System.Text.Json.Nodes;
using Atlas.Server.Features.Search.Domain;
using Atlas.Server.Platform.Content;
using Atlas.Server.Tests.Platform;
using Npgsql;
using Xunit;

namespace Atlas.Server.Tests.Search;

/// <summary>
/// The searchable body of a page (<see cref="SearchText.Body"/>, in code since 5.4): its Markdown without password references, then the
/// source of every OpenAPI specification its Markdown does not carry. A page stored before 5.4 (its Markdown holds a specification's
/// summary only) gets the body the database computed until then, so no stored document changes; a page whose Markdown carries the
/// specification in its ```a-openapi fence gets it once.
/// </summary>
public sealed class SearchBodyTests
{
    internal const string Spec = "openapi: 3.1.0\ninfo:\n  title: Fakturace\n  version: '2.1'\npaths:\n  /invoices:\n    get:\n      summary: Seznam faktur\n";

    /// <summary>The body as SearchSqlText computed it until 5.4 (atlas_search_body), kept here as the reference of the stored documents.</summary>
    internal const string StoredBodySql = """
        SELECT CASE WHEN c.text='' THEN regexp_replace(@markdown,'::?secret\{[^{}' || chr(10) || ']*\}',' ','g')
          ELSE regexp_replace(@markdown,'::?secret\{[^{}' || chr(10) || ']*\}',' ','g') || E'\n\n' || c.text END
        FROM (SELECT (CASE WHEN strpos(@content,'"openapi"')=0 THEN '' ELSE COALESCE((
          SELECT left(string_agg(source #>> '{}',E'\n\n'),300000)
          FROM jsonb_path_query(CAST(@content AS jsonb),'strict $.** ? (@.type == "openapi").attrs.data.source','{}',true) AS source
          WHERE jsonb_typeof(source)='string'),'') END) AS text OFFSET 0) c
        """;

    internal static JsonObject Api(string source, string name = "billing.yaml") => new()
    {
        ["type"] = "openapi", ["attrs"] = new JsonObject { ["data"] = new JsonObject { ["version"] = 1, ["filename"] = name, ["source"] = source } },
    };

    internal static string Content(params JsonObject[] blocks) => new JsonObject
    {
        ["format"] = "atlas-rich", ["version"] = 1, ["document"] = new JsonObject { ["type"] = "doc", ["content"] = new JsonArray(blocks) },
    }.ToJsonString();

    [PostgreSqlFact]
    public async Task A_page_stored_before_5_4_keeps_the_body_the_database_computed()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_search_body_");
        JsonObject Paragraph() => RichNodes.Node("paragraph", RichNodes.Text("Heslo :secret{secretId=1} a text."));
        var nested = RichNodes.Node("callout", [Api(Spec, "nested.yaml")], new JsonObject { ["variant"] = "note" });
        var cases = new (string Markdown, string Content)[]
        {
            ("Úvod a ::secret{secretId=2}\n\nFakturace · v2.1 · billing.yaml", Content(Paragraph(), Api(Spec), nested, Api(Spec.Replace("\n", "\r\n", StringComparison.Ordinal)))),
            ("Jen text", Content(Paragraph())),
            ("Obří specifikace", Content(Api(new string('é', 299_990) + "😀😀😀😀😀😀😀"), Api("druhá"))),
            ("Bez dokumentu", "{\"format\":\"atlas-rich\",\"version\":1}"),
            ("Prázdná specifikace", Content(Paragraph(), Api(""))),
        };
        await using var connection = new NpgsqlConnection(schema.ConnectionString);
        await connection.OpenAsync();
        foreach (var (markdown, content) in cases)
        {
            await using var command = new NpgsqlCommand(StoredBodySql, connection);
            command.Parameters.AddWithValue("markdown", markdown);
            command.Parameters.AddWithValue("content", content);
            Assert.Equal((string)(await command.ExecuteScalarAsync())!, SearchText.Body(markdown, content));
        }
    }

    [Fact]
    public void A_specification_the_markdown_carries_is_in_the_body_once()
    {
        var crlf = Spec.Replace("\n", "\r\n", StringComparison.Ordinal);
        var document = new JsonObject { ["type"] = "doc", ["content"] = new JsonArray(Api(Spec), Api(crlf, "windows.yaml")) };
        var markdown = EditorMarkdownWriter.Write(document);
        Assert.Contains("```a-openapi", markdown, StringComparison.Ordinal);

        var body = SearchText.Body(markdown, Content(Api(Spec), Api(crlf, "windows.yaml")));

        // The fenced one once; the one with CR line ends, which keeps its summary in the Markdown, from the component.
        Assert.Equal(2, body.Split("Seznam faktur").Length - 1);
        Assert.Contains(crlf, body, StringComparison.Ordinal);
    }

    /// <summary>An ```a-openapi example without its header separator (a syntax example in a longer fence) ends at its closing fence: the
    /// text after it stays in the body.</summary>
    [Fact]
    public void A_fence_without_a_header_separator_ends_at_its_closing_fence()
    {
        var markdown = "Úvod\n\n````markdown\n```a-openapi\nfilename: x.yaml\n```\n````\n\nZávěr stránky";

        var body = SearchText.Body(markdown, Content(Api(Spec)));

        Assert.Contains("Závěr stránky", body, StringComparison.Ordinal);
    }

    /// <summary>A document the JSON reader refuses (a key twice) indexes its text and stops no rebuild.</summary>
    [Fact]
    public void A_document_with_a_duplicate_key_indexes_its_text()
    {
        Assert.Equal("Text", SearchText.Body("Text", """{"document":{"type":"openapi","type":"openapi","attrs":{"data":{"source":"x"}}}}"""));
    }

    /// <summary>The fence carries the whole specification (its lines count toward no text limit), the body as much of it as before 5.4:
    /// the fence its file name, the specification at most <see cref="SearchText.MaxComponentText"/> characters after the text.</summary>
    [Fact]
    public void A_carried_specification_is_indexed_up_to_the_limit_as_before_5_4()
    {
        var large = Spec + string.Concat(Enumerable.Range(0, 10_000).Select(i => $"# řádek {i:D5} komentáře specifikace\n"));
        var markdown = EditorMarkdownWriter.Write(new JsonObject
        {
            ["type"] = "doc", ["content"] = new JsonArray(RichNodes.Node("paragraph", RichNodes.Text("Úvod")), Api(large)),
        });
        Assert.Contains("# řádek 09999 komentáře", markdown, StringComparison.Ordinal);

        var body = SearchText.Body(markdown, Content(RichNodes.Node("paragraph", RichNodes.Text("Úvod")), Api(large)));

        Assert.StartsWith("Úvod\n\n", body, StringComparison.Ordinal);
        Assert.Contains("billing.yaml", body, StringComparison.Ordinal);
        Assert.EndsWith("\n\n" + large[..SearchText.MaxComponentText], body, StringComparison.Ordinal);
        Assert.True(body.Length < SearchText.MaxComponentText + 100, body.Length.ToString(System.Globalization.CultureInfo.InvariantCulture));
    }
}
