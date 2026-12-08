/** Keys of the `diagrams` section of `MarkdownStrings`; the Czech defaults live in plugins/diagrams/. */
export interface DiagramsStrings {
  /** Module label (toolbar/slash item) and the fallback `alt` text for the rendered image. */
  title: string
  /** Second line of the slash menu item. */
  slashDescription: string
  /** Slash rows of `/diagram sekvence` and the other starting diagrams. */
  kindFlowchart: string
  kindSequence: string
  kindClass: string
  kindState: string
  kindGantt: string
  sourceRequired: string
  htmlNotAllowed: string
  /** `<summary>` text disclosing the raw source below the rendered diagram. */
  sourceSummary: string
  /** Label/aria-label for the Mermaid source textarea. */
  sourceLabel: string
  hideSource: string
  /** Title above the inline source editor panel. */
  sourceEditorTitle: string
  captionLabel: string
  captionPlaceholder: string
  editHint: string
  editHintFlowchart: string
  nothingToUndo: string
  changedMeanwhile: string
  sourceKeys: string
  emptySource: string
  invalidSource: string
  /** Render-failed status text; `keptPreviousImage` prefixes a note that the last valid preview is still shown. */
  renderFailed: (message: string, keptPreviousImage: boolean) => string
  saveFailed: string
  /** A problem of the source shown under the editor and at its line: `Řádek 3: …`. */
  problemAt: (line: number, message: string) => string
  problemTwoDiagrams: (line: number) => string
  problemDirective: string
  problemFrontMatter: string
  /** `<` followed by a letter looks like HTML, which the node refuses. */
  problemAngle: string
  problemUnknownType: string
  problemUnfinished: string
  problemGeneric: string
  problemTooManyEdges: (limit: number) => string
  /** The parser found `what` where it expected one of `expected` (up to three, already quoted); `quotable`: a quote fix is offered. */
  problemUnexpected: (what: string, expected: readonly string[], quotable: boolean) => string
  /** Fix buttons. */
  fixKeepFirst: string
  fixQuote: string
  /** Names of parser tokens that have no single character. */
  tokenNode: string
  tokenLineEnd: string
  tokenEnd: string
  tokenArrow: string
  tokenString: string
  tokenText: string
  tokenDiagram: string
  /** Announced when a pasted diagram replaced the source instead of being appended to it. */
  pasteReplaced: string
  /** Details of completion items in the source editor. */
  completionType: string
  completionArrow: string
  completionName: string
  completionKeyword: string
  /** Flowchart handles in the preview: rename a node or edge, add a node after or before one, connect two nodes. */
  renameLabel: string
  addNode: string
  addNodeBefore: string
  newNode: string
  /** Tooltip of the points on a node's sides: a click adds a node, a drag draws an edge. */
  connectHint: string
  /** The hint line while a connection is dragged: before a node is reached, and over one (`from` and `to` are node labels). */
  connectDragging: string
  connectTo: (from: string, to: string) => string
  /** The read action that opens the diagram's dialog (read only for a reader), and that dialog's hint for a reader. */
  openDetail: string
  viewHint: string
  nodeLabel: (label: string) => string
  /** An edge of the flowchart (`label` is its own text, when it has one) and the bar of the selected one. */
  edgeName: (from: string, to: string, label?: string) => string
  edgeBar: string
  edgeRename: string
  edgeHeadArrow: string
  edgeHeadNone: string
  edgeHeadBoth: string
  edgeLineSolid: string
  edgeLineDotted: string
  edgeLineThick: string
  edgeRemove: string
  /** Why an edge that joins more pairs at once (`A & B --> C`) is removed in the source. */
  edgeShared: string
  /** The selected node's bar: rename, its shape, remove; why a node in a group or written as `@{ … }` is changed in the source. */
  nodeBar: string
  nodeRename: string
  nodeShapes: Record<'rect' | 'round' | 'stadium' | 'circle' | 'diamond' | 'hexagon' | 'database' | 'subroutine', string>
  nodeRemove: string
  nodeShared: string
  nodeFixed: string
  /** A double click on a text of another kind of diagram that is no label written once in the source (a name, a keyword, a number). */
  textInSource: string
  /** The flowchart direction choice. */
  directionLabel: string
  directionLR: string
  directionTD: string
  directionRL: string
  directionBT: string
  /** Layout and line options of diagrams that support them (flowchart, state, class, ER). */
  layoutLabel: string
  layoutClassic: string
  layoutElk: string
  elkTooLarge: (edges: number, limit: number) => string
  /** The editor's maximize toggle. */
  fullscreenEnter: string
  fullscreenLeave: string
  curveLabel: string
  curveBasis: string
  curveStep: string
  curveLinear: string
}
