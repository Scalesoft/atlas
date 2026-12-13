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
  completionShape: string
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
  /** Moving a line's end: the grips and the bar's choices, the nodes a line is drawn to or chosen from (`name` is a node's text, `picked`: with the keyboard). */
  gripFrom: string
  gripTo: string
  nodeConnect: string
  edgeReverse: string
  connectPick: (from: string) => string
  connectKeys: (from: string, to: string) => string
  reconnectFrom: (name: string, picked: boolean) => string
  reconnectTo: (name: string, picked: boolean) => string
  reconnectDragging: string
  reconnectPick: string
  /** A state diagram's handles: the hint line, the bars of a state and of a transition, what is left to the source. */
  editHintState: string
  stateBar: string
  stateLabel: (label: string) => string
  transitionBar: string
  transitionName: (from: string, to: string, label: string) => string
  stateInSource: string
  /** A class diagram's handles: the hint line, the bars of a class and of a relation, the kinds of relation, what is left to the source. */
  editHintClass: string
  classBar: string
  classLabel: (label: string) => string
  newClass: string
  relationBar: string
  relationName: (from: string, to: string, label: string) => string
  relationKinds: Record<'inheritance' | 'composition' | 'aggregation' | 'association' | 'dependency' | 'realization' | 'link' | 'dashed', string>
  classInSource: string
  /** An ER diagram's handles: the hint line, the bar of an entity (a relationship's is the class diagram's), what is left to the source. */
  editHintEr: string
  entityBar: string
  entityLabel: (label: string) => string
  newEntity: string
  entityInSource: string
  /** A mindmap's handles: the hint line, a branch's name, what is left to the source. */
  editHintMindmap: string
  branchBar: string
  branchName: (from: string, to: string, label: string) => string
  newBranch: string
  mindmapInSource: string
  /** A double click on a text of another kind of diagram that is no label written once in the source (a name, a keyword, a number). */
  textInSource: string
  /** A gesture on a part the source no longer has as the drawing shows it (typed on, changed by a colleague): nothing is written. */
  partChanged: string
  /** A sequence diagram's handles: the hint line, a participant's bar and points, a message's bar, a message dragged to a participant. */
  editHintSequence: string
  participantBar: string
  participantLabel: (label: string) => string
  participantKindBox: string
  participantKindActor: string
  participantAdd: string
  participantRemove: string
  /**
   * Why the source has to make a change of a participant or a message: one named with others (`Note over A,B`), an activation, a
   * participant made or ended in the course of the diagram, an order the preview cannot keep; and why a message dropped among
   * messages the preview cannot tell apart in the source is not added.
   */
  participantInSource: string
  messageInSource: string
  messagesInSource: string
  newParticipant: string
  messageBar: string
  messageLabel: (from: string, to: string, text: string) => string
  messageRename: string
  messageLineDotted: string
  messageHeadCross: string
  messageHeadAsync: string
  messageReverse: string
  messageUp: string
  messageDown: string
  messageRemove: string
  newMessage: string
  messageHint: string
  messageTo: (from: string, to: string) => string
  messageSelf: (from: string) => string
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
  zoomLabel: string
  zoomIn: string
  zoomOut: string
  zoomFit: string
  /** `percent` is formatted in the interface's locale. */
  zoomActual: (percent: string) => string
  fullscreenLeave: string
  curveLabel: string
  curveBasis: string
  curveStep: string
  curveLinear: string
}
