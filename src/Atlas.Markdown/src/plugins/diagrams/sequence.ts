// A light reading of a Mermaid sequence diagram, as flowchart.ts reads a flowchart: its participants in the order Mermaid draws them
// and its messages in source order (the drawing marks them `[data-et=message]` in the same order), so a gesture in the drawing
// becomes one text edit of the source. Not a parser: what it cannot follow makes it uncertain, and then nothing that relies on the
// participants' order or the messages' number is offered; Mermaid stays the judge (sequence.test.ts holds the reading against it).
import { diagramText, escapeRegExp, freeName, remembered, replaceLine } from './textEdits'

export type ParticipantKind = 'participant' | 'actor'
export type MessageLine = 'solid' | 'dotted'
export type MessageHead = 'arrow' | 'open' | 'cross' | 'async' | 'both'

export interface SequenceParticipant {
  readonly id: string
  readonly kind: ParticipantKind
  /** Its last `participant`/`actor` line (0-based), which Mermaid draws it by (its alias: `participant K as Klient`). */
  readonly declaration?: { readonly line: number; readonly keywordStart: number; readonly keywordEnd: number; readonly idEnd: number; readonly alias?: string }
  /** The line of its first declaration, which places it in the order. */
  readonly declaredAt?: number
  /** Made by `create participant` in the course of the diagram: it stands where it is made, never among the opening declarations. */
  readonly created?: boolean
  /** The line of its `destroy`: no message may reach it after the one that ends it. */
  readonly destroyedAt?: number
}
export interface SequenceMessage {
  /** 0-based line. */
  readonly line: number
  readonly from: string
  readonly to: string
  readonly arrow: string
  readonly fromStart: number; readonly fromEnd: number; readonly arrowStart: number; readonly arrowEnd: number
  /** The target with its activation mark (`+B`, `-B`). */
  readonly toStart: number; readonly toEnd: number
  readonly text: string; readonly textStart: number; readonly textEnd: number
  /** It switches an activation on or off (`A->>+B`, `B-->>-A`): turned round, moved or removed it would leave one unbalanced. */
  readonly marked?: boolean
  /** The `create …` or `destroy …` line it makes or ends a participant for: it stays right after that line. */
  readonly lifecycle?: number
}
export interface Sequence {
  /** Participants in the order Mermaid draws them: as they first appear in a declaration, a message or a note. */
  readonly participants: readonly SequenceParticipant[]
  readonly messages: readonly SequenceMessage[]
  /** The first line (0-based) after the declarations that open the diagram (a `box` of them included): where a missing one goes. */
  readonly topEnd: number
  /**
   * A line this reading cannot follow could change the participants or the messages (an id with a space, `participant A@{ … }`,
   * statements joined by `;`): their order and number are not to be relied on.
   */
  readonly uncertain: boolean
}

