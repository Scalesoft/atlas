using Atlas.Markdown.Sync;
using Atlas.Server.Features.Boards.Contracts;

namespace Atlas.Server.Features.Boards.LiveBlocks;

/// <summary>
/// Plan § 3: a browser tab of an older release writes a block's node as its editor reads it, dropping what a newer plugin keeps (a
/// diagram's <c>layout</c> and <c>curve</c>). So a web batch that writes a block's node names the block editor's schema it was written
/// with, and one that names none or another than the server's current one is refused for a reload, as a page's live document refuses a
/// stale editor (SCHEMA_MISMATCH). The personal API and MCP write blocks the server reads itself and name none.
/// </summary>
public static class BoardBlockSchemaGuard
{
    public const string Code = "schema_mismatch";

    public static void Require(MarkdownDocumentSchema? schema, IReadOnlyList<BoardChange>? changes)
    {
        if (changes?.Any(WritesBlock) != true || IsCurrent(schema))
        {
            return;
        }
        throw new ApiException(409, "Tabuli máte otevřenou ve starší verzi Atlasu, která by u bloků zahodila novější volby. Načtěte stránku znovu.", Code);
    }

    private static bool WritesBlock(BoardChange? change)
        => change is { Type: "create", Item.Props: { } created } && created.ContainsKey("block")
            || change is { Type: "set", Props: { } props } && props.ContainsKey("block");

    /// <summary>The current built-in revision (one added heading level 4 and the caution callout) and each plugin the writer's editor has at
    /// the version the server has (the block editor has a subset of the host's plugins).</summary>
    private static bool IsCurrent(MarkdownDocumentSchema? schema)
        => schema is { Profile: "rich", Plugins: { } plugins } && schema.Version == CollaborationSchema.KnownHostSchemas[^1].Version
            && plugins.All(plugin => plugin is not null && CollaborationSchema.CurrentPluginVersions.TryGetValue(plugin.Id, out var version) && version == plugin.Version);
}
