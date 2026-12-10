// A flowchart's part of the handles (docs/diagrams-5.4-analysis.md § 4.6): how its source is read and edited for graphHandles.ts, and the
// choices of its bars (an edge's head and line, a node's shape). The reading and the edits themselves are flowchart.ts's.
import {
  addNode, connectNodes, edgeStyle, findEdge, nodeShape, readFlowchart, reconnectEdge, removeEdge, removeNode, renameEdge, renameNode, reshapeNode, restyleEdge,
  reverseEdge, type EdgeHead, type EdgeLine, type FlowEdge, type Flowchart, type NodeShape,
} from './flowchart'
import { numbered, type GraphAdapterFactory, type GraphModel } from './graphHandles'
import { diagramsStrings } from './runtimeStrings'

const lineGlyphs: Record<EdgeLine, string> = {
  solid: '<path d="M2 8h12" stroke-width="1.75"/>', dotted: '<path d="M2 8h12" stroke-width="1.75" stroke-dasharray="2.5 3"/>', thick: '<path d="M2 8h12" stroke-width="3.5"/>',
}
const shapeGlyphs: Record<NodeShape, string> = {
  rect: '<rect x="2" y="4" width="12" height="8" rx=".5"/>', round: '<rect x="2" y="4" width="12" height="8" rx="2.5"/>',
  stadium: '<rect x="1.5" y="4" width="13" height="8" rx="4"/>', circle: '<circle cx="8" cy="8" r="5.5"/>',
  diamond: '<path d="M8 2.2 13.8 8 8 13.8 2.2 8z"/>', hexagon: '<path d="M4.5 3.5h7L14.5 8l-3 4.5h-7L1.5 8z"/>',
  database: '<ellipse cx="8" cy="4.5" rx="5" ry="2"/><path d="M3 4.5v7c0 1.1 2.2 2 5 2s5-.9 5-2v-7"/>',
  subroutine: '<rect x="2" y="4" width="12" height="8"/><path d="M4.5 4v8M11.5 4v8"/>',
}
const nodeIdOf = (node: Element) => node.getAttribute('data-id') ?? node.id.match(/flowchart-(.+)-\d+$/)?.[1]

interface FlowModel extends GraphModel { readonly chart: Flowchart }
// The same source is read many times a keystroke and on every pointer move over the drawing.
const models = new WeakMap<Flowchart, FlowModel>()
function modelOf(chart: Flowchart): FlowModel {
  let model = models.get(chart)
  if (!model) {
    model = {
      chart, direction: chart.direction,
      nodes: new Map([...chart.nodes].map(([id, node]) => [id, {
        id, label: node.label?.text ?? id, ...node.fixed && { fixed: true }, ...chart.edges.some(edge => edge.shared && (edge.from === id || edge.to === id)) && { shared: true },
      }])),
      edges: numbered(chart.edges.map(edge => ({ from: edge.from, to: edge.to, label: edge.label?.text ?? '', sig: edge.arrow, ...edge.shared && { shared: true } }))),
    }
    models.set(chart, model)
  }
  return model
}

export const flowchartAdapter: GraphAdapterFactory = (overlay, selected) => {
  const { host } = overlay
  const restyle = (style: { line?: EdgeLine; head?: EdgeHead }) => {
    const edge = selected.edge()
    if (edge) overlay.change(restyleEdge(host.source(), edge.from, edge.to, edge.index, style))
  }
  const reshape = (shape: NodeShape) => {
    const id = selected.node()
    if (id) overlay.change(reshapeNode(host.source(), id, shape))
  }
  const heads: [EdgeHead, HTMLButtonElement][] = ([['arrow', diagramsStrings.edgeHeadArrow, 'arrow-right'], ['none', diagramsStrings.edgeHeadNone, 'minus'],
    ['both', diagramsStrings.edgeHeadBoth, 'arrow-right-left']] as const).map(([head, label, name]) => [head, overlay.button(label, overlay.icon(name), () => restyle({ head }))])
  const lines: [EdgeLine, HTMLButtonElement][] = ([['solid', diagramsStrings.edgeLineSolid], ['dotted', diagramsStrings.edgeLineDotted],
    ['thick', diagramsStrings.edgeLineThick]] as const).map(([kind, label]) => [kind, overlay.button(label, overlay.glyph(lineGlyphs[kind]), () => restyle({ line: kind }))])
  const shapes: [NodeShape, HTMLButtonElement][] = (Object.keys(shapeGlyphs) as NodeShape[])
    .map(shape => [shape, overlay.button(diagramsStrings.nodeShapes[shape], overlay.glyph(shapeGlyphs[shape]), () => reshape(shape))])
  const edgeTools = [...heads.map(([, button]) => button), ...lines.map(([, button]) => button)]
  return {
    read: source => { const chart = readFlowchart(source); return chart && modelOf(chart) },
    nodeId: nodeIdOf,
    drawnEdges: (drawing, model) => {
      const chart = (model as FlowModel).chart, found: { path: SVGPathElement; index: number }[] = []
      // Each edge's place by where it is written (the first one there): not a search through all of them for every drawn one.
      const where = (edge: FlowEdge) => `${edge.line}\n${edge.arrowStart}\n${edge.from}\n${edge.to}`, at = new Map<string, number>()
      chart.edges.forEach((edge, index) => { if (!at.has(where(edge))) at.set(where(edge), index) })
      for (const path of drawing.querySelectorAll<SVGPathElement>('.edgePaths path[data-id]')) {
        const edge = findEdge(chart, path.getAttribute('data-id')!), index = edge ? at.get(where(edge)) ?? -1 : -1
        if (index >= 0) found.push({ path, index })
      }
      return found
    },
    words: {
      nodeBar: diagramsStrings.nodeBar, edgeBar: diagramsStrings.edgeBar, nodeLabel: diagramsStrings.nodeLabel, edgeName: diagramsStrings.edgeName,
      nodeRefused: diagramsStrings.nodeShared, edgeRefused: diagramsStrings.edgeShared,
    },
    leavesTexts: true,
    // The choices go in the bars in the order they are made in: shapes, then head and line.
    nodeTools: shapes.map(([, button]) => button),
    edgeTools,
    syncNode: (node, model) => {
      const found = (model as FlowModel).chart.nodes.get(node.id)
      overlay.pressed(shapes, found && nodeShape(found))
      for (const [, button] of shapes) { button.disabled = !!node.fixed; button.title = node.fixed ? diagramsStrings.nodeShared : button.getAttribute('aria-label')! }
    },
    syncEdge: edge => { const style = edgeStyle(edge.sig); overlay.pressed(heads, style.head); overlay.pressed(lines, style.line) },
    renameNode: (source, id, text) => renameNode(source, id, text),
    renameEdge: (source, edge, text) => renameEdge(source, edge.from, edge.to, edge.index, text),
    removeNode: (source, id) => removeNode(source, id),
    removeEdge: (source, edge) => removeEdge(source, edge.from, edge.to, edge.index),
    add: (source, from, before) => addNode(source, from, diagramsStrings.newNode, before),
    connect: connectNodes,
    reverse: (source, edge) => reverseEdge(source, edge.from, edge.to, edge.index),
    reconnect: (source, edge, end, id) => reconnectEdge(source, edge.from, edge.to, edge.index, end, id),
  }
}
