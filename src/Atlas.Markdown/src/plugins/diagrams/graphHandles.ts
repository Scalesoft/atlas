// The handles of every diagram drawn as nodes and lines (docs/diagrams-5.4-analysis.md § 4.6): a flowchart, a state diagram, a class
// diagram. On the common ground of overlay.ts a node or a line is selected and gets its bar (rename, add a node after it, connect it
// to another, remove; the kind's own choices: a shape, a line, a relation's type); points on a node's sides add a node (click) or
// draw a line to another node (drag); the grips on a selected line's ends move an end to another node (drag, or chosen with the
// keyboard from its bar). A kind (an adapter: handles.ts, stateHandles.ts, classHandles.ts) says how its source is read and edited;
// every gesture writes one text edit of the source, found again in the source as it is then.
import type { Box, Candidate, DiagramKind, GestureSpec, Overlay, Point, Selection } from './overlay'
import { diagramsStrings } from './runtimeStrings'

type Side = 'top' | 'right' | 'bottom' | 'left'
const sides: readonly Side[] = ['top', 'right', 'bottom', 'left']
const opposite: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
/** The side opposite to where the diagram grows: a node added there comes before. */
const upstream = (direction: string | undefined): Side => direction === 'LR' ? 'left' : direction === 'RL' ? 'right' : direction === 'BT' ? 'bottom' : 'top'
/** The middle of a box's side: on the outline of a rectangle, a diamond (its corners) and a circle alike. */
const sidePoint = (box: Box, side: Side): Point => ({
  x: box.left + (side === 'left' ? 0 : side === 'right' ? box.width : box.width / 2),
  y: box.top + (side === 'top' ? 0 : side === 'bottom' ? box.height : box.height / 2),
})
const nearestSide = (box: Box, to: Point) => sides.reduce((best, side) => {
  const a = sidePoint(box, side), b = sidePoint(box, best)
  return Math.hypot(a.x - to.x, a.y - to.y) < Math.hypot(b.x - to.x, b.y - to.y) ? side : best
})
const SVG = 'http://www.w3.org/2000/svg'

export interface GraphNode {
  readonly id: string
  /** The text it is drawn with. */
  readonly label: string
  /** Its text is written in a way a rename cannot change (`A@{ … }`, a state with two descriptions). */
  readonly fixed?: boolean
  /** The source joins it with others (`A & B --> C`): it is removed in the source. */
  readonly shared?: boolean
  /** A state diagram's `[*]`: a start only begins lines, an end only ends them; neither is selected. */
  readonly role?: 'start' | 'end'
}
export interface GraphEdge {
  readonly from: string
  readonly to: string
  /** Its place among the edges between the same two nodes. */
  readonly index: number
  readonly label: string
  /** What else makes it the same edge after the source changed (a flowchart's link, a relation's type). */
  readonly sig: string
  /** The source joins it with other pairs: it is changed in the source. */
  readonly shared?: boolean
}
export interface GraphModel {
  readonly nodes: ReadonlyMap<string, GraphNode>
  /** In source order. */
  readonly edges: readonly GraphEdge[]
  readonly direction?: string
}
export interface GraphAdapter {
  /** The model of a source, or undefined for another kind of diagram. */
  read(source: string): GraphModel | undefined
  /** The id of a drawn node (`g.node`). */
  nodeId(node: Element): string | undefined
  /** The drawn lines, each with its place among the model's edges; none when the drawing does not match the source. */
  drawnEdges(drawing: Element, model: GraphModel): { path: SVGPathElement; index: number }[]
  words: {
    nodeBar: string; edgeBar: string
    nodeLabel(label: string): string
    edgeName(from: string, to: string, label: string): string
    /** Why this is left to the source: a node, an edge. */
    nodeRefused: string; edgeRefused: string
  }
  /** The kind's own choices in the bars (a shape, a line, a relation's type), and how they show the part selected. */
  nodeTools: readonly HTMLButtonElement[]; edgeTools: readonly HTMLButtonElement[]
  syncNode?(node: GraphNode, model: GraphModel): void
  syncEdge?(edge: GraphEdge, model: GraphModel): void
  renameNode(source: string, id: string, text: string): string | undefined
  renameEdge(source: string, edge: GraphEdge, text: string): string | undefined
  removeNode(source: string, id: string): string | undefined
  removeEdge(source: string, edge: GraphEdge): string | undefined
  /** A new node after `from` (before it), and its id. */
  add(source: string, from: string, before: boolean): { source: string; id: string } | undefined
  connect(source: string, from: string, to: string): string | undefined
  reverse(source: string, edge: GraphEdge): string | undefined
  reconnect(source: string, edge: GraphEdge, end: 'from' | 'to', id: string): string | undefined
  /** May a line begin (`from`) or end (`to`) on this node (any node of the model, when it does not say). */
  joins?(model: GraphModel, id: string, end: 'from' | 'to'): boolean
  /** A text of the diagram that is no node or line is left to the source (a flowchart's subgraph title), not edited in place. */
  leavesTexts?: boolean
  /** A line just drawn between two nodes opens its text at once. */
  labelsNewEdge?: boolean
  /** A node gets new nodes only under it (a mindmap's branches): every point on its sides adds one there, none comes before it. */
  branchesOnly?: boolean
}

