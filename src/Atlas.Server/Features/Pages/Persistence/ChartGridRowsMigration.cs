using FluentMigrator;

namespace Atlas.Server.Features.Pages.Persistence;

[Migration(2026121310, "A chart's grid is the node's rows of cells (charts 2): the job pages.chart-grid moves it in current revisions and board blocks")]
public sealed class ChartGridRowsMigration() : EmbeddedSchemaMigration("2026121310_chart_grid_rows.sql");
