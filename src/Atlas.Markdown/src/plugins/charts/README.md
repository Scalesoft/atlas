# Charts module

Import `createChartsPlugin`, `insertChart`, `chartNode`, and
`insertChartFromSelection` from `@atlas/markdown/plugins/charts`.
Register `createChartsPlugin()` when creating a **rich** controller. The core
entry does not import this module. Install the optional peer `echarts` (`^6.1.0`).
Data/schema load synchronously; the editor grid and Apache ECharts load on first use.
The renderer uses modular `echarts/core`, the bar/line/pie series, grid, legend,
tooltip and SVG renderer. Doughnut charts use a pie series with an inner radius.
A chart outside a document (Atlas.Web's page history) uses the same renderer:
`(await loadChartRenderer()).createChartRenderer(host, data, look)`, where `ChartLook` stacks the series,
sets their colours, makes a compact strip, draws the last series as diamond marks, softens all but one
category and takes a tooltip text and a click per category.

```ts
controller.dispatch(insertChart({
  version: 1,
  title: 'Příjmy',
  kind: 'bar',
  grid: [['Měsíc', 'Kč'], ['Leden', '1 250,50'], ['Únor', '1800']],
  source: null,
  sourceStatus: null,
}))

// Select a rectangular area in an editor table first. It must include a header
// row, category column and at least one numerical value. Merged cells are excluded.
controller.dispatch(insertChartFromSelection({ title: 'Graf z tabulky', kind: 'line' }))
```

The table selection action is available in the toolbar. The graph is inserted
after the table without replacing selected cells. Linked values are edited in the
source table; **Odpojit od tabulky** converts the current snapshot into editable
standalone data. To use a different table selection, create a new linked chart from
that selection.

The node stores the grid as its own rows of cells (plugin version 2, `gridField: 'grid'` of the block module):
`chart > chartRow > chartCell { value }`, the rest of the data in the `data` attribute. Every reader, `chartNode` and
`insertChart` still take and give `data.grid`. In a collaborative document each cell is its own Yjs element, so two
people changing different cells both keep their change and one cell is the last writer's. A chart stored before (the grid in `data`) is
read as it is and moved into rows by the content repair (`repairLegacyDocument`; in a live document only the server).

`grid[0]` contains series names and the first column contains category labels.
The remaining cells accept finite numbers with decimal comma or point, optional
properly grouped space separators and a sign. Blank values are chart gaps;
pie/doughnut represent them as zero and reject negative numbers. Limits are
200 data rows, 20 series and 2,000 characters per cell. Labels use plain text.

The plugin adds persisted `chartRef` attributes to tables, rows and cells on
document changes. References follow the selected **cell identities** when rows
or columns move; the original graph order is preserved. New rows/columns do not
automatically expand the selection. Duplicate IDs from paste are regenerated,
preserving the original table's identity even when a copy is pasted before it.

Linked snapshots update in the same history event as the source edit. Missing
tables, deleted/merged selected cells or invalid numeric edits retain the last
valid snapshot and show a status message. Returning valid source data resumes
updates. Rendering includes an accessible data table (of a linked chart, the way to its
table) and remains readable if ECharts cannot load. One renderer instance remains attached to a chart block;
data/type changes update it through `setOption`, and removing the block disposes
the instance and resize observers. Size changes follow the chart container.

Editing happens where the chart is shown. The title is edited in place (click or
Enter; Enter or blur saves, Esc cancels). The chart type is changed in one way, the
block toolbar's „Chart type“ button, which opens the type picker and applies at once; the
chart itself carries no second control. The „Chart data“ disclosure under the chart unfolds
in height and opacity (a button and an inert region, reversible midway) and holds the data
once, as the page's own table (`createMarkdownTableField`, a small editor whose document is
that one table, made on the first unfolding): its look, rails, drag, menus, selection,
sorting, Tab/Shift+Tab, Enter/Shift+Enter down and up a column, copy and paste of a range (a
page's table, Excel, Google Sheets; it grows the table up to the limits). Plain text only: no
merging, colours, alignment, header toggles or formatting. The first row (series) and the
first column (categories) stay first, one data row and one series always remain. A reader
sees the same table, read-only. The toolbar's „Chart“ button, or Enter on the selected block,
unfolds it with the caret in the first cell; Esc goes back to the block.

There is no draft and nothing to confirm. Each valid change is written into the chart at once
as the page's undo step (typing in a cell groups as in the text), Ctrl+Z and Ctrl+Y in the
table are the page's, and the table follows the chart cell by cell, so a colleague's change of
other cells appears in it under the caret. A cell that is not a number says so in itself and
is not written: the chart keeps its last value, and the text stays until it is corrected,
undone or put aside when writing stops (`retainMarkdownDraft`). When a colleague removes its
row or column, the text is said under the table.

A linked chart shows no copy of its data. **Data z tabulky na stránce** goes to the source
table (for a writer with the caret in its first linked cell) and **Odpojit od tabulky** turns
the values into the chart's own. When the table is gone or its cells are invalid, the last
valid values are in the read-only disclosure with a status message.

The type picker shows labelled SVG previews. Selecting a type preserves the
data grid, title and source binding. ECharts provides short ordinary update
transitions; `prefers-reduced-motion` disables them. This implementation does
not enable Universal Transition, dataset transforms, or multiple rendering
engines. Tooltip labels are rendered as text, never document-supplied HTML.

Rich JSON is authoritative. Markdown export includes the title and human-readable
data rows and explicitly reports loss; it cannot preserve presentation or live
table references. Static HTML contains the same values before lazy enhancement.

Implementation references:
- [Apache ECharts modular imports](https://echarts.apache.org/handbook/en/basics/import/)
- [Apache ECharts chart sizing and disposal](https://echarts.apache.org/handbook/en/concepts/chart-size/)
- [Apache ECharts dynamic updates](https://echarts.apache.org/handbook/en/how-to/data/dynamic-data/)
