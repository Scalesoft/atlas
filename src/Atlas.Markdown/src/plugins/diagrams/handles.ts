// A flowchart's handles (docs/diagrams-5.4-analysis.md § 4.6), on the common ground of overlay.ts: a node or an edge is selected and
// gets its bar (rename, shape or line, remove); points on a node's sides add a node or draw an edge to another one. Each gesture
// writes one text edit of the source.
import {
  addNode, connectNodes, edgeStyle, findEdge, nodeShape, readFlowchart, removeEdge, removeNode, renameEdge, renameNode, reshapeNode, restyleEdge,
  type EdgeHead, type EdgeLine, type FlowEdge, type NodeShape,
} from './flowchart'
import type { Box, DiagramKind, Overlay, Selection } from './overlay'
import { diagramsStrings } from './runtimeStrings'

type Side = 'top' | 'right' | 'bottom' | 'left'
type Point = { x: number; y: number }
const sides: readonly Side[] = ['top', 'right', 'bottom', 'left']
/** The side opposite to where the flowchart grows: a node added there comes before. */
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
const nodeIdOf = (node: Element) => node.getAttribute('data-id') ?? node.id.match(/flowchart-(.+)-\d+$/)?.[1]
const SVG = 'http://www.w3.org/2000/svg'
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

export function attachFlowchartHandles(overlay: Overlay): DiagramKind {
  const { host, layer } = overlay, { root, stage, doc } = host
  const flowchart = () => host.active() ? readFlowchart(host.source()) : undefined
  // A point on each side of the node under the pointer: a click adds a node there (before it on the side the flowchart comes
  // from), a drag draws an edge to another node or, into free space, to a new one.
  const ports = sides.map(side => {
    const port = doc.createElement('button'); port.type = 'button'; port.className = 'port'; port.tabIndex = -1
    port.dataset.side = side; port.title = diagramsStrings.connectHint
    layer.append(port)
    return port
  })
  const { line, points } = overlay.wire

  const edgeBar = overlay.bar(diagramsStrings.edgeBar, 'edge')
  const heads: [EdgeHead, HTMLButtonElement][] = ([['arrow', diagramsStrings.edgeHeadArrow, 'arrow-right'], ['none', diagramsStrings.edgeHeadNone, 'minus'],
    ['both', diagramsStrings.edgeHeadBoth, 'arrow-right-left']] as const).map(([head, label, name]) => [head, overlay.button(label, overlay.icon(name), () => restyle({ head }))])
  const lines: [EdgeLine, HTMLButtonElement][] = ([['solid', diagramsStrings.edgeLineSolid], ['dotted', diagramsStrings.edgeLineDotted],
    ['thick', diagramsStrings.edgeLineThick]] as const).map(([kind, label]) => [kind, overlay.button(label, overlay.glyph(lineGlyphs[kind]), () => restyle({ line: kind }))])
  const renameEdgeButton = overlay.button(diagramsStrings.edgeRename, overlay.icon('pencil'), () => selectedAction('rename'))
  const removeEdgeButton = overlay.button(diagramsStrings.edgeRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  edgeBar.append(renameEdgeButton, overlay.separator(), ...heads.map(([, button]) => button), overlay.separator(), ...lines.map(([, button]) => button), overlay.separator(), removeEdgeButton)

  const nodeBar = overlay.bar(diagramsStrings.nodeBar, 'node')
  const shapes: [NodeShape, HTMLButtonElement][] = (Object.keys(shapeGlyphs) as NodeShape[])
    .map(shape => [shape, overlay.button(diagramsStrings.nodeShapes[shape], overlay.glyph(shapeGlyphs[shape]), () => reshape(shape))])
  const renameNodeButton = overlay.button(diagramsStrings.nodeRename, overlay.icon('pencil'), () => selectedAction('rename'))
  const removeNodeButton = overlay.button(diagramsStrings.nodeRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  nodeBar.append(renameNodeButton, overlay.separator(), ...shapes.map(([, button]) => button), overlay.separator(), removeNodeButton)

  let active: Element | undefined, pendingRename: string | undefined
  /** Each edge's wide stroke and the line Mermaid drew. */
  const lineOf = new WeakMap<Element, SVGPathElement>()
  const drawing = overlay.drawing
  const nodeElement = (id: string | undefined) => id === undefined ? undefined
    : [...drawing()?.querySelectorAll('g.node') ?? []].find(node => nodeIdOf(node) === id)
  const hitElement = (id: string | undefined) => id === undefined ? undefined
    : [...drawing()?.querySelectorAll('path.md-edge-hit') ?? []].find(hit => hit.getAttribute('data-id') === id)
  const isEdge = (element: Element) => element.matches('path.md-edge-hit')
  const idOf = (element: Element) => isEdge(element) ? element.getAttribute('data-id') ?? undefined : nodeIdOf(element)
  const labelOf = (id: string) => flowchart()?.nodes.get(id)?.label?.text ?? id
  /** What an edge's wide stroke stood for when it was drawn. */
  const edgeSeen = new WeakMap<Element, { from: string; to: string; index: number; label: string; arrow: string }>()
  /**
   * The edge a wide stroke stands for in the source as it is now (typed on, changed by a colleague, its drawing still to come): the
   * one with the same ends, label and link at its place among the edges between those nodes, or else the only such one. Undefined
   * when the source no longer has it: a gesture then writes nothing.
   */
  const edgeNow = (hit: Element) => {
    const seen = edgeSeen.get(hit), chart = flowchart()
    if (!seen || !chart) return undefined
    const between = chart.edges.filter(edge => edge.from === seen.from && edge.to === seen.to)
    const same = (edge: FlowEdge | undefined) => !!edge && (edge.label?.text ?? '') === seen.label && edge.arrow === seen.arrow
    const index = same(between[seen.index]) ? seen.index : between.filter(same).length === 1 ? between.findIndex(same) : -1
    return index < 0 ? undefined : { ...between[index]!, index }
  }
  const changed = () => overlay.note(diagramsStrings.partChanged)
  /** The node under a point beneath an edge's wide stroke, which lies over the nodes. */
  const nodeBeneath = (event: PointerEvent) => root.elementsFromPoint?.(event.clientX, event.clientY).find(element => element.closest('g.node'))?.closest('g.node') ?? undefined
  /** Where an edge's label is, or for an edge without one the middle of its line (screen pixels). */
  const edgeBox = (hit: Element): DOMRect => {
    const id = hit.getAttribute('data-id'), path = hit as SVGPathElement
    const label = [...drawing()?.querySelectorAll('g.edgeLabel [data-id]') ?? []].find(item => item.getAttribute('data-id') === id)?.getBoundingClientRect()
    if (label && label.width > 1) return label
    const length = path.getTotalLength?.(), matrix = path.getScreenCTM?.()
    if (length && matrix) { const middle = path.getPointAtLength(length / 2).matrixTransform(matrix); return new DOMRect(middle.x, middle.y, 0, 0) }
    const box = hit.getBoundingClientRect()
    return new DOMRect(box.left + box.width / 2, box.top + box.height / 2, 0, 0)
  }
  const selectedAction = (action: 'rename' | 'remove') => {
    const target = overlay.selected()
    if (target) (action === 'rename' ? renameAt : removeAt)(target)
  }

  const setActive = (node: Element | undefined) => {
    if (active === node) return
    active?.removeAttribute('data-active'); active = node
    if (!node || overlay.editing()) { for (const port of ports) overlay.shown(port, false); return }
    node.setAttribute('data-active', '')
    const box = overlay.local(node.getBoundingClientRect()), before = upstream(flowchart()?.direction)
    for (const port of ports) {
      const side = port.dataset.side as Side, at = sidePoint(box, side)
      overlay.place(port, at.x, at.y); port.setAttribute('aria-label', side === before ? diagramsStrings.addNodeBefore : diagramsStrings.addNode)
      overlay.shown(port, true)
    }
  }
  /** Renames a node, or names an edge (an empty name removes its label). */
  const renameAt = (element: Element) => {
    const chart = flowchart(), id = idOf(element)
    if (!chart || !id) return
    setActive(undefined)
    if (isEdge(element)) {
      const edge = edgeNow(element)
      if (!edge) { changed(); return }
      // The name is written to the edge as the source has it then (it may have moved among its parallel edges meanwhile).
      overlay.rename(() => edgeBox(element), edge.label?.text ?? '', text => {
        const now = edgeNow(element)
        if (!now) { changed(); return undefined }
        return renameEdge(host.source(), now.from, now.to, now.index, text)
      }, id)
      return
    }
    const node = chart.nodes.get(id)
    if (node) overlay.rename(() => element.getBoundingClientRect(), node.label?.text ?? id, text => renameNode(host.source(), id, text), id)
  }
  const restyle = (style: { line?: EdgeLine; head?: EdgeHead }) => {
    const target = overlay.selected(), edge = target && isEdge(target) ? edgeNow(target) : undefined
    if (target && !edge) { changed(); return }
    overlay.change(edge && restyleEdge(host.source(), edge.from, edge.to, edge.index, style))
  }
  const reshape = (shape: NodeShape) => {
    const target = overlay.selected(), id = target && !isEdge(target) ? idOf(target) : undefined
    overlay.change(id && reshapeNode(host.source(), id, shape))
  }
  const removeAt = (element: Element) => {
    const id = idOf(element), chart = flowchart()
    if (!id || !chart) return
    const edge = isEdge(element) ? edgeNow(element) : undefined
    if (isEdge(element) && !edge) { changed(); return }
    const next = edge ? removeEdge(host.source(), edge.from, edge.to, edge.index) : removeNode(host.source(), id)
    // A part the source joins with others (`A & B --> C`) is removed there: the hint line says so.
    if (next === undefined) { overlay.note(isEdge(element) ? diagramsStrings.edgeShared : diagramsStrings.nodeShared); return }
    if (next === host.source()) return
    // Until the new drawing comes the removed part answers no more: a second Delete would find the next edge between the same pair.
    overlay.select(undefined); if (edge) element.remove()
    // The keyboard stays in the drawing (Ctrl+Z, the next Delete): on the edge's start, or on a neighbour of the node.
    const touching = chart.edges.find(item => item.from !== item.to && (item.from === id || item.to === id))
    overlay.pending.focus = edge?.from ?? (touching ? (touching.from === id ? touching.to : touching.from) : [...chart.nodes.keys()].find(key => key !== id))
    host.write(next)
  }
  const add = (id: string, before: boolean) => {
    if (!flowchart()?.nodes.has(id)) return
    const added = addNode(host.source(), id, diagramsStrings.newNode, before)
    pendingRename = added.id
    host.write(added.source)
  }

  const hover = (event: PointerEvent) => {
    if (!flowchart() || overlay.editing() || dragging) return
    const target = event.target as Element
    // An edge's wide stroke lies over the nodes (it follows them in Tab order): where it crosses a node's outline the node stays active.
    const node = target.closest?.('g.node') ?? (target.matches?.('path.md-edge-hit') ? nodeBeneath(event) : undefined)
    if (node) setActive(node)
    else if (!target.closest?.('.handles')) setActive(undefined)
  }
  root.addEventListener('pointerover', event => hover(event as PointerEvent))
  root.addEventListener('pointermove', event => { if ((event.target as Element).matches?.('path.md-edge-hit')) hover(event as PointerEvent) })
  stage.addEventListener('pointerleave', () => { if (!dragging) setActive(undefined) })
  root.addEventListener('focusin', event => {
    const node = (event.target as Element).closest?.('g.node')
    if (node && flowchart()) setActive(node)
  })
  // The keyboard leaving the drawing takes the node's points with it (a pointer still over the node keeps them).
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (!overlay.editing() && !dragging && !(next && root.contains(next)) && !stage.matches(':hover')) setActive(undefined)
  })
  // `+` on a node adds the one after it.
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, node = (event.target as Element).closest?.('g.node')
    if (event.key !== '+' || event.isComposing || !node || !flowchart()) return
    event.preventDefault(); event.stopPropagation()
    const id = nodeIdOf(node); if (id) add(id, false)
  })

  // Connecting: drag from a point onto another node. While it lasts every node it may end on is marked (a dashed accent outline), the
  // one under the pointer lights up and the line ends on its outline with an arrowhead, at the point of its side nearest to where the
  // line starts; the rest of the drawing steps back, and the hint line says what a release does. A press without a drag is a click.
  let dragging: { from: string; side: Side; port: HTMLButtonElement; pointer: number; start: Point; client: Point; moved: boolean; target?: Element } | undefined
  const candidates = () => [...drawing()?.querySelectorAll('g.node') ?? []]
  const nodeUnder = (event: PointerEvent) => (root.elementFromPoint?.(event.clientX, event.clientY) ?? null)?.closest('g.node') ?? undefined
  const target = (node: Element | undefined) => {
    if (!dragging || dragging.target === node) return
    dragging.target?.removeAttribute('data-drop-target'); dragging.target = node
    node?.setAttribute('data-drop-target', '')
    host.status?.(node ? diagramsStrings.connectTo(labelOf(dragging.from), labelOf(nodeIdOf(node)!)) : diagramsStrings.connectDragging)
  }
  const begin = () => {
    const drag = dragging!, chart = flowchart()
    drag.moved = true
    for (const node of candidates()) { const id = nodeIdOf(node); if (id && id !== drag.from && chart?.nodes.has(id)) node.setAttribute('data-drop', '') }
    stage.setAttribute('data-connecting', ''); overlay.select(undefined)
    for (const port of ports) { overlay.shown(port, port === drag.port); port.toggleAttribute('data-origin', port === drag.port) }
    host.status?.(diagramsStrings.connectDragging)
    doc.addEventListener('keydown', cancel, true)
    overlay.wire.show(true)
  }
  const endDrag = () => {
    if (!dragging) return
    const { port, pointer } = dragging
    if (port.hasPointerCapture?.(pointer)) port.releasePointerCapture(pointer)
    dragging = undefined; overlay.wire.show(false); port.removeAttribute('data-origin')
    stage.removeAttribute('data-connecting')
    for (const node of candidates()) { node.removeAttribute('data-drop'); node.removeAttribute('data-drop-target') }
    host.status?.(undefined)
    doc.removeEventListener('keydown', cancel, true)
  }
  // Esc ends the drag wherever the keyboard is (the points take no focus), before it would close the dialog.
  const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape' && dragging) { event.preventDefault(); event.stopPropagation(); endDrag() } }
  for (const port of ports) {
    port.addEventListener('pointerdown', event => {
      const from = active && nodeIdOf(active)
      if (!from || event.button !== 0) return
      event.preventDefault(); event.stopPropagation()
      const side = port.dataset.side as Side
      dragging = { from, side, port, pointer: event.pointerId, start: sidePoint(overlay.local(active!.getBoundingClientRect()), side), client: { x: event.clientX, y: event.clientY }, moved: false }
      port.setPointerCapture?.(event.pointerId)
    })
    port.addEventListener('pointermove', event => {
      if (!dragging) return
      // A press that moves less than a few pixels stays a click.
      if (!dragging.moved && Math.hypot(event.clientX - dragging.client.x, event.clientY - dragging.client.y) < 4) return
      if (!dragging.moved) begin()
      const over = nodeUnder(event), into = over?.hasAttribute('data-drop') ? over : undefined
      target(into)
      const box = into && overlay.local(into.getBoundingClientRect()), chosen = box && nearestSide(box, dragging.start)
      const end = box ? sidePoint(box, chosen!) : (({ left, top }) => ({ x: left, y: top }))(overlay.local(new DOMRect(event.clientX, event.clientY, 0, 0)))
      const { start } = dragging
      line.setAttribute('x1', String(start.x)); line.setAttribute('y1', String(start.y)); line.setAttribute('x2', String(end.x)); line.setAttribute('y2', String(end.y))
      points.forEach((circle, index) => {
        const side = sides[index]!, at = box && sidePoint(box, side)
        circle.toggleAttribute('data-shown', !!at); circle.toggleAttribute('data-chosen', side === chosen)
        if (at) { circle.setAttribute('cx', String(at.x)); circle.setAttribute('cy', String(at.y)) }
      })
    })
    port.addEventListener('pointerup', event => {
      const drag = dragging
      if (!drag) return
      const over = drag.moved ? nodeUnder(event) : undefined, into = drag.target ?? (over?.hasAttribute('data-drop') ? over : undefined)
      // Free space is the room the drawing sits in (the editor's preview), not only the drawing's own box.
      const room = (root.host.parentElement ?? stage).getBoundingClientRect()
      const free = drag.moved && !over && event.clientX >= room.left && event.clientX <= room.right && event.clientY >= room.top && event.clientY <= room.bottom
      endDrag()
      const to = into && nodeIdOf(into)
      if (!drag.moved) add(drag.from, drag.side === upstream(flowchart()?.direction))
      else if (to && to !== drag.from && flowchart()?.nodes.has(to)) host.write(connectNodes(host.source(), drag.from, to))
      // Into free space the line ends in a new node, named at once.
      else if (free) add(drag.from, false)
    })
    port.addEventListener('pointercancel', endDrag)
  }

  return {
    destroy: endDrag,
    active: () => !!flowchart(),
    /** A node, or an edge by its wide stroke or its label. */
    targetOf(element) {
      const node = element.closest?.('g.node')
      if (node) return flowchart()?.nodes.has(nodeIdOf(node) ?? '') ? node : undefined
      return element.closest?.('path.md-edge-hit') ?? hitElement(element.closest?.('g.edgeLabel')?.querySelector('[data-id]')?.getAttribute('data-id') ?? undefined)
    },
    selection(target): Selection | undefined {
      const chart = flowchart(), id = idOf(target)
      if (!chart || !id) return undefined
      const actions = { rename: () => renameAt(target), remove: () => removeAt(target) }
      if (isEdge(target)) {
        const edge = edgeNow(target)
        if (!edge) return undefined
        const style = edgeStyle(edge.arrow)
        overlay.pressed(heads, style.head); overlay.pressed(lines, style.line)
        removeEdgeButton.disabled = !!edge.shared; removeEdgeButton.title = edge.shared ? diagramsStrings.edgeShared : diagramsStrings.edgeRemove
        return { bar: edgeBar, rect: () => edgeBox(target), marks: [lineOf.get(target)].filter(Boolean) as Element[], ...actions }
      }
      const node = chart.nodes.get(id)
      if (!node) return undefined
      const grouped = chart.edges.some(edge => edge.shared && (edge.from === id || edge.to === id))
      overlay.pressed(shapes, nodeShape(node))
      for (const [, button] of shapes) { button.disabled = !!node.fixed; button.title = node.fixed ? diagramsStrings.nodeFixed : button.getAttribute('aria-label')! }
      renameNodeButton.disabled = !!node.fixed
      removeNodeButton.disabled = grouped; removeNodeButton.title = grouped ? diagramsStrings.nodeShared : diagramsStrings.nodeRemove
      return { bar: nodeBar, rect: () => target.getBoundingClientRect(), ...actions }
    },
    /** Nodes and edges become reachable by Tab (nodes first), a node just added opens its name. Read from the source drawn. */
    refresh() {
      const chart = host.active() ? readFlowchart(overlay.drawn()) : undefined
      setActive(undefined); for (const port of ports) overlay.shown(port, false)
      for (const node of drawing()?.querySelectorAll('g.node') ?? []) {
        const id = nodeIdOf(node)
        if (chart && id && chart.nodes.has(id)) {
          node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-keyshortcuts', 'Enter F2 Plus Delete Escape')
          node.setAttribute('aria-label', diagramsStrings.nodeLabel(chart.nodes.get(id)!.label?.text ?? id)); node.setAttribute('data-handle', id)
        } else { for (const name of ['tabindex', 'role', 'aria-keyshortcuts', 'data-handle']) node.removeAttribute(name) }
      }
      // Every edge answers along its whole line: a wide invisible stroke over it, there only while it can be edited. They lie in their
      // own group after the nodes, so Tab reaches the nodes first and a whole line answers, its label too.
      for (const group of drawing()?.querySelectorAll('g.md-edge-hits') ?? []) group.remove()
      for (const path of chart ? drawing()?.querySelectorAll<SVGPathElement>('.edgePaths path[data-id]') ?? [] : []) {
        const edge = findEdge(chart!, path.getAttribute('data-id')!), parent = path.closest('.edgePaths')?.parentElement
        if (!edge || !parent) continue
        let group = parent.querySelector(':scope > g.md-edge-hits')
        if (!group) { group = doc.createElementNS(SVG, 'g'); group.setAttribute('class', 'md-edge-hits'); parent.append(group) }
        const hit = doc.createElementNS(SVG, 'path'), id = path.getAttribute('data-id')!
        hit.setAttribute('d', path.getAttribute('d') ?? ''); hit.setAttribute('data-id', id); hit.setAttribute('data-handle', id); hit.setAttribute('class', 'md-edge-hit')
        hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-keyshortcuts', 'Enter F2 Delete Escape')
        hit.setAttribute('aria-label', diagramsStrings.edgeName(labelOf(edge.from), labelOf(edge.to), edge.label?.text))
        group.append(hit); lineOf.set(hit, path)
        edgeSeen.set(hit, { from: edge.from, to: edge.to, index: edge.index, label: edge.label?.text ?? '', arrow: edge.arrow })
      }
      // The new node's name field takes the keyboard once the drawing has the node.
      if (!chart) pendingRename = undefined
      const renaming = nodeElement(pendingRename)
      if (renaming) { pendingRename = undefined; renameAt(renaming) }
      return !!renaming
    },
  }
}
