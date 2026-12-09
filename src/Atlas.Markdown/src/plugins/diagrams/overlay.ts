// The common ground of the handles over a diagram's drawing (docs/diagrams-5.4-analysis.md § 4.6): one layer in the drawing's shadow
// root, one name field, the bars of what is selected and their keyboard, the selection itself, and the focus kept across redraws.
// Each kind of diagram (handles.ts for flowcharts, sequenceHandles.ts for sequence diagrams) says what in its drawing can be selected
// and what that does; every gesture is one text edit of the source through the host's `write`, as typing into the source is.
import { createIconElement, type MarkdownIconName } from '../../core'
import { diagramsStrings } from './runtimeStrings'

export interface DiagramHandleHost {
  readonly root: ShadowRoot
  readonly stage: HTMLElement
  readonly doc: Document
  /** The source panel is open and the page writable. */
  active(): boolean
  /** The diagram's source as the document holds it now (a colleague's change included). */
  source(): string
  write(source: string): void
  /** A sentence about the gesture under way (the editor's hint line), or undefined when it is over. */
  status?(text: string | undefined): void
}

export type Box = { left: number; top: number; width: number; height: number }

/** What selecting a part of the drawing shows and what F2 and Delete do with it. */
export interface Selection {
  readonly bar: HTMLElement
  /** Where the bar goes: above this (screen pixels). */
  rect(): DOMRect
  /** The bar goes beside the part, at its right end, when there is room (a message, whose neighbours a bar above would cover). */
  readonly beside?: boolean
  /** Elements drawn as selected besides the part itself (an edge's line under its wide stroke). */
  readonly marks?: readonly Element[]
  rename(): void
  remove(): void
}

/** A kind of diagram the handles know. Its targets carry `data-handle` with an id that names them across redraws. */
export interface DiagramKind {
  /** The drawing is of this kind and may be edited. */
  active(): boolean
  /** The part a press, a click or the keyboard lands on. */
  targetOf(element: Element): Element | undefined
  selection(target: Element): Selection | undefined
  /** After a new drawing: prepares its parts (Tab, names); true when it opened the name field (the keyboard is there). */
  refresh(): boolean
  /** The panel closes for good (a drag under way ends). */
  destroy?(): void
}

export type Overlay = ReturnType<typeof createOverlay>

const SVG = 'http://www.w3.org/2000/svg'

