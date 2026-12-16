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
  /**
   * The part of the page the drawing is seen in (screen pixels): the editor's preview as it is scrolled. By default the drawing's parent,
   * which scrolls away with a drawing wider or taller than the preview.
   */
  room?(): DOMRect
  /** What a bar must not stand over (screen pixels): the preview's zoom control in its corner. */
  reserved?(): readonly DOMRect[]
}

export type Box = { left: number; top: number; width: number; height: number }
export type Point = { x: number; y: number }

/** Something a dragged line or a picked choice may end on: `mark` takes the drop outline, `focus` (else `mark`) the keyboard. */
export interface Candidate { key: string; mark: Element; focus?: Element; /** What a screen reader hears when the choice is on it and it has no name of its own. */ name?: string }
/** A gesture that ends a line on a candidate: dragged (`gesture.drag`) or chosen with the keyboard (`gesture.pick`). */
export interface GestureSpec {
  candidates(): Candidate[]
  /** The candidate under the pointer; by default the one whose mark the pointer is over. */
  under?(event: PointerEvent, all: Candidate[]): string | undefined
  /** Draws the wire (`overlay.wire`) for the pointer. */
  wire?(event: PointerEvent, over: string | undefined): void
  /** The hint line while the pointer is over `over` (or over none). */
  say(over: string | undefined): string
  /** Released on a candidate (or on none: free space), or chosen with the keyboard (no event). */
  drop(over: string | undefined, event?: PointerEvent): void
}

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
  /** The two ends of the part (screen pixels): they get a grip each, which moves that end to another part. */
  ends?(): [Point, Point]
  /** Which ends something else could take (every one when absent): only those get a grip. */
  movable?: { from: boolean; to: boolean }
  /** A grip is pressed (`press`) or the bar asks for the end to be chosen with the keyboard (no event). */
  reconnect?(end: 'from' | 'to', press?: PointerEvent): void
}

/** A kind of diagram the handles know. Its targets carry `data-handle` with an id that names them across redraws. */
export interface DiagramKind {
  /** The drawing is of this kind and may be edited. */
  active(): boolean
  /** The part a press, a click or the keyboard lands on. */
  targetOf(element: Element): Element | undefined
  selection(target: Element): Selection | undefined
  /** A part of the drawing that left and one of the new drawing are the same part (not only the same place in the order of the parts). */
  same?(before: Element, after: Element): boolean
  /**
   * A text of its diagram that is no part of it (a subgraph title, a note of a sequence diagram) is left to the source: nothing is edited there.
   * A kind that does not say it has such a text edited in place when the source has it once as a label, as in a diagram without handles.
   */
  leavesTexts?(): boolean
  /** After a new drawing: prepares its parts (Tab, names); true when it opened the name field (the keyboard is there). */
  refresh(): boolean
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
  // A hidden handle waits at the origin once its fade is over: left where a larger drawing had a part (before a zoom or a smaller new
  // drawing), it would stretch a preview that scrolls.
  const park = (handle: HTMLElement) => { handle.style.left = handle.style.top = '0px' }
  layer.addEventListener('transitionend', event => { const handle = event.target as HTMLElement; if (handle.parentElement === layer && !handle.hasAttribute('data-shown')) park(handle) })
  // The ends of a selected edge or message: pressed and dragged onto another node or participant, they move that end there.
  const grips = (['from', 'to'] as const).map(end => {
    const grip = doc.createElement('button'); grip.type = 'button'; grip.className = 'grip'; grip.tabIndex = -1; grip.dataset.end = end
    const label = end === 'from' ? diagramsStrings.gripFrom : diagramsStrings.gripTo
    grip.title = label; grip.setAttribute('aria-label', label)
    grip.addEventListener('pointerdown', event => { if (event.button === 0) selected?.selection.reconnect?.(end, event) })
    layer.append(grip)
    return grip
  })
  const bars: HTMLElement[] = []
  /** A room narrower than this (a phone's preview) has its bars in one scrolling row. */
  const NARROW = 480
  let selected: { element: Element; selection: Selection } | undefined
  let editing: { commit(text: string): string | undefined; focusAfter?: string; was: string; alive?: () => boolean } | undefined
  let noted = false
  /** After a write: the part the new drawing selects again, and the one that takes the keyboard back ('' is the drawing itself). */
  const pending: { select?: string; focus?: string; /** The part the keyboard was on when it is the focus's successor that is wanted. */ from?: Element } = {}
  /**
   * The source the drawing was made from. The source may be ahead of it (typing, a colleague, a text Mermaid cannot draw yet keeps
   * the last drawing): parts are read from this one, and a gesture finds its part again in the source as it is then.
   */
  let drawnFrom: string | undefined

