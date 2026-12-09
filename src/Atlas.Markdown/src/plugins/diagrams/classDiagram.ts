// A light reading of a Mermaid class diagram, as flowchart.ts reads a flowchart: its classes and relations with the place of each in the
// text, so a gesture in the drawing becomes one text edit of the source. Not a parser: a line it does not follow makes the reading
// uncertain, and Mermaid stays the judge (classDiagram.mermaid.test.ts holds the reading against its own model).
import { diagramText, dropLines, escapeRegExp, freeName, indentOf, relabelLine, replaceLine } from './textEdits'

export type RelationKind = 'inheritance' | 'composition' | 'aggregation' | 'association' | 'dependency' | 'realization' | 'link' | 'dashed'
/** A text inside a line: 0-based line, columns of the text itself. */
export interface ClassText { readonly line: number; readonly start: number; readonly end: number; readonly text: string }
export interface ClassNode {
  readonly id: string
  /** The line (0-based) it is first written on. */
  readonly line: number
  /** `class id["Text"]`: the text Mermaid draws it by, and the place of its declaration (`class id`) when it has one. */
  readonly label?: ClassText
  readonly declaration?: { readonly line: number; readonly idEnd: number; readonly generic: boolean }
  /** `class id {` … `}`: the lines of its body, which go with it. */
  readonly body?: { readonly first: number; readonly last: number }
}
export interface ClassRelation {
  readonly from: string
  readonly to: string
  readonly line: number
  /** Mermaid's `id_<from>_<to>_<number>`: the 1-based place among the relations. */
  readonly number: number
  readonly fromStart: number; readonly fromEnd: number; readonly toStart: number; readonly toEnd: number
  /** The link as written (`<|--`, `..>`) and where; its kind is undefined for a link with a mark at both ends. */
  readonly link: string; readonly linkStart: number; readonly linkEnd: number
  readonly kind?: RelationKind
  /** The end its one mark stands on. */
  readonly side?: 'left' | 'right'
  readonly label?: { readonly colon: number; readonly start: number; readonly end: number; readonly text: string }
}
export interface ClassDiagram {
  readonly direction?: string
  readonly nodes: ReadonlyMap<string, ClassNode>
  readonly relations: readonly ClassRelation[]
  /** A line this reading cannot follow could name a class or count as a relation: nothing that depends on them is offered. */
  readonly uncertain: boolean
}