/** A kind's adapter, made once the overlay is there; `selected` says what is selected now (the edge as the source has it, or nothing). */
export type GraphAdapterFactory = (overlay: Overlay, selected: { node(): string | undefined; edge(): GraphEdge | undefined }) => GraphAdapter

const handleOf = (index: number) => `edge:${index}`

/** The edges with their place among those between the same two nodes. */
export function numbered(edges: readonly Omit<GraphEdge, 'index'>[]): GraphEdge[] {
  const seen = new Map<string, number>()
  return edges.map(edge => { const key = `${edge.from}\n${edge.to}`, index = seen.get(key) ?? 0; seen.set(key, index + 1); return { ...edge, index } })
}

/**
 * The drawn lines that stand for the model's edges: each with its place among them, by the id Mermaid gave it (`keys[index]` for the
 * edge `index`). None when the drawing has other ones, or another number of them, than the source says: a number could name another line.
 */
export function matchDrawn(drawing: Element, accept: RegExp, keys: readonly string[]): { path: SVGPathElement; index: number }[] {
  const paths = [...drawing.querySelectorAll<SVGPathElement>('.edgePaths path[data-id]')].filter(path => accept.test(path.getAttribute('data-id')!))
  const at = new Map(keys.map((key, index) => [key, index]))
  if (paths.length !== keys.length || paths.some(path => !at.has(path.getAttribute('data-id')!))) return []
  return paths.map(path => ({ path, index: at.get(path.getAttribute('data-id')!)! }))
}

