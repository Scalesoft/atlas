using FluentMigrator;

namespace Atlas.Server.Features.Pages.Persistence;

[Migration(2026120910, "A diagram's source is the node's text (diagrams 4): the job pages.diagram-source moves it in the current revisions")]
public sealed class DiagramSourceTextMigration() : EmbeddedSchemaMigration("2026120910_diagram_source_text.sql");
