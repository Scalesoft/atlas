using System.Text.Json.Nodes;
using Atlas.Server.Features.Search.Domain;
using Atlas.Server.Platform.Content;
using Atlas.Server.Tests.Platform;
using Npgsql;
using Xunit;

namespace Atlas.Server.Tests.Search;

/// <summary>
/// The searchable body of a page with an OpenAPI specification (SearchSqlText.Body): its text carries the specification since 5.4
/// (```a-openapi), so the source the body adds from the JSON is added only when the text does not carry it, and a page stored before
/// (whose text holds the summary line) is indexed as it was.
/// </summary>
public sealed class SearchBodyTests
{
    private const string Spec = "openapi: 3.1.0\ninfo:\n  title: Fakturace\n  version: '2.1'\npaths:\n  /invoices:\n    get:\n      summary: Seznam faktur\n";

    [PostgreSqlFact]
    public async Task A_specification_is_indexed_once_whether_the_text_carries_it_or_only_its_summary()
    {
        await using var schema = await DisposableSchema.CreateMigratedAsync("atlas_search_body_");
        var document = new JsonObject
        {
            ["type"] = "doc", ["content"] = new JsonArray(new JsonObject
            {
                ["type"] = "openapi", ["attrs"] = new JsonObject { ["data"] = new JsonObject { ["version"] = 1, ["filename"] = "billing.yaml", ["source"] = Spec } },
            }),
        };
        var content = new JsonObject { ["format"] = "atlas-rich", ["version"] = 1, ["document"] = document.DeepClone() }.ToJsonString();
        var carried = EditorMarkdownWriter.Write(document);
        Assert.Contains("```a-openapi", carried, StringComparison.Ordinal);

        foreach (var markdown in new[] { carried, "Fakturace · v2.1 · billing.yaml" })
        {
            await using var connection = new NpgsqlConnection(schema.ConnectionString);
            await connection.OpenAsync();
            await using var command = new NpgsqlCommand("SELECT " + SearchSqlText.Body("CAST(@markdown AS text)", "CAST(@content AS text)"), connection);
            command.Parameters.AddWithValue("markdown", markdown);
            command.Parameters.AddWithValue("content", content);
            var body = (string)(await command.ExecuteScalarAsync())!;
            Assert.Equal(1, body.Split("Seznam faktur").Length - 1);
        }
    }
}
