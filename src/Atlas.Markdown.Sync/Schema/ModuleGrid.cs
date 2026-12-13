using System.Text.Json;
using System.Text.Json.Nodes;

namespace Atlas.Markdown.Sync;

/// <summary>
/// A block module's grid kept as nodes (a chart's data, the editor's features/modules/grid.ts): the module node holds rows
/// (<c>&lt;name&gt;Row</c>), a row holds cells (<c>&lt;name&gt;Cell</c>), a cell its text as the attribute <c>value</c>. Each cell is a Yjs
/// element of its own, so two people changing different cells both keep their change. Every row reads as wide as the first: a shorter
/// one gets empty cells, a longer one loses its last ones (concurrent row and column edits merge into such rows).
/// </summary>
public static class ModuleGrid
{
    /// <summary>The grid of a node's <c>content</c> (rows of cells) as stored, each row as long as it is (the validator judges the widths), or
    /// an undefined element when it has no rows (stored before its grid moved out of its data).</summary>
    public static JsonElement Read(JsonElement content)
    {
        if (content.ValueKind != JsonValueKind.Array || content.GetArrayLength() == 0) return default;
        static string Value(JsonElement cell) => cell.ValueKind == JsonValueKind.Object && cell.TryGetProperty("attrs", out var attrs)
            && attrs.ValueKind == JsonValueKind.Object && attrs.TryGetProperty("value", out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()! : "";
        var rows = content.EnumerateArray().Select(row => row.ValueKind == JsonValueKind.Object && row.TryGetProperty("content", out var cells)
            && cells.ValueKind == JsonValueKind.Array ? cells.EnumerateArray().Select(Value).ToArray() : []).ToArray();
        return JsonSerializer.SerializeToElement(rows);
    }

    /// <summary>The grid of a node's rows (<see cref="Read(JsonElement)"/> of parsed JSON), null when it has none.</summary>
    public static string[][]? Read(JsonObject node)
    {
        if (node["content"] is not JsonArray { Count: > 0 } content) return null;
        return Rectangular(content.Select(row => (row?["content"] as JsonArray ?? []).Select(cell =>
            cell?["attrs"]?["value"] is JsonValue value && value.TryGetValue<string>(out var text) ? text : "").ToArray()).ToArray());
    }

    /// <summary>The rows of <paramref name="grid"/> as node JSON for the module node <paramref name="name"/>.</summary>
    public static JsonArray Content(string name, IEnumerable<IEnumerable<string>> grid) =>
        new(grid.Select(row => (JsonNode)new JsonObject
        {
            ["type"] = name + "Row",
            ["content"] = new JsonArray(row.Select(value => (JsonNode)new JsonObject { ["type"] = name + "Cell", ["attrs"] = new JsonObject { ["value"] = value } }).ToArray()),
        }).ToArray());

    /// <summary>The module node <paramref name="name"/> of <paramref name="data"/> as the editor stores it: the data without
    /// <paramref name="field"/> and its rows of text as the node's rows (<c>features/modules/block.ts nodeOf</c>).</summary>
    public static JsonObject Node(string name, JsonObject data, string field)
    {
        var stored = data.DeepClone().AsObject();
        var grid = stored[field] as JsonArray;
        stored.Remove(field);
        var node = new JsonObject { ["type"] = name, ["attrs"] = new JsonObject { ["data"] = stored } };
        if (grid is { Count: > 0 })
        {
            node["content"] = Content(name, grid.Select(row => (row as JsonArray ?? []).Select(cell => cell?.GetValue<string>() ?? "")));
        }
        return node;
    }

    /// <summary>
    /// The module node's data as every reader gets it: its rows as <paramref name="field"/>, a node without rows keeping the field its data
    /// still holds (stored before). A copy; null when the node has no data object.
    /// </summary>
    public static JsonObject? Data(JsonObject node, string field)
    {
        if (node["attrs"]?["data"] is not JsonObject data) return null;
        var copy = data.DeepClone().AsObject();
        if (Read(node) is { } grid) copy[field] = JsonSerializer.SerializeToNode(grid);
        return copy;
    }

    private static string[][] Rectangular(string[][] rows)
    {
        var width = rows[0].Length;
        return rows.Select(row => row.Length == width ? row : Enumerable.Range(0, width).Select(at => at < row.Length ? row[at] : "").ToArray()).ToArray();
    }
}