const header = /^\s*classDiagram(?:-v2)?\s*$/
const comment = /^\s*%%/
const name = String.raw`[\p{L}\p{N}_$]+`
const relation = new RegExp(String.raw`^(\s*)(${name})(?:\s*"[^"]*")?\s*(<\||\*|o|<)?(--|\.\.)(\|>|\*|o(?![\p{L}\p{N}_$])|>)?\s*(?:"[^"]*"\s*)?(${name})\s*(?::(.*))?$`, 'du')
const declared = new RegExp(String.raw`^(\s*)class\s+(${name})(~[^~]*~)?(?:\["([^"]*)"\])?(?::::[\w-]+)?\s*(\{)?\s*$`, 'u')
const annotated = new RegExp(String.raw`^\s*<<[^>]*>>\s*(${name})\s*$`, 'u')
const member = new RegExp(String.raw`^\s*(${name})\s*:(.*)$`, 'u')
const noteFor = new RegExp(String.raw`^\s*note\s+for\s+(${name})\s+"`, 'u')
const styled = new RegExp(String.raw`^\s*(?:style|link|click|callback|cssClass)\s+"?(${name})`, 'u')
// Statements that name no class and count nothing.
const known = /^\s*(?:direction\s|classDef\s|accTitle\s*:|accDescr\s*:|note\s+")/

const kindOf = (left: string | undefined, line: string, right: string | undefined): RelationKind | undefined => {
  if (left && right) return undefined
  const mark = left ?? right, dotted = line === '..'
  if (!mark) return dotted ? 'dashed' : 'link'
  if (mark === '<|' || mark === '|>') return dotted ? 'realization' : 'inheritance'
  if (mark === '<' || mark === '>') return dotted ? 'dependency' : 'association'
  return dotted ? undefined : mark === '*' ? 'composition' : 'aggregation'
}

let lastReading: { source: string; diagram: ClassDiagram | undefined } | undefined

/** The class diagram a source holds, or undefined for another kind of diagram. */
export function readClasses(source: string): ClassDiagram | undefined {
  if (lastReading?.source !== source) lastReading = { source, diagram: parseClasses(source) }
  return lastReading.diagram
}

function parseClasses(source: string): ClassDiagram | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !comment.test(line))
  if (headerIndex < 0 || !header.test(lines[headerIndex]!)) return undefined
  const nodes = new Map<string, ClassNode>(), relations: ClassRelation[] = []
  let uncertain = false, direction: string | undefined, body: { id: string; first: number } | undefined, depth = 0
  const touch = (id: string, line: number, patch: Partial<ClassNode> = {}) => { nodes.set(id, { ...nodes.get(id) ?? { id, line }, ...patch }) }
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (body) {
      if (/^\s*\}\s*$/.test(text)) { touch(body.id, index, { body: { first: body.first, last: index } }); body = undefined }
      continue
    }
    if (!text.trim() || comment.test(text)) continue
    let match: RegExpExecArray | null
    if ((match = declared.exec(text))) {
      const [, , id, generic, said, open] = match as unknown as string[]
      const idEnd = text.indexOf(id!, text.indexOf('class') + 5) + id!.length + (generic?.length ?? 0), start = said === undefined ? 0 : text.indexOf('["') + 2
      touch(id!, index, { declaration: { line: index, idEnd, generic: !!generic }, ...said !== undefined && { label: { line: index, start, end: start + said.length, text: said } } })
      if (open) body = { id: id!, first: index }
    } else if ((match = relation.exec(text))) {
      const [, , from, left, line, right, to, said] = match as unknown as string[]
      const indices = match.indices!, [fromStart] = indices[2]!, [toStart, toEnd] = indices[6]!
      const linkStart = indices[3]?.[0] ?? indices[4]![0], linkEnd = indices[5]?.[1] ?? indices[4]![1]
      for (const id of [from!, to!]) if (!nodes.has(id)) touch(id, index)
      let label: ClassRelation['label']
      if (said !== undefined) {
        const colon = text.lastIndexOf(':', text.length - said.length), start = colon + 1 + (said.length - said.trimStart().length)
        label = { colon, start, end: Math.max(start, colon + 1 + said.trimEnd().length), text: said.trim() }
      }
      relations.push({ from: from!, to: to!, line: index, number: relations.length + 1, fromStart, fromEnd: fromStart + from!.length, toStart, toEnd, link: text.slice(linkStart, linkEnd), linkStart, linkEnd,
        ...kindOf(left, line!, right) && { kind: kindOf(left, line!, right) }, ...!left !== !right && { side: left ? 'left' as const : 'right' as const }, ...label && { label } })
    } else if (/^\s*namespace\s+\S+\s*\{\s*$/.test(text)) depth++
    else if (/^\s*\}\s*$/.test(text)) { if (depth > 0) depth--; else uncertain = true }
    else if ((match = /^\s*direction\s+(TB|BT|RL|LR)\s*$/.exec(text))) direction = match[1]
    else if ((match = annotated.exec(text))) touch(match[1]!, index)
    // A note or a style names a class without making one.
    else if (noteFor.test(text) || styled.test(text) || known.test(text)) continue
    else if ((match = member.exec(text))) touch(match[1]!, index)
    else uncertain = true
  }
  if (body || depth > 0) uncertain = true
  return { direction, nodes, relations, uncertain }
}

const named = (source: string, name: string) => !!readClasses(source)?.nodes.has(name)

/** How a kind of relation is written: its line and its mark at the left and at the right end. */
const kinds: Record<RelationKind, { line: '--' | '..'; left: string; right: string }> = {
  inheritance: { line: '--', left: '<|', right: '|>' }, composition: { line: '--', left: '*', right: '*' }, aggregation: { line: '--', left: 'o', right: 'o' },
  association: { line: '--', left: '<', right: '>' }, dependency: { line: '..', left: '<', right: '>' }, realization: { line: '..', left: '<|', right: '|>' },
  link: { line: '--', left: '', right: '' }, dashed: { line: '..', left: '', right: '' },
}
const diamond = (kind: RelationKind | undefined) => kind === 'composition' || kind === 'aggregation'
/**
 * The link of a relation as written for a kind. A diamond stands at the first class (`Whole *-- Part`); an arrow or triangle stays at the
 * end it was (`Parent <|-- Child` keeps reading so) and else at the second class (`Child --|> Parent`).
 */
