// A sequence diagram's handles, on the common ground of overlay.ts: a participant or a message is selected and gets its bar (rename,
// how it is drawn, order, remove); a drag from the point under a participant to another one adds a message at the height it is
// dropped, `+` beside a participant adds one after it. Each gesture writes one text edit of the source (sequence.ts), which keeps
// Mermaid's rules (participants' order, activations, `create`/`destroy`) or writes nothing and says so on the hint line.
import type { Candidate, DiagramKind, GestureSpec, Overlay, Point, Selection } from './overlay'
import { diagramsStrings } from './runtimeStrings'
import {
  addMessage, addParticipant, fixedMessage, messageStyle, moveMessage, readSequence, reconnectMessage, removeMessage, removeParticipant, renameMessage, renameParticipant,
  restyleMessage, reverseMessage, setParticipantKind, type MessageHead, type MessageLine, type ParticipantKind, type SequenceMessage,
} from './sequence'
import { shownText } from './textEdits'

const SVG = 'http://www.w3.org/2000/svg'
type Head = Exclude<MessageHead, 'both'>
const lineGlyphs: Record<MessageLine, string> = { solid: '<path d="M2 8h12"/>', dotted: '<path d="M2 8h12" stroke-dasharray="3 2.5"/>' }
const headGlyphs: Record<Head, string> = {
  arrow: '<path d="M2 8h9"/><path d="M10 5l4 3-4 3z" fill="currentColor"/>', open: '<path d="M2 8h12"/>',
  cross: '<path d="M2 8h9"/><path d="M10.5 5.5l3 5M13.5 5.5l-3 5"/>', async: '<path d="M2 8h11"/><path d="M10 5l3.5 3L10 11"/>',
}
const kindGlyphs: Record<ParticipantKind, string> = {
  participant: '<rect x="2" y="4" width="12" height="8" rx="1.5"/>',
  actor: '<circle cx="8" cy="3.8" r="2"/><path d="M8 6v5M4.5 8h7M8 11l-3 3.5M8 11l3 3.5"/>',
}
const participantHandle = (id: string) => `participant:${id}`
const messageHandle = (index: number) => `message:${index}`

