// A sequence diagram's handles, on the common ground of overlay.ts: a participant or a message is selected and gets its bar (rename,
// how it is drawn, order, remove); a drag from the point under a participant to another one adds a message at the height it is
// dropped, `+` beside a participant adds one after it. Each gesture writes one text edit of the source (sequence.ts), which keeps
// Mermaid's rules (participants' order, activations, `create`/`destroy`) or writes nothing and says so on the hint line.
import type { DiagramKind, Overlay, Selection } from './overlay'
import { diagramsStrings } from './runtimeStrings'
import {
  addMessage, addParticipant, fixedMessage, messageStyle, moveMessage, readSequence, removeMessage, removeParticipant, renameMessage, renameParticipant,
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
  const up = overlay.button(diagramsStrings.messageUp, overlay.icon('arrow-up'), () => move(-1))
  const down = overlay.button(diagramsStrings.messageDown, overlay.icon('arrow-down'), () => move(1))
  const removeMessageButton = overlay.button(diagramsStrings.messageRemove, overlay.icon('trash-2'), () => selectedAction('remove'))
  messageBar.append(overlay.button(diagramsStrings.messageRename, overlay.icon('pencil'), () => selectedAction('rename')), overlay.separator(),
    ...lines.map(([, button]) => button), overlay.separator(), ...heads.map(([, button]) => button), overlay.separator(),
    reverseButton, up, down, overlay.separator(), removeMessageButton)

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
  const messageSeen = new WeakMap<Element, { index: number; from: string; to: string; text: string }>()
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
    const same = (item: SequenceMessage | undefined) => !!item && item.from === seen.from && item.to === seen.to && item.text === seen.text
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
  const columns = () => drawnParticipants().map(element => {
    const id = participantOf(element)!, lifeline = [...drawing()?.querySelectorAll('[data-et=life-line]') ?? []].find(item => item.getAttribute('data-id') === id)
    const box = (lifeline ?? element).getBoundingClientRect()
    return { id, element, x: box.left + box.width / 2 }
  })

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
      }, messageHandle(index))
      return
    }
    const id = participantOf(target)
    if (!id) return
    overlay.rename(() => (drawnParticipant(id) ?? target).getBoundingClientRect(), labelOf(id), text => {
      const renamed = renameParticipant(host.source(), id, text)
      if (renamed === undefined && text.trim()) overlay.note(diagramsStrings.participantInSource)
      return renamed
    }, participantHandle(id))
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
  const selectedIndex = () => {
    const target = overlay.selected(), index = target && isMessage(target) ? messageNow(target) : undefined
    if (target && index === undefined) changed()
    return index
  }
  /** Writes a change of the selected part, or says why the source has to make it. */
  const change = (next: string | undefined, refused: string) => { if (next === undefined) overlay.note(refused); else overlay.change(next) }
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
    if (!sequence() || overlay.editing() || dragging) return
    const target = event.target as Element
    const participant = target.closest?.('[data-et=participant]') ?? drawnParticipant(target.closest?.('.actor-bottom')?.getAttribute('name'))
    if (participant) setActive(participant)
    else if (!target.closest?.('.handles')) setActive(undefined)
  }
  root.addEventListener('pointerover', hover)
  stage.addEventListener('pointerleave', () => { if (!dragging) setActive(undefined) })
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
    if (event.isComposing || !sequence() || target.closest?.('.handles')) return
    const handle = (action: () => void) => { event.preventDefault(); event.stopPropagation(); action() }
    if (event.key === '+' && isParticipant(target)) handle(() => { const id = participantOf(target); if (id) addAfter(id) })
    else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && isMessage(target)) {
      handle(() => { overlay.select(target); move(event.key === 'ArrowUp' ? -1 : 1) })
    }
  })

  // A new message: dragged from the point under a participant, it goes to the participant whose lifeline is nearest to the pointer
  // (back to the same one: to itself) and lands at the height it is dropped, above the first message below that height.
  let dragging: { from: string; fromX: number; pointer: number; client: { x: number; y: number }; moved: boolean; to?: string; target?: Element } | undefined
  const endDrag = () => {
    if (!dragging) return
    if (messagePort.hasPointerCapture?.(dragging.pointer)) messagePort.releasePointerCapture(dragging.pointer)
    dragging.target?.removeAttribute('data-drop-target')
    dragging = undefined; overlay.wire.show(false); messagePort.removeAttribute('data-origin')
    host.status?.(undefined)
    doc.removeEventListener('keydown', cancel, true)
  }
  const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape' && dragging) { event.preventDefault(); event.stopPropagation(); endDrag() } }
  messagePort.addEventListener('pointerdown', event => {
    const from = active && participantOf(active)
    if (!from || event.button !== 0) return
    event.preventDefault(); event.stopPropagation()
    const fromX = columns().find(column => column.id === from)?.x ?? event.clientX
    dragging = { from, fromX, pointer: event.pointerId, client: { x: event.clientX, y: event.clientY }, moved: false }
    messagePort.setPointerCapture?.(event.pointerId)
  })
  messagePort.addEventListener('pointermove', event => {
    const drag = dragging
    if (!drag || (!drag.moved && Math.hypot(event.clientX - drag.client.x, event.clientY - drag.client.y) < 4)) return
    if (!drag.moved) {
      drag.moved = true; overlay.select(undefined); overlay.shown(addPort, false); messagePort.toggleAttribute('data-origin', true)
      doc.addEventListener('keydown', cancel, true); overlay.wire.show(true)
    }
    const nearest = columns().reduce<ReturnType<typeof columns>[number] | undefined>((best, column) =>
      !best || Math.abs(column.x - event.clientX) < Math.abs(best.x - event.clientX) ? column : best, undefined)
    if (!nearest) return
    if (drag.target !== nearest.element) { drag.target?.removeAttribute('data-drop-target'); drag.target = nearest.element; nearest.element.setAttribute('data-drop-target', '') }
    drag.to = nearest.id
    const start = overlay.local(new DOMRect(drag.fromX, event.clientY, 0, 0)), end = overlay.local(new DOMRect(nearest.x, event.clientY, 0, 0))
    const { line } = overlay.wire
    line.setAttribute('x1', String(start.left)); line.setAttribute('y1', String(start.top))
    line.setAttribute('x2', String(nearest.id === drag.from ? start.left + 44 : end.left)); line.setAttribute('y2', String(start.top))
    for (const circle of overlay.wire.points) circle.toggleAttribute('data-shown', false)
    host.status?.(nearest.id === drag.from ? diagramsStrings.messageSelf(labelOf(drag.from)) : diagramsStrings.messageTo(labelOf(drag.from), labelOf(nearest.id)))
  })
  messagePort.addEventListener('pointerup', event => {
    const drag = dragging
    if (!drag) return
    const room = (root.host.parentElement ?? stage).getBoundingClientRect()
    const inside = event.clientX >= room.left && event.clientX <= room.right && event.clientY >= room.top && event.clientY <= room.bottom
    endDrag()
    if (!drag.moved || !drag.to || !inside) return
    // Above the first drawn message below the pointer. Where the drawn messages cannot be told apart in the source (their numbers
    // differ), only the end is a place the source has.
    const middle = (element: Element) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2 }
    const drawnBelow = [...drawing()?.querySelectorAll('[data-et=message]') ?? []].some(element => middle(element) > event.clientY)
    const below = hitsOf('.md-edge-hit').find(hit => middle(parts.get(hit)?.line ?? hit) > event.clientY)
    if (drawnBelow && !below) { overlay.note(diagramsStrings.messagesInSource); return }
    // Both participants and the message it goes above, as the source has them now.
    const before = below && messageNow(below), current = sequence()
    const present = (id: string) => !!current?.participants.some(item => item.id === id)
    if ((below && before === undefined) || !present(drag.from) || !present(drag.to)) { changed(); return }
    const added = addMessage(host.source(), drag.from, drag.to, before, diagramsStrings.newMessage)
    if (!added) { overlay.note(diagramsStrings.messageInSource); return }
    pendingRename = { handle: messageHandle(added.index), from: drag.from, to: drag.to }
    host.write(added.source)
  })
  messagePort.addEventListener('pointercancel', endDrag)

  return {
    destroy: endDrag,
    active: () => !!sequence(),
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
        // What the diagram depends on (an activation, a participant made or ended) is changed in the source: those buttons say so.
        const offered: [HTMLButtonElement, boolean, string][] = [
          [reverseButton, !fixedMessage(sent) && !!reverseMessage(source, index), diagramsStrings.messageReverse],
          [up, !!moveMessage(source, index, -1), diagramsStrings.messageUp], [down, !!moveMessage(source, index, 1), diagramsStrings.messageDown],
          [removeMessageButton, !!removeMessage(source, index), diagramsStrings.messageRemove],
        ]
        for (const [button, allowed, label] of offered) { button.disabled = !allowed; button.title = allowed || !fixedMessage(sent) ? label : diagramsStrings.messageInSource }
        const line = parts.get(target)?.line
        return { bar: messageBar, rect: () => messageBox(target), beside: true, marks: line ? [line] : [], ...actions }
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
          parts.set(hit, part); messageSeen.set(hit, { index, from: sent.from, to: sent.to, text: sent.text }); group.append(hit)
        })
      }
      drawn.append(group)
      // A part just added is named at once, in the drawing that came of it (never in a later one): a participant by its new id, a
      // message at its place or, when a colleague's message came in above it meanwhile, as the only new one with its ends.
      const added = (hit: Element) => { const seen = messageSeen.get(hit); return !!seen && seen.from === pending!.from && seen.to === pending!.to && shownText(seen.text) === diagramsStrings.newMessage }
      const atPlace = overlay.find(pending?.handle), matching = pending?.from === undefined ? [] : hitsOf('.md-edge-hit').filter(added)
      const renaming = pending?.from === undefined ? atPlace : atPlace && added(atPlace) ? atPlace : matching.length === 1 ? matching[0] : undefined
      if (!renaming) return false
      renameAt(renaming)
      return true
    },
  }
}
