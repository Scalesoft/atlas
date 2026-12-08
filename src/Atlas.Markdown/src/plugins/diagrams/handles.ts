// Light direct manipulation of a diagram while its source is open (docs/diagrams-5.4-analysis.md § 4.6). A flowchart's node or
// edge is selected by a click and gets its bar (rename, shape or line, remove); points on a node's sides add a node or draw an edge
// to another one. In any other kind of diagram a double click edits a text written once in the source. Each gesture writes one
// text edit of the source through `write` (one step of the document's history); the source stays the only truth and Mermaid draws
// the result. Everything lives in the drawing's shadow root, over the SVG: showing a handle moves nothing.
import { createIconElement, type MarkdownIconName } from '../../core'
import {
  addNode, connectNodes, edgeStyle, findEdge, nodeShape, readFlowchart, removeEdge, removeNode, renameEdge, renameNode, reshapeNode, restyleEdge,
  type EdgeHead, type EdgeLine, type NodeShape,
} from './flowchart'
import { diagramsStrings } from './runtimeStrings'
import { editableText, replaceText } from './textEdits'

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
/** Glyphs the shared icons do not have: a line as the line choices draw it, a node's shape. */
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

  // The bars of the selected node and edge: its name, how it is drawn, removing it.
  const barOf = (label: string, kind: 'node' | 'edge') => {
    const bar = doc.createElement('div'); bar.className = 'bar'; bar.dataset.for = kind; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', label)
    return bar
  }
  const barButton = (label: string, glyph: Element, action: () => void) => {
    const button = doc.createElement('button'); button.type = 'button'; button.tabIndex = -1; button.title = label; button.setAttribute('aria-label', label)
    button.append(glyph); button.addEventListener('click', event => { event.stopPropagation(); action() })
    return button
  }
  const icon = (name: MarkdownIconName) => createIconElement(doc, name, 16)
  const glyph = (markup: string) => {
    const svg = doc.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16')
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.5'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round')
    svg.innerHTML = markup
    return svg
  }
  const separator = () => { const rule = doc.createElement('span'); rule.className = 'separator'; return rule }
  const pressed = <T>(choices: [T, HTMLButtonElement][], value: T | undefined) => { for (const [choice, button] of choices) button.setAttribute('aria-pressed', String(choice === value)) }

  const edgeBar = barOf(diagramsStrings.edgeBar, 'edge')
  const heads: [EdgeHead, HTMLButtonElement][] = ([['arrow', diagramsStrings.edgeHeadArrow, 'arrow-right'], ['none', diagramsStrings.edgeHeadNone, 'minus'],
    ['both', diagramsStrings.edgeHeadBoth, 'arrow-right-left']] as const).map(([head, label, name]) => [head, barButton(label, icon(name), () => restyle({ head }))])
  const lines: [EdgeLine, HTMLButtonElement][] = ([['solid', diagramsStrings.edgeLineSolid], ['dotted', diagramsStrings.edgeLineDotted],
    ['thick', diagramsStrings.edgeLineThick]] as const).map(([kind, label]) => [kind, barButton(label, glyph(lineGlyphs[kind]), () => restyle({ line: kind }))])
  const relabel = barButton(diagramsStrings.edgeRename, icon('pencil'), () => { if (selected) renameAt(selected) })
  const removeEdgeButton = barButton(diagramsStrings.edgeRemove, icon('trash-2'), () => { if (selected) removeAt(selected) })
  edgeBar.append(relabel, separator(), ...heads.map(([, button]) => button), separator(), ...lines.map(([, button]) => button), separator(), removeEdgeButton)

  const nodeBar = barOf(diagramsStrings.nodeBar, 'node')
  const shapes: [NodeShape, HTMLButtonElement][] = (Object.keys(shapeGlyphs) as NodeShape[])
    .map(shape => [shape, barButton(diagramsStrings.nodeShapes[shape], glyph(shapeGlyphs[shape]), () => reshape(shape))])
  const renameNodeButton = barButton(diagramsStrings.nodeRename, icon('pencil'), () => { if (selected) renameAt(selected) })
  const removeNodeButton = barButton(diagramsStrings.nodeRemove, icon('trash-2'), () => { if (selected) removeAt(selected) })
  nodeBar.append(renameNodeButton, separator(), ...shapes.map(([, button]) => button), separator(), removeNodeButton)
  layer.append(wire, ...ports, nodeBar, edgeBar, rename)

  let active: Element | undefined, selected: Element | undefined
  /** Each edge's wide stroke and the line Mermaid drew. */
  const lineOf = new WeakMap<Element, SVGPathElement>()
  /** After a write the new drawing renames this node, gives the focus back to this node or edge, or selects this one again. */
  let pendingRename: string | undefined, pendingFocus: string | undefined, pendingSelect: string | undefined
  let editing: { commit(text: string): string | undefined; focusAfter?: string; was: string } | undefined
  /** A sentence on the hint line until the next press (a text that cannot be edited here). */
  let noted = false
  const shown = (element: Element, on: boolean) => element.toggleAttribute('data-shown', on)
  const note = (text: string) => { host.status?.(text); noted = true }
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
  /** A node or an edge the drawing has now, by its id; '' is the drawing itself (it takes the keyboard after a text was edited). */
  const findTarget = (id: string | undefined) => {
    const drawn = id === '' ? drawing() ?? undefined : undefined
    drawn?.setAttribute('tabindex', '-1')
    return (nodeElement(id) ?? hitElement(id) ?? drawn) as (Element & { focus?: (options?: FocusOptions) => void }) | undefined
  }
  const isEdge = (element: Element) => element.matches('path.md-edge-hit')
  const idOf = (element: Element) => isEdge(element) ? element.getAttribute('data-id') ?? undefined : nodeIdOf(element)
  const labelOf = (id: string) => flowchart()?.nodes.get(id)?.label?.text ?? id
  const edgeOf = (hit: Element) => { const chart = flowchart(), id = hit.getAttribute('data-id'); return chart && id ? findEdge(chart, id) : undefined }
  /** The node or edge a press, a click or the keyboard in the drawing lands on (an edge by its wide stroke or its label). */
  const targetOf = (element: Element) => {
    const node = element.closest?.('g.node')
    if (node) return flowchart()?.nodes.has(nodeIdOf(node) ?? '') ? node : undefined
    return element.closest?.<SVGPathElement>('path.md-edge-hit')
      ?? hitElement(element.closest?.('g.edgeLabel')?.querySelector('[data-id]')?.getAttribute('data-id') ?? undefined)
  }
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
  const boxOf = (element: Element) => isEdge(element) ? edgeBox(element) : element.getBoundingClientRect()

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
  /** Selects a node or an edge: it takes the accent and its bar shows above it. */
  const select = (element: Element | undefined) => {
    if (selected === element) return
    for (const marked of [selected, selected && lineOf.get(selected)]) marked?.removeAttribute('data-selected')
    selected = undefined; shown(nodeBar, false); shown(edgeBar, false)
    const chart = element && !editing ? flowchart() : undefined, id = element && idOf(element)
    if (!element || !chart || !id) return
    let bar: HTMLElement
    if (isEdge(element)) {
      const edge = findEdge(chart, id)
      if (!edge) return
      const style = edgeStyle(edge.arrow)
      pressed(heads, style.head); pressed(lines, style.line)
      removeEdgeButton.disabled = !!edge.shared; removeEdgeButton.title = edge.shared ? diagramsStrings.edgeShared : diagramsStrings.edgeRemove
      bar = edgeBar
    } else {
      const node = chart.nodes.get(id)
      if (!node) return
      const shape = nodeShape(node), grouped = chart.edges.some(edge => edge.shared && (edge.from === id || edge.to === id))
      pressed(shapes, shape)
      for (const [, button] of shapes) { button.disabled = !!node.fixed; button.title = node.fixed ? diagramsStrings.nodeFixed : button.getAttribute('aria-label')! }
      renameNodeButton.disabled = !!node.fixed
      removeNodeButton.disabled = grouped; removeNodeButton.title = grouped ? diagramsStrings.nodeShared : diagramsStrings.nodeRemove
      bar = nodeBar
    }
    selected = element
    for (const marked of [element, lineOf.get(element)]) marked?.setAttribute('data-selected', '')
    shown(bar, true)
    track(bar, () => boxOf(element), box => {
      // Within the preview: moved in from its sides, and under its node or edge when there is no room above.
      const room = local((root.host.parentElement ?? stage).getBoundingClientRect()), half = bar.offsetWidth / 2 + 8
      const below = box.top - bar.offsetHeight - 24 < room.top
      bar.toggleAttribute('data-below', below)
      place(bar, Math.min(Math.max(box.left + box.width / 2, room.left + half), room.left + room.width - half), below ? box.top + box.height : box.top)
    })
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
  const finishRename = (save: boolean) => {
    const current = editing
    if (!current) return
    closeRename()
    const next = save && rename.value !== current.was ? current.commit(rename.value) : undefined
    // A written name comes back as a new drawing: its node or edge takes the focus once it is there (refresh).
    if (next !== undefined && next !== host.source()) { pendingFocus = current.focusAfter; host.write(next) }
    else findTarget(current.focusAfter)?.focus?.()
  }
  /** Renames a node, or names an edge (an empty name removes its label). */
  const renameAt = (element: Element) => {
    const chart = flowchart(), id = idOf(element)
    if (!chart || !id) return
    if (isEdge(element)) {
      const edge = findEdge(chart, id)
      if (edge) openRename(() => edgeBox(element), edge.label?.text ?? '', text => renameEdge(host.source(), edge.from, edge.to, edge.index, text), id)
      return
    }
    const node = chart.nodes.get(id)
    if (node) openRename(() => element.getBoundingClientRect(), node.label?.text ?? id, text => renameNode(host.source(), id, text), id)
  }
  /** Writes a change of the selected node or edge, which the new drawing selects again: the next choice is one click away. */
  const change = (next: string | undefined) => {
    if (next === undefined || next === host.source() || !selected) return
    pendingSelect = idOf(selected); host.write(next)
  }
  const restyle = (style: { line?: EdgeLine; head?: EdgeHead }) => {
    const edge = selected && isEdge(selected) ? edgeOf(selected) : undefined
    change(edge && restyleEdge(host.source(), edge.from, edge.to, edge.index, style))
  }
  const reshape = (shape: NodeShape) => {
    const id = selected && !isEdge(selected) ? idOf(selected) : undefined
    change(id && reshapeNode(host.source(), id, shape))
  }
  const removeAt = (element: Element) => {
    const id = idOf(element)
    if (!id) return
    const chart = flowchart(), edge = isEdge(element) ? edgeOf(element) : undefined
    const next = edge ? removeEdge(host.source(), edge.from, edge.to, edge.index) : isEdge(element) ? undefined : removeNode(host.source(), id)
    // A part the source joins with others (`A & B --> C`) is removed there: the hint line says so.
    if (next === undefined) { note(isEdge(element) ? diagramsStrings.edgeShared : diagramsStrings.nodeShared); return }
    if (next === host.source() || !chart) return
    // Until the new drawing comes the removed part answers no more: a second Delete would find the next edge between the same pair.
    select(undefined); if (edge) element.remove()
    // The keyboard stays in the drawing (Ctrl+Z, the next Delete): on the edge's start, or on a neighbour of the node.
    const touching = chart.edges.find(item => item.from !== item.to && (item.from === id || item.to === id))
    pendingFocus = edge?.from ?? (touching ? (touching.from === id ? touching.to : touching.from) : [...chart.nodes.keys()].find(key => key !== id))
    host.write(next)
  }
  const add = (id: string, before: boolean) => {
    if (!flowchart()?.nodes.has(id)) return
    const added = addNode(host.source(), id, diagramsStrings.newNode, before)
    pendingRename = added.id
    host.write(added.source)
  }
  /**
   * Any other kind of diagram: a double click edits a text that the source has once (a message, a note, a task, a slice). A text
   * written more than once is a name other lines refer to (a participant, a class): it is renamed in the source.
   */
  const editText = (target: Element) => {
    const text = target.closest('text, foreignObject'), was = text?.textContent?.replace(/\s+/g, ' ').trim()
    if (!text || !was) return
    if (!editableText(host.source(), was)) { note(diagramsStrings.textInSource); return }
    // Written into the source as it is then (a colleague's change meanwhile stays), its label once more, or not at all.
    openRename(() => text.getBoundingClientRect(), was, value => replaceText(host.source(), was, value), '')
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
  // A press on a node, an edge or an edge's label selects it; a press anywhere else in the drawing (not on a bar) lets it go.
  root.addEventListener('pointerdown', event => {
    if (noted) { noted = false; host.status?.(undefined) }
    if (!flowchart() || (event.target as Element).closest?.('.bar, .port')) return
    select(targetOf(event.target as Element))
  })
  // A click keeps the keyboard on what it selected (Esc, F2, Delete, Enter for its bar); an edge's label takes no focus of its own.
  root.addEventListener('click', event => {
    const target = flowchart() && targetOf(event.target as Element)
    if (target) { select(target); (target as SVGElement).focus({ preventScroll: true }) }
  })
  // A bar is a toolbar: arrows move between its buttons, Esc or Tab goes back to its node or edge (the editor's rule for component bars).
  for (const bar of [nodeBar, edgeBar]) {
    bar.addEventListener('keydown', event => {
      const buttons = [...bar.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], at = buttons.indexOf(event.target as HTMLButtonElement)
      const move = ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: buttons.length - 1 } as Record<string, number>)[event.key]
      if (move !== undefined) buttons[(move + buttons.length) % buttons.length]?.focus()
      else if (event.key === 'Escape' || event.key === 'Tab') (selected as SVGElement | undefined)?.focus()
      // The keys of the selection work in its bar too (after a click on a choice the keyboard is there).
      else if (selected && event.key === 'F2') renameAt(selected)
      else if (selected && (event.key === 'Delete' || event.key === 'Backspace')) removeAt(selected)
      else return
      event.preventDefault(); event.stopPropagation()
    })
  }
  root.addEventListener('focusin', event => {
    const target = event.target as Element
    const node = target.closest?.('g.node')
    if (node && flowchart()) setActive(node)
    // The keyboard on a node or an edge selects it and shows its bar.
    const chosen = targetOf(target)
    if (chosen && !target.closest?.('.handles')) select(chosen)
  })
  // A press anywhere outside the drawing (the dialog's header, the caption) lets the selection go, even where it takes no focus.
  const outside = (event: Event) => { if (selected && !event.composedPath().includes(root.host)) select(undefined) }
  doc.addEventListener('pointerdown', outside, true)
  // The keyboard leaving the drawing takes the node's handles with it (a pointer still over the node keeps them), and the selection
  // when it goes elsewhere (the source, the caption).
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (next && !root.contains(next)) select(undefined)
    if (!editing && !dragging && !(next && root.contains(next)) && !stage.matches(':hover')) setActive(undefined)
  })
  root.addEventListener('dblclick', event => {
    const target = event.target as Element
    if (!host.active() || target.closest('.handles')) return
    const chosen = flowchart() ? targetOf(target) : undefined
    if (chosen) { event.preventDefault(); event.stopPropagation(); renameAt(chosen) }
    else if (!flowchart()) { event.preventDefault(); event.stopPropagation(); editText(target) }
  })
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, target = event.target as Element
    if (!flowchart() || event.isComposing || target.closest?.('.handles')) return
    const chosen = targetOf(target), handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (chosen && event.key === 'F2') handle(() => renameAt(chosen))
    // Enter goes into the bar, as on a selected component of the editor; its first button renames.
    else if (chosen && event.key === 'Enter') handle(() => { select(chosen); (isEdge(chosen) ? edgeBar : nodeBar).querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus() })
    else if (chosen && !isEdge(chosen) && event.key === '+') handle(() => { const id = idOf(chosen); if (id) add(id, false) })
    else if (chosen && (event.key === 'Delete' || event.key === 'Backspace')) handle(() => removeAt(chosen))
    // Esc lets the selection go before it would close the editor.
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
      if (focused?.closest('svg[data-leaving]')) pendingFocus ??= idOf(focused)
      const chart = flowchart()
      setActive(undefined); select(undefined); for (const port of ports) shown(port, false)
      // A new drawing while a name is typed (a collaborator, the theme) keeps the field; closing the panel ends it.
      if (editing && !host.active()) closeRename()
      for (const node of drawing()?.querySelectorAll('g.node') ?? []) {
        const id = nodeIdOf(node)
        if (chart && id && chart.nodes.has(id)) {
          node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-keyshortcuts', 'Enter F2 Plus Delete Escape')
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
      // Only focus that the redraw dropped comes back; it is never taken from elsewhere (the source after an undo).
      const dropped = !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host
      if (pendingFocus === '') { pendingFocus = undefined; if (dropped) findTarget('')?.focus?.({ preventScroll: true }) }
      if (!chart) { pendingRename = pendingFocus = pendingSelect = undefined; return }
      const renaming = nodeElement(pendingRename)
      // The new node's name field takes the keyboard: a focus remembered from the drawing it replaced is done.
      if (renaming) { pendingRename = pendingFocus = pendingSelect = undefined; renameAt(renaming); return }
      const reselect = findTarget(pendingSelect); pendingSelect = undefined
      if (reselect) select(reselect)
      const focusing = findTarget(pendingFocus)
      if (focusing) { pendingFocus = undefined; if (dropped) focusing.focus?.() }
    },
    destroy() { endDrag(); doc.removeEventListener('pointerdown', outside, true); layer.remove() },
  }
}