export function attachSequenceHandles(overlay: Overlay): DiagramKind {
  const { host, layer } = overlay, { root, stage, doc } = host
  const sequence = () => host.active() ? readSequence(host.source()) : undefined
  const drawing = overlay.drawing
  const port = (title: string, part: string) => {
    const element = doc.createElement('button'); element.type = 'button'; element.className = 'port'; element.tabIndex = -1; element.title = title
    element.dataset.for = part; element.setAttribute('aria-label', title)
    layer.append(element)
    return element
  }
  // Beside the participant under the pointer: `+` adds one after it, the point under it starts a message dragged to another one.
  const addPort = port(diagramsStrings.participantAdd, 'participant'), messagePort = port(diagramsStrings.messageHint, 'message')

  const messageBar = overlay.bar(diagramsStrings.messageBar, 'message')
  const lines: [MessageLine, HTMLButtonElement][] = ([['solid', diagramsStrings.edgeLineSolid], ['dotted', diagramsStrings.messageLineDotted]] as const)
    .map(([line, label]) => [line, overlay.button(label, overlay.glyph(lineGlyphs[line]), () => restyle({ line }))])
  const heads: [Head, HTMLButtonElement][] = ([['arrow', diagramsStrings.edgeHeadArrow], ['open', diagramsStrings.edgeHeadNone],
    ['cross', diagramsStrings.messageHeadCross], ['async', diagramsStrings.messageHeadAsync]] as const)
    .map(([head, label]) => [head, overlay.button(label, overlay.glyph(headGlyphs[head]), () => restyle({ head }))])
  const reverseButton = overlay.button(diagramsStrings.messageReverse, overlay.icon('arrow-right-left'), () => reverse())
  const { from: fromButton, to: toButton } = overlay.endButtons(end => reconnectSelected(end))
  const up = overlay.button(diagramsStrings.messageUp, overlay.icon('arrow-up'), () => move(-1))
  const down = overlay.button(diagramsStrings.messageDown, overlay.icon('arrow-down'), () => move(1))
  const removeMessageButton = overlay.button(diagramsStrings.messageRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  messageBar.append(overlay.button(diagramsStrings.messageRename, overlay.icon('pencil'), () => selectedAction('rename')), overlay.separator(),
    ...lines.map(([, button]) => button), overlay.separator(), ...heads.map(([, button]) => button), overlay.separator(),
    reverseButton, fromButton, toButton, up, down, overlay.separator(), removeMessageButton)

  const participantBar = overlay.bar(diagramsStrings.participantBar, 'participant')
  const kinds: [ParticipantKind, HTMLButtonElement][] = ([['participant', diagramsStrings.participantKindBox], ['actor', diagramsStrings.participantKindActor]] as const)
    .map(([kind, label]) => [kind, overlay.button(label, overlay.glyph(kindGlyphs[kind]), () => setKind(kind))])
  participantBar.append(overlay.button(diagramsStrings.nodeRename, overlay.icon('pencil'), () => selectedAction('rename')), overlay.separator(),
    ...kinds.map(([, button]) => button), overlay.separator(),
    overlay.button(diagramsStrings.participantAdd, overlay.icon('plus'), () => { const id = selectedParticipant(); if (id) addAfter(id) }), overlay.separator(),
    overlay.button(diagramsStrings.participantRemove, overlay.icon('trash-2'), () => selectedAction('remove')))

  /** The participant whose points show (its drawn box), and what the next drawing names at once (a message or participant just added). */
  let active: Element | undefined, pendingRename: { handle: string; from?: string; to?: string } | undefined
  /** Each message's wide stroke: the line Mermaid drew and the texts above it, and what it stood for when it was drawn. */
  const parts = new WeakMap<Element, { line: Element; texts: Element[] }>()
  const messageSeen = new WeakMap<Element, { index: number; from: string; to: string; text: string; arrow: string }>()
  const isMessage = (element: Element) => element.classList.contains('md-edge-hit')
  const isParticipant = (element: Element) => element.classList.contains('md-participant-hit')
  /**
   * The message a wide stroke stands for in the source as it is now (typed on, changed by a colleague, its drawing still to come):
   * at its place when it is still the same there (sender, receiver, text), or else the only such message. Messages are found by
   * their order, so a message added above shifts them all: undefined when the source no longer has it, and a gesture writes nothing.
   */
  const messageNow = (hit: Element) => {
    const seen = messageSeen.get(hit), messages = sequence()?.messages
    if (!seen || !messages) return undefined
    const same = (item: SequenceMessage | undefined) => !!item && item.from === seen.from && item.to === seen.to && item.text === seen.text && item.arrow === seen.arrow
    if (same(messages[seen.index])) return seen.index
    const matching = messages.flatMap((item, index) => same(item) ? [index] : [])
    return matching.length === 1 ? matching[0] : undefined
  }
  const changed = () => overlay.note(diagramsStrings.partChanged)
  const participantOf = (element: Element) => element.getAttribute('data-id') ?? undefined
  /** A participant's name as the drawing shows it (its alias, entity codes as characters). */
  const labelOf = (id: string) => shownText(sequence()?.participants.find(item => item.id === id)?.declaration?.alias ?? id)
  const drawnParticipants = () => [...drawing()?.querySelectorAll('[data-et=participant]') ?? []]
  const drawnParticipant = (id: string | null | undefined) => drawnParticipants().find(element => element.getAttribute('data-id') === id)
  const hitsOf = (selector: string) => [...drawing()?.querySelectorAll(`.md-sequence-hits > ${selector}`) ?? []]
  const participantHit = (id: string | null | undefined) => hitsOf('.md-participant-hit').find(element => element.getAttribute('data-id') === id)
  const selectedParticipant = () => { const target = overlay.selected(); return target && isParticipant(target) ? participantOf(target) : undefined }
  const selectedAction = (action: 'rename' | 'remove') => {
    const target = overlay.selected()
    if (target) (action === 'rename' ? renameAt : removeAt)(target)
  }
  /** A message's place for its name field: its text, or its line. */
  const messageRect = (hit: Element) => (parts.get(hit)?.texts[0] ?? parts.get(hit)?.line ?? hit).getBoundingClientRect()
  /** A whole message, its texts and its line: its bar goes beside it, never over it (nor under the pointer that selected it). */
  const messageBox = (hit: Element) => {
    const part = parts.get(hit), boxes = [...part?.texts ?? [], part?.line ?? hit].map(element => element.getBoundingClientRect())
    const left = Math.min(...boxes.map(box => box.left)), top = Math.min(...boxes.map(box => box.top))
    return new DOMRect(left, top, Math.max(...boxes.map(box => box.right)) - left, Math.max(...boxes.map(box => box.bottom)) - top)
  }
  /** Each participant's lifeline (screen x), in the order Mermaid draws them from left to right. */
  const columns = () => {
    const lifelines = new Map<string, Element>()
    for (const line of drawing()?.querySelectorAll('[data-et=life-line]') ?? []) { const id = line.getAttribute('data-id'); if (id !== null && !lifelines.has(id)) lifelines.set(id, line) }
    return drawnParticipants().map(element => {
      const id = participantOf(element)!, box = (lifelines.get(id) ?? element).getBoundingClientRect()
      return { id, element, x: box.left + box.width / 2 }
    })
  }
  type Column = ReturnType<typeof columns>[number]
  /**
   * The lifelines as one gesture sees them: read once per drawing (a colleague's edit brings a new one); a move reads only the
   * drawing's own box, which they scroll and zoom with.
   */
  const lifelines = () => {
    let drawn: Element | undefined, base: DOMRect | undefined, read: Column[] = [], last: DOMRect | undefined, shown: Column[] = []
    return (): Column[] => {
      const now = drawing()
      if (!now) return []
      const box = now.getBoundingClientRect()
      if (now !== drawn || !base) { drawn = now; base = last = box; read = shown = columns() }
      else if (box.left !== last!.left || box.width !== last!.width) {
        // Always from the first reading: a drawing scrolled or zoomed back has its lifelines exactly where they were.
        const scale = base.width ? box.width / base.width : 1, from = base.left, same = box.left === from && box.width === base.width
        shown = same ? read : read.map(column => ({ ...column, x: box.left + (column.x - from) * scale })); last = box
      }
      return shown
    }
  }

  const setActive = (participant: Element | undefined) => {
    if (active === participant) return
    active?.removeAttribute('data-active'); active = participant
    if (!participant || overlay.editing()) { overlay.shown(addPort, false); overlay.shown(messagePort, false); return }
    participant.setAttribute('data-active', '')
    const box = overlay.local(participant.getBoundingClientRect())
    overlay.place(addPort, box.left + box.width, box.top + box.height / 2)
    overlay.place(messagePort, box.left + box.width / 2, box.top + box.height)
    overlay.shown(addPort, true); overlay.shown(messagePort, true)
  }
  const renameAt = (target: Element) => {
    const current = sequence()
    if (!current) return
    setActive(undefined)
    if (isMessage(target)) {
      const index = messageNow(target)
      if (index === undefined) { changed(); return }
      // The text is written to the message as the source has it then: found again, it may have moved meanwhile.
      overlay.rename(() => messageRect(target), shownText(current.messages[index]!.text), text => {
        const now = messageNow(target)
        if (now === undefined) { changed(); return undefined }
        return renameMessage(host.source(), now, text)
      }, messageHandle(index), () => messageNow(target) !== undefined)
      return
    }
    const id = participantOf(target)
    if (!id) return
    overlay.rename(() => (drawnParticipant(id) ?? target).getBoundingClientRect(), labelOf(id), text => {
      const renamed = renameParticipant(host.source(), id, text)
      if (renamed === undefined && text.trim()) overlay.note(diagramsStrings.participantInSource)
      return renamed
    }, participantHandle(id), () => !!sequence()?.participants.some(item => item.id === id))
  }
  const removeAt = (target: Element) => {
    const current = sequence()
    if (!current) return
    if (isMessage(target)) {
      const index = messageNow(target)
      if (index === undefined) { changed(); return }
      const next = removeMessage(host.source(), index)
      if (next === undefined) { overlay.note(diagramsStrings.messageInSource); return }
      // Until the new drawing comes the removed message answers no more; the keyboard goes to the one after it, or before it.
      overlay.select(undefined); target.remove()
      overlay.pending.focus = current.messages.length > 1 ? messageHandle(Math.min(index, current.messages.length - 2)) : participantHandle(current.messages[index]!.from)
      host.write(next)
      return
    }
    const id = participantOf(target), next = id === undefined ? undefined : removeParticipant(host.source(), id)
    if (next === undefined) { overlay.note(diagramsStrings.participantInSource); return }
    if (next === host.source()) return
    overlay.select(undefined)
    const at = current.participants.findIndex(item => item.id === id), neighbour = current.participants[at + 1] ?? current.participants[at - 1]
    overlay.pending.focus = neighbour ? participantHandle(neighbour.id) : undefined
    host.write(next)
  }
  /** Where a message begins and ends (screen pixels): on the lifelines of its two participants, at its height (a message to itself: from its top to its bottom). */
  const messageEnds = (hit: Element, sent: SequenceMessage): [Point, Point] => {
    const box = (parts.get(hit)?.line ?? hit).getBoundingClientRect(), all = columns(), x = (id: string, fallback: number) => all.find(column => column.id === id)?.x ?? fallback
    const itself = sent.from === sent.to, middle = box.top + box.height / 2
    return [{ x: x(sent.from, box.left), y: itself ? box.top : middle }, { x: x(sent.to, box.right), y: itself ? box.bottom : middle }]
  }
  /** Some other participant could take that end of the message: it is not fixed and the order of the participants would stay. */
  const canReconnect = (source: string, sent: SequenceMessage, index: number, end: 'from' | 'to') =>
    !!sequence()?.participants.some(participant => participant.id !== sent[end] && !!reconnectMessage(source, index, end, participant.id))
  const selectedIndex = () => {
    const target = overlay.selected(), index = target && isMessage(target) ? messageNow(target) : undefined
    if (target && index === undefined) changed()
    return index
  }
  /** Writes a change of the selected part, or says why the source has to make it. */
  const change = (next: string | undefined, refused: string, handle?: string) => { if (next === undefined) overlay.note(refused); else overlay.change(next, handle) }
  const restyle = (style: { line?: MessageLine; head?: MessageHead }) => {
    const index = selectedIndex()
    if (index !== undefined) change(restyleMessage(host.source(), index, style), diagramsStrings.messageInSource)
  }
  const reverse = () => {
    const index = selectedIndex()
    if (index !== undefined) change(reverseMessage(host.source(), index), diagramsStrings.messageInSource)
  }
  /** A message one line up or down: the new drawing selects it where it went, and the keyboard follows it. */
  const move = (by: -1 | 1) => {
    const index = selectedIndex()
    if (index === undefined) return
    const moved = moveMessage(host.source(), index, by)
    if (!moved) { overlay.note(diagramsStrings.messageInSource); return }
    overlay.pending.select = overlay.pending.focus = messageHandle(moved.index)
    host.write(moved.source)
  }
  const setKind = (kind: ParticipantKind) => {
    const id = selectedParticipant()
    if (id) change(setParticipantKind(host.source(), id, kind), diagramsStrings.participantInSource)
  }
  const addAfter = (id: string) => {
    const added = addParticipant(host.source(), id, diagramsStrings.newParticipant)
    if (!added) { overlay.note(diagramsStrings.participantInSource); return }
    pendingRename = { handle: participantHandle(added.id) }
    host.write(added.source)
  }

  const hover = (event: Event) => {
    if (!sequence() || overlay.editing() || overlay.gesture.active) return
    const target = event.target as Element
    const participant = target.closest?.('[data-et=participant]') ?? drawnParticipant(target.closest?.('.actor-bottom')?.getAttribute('name'))
    if (participant) setActive(participant)
    else if (!target.closest?.('.handles')) setActive(undefined)
  }
  root.addEventListener('pointerover', hover)
  stage.addEventListener('pointerleave', () => { if (!overlay.gesture.active) setActive(undefined) })
  addPort.addEventListener('click', event => { event.stopPropagation(); const id = active && participantOf(active); if (id) addAfter(id) })
  // A participant's focus is shown on its drawn box: its own target has no shape of its own.
  root.addEventListener('focusin', event => {
    const target = event.target as Element
    if (isParticipant(target)) drawnParticipant(participantOf(target))?.toggleAttribute('data-focus-visible', target.matches(':focus-visible'))
  })
  root.addEventListener('focusout', event => {
    const target = event.target as Element
    if (isParticipant(target)) drawnParticipant(participantOf(target))?.removeAttribute('data-focus-visible')
  })
  // `+` on a participant adds one after it; Alt+↑/↓ on a message moves it.
  root.addEventListener('keydown', (keyEvent: Event) => {
    const event = keyEvent as KeyboardEvent, target = event.target as Element
    if (event.isComposing || !sequence() || target.closest?.('.handles') || overlay.gesture.active) return
    const handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (event.key === '+' && isParticipant(target)) handle(() => { const id = participantOf(target); if (id) addAfter(id) })
    else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && isMessage(target)) {
      handle(() => { overlay.select(target); move(event.key === 'ArrowUp' ? -1 : 1) })
    }
  })

  // Dragging or choosing a participant: every participant is a candidate (the one whose lifeline is nearest to the pointer, the same one
  // as the line starts from: a message to itself), and the line runs level at the height of the pointer or of the message.
  // Left to right, the order Tab goes in (Mermaid writes them in the opposite order).
  const participants = (): Candidate[] => {
    const hits = new Map<string | null, Element>()
    for (const hit of hitsOf('.md-participant-hit')) if (!hits.has(hit.getAttribute('data-id'))) hits.set(hit.getAttribute('data-id'), hit)
    return columns().sort((a, b) => a.x - b.x).map(({ id, element }) => ({ key: id, mark: element, focus: hits.get(id) }))
  }
  const nearest = (all: Column[], event: PointerEvent) => all.reduce<Column | undefined>((best, column) =>
    !best || Math.abs(column.x - event.clientX) < Math.abs(best.x - event.clientX) ? column : best, undefined)
  const level = (from: number, to: number, y: number, stub: boolean, reversed = false) => {
    const start = overlay.local(new DOMRect(from, y, 0, 0)), end = overlay.local(new DOMRect(to, y, 0, 0)), { line } = overlay.wire
    const [x1, x2] = [start.left, stub ? start.left + 44 : end.left]
    line.setAttribute('x1', String(reversed ? x2 : x1)); line.setAttribute('y1', String(start.top)); line.setAttribute('x2', String(reversed ? x1 : x2)); line.setAttribute('y2', String(start.top))
    for (const circle of overlay.wire.points) circle.toggleAttribute('data-shown', false)
  }
  // A new message: dragged from the point under a participant, it lands at the height it is dropped, above the first message below that
  // height.
  const addSpec = (from: string, fromX: number, across = lifelines()): GestureSpec => ({
    candidates: participants,
    under: event => nearest(across(), event)?.id,
    wire: (event, over) => { const to = across().find(column => column.id === over); if (to) level(fromX, to.x, event.clientY, over === from) },
    say: over => !over ? diagramsStrings.messageHint : over === from ? diagramsStrings.messageSelf(labelOf(from)) : diagramsStrings.messageTo(labelOf(from), labelOf(over)),
    drop: (to, event) => {
      const room = overlay.room()
      if (!event || !to || event.clientX < room.left || event.clientX > room.right || event.clientY < room.top || event.clientY > room.bottom) return
      // Above the first drawn message below the pointer. Where the drawn messages cannot be told apart in the source (their numbers
      // differ), only the end is a place the source has.
      const middle = (element: Element) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2 }
      const drawnBelow = [...drawing()?.querySelectorAll('[data-et=message]') ?? []].some(element => middle(element) > event.clientY)
      const below = hitsOf('.md-edge-hit').find(hit => middle(parts.get(hit)?.line ?? hit) > event.clientY)
      if (drawnBelow && !below) { overlay.note(diagramsStrings.messagesInSource); return }
      // Both participants and the message it goes above, as the source has them now.
      const before = below && messageNow(below), current = sequence()
      const present = (id: string) => !!current?.participants.some(item => item.id === id)
      if ((below && before === undefined) || !present(from) || !present(to)) { changed(); return }
      // The edges of blocks between the pointer and that message (or the end) say on which side of them it goes: a block's top and
      // bottom and its sections' dividers (horizontal lines of a control structure), a `rect`'s background (a rectangle of the drawing's own).
      const limit = below ? middle(parts.get(below)?.line ?? below) : Infinity
      const edges = [...drawing()?.querySelectorAll('[data-et=control-structure] > line.loopLine') ?? []]
        .filter(line => line.getAttribute('y1') === line.getAttribute('y2')).map(line => line.getBoundingClientRect().top)
      for (const rect of drawing()?.querySelectorAll(':scope > rect.rect') ?? []) { const box = rect.getBoundingClientRect(); edges.push(box.top, box.bottom) }
      const outside = edges.filter(y => y > event.clientY && y < limit).length
      const added = addMessage(host.source(), from, to, before, diagramsStrings.newMessage, outside)
      if (!added) { overlay.note(diagramsStrings.messageInSource); return }
      pendingRename = { handle: messageHandle(added.index), from, to }
      host.write(added.source)
    },
  })
  messagePort.addEventListener('pointerdown', event => {
    const from = active && participantOf(active)
    if (!from || event.button !== 0) return
    overlay.gesture.drag(event, addSpec(from, columns().find(column => column.id === from)?.x ?? event.clientX))
  })

  // Moving an end of the selected message: drag the grip, or choose with the keyboard from its bar. The line runs level at the message's
  // height from the end that stays; the source decides (reconnectMessage) whether the order of the participants and their lifetimes allow it.
  const reconnectSpec = (hit: Element, end: 'from' | 'to', picked: boolean): GestureSpec => {
    const handle = hit.getAttribute('data-handle') ?? undefined, index = messageNow(hit), sent = index === undefined ? undefined : sequence()?.messages[index]
    const fixed = columns().find(column => column.id === (end === 'from' ? sent?.to : sent?.from))?.x ?? 0, y = messageBox(hit).top + messageBox(hit).height / 2
    const word = end === 'from' ? diagramsStrings.reconnectFrom : diagramsStrings.reconnectTo, across = lifelines()
    return {
      candidates: participants,
      under: event => nearest(across(), event)?.id,
      wire: (_, over) => { const to = across().find(column => column.id === over); if (to) level(end === 'to' ? fixed : to.x, end === 'to' ? to.x : fixed, y, to.x === fixed, end === 'from') },
      say: over => over ? word(labelOf(over), picked) : picked ? diagramsStrings.reconnectPick : diagramsStrings.reconnectDragging,
      drop: over => {
        const now = messageNow(hit)
        if (over === undefined) return
        if (now === undefined) { changed(); return }
        change(reconnectMessage(host.source(), now, end, over), diagramsStrings.messageInSource, handle)
      },
    }
  }
  /** The end of the selected message moves: by a drag from its grip (`press`), or by a choice with the keyboard (it starts on the participant the end is on). */
  const reconnectSelected = (end: 'from' | 'to', press?: PointerEvent) => {
    const target = overlay.selected(), index = selectedIndex(), sent = index === undefined ? undefined : sequence()?.messages[index]
    if (!target || !sent) return
    if (press) overlay.gesture.drag(press, reconnectSpec(target, end, false)); else overlay.gesture.pick(reconnectSpec(target, end, true), sent[end])
  }

  return {
    active: () => !!sequence(),
    leavesTexts: () => true,
    same(before, after) {
      const a = messageSeen.get(before), b = messageSeen.get(after)
      // A participant is the one of the same name; a message the one with the same ends, text and line (its number in the order is no identity).
      return isMessage(before) ? !!a && !!b && a.from === b.from && a.to === b.to && a.text === b.text && a.arrow === b.arrow : isParticipant(before) && isParticipant(after) && participantOf(before) === participantOf(after)
    },
    /** A participant (its own target, its drawn box at the top or the bottom) or a message (its wide stroke, its line, its text). */
    targetOf(element) {
      if (!sequence()) return undefined
      if (element.closest?.('.md-participant-hit, .md-edge-hit')) return element.closest('.md-participant-hit, .md-edge-hit')!
      const participant = element.closest?.('[data-et=participant]') ?? drawnParticipant(element.closest?.('.actor-bottom')?.getAttribute('name'))
      if (participant) return participantHit(participantOf(participant))
      const drawn = element.closest?.('text.messageText, [data-et=message]')
      return drawn ? hitsOf('.md-edge-hit').find(item => { const part = parts.get(item); return part?.line === drawn || part?.texts.includes(drawn) }) : undefined
    },
    selection(target): Selection | undefined {
      const current = sequence()
      if (!current) return undefined
      const actions = { rename: () => renameAt(target), remove: () => removeAt(target) }
      if (isMessage(target)) {
        const index = messageNow(target), sent = index === undefined ? undefined : current.messages[index]
        if (index === undefined || !sent) return undefined
        const style = messageStyle(sent.arrow), source = host.source()
        overlay.pressed(lines, style.line); overlay.pressed(heads, style.head as Head)
        // Each end asked once: every participant may be tried, each try an edit of the source read again.
        const movable = { from: canReconnect(source, sent, index, 'from'), to: canReconnect(source, sent, index, 'to') }
        // What the diagram depends on (an activation, a participant made or ended) is changed in the source: those buttons say so.
        const offered: [HTMLButtonElement, boolean, string][] = [
          [reverseButton, !fixedMessage(sent) && !!reverseMessage(source, index), diagramsStrings.messageReverse],
          [up, !!moveMessage(source, index, -1), diagramsStrings.messageUp], [down, !!moveMessage(source, index, 1), diagramsStrings.messageDown],
          [removeMessageButton, !!removeMessage(source, index), diagramsStrings.messageRemove],
          [fromButton, movable.from, diagramsStrings.gripFrom], [toButton, movable.to, diagramsStrings.gripTo],
        ]
        for (const [button, allowed, label] of offered) { button.disabled = !allowed; button.title = allowed || !fixedMessage(sent) ? label : diagramsStrings.messageInSource }
        const line = parts.get(target)?.line
        return {
          bar: messageBar, rect: () => messageBox(target), beside: true, marks: line ? [line] : [], ...actions,
          // A message that is fixed in the source has no grips.
          ...!fixedMessage(sent) && { ends: () => messageEnds(target, sent), movable, reconnect: reconnectSelected },
        }
      }
      const id = participantOf(target), participant = current.participants.find(item => item.id === id), drawn = drawnParticipant(id)
      if (!participant) return undefined
      overlay.pressed(kinds, participant.kind)
      return { bar: participantBar, rect: () => (drawn ?? target).getBoundingClientRect(), marks: drawn ? [drawn] : [], ...actions }
    },
    /**
     * Participants, in the order they are drawn from left to right, and then messages become reachable by Tab, each by a target of
     * its own after the drawing (Mermaid writes its participants in another order); a message or participant just added opens its name.
     */
    refresh() {
      // Read from the source drawn: the parts match the drawing even when the source is ahead of it.
      const current = host.active() ? readSequence(overlay.drawn()) : undefined, drawn = drawing()
      setActive(undefined)
      drawn?.querySelector(':scope > g.md-sequence-hits')?.remove()
      const pending = pendingRename
      pendingRename = undefined
      if (!current || !drawn) return false
      const group = doc.createElementNS(SVG, 'g'); group.setAttribute('class', 'md-sequence-hits')
      const ordered = columns().filter(column => current.participants.some(item => item.id === column.id)).sort((a, b) => a.x - b.x)
      for (const { id, element } of ordered) {
        const hit = doc.createElementNS(SVG, 'rect'), box = (element as SVGGraphicsElement).getBBox?.()
        if (box) for (const [name, value] of [['x', box.x], ['y', box.y], ['width', box.width], ['height', box.height]] as const) hit.setAttribute(name, String(value))
        hit.setAttribute('class', 'md-participant-hit'); hit.setAttribute('data-id', id); hit.setAttribute('data-handle', participantHandle(id))
        hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-keyshortcuts', 'Enter F2 Plus Delete Escape')
        hit.setAttribute('aria-label', diagramsStrings.participantLabel(labelOf(id)))
        group.append(hit)
      }
      // Every message answers along its whole line: a wide invisible stroke over it, there only while it can be edited. The drawing
      // marks its messages in source order; when the reading is uncertain or the drawing has another number of them than the source,
      // none of them is offered rather than the wrong one.
      const found: { line: Element; texts: Element[] }[] = []
      let texts: Element[] = []
      for (const child of drawn.children) {
        if (child.matches('text.messageText')) texts.push(child)
        else if (child.matches('[data-et=message]')) { found.push({ line: child, texts }); texts = [] }
      }
      if (!current.uncertain && found.length === current.messages.length) {
        found.forEach((part, index) => {
          const sent = current.messages[index]!, hit = doc.createElementNS(SVG, part.line.localName)
          for (const name of ['x1', 'y1', 'x2', 'y2', 'd']) { const value = part.line.getAttribute(name); if (value !== null) hit.setAttribute(name, value) }
          hit.setAttribute('class', 'md-edge-hit'); hit.setAttribute('data-handle', messageHandle(index))
          hit.setAttribute('tabindex', '0'); hit.setAttribute('role', 'button'); hit.setAttribute('aria-keyshortcuts', 'Enter F2 Delete Escape Alt+ArrowUp Alt+ArrowDown')
          hit.setAttribute('aria-label', diagramsStrings.messageLabel(labelOf(sent.from), labelOf(sent.to), shownText(sent.text)))
          parts.set(hit, part); messageSeen.set(hit, { index, from: sent.from, to: sent.to, text: sent.text, arrow: sent.arrow }); group.append(hit)
        })
      }
      drawn.append(group)
      // A part just added is named at once, in the drawing that came of it (never in a later one): a participant by its new id, a
      // message at its place or, when a colleague's message came in above it meanwhile, as the only new one with its ends.
      const added = (hit: Element) => { const seen = messageSeen.get(hit); return !!seen && seen.from === pending!.from && seen.to === pending!.to && shownText(seen.text) === diagramsStrings.newMessage }
      const atPlace = overlay.find(pending?.handle), matching = pending?.from === undefined ? [] : hitsOf('.md-edge-hit').filter(added)
      const renaming = pending?.from === undefined ? atPlace : atPlace && added(atPlace) ? atPlace : matching.length === 1 ? matching[0] : undefined
      // Not when the keyboard has gone elsewhere (the source) or a name is being typed for another part.
      if (!renaming || !overlay.keyboardFree() || overlay.editing()) return false
      renameAt(renaming)
      return true
    },
  }
}