export function linkOf(kind: RelationKind, current?: ClassRelation): string {
  const { line, left, right } = kinds[kind]
  return diamond(kind) || (current?.side === 'left' && !diamond(current.kind)) ? `${left}${line}` : `${line}${right}`
}

/** The text a class is drawn with: its label, or its name. */
export const classLabel = (node: ClassNode) => node.label?.text ?? node.id

const relationAt = (diagram: ClassDiagram | undefined, from: string, to: string, index: number) =>
  diagram?.relations.filter(item => item.from === from && item.to === to)[index]

/**
 * The source with a class drawn under another text: its `class id["Text"]` (a declaration is added after the line that first writes
 * it when it has none). Undefined for a class with a generic, which this does not write a label beside.
 */
export function renameClass(source: string, id: string, text: string): string | undefined {
  const node = readClasses(source)?.nodes.get(id), next = diagramText(text)
  if (!node || !next || node.declaration?.generic) return undefined
  if (node.label) return replaceLine(source, node.label.line, line => line.slice(0, node.label!.start) + next + line.slice(node.label!.end))
  if (node.declaration) return replaceLine(source, node.declaration.line, line => `${line.slice(0, node.declaration!.idEnd)}["${next}"]${line.slice(node.declaration!.idEnd)}`)
  return replaceLine(source, node.line, line => `${line}\n${line.match(/^\s*/)![0]}class ${id}["${next}"]`)
}

/** The source with a relation labelled; an empty text removes the label. */
export function renameRelation(source: string, from: string, to: string, index: number, text: string): string | undefined {
  const relation = relationAt(readClasses(source), from, to, index)
  return relation && relabelLine(source, relation, text)
}

/** The source with a relation drawn as another kind (inheritance, composition…); undefined where it has a mark at both ends. */
export function retypeRelation(source: string, from: string, to: string, index: number, kind: RelationKind): string | undefined {
  const relation = relationAt(readClasses(source), from, to, index)
  if (!relation?.kind) return undefined
  // An `o` that touches a name would be read as part of it (`Ao--B`): the link stands apart from them.
  return replaceLine(source, relation.line, line => {
    const link = linkOf(kind, relation), before = line[relation.linkStart - 1], after = line[relation.linkEnd]
    return line.slice(0, relation.linkStart) + (link.startsWith('o') && before?.trim() ? ' ' : '') + link + (link.endsWith('o') && after?.trim() ? ' ' : '') + line.slice(relation.linkEnd)
  })
}

/** The source without a relation (its line); a class only that line named stays, declared on a line of its own. */
export function removeRelation(source: string, from: string, to: string, index: number): string | undefined {
  const relation = relationAt(readClasses(source), from, to, index)
  return relation ? dropLines(source.split('\n'), new Set([relation.line]), [from, to], name => `class ${name}`, named) : undefined
}

/** The source with a relation read the other way round: the two classes (and their cardinalities, which stay at their class) change places. */
export function reverseRelation(source: string, from: string, to: string, index: number): string | undefined {
  const relation = relationAt(readClasses(source), from, to, index)
  if (!relation) return undefined
  return replaceLine(source, relation.line, line => {
    // The cardinalities are the quoted strings around the link; each goes with its class.
    const before = line.slice(relation.fromEnd, relation.linkStart), after = line.slice(relation.linkEnd, relation.toStart)
    return line.slice(0, relation.fromStart) + to + after + line.slice(relation.linkStart, relation.linkEnd) + before + from + line.slice(relation.toEnd)
  })
}

/** The source with one end of a relation on another class. The class it leaves stays: declared on a line of its own when the source would no longer name it. */
export function reconnectRelation(source: string, from: string, to: string, index: number, end: 'from' | 'to', id: string): string | undefined {
  const diagram = readClasses(source), relation = relationAt(diagram, from, to, index)
  if (!diagram || diagram.uncertain || !relation || !diagram.nodes.has(id)) return undefined
  const [start, finish] = end === 'from' ? [relation.fromStart, relation.fromEnd] : [relation.toStart, relation.toEnd], left = end === 'from' ? from : to
  const lines = source.split('\n'), text = lines[relation.line]!
  lines[relation.line] = text.slice(0, start) + id + text.slice(finish)
  if (left !== id && !named(lines.join('\n'), left)) lines.splice(relation.line + 1, 0, `${text.match(/^\s*/)![0]}class ${left}`)
  return lines.join('\n')
}