const header = /^\s*sequenceDiagram\s*$/
// An id may hold a `-` that starts no arrow (`api-gw`).
const id = String.raw`[^\s:;,<>+\-()]+(?:-(?![->x)])[^\s:;,<>+\-()]+)*`
const declaration = new RegExp(String.raw`^(\s*)(create\s+)?(participant|actor)(\s+)(${id})(?:\s+as\s+(.*?))?\s*$`, 'u')
const arrows = String.raw`<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\)|-\)`
const message = new RegExp(String.raw`^(\s*)(${id})\s*(${arrows})\s*([+-]?\s*${id})\s*:[ \t]*(.*?)\s*$`, 'u')
const note = /^\s*note\s+(?:left\s+of|right\s+of|over)\s+([^:]+?)\s*:/i
const destroy = new RegExp(String.raw`^\s*destroy\s+(${id})\s*$`, 'u')
const comment = /^\s*(?:%%|#)/
const openingStatement = /^\s*(?:autonumber|title|accTitle|accDescr)\b/
// Statements that neither name a participant nor send a message (blocks, activations, numbering).
const blockOpening = /^\s*(?:loop|alt|opt|par|par_over|critical|break|rect)\b/i
// A line the drawing marks with an edge of a block: its opening, a new section of it, its end.
const blockEdge = /^\s*(?:loop|alt|opt|par|par_over|critical|break|rect|else|and|option|end)\b/i
const activation = /^\s*(?:activate|deactivate)\b/i
const known = /^\s*(?:loop|alt|else|opt|par|and|critical|option|break|rect|end|autonumber|title|accTitle|accDescr|activate|deactivate)\b/i

const readings = remembered(parseSequence)

/** The sequence diagram a source holds, or undefined for another kind of diagram. */
export function readSequence(source: string): Sequence | undefined {
  return readings(source)
}

function parseSequence(source: string): Sequence | undefined {
  const lines = source.split('\n')
  const first = lines.findIndex(line => line.trim() !== '' && !comment.test(line))
  if (first < 0 || !header.test(lines[first]!)) return undefined
  const participants = new Map<string, SequenceParticipant>(), messages: SequenceMessage[] = []
  const appear = (name: string, kind: ParticipantKind = 'participant', found?: SequenceParticipant['declaration'], created = false) => {
    const known = participants.get(name)
    if (!known) participants.set(name, { id: name, kind, ...found && { declaration: found, declaredAt: found.line }, ...created && { created } })
    else if (found) participants.set(name, { ...known, kind, declaration: found, declaredAt: known.declaredAt ?? found.line, ...created && { created } })
  }
  let topEnd = first + 1, opened = true, inBox = false, uncertain = false, lifecycle: number | undefined
  for (let index = first + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (!text.trim() || comment.test(text)) { if (opened) topEnd = index + 1; continue }
    // Statements joined by `;` (an entity code such as `#59;` aside), which this reading does not split.
    if (text.replace(/#\w+;/g, '').includes(';')) { uncertain = true; opened = false; lifecycle = undefined; continue }
    // A `box` among the opening declarations holds some of them: the opening goes on to its `end`.
    if (opened && /^\s*box\b/.test(text)) { inBox = true; topEnd = index + 1; continue }
    if (inBox && /^\s*end\s*$/.test(text)) { inBox = false; topEnd = index + 1; continue }
    const declared = declaration.exec(text)
    if (declared) {
      const [, indent, created, keyword, space, name, alias] = declared as unknown as string[]
      const keywordStart = indent!.length + (created?.length ?? 0)
      appear(name!, keyword as ParticipantKind, { line: index, keywordStart, keywordEnd: keywordStart + keyword!.length, idEnd: keywordStart + keyword!.length + space!.length + name!.length, ...alias && { alias } }, !!created)
      if (opened && !created) { topEnd = index + 1; continue }
      opened = false; lifecycle = created ? index : undefined
      continue
    }
    if (inBox) { uncertain = true; inBox = false }
    if (opened && openingStatement.test(text)) { topEnd = index + 1; continue }
    opened = false
    const destroyed = destroy.exec(text)
    if (destroyed) {
      const ended = participants.get(destroyed[1]!)
      if (ended) participants.set(ended.id, { ...ended, destroyedAt: index })
      lifecycle = index; continue
    }
    const sent = message.exec(text)
    if (sent) {
      const [, indent, from, arrow, target, said] = sent as unknown as string[]
      const fromStart = indent!.length, arrowStart = text.indexOf(arrow!, fromStart + from!.length), toStart = text.indexOf(target!, arrowStart + arrow!.length)
      const colon = text.indexOf(':', toStart + target!.length), textStart = said ? text.indexOf(said, colon + 1) : text.trimEnd().length
      const to = target!.replace(/^[+-]\s*/, ''), marked = to !== target
      appear(from!); appear(to)
      messages.push({ line: index, from: from!, to, arrow: arrow!, fromStart, fromEnd: fromStart + from!.length, arrowStart, arrowEnd: arrowStart + arrow!.length,
        toStart, toEnd: toStart + target!.length, text: said!, textStart, textEnd: textStart + said!.length, ...marked && { marked }, ...lifecycle !== undefined && { lifecycle } })
      lifecycle = undefined
      continue
    }
    lifecycle = undefined
    const noted = note.exec(text)
    if (noted) { for (const name of noted[1]!.split(',')) appear(name.trim()); continue }
    // A line naming participants or sending a message in a way this reading does not know (`participant Alice Smith`, `A@{ … }`).
    if (!known.test(text)) uncertain = true
  }
  return { participants: [...participants.values()], messages, topEnd, uncertain }
}

const indentAt = (source: string, line: number) => source.split('\n')[line]?.match(/^\s*/)![0] || '  '

export const messageStyle = (arrow: string): { line: MessageLine; head: MessageHead } => ({
  line: arrow.includes('--') ? 'dotted' : 'solid',
  head: arrow.startsWith('<<') ? 'both' : arrow.endsWith('>>') ? 'arrow' : arrow.endsWith('x') ? 'cross' : arrow.endsWith(')') ? 'async' : 'open',
})
const arrowOf: Record<MessageLine, Record<MessageHead, string>> = {
  solid: { arrow: '->>', open: '->', cross: '-x', async: '-)', both: '<<->>' },
  dotted: { arrow: '-->>', open: '-->', cross: '--x', async: '--)', both: '<<-->>' },
}

/** The source with a message drawn another way (`->>` → `-->>`, `-x`…). */
export function restyleMessage(source: string, index: number, change: { line?: MessageLine; head?: MessageHead }): string | undefined {
  const sent = readSequence(source)?.messages[index]
  if (!sent) return undefined
  const style = messageStyle(sent.arrow), arrow = arrowOf[change.line ?? style.line][change.head ?? style.head]
  return replaceLine(source, sent.line, text => text.slice(0, sent.arrowStart) + arrow + text.slice(sent.arrowEnd))
}

/**
 * A message whose place and direction the diagram depends on: it switches an activation (`+`, `-`), or it makes or ends a participant
 * (right after `create`, `destroy`). Turning it round, moving or removing it would leave the diagram one Mermaid refuses.
 */
export const fixedMessage = (sent: SequenceMessage) => !!sent.marked || sent.lifecycle !== undefined

/** The source with a message going the other way: its sender and receiver change places. Undefined for a fixed message. */
function reverseLine(source: string, index: number): string | undefined {
  const sent = readSequence(source)?.messages[index]
  if (!sent || fixedMessage(sent)) return undefined
  return replaceLine(source, sent.line, text => text.slice(0, sent.fromStart) + sent.to + text.slice(sent.fromEnd, sent.toStart) + sent.from + text.slice(sent.toEnd))
}

/** The source with a message's text written anew; what would end it (`#`, `;`…) as entity codes. */
export function renameMessage(source: string, index: number, said: string): string | undefined {
  const sent = readSequence(source)?.messages[index]
  if (!sent) return undefined
  return replaceLine(source, sent.line, text => `${text.slice(0, sent.textStart).replace(/:\s*$/, ': ')}${diagramText(said)}${text.slice(sent.textEnd)}`.replace(/:\s+$/, ':'))
}

/** The source with one end of a message on another participant (itself: a message to itself). Undefined for a fixed message. */
function reconnectLine(source: string, index: number, end: 'from' | 'to', id: string): string | undefined {
  const sequence = readSequence(source), sent = sequence?.messages[index]
  if (!sequence || !sent || fixedMessage(sent) || !sequence.participants.some(participant => participant.id === id)) return undefined
  const [start, finish] = end === 'from' ? [sent.fromStart, sent.fromEnd] : [sent.toStart, sent.toEnd]
  return replaceLine(source, sent.line, text => text.slice(0, start) + id + text.slice(finish))
}

/** The source without a message (its line). Undefined for a fixed message. */
function removeLine(source: string, index: number): string | undefined {
  const sent = readSequence(source)?.messages[index]
  return sent && !fixedMessage(sent) ? source.split('\n').filter((_, line) => line !== sent.line).join('\n') : undefined
}

/**
 * The source with a message one line up or down (`by` -1 or 1): it changes places with the line next to it, so it can leave or enter
 * a block (`loop`, `alt`, `end`). Never into the opening declarations, which set the participants' order, nor for or past a fixed
 * message or its `create`/`destroy` line. With the message's new index.
 */
function moveLine(source: string, index: number, by: -1 | 1): { source: string; index: number } | undefined {
  const sequence = readSequence(source), sent = sequence?.messages[index]
  if (!sequence || !sent || fixedMessage(sent)) return undefined
  const lines = source.split('\n')
  let other = sent.line + by
  while (other >= 0 && other < lines.length && !lines[other]!.trim()) other += by
  if (other < sequence.topEnd || other >= lines.length) return undefined
  if (/^\s*(?:create\s|destroy\s)/.test(lines[other]!) || sequence.messages.some(item => item.line === other && item.lifecycle !== undefined)) return undefined
  ;[lines[sent.line], lines[other]] = [lines[other]!, lines[sent.line]!]
  // It passed a message (they changed places) or another line (its index stays).
  return { source: lines.join('\n'), index: sequence.messages.some(item => item.line === other) ? index + by : index }
}

/**
 * The source with a new message from `from` to `to` (one participant: to itself), drawn just above the message `before` (its index;
 * undefined: after all of them), and that message's index. `outside`: how many edges of blocks (an opening such as `loop`, an `else`,
 * an `end`) the drawing has between where it was dropped and that message (or the end): it goes above as many of their lines, out of a
 * block above its first message or into one below its last.
 */
function addLine(source: string, from: string, to: string, before: number | undefined, said: string, outside = 0): { source: string; index: number } | undefined {
  const sequence = readSequence(source)
  if (!sequence) return undefined
  const next = before === undefined ? undefined : sequence.messages[before]
  const lines = source.split('\n')
  while (!next && lines.length && !lines[lines.length - 1]!.trim()) lines.pop()
  // Above a message that makes or ends a participant it goes above that `create`/`destroy` line, which the message has to follow.
  const place = next ? next.lifecycle ?? next.line : lines.length
  let at = place
  for (let line = at - 1, left = outside; left > 0 && line >= sequence.topEnd; line--) {
    const text = lines[line]!
    if (!text.trim() || comment.test(text) || note.test(text) || activation.test(text)) continue
    if (!blockEdge.test(text)) break
    at = line; left--
  }
  // Above a message it takes its indent; out of a block above its opening the opening's; else the line's above it (after all, an `end`
  // closing a block, not a message in it; into a block above its `end`, its last line).
  const indent = next && at === place ? indentAt(source, next.line) : at < lines.length && blockOpening.test(lines[at]!) ? indentAt(source, at)
    : at - 1 > 0 ? indentAt(source, at - 1) : '  '
  lines.splice(at, 0, `${indent}${from}->>${to}: ${diagramText(said)}`)
  return { source: lines.join('\n'), index: next ? before! : sequence.messages.length }
}

/**
 * The source where every participant up to `upTo` (in the drawn order) is declared among the opening lines: a declaration added there
 * keeps the order. A participant made by `create` keeps its own line. Undefined when `upTo` is no participant, or when declarations
 * would have to be added while the reading is uncertain or one before it is made later (either could change the order).
 */
function declaredUpTo(source: string, upTo: string): string | undefined {
  const sequence = readSequence(source)
  const until = sequence?.participants.findIndex(participant => participant.id === upTo) ?? -1
  if (!sequence || until < 0) return undefined
  if (sequence.participants[until]!.created) return source
  const before = sequence.participants.slice(0, until + 1)
  const missing = before.filter(participant => participant.declaredAt === undefined || participant.declaredAt >= sequence.topEnd)
  if (!missing.length) return source
  if (sequence.uncertain || before.some(participant => participant.created)) return undefined
  const lines = source.split('\n'), indent = indentAt(source, sequence.messages[0]?.line ?? sequence.topEnd)
  lines.splice(sequence.topEnd, 0, ...missing.map(participant => `${indent}${participant.kind} ${participant.id}`))
  return lines.join('\n')
}

/** The source with a participant shown under another name: its declaration's alias (`participant K as Klient`), added if need be. */
export function renameParticipant(source: string, name: string, label: string): string | undefined {
  const declared = declaredUpTo(source, name), written = diagramText(label)
  const participant = declared === undefined ? undefined : readSequence(declared)?.participants.find(item => item.id === name)
  if (!declared || !participant?.declaration || !written) return undefined
  const { line, idEnd } = participant.declaration
  return replaceLine(declared, line, text => `${text.slice(0, idEnd)}${written === name ? '' : ` as ${written}`}`)
}

/** The source with a participant drawn as a box or as a figure (`participant` ↔ `actor`). */
export function setParticipantKind(source: string, name: string, kind: ParticipantKind): string | undefined {
  const declared = declaredUpTo(source, name)
  const participant = declared === undefined ? undefined : readSequence(declared)?.participants.find(item => item.id === name)
  if (!declared || !participant?.declaration) return undefined
  const { line, keywordStart, keywordEnd } = participant.declaration
  return replaceLine(declared, line, text => text.slice(0, keywordStart) + kind + text.slice(keywordEnd))
}

/** The source with a new participant drawn right after `after`, and its id (unused so far). */
export function addParticipant(source: string, after: string, label: string): { source: string; id: string } | undefined {
  const declared = declaredUpTo(source, after)
  const sequence = declared === undefined ? undefined : readSequence(declared), previous = sequence?.participants.find(item => item.id === after)
  // After one made by `create` the new one would come between it and the message that makes it.
  if (!declared || !sequence || previous?.declaredAt === undefined || previous.created) return undefined
  const added = freeName(declared, 'P', sequence.participants.length + 1), lines = declared.split('\n'), line = previous.declaredAt
  lines.splice(line + 1, 0, `${lines[line]!.match(/^\s*/)![0]}participant ${added} as ${diagramText(label)}`)
  return { source: lines.join('\n'), id: added }
}

/**
 * The source without a participant: its declarations, its messages, its notes, its activations. Undefined when a line still names it
 * with others (`Note over A,B`), or when a message it takes along switches an activation or makes or ends another participant: the
 * source has to change those.
 */
function removeParticipantLines(source: string, name: string): string | undefined {
  const sequence = readSequence(source)
  if (!sequence?.participants.some(item => item.id === name)) return undefined
  const escaped = escapeRegExp(name)
  const own = new RegExp(String.raw`^\s*(?:(?:create\s+)?(?:participant|actor)\s+${escaped}(?:\s+as\b.*)?|(?:activate|deactivate|destroy)\s+${escaped}|links?\s+${escaped}\s*:.*|note\s+(?:left\s+of|right\s+of|over)\s+${escaped}\s*:.*)\s*$`, 'iu')
  const lines = source.split('\n'), gone = new Set(lines.flatMap((text, line) => own.test(text) ? [line] : []))
  const taken = sequence.messages.filter(item => item.from === name || item.to === name)
  if (taken.some(item => item.marked || (item.lifecycle !== undefined && !gone.has(item.lifecycle)))) return undefined
  for (const item of taken) gone.add(item.line)
  const result = lines.filter((_, line) => !gone.has(line)).join('\n')
  return readSequence(result)?.participants.some(item => item.id === name) ? undefined : result
}

/**
 * Mermaid's rule for participants made and ended in the course of a diagram: one made by `create` takes part only from the message
 * that makes it on, one ended by `destroy` only up to the message that ends it.
 */
function withinLifetimes(sequence: Sequence): boolean {
  return sequence.participants.every(participant => {
    const involved = sequence.messages.filter(item => item.from === participant.id || item.to === participant.id)
    const made = participant.created ? sequence.messages.find(item => item.lifecycle === participant.declaredAt) : undefined
    const ended = participant.destroyedAt === undefined ? undefined : sequence.messages.find(item => item.lifecycle === participant.destroyedAt)
    return (!participant.created || (!!made && involved.every(item => item.line >= made.line)))
      && (participant.destroyedAt === undefined || (!!ended && involved.every(item => item.line <= ended.line)))
  })
}

const orderOf = (source: string | undefined) => source === undefined ? undefined : readSequence(source)?.participants.map(participant => participant.id)
const sameOrder = (order: readonly string[] | undefined, expected: readonly string[]) => !!order && order.length === expected.length && order.every((id, at) => id === expected[at])

/**
 * An edit that keeps the participants Mermaid draws, in their order (`expected`, the present one unless the edit adds or removes
 * one). Mermaid orders them by their first appearance, so a message turned round, moved, removed or added above others can move or
 * drop one: then as few participants as needed are declared among the opening lines first, and the edit is made on that. Undefined
 * when they cannot be (one made later by `create`), when the result breaks a participant's lifetime (withinLifetimes), or when the
 * reading is uncertain (a participant it does not see could move).
 */
function keepingOrder<T>(source: string, edit: (source: string) => T | undefined, sourceOf: (value: T) => string, expected = orderOf(source) ?? []): T | undefined {
  if (readSequence(source)?.uncertain) return undefined
  const fits = (result: T | undefined): result is T => {
    const read = result === undefined ? undefined : readSequence(sourceOf(result))
    return !!read && sameOrder(read.participants.map(participant => participant.id), expected) && withinLifetimes(read)
  }
  const direct = edit(source)
  if (direct === undefined || fits(direct)) return direct
  for (const id of expected) {
    const declared = declaredUpTo(source, id)
    if (declared === undefined) return undefined
    const result = declared === source ? undefined : edit(declared)
    if (fits(result)) return result
  }
  return undefined
}
const itself = (source: string) => source

/** The source with a message going the other way: its sender and receiver change places. Undefined for a fixed message. */
export const reverseMessage = (source: string, index: number) => keepingOrder(source, next => reverseLine(next, index), itself)
/** The source with one end of a message on another participant (the same one at both ends: a message to itself); see reconnectLine. */
export const reconnectMessage = (source: string, index: number, end: 'from' | 'to', id: string) => keepingOrder(source, next => reconnectLine(next, index, end, id), itself)
/** The source without a message (its line). Undefined for a fixed message. */
export const removeMessage = (source: string, index: number) => keepingOrder(source, next => removeLine(next, index), itself)
/** The source with a message one line up or down (`by` -1 or 1), and its new index; see moveLine. */
export const moveMessage = (source: string, index: number, by: -1 | 1) => keepingOrder(source, next => moveLine(next, index, by), moved => moved.source)
/** The source with a new message from `from` to `to` above the message `before` (undefined: after all), and its index; see addLine. */
export const addMessage = (source: string, from: string, to: string, before: number | undefined, said: string, outside = 0) =>
  keepingOrder(source, next => addLine(next, from, to, before, said, outside), added => added.source)
/**
 * The source without a participant, its messages, notes and activations (removeParticipantLines); the others stay, in their order,
 * even one that appeared only in its messages.
 */
export const removeParticipant = (source: string, name: string) =>
  keepingOrder(source, next => removeParticipantLines(next, name), itself, orderOf(source)?.filter(id => id !== name))
