// A light reading of a Mermaid entity relationship diagram, as classDiagram.ts reads a class diagram: its entities and relationships with
// the place of each in the text, so a gesture in the drawing becomes one text edit of the source. Not a parser: a line it does not follow
// (cardinalities in words, a `subgraph`, a class on a relationship's entity) makes the reading uncertain, and Mermaid stays the judge
// (er.mermaid.test.ts holds the reading against its own model).
import { diagramText, dropLines, escapeRegExp, freeName, indentOf, remembered, replaceLine } from './textEdits'

/** A text inside a line: 0-based line, columns of what is written (quotes included). */
export interface ErText { readonly line: number; readonly start: number; readonly end: number; readonly text: string }
export interface ErEntity {
  readonly id: string
  /** Its place among the entities, as Mermaid counts them (`entity-<id>-<order>`). */
  readonly order: number
  /** The line (0-based) it is first written on. */
  readonly line: number
  /** `ID["Text"]` (or `ID[Text]`): the text Mermaid draws it by, the first one written. */
  readonly alias?: ErText
  /** A line that declares it (`ID`, `ID {`): where an alias goes; `idEnd` is the column after its name. */
  readonly declaration?: { readonly line: number; readonly idEnd: number }
  /** `ID {` … `}`: the lines of its attributes, which go with it. */
  readonly body?: { readonly first: number; readonly last: number }
}
export interface ErRelationship {
  readonly from: string
  readonly to: string
  readonly line: number
  /** Its 0-based place among the relationships (Mermaid's counter in its drawn id). */
  readonly number: number
  readonly fromStart: number; readonly fromEnd: number; readonly toStart: number; readonly toEnd: number
  /** The cardinality written at each end (`||`, `o{`…) and the line between them (`--` identifying, `..` not), with their columns. */
  readonly left: string; readonly right: string
  readonly leftStart: number; readonly rightEnd: number; readonly lineStart: number; readonly lineEnd: number
  /** The role after the colon as written: `places`, `"sits in"`. */
  readonly label: ErText
}
export interface ErDiagram {
  readonly direction?: string
  readonly nodes: ReadonlyMap<string, ErEntity>
  readonly relations: readonly ErRelationship[]
  /** A line this reading cannot follow could name an entity or count as a relationship: nothing that depends on them is offered. */
  readonly uncertain: boolean
}

const header = /^\s*erDiagram\s*$/
const comment = /^\s*%%/
// Mermaid's entity name without what this reading does not follow in it (`*`, brackets, a dot, a comma).
const name = String.raw`[A-Za-z_À-￿][A-Za-z0-9_\-À-￿]*`
const cardinality = String.raw`\|o|\|\||\}o|\}\||o\||o\{|\|\{`
const relationship = new RegExp(String.raw`^(\s*)(${name})\s*(${cardinality})\s*(--|\.\.|\.-|-\.)\s*(${cardinality})\s*(${name})\s*:\s*(.*?)\s*$`, 'du')
const entity = new RegExp(String.raw`^(\s*)(${name})(?:\[\s*("[^"]*"|[^\]"]*?)\s*\])?\s*(\{(?:[^}]*\})?)?\s*$`, 'du')
const styled = new RegExp(String.raw`^\s*(?:style|class)\s+`, 'u')
// Statements that name no entity and count nothing.
const known = /^\s*(?:direction\s|classDef\s|title\s|accTitle\s*:|accDescr\s*:)/

const readings = remembered(parseEr)

/** The ER diagram a source holds, or undefined for another kind of diagram. */
export function readEr(source: string): ErDiagram | undefined {
  return readings(source)
}