/** The source with one more relation, appended (`from --> to`; an association by default, the kind the reader changes in its bar). */
export function connectClasses(source: string, from: string, to: string): string | undefined {
  const diagram = readClasses(source)
  if (!diagram || diagram.uncertain || !diagram.nodes.has(from) || !diagram.nodes.has(to)) return undefined
  return `${source.trimEnd()}\n${indentOf(source)}${from} --> ${to}`
}

/** The source with a new class after `from` (or before it) and its id (unused so far): its text and its relation. */
export function addClass(source: string, from: string, label: string, before = false): { source: string; id: string } | undefined {
  const diagram = readClasses(source)
  if (!diagram || diagram.uncertain || !diagram.nodes.has(from)) return undefined
  const id = freeName(source, 'N', diagram.nodes.size + 1), indent = indentOf(source)
  return { id, source: `${source.trimEnd()}\n${indent}class ${id}["${diagramText(label)}"]\n${indent}${before ? `${id} --> ${from}` : `${from} --> ${id}`}` }
}

/** The lines without a `namespace` that nothing is left in (Mermaid does not draw an empty one): it went with the last class it held. */
function withoutEmptyNamespaces(lines: string[]): string[] {
  const out: string[] = []
  for (let line = 0; line < lines.length; line++) {
    if (/^\s*namespace\s+\S+\s*\{\s*$/.test(lines[line]!)) {
      let end = line + 1
      while (end < lines.length && !lines[end]!.trim()) end++
      if (end < lines.length && /^\s*\}\s*$/.test(lines[end]!)) { line = end; continue }
    }
    out.push(lines[line]!)
  }
  return out
}

/**
 * The source without a class: its relations, its declaration and body, its members, annotation, notes and `style` lines; the classes
 * those relations joined it to stay. Undefined when the source still names it afterwards (a line this reading does not follow) or no class would be left.
 */
export function removeClass(source: string, id: string): string | undefined {
  const diagram = readClasses(source), node = diagram?.nodes.get(id)
  if (!diagram || diagram.uncertain || !node) return undefined
  const lines = source.split('\n'), gone = new Set<number>()
  for (const item of diagram.relations) if (item.from === id || item.to === id) gone.add(item.line)
  if (node.body) for (let line = node.body.first; line <= node.body.last; line++) gone.add(line)
  const escaped = escapeRegExp(id)
  const own = new RegExp(String.raw`^\s*(?:class\s+${escaped}(?:~[^~]*~)?(?:\["[^"]*"\])?(?::::[\w-]+)?|<<[^>]*>>\s*${escaped}|${escaped}\s*:.*|note\s+for\s+${escaped}\s+".*|(?:style|link|click|callback)\s+${escaped}(?:\s.*)?|cssClass\s+"${escaped}"\s.*)\s*$`, 'u')
  // `Id : int` in the body of another class is that class's member, not a member of `Id`.
  const inOtherBody = (line: number) => [...diagram.nodes.values()].some(other => other.id !== id && !!other.body && line > other.body.first && line < other.body.last)
  lines.forEach((text, line) => { if (own.test(text) && !inOtherBody(line)) gone.add(line) })
  const touching = diagram.relations.filter(item => item.from === id || item.to === id)
  const neighbours = touching.flatMap(item => [item.from, item.to]).filter(other => other !== id)
  // The classes that stay go where the first relation was: a relation is at the root of the diagram, the class's declaration may be in a namespace.
  const result = withoutEmptyNamespaces(dropLines(lines, gone, neighbours, other => `class ${other}`, named, touching.length ? Math.min(...touching.map(item => item.line)) : undefined).split('\n')).join('\n')
  // Nor is a diagram with no class left one Mermaid draws.
  const left = readClasses(result)
  return left && left.nodes.size && !left.nodes.has(id) ? result : undefined
}
