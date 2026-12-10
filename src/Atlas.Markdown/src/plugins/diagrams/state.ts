// A light reading of a Mermaid state diagram, as flowchart.ts reads a flowchart: its states and transitions with the place of each in
// the text, so a gesture in the drawing becomes one text edit of the source. Not a parser: a line it does not follow makes the reading
// uncertain, and Mermaid stays the judge (state.mermaid.test.ts holds the reading against its own model).
import { diagramText, dropLines, escapeRegExp, freeName, indentOf, relabelLine, replaceLine } from './textEdits'

export type StateKind = 'state' | 'start' | 'end' | 'choice' | 'fork' | 'join' | 'composite'
/** A text inside a line: 0-based line, columns of the text itself. */
export interface StateText { readonly line: number; readonly start: number; readonly end: number; readonly text: string }
export interface StateNode {
  /** Mermaid's id: the name, or `root_start` / `Parent_end` for a `[*]` of that scope. */
  readonly id: string
  readonly kind: StateKind
  /** The composite state it is written in, or `root`. Only the states of the root are edited structurally. */
  readonly scope: string
  /** The line (0-based) it is first written on. */
  readonly line: number
  /** `state "Text" as id`: the text Mermaid draws it by. */
  readonly alias?: StateText
  /** `id : text` lines; the first one is the text of a state without an alias. */
  readonly descriptions: readonly StateText[]
}
export interface StateTransition {
  readonly from: string
  readonly to: string
  readonly scope: string
  /** 0-based line. */
  readonly line: number
  /** Mermaid's `edge<counter>`: one count for every transition and every note before it, nested states in place. */
  readonly counter: number
  /** Where its two ends are written, each with its `:::class`. */
  readonly fromStart: number; readonly fromEnd: number; readonly toStart: number; readonly toEnd: number
  readonly label?: { readonly colon: number; readonly start: number; readonly end: number; readonly text: string }
}
export interface StateDiagram {
  readonly direction?: string
  readonly nodes: ReadonlyMap<string, StateNode>
  readonly transitions: readonly StateTransition[]
  /** A line this reading cannot follow could name a state or count as a transition: nothing that depends on them is offered. */
  readonly uncertain: boolean
}

// Only `stateDiagram-v2`: the old `stateDiagram` is drawn by another renderer, which numbers and names its parts otherwise.
const header = /^\s*stateDiagram-v2\s*$/
const comment = /^\s*%%/
// Mermaid's state id: no space, colon, dash or brace.
const id = String.raw`\[\*\]|[^\s:{}"\-<>]+`
const relation = new RegExp(String.raw`^(\s*)(${id})(:::[\w-]+)?\s*-->\s*(${id})(:::[\w-]+)?\s*(?::(.*))?$`, 'du')
const aliased = new RegExp(String.raw`^(\s*)state\s+"([^"]*)"\s+as\s+([^\s:{}"\-<>]+)\s*(\{)?\s*$`, 'u')
const special = new RegExp(String.raw`^\s*state\s+([^\s:{}"\-<>]+)\s+(?:<<|\[\[)(choice|fork|join)(?:>>|\]\])\s*$`, 'u')
const composite = new RegExp(String.raw`^\s*state\s+([^\s:{}"\-<>]+)\s*\{\s*$`, 'u')
const described = new RegExp(String.raw`^\s*([^\s:{}"\-<>]+)\s*:(.*)$`, 'u')
const mention = new RegExp(String.raw`^\s*([^\s:{}"\-<>]+)(?::::[\w-]+)?\s*$`, 'u')
const noteOf = new RegExp(String.raw`^\s*note\s+(?:left|right)\s+of\s+([^\s:{}"\-<>]+)\s*(:.*)?$`, 'iu')
// Statements that name no state and count nothing.
const known = /^\s*(?:direction\s|classDef\s|class\s|style\s|accTitle\s*:|accDescr\s*:|scale\s|hide\s|click\s|--\s*$|\}\s*$)/

let lastReading: { source: string; diagram: StateDiagram | undefined } | undefined