function parseEr(source: string): ErDiagram | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !comment.test(line))
  if (headerIndex < 0 || !header.test(lines[headerIndex]!)) return undefined
  const nodes = new Map<string, ErEntity>(), relations: ErRelationship[] = []
  let uncertain = false, direction: string | undefined, body: { id: string; first: number } | undefined
  const touch = (id: string, line: number, patch: Partial<ErEntity> = {}) => {
    const known = nodes.get(id) ?? { id, line, order: nodes.size }
    // Mermaid keeps the first alias written.
    nodes.set(id, { ...known, ...patch, ...known.alias && { alias: known.alias }, ...known.declaration && { declaration: known.declaration } })
  }
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (body) {
      if (/^\s*\}\s*$/.test(text)) { touch(body.id, index, { body: { first: body.first, last: index } }); body = undefined }
      continue
    }
    if (!text.trim() || comment.test(text)) continue
    let match: RegExpExecArray | null
    if ((match = relationship.exec(text))) {
      const [, , from, left, , right, to, role] = match as unknown as string[]
      const indices = match.indices!
      for (const id of [from!, to!]) touch(id, index)
      const start = indices[7]![0]
      relations.push({
        from: from!, to: to!, line: index, number: relations.length, fromStart: indices[2]![0], fromEnd: indices[2]![1], toStart: indices[6]![0], toEnd: indices[6]![1],
        left: left!, right: right!, leftStart: indices[3]![0], rightEnd: indices[5]![1], lineStart: indices[4]![0], lineEnd: indices[4]![1],
        label: { line: index, start, end: start + role!.length, text: role!.replace(/^"([^"]*)"$/, '$1') },
      })
    } else if ((match = entity.exec(text))) {
      const [, , id, said, open] = match as unknown as string[]
      const indices = match.indices!
      touch(id!, index, {
        declaration: { line: index, idEnd: indices[2]![1] },
        ...said !== undefined && { alias: { line: index, start: indices[3]![0], end: indices[3]![1], text: said.replace(/^"([^"]*)"$/, '$1') } },
      })
      if (open && !open.endsWith('}')) body = { id: id!, first: index }
      else if (open) touch(id!, index, { body: { first: index, last: index } })
    } else if ((match = /^\s*direction\s+(TB|BT|RL|LR)\s*$/.exec(text))) direction = match[1]
    else if (styled.test(text) || known.test(text)) continue
    else uncertain = true
  }
  if (body) uncertain = true
  return { direction, nodes, relations, uncertain }
}

/** The text an entity is drawn with: its alias, or its name. */
export const entityLabel = (node: ErEntity) => node.alias?.text ?? node.id

/** The id Mermaid gives a relationship's drawn line: `id_<from's id>_<to's id>_<number>`, an entity's id `entity-<name>-<order>`. */
export const drawnEdgeId = (diagram: ErDiagram, relation: ErRelationship) =>
  `id_entity-${relation.from}-${diagram.nodes.get(relation.from)!.order}_entity-${relation.to}-${diagram.nodes.get(relation.to)!.order}_${relation.number}`

const named = (source: string, id: string) => !!readEr(source)?.nodes.has(id)
const relationshipAt = (diagram: ErDiagram | undefined, from: string, to: string, index: number) =>
  diagram?.relations.filter(item => item.from === from && item.to === to)[index]
/** A role as Mermaid reads it: a bare word stays bare, any other text is quoted (an empty one too: a relationship has a role). */
const role = (text: string) => { const written = diagramText(text); return /^[\p{L}\p{N}_-]+$/u.test(written) ? written : `"${written}"` }

/** The source with an entity drawn under another text: its alias, or one added where it is declared (else on a line of its own after the first that names it). */
export function renameEntity(source: string, id: string, text: string): string | undefined {
  const node = readEr(source)?.nodes.get(id), next = diagramText(text)
  if (!node || !next) return undefined
  if (node.alias) return replaceLine(source, node.alias.line, line => `${line.slice(0, node.alias!.start)}"${next}"${line.slice(node.alias!.end)}`)
  if (node.declaration) return replaceLine(source, node.declaration.line, line => `${line.slice(0, node.declaration!.idEnd)}["${next}"]${line.slice(node.declaration!.idEnd)}`)
  return replaceLine(source, node.line, line => `${line}\n${line.match(/^\s*/)![0]}${id}["${next}"]`)
}

/** The source with a relationship's role written anew; an empty text leaves it an empty role (`""`), which a relationship must have. */
export function renameRelationship(source: string, from: string, to: string, index: number, text: string): string | undefined {
  const relation = relationshipAt(readEr(source), from, to, index)
  return relation && replaceLine(source, relation.line, line => line.slice(0, relation.label.start) + role(text) + line.slice(relation.label.end))
}

// Written at the other end, a cardinality turns round (`o{` ↔ `}o`).
const mirrored: Record<string, string> = { '|o': 'o|', 'o|': '|o', '||': '||', '}o': 'o{', 'o{': '}o', '}|': '|{', '|{': '}|' }

