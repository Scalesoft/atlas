// Light direct manipulation of a flowchart while its source is open (docs/diagrams-5.4-analysis.md § 4.6): rename a node
// or an edge, add a following node, connect two nodes. Each gesture writes one text edit of the source through `write`
// (one step of the document's history); the source stays the only truth and Mermaid draws the result.
// Everything lives in the drawing's shadow root, over the SVG: showing a handle moves nothing.
import { addNode, connectNodes, findEdge, readFlowchart, renameEdge, renameNode } from './flowchart'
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

const nodeIdOf = (node: Element) => node.getAttribute('data-id') ?? node.id.match(/flowchart-(.+)-\d+$/)?.[1]

export function attachFlowchartHandles(host: FlowchartHandleHost): { refresh(): void; destroy(): void } {
  const { root, stage, doc } = host
  const layer = doc.createElement('div'); layer.className = 'handles'
  const add = doc.createElement('button'); add.type = 'button'; add.className = 'add'; add.textContent = '+'; add.tabIndex = -1
  add.title = diagramsStrings.addNode; add.setAttribute('aria-label', diagramsStrings.addNode)
  const grip = doc.createElement('button'); grip.type = 'button'; grip.className = 'grip'; grip.tabIndex = -1
  grip.title = diagramsStrings.connectHint; grip.setAttribute('aria-label', diagramsStrings.connectLabel)
  const rename = doc.createElement('input'); rename.className = 'rename'; rename.tabIndex = -1; rename.setAttribute('aria-label', diagramsStrings.renameLabel)
  const wire = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); wire.setAttribute('class', 'wire'); wire.setAttribute('aria-hidden', 'true')
  const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line'); wire.append(line)
  layer.append(wire, add, grip, rename)
  let active: Element | undefined, pendingRename: string | undefined, pendingFocus: string | undefined
  let editing: { commit(text: string): string | undefined; focusAfter?: string; was: string } | undefined
  const shown = (element: Element, on: boolean) => element.toggleAttribute('data-shown', on)
  const drawing = () => stage.querySelector<SVGSVGElement>(':scope > svg:not([data-leaving])')
  const flowchart = () => host.active() ? readFlowchart(host.source()) : undefined
  // The stage may sit under a board's zoom: screen pixels become the stage's own.
  const local = (rect: DOMRect) => {
    const box = stage.getBoundingClientRect(), scale = stage.offsetWidth ? box.width / stage.offsetWidth || 1 : 1
    return { left: (rect.left - box.left) / scale, top: (rect.top - box.top) / scale, width: rect.width / scale, height: rect.height / scale }
  }
  const place = (element: HTMLElement, x: number, y: number) => { element.style.left = `${x}px`; element.style.top = `${y}px` }
  const nodeElement = (id: string | undefined) => id === undefined ? undefined
    : [...drawing()?.querySelectorAll('g.node') ?? []].find(node => nodeIdOf(node) === id)
  const setActive = (node: Element | undefined) => {
    if (active === node) return
    active?.removeAttribute('data-active'); active = node
    if (!node || editing) { shown(add, false); shown(grip, false); return }
    node.setAttribute('data-active', '')
    const box = local(node.getBoundingClientRect())
    // Touching the node's edge (their radius is 12 px): the pointer reaches them without crossing bare drawing, which would hide them.
    place(add, box.left + box.width + 12, box.top + box.height / 2)
    place(grip, box.left + box.width / 2, box.top + box.height + 12)
    shown(add, true); shown(grip, true)
  }
  const closeRename = () => {
    editing = undefined; shown(rename, false)
    if (root.activeElement === rename) rename.blur()
  }
  /** An input over the label: Enter or leaving it writes the new text, Esc keeps the old one. */
  const openRename = (target: Element, text: string, commit: (text: string) => string | undefined, focusAfter?: string) => {
    setActive(undefined)
    const box = local(target.getBoundingClientRect())
    const width = Math.max(box.width, 120)
    rename.style.width = `${width}px`
    place(rename, box.left + box.width / 2 - width / 2, box.top + box.height / 2 - 14)
    rename.value = text; editing = { commit, focusAfter, was: text }
    shown(rename, true); rename.focus(); rename.select()
  }
  const finishRename = (save: boolean) => {
    const current = editing
    if (!current) return
    closeRename()
    const next = save && rename.value !== current.was ? current.commit(rename.value) : undefined
    // A written name comes back as a new drawing: its node takes the focus once it is there (refresh).
    if (next !== undefined && next !== host.source()) { pendingFocus = current.focusAfter; host.write(next) }
    else (nodeElement(current.focusAfter) as SVGElement | undefined)?.focus()
  }
  const renameNodeAt = (node: Element) => {
    const id = nodeIdOf(node), chart = flowchart()
    if (!id || !chart?.nodes.has(id)) return
    const label = chart.nodes.get(id)!.label?.text ?? id
    openRename(node, label, text => renameNode(host.source(), id, text), id)
  }
  const renameEdgeAt = (label: Element) => {
    const id = label.querySelector('[data-id]')?.getAttribute('data-id') ?? label.getAttribute('data-id')
    const chart = flowchart()
    const edge = id && chart ? findEdge(chart, id) : undefined
    if (!edge) return
    openRename(label, edge.label?.text ?? '', text => renameEdge(host.source(), edge.from, edge.to, edge.index, text))
  }
  const addAfter = (node: Element) => {
    const id = nodeIdOf(node)
    if (!id || !flowchart()?.nodes.has(id)) return
    const added = addNode(host.source(), id, diagramsStrings.newNode)
    pendingRename = added.id
    host.write(added.source)
  }

  rename.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finishRename(true) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishRename(false) }
  })
  rename.addEventListener('blur', () => finishRename(true))
  add.addEventListener('click', event => { event.stopPropagation(); if (active) addAfter(active) })
  root.addEventListener('pointerover', event => {
    if (!flowchart() || editing || dragging) return
    const node = (event.target as Element).closest?.('g.node')
    if (node) setActive(node)
    else if (!(event.target as Element).closest?.('.handles')) setActive(undefined)
  })
  stage.addEventListener('pointerleave', () => { if (!dragging) setActive(undefined) })
  root.addEventListener('focusin', event => {
    const node = (event.target as Element).closest?.('g.node')
    if (node && flowchart()) setActive(node)
  })
  // The keyboard leaving the drawing takes the node's handles with it (a pointer still over the node keeps them).
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (!editing && !dragging && !(next && root.contains(next)) && !stage.matches(':hover')) setActive(undefined)
  })
  root.addEventListener('dblclick', event => {
    if (!flowchart()) return
    const target = event.target as Element
    const node = target.closest('g.node'), label = target.closest('g.edgeLabel')
    if (!node && !label) return
    event.preventDefault(); event.stopPropagation()
    if (node) renameNodeAt(node); else renameEdgeAt(label!)
  })
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent
    const node = (event.target as Element).closest?.('g.node')
    if (!node || !flowchart() || event.isComposing) return
    if (event.key === 'Enter' || event.key === 'F2') { event.preventDefault(); event.stopPropagation(); renameNodeAt(node) }
    else if (event.key === '+') { event.preventDefault(); event.stopPropagation(); addAfter(node) }
  })

  // Connecting: drag from the grip onto another node. While it lasts every node it may end on is marked (a dashed accent outline), the
  // one under the pointer lights up and takes the line's end, the rest of the drawing steps back, and the hint line says what a release does.
  let dragging: { from: string; pointer: number; target?: Element } | undefined
  const labelOf = (id: string) => flowchart()?.nodes.get(id)?.label?.text ?? id
  const candidates = () => [...drawing()?.querySelectorAll('g.node') ?? []]
  const target = (node: Element | undefined) => {
    if (!dragging || dragging.target === node) return
    dragging.target?.removeAttribute('data-drop-target'); dragging.target = node
    node?.setAttribute('data-drop-target', '')
    host.status?.(node ? diagramsStrings.connectTo(labelOf(dragging.from), labelOf(nodeIdOf(node)!)) : diagramsStrings.connectDragging)
  }
  const endDrag = () => {
    if (!dragging) return
    if (grip.hasPointerCapture(dragging.pointer)) grip.releasePointerCapture(dragging.pointer)
    dragging = undefined; shown(wire, false)
    stage.removeAttribute('data-connecting')
    for (const node of candidates()) { node.removeAttribute('data-drop'); node.removeAttribute('data-drop-target') }
    host.status?.(undefined)
    doc.removeEventListener('keydown', cancel, true)
  }
  // Esc ends the drag wherever the keyboard is (the grip takes no focus), before it would close the dialog.
  const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape' && dragging) { event.preventDefault(); event.stopPropagation(); endDrag() } }
  grip.addEventListener('pointerdown', event => {
    const from = active && nodeIdOf(active)
    if (!from || event.button !== 0) return
    event.preventDefault(); event.stopPropagation()
    dragging = { from, pointer: event.pointerId }
    grip.setPointerCapture(event.pointerId)
    const chart = flowchart()
    for (const node of candidates()) { const id = nodeIdOf(node); if (id && id !== from && chart?.nodes.has(id)) node.setAttribute('data-drop', '') }
    stage.setAttribute('data-connecting', ''); shown(add, false)
    host.status?.(diagramsStrings.connectDragging)
    doc.addEventListener('keydown', cancel, true)
    const start = local(grip.getBoundingClientRect())
    line.setAttribute('x1', String(start.left + start.width / 2)); line.setAttribute('y1', String(start.top + start.height / 2))
    line.setAttribute('x2', line.getAttribute('x1')!); line.setAttribute('y2', line.getAttribute('y1')!)
    shown(wire, true)
  })
  grip.addEventListener('pointermove', event => {
    if (!dragging) return
    const over = (root.elementFromPoint?.(event.clientX, event.clientY) ?? null)?.closest('g.node[data-drop]') ?? undefined
    target(over)
    // Over a node the line ends at its middle: the connection it will make, not where the pointer happens to be.
    const end = over ? local(over.getBoundingClientRect()) : undefined
    const at = end ? { left: end.left + end.width / 2, top: end.top + end.height / 2 } : local(new DOMRect(event.clientX, event.clientY, 0, 0))
    line.setAttribute('x2', String(at.left)); line.setAttribute('y2', String(at.top))
  })
  grip.addEventListener('pointerup', event => {
    const from = dragging?.from
    const dropped = dragging?.target ?? (root.elementFromPoint?.(event.clientX, event.clientY) ?? null)?.closest('g.node[data-drop]')
    endDrag()
    const to = dropped && nodeIdOf(dropped)
    if (from && to && to !== from && flowchart()?.nodes.has(to)) host.write(connectNodes(host.source(), from, to))
  })
  grip.addEventListener('pointercancel', endDrag)

  return {
    /** After a new drawing or when the panel opens or closes: nodes become reachable by Tab, a node just added opens its name. */
    refresh() {
      if (!layer.isConnected) stage.append(layer)
      // A node with the keyboard in a drawing that is leaving (an undo, a collaborator, the theme): its successor takes the focus.
      const focused = (root.activeElement as Element | null)?.closest?.('g.node')
      if (focused?.closest('svg[data-leaving]')) pendingFocus ??= nodeIdOf(focused)
      const chart = flowchart()
      active = undefined; shown(add, false); shown(grip, false)
      // A new drawing while a name is typed (a collaborator, the theme) keeps the field; closing the panel ends it.
      if (editing && !host.active()) closeRename()
      for (const node of drawing()?.querySelectorAll('g.node') ?? []) {
        const id = nodeIdOf(node)
        if (chart && id && chart.nodes.has(id)) {
          node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-keyshortcuts', 'Enter F2 Plus')
          node.setAttribute('aria-label', diagramsStrings.nodeLabel(chart.nodes.get(id)!.label?.text ?? id))
        } else { node.removeAttribute('tabindex'); node.removeAttribute('role'); node.removeAttribute('aria-keyshortcuts') }
      }
      if (!chart) { pendingRename = pendingFocus = undefined; return }
      const renaming = nodeElement(pendingRename)
      // The new node's name field takes the keyboard: a focus remembered from the drawing it replaced is done.
      if (renaming) { pendingRename = pendingFocus = undefined; renameNodeAt(renaming); return }
      const focusing = nodeElement(pendingFocus) as (Element & { focus?: () => void }) | undefined
      // Only focus that the redraw dropped comes back; it is never taken from elsewhere (the source after an undo).
      const dropped = !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host
      if (focusing) { pendingFocus = undefined; if (dropped) focusing.focus?.() }
    },
    destroy() { endDrag(); layer.remove() },
  }
}