/** The state diagram a source holds, or undefined for another kind of diagram. */
export function readState(source: string): StateDiagram | undefined {
  if (lastReading?.source !== source) lastReading = { source, diagram: parseState(source) }
  return lastReading.diagram
}

function parseState(source: string): StateDiagram | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !comment.test(line))
  if (headerIndex < 0 || !header.test(lines[headerIndex]!)) return undefined
  const nodes = new Map<string, StateNode>(), transitions: StateTransition[] = []
  let uncertain = false, direction: string | undefined, counter = 0, inNote = false
  const scopes = ['root']
  const scope = () => scopes[scopes.length - 1]!
  const touch = (name: string, line: number, kind: StateKind = 'state', patch: Partial<Pick<StateNode, 'alias'>> & { description?: StateText } = {}) => {
    const known = nodes.get(name), { description, ...rest } = patch
    const base: StateNode = known ?? { id: name, kind, scope: scope(), line, descriptions: [] }
    nodes.set(name, { ...base, ...kind !== 'state' && { kind }, ...rest, descriptions: description ? [...base.descriptions, description] : base.descriptions })
  }
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (inNote) { if (/^\s*end\s+note\s*$/i.test(text)) inNote = false; continue }
    if (!text.trim() || comment.test(text)) continue
    // Statements joined by `;` (an entity code such as `#59;` aside) are not split here.
    if (text.replace(/#\w+;/g, '').includes(';')) { uncertain = true; continue }
    let match: RegExpExecArray | null
    if ((match = relation.exec(text))) {
      const [, , from, , to, , said] = match as unknown as string[], at = match.indices!
      const [fromId, toId] = [from === '[*]' ? `${scope()}_start` : from!, to === '[*]' ? `${scope()}_end` : to!]
      touch(fromId, index, from === '[*]' ? 'start' : 'state'); touch(toId, index, to === '[*]' ? 'end' : 'state')
      let label: StateTransition['label']
      if (said !== undefined) {
        // The colon right before the label, which may itself begin with one (`A --> B :: x` is labelled `: x`).
        const colon = at[6]![0] - 1, start = colon + 1 + (said.length - said.trimStart().length), end = colon + 1 + said.trimEnd().length
        label = { colon, start, end: Math.max(start, end), text: said.trim() }
      }
      transitions.push({ from: fromId, to: toId, scope: scope(), line: index, counter: counter++, fromStart: at[2]![0], fromEnd: (at[3] ?? at[2])![1], toStart: at[4]![0], toEnd: (at[5] ?? at[4])![1], ...label && { label } })
    } else if ((match = aliased.exec(text))) {
      const [, , said, name, open] = match as unknown as string[], start = text.indexOf('"') + 1
      touch(name!, index, open ? 'composite' : 'state', { alias: { line: index, start, end: start + said!.length, text: said! } })
      if (open) scopes.push(name!)
    } else if ((match = special.exec(text))) touch(match[1]!, index, match[2] as StateKind)
    else if ((match = composite.exec(text))) { touch(match[1]!, index, 'composite'); scopes.push(match[1]!) }
    else if (/^\s*\}\s*$/.test(text)) { if (scopes.length > 1) scopes.pop(); else uncertain = true }
    else if ((match = noteOf.exec(text))) { touch(match[1]!, index); counter++; inNote = !match[2] }
    else if ((match = /^\s*direction\s+(TB|BT|RL|LR)\s*$/.exec(text))) { if (scopes.length === 1) direction = match[1] }
    else if (known.test(text)) continue
    else if ((match = described.exec(text))) {
      const colon = text.indexOf(':'), said = match[2]!, start = colon + 1 + (said.length - said.trimStart().length)
      touch(match[1]!, index, 'state', { description: { line: index, start, end: start + said.trim().length, text: said.trim() } })
    } else if ((match = mention.exec(text))) touch(match[1]!, index)
    else uncertain = true
  }
  // A block left open (a `{` without its `}`, a note without its end) is a source nothing is to be read from.
  if (scopes.length > 1 || inNote) uncertain = true
  return { direction, nodes, transitions, uncertain }
}