export function createOverlay(host: DiagramHandleHost) {
  const { root, stage, doc } = host
  const kinds: DiagramKind[] = []
  const layer = doc.createElement('div'); layer.className = 'handles'
  const field = doc.createElement('input'); field.className = 'rename'; field.tabIndex = -1; field.setAttribute('aria-label', diagramsStrings.renameLabel)
  const wire = doc.createElementNS(SVG, 'svg'); wire.setAttribute('class', 'wire'); wire.setAttribute('aria-hidden', 'true')
  wire.innerHTML = '<defs><marker id="md-wire-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1L9,5L0,9z"/></marker></defs>'
    + '<line marker-end="url(#md-wire-head)"/>' + '<circle r="4.5"/>'.repeat(4)
  layer.append(wire, field)
  const bars: HTMLElement[] = []
  let selected: { element: Element; selection: Selection } | undefined
  let editing: { commit(text: string): string | undefined; focusAfter?: string; was: string } | undefined
  let noted = false
  /** After a write: the part the new drawing selects again, and the one that takes the keyboard back ('' is the drawing itself). */
  const pending: { select?: string; focus?: string } = {}
  /**
   * The source the drawing was made from. The source may be ahead of it (typing, a colleague, a text Mermaid cannot draw yet keeps
   * the last drawing): parts are read from this one, and a gesture finds its part again in the source as it is then.
   */
  let drawnFrom: string | undefined

  const drawing = () => stage.querySelector<SVGSVGElement>(':scope > svg:not([data-leaving])')
  const kind = () => kinds.find(item => item.active())
  const shown = (element: Element, on: boolean) => element.toggleAttribute('data-shown', on)
  const note = (text: string) => { host.status?.(text); noted = true }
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
  /** A part of the new drawing by its handle id; '' is the drawing itself, which takes the keyboard after a text was edited. */
  const find = (id: string | undefined) => {
    if (id === undefined) return undefined
    if (id === '') { const drawn = drawing(); drawn?.setAttribute('tabindex', '-1'); return drawn ?? undefined }
    return [...drawing()?.querySelectorAll('[data-handle]') ?? []].find(element => element.getAttribute('data-handle') === id)
  }
  const focusOn = (element: Element | undefined) => (element as SVGElement | undefined)?.focus?.({ preventScroll: true })

  /** Selects a part with what it shows, or lets the selection go. */
  const select = (element: Element | undefined, selection = element && !editing ? kind()?.selection(element) : undefined) => {
    if (element && selected?.element === element) return
    if (selected) for (const marked of [selected.element, ...selected.selection.marks ?? []]) marked.removeAttribute('data-selected')
    selected = undefined
    for (const bar of bars) shown(bar, false)
    if (!element || !selection) return
    selected = { element, selection }
    for (const marked of [element, ...selection.marks ?? []]) marked.setAttribute('data-selected', '')
    const { bar } = selection
    shown(bar, true)
    track(bar, () => selection.rect(), box => {
      const room = local((root.host.parentElement ?? stage).getBoundingClientRect())
      // Beside its part, right or left, when it asks for it (a message: the ones above and below stay visible): across when there is
      // room for that, else standing upright in the margin outside the drawing (a narrow diagram) or else right beside the part, its
      // middle at the part's height.
      const side = (from: Box) => from.left + from.width + 12 + bar.offsetWidth <= room.left + room.width - 8 ? 'right' as const
        : from.left - 12 - bar.offsetWidth >= room.left + 8 ? 'left' as const : undefined
      const drawn = drawing(), outside = drawn ? { ...box, ...(({ left, width }) => ({ left, width }))(local(drawn.getBoundingClientRect())) } : box
      let from = box
      bar.toggleAttribute('data-upright', false)
      let beside = selection.beside ? side(from) : undefined
      if (selection.beside && !beside) {
        bar.toggleAttribute('data-upright', true)
        beside = side(from = outside) ?? side(from = box)
        if (!beside) bar.toggleAttribute('data-upright', false)
      }
      if (beside) bar.dataset.beside = beside; else delete bar.dataset.beside
      if (beside) {
        const middle = Math.min(Math.max(box.top + box.height / 2, room.top + bar.offsetHeight / 2 + 8), room.top + room.height - bar.offsetHeight / 2 - 8)
        bar.toggleAttribute('data-below', false); place(bar, beside === 'right' ? from.left + from.width + 12 : from.left - 12, middle); return
      }
      // Otherwise above it, within the preview: moved in from its sides, and under it when there is no room above.
      const half = bar.offsetWidth / 2 + 8, below = box.top - bar.offsetHeight - 24 < room.top
      bar.toggleAttribute('data-below', below)
      place(bar, Math.min(Math.max(box.left + box.width / 2, room.left + half), room.left + room.width - half), below ? box.top + box.height : box.top)
    })
  }

  const closeRename = () => {
    editing = undefined; shown(field, false)
    if (root.activeElement === field) field.blur()
  }
  /** A field over a text: Enter or leaving it writes the new text (`commit` reads the source as it is then), Esc keeps the old one. */
  const rename = (rectOf: () => DOMRect, text: string, commit: (text: string) => string | undefined, focusAfter?: string) => {
    select(undefined)
    field.value = text; editing = { commit, focusAfter, was: text }
    shown(field, true)
    track(field, rectOf, box => {
      const width = Math.max(box.width, 120)
      field.style.width = `${width}px`
      place(field, box.left + box.width / 2 - width / 2, box.top + box.height / 2 - 14)
    })
    field.focus(); field.select()
  }
  const finishRename = (save: boolean) => {
    const current = editing
    if (!current) return
    closeRename()
    const next = save && field.value !== current.was ? current.commit(field.value) : undefined
    // A written name comes back as a new drawing: its part takes the focus once it is there (refresh).
    if (next !== undefined && next !== host.source()) { pending.focus = current.focusAfter; host.write(next) }
    else focusOn(find(current.focusAfter))
  }
  /** Writes a change of the selected part, which the new drawing selects again: the next choice is one click away. */
  const change = (next: string | undefined) => {
    if (next === undefined || next === host.source() || !selected) return
    pending.select = selected.element.getAttribute('data-handle') ?? undefined
    host.write(next)
  }

  /** A bar for the selected part: a toolbar whose arrows move between its buttons, Esc or Tab going back to the part. */
  const bar = (label: string, part: string) => {
    const element = doc.createElement('div'); element.className = 'bar'; element.dataset.for = part
    element.setAttribute('role', 'toolbar'); element.setAttribute('aria-label', label)
    element.addEventListener('keydown', event => {
      const buttons = [...element.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')], at = buttons.indexOf(event.target as HTMLButtonElement)
      // Either way round: a bar may stand upright beside its part.
      const move = ({ ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 } as Record<string, number>)[event.key]
      if (move !== undefined) buttons[(move + buttons.length) % buttons.length]?.focus()
      else if (event.key === 'Escape' || event.key === 'Tab') focusOn(selected?.element)
      // The keys of the selection work in its bar too (after a click on a choice the keyboard is there).
      else if (selected && event.key === 'F2') selected.selection.rename()
      else if (selected && (event.key === 'Delete' || event.key === 'Backspace')) selected.selection.remove()
      else return
      event.preventDefault(); event.stopPropagation()
    })
    bars.push(element); layer.append(element)
    return element
  }
  const button = (label: string, glyph: Element, action: () => void) => {
    const element = doc.createElement('button'); element.type = 'button'; element.tabIndex = -1; element.title = label; element.setAttribute('aria-label', label)
    element.append(glyph); element.addEventListener('click', event => { event.stopPropagation(); action() })
    return element
  }
  const icon = (name: MarkdownIconName) => createIconElement(doc, name, 16)
  /** A glyph the shared icons do not have (a line style, a shape). */
  const glyph = (markup: string) => {
    const svg = doc.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16')
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.5'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round')
    svg.innerHTML = markup
    return svg
  }
  const separator = () => { const rule = doc.createElement('span'); rule.className = 'separator'; return rule }
  const pressed = <T>(choices: [T, HTMLButtonElement][], value: T | undefined) => { for (const [choice, element] of choices) element.setAttribute('aria-pressed', String(choice === value)) }

  field.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finishRename(true) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishRename(false) }
  })
  field.addEventListener('blur', () => finishRename(true))
  const inHandles = (element: Element) => !!element.closest?.('.handles')
  // A press on a part selects it; a press anywhere else in the drawing (not on a handle) lets it go.
  root.addEventListener('pointerdown', event => {
    if (noted) { noted = false; host.status?.(undefined) }
    const target = event.target as Element, current = kind()
    if (current && !inHandles(target)) select(current.targetOf(target))
  })
  // A click keeps the keyboard on what it selected (Esc, F2, Delete, Enter for its bar); a label takes no focus of its own.
  /**
   * What a part asked for by the reader (a click, a double click, a key) offers; a part the source no longer has as the drawing
   * shows it (typed on beside the drawing, changed by a colleague, its new drawing still to come) offers nothing, and says why.
   */
  const offered = (target: Element) => {
    const selection = kind()?.selection(target)
    if (!selection) note(diagramsStrings.partChanged)
    return selection
  }
  root.addEventListener('click', event => {
    const target = kind()?.targetOf(event.target as Element), selection = target && offered(target)
    if (target && selection) { select(target, selection); focusOn(target) }
  })
  root.addEventListener('focusin', event => {
    const target = event.target as Element, chosen = inHandles(target) ? undefined : kind()?.targetOf(target)
    if (chosen) select(chosen)
  })
  // The keyboard going elsewhere (the source, the caption) and a press outside the drawing, even where it takes no focus, let it go.
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (next && !root.contains(next)) select(undefined)
  })
  const outside = (event: Event) => { if (selected && !event.composedPath().includes(root.host)) select(undefined) }
  doc.addEventListener('pointerdown', outside, true)
  root.addEventListener('dblclick', event => {
    const target = event.target as Element, chosen = host.active() && !inHandles(target) ? kind()?.targetOf(target) : undefined
    if (!chosen) return
    // A part of the kind is taken here, offered or not: the fallback text editing (diagramHandles.ts) leaves it alone.
    event.preventDefault(); event.stopPropagation()
    offered(chosen)?.rename()
  })
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, target = event.target as Element
    if (event.isComposing || inHandles(target) || !kind()) return
    const chosen = kind()!.targetOf(target), asked = ['F2', 'Enter', 'Delete', 'Backspace'].includes(event.key)
    const selection = chosen && (asked ? offered(chosen) : kind()!.selection(chosen))
    const handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (selection && event.key === 'F2') handle(() => selection.rename())
    // Enter goes into the bar, as on a selected component of the editor.
    else if (selection && event.key === 'Enter') handle(() => { select(chosen, selection); selection.bar.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus() })
    else if (selection && (event.key === 'Delete' || event.key === 'Backspace')) handle(() => selection.remove())
    // Esc lets the selection go before it would close the editor.
    else if (selected && event.key === 'Escape') handle(() => select(undefined))
  })

  return {
    host, layer, kinds, pending,
    drawn: () => drawnFrom ?? host.source(),
    wire: { line: wire.querySelector('line')!, points: [...wire.querySelectorAll('circle')], show: (on: boolean) => shown(wire, on) },
    drawing, local, place, track, shown, note, select, change, rename, bar, button, icon, glyph, separator, pressed, find,
    selected: () => selected?.element,
    editing: () => !!editing,
    /** After a new drawing or when the panel opens or closes. */
    refresh(source?: string) {
      if (source !== undefined) drawnFrom = source
      if (!layer.isConnected) stage.append(layer)
      // A part with the keyboard in a drawing that is leaving (an undo, a collaborator, the theme): its successor takes the focus.
      const focused = (root.activeElement as Element | null)?.closest?.('[data-handle]')
      if (focused?.closest('svg[data-leaving]')) pending.focus ??= focused.getAttribute('data-handle') ?? undefined
      select(undefined)
      // A new drawing while a name is typed (a collaborator, the theme) keeps the field; closing the panel ends it.
      if (editing && !host.active()) closeRename()
      let renaming = false
      for (const item of kinds) renaming = item.refresh() || renaming
      // A name typed for a part the new drawing no longer has (its diagram became another kind, a colleague removed it) is dropped.
      if (editing?.focusAfter && !find(editing.focusAfter)) closeRename()
      // Only focus that the redraw dropped comes back; it is never taken from elsewhere (the source after an undo).
      const dropped = !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host
      if (pending.focus === '') { pending.focus = undefined; if (dropped) focusOn(find('')) }
      if (!kind() || renaming) { pending.select = pending.focus = undefined; return }
      const reselect = find(pending.select); pending.select = undefined
      if (reselect) select(reselect)
      const focusing = find(pending.focus)
      if (focusing) { pending.focus = undefined; if (dropped) focusOn(focusing) }
    },
    destroy() { doc.removeEventListener('pointerdown', outside, true); layer.remove() },
  }
}
