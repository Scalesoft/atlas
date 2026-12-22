/** Keys of the `charts` section of `MarkdownStrings`; the Czech defaults live in plugins/charts/. */
export interface ChartsStrings {
  /** Slash menu item and toolbar button label for the chart block module. */
  label: string
  /** Second line of the slash menu item. */
  slashDescription: string
  /** Caption/summary for the accessible data table under a chart's visual. */
  dataCaption: string
  /** Default title shown for a newly inserted chart before the user renames it. */
  newChartTitle: string
  /** Toolbar action inserting a chart from a selected table range. */
  fromTableActionLabel: string
  fromTableActionDescription: string
  /** Default chart title when none is supplied while inserting from a table selection. */
  fromTableDefaultTitle: string
  kindBar: string
  kindLine: string
  kindPie: string
  kindDoughnut: string
  hintBar: string
  hintLine: string
  hintPie: string
  hintDoughnut: string
  /** Toolbar button label and type-picker popover title. */
  typeLabel: string
  /** aria-label for the group of chart-kind choice buttons. */
  kindGroupAriaLabel: string
  /** "{kind} graf: {title}. Hodnoty jsou v tabulce dat." aria-label for the chart visual. */
  visualAriaLabel: (kindLabel: string, title: string) => string
  renderFailed: string
  sourceMissing: string
  sourceInvalid: string
  retryRender: string
  titleFieldLabel: string
  /** A linked chart: the way to its table on the page. */
  showSourceButton: string
  detachButton: string
  /** aria-label/title of the chart title when it is editable in place. */
  titleEditLabel: string
  /** Under the data after a paste larger than a chart can hold: only its part was pasted. */
  pasteClipped: string
  /** Beside the folded data (or the way to a linked chart's table): a cell's text that is not a value yet. */
  draftWaiting: (texts: string) => string
  /** A colleague removed or replaced the row or column of a cell whose text was not a number yet. */
  draftCellRemoved: (texts: string) => string
  /** Default header text for a newly added series column, e.g. "Řada 3". */
  newSeriesName: (index: number) => string
  notANumber: (value: string) => string
  numberTooLarge: string
  gridNeedsHeaderAndRows: string
  gridNeedsLabelsAndSeries: string
  rowsMustMatchWidth: string
  cellTooLong: string
  /** "Řádek {row}, sloupec {col}: {message}" wrapping a cell-level validation error. */
  cellError: (row: number, col: number, message: string) => string
  invalidChartData: string
  invalidVersionOrKind: string
  titleTooLong: string
  negativeValuesNotAllowed: string
  invalidTableReference: string
  mergedCellsNotSupported: string
  invalidSourceStatus: string
  /** Markdown dialect: the ```a-chart body is not an a-YAML header, a `---` line and a GFM table. */
  invalidMarkdownGrid: string
  /** Markdown dialect: no table with this `{#id}` paragraph exists for the chart's `source`. */
  linkedTableMissing: (id: string) => string
  /** Markdown dialect warning: the chart's grid differs from its linked table, whose values are used. */
  linkedTableWins: (id: string) => string
}