/** A `[*]`: the start or the end of a scope. */
const bracket = (diagram: StateDiagram, name: string) => { const kind = diagram.nodes.get(name)?.kind; return kind === 'start' || kind === 'end' }
/** How a state is written in a transition: `[*]` for the start or end of its scope. */
const written = (diagram: StateDiagram, name: string) => bracket(diagram, name) ? '[*]' : name
const named = (source: string, name: string) => !!readState(source)?.nodes.has(name)

/** A node a transition may begin or end on, in the root of the diagram: a state, or its `[*]` (a start only begins, an end only ends). */
export function canJoin(diagram: StateDiagram, name: string, end: 'from' | 'to'): boolean {
  const node = diagram.nodes.get(name)
  return !!node && node.scope === 'root' && node.kind !== 'composite' && (node.kind === 'start' ? end === 'from' : node.kind === 'end' ? end === 'to' : true)
}

/** The text a state is drawn with: its alias, its single description, or its name. */
export const stateLabel = (node: StateNode) => node.alias?.text ?? node.descriptions[0]?.text ?? node.id
/**
 * Its text is written so that one field cannot change it: a fork, a choice, a composite, an alias with a description, several descriptions;
 * in a source the reading cannot follow also a state with no text of its own, as one it did not see could stand beside a new alias.
 */
export const stateFixed = (node: StateNode, uncertain = false) =>
  node.kind !== 'state' || node.descriptions.length > (node.alias ? 0 : 1) || uncertain && !node.alias && !node.descriptions.length

/**
 * The source with a state drawn under another text: its `state "Text" as id` (written above the line that first names it when it has
 * none), or its one `id : text`. Undefined for a state whose text is fixed (see stateFixed).
 */
export function renameState(source: string, name: string, text: string): string | undefined {
  const diagram = readState(source), node = diagram?.nodes.get(name), next = diagramText(text)
  if (!node || stateFixed(node, diagram!.uncertain) || !next) return undefined
  const span = node.alias ?? node.descriptions[0]
  if (span) return replaceLine(source, span.line, line => line.slice(0, span.start) + next + line.slice(span.end))
  // Above its first line, never below it: that line may be the one that opens a note, whose text would take the new line.
  return replaceLine(source, node.line, line => `${line.match(/^\s*/)![0]}state "${next}" as ${name}\n${line}`)
}

const transitionAt = (diagram: StateDiagram | undefined, from: string, to: string, index: number) =>
  diagram?.transitions.filter(item => item.from === from && item.to === to)[index]

/** The source with a transition labelled; an empty text removes the label. */
export function renameTransition(source: string, from: string, to: string, index: number, text: string): string | undefined {
  const transition = transitionAt(readState(source), from, to, index)
  return transition && relabelLine(source, transition, text)
}

/** The source without a transition (its line); a state only that line named stays, on a line of its own. */
export function removeTransition(source: string, from: string, to: string, index: number): string | undefined {
  const diagram = readState(source), transition = transitionAt(diagram, from, to, index)
  return diagram && transition ? dropLines(source.split('\n'), new Set([transition.line]), [from, to].filter(name => !bracket(diagram, name)), name => name, named) : undefined
}

/** The source with a transition going the other way (its two ends change places with their `:::class`). Undefined for one written with `[*]`. */
export function reverseTransition(source: string, from: string, to: string, index: number): string | undefined {
  const diagram = readState(source), transition = transitionAt(diagram, from, to, index)
  if (!diagram || !transition || bracket(diagram, from) || bracket(diagram, to)) return undefined
  const { fromStart, fromEnd, toStart, toEnd } = transition
  return replaceLine(source, transition.line, line => line.slice(0, fromStart) + line.slice(toStart, toEnd) + line.slice(fromEnd, toStart) + line.slice(fromStart, fromEnd) + line.slice(toEnd))
}

/**
 * The source with one end of a transition on another state (or `[*]`). The state it leaves stays, with its `:::class`, on a line of its
 * own when the source would no longer name it. Undefined where Mermaid's scopes or a `[*]` would not hold.
 */
