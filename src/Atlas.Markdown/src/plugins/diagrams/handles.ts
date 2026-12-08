// Light direct manipulation of a flowchart while its source is open (docs/diagrams-5.4-analysis.md § 4.6): rename a node or an
// edge, add a node after or before one, connect two nodes from any side, draw an edge another way or remove it. Each gesture
// writes one text edit of the source through `write` (one step of the document's history); the source stays the only truth and
// Mermaid draws the result. Everything lives in the drawing's shadow root, over the SVG: showing a handle moves nothing.
import { createIconElement, type MarkdownIconName } from '../../core'
import { addNode, connectNodes, edgeStyle, findEdge, readFlowchart, removeEdge, renameEdge, renameNode, restyleEdge, type EdgeHead, type EdgeLine } from './flowchart'
import { diagramsStrings } from './runtimeStrings'

export interface FlowchartHandleHost {
  readonly root: ShadowRoot
  readonly stage: HTMLElement
  readonly doc: Document
  /** The source panel is open and the page writable. */
  active(): boolean
  source(): string
  write(source: string): void
  /** A sentence about the gesture under way (the editor's hint line), or undefined when it is over. */
  status?(text: string | undefined): void
}

type Side = 'top' | 'right' | 'bottom' | 'left'
type Point = { x: number; y: number }
type Box = { left: number; top: number; width: number; height: number }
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
/** A line as the line choices draw it (the shared icons have none). */
const lineGlyphs: Record<EdgeLine, string> = { solid: '', dotted: '2.5 3', thick: '' }