  // The stage's own children, not a search of the whole drawing (`:scope > svg` looks through every element of it): asked on every move.
  const drawing = () => [...stage.children].find((child): child is SVGSVGElement => child.localName === 'svg' && !child.hasAttribute('data-leaving')) ?? null
  const kind = () => kinds.find(item => item.active())
  const shown = (element: Element, on: boolean) => element.toggleAttribute('data-shown', on)
  const note = (text: string) => { host.status?.(text); noted = true }
  /** Where bars may go and a drop counts as in the drawing's room (screen pixels). */
  const room = () => host.room?.() ?? (root.host.parentElement ?? stage).getBoundingClientRect()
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
    for (const grip of grips) shown(grip, false)
    if (!element || !selection) return
    selected = { element, selection }
    for (const marked of [element, ...selection.marks ?? []]) marked.setAttribute('data-selected', '')
    const { bar } = selection
    shown(bar, true)
    selection.ends?.() && grips.forEach((grip, index) => {
      // An end that nothing can take (a chain, a joined line, a composite) has no grip: a drag there would only be refused at its end.
      if (selection.movable?.[grip.dataset.end as 'from' | 'to'] === false) return
      shown(grip, true)
      track(grip, () => { const at = selection.ends!()[index]!; return new DOMRect(at.x, at.y, 0, 0) }, box => place(grip, box.left, box.top))
    })
    track(bar, () => selection.rect(), box => {
      const area = local(room())
      // A bar that is wide (a relation's has thirteen choices) wraps into rows instead of being cut off; in a room of a phone's width it is
      // one row that scrolls inside it, as a board's selection toolbar is. Its own padding and border count in its width.
      bar.toggleAttribute('data-scroll', area.width < NARROW)
      bar.style.maxWidth = `${Math.max(0, Math.min(area.width - 16, 380))}px`
      const drawn = drawing(), outside = drawn ? { ...box, ...(({ left, width }) => ({ left, width }))(local(drawn.getBoundingClientRect())) } : box
      // The room of the grips (a bar over one would take the press meant for it) and what the host reserves.
      const ends = [...(selection.ends?.() ?? []).filter((_, index) => selection.movable?.[grips[index]!.dataset.end as 'from' | 'to'] !== false).map(point => local(new DOMRect(point.x - 15, point.y - 15, 30, 30))),
        ...(host.reserved?.() ?? []).map(local)]
      type Spot = { x: number; y: number; side?: 'right' | 'left'; upright: boolean; below?: boolean }
      const measure = (upright: boolean) => { bar.toggleAttribute('data-upright', upright); return { w: bar.offsetWidth, h: bar.offsetHeight } }
      /** The bar box at (left, top) is within the preview and over no grip. */
      const clear = (left: number, top: number, w: number, h: number) => left >= area.left + 8 && left + w <= area.left + area.width - 8
        && top >= area.top + 8 && top + h <= area.top + area.height - 8 && !ends.some(end => left < end.left + end.width && left + w > end.left && top < end.top + end.height && top + h > end.top)
      // Beside a part, right or left (across when there is room for that, else upright): its middle at the part's height.
      const beside = (from: Box, upright: boolean, side: 'right' | 'left'): Spot | undefined => {
        const { w, h } = measure(upright), left = side === 'right' ? from.left + from.width + 12 : from.left - 12 - w
        const y = Math.min(Math.max(box.top + box.height / 2, area.top + h / 2 + 8), area.top + area.height - h / 2 - 8)
        return clear(left, y - h / 2, w, h) ? { x: side === 'right' ? left : left + w, y, side, upright } : undefined
      }
      // Above it (under it when there is no room above), moved in from the sides of the preview.
      const across = (below: boolean, forced = false): Spot | undefined => {
        const { w, h } = measure(false), gap = bar.dataset.for === 'node' ? 20 : 10, half = w / 2 + 8
        const x = Math.min(Math.max(box.left + box.width / 2, area.left + half), area.left + area.width - half), y = below ? box.top + box.height : box.top
        return forced || clear(x - w / 2, below ? y + gap : y - gap - h, w, h) ? { x, y, upright: false, below } : undefined
      }
      // A part that asks for it (a message: the ones above and below stay visible) has its bar beside it, a line's goes above or below.
      const tries = selection.beside
        ? [() => beside(box, false, 'right'), () => beside(box, false, 'left'), () => beside(outside, true, 'right'), () => beside(outside, true, 'left'), () => beside(box, true, 'right'), () => beside(box, true, 'left'), () => across(false), () => across(true)]
        : [() => across(false), () => across(true), () => beside(box, false, 'right'), () => beside(box, false, 'left'), () => beside(outside, true, 'right'), () => beside(outside, true, 'left'), () => beside(box, true, 'right'), () => beside(box, true, 'left')]
      let spot: Spot | undefined
      for (const attempt of tries) if ((spot = attempt())) break
      spot ??= across(box.top - bar.offsetHeight - 24 < area.top, true)!
      bar.toggleAttribute('data-upright', spot.upright); bar.setAttribute('aria-orientation', spot.upright ? 'vertical' : 'horizontal')
      if (spot.side) bar.dataset.beside = spot.side; else delete bar.dataset.beside
      bar.toggleAttribute('data-below', !!spot.below)
      place(bar, spot.x, spot.y)
    })
  }

  const closeRename = () => {
    editing = undefined; shown(field, false)
    if (root.activeElement === field) field.blur()
  }
  /** A field over a text: Enter or leaving it writes the new text (`commit` reads the source as it is then), Esc keeps the old one. */
  const rename = (rectOf: () => DOMRect, text: string, commit: (text: string) => string | undefined, focusAfter?: string, alive?: () => boolean) => {
    select(undefined)
    field.value = text; editing = { commit, focusAfter, was: text, alive }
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
  const change = (next: string | undefined, handle = selected?.element.getAttribute('data-handle') ?? undefined) => {
    if (next === undefined || next === host.source() || handle === undefined) return
    // The change is the part's own, so what the keyboard was on (the part, or a bar's button) comes back to it, not to a part of that place that
    // `same` says is another (an edge whose end was just moved).
    pending.select = handle; pending.focus ??= handle
    host.write(next)
  }

  // A line dragged from a point or an end (`drag`), or an end chosen with the keyboard (`pick`), onto a candidate: while it lasts every
  // candidate is outlined, the one under the pointer lights up, the hint line says what a release does, the rest of the drawing steps
  // back, Esc ends it. Nothing is selected by pointer or focus meanwhile (the candidates take the focus in a pick).
  let endGesture: (() => void) | undefined, renewGesture: (() => void) | undefined, picking = false
  /**
   * The gesture's candidates by their mark (the first one a mark belongs to) and by their key, found once when it begins, and the marks
   * lit as the target now: a move changes only what it changes, however many candidates there are.
   */
  let lookup: { at: Map<Element, number>; marks: Map<string, Element[]>; lit: readonly Element[] } | undefined
  /**
   * While a line is dragged the stage is quiet (drawing.css): a candidate's outline eases in and out only where it can be seen (in view as
   * the drag began, the target under the pointer, the part that was selected); the others, out of sight, change at once instead of each
   * starting a transition of its own (hundreds on a large drawing). And what waits for the dragged line to be let go.
   */
  const eased = new Set<Element>(), waiting: (() => void)[] = []
  let dragOrigin: Element | undefined
  const ease = (mark: Element) => { if (!eased.has(mark)) { mark.setAttribute('data-drop-eased', ''); eased.add(mark) } }
  const arm = (spec: GestureSpec, origin?: HTMLElement, was?: Element) => {
    const all = spec.candidates(), at = new Map<Element, number>(), marks = new Map<string, Element[]>()
    // What is in view, read before anything changes (one layout for all of them).
    const view = doc.defaultView, seen = room()
    const left = Math.max(seen.left, 0), top = Math.max(seen.top, 0), right = Math.min(seen.right, view?.innerWidth ?? Infinity), bottom = Math.min(seen.bottom, view?.innerHeight ?? Infinity)
    const inView = all.map(({ mark }) => { const box = mark.getBoundingClientRect(); return box.right >= left && box.left <= right && box.bottom >= top && box.top <= bottom })
    stage.setAttribute('data-quiet', '')
    // A new drawing over the same parts (a refresh without one) arms again: the target lit before is lit no more.
    for (const mark of lookup?.lit ?? []) mark.removeAttribute('data-drop-target')
    all.forEach((item, position) => {
      item.mark.setAttribute('data-drop', '')
      if (inView[position]) ease(item.mark)
      if (!at.has(item.mark)) at.set(item.mark, position)
      const same = marks.get(item.key)
      if (same) same.push(item.mark); else marks.set(item.key, [item.mark])
    })
    if (was) ease(was)
    lookup = { at, marks, lit: [] }
    stage.setAttribute('data-connecting', '')
    if (origin) {
      for (const child of layer.children) shown(child, child === origin)
      origin.toggleAttribute('data-origin', true)
    }
    return all
  }
  const disarm = (all: Candidate[], origin?: HTMLElement) => {
    for (const item of all) { item.mark.removeAttribute('data-drop'); item.mark.removeAttribute('data-drop-target') }
    stage.removeAttribute('data-connecting'); origin?.removeAttribute('data-origin')
    // The outlines leave as they came, while the stage is still quiet (its style taken now); then it is no longer.
    void doc.defaultView?.getComputedStyle(stage).opacity
    stage.removeAttribute('data-quiet'); for (const mark of eased) mark.removeAttribute('data-drop-eased'); eased.clear()
    wire.removeAttribute('data-shown'); host.status?.(undefined)
    endGesture = renewGesture = dragOrigin = undefined; picking = false; lookup = undefined
    for (const release of waiting.splice(0)) release()
  }
  const hover = (spec: GestureSpec, key: string | undefined) => {
    const now = lookup!, next = key === undefined ? [] : now.marks.get(key) ?? []
    for (const mark of now.lit) if (!next.includes(mark)) mark.removeAttribute('data-drop-target')
    for (const mark of next) { mark.toggleAttribute('data-drop-target', true); ease(mark) }
    now.lit = next
    host.status?.(spec.say(key))
  }
  const gesture = {
    get active() { return !!endGesture },
    /** Settles once no line is being dragged (at once when none is; a choice made with the keyboard does not hold it). */
    released: () => {
      // A drag whose origin has left the page (the stage emptied under it) gets no release any more: it ends here.
      if (dragOrigin && !dragOrigin.isConnected) endGesture?.()
      return endGesture && !picking ? new Promise<void>(release => waiting.push(release)) : Promise.resolve()
    },
    drag(down: PointerEvent, spec: GestureSpec, click?: () => void) {
      endGesture?.()
      const origin = down.currentTarget as HTMLElement, was = selected?.element
      down.preventDefault(); down.stopPropagation()
      // A press on a point or a grip is work in the drawing: the keyboard comes to it from elsewhere (the source), as a click on a part
      // brings it there, so what the gesture opens (the name of a part it adds) takes it.
      if (!root.activeElement) focusOn(find(''))
      origin.setPointerCapture?.(down.pointerId)
      dragOrigin = origin
      let all: Candidate[] | undefined
      const under = (event: PointerEvent) => {
        if (spec.under) return spec.under(event, all!)
        // The first candidate whose mark holds the element on top: found from that element up, not by asking every candidate.
        let found: number | undefined
        for (let node: Node | null = root.elementFromPoint?.(event.clientX, event.clientY) ?? null; node; node = node.parentNode) {
          const at = lookup?.at.get(node as Element)
          if (at !== undefined && (found === undefined || at < found)) found = at
        }
        return found === undefined ? undefined : all![found]!.key
      }
      const move = (event: PointerEvent) => {
        // A press that moves less than a few pixels stays a click.
        if (!all) {
          if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 4) return
          select(undefined); all = arm(spec, origin, was); shown(wire, true)
        }
        const over = under(event)
        // The wire reads the drawing before anything is changed: read after a change, every read laid the page out again.
        spec.wire?.(event, over); hover(spec, over)
      }
      const up = (event: PointerEvent) => {
        const moved = all, over = moved && under(event)
        end()
        if (!moved) click?.(); else spec.drop(over, event)
      }
      const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end() } }
      const end = () => {
        origin.removeEventListener('pointermove', move as EventListener); origin.removeEventListener('pointerup', up as EventListener); origin.removeEventListener('pointercancel', end)
        origin.removeEventListener('lostpointercapture', end); doc.removeEventListener('keydown', escape, true)
        if (origin.hasPointerCapture?.(down.pointerId)) origin.releasePointerCapture(down.pointerId)
        disarm(all ?? [], origin)
        // What was selected when the line was taken up (the edge whose end it is) stays so when nothing came of it.
        if (all && was?.isConnected) select(was)
      }
      origin.addEventListener('pointermove', move as EventListener); origin.addEventListener('pointerup', up as EventListener); origin.addEventListener('pointercancel', end)
      // The pointer let go of the origin some other way (the origin left the page): the drag is over, as on a cancel.
      origin.addEventListener('lostpointercapture', end); doc.addEventListener('keydown', escape, true)
      endGesture = end
      // A new drawing comes while the line is dragged (a colleague's edit): its nodes are the candidates now; the line goes on.
      renewGesture = () => { if (all) { all = arm(spec, origin); shown(wire, true); hover(spec, undefined) } }
    },
    pick(spec: GestureSpec, first?: string) {
      endGesture?.()
      const all = arm(spec), added: HTMLElement[] = [], named: HTMLElement[] = []
      let at = first === undefined ? -1 : all.findIndex(item => item.key === first)
      const go = (to: number) => {
        at = (to + all.length) % all.length
        const item = all[at]!, target = (item.focus ?? item.mark) as HTMLElement
        hover(spec, item.key)
        if (!target.hasAttribute('tabindex')) { target.setAttribute('tabindex', '-1'); added.push(target) }
        if (!target.hasAttribute('aria-label') && item.name) { target.setAttribute('aria-label', item.name); named.push(target) }
        focusOn(target)
      }
      const choose = (index: number) => { const key = all[index]!.key; end(); focusOn(selected?.element); spec.drop(key) }
      const keys = (event: KeyboardEvent) => {
        if (event.isComposing) return
        // Keys in another field (the source) are its own: the choice is given up.
        if (!event.composedPath().includes(root.host)) { end(); return }
        if (event.key === 'Escape') { end(); focusOn(selected?.element) }
        else if (all.length && (event.key === 'Enter' || event.key === ' ')) choose(at)
        else if (all.length && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Tab'].includes(event.key)) go(at + (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey) ? -1 : 1))
        else return
        event.preventDefault(); event.stopPropagation()
      }
      const click = (event: MouseEvent) => {
        const path = event.composedPath(), index = all.findIndex(item => path.includes(item.mark))
        if (index >= 0) { event.preventDefault(); event.stopImmediatePropagation(); choose(index) } else end()
      }
      const end = () => {
        doc.removeEventListener('keydown', keys, true); root.removeEventListener('click', click as EventListener, true)
        for (const element of added) element.removeAttribute('tabindex')
        for (const element of named) element.removeAttribute('aria-label')
        disarm(all)
      }
      doc.addEventListener('keydown', keys, true); root.addEventListener('click', click as EventListener, true)
      endGesture = end; picking = true
      if (all.length) go(at < 0 ? 0 : at); else host.status?.(spec.say(undefined))
    },
  }

  /** A bar for the selected part: a toolbar whose arrows move between its buttons, Esc or Tab going back to the part. */
  const bar = (label: string, part: string) => {
    const element = doc.createElement('div'); element.className = 'bar'; element.dataset.for = part
    element.setAttribute('role', 'toolbar'); element.setAttribute('aria-label', label)
    element.addEventListener('keydown', event => {
      const buttons = [...element.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([hidden])')], at = buttons.indexOf(event.target as HTMLButtonElement)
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
  /** The two choices that start moving an end of a line or a message with the keyboard (the grips' own labels): a ring on a line, a head on one. */
  const endButtons = (pick: (end: 'from' | 'to') => void) => ({
    from: button(diagramsStrings.gripFrom, glyph('<circle cx="3.5" cy="8" r="2.2"/><path d="M6 8h8"/>'), () => pick('from')),
    to: button(diagramsStrings.gripTo, glyph('<path d="M2 8h8"/><path d="M10 4.5 14.5 8 10 11.5z" fill="currentColor"/>'), () => pick('to')),
  })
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
    if (endGesture) return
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
    if (endGesture) return
    const target = kind()?.targetOf(event.target as Element), selection = target && offered(target)
    if (target && selection) { select(target, selection); focusOn(target) }
  })
  root.addEventListener('focusin', event => {
    if (endGesture) return
    const target = event.target as Element, chosen = inHandles(target) ? undefined : kind()?.targetOf(target)
    if (chosen) select(chosen)
  })
  // The keyboard going elsewhere (the source, the caption) and a press outside the drawing, even where it takes no focus, let it go.
  root.addEventListener('focusout', event => {
    const next = (event as FocusEvent).relatedTarget as Node | null
    if (next && !root.contains(next)) select(undefined)
  })
  const outside = (event: Event) => {
    if (event.composedPath().includes(root.host)) return
    endGesture?.(); select(undefined)
  }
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
    // While a target is dragged to or chosen, the keys are the gesture's (Esc, Enter, Tab): Delete or F2 on the one the keyboard is on act on nothing.
    if (event.isComposing || inHandles(target) || !kind() || endGesture) return
    const chosen = kind()!.targetOf(target), asked = ['F2', 'Enter', 'Delete', 'Backspace'].includes(event.key)
    const selection = chosen && (asked ? offered(chosen) : kind()!.selection(chosen))
    const handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (selection && event.key === 'F2') handle(() => selection.rename())
    // Enter goes into the bar, as on a selected component of the editor.
    else if (selection && event.key === 'Enter') handle(() => { select(chosen, selection); selection.bar.querySelector<HTMLButtonElement>('button:not(:disabled):not([hidden])')?.focus() })
    else if (selection && (event.key === 'Delete' || event.key === 'Backspace')) handle(() => selection.remove())
    // Esc lets the selection go before it would close the editor.
    else if (selected && event.key === 'Escape') handle(() => select(undefined))
  })

  return {
    host, layer, kinds, pending,
    drawn: () => drawnFrom ?? host.source(),
    wire: { line: wire.querySelector('line')!, points: [...wire.querySelectorAll('circle')], show: (on: boolean) => shown(wire, on) },
    gesture, drawing, local, place, track, shown, note, select, change, rename, bar, button, icon, glyph, endButtons, separator, pressed, find, room,
    selected: () => selected?.element,
    editing: () => !!editing,
    /** The keyboard is in the drawing or nowhere: not in the source or a field of the page. */
    keyboardFree: () => !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host,
    /** After a new drawing or when the panel opens or closes. */
    refresh(source?: string) {
      // A new drawing, the panel closing: a choice being made is over (its candidates are gone), and says so; a drag goes on.
      const lost = picking && host.active()
      if (picking) endGesture?.()
      if (lost) note(diagramsStrings.partChanged)
      if (source !== undefined) drawnFrom = source
      if (!layer.isConnected) stage.append(layer)
      // Only a hidden handle away from the origin is parked, and the animations are read once for the layer: every read brings the
      // styles up to date, and a board of twenty drawings read them for each handle of each new drawing as it opened (1.5 s at 4× CPU).
      const stray = [...layer.children as HTMLCollectionOf<HTMLElement>].filter(handle => !handle.hasAttribute('data-shown') && (handle.style.left || handle.style.top) && (handle.style.left !== '0px' || handle.style.top !== '0px'))
      const fading = stray.length ? new Set((layer.getAnimations?.({ subtree: true }) ?? []).map(animation => (animation.effect as KeyframeEffect | null)?.target)) : undefined
      for (const handle of stray) if (!fading!.has(handle)) park(handle)
      // A part with the keyboard in a drawing that is leaving (an undo, a collaborator, the theme): its successor takes the focus.
      const active = root.activeElement as Element | null, focused = active?.closest?.('[data-handle]')
      if (!lost && pending.focus === undefined && focused?.closest('svg[data-leaving]')) { pending.focus = focused.getAttribute('data-handle') ?? undefined; pending.from = focused }
      // The drawing that leaves had the keyboard itself (the part it was on went before): the new drawing takes it.
      else if (!lost && pending.focus === undefined && active?.matches?.('svg[data-leaving]')) pending.focus = ''
      select(undefined)
      // A new drawing while a name is typed (a collaborator, the theme) keeps the field; closing the panel ends it.
      if (editing && !host.active()) closeRename()
      let renaming = false
      // A name typed for a part that is gone is lost: the hint line says so.
      const closeLost = () => { if (editing && field.value !== editing.was) note(diagramsStrings.partChanged); closeRename() }
      for (const item of kinds) renaming = item.refresh() || renaming
      // A name typed for a part the new drawing no longer has (its diagram became another kind, a colleague removed it) is dropped.
      // (`alive`: handles that count their parts, as a line's or a message's, can name another one in the new drawing.)
      if (editing && ((editing.focusAfter && !find(editing.focusAfter)) || (editing.alive && !editing.alive()))) closeLost()
      // Only focus that the redraw dropped comes back; it is never taken from elsewhere (the source after an undo).
      const dropped = !doc.activeElement || doc.activeElement === doc.body || doc.activeElement === root.host
      // (Not from a name field the new drawing just opened: that has the keyboard.)
      if (pending.focus === '') { pending.focus = undefined; if (dropped && !renaming) focusOn(find('')) }
      // A name field took the keyboard: nothing of the drawing that left is wanted any more (the part it was on would later stand in for
      // the part just named, and a message is no participant: the keyboard went nowhere).
      if (!kind() || renaming) { pending.select = pending.focus = pending.from = undefined; return }
      const reselect = find(pending.select); pending.select = undefined
      if (reselect) select(reselect)
      // The part that took the place of the one the keyboard was on is another part when a colleague's edit moved it in the order.
      const focusing = find(pending.focus), from = pending.from
      // The part the keyboard was on in the drawing that left is gone (an undo removed it) or another part took its place (an undo renamed
      // it, a colleague's edit): the keyboard stays in the drawing, on nothing in it, so the next Ctrl+Z or Ctrl+Shift+Z still reaches it.
      if (focusing) { pending.focus = pending.from = undefined; if (dropped) focusOn(!from || kind()?.same?.(from, focusing) !== false ? focusing : find('')) }
      else if (from) { pending.focus = pending.from = undefined; if (dropped) focusOn(find('')) }
      renewGesture?.()
    },
    destroy() { endGesture?.(); doc.removeEventListener('pointerdown', outside, true); layer.remove() },
  }
}