export function reconnectTransition(source: string, from: string, to: string, index: number, end: 'from' | 'to', name: string): string | undefined {
  const diagram = readState(source), transition = transitionAt(diagram, from, to, index)
  if (!diagram || diagram.uncertain || !transition || transition.scope !== 'root' || !canJoin(diagram, name, end)) return undefined
  const [start, finish] = end === 'from' ? [transition.fromStart, transition.fromEnd] : [transition.toStart, transition.toEnd], left = end === 'from' ? from : to
  const lines = source.split('\n'), text = lines[transition.line]!
  lines[transition.line] = text.slice(0, start) + written(diagram, name) + text.slice(finish)
  if (left !== name && !bracket(diagram, left) && !named(lines.join('\n'), left)) lines.splice(transition.line + 1, 0, text.match(/^\s*/)![0] + text.slice(start, finish))
  return lines.join('\n')
}

/** The source with one more transition, appended (both ends in the root of the diagram). */
export function connectStates(source: string, from: string, to: string): string | undefined {
  const diagram = readState(source)
  if (!diagram || diagram.uncertain || !canJoin(diagram, from, 'from') || !canJoin(diagram, to, 'to')) return undefined
  return `${source.trimEnd()}\n${indentOf(source)}${written(diagram, from)} --> ${written(diagram, to)}`
}

/** The source with a new state after `from` (or before it) and its id (unused so far): its text and its transition. */
export function addState(source: string, from: string, label: string, before = false): { source: string; id: string } | undefined {
  const diagram = readState(source)
  if (!diagram || diagram.uncertain || !canJoin(diagram, from, before ? 'to' : 'from')) return undefined
  const added = freeName(source, 'N', diagram.nodes.size + 1), indent = indentOf(source), start = written(diagram, from)
  return { id: added, source: `${source.trimEnd()}\n${indent}state "${diagramText(label)}" as ${added}\n${indent}${before ? `${added} --> ${start}` : `${start} --> ${added}`}` }
}

/**
 * The source without a state: its transitions, its text, its notes and its `class` and `style` lines; the states those transitions
 * joined it to stay. Undefined for a state in a composite, a composite itself, a `[*]`, or when the source still names it afterwards
 * (a line this reading does not follow).
 */
export function removeState(source: string, name: string): string | undefined {
  const diagram = readState(source), node = diagram?.nodes.get(name)
  if (!diagram || diagram.uncertain || !node || node.scope !== 'root' || node.kind === 'composite' || node.kind === 'start' || node.kind === 'end') return undefined
  const touching = diagram.transitions.filter(item => item.from === name || item.to === name), gone = new Set(touching.map(item => item.line))
  for (const item of [node.alias, ...node.descriptions]) if (item) gone.add(item.line)
  const escaped = escapeRegExp(name)
  const own = new RegExp(String.raw`^\s*(?:state\s+${escaped}\s+(?:<<|\[\[)\w+(?:>>|\]\])|${escaped}(?::::[\w-]+)?|style\s+${escaped}\s.*|state\s+"[^"]*"\s+as\s+${escaped})\s*$`, 'u')
  // The text of a note is the note's, whichever state it is beside: only the note of this state goes, and no note is read as lines of states.
  let note: string | undefined
  const lines = source.split('\n').map((text, line) => {
    if (note !== undefined) { if (note === name) gone.add(line); if (/^\s*end\s+note\s*$/i.test(text)) note = undefined; return text }
    const noted = noteOf.exec(text)
    if (noted) { if (noted[1] === name) gone.add(line); if (!noted[2]) note = noted[1]; return text }
    if (own.test(text)) gone.add(line)
    // `class A,B cls` loses the name; a list that was only it goes.
    const classes = /^(\s*class\s+)(\S+)(\s+\S.*)$/.exec(text)
    if (!classes) return text
    const kept = classes[2]!.split(',').filter(item => item !== name)
    if (!kept.length) gone.add(line)
    return `${classes[1]}${kept.join(',')}${classes[3]}`
  })
  const neighbours = touching.flatMap(item => [item.from, item.to]).filter(other => other !== name && !bracket(diagram, other))
  const result = dropLines(lines, gone, neighbours, other => other, named)
  // A node still named somewhere this does not read is left to the source rather than half removed.
  return named(result, name) ? undefined : result
}