export function attachGraphHandles(overlay: Overlay, factories: readonly GraphAdapterFactory[]): DiagramKind {
  const { host, layer } = overlay, { root, stage, doc } = host
  const adapters: GraphAdapter[] = factories.map(factory => factory(overlay, { node: () => selectedNode(), edge: () => selectedEdge() }))
  /** The adapter that reads the source now, and what it reads. */
  const current = (source = host.source()): { adapter: GraphAdapter; model: GraphModel } | undefined => {
    if (!host.active()) return undefined
    for (const adapter of adapters) { const model = adapter.read(source); if (model) return { adapter, model } }
    return undefined
  }
  const model = () => current()?.model
  // A point on each side of the node under the pointer: a click adds a node there (before it on the side the diagram comes from), a
  // drag draws a line to another node or, into free space, to a new one.
  const ports = sides.map(side => {
    const port = doc.createElement('button'); port.type = 'button'; port.className = 'port'; port.tabIndex = -1
    port.dataset.side = side; port.title = diagramsStrings.connectHint
    layer.append(port)
    return port
  })
  const { line, points } = overlay.wire

  // One bar for the nodes and one for the lines; each kind's own choices sit between the common ones, those of other kinds hidden.
  const renameButton = overlay.button(diagramsStrings.nodeRename, overlay.icon('pencil'), () => selectedAction('rename'))
  const edgeRenameButton = overlay.button(diagramsStrings.edgeRename, overlay.icon('pencil'), () => selectedAction('rename'))
  const addButton = overlay.button(diagramsStrings.addNode, overlay.icon('plus'), () => { const id = selectedNode(); if (id) add(id, false) })
  const connectButton = overlay.button(diagramsStrings.nodeConnect, overlay.icon('arrow-right'), () => { const id = selectedNode(); if (id) connectWithKeys(id) })
  const removeNodeButton = overlay.button(diagramsStrings.nodeRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  const reverseButton = overlay.button(diagramsStrings.edgeReverse, overlay.icon('arrow-right-left'), () => reverse())
  const { from: fromButton, to: toButton } = overlay.endButtons(end => reconnectSelected(end))
  const removeEdgeButton = overlay.button(diagramsStrings.edgeRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  const nodeBar = overlay.bar(diagramsStrings.nodeBar, 'node'), edgeBar = overlay.bar(diagramsStrings.edgeBar, 'edge')
  const nodeRule = overlay.separator(), edgeRule = overlay.separator()
  nodeBar.append(renameButton, nodeRule, ...adapters.flatMap(adapter => adapter.nodeTools), overlay.separator(), addButton, connectButton, overlay.separator(), removeNodeButton)
  edgeBar.append(edgeRenameButton, edgeRule, ...adapters.flatMap(adapter => adapter.edgeTools), overlay.separator(), reverseButton, fromButton, toButton, overlay.separator(), removeEdgeButton)
  /** Shows the choices of the kind that reads the source and no others. */
  const showTools = (now: ReturnType<typeof current>) => {
    for (const adapter of adapters) for (const button of [...adapter.nodeTools, ...adapter.edgeTools]) button.hidden = adapter !== now?.adapter
    nodeRule.hidden = !now?.adapter.nodeTools.length; edgeRule.hidden = !now?.adapter.edgeTools.length
    nodeBar.setAttribute('aria-label', now?.adapter.words.nodeBar ?? diagramsStrings.nodeBar); edgeBar.setAttribute('aria-label', now?.adapter.words.edgeBar ?? diagramsStrings.edgeBar)
  }

  let active: Element | undefined, pendingNode: string | undefined, pendingEdge: { from: string; to: string; index: number } | undefined
  /** Each line's wide stroke and the line Mermaid drew. */
  const lineOf = new WeakMap<Element, SVGPathElement>()
  const drawing = overlay.drawing
  const idOf = (node: Element): string | undefined => current()?.adapter.nodeId(node)
  /** The drawn node of each id (the first one in the drawing), found once per drawing and kind: a dragged line asks on every move. */
  let drawnNodes: { drawn: Element; adapter: GraphAdapter; byId: Map<string, Element> } | undefined
  const nodeElement = (id: string | undefined) => {
    const drawn = drawing(), adapter = current()?.adapter
    if (id === undefined || !drawn || !adapter) return undefined
    if (drawnNodes?.drawn !== drawn || drawnNodes.adapter !== adapter || (drawnNodes.byId.has(id) && !drawn.contains(drawnNodes.byId.get(id)!))) {
      const byId = new Map<string, Element>()
      for (const node of drawn.querySelectorAll('g.node')) { const found = adapter.nodeId(node); if (found !== undefined && !byId.has(found)) byId.set(found, node) }
      drawnNodes = { drawn, adapter, byId }
    }
    return drawnNodes.byId.get(id)
  }
  const hitElement = (id: string | undefined) => id === undefined ? undefined : [...drawing()?.querySelectorAll('path.md-edge-hit') ?? []].find(hit => hit.getAttribute('data-id') === id)
  const isEdge = (element: Element) => element.matches('path.md-edge-hit')
  const labelOf = (id: string) => model()?.nodes.get(id)?.label ?? id
  /** What a line's wide stroke stood for when it was drawn. */
  const edgeSeen = new WeakMap<Element, GraphEdge>()
  /** The kind of diagram each part was prepared in: a part of the same name in another kind is another part. */
  const madeIn = new WeakMap<Element, GraphAdapter>()
  /**
   * The edge a wide stroke stands for in the source as it is now (typed on, changed by a colleague, its drawing still to come): the
   * one with the same ends, text and kind at its place among the edges between those nodes, or else the only such one. Undefined
   * when the source no longer has it: a gesture then writes nothing.
   */
  const edgeNow = (hit: Element): GraphEdge | undefined => {
    const seen = edgeSeen.get(hit), now = model()
    if (!seen || !now) return undefined
    const between = now.edges.filter(edge => edge.from === seen.from && edge.to === seen.to)
    const same = (edge: GraphEdge | undefined) => !!edge && edge.label === seen.label && edge.sig === seen.sig
    const index = same(between[seen.index]) ? seen.index : between.filter(same).length === 1 ? between.findIndex(same) : -1
    return index < 0 ? undefined : between[index]
  }
  const changed = () => overlay.note(diagramsStrings.partChanged)
  /** The node under a point beneath a line's wide stroke, which lies over the nodes. */
  const nodeUnder = (event: { clientX: number; clientY: number }) => (root.elementFromPoint?.(event.clientX, event.clientY) ?? null)?.closest('g.node') ?? undefined
  const nodeBeneath = (event: PointerEvent) => root.elementsFromPoint?.(event.clientX, event.clientY).find(element => element.closest('g.node'))?.closest('g.node') ?? undefined
  /** Where a line's label is, or for a line without one the middle of it (screen pixels). */
  const edgeBox = (hit: Element): DOMRect => {
    const id = hit.getAttribute('data-id'), path = hit as SVGPathElement
    const label = [...drawing()?.querySelectorAll('g.edgeLabel [data-id]') ?? []].find(item => item.getAttribute('data-id') === id)?.getBoundingClientRect()
    if (label && label.width > 1) return label
    const length = path.getTotalLength?.(), matrix = path.getScreenCTM?.()
    if (length && matrix) { const middle = path.getPointAtLength(length / 2).matrixTransform(matrix); return new DOMRect(middle.x, middle.y, 0, 0) }
    const box = hit.getBoundingClientRect()
    return new DOMRect(box.left + box.width / 2, box.top + box.height / 2, 0, 0)
  }
  /** The two ends of a line (screen pixels): where its path begins and ends. */
  const edgeEnds = (hit: Element): [Point, Point] => {
    const path = hit as SVGPathElement, length = path.getTotalLength?.(), matrix = path.getScreenCTM?.()
    if (length && matrix) {
      const at = (distance: number) => { const point = path.getPointAtLength(distance).matrixTransform(matrix); return { x: point.x, y: point.y } }
      return [at(0), at(length)]
    }
    const box = hit.getBoundingClientRect()
    return [{ x: box.left, y: box.top }, { x: box.right, y: box.bottom }]
  }
  const selectedNode = (): string | undefined => { const target = overlay.selected(); return target && !isEdge(target) ? idOf(target) : undefined }
  /** The selected edge as the source has it now; when it is gone nothing is offered and the hint line says so. */
  const selectedEdge = () => {
    const target = overlay.selected(), edge = target && isEdge(target) ? edgeNow(target) : undefined
    if (target && isEdge(target) && !edge) changed()
    return edge
  }
  const selectedAction = (action: 'rename' | 'remove') => {
    const target = overlay.selected()
    if (target) (action === 'rename' ? renameAt : removeAt)(target)
  }

  const setActive = (node: Element | undefined) => {
    if (active === node) return
    active?.removeAttribute('data-active'); active = node
    const now = current(), id = node && idOf(node), chosen = id !== undefined ? now?.model.nodes.get(id) : undefined
    if (!node || !chosen || overlay.editing()) { for (const port of ports) overlay.shown(port, false); return }
    node.setAttribute('data-active', '')
    const box = overlay.local(node.getBoundingClientRect()), before = now!.adapter.branchesOnly ? undefined : upstream(now!.model.direction)
    for (const port of ports) {
      const side = port.dataset.side as Side, at = sidePoint(box, side)
      overlay.place(port, at.x, at.y); port.setAttribute('aria-label', side === before ? diagramsStrings.addNodeBefore : diagramsStrings.addNode)
      // A `[*]` (a start only begins lines, an end has no points) is small: one point, on the side the diagram goes to.
      overlay.shown(port, chosen.role === 'end' ? false : chosen.role ? side === opposite[before!] : true)
    }
  }
  /** Renames a node, or names an edge (an empty name removes its label). */
  const renameAt = (element: Element) => {
    const now = current(), id = isEdge(element) ? element.getAttribute('data-handle') : idOf(element)
    if (!now || !id) return
    setActive(undefined)
    // A name typed for a part of a diagram the source has stopped being (another kind with a part of the same name) is never written.
    const sameKind = () => current()?.adapter === now.adapter
    if (isEdge(element)) {
      const edge = edgeNow(element)
      if (!edge) { changed(); return }
      // The name is written to the edge as the source has it then (it may have moved among its parallel edges meanwhile).
      overlay.rename(() => edgeBox(element), edge.label, text => {
        const found = sameKind() ? edgeNow(element) : undefined
        if (!found) { changed(); return undefined }
        const next = now.adapter.renameEdge(host.source(), found, text)
        if (next === undefined && text.trim()) overlay.note(now.adapter.words.edgeRefused)
        return next
      }, id, () => sameKind() && !!edgeNow(element))
      return
    }
    const node = now.model.nodes.get(id)
    if (!node) { changed(); return }
    if (node.fixed) { overlay.note(now.adapter.words.nodeRefused); return }
    overlay.rename(() => element.getBoundingClientRect(), node.label, text => {
      if (!sameKind() || !model()?.nodes.has(id)) { changed(); return undefined }
      const next = now.adapter.renameNode(host.source(), id, text)
      if (next === undefined && text.trim()) overlay.note(now.adapter.words.nodeRefused)
      return next
    }, id, () => sameKind() && !!model()?.nodes.has(id))
  }
  const removeAt = (element: Element) => {
    const now = current(), id = isEdge(element) ? element.getAttribute('data-handle') : idOf(element)
    if (!now || !id) return
    const edge = isEdge(element) ? edgeNow(element) : undefined
    if (isEdge(element) ? !edge : !now.model.nodes.has(id)) { changed(); return }
    const next = edge ? now.adapter.removeEdge(host.source(), edge) : now.adapter.removeNode(host.source(), id)
    // A part the source joins with others (`A & B --> C`) is removed there: the hint line says so.
    if (next === undefined) { overlay.note(edge ? now.adapter.words.edgeRefused : now.adapter.words.nodeRefused); return }
    if (next === host.source()) return
    // Until the new drawing comes the removed part answers no more: a second Delete would find the next edge between the same pair.
    overlay.select(undefined); if (edge) element.remove()
    // The keyboard stays in the drawing (Ctrl+Z, the next Delete): on the edge's start, or on a neighbour of the node.
    const chart = now.model, touching = chart.edges.find(item => item.from !== item.to && (item.from === id || item.to === id))
    overlay.pending.focus = (edge && (chart.nodes.get(edge.from)?.role ? edge.to : edge.from)) ?? (touching ? (touching.from === id ? touching.to : touching.from) : [...chart.nodes.keys()].find(key => key !== id))
    host.write(next)
  }
  const add = (id: string, before: boolean, adapter?: GraphAdapter) => {
    const now = current()
    if (!now?.model.nodes.has(id) || (adapter && now.adapter !== adapter)) { changed(); return }
    const added = now.adapter.add(host.source(), id, before)
    if (!added) { overlay.note(now.adapter.words.nodeRefused); return }
    pendingNode = added.id
    host.write(added.source)
  }
  /** Writes the one text edit of a gesture (the part kept selected by `handle`), or says why the source has to make it. */
  const write = (next: string | undefined, refused: string, handle?: string) => {
    if (next === undefined) overlay.note(refused); else overlay.change(next, handle)
  }
  const connect = (from: string, to: string, adapter: GraphAdapter | undefined) => {
    const now = current()
    if (!now) return
    // Both nodes as the source has them now, in the kind of diagram it was begun in: a colleague may have removed one since the drag
    // began (the edit would bring it back) or made the source another kind that has nodes of the same names.
    if (!now.model.nodes.has(from) || !now.model.nodes.has(to) || now.adapter !== adapter) { changed(); return }
    const next = now.adapter.connect(host.source(), from, to)
    if (next === undefined) { overlay.note(now.adapter.words.nodeRefused); return }
    // A line drawn between two nodes asks for its text at once (state, class): it is the last one the source holds.
    if (now.adapter.labelsNewEdge) pendingEdge = { from, to, index: now.model.edges.length }
    host.write(next)
  }
  const reverse = () => {
    const edge = selectedEdge(), now = current()
    if (edge && now) write(now.adapter.reverse(host.source(), edge), now.adapter.words.edgeRefused)
  }

  // Connecting: from a point on a node's side, or from the keyboard, onto another node; and moving the end of a line the same way.
  const candidates = (accept: (id: string) => boolean): Candidate[] => {
    const found: Candidate[] = []
    for (const node of drawing()?.querySelectorAll('g.node') ?? []) { const id = idOf(node); if (id !== undefined && accept(id)) found.push({ key: id, mark: node, name: labelOf(id) }) }
    return found
  }
  const accepts = (end: 'from' | 'to') => { const chart = model(); return (id: string) => !!chart?.nodes.has(id) && (current()?.adapter.joins?.(chart, id, end) ?? true) }
  /** Some node could take that end of the line, and the source would be written so (not a chain, a joined line, a composite's). */
  const canMove = (adapter: GraphAdapter, edge: GraphEdge, end: 'from' | 'to') => {
    const chart = model(), take = accepts(end)
    return !!chart && [...chart.nodes.keys()].some(id => id !== edge[end] && take(id) && adapter.reconnect(host.source(), edge, end, id) !== undefined)
  }
  const local = (point: Point) => { const { left, top } = overlay.local(new DOMRect(point.x, point.y, 0, 0)); return { x: left, y: top } }
  /** The wire from `fixed` to the node under the pointer (the point of its side nearest to `fixed`) or the pointer; either end first. */
  const drawWire = (event: PointerEvent, over: string | undefined, fixed: Point, moving: 'start' | 'end') => {
    const node = over === undefined ? undefined : nodeElement(over), box = node && overlay.local(node.getBoundingClientRect())
    const chosen = box && nearestSide(box, fixed)
    const free = box ? sidePoint(box, chosen!) : local({ x: event.clientX, y: event.clientY })
    const [begin, finish] = moving === 'end' ? [fixed, free] : [free, fixed]
    line.setAttribute('x1', String(begin.x)); line.setAttribute('y1', String(begin.y)); line.setAttribute('x2', String(finish.x)); line.setAttribute('y2', String(finish.y))
    points.forEach((circle, index) => {
      const side = sides[index]!, at = box && sidePoint(box, side)
      circle.toggleAttribute('data-shown', !!at); circle.toggleAttribute('data-chosen', side === chosen)
      if (at) { circle.setAttribute('cx', String(at.x)); circle.setAttribute('cy', String(at.y)) }
    })
  }
  const connectSpec = (from: string, start?: Point): GestureSpec => {
    const adapter = current()?.adapter
    return {
      candidates: () => candidates(id => id !== from && accepts('to')(id)),
      wire: start && ((event, over) => drawWire(event, over, start, 'end')),
      say: over => !over ? (start ? diagramsStrings.connectDragging : diagramsStrings.connectPick(labelOf(from)))
        : start ? diagramsStrings.connectTo(labelOf(from), labelOf(over)) : diagramsStrings.connectKeys(labelOf(from), labelOf(over)),
      drop: (over, event) => {
        if (over) { connect(from, over, adapter); return }
        // Into free space the line ends in a new node, named at once: the room the diagram sits in (the editor's preview), not only the
        // diagram's own box, and not over a node that cannot be the end.
        const room = overlay.room()
        const free = !!event && !nodeUnder(event) && event.clientX >= room.left && event.clientX <= room.right && event.clientY >= room.top && event.clientY <= room.bottom
        if (free) add(from, false, adapter)
      },
    }
  }
  const connectWithKeys = (from: string) => overlay.gesture.pick(connectSpec(from))
  const reconnectSpec = (hit: Element, edge: GraphEdge, end: 'from' | 'to', picked: boolean): GestureSpec => {
    const handle = hit.getAttribute('data-handle') ?? undefined, [first, second] = edgeEnds(hit), fixed = end === 'from' ? second : first, began = current()?.adapter
    const word = end === 'from' ? diagramsStrings.reconnectFrom : diagramsStrings.reconnectTo
    return {
      // Not the node it is on now (nothing would change).
      candidates: () => candidates(id => id !== (end === 'from' ? edge.from : edge.to) && accepts(end)(id)),
      wire: (event, over) => drawWire(event, over, local(fixed), end === 'to' ? 'end' : 'start'),
      say: over => over ? word(labelOf(over), picked) : picked ? diagramsStrings.reconnectPick : diagramsStrings.reconnectDragging,
      drop: over => {
        if (!over) return
        const now = edgeNow(hit), adapter = current()?.adapter
        if (!now || !adapter || adapter !== began) { changed(); return }
        write(adapter.reconnect(host.source(), now, end, over), adapter.words.edgeRefused, handle)
      },
    }
  }
  /** The end of the selected line moves: by a drag from its grip (`press`), or by a choice with the keyboard from its bar. */
  const reconnectSelected = (end: 'from' | 'to', press?: PointerEvent) => {
    const target = overlay.selected(), edge = selectedEdge()
    if (!target || !edge) return
    if (press) overlay.gesture.drag(press, reconnectSpec(target, edge, end, false)); else overlay.gesture.pick(reconnectSpec(target, edge, end, true))
  }

  const hover = (event: PointerEvent) => {
    if (!model() || overlay.editing() || overlay.gesture.active) return
    const target = event.target as Element
    // A line's wide stroke lies over the nodes (it follows them in Tab order): where it crosses a node's outline the node stays active.
    const node = target.closest?.('g.node') ?? (target.matches?.('path.md-edge-hit') ? nodeBeneath(event) : undefined)
    if (node) setActive(node)
    else if (!target.closest?.('.handles')) setActive(undefined)
  }
  root.addEventListener('pointerover', event => hover(event as PointerEvent))
  root.addEventListener('pointermove', event => { if ((event.target as Element).matches?.('path.md-edge-hit')) hover(event as PointerEvent) })
  stage.addEventListener('pointerleave', () => { if (!overlay.gesture.active) setActive(undefined) })
  root.addEventListener('focusin', event => {
    const node = (event.target as Element).closest?.('g.node')
    if (node && model() && !overlay.gesture.active) setActive(node)
  })
  // The keyboard leaving the drawing takes the node's points with it (a pointer still over the node keeps them).
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (!overlay.editing() && !overlay.gesture.active && !(next && root.contains(next)) && !stage.matches(':hover')) setActive(undefined)
  })
  // `+` on a node adds the one after it.
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, node = (event.target as Element).closest?.('g.node')
    if (event.key !== '+' || event.isComposing || !node || !model() || overlay.gesture.active) return
    event.preventDefault(); event.stopPropagation()
    const id = idOf(node); if (id) add(id, false)
  })
  for (const port of ports) {
    port.addEventListener('pointerdown', event => {
      const from = active && idOf(active)
      if (!from || event.button !== 0) return
      const side = port.dataset.side as Side, start = sidePoint(overlay.local(active!.getBoundingClientRect()), side)
      // A press without a drag is a click.
      const spec = connectSpec(from, start), adapter = current()?.adapter
      overlay.gesture.drag(event, spec, () => add(from, !adapter?.branchesOnly && side === upstream(model()?.direction), adapter))
    })
  }

  return {
    active: () => !!model(),
    leavesTexts: () => !!current()?.adapter.leavesTexts,
    same(before, after) {
      const a = edgeSeen.get(before), b = edgeSeen.get(after)
      // A node is the one of the same name; a line the one with the same ends, text and kind: its number in the order is no identity.
      return madeIn.get(before) === madeIn.get(after) && madeIn.has(before) && (a || b ? !!a && !!b && a.from === b.from && a.to === b.to && a.label === b.label && a.sig === b.sig : true)
    },
    /** A node, or a line by its wide stroke or its label. */
    targetOf(element) {
      const node = element.closest?.('g.node')
      if (node) { const found = model()?.nodes.get(idOf(node) ?? ''); return found && !found.role ? node : undefined }
      return element.closest?.('path.md-edge-hit') ?? hitElement(element.closest?.('g.edgeLabel')?.querySelector('[data-id]')?.getAttribute('data-id') ?? undefined)
    },
    selection(target): Selection | undefined {
      const now = current()
      if (!now) return undefined
      const { adapter, model: chart } = now
      showTools(now)
      if (isEdge(target)) {
        const edge = edgeNow(target)
        if (!edge) return undefined
        for (const button of [reverseButton, removeEdgeButton]) { button.disabled = !!edge.shared; button.title = edge.shared ? adapter.words.edgeRefused : button.getAttribute('aria-label')! }
        const movable = { from: canMove(adapter, edge, 'from'), to: canMove(adapter, edge, 'to') }
        for (const [button, ok] of [[fromButton, movable.from], [toButton, movable.to]] as const) { button.disabled = !ok; button.title = ok ? button.getAttribute('aria-label')! : adapter.words.edgeRefused }
        adapter.syncEdge?.(edge, chart)
        return {
          bar: edgeBar, rect: () => edgeBox(target), marks: [lineOf.get(target)].filter(Boolean) as Element[],
          ends: () => edgeEnds(target), movable, reconnect: reconnectSelected,
          rename: () => renameAt(target), remove: () => removeAt(target),
        }
      }
      const node = chart.nodes.get(idOf(target) ?? '')
      if (!node) return undefined
      renameButton.disabled = !!node.fixed; renameButton.title = node.fixed ? adapter.words.nodeRefused : diagramsStrings.nodeRename
      removeNodeButton.disabled = !!node.shared; removeNodeButton.title = node.shared ? adapter.words.nodeRefused : diagramsStrings.nodeRemove
      adapter.syncNode?.(node, chart)
      return { bar: nodeBar, rect: () => target.getBoundingClientRect(), rename: () => renameAt(target), remove: () => removeAt(target) }
    },
    /** Nodes and lines become reachable by Tab (nodes first), a node or line just added opens its name. Read from the source drawn. */
    refresh() {
      const now = current(overlay.drawn()), chart = now?.model, adapter = now?.adapter
      setActive(undefined); for (const port of ports) overlay.shown(port, false)
      for (const node of drawing()?.querySelectorAll('g.node') ?? []) {
        const id = adapter?.nodeId(node), found = id === undefined ? undefined : chart?.nodes.get(id)
        if (found && !found.role) {
          node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-keyshortcuts', 'Enter F2 Plus Delete Escape')
          node.setAttribute('aria-label', adapter!.words.nodeLabel(found.label)); node.setAttribute('data-handle', id!); madeIn.set(node, adapter!)
        } else { for (const name of ['tabindex', 'role', 'aria-keyshortcuts', 'data-handle']) node.removeAttribute(name) }
      }
      // Every line answers along its whole length: a wide invisible stroke over it, there only while it can be edited. They lie in their
      // own group after the nodes, so Tab reaches the nodes first and a whole line answers, its label too.
      for (const group of drawing()?.querySelectorAll('g.md-edge-hits') ?? []) group.remove()
      // (A diagram whose first drawing failed has none yet.)
      const drawn = drawing(), groups = new Map<Element, Element>()
      for (const { path, index } of chart && adapter && drawn ? adapter.drawnEdges(drawn, chart) : []) {
        const edge = chart!.edges[index], parent = path.closest('.edgePaths')?.parentElement
        if (!edge || !parent) continue
        let group = groups.get(parent)
        if (!group) { group = doc.createElementNS(SVG, 'g'); group.setAttribute('class', 'md-edge-hits'); groups.set(parent, group) }
        const hit = doc.createElementNS(SVG, 'path')
        hit.setAttribute('d', path.getAttribute('d') ?? ''); hit.setAttribute('data-id', path.getAttribute('data-id') ?? ''); hit.setAttribute('data-handle', handleOf(index)); hit.setAttribute('class', 'md-edge-hit')
        hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-keyshortcuts', 'Enter F2 Delete Escape')
        hit.setAttribute('aria-label', adapter!.words.edgeName(chart!.nodes.get(edge.from)?.label ?? edge.from, chart!.nodes.get(edge.to)?.label ?? edge.to, edge.label))
        group.append(hit); lineOf.set(hit, path); madeIn.set(hit, adapter!)
        edgeSeen.set(hit, edge)
      }
      // Each group goes into the drawing whole, after the nodes, once its lines are in it.
      for (const [parent, group] of groups) parent.append(group)
      // The new node's name field, or the new line's (the last one, with the ends it was drawn between and no text yet), takes the keyboard
      // once the drawing has it: not when the keyboard has gone elsewhere (the source) or a name is being typed for another part.
      const wanted = pendingEdge, newest = wanted && overlay.find(handleOf(wanted.index)), seen = newest && edgeSeen.get(newest)
      const fresh = seen && seen.from === wanted.from && seen.to === wanted.to && seen.label === '' ? newest : undefined
      const renaming = chart && overlay.keyboardFree() && !overlay.editing() ? nodeElement(pendingNode) ?? fresh : undefined
      pendingNode = pendingEdge = undefined
      if (renaming) renameAt(renaming)
      return !!renaming
    },
  }
}