/** The source with a relationship read the other way round: its entities change places and each keeps its cardinality. */
export function reverseRelationship(source: string, from: string, to: string, index: number): string | undefined {
  const relation = relationshipAt(readEr(source), from, to, index)
  if (!relation) return undefined
  return replaceLine(source, relation.line, line => {
    const { fromStart, fromEnd, leftStart, lineStart, lineEnd, rightEnd, toStart, toEnd } = relation
    return line.slice(0, fromStart) + to + line.slice(fromEnd, leftStart) + mirrored[relation.right] + line.slice(leftStart + 2, lineStart) + line.slice(lineStart, lineEnd)
      + line.slice(lineEnd, rightEnd - 2) + mirrored[relation.left] + line.slice(rightEnd, toStart) + from + line.slice(toEnd)
  })
}

/** The source without a relationship (its line); an entity only that line named stays, on a line of its own. */
export function removeRelationship(source: string, from: string, to: string, index: number): string | undefined {
  const relation = relationshipAt(readEr(source), from, to, index)
  return relation ? dropLines(source.split('\n'), new Set([relation.line]), [from, to], bare => bare, named) : undefined
}

/** The source with one end of a relationship on another entity. The entity it leaves stays: on a line of its own when the source would no longer name it. */
export function reconnectRelationship(source: string, from: string, to: string, index: number, end: 'from' | 'to', id: string): string | undefined {
  const diagram = readEr(source), relation = relationshipAt(diagram, from, to, index)
  if (!diagram || diagram.uncertain || !relation || !diagram.nodes.has(id)) return undefined
  const [start, finish] = end === 'from' ? [relation.fromStart, relation.fromEnd] : [relation.toStart, relation.toEnd], left = end === 'from' ? from : to
  const lines = source.split('\n'), text = lines[relation.line]!
  lines[relation.line] = text.slice(0, start) + id + text.slice(finish)
  if (left !== id && !named(lines.join('\n'), left)) lines.splice(relation.line + 1, 0, `${text.match(/^\s*/)![0]}${left}`)
  return lines.join('\n')
}

/** The source with one more relationship, appended: one to many (`||--o{`), with an empty role; the reader names it at once. */
export function connectEntities(source: string, from: string, to: string): string | undefined {
  const diagram = readEr(source)
  if (!diagram || diagram.uncertain || !diagram.nodes.has(from) || !diagram.nodes.has(to)) return undefined
  return `${source.trimEnd()}\n${indentOf(source)}${from} ||--o{ ${to} : ""`
}

/** The source with a new entity after `from` (or before it) and its id (unused so far): its text and its relationship. */
export function addEntity(source: string, from: string, label: string, before = false): { source: string; id: string } | undefined {
  const diagram = readEr(source)
  if (!diagram || diagram.uncertain || !diagram.nodes.has(from)) return undefined
  const id = freeName(source, 'N', diagram.nodes.size + 1), indent = indentOf(source)
  return { id, source: `${source.trimEnd()}\n${indent}${id}["${diagramText(label)}"]\n${indent}${before ? `${id} ||--o{ ${from}` : `${from} ||--o{ ${id}`} : ""` }
}

/**
 * The source without an entity: its relationships, its declarations and attributes, its `style` and `class` lines (a class given to
 * others too keeps them); the entities those relationships joined it to stay. Undefined when no entity would be left.
 */
export function removeEntity(source: string, id: string): string | undefined {
  const diagram = readEr(source), node = diagram?.nodes.get(id)
  if (!diagram || diagram.uncertain || !node) return undefined
  const lines = source.split('\n'), gone = new Set<number>()
  const touching = diagram.relations.filter(item => item.from === id || item.to === id)
  for (const item of touching) gone.add(item.line)
  if (node.body) for (let line = node.body.first; line <= node.body.last; line++) gone.add(line)
  const escaped = escapeRegExp(id)
  const own = new RegExp(String.raw`^\s*(?:${escaped}(?:\[[^\]]*\])?|style\s+${escaped}\s.*)\s*$`, 'u')
  const classed = new RegExp(String.raw`^(\s*class\s+)([^\s]+)(\s.*)$`, 'u')
  lines.forEach((text, line) => {
    if (own.test(text)) { gone.add(line); return }
    const listed = classed.exec(text), names = listed?.[2]!.split(',')
    if (!listed || !names!.includes(id)) return
    if (names!.length === 1) gone.add(line); else lines[line] = `${listed[1]}${names!.filter(item => item !== id).join(',')}${listed[3]}`
  })
  const neighbours = touching.flatMap(item => [item.from, item.to]).filter(other => other !== id)
  const result = dropLines(lines, gone, neighbours, bare => bare, named, touching.length ? Math.min(...touching.map(item => item.line)) : undefined)
  const left = readEr(result)
  return left && left.nodes.size && !left.nodes.has(id) ? result : undefined
}