export function attachFlowchartHandles(host: FlowchartHandleHost): { refresh(): void; destroy(): void } {
  const { root, stage, doc } = host
  const layer = doc.createElement('div'); layer.className = 'handles'
  // A point on each side of the node under the pointer: a click adds a node there (before it on the side the flowchart comes
  // from), a drag draws an edge to another node or, into free space, to a new one.
  const ports = sides.map(side => {
    const port = doc.createElement('button'); port.type = 'button'; port.className = 'port'; port.tabIndex = -1
    port.dataset.side = side; port.title = diagramsStrings.connectHint
    return port
  })
  const rename = doc.createElement('input'); rename.className = 'rename'; rename.tabIndex = -1; rename.setAttribute('aria-label', diagramsStrings.renameLabel)
  const wire = doc.createElementNS(SVG, 'svg'); wire.setAttribute('class', 'wire'); wire.setAttribute('aria-hidden', 'true')
  wire.innerHTML = '<defs><marker id="md-wire-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1L9,5L0,9z"/></marker></defs>'
    + '<line marker-end="url(#md-wire-head)"/>' + sides.map(() => '<circle r="4.5"/>').join('')
  const line = wire.querySelector('line')!, points = [...wire.querySelectorAll('circle')]
  // The selected edge's own bar: its label, how it is drawn, removing it.
  const bar = doc.createElement('div'); bar.className = 'edge-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', diagramsStrings.edgeBar)
  const barButton = (label: string, glyph: Element, action: () => void) => {
    const button = doc.createElement('button'); button.type = 'button'; button.tabIndex = -1; button.title = label; button.setAttribute('aria-label', label)
    button.append(glyph); button.addEventListener('click', event => { event.stopPropagation(); action() })
    return button
  }
  const icon = (name: MarkdownIconName) => createIconElement(doc, name, 16)
  const lineIcon = (kind: EdgeLine) => {
    const glyph = doc.createElementNS(SVG, 'svg'); glyph.setAttribute('viewBox', '0 0 16 16'); glyph.setAttribute('width', '16'); glyph.setAttribute('height', '16')
    glyph.innerHTML = `<path d="M2 8h12" stroke="currentColor" stroke-linecap="round" stroke-width="${kind === 'thick' ? 3.5 : 1.75}"${lineGlyphs[kind] ? ` stroke-dasharray="${lineGlyphs[kind]}"` : ''}/>`
    return glyph
  }
  const separator = () => { const rule = doc.createElement('span'); rule.className = 'separator'; return rule }
  const heads: [EdgeHead, HTMLButtonElement][] = ([['arrow', diagramsStrings.edgeHeadArrow, 'arrow-right'], ['none', diagramsStrings.edgeHeadNone, 'minus'],
    ['both', diagramsStrings.edgeHeadBoth, 'arrow-right-left']] as const).map(([head, label, name]) => [head, barButton(label, icon(name), () => restyle({ head }))])
  const lines: [EdgeLine, HTMLButtonElement][] = ([['solid', diagramsStrings.edgeLineSolid], ['dotted', diagramsStrings.edgeLineDotted],
    ['thick', diagramsStrings.edgeLineThick]] as const).map(([kind, label]) => [kind, barButton(label, lineIcon(kind), () => restyle({ line: kind }))])
  const relabel = barButton(diagramsStrings.edgeRename, icon('pencil'), () => { if (selected) renameEdgeAt(selected) })
  const remove = barButton(diagramsStrings.edgeRemove, icon('trash-2'), () => { if (selected) removeEdgeAt(selected) })
  bar.append(relabel, separator(), ...heads.map(([, button]) => button), separator(), ...lines.map(([, button]) => button), separator(), remove)
  layer.append(wire, ...ports, bar, rename)

  let active: Element | undefined, selected: SVGPathElement | undefined
  /** Each edge's wide stroke and the line Mermaid drew. */
  const lineOf = new WeakMap<SVGPathElement, SVGPathElement>()
  /** After a write the new drawing renames this node, gives the focus back to this node or edge, or selects this edge again. */
  let pendingRename: string | undefined, pendingFocus: string | undefined, pendingEdge: string | undefined
  let editing: { commit(text: string): string | undefined; focusAfter?: string; was: string } | undefined
  const shown = (element: Element, on: boolean) => element.toggleAttribute('data-shown', on)
  const drawing = () => stage.querySelector<SVGSVGElement>(':scope > svg:not([data-leaving])')
  const flowchart = () => host.active() ? readFlowchart(host.source()) : undefined
  // The stage may sit under a board's zoom: screen pixels become the stage's own.
  const local = (rect: DOMRect): Box => {
    const box = stage.getBoundingClientRect(), scale = stage.offsetWidth ? box.width / stage.offsetWidth || 1 : 1
    return { left: (rect.left - box.left) / scale, top: (rect.top - box.top) / scale, width: rect.width / scale, height: rect.height / scale }
  }
  const place = (element: HTMLElement, x: number, y: number) => { element.style.left = `${x}px`; element.style.top = `${y}px` }
  /**
   * Places a handle over a part of the drawing and keeps it there while the stage eases its height after a new drawing (the
   * drawing, centred in it, moves meanwhile): a name field opened over a node just added would otherwise stay above it.
   */
  const track = (element: HTMLElement, rectOf: () => DOMRect, put: (box: Box) => void) => {
    const view = doc.defaultView
    const step = () => {
      if (!element.hasAttribute('data-shown')) return
      put(local(rectOf()))
      if (stage.getAnimations?.().some(animation => animation.playState === 'running')) view?.requestAnimationFrame(step)
    }
    step()
  }
  const nodeElement = (id: string | undefined) => id === undefined ? undefined
    : [...drawing()?.querySelectorAll('g.node') ?? []].find(node => nodeIdOf(node) === id)
  const hits = () => [...drawing()?.querySelectorAll<SVGPathElement>('path.md-edge-hit') ?? []]
  const hitElement = (id: string | undefined) => id === undefined ? undefined : hits().find(hit => hit.getAttribute('data-id') === id)
  const labelOf = (id: string) => flowchart()?.nodes.get(id)?.label?.text ?? id
  const edgeOf = (hit: Element) => { const chart = flowchart(), id = hit.getAttribute('data-id'); return chart && id ? findEdge(chart, id) : undefined }
  /** The edge a press or a focus in the drawing lands on: its wide stroke or its label. */
  const edgeHit = (target: Element) => target.closest?.<SVGPathElement>('path.md-edge-hit')
    ?? hitElement(target.closest?.('g.edgeLabel')?.querySelector('[data-id]')?.getAttribute('data-id') ?? undefined)
  /** The node under a point beneath an edge's wide stroke, which lies over the nodes. */
  const nodeBeneath = (event: PointerEvent) => root.elementsFromPoint?.(event.clientX, event.clientY).find(element => element.closest('g.node'))?.closest('g.node') ?? undefined
  /** Where an edge's label is, or for an edge without one the middle of its line (screen pixels). */
  const edgeBox = (hit: SVGPathElement): DOMRect => {
    const id = hit.getAttribute('data-id')
    const label = [...drawing()?.querySelectorAll('g.edgeLabel [data-id]') ?? []].find(item => item.getAttribute('data-id') === id)?.getBoundingClientRect()
    if (label && label.width > 1) return label
    const length = hit.getTotalLength?.(), matrix = hit.getScreenCTM?.()
    if (length && matrix) { const middle = hit.getPointAtLength(length / 2).matrixTransform(matrix); return new DOMRect(middle.x, middle.y, 0, 0) }
    const box = hit.getBoundingClientRect()
    return new DOMRect(box.left + box.width / 2, box.top + box.height / 2, 0, 0)
  }

  const setActive = (node: Element | undefined) => {
    if (active === node) return
    active?.removeAttribute('data-active'); active = node
    if (!node || editing) { for (const port of ports) shown(port, false); return }
    node.setAttribute('data-active', '')
    const box = local(node.getBoundingClientRect()), before = upstream(flowchart()?.direction)
    for (const port of ports) {
      const side = port.dataset.side as Side, at = sidePoint(box, side)
      place(port, at.x, at.y); port.setAttribute('aria-label', side === before ? diagramsStrings.addNodeBefore : diagramsStrings.addNode)
      shown(port, true)
    }
  }
  const select = (hit: SVGPathElement | undefined) => {
    if (selected === hit) return
    for (const path of [selected, selected && lineOf.get(selected)]) path?.removeAttribute('data-selected')
    selected = undefined; shown(bar, false)
    const edge = hit && !editing ? edgeOf(hit) : undefined
    if (!hit || !edge) return
    selected = hit
    // The drawn line takes the accent too.
    for (const path of [hit, lineOf.get(hit)]) path?.setAttribute('data-selected', '')
    const style = edgeStyle(edge.arrow)
    for (const [head, button] of heads) button.setAttribute('aria-pressed', String(style.head === head))
    for (const [kind, button] of lines) button.setAttribute('aria-pressed', String(style.line === kind))
    remove.disabled = !!edge.shared; remove.title = edge.shared ? diagramsStrings.edgeShared : diagramsStrings.edgeRemove
    shown(bar, true)
    track(bar, () => edgeBox(hit), box => place(bar, box.left + box.width / 2, box.top))
  }
  const closeRename = () => {
    editing = undefined; shown(rename, false)
    if (root.activeElement === rename) rename.blur()
  }
  /** An input over the label: Enter or leaving it writes the new text, Esc keeps the old one. */
  const openRename = (rectOf: () => DOMRect, text: string, commit: (text: string) => string | undefined, focusAfter?: string) => {
    setActive(undefined); select(undefined)
    rename.value = text; editing = { commit, focusAfter, was: text }
    shown(rename, true)
    track(rename, rectOf, box => {
      const width = Math.max(box.width, 120)
      rename.style.width = `${width}px`
      place(rename, box.left + box.width / 2 - width / 2, box.top + box.height / 2 - 14)
    })
    rename.focus(); rename.select()
  }
  const focusTarget = (id: string | undefined) => (nodeElement(id) ?? hitElement(id)) as (Element & { focus?: () => void }) | undefined
  const finishRename = (save: boolean) => {
    const current = editing
    if (!current) return
    closeRename()
    const next = save && rename.value !== current.was ? current.commit(rename.value) : undefined
    // A written name comes back as a new drawing: its node or edge takes the focus once it is there (refresh).
    if (next !== undefined && next !== host.source()) { pendingFocus = current.focusAfter; host.write(next) }
    else focusTarget(current.focusAfter)?.focus?.()
  }
  const renameNodeAt = (node: Element) => {
    const id = nodeIdOf(node), chart = flowchart()
    if (!id || !chart?.nodes.has(id)) return
    const label = chart.nodes.get(id)!.label?.text ?? id
    openRename(() => node.getBoundingClientRect(), label, text => renameNode(host.source(), id, text), id)
  }
  const renameEdgeAt = (hit: SVGPathElement) => {
    const edge = edgeOf(hit)
    if (!edge) return
    // An empty text removes the label.
    openRename(() => edgeBox(hit), edge.label?.text ?? '', text => renameEdge(host.source(), edge.from, edge.to, edge.index, text), hit.getAttribute('data-id')!)
  }
  const restyle = (change: { line?: EdgeLine; head?: EdgeHead }) => {
    const edge = selected && edgeOf(selected)
    const next = edge && restyleEdge(host.source(), edge.from, edge.to, edge.index, change)
    if (next === undefined || next === host.source()) return
    // The edge keeps its drawing id: the new drawing selects it again, so the next choice is one click away.
    pendingEdge = selected!.getAttribute('data-id')!; host.write(next)
  }
  const removeEdgeAt = (hit: SVGPathElement) => {
    const edge = edgeOf(hit), next = edge && removeEdge(host.source(), edge.from, edge.to, edge.index)
    if (next === undefined) return
    // Until the new drawing comes the removed line answers no more: a second Delete would find the next edge between the same pair.
    select(undefined); hit.remove()
    pendingFocus = edge!.from; host.write(next)
  }
  const add = (id: string, before: boolean) => {
    if (!flowchart()?.nodes.has(id)) return
    const added = addNode(host.source(), id, diagramsStrings.newNode, before)
    pendingRename = added.id
    host.write(added.source)
  }

  rename.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finishRename(true) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishRename(false) }
  })
  rename.addEventListener('blur', () => finishRename(true))
  const hover = (event: PointerEvent) => {
    if (!flowchart() || editing || dragging) return
    const target = event.target as Element
    // An edge's wide stroke lies over the nodes (it follows them in Tab order): where it crosses a node's outline the node stays active.
    const node = target.closest?.('g.node') ?? (target.matches?.('path.md-edge-hit') ? nodeBeneath(event) : undefined)
    if (node) setActive(node)
    else if (!target.closest?.('.handles')) setActive(undefined)
  }
  root.addEventListener('pointerover', event => hover(event as PointerEvent))
  root.addEventListener('pointermove', event => { if ((event.target as Element).matches?.('path.md-edge-hit')) hover(event as PointerEvent) })
  stage.addEventListener('pointerleave', () => { if (!dragging) setActive(undefined) })
  // A press on an edge or its label selects it; a press anywhere else in the drawing (not on its bar) lets it go.
  root.addEventListener('pointerdown', event => {
    if (!flowchart() || (event.target as Element).closest?.('.edge-bar')) return
    select(edgeHit(event.target as Element) ?? undefined)
  })
  // A click on an edge keeps the keyboard on it (Esc, F2, Delete, Enter for its bar); its label takes no focus of its own.
  root.addEventListener('click', event => {
    const hit = flowchart() && edgeHit(event.target as Element)
    if (hit) { select(hit); hit.focus({ preventScroll: true }) }
  })
  // The bar is a toolbar: arrows move between its buttons, Esc or Tab goes back to the edge (the editor's rule for component bars).
  bar.addEventListener('keydown', event => {
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], at = buttons.indexOf(event.target as HTMLButtonElement)
    const move = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1 } as Record<string, number>)[event.key]
    if (move !== undefined) buttons[(move + buttons.length) % buttons.length]?.focus()
    else if (event.key === 'Escape' || event.key === 'Tab') selected?.focus()
    else return
    event.preventDefault(); event.stopPropagation()
  })
  root.addEventListener('focusin', event => {
    const target = event.target as Element
    const node = target.closest?.('g.node')
    if (node && flowchart()) setActive(node)
    // The keyboard on an edge shows its bar; on a node it lets the edge go (a press on the bar keeps it).
    if (target.matches?.('path.md-edge-hit')) select(target as SVGPathElement)
    else if (node) select(undefined)
  })
  // The keyboard leaving the drawing takes the node's handles with it (a pointer still over the node keeps them), and the edge's
  // selection when it goes elsewhere (the source, the caption).
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (next && !root.contains(next)) select(undefined)
    if (!editing && !dragging && !(next && root.contains(next)) && !stage.matches(':hover')) setActive(undefined)
  })
  root.addEventListener('dblclick', event => {
    if (!flowchart()) return
    const target = event.target as Element
    const node = target.closest('g.node'), hit = node ? undefined : edgeHit(target)
    if (!node && !hit) return
    event.preventDefault(); event.stopPropagation()
    if (node) renameNodeAt(node); else renameEdgeAt(hit!)
  })
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, target = event.target as Element
    if (!flowchart() || event.isComposing) return
    const node = target.closest?.('g.node'), hit = target.matches?.('path.md-edge-hit') ? target as SVGPathElement : undefined
    const handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (node && (event.key === 'Enter' || event.key === 'F2')) handle(() => renameNodeAt(node))
    else if (node && event.key === '+') handle(() => { const id = nodeIdOf(node); if (id) add(id, false) })
    else if (hit && event.key === 'F2') handle(() => renameEdgeAt(hit))
    // Enter on a selected edge goes into its bar, as on a selected component of the editor; its first button names the edge.
    else if (hit && event.key === 'Enter') handle(() => { select(hit); relabel.focus() })
    else if (hit && (event.key === 'Delete' || event.key === 'Backspace')) handle(() => removeEdgeAt(hit))
    // Esc lets the selected edge go before it would close the editor.
    else if (selected && event.key === 'Escape') handle(() => select(undefined))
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
    stage.setAttribute('data-connecting', ''); select(undefined)
    for (const port of ports) { shown(port, port === drag.port); port.toggleAttribute('data-origin', port === drag.port) }
    host.status?.(diagramsStrings.connectDragging)
    doc.addEventListener('keydown', cancel, true)
    shown(wire, true)
  }
  const endDrag = () => {
    if (!dragging) return
    const { port, pointer } = dragging
    if (port.hasPointerCapture?.(pointer)) port.releasePointerCapture(pointer)
    dragging = undefined; shown(wire, false); port.removeAttribute('data-origin')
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
      dragging = { from, side, port, pointer: event.pointerId, start: sidePoint(local(active!.getBoundingClientRect()), side), client: { x: event.clientX, y: event.clientY }, moved: false }
      port.setPointerCapture?.(event.pointerId)
    })
    port.addEventListener('pointermove', event => {
      if (!dragging) return
      // A press that moves less than a few pixels stays a click.
      if (!dragging.moved && Math.hypot(event.clientX - dragging.client.x, event.clientY - dragging.client.y) < 4) return
      if (!dragging.moved) begin()
      const over = nodeUnder(event), into = over?.hasAttribute('data-drop') ? over : undefined
      target(into)
      const box = into && local(into.getBoundingClientRect()), chosen = box && nearestSide(box, dragging.start)
      const end = box ? sidePoint(box, chosen!) : (({ left, top }) => ({ x: left, y: top }))(local(new DOMRect(event.clientX, event.clientY, 0, 0)))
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
    /** After a new drawing or when the panel opens or closes: nodes and edges become reachable by Tab, a node just added opens its name. */
    refresh() {
      if (!layer.isConnected) stage.append(layer)
      // A node with the keyboard in a drawing that is leaving (an undo, a collaborator, the theme): its successor takes the focus.
      const focused = (root.activeElement as Element | null)?.closest?.('g.node, path.md-edge-hit')
      if (focused?.closest('svg[data-leaving]')) pendingFocus ??= focused.getAttribute('data-id') ?? nodeIdOf(focused)
      const chart = flowchart()
      setActive(undefined); select(undefined); for (const port of ports) shown(port, false)
      // A new drawing while a name is typed (a collaborator, the theme) keeps the field; closing the panel ends it.
      if (editing && !host.active()) closeRename()
      for (const node of drawing()?.querySelectorAll('g.node') ?? []) {
        const id = nodeIdOf(node)
        if (chart && id && chart.nodes.has(id)) {
          node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-keyshortcuts', 'Enter F2 Plus')
          node.setAttribute('aria-label', diagramsStrings.nodeLabel(chart.nodes.get(id)!.label?.text ?? id))
        } else { node.removeAttribute('tabindex'); node.removeAttribute('role'); node.removeAttribute('aria-keyshortcuts') }
      }
      // Every edge answers along its whole line: a wide invisible stroke over it, there only while it can be edited.
      // They lie in their own group after the nodes, so Tab reaches the nodes first and a whole line answers, its label too.
      for (const group of drawing()?.querySelectorAll('g.md-edge-hits') ?? []) group.remove()
      for (const path of chart ? drawing()?.querySelectorAll<SVGPathElement>('.edgePaths path[data-id]') ?? [] : []) {
        const edge = findEdge(chart!, path.getAttribute('data-id')!), parent = path.closest('.edgePaths')?.parentElement
        if (!edge || !parent) continue
        let group = parent.querySelector(':scope > g.md-edge-hits')
        if (!group) { group = doc.createElementNS(SVG, 'g'); group.setAttribute('class', 'md-edge-hits'); parent.append(group) }
        const hit = doc.createElementNS(SVG, 'path')
        hit.setAttribute('d', path.getAttribute('d') ?? ''); hit.setAttribute('data-id', path.getAttribute('data-id')!); hit.setAttribute('class', 'md-edge-hit')
        hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-keyshortcuts', 'Enter F2 Delete Escape')
        hit.setAttribute('aria-label', diagramsStrings.edgeName(labelOf(edge.from), labelOf(edge.to), edge.label?.text))
        group.append(hit); lineOf.set(hit, path)
      }
      if (!chart) { pendingRename = pendingFocus = pendingEdge = undefined; return }
      const renaming = nodeElement(pendingRename)
      // The new node's name field takes the keyboard: a focus remembered from the drawing it replaced is done.
      if (renaming) { pendingRename = pendingFocus = pendingEdge = undefined; renameNodeAt(renaming); return }
      const reselect = hitElement(pendingEdge); pendingEdge = undefined
      if (reselect) select(reselect)
      const focusing = focusTarget(pendingFocus)
      // Only focus that the redraw dropped comes back; it is never taken from elsewhere (the source after an undo).
      const dropped = !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host
      if (focusing) { pendingFocus = undefined; if (dropped) focusing.focus?.() }
    },
    destroy() { endDrag(); layer.remove() },
  }
}
