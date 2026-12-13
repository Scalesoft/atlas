// A light reading of a Mermaid flowchart source: where each node and edge is written, so a click in the drawing finds
// its line and a gesture on it becomes one text edit (docs/diagrams-5.4-analysis.md § 4.5, § 4.6). Not a parser: a
// line it does not understand is skipped, and Mermaid stays the judge of what the source means.
import { DIAGRAM_EDGE_LIMIT } from './index'
import { escapeRegExp, freeName, indentOf, remembered, replaceLine as replaceLineAt } from './textEdits'

export interface FlowLabel { readonly line: number; readonly start: number; readonly end: number; readonly text: string }
export interface FlowNode {
  readonly id: string; readonly line: number; readonly label?: FlowLabel; readonly idEnd: number; readonly fixed?: boolean
  /** The brackets of its labelled definition (`([` and `])`); a node without them is drawn as a rectangle. */
  readonly shape?: { readonly open: string; readonly close: string }
}
export interface FlowEdge {
  readonly from: string; readonly to: string; readonly line: number; readonly label?: FlowLabel
  /** Where the link is written on its line: from the end of the node before it to the node after it (`next`). */
  readonly arrowStart: number; readonly arrowEnd: number; readonly next: number
  /** Where its two nodes are written on the line (id, brackets, style): `[start, end]`. */
  readonly fromSpan: readonly [number, number]; readonly toSpan: readonly [number, number]
  /** The link as written, its text left out (`-->`, `-.->`; `-- ano -->` reads `----->`). */
  readonly arrow: string
  /** How many ranks the link spans (`-->` 1, `--->` 2, `-..->` 2), as Mermaid counts it. */
  readonly length: number
  /** Its own id (`A e1@--> B`), which Mermaid gives the drawn edge instead of `L_A_B_0`. */
  readonly edgeId?: string
  /** The link joins more than one pair (`A & B --> C`): one change of it changes them all. */
  readonly shared?: boolean
  /** The `subgraph` it is written in (its number), or 0: a node named inside one joins it. */
  readonly block: number
}
export interface Flowchart {
  readonly headerLine: number
  readonly direction?: string
  /** First place of every node: its labelled definition when it has one. */
  readonly nodes: ReadonlyMap<string, FlowNode>
  /** Every edge in source order. */
  readonly edges: readonly FlowEdge[]
  /** The blocks (`subgraph`s, 0 for none) each node is named in. */
  readonly mentions: ReadonlyMap<string, ReadonlySet<number>>
}

const flowHeader = /^(\s*)(flowchart|graph)(?:\s+(TB|TD|BT|RL|LR))?\s*;?\s*$/
const statementKeyword = /^\s*(?:%%|subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b|click\b|direction\b|accTitle\b|accDescr\b)/
const identifier = /[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/uy
// Shape openers, longest first, with their closers.
const shapes: readonly [string, string][] = [['(((', ')))'], ['([', '])'], ['[[', ']]'], ['[(', ')]'], ['((', '))'], ['{{', '}}'], ['[/', '/]'], ['[\\', '\\]'], ['[/', '\\]'], ['[\\', '/]'], ['(', ')'], ['[', ']'], ['{', '}'], ['>', ']']]
const arrow = /\s*(?:<|x|o)?(?:-{2,}|={2,}|-\.+-?|~{3,})(?:>|x|o)?\s*/y
const pipeLabel = /\|("[^"]*"|[^|]*)\|\s*/y
// The label starts and ends on a non-space: with spaces on either side free to belong to it a run of spaces could be split many ways
// (cubic: `A -- ` and 5000 spaces froze every reader's page for seconds).
// An edge's own id before its link (`A e1@--> B`, Mermaid 11): read, so the edges after it keep their numbers in `linkStyle`.
const edgeIdBefore = /\s+([\p{L}\p{N}_]+)@(?=[-=~.<xo])/uy
const textArrow = /\s*((?:<|x|o)?(?:--|==|-\.))\s+(?=\S)([^\n]*?\S)\s+(-{2,}>|={2,}>|\.-+>|-{2,}|={2,})\s*/y

/** Reads one node at `at`: its id and, when written, its shape's label. */
function readNode(text: string, at: number, line: number): { node: FlowNode; end: number } | undefined {
  identifier.lastIndex = at
  const id = identifier.exec(text)
  if (!id) return undefined
  let end = identifier.lastIndex
  const idEnd = end
  let label: FlowLabel | undefined
  // The longest opener that closes wins; of its closers the nearest (`[/in\]` ends there, not at a later node's `/]`).
  let best: { start: number; finish: number; close: string; open: string } | undefined
  for (const [open, close] of shapes) {
    if (!text.startsWith(open, end) || (best && open.length < best.open.length)) continue
    const start = end + open.length
    let finish: number
    if (text[start] === '"') {
      const quote = text.indexOf('"', start + 1)
      if (quote < 0 || !text.startsWith(close, quote + 1)) continue
      finish = quote + 1
    } else {
      finish = text.indexOf(close, start)
      if (finish < 0) continue
    }
    if (!best || open.length > best.open.length || finish < best.finish) best = { start, finish, close, open }
  }
  if (best) {
    label = { line, start: best.start, end: best.finish, text: unquote(text.slice(best.start, best.finish)) }
    end = best.finish + best.close.length
  }
  const style = /:::[\w-]+/y; style.lastIndex = end
  if (style.exec(text)) end = style.lastIndex
  // `A@{ shape: …, label: … }` names its label inside: that node is read, but not renamed (fixed).
  const shape = /@\{[^}]*\}/y; shape.lastIndex = end
  const fixed = !!shape.exec(text)
  if (fixed) end = shape.lastIndex
  return { node: { id: id[0], line, label, idEnd, ...fixed && { fixed }, ...best && { shape: { open: best.open, close: best.close } } }, end }
}

/** Reads `A & B` at `at`. */
function readGroup(text: string, at: number, line: number): { nodes: FlowNode[]; spans: [number, number][]; end: number } | undefined {
  const nodes: FlowNode[] = [], spans: [number, number][] = []
  let end = at
  for (;;) {
    const read = readNode(text, end, line)
    if (!read) return nodes.length ? { nodes, spans, end } : undefined
    nodes.push(read.node); spans.push([end, read.end]); end = read.end
    const amp = /\s*&\s*/y; amp.lastIndex = end
    if (!amp.exec(text)) return { nodes, spans, end }
    end = amp.lastIndex
  }
}

// Mermaid's own count (flowDb `destructEndLink`): the dots of a dotted link, else its stem less one; a text form's closer says it.
const linkLength = (link: string) => {
  const line = link.replace(/^[<xo]/, '').slice(0, -1)
  return line.split('.').length - 1 || Math.max(1, line.length - 1)
}

const unquote = (label: string) => label.length > 1 && label.startsWith('"') && label.endsWith('"') ? label.slice(1, -1) : label

// The same source is read many times a keystroke (the runtime's update, completion) and on every pointer move over the drawing.
const readings = remembered(parseFlowchart)

/** The flowchart a source holds, or undefined for another kind of diagram. */
export function readFlowchart(source: string): Flowchart | undefined {
  return readings(source)
}

function parseFlowchart(source: string): Flowchart | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !/^\s*%%/.test(line))
  const header = headerIndex < 0 ? null : lines[headerIndex]!.match(flowHeader)
  if (!header) return undefined
  const nodes = new Map<string, FlowNode>(), edges: FlowEdge[] = [], mentions = new Map<string, Set<number>>()
  const open: number[] = []
  let blocks = 0
  const remember = (node: FlowNode) => {
    mentions.set(node.id, (mentions.get(node.id) ?? new Set<number>()).add(open.at(-1) ?? 0))
    const known = nodes.get(node.id)
    // Mermaid draws a node as its last definition says (`A[One]` … `A(Two)` is round): that one is edited.
    if (!known || node.label || node.fixed) nodes.set(node.id, node)
  }
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (/^\s*subgraph\b/.test(text)) open.push(++blocks)
    else if (/^\s*end\s*$/.test(text)) open.pop()
    if (!text.trim() || statementKeyword.test(text)) continue
    const line = index + 1
    // Statements on one line are separated by `;` (`A --> B; A --> C`): each is read, so edges keep Mermaid's numbering.
    for (let at = text.length - text.trimStart().length; at < text.length;) {
      let group = readGroup(text, at, line)
      if (!group) break
      group.nodes.forEach(remember); at = group.end
      for (;;) {
        let label: FlowLabel | undefined, arrowEnd: number, written: string, length: number
        const arrowStart = at
        edgeIdBefore.lastIndex = at
        const edgeId = edgeIdBefore.exec(text)?.[1]
        if (edgeId) at = edgeIdBefore.lastIndex
        textArrow.lastIndex = at
        const spoken = textArrow.exec(text)
        if (spoken) {
          // The text begins at the first non-space after its opener (a text `-` would otherwise be found in the opener).
          const start = text.indexOf(spoken[2]!, text.indexOf(spoken[1]!, at) + spoken[1]!.length)
          label = { line, start, end: start + spoken[2]!.length, text: unquote(spoken[2]!) }
          written = spoken[1]! + spoken[3]!
          length = linkLength(spoken[3]!)
          at = arrowEnd = textArrow.lastIndex
        } else {
          arrow.lastIndex = at
          const link = arrow.exec(text)
          if (!link) break
          written = link[0].trim()
          length = linkLength(written)
          at = arrowEnd = arrow.lastIndex
          pipeLabel.lastIndex = at
          const piped = pipeLabel.exec(text)
          if (piped) {
            label = { line, start: at + 1, end: at + 1 + piped[1]!.length, text: unquote(piped[1]!) }
            at = pipeLabel.lastIndex
          }
        }
        const next = readGroup(text, at, line)
        if (!next) break
        next.nodes.forEach(remember)
        // `A & B & … --> C & D & …` joins every pair: past Mermaid's own limit the chart is none (no handles, no ELK count) instead of
        // millions of edges built for every reader at every redraw.
        if (edges.length + group.nodes.length * next.nodes.length > DIAGRAM_EDGE_LIMIT) return undefined
        const shared = group.nodes.length * next.nodes.length > 1
        const joined = group
        for (const [fromAt, from] of joined.nodes.entries()) for (const [toAt, to] of next.nodes.entries()) {
          edges.push({ from: from.id, to: to.id, line, label, arrowStart, arrowEnd, next: at, fromSpan: joined.spans[fromAt]!, toSpan: next.spans[toAt]!, arrow: written, length, block: open.at(-1) ?? 0, ...shared && { shared }, ...edgeId && { edgeId } })
        }
        group = next; at = next.end
      }
      const separator = /\s*;\s*/y; separator.lastIndex = at
      if (!separator.exec(text)) break
      at = separator.lastIndex
    }
  }
  return { headerLine: headerIndex + 1, direction: header[3], nodes, edges, mentions }
}

/** A label as Mermaid reads it back: quoted when it holds a character that would end or change the shape; `<`/`>` as entities (no HTML). */
export function flowLabel(text: string): string {
  const clean = text.replace(/\n/g, ' ').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;')
  // A leading `/` or `\` would read as a trapezoid's opener (`[/…`).
  return /[[\](){}|<>&;:#]|^[\s/\\]|\s$/.test(clean) || clean === '' ? `"${clean}"` : clean
}

/** The source with the line `line`, numbered from 1 as this reading numbers them, changed by `edit`. */
const replaceLine = (source: string, line: number, edit: (text: string) => string) => replaceLineAt(source, line - 1, edit)

/** The source with a node's label renamed: its first labelled definition, or a label added to its first mention. */
export function renameNode(source: string, id: string, label: string): string | undefined {
  const node = readFlowchart(source)?.nodes.get(id)
  if (!node || node.fixed) return undefined
  if (node.label) return replaceLine(source, node.label.line, text => text.slice(0, node.label!.start) + flowLabel(label) + text.slice(node.label!.end))
  return replaceLine(source, node.line, text => `${text.slice(0, node.idEnd)}[${flowLabel(label)}]${text.slice(node.idEnd)}`)
}

const edgeAt = (chart: Flowchart | undefined, from: string, to: string, index: number) =>
  chart?.edges.filter(item => item.from === from && item.to === to)[index]

/** The source with the `index`-th edge from `from` to `to` labelled (Mermaid's `L_from_to_index`); an empty label removes it. */
export function renameEdge(source: string, from: string, to: string, index: number, label: string): string | undefined {
  const edge = edgeAt(readFlowchart(source), from, to, index)
  if (!edge) return undefined
  if (!label.trim()) return edge.label ? restyleEdge(source, from, to, index, { label: '' }) : undefined
  if (edge.label) return replaceLine(source, edge.line, text => text.slice(0, edge.label!.start) + flowLabel(label) + text.slice(edge.label!.end))
  return replaceLine(source, edge.line, text => `${text.slice(0, edge.arrowEnd).trimEnd()}|${flowLabel(label)}| ${text.slice(edge.arrowEnd).trimStart()}`)
}

export type EdgeLine = 'solid' | 'dotted' | 'thick'
export type EdgeHead = 'arrow' | 'none' | 'both'
/** A line's stem for its length and what ends it without a mark (`---`, `-.-`, `===`); its marks go around (`<-->`, `o-.-o`, `==x`). */
const stems: Record<EdgeLine, (length: number) => [string, string]> = {
  solid: length => ['-'.repeat(length + 1), '-'], dotted: length => [`-${'.'.repeat(length)}-`, ''], thick: length => ['='.repeat(length + 1), '='],
}
const heads: Record<EdgeHead, [string, string]> = { none: ['', ''], arrow: ['', '>'], both: ['<', '>'] }

/** How a link is drawn; undefined for what the choices do not offer (`~~~` is invisible, `--o` and `--x` end in a circle or a cross). */
export function edgeStyle(arrow: string): { line?: EdgeLine; head?: EdgeHead } {
  const line = arrow.includes('~') ? undefined : arrow.includes('=') ? 'thick' : arrow.includes('.') ? 'dotted' : 'solid'
  const head = /^[xo]|[xo]$/.test(arrow) ? undefined : arrow.startsWith('<') ? 'both' : arrow.endsWith('>') ? 'arrow' : 'none'
  return { line, head }
}

/**
 * The source with an edge's link drawn another way or its label changed (an empty one removes it): the link is written anew as
 * `A -.->|label| B`. Every pair the link joins (`A & B --> C`) changes with it.
 */
export function restyleEdge(source: string, from: string, to: string, index: number, change: { line?: EdgeLine; head?: EdgeHead; label?: string }): string | undefined {
  const edge = edgeAt(readFlowchart(source), from, to, index)
  if (!edge) return undefined
  const spoken = !!edge.label && edge.label.start < edge.arrowEnd
  // A head left as it is keeps the link's own marks (`--o` drawn dotted is `-.-o`).
  const [start, end] = change.head ? heads[change.head] : [edge.arrow.match(/^[<xo]/)?.[0] ?? '', edge.arrow.match(/[>xo]$/)?.[0] ?? '']
  const [stem, open] = stems[change.line ?? edgeStyle(edge.arrow).line ?? 'solid'](edge.length)
  const link = change.line || change.head || spoken ? `${start}${stem}${end || open}` : edge.arrow
  return replaceLine(source, edge.line, text => {
    // A label left as it is keeps how it is written (`"`**Ano**`"` stays a Markdown string).
    const written = edge.label && text.slice(edge.label.start, edge.label.end)
    const label = change.label !== undefined ? change.label.trim() && flowLabel(change.label.trim())
      : written?.startsWith('"') ? written : edge.label && flowLabel(edge.label.text)
    return `${text.slice(0, edge.arrowStart).trimEnd()} ${edge.edgeId ? `${edge.edgeId}@` : ''}${link}${label ? `|${label}|` : ''} ${text.slice(edge.next)}`
  })
}

/**
 * The source without one edge: its line splits where the link was (`A --> B --> C` without B → C is `A --> B` and `C`). A node left
 * alone on a line goes too when it is still drawn elsewhere. Undefined for a link that joins more pairs (`A & B --> C`).
 */
export function removeEdge(source: string, from: string, to: string, index: number): string | undefined {
  const chart = readFlowchart(source), edge = edgeAt(chart, from, to, index)
  if (!chart || !edge || edge.shared) return undefined
  const lines = source.split('\n'), text = lines[edge.line - 1]!, indent = text.match(/^\s*/)![0]
  const before = text.slice(0, edge.arrowStart).trimEnd(), after = text.slice(edge.next).trimEnd()
  const elsewhere = (part: string) => {
    const id = part.trim()
    return chart.nodes.has(id) && (chart.nodes.get(id)!.line !== edge.line || chart.edges.some(item => item !== edge && (item.from === id || item.to === id)))
  }
  lines.splice(edge.line - 1, 1, ...[before, indent + after].filter(part => part.trim() && !elsewhere(part)))
  // `linkStyle 3 …` names an edge by its number: the edges after the removed one move up by one.
  const removed = chart.edges.indexOf(edge)
  return lines.flatMap(line => {
    const styled = /^(\s*linkStyle\s+)([\d\s,]*\d)(\s.*)$/.exec(line)
    if (!styled) return [line]
    const kept = styled[2]!.split(',').map(Number).filter(number => number !== removed).map(number => number > removed ? number - 1 : number)
    return kept.length ? [`${styled[1]}${kept.join(',')}${styled[3]}`] : []
  }).join('\n')
}

export type NodeShape = 'rect' | 'round' | 'stadium' | 'circle' | 'diamond' | 'hexagon' | 'database' | 'subroutine'
export const nodeShapes: Record<NodeShape, readonly [string, string]> = {
  rect: ['[', ']'], round: ['(', ')'], stadium: ['([', '])'], circle: ['((', '))'],
  diamond: ['{', '}'], hexagon: ['{{', '}}'], database: ['[(', ')]'], subroutine: ['[[', ']]'],
}

/** The shape a node is drawn with; undefined for one the choices do not offer (a trapezoid, `@{ shape: … }`). */
export function nodeShape(node: FlowNode): NodeShape | undefined {
  if (node.fixed) return undefined
  if (!node.shape) return 'rect'
  return (Object.keys(nodeShapes) as NodeShape[]).find(shape => nodeShapes[shape][0] === node.shape!.open && nodeShapes[shape][1] === node.shape!.close)
}

/** The source with a node drawn in another shape: its brackets change, its label stays as written (`A(text)` → `A{text}`). */
export function reshapeNode(source: string, id: string, shape: NodeShape): string | undefined {
  const node = readFlowchart(source)?.nodes.get(id)
  if (!node || node.fixed) return undefined
  const [open, close] = nodeShapes[shape]
  if (!node.label || !node.shape) return replaceLine(source, node.line, text => `${text.slice(0, node.idEnd)}${open}${flowLabel(id)}${close}${text.slice(node.idEnd)}`)
  const { label, shape: written } = node
  return replaceLine(source, label.line, text => {
    // A quoted label keeps its quotes; another one is written for its new brackets (a `)` ends a round node).
    const raw = text.slice(label.start, label.end)
    return text.slice(0, node.idEnd) + open + (raw.startsWith('"') ? raw : flowLabel(label.text)) + close + text.slice(label.end + written.close.length)
  })
}

/**
 * The source without a node: every edge to or from it goes (`removeEdge`), then the lines that name only it (its definition,
 * `style`, `click`; `class` lists lose it). Undefined for a node in a group (`A & B --> C`), which the source has to split.
 */
export function removeNode(source: string, id: string): string | undefined {
  let chart = readFlowchart(source)
  if (!chart?.nodes.has(id) || chart.edges.some(edge => edge.shared && (edge.from === id || edge.to === id))) return undefined
  for (let edge = chart.edges.find(item => item.from === id || item.to === id); edge; edge = chart.edges.find(item => item.from === id || item.to === id)) {
    const current = edge
    const next = removeEdge(source, current.from, current.to, chart.edges.filter(item => item.from === current.from && item.to === current.to).indexOf(current))
    if (next === undefined) return undefined
    source = next; chart = readFlowchart(source)!
  }
  const named = new RegExp(`^\\s*(?:style|click)\\s+${escapeRegExp(id)}(?:\\s|$)`)
  const result = source.split('\n').flatMap((text, index) => {
    if (index === chart!.headerLine - 1) return [text]
    if (named.test(text)) return []
    const classes = /^(\s*class\s+)(\S+)(\s+\S.*)$/.exec(text)
    if (classes) {
      const kept = classes[2]!.split(',').filter(item => item !== id)
      return kept.length ? [`${classes[1]}${kept.join(',')}${classes[3]}`] : []
    }
    // Statements on one line (`A --> B; B`): a statement that names only the node goes.
    const statements = text.split(';')
    const kept = statements.filter(statement => {
      const alone = readGroup(statement, statement.length - statement.trimStart().length, index + 1)
      return !(alone?.nodes.length === 1 && alone.nodes[0]!.id === id && !statement.slice(alone.end).trim())
    })
    return kept.length === statements.length ? [text] : kept.join(';').trim() ? [kept.join(';')] : []
  }).join('\n')
  // A node still named somewhere this does not read (another statement form) is left to the source rather than half removed.
  return readFlowchart(result)?.nodes.has(id) ? undefined : result
}

/** The source with one more line: an edge from `from` to `to`. */
export const connectNodes = (source: string, from: string, to: string) => `${source.trimEnd()}\n${indentOf(source)}${from} --> ${to}`

/** The source with a new node after `from` (or before it), and the new node's id (unused so far). */
export function addNode(source: string, from: string, label: string, before = false): { source: string; id: string } {
  const known = readFlowchart(source)?.nodes ?? new Map<string, FlowNode>()
  // Not only the nodes read: an id in a line the reading skips (`subgraph N4`, `class N4 …`) is taken too.
  const id = freeName(source, 'N', known.size + 1)
  const added = `${id}[${flowLabel(label)}]`
  return { id, source: `${source.trimEnd()}\n${indentOf(source)}${before ? `${added} --> ${from}` : `${from} --> ${added}`}` }
}

/** The source with the flowchart's direction set on its first line. */
export function setDirection(source: string, direction: 'TB' | 'TD' | 'BT' | 'RL' | 'LR'): string | undefined {
  const chart = readFlowchart(source)
  if (!chart) return undefined
  return replaceLine(source, chart.headerLine, text => text.replace(flowHeader, (_all, indent: string, kind: string) => `${indent}${kind} ${direction}`))
}

/** A chart's edges by their own id (the first one of an id) and by their two nodes, in source order: every drawn edge is looked up. */
const edgeIndexes = new WeakMap<Flowchart, { named: Map<string, FlowEdge>; between: Map<string, FlowEdge[]> }>()
const pairOf = (from: string, to: string) => `${from}\n${to}`
function edgeIndex(chart: Flowchart) {
  let index = edgeIndexes.get(chart)
  if (!index) {
    index = { named: new Map(), between: new Map() }
    for (const edge of chart.edges) {
      if (edge.edgeId !== undefined && !index.named.has(edge.edgeId)) index.named.set(edge.edgeId, edge)
      const key = pairOf(edge.from, edge.to), same = index.between.get(key)
      if (same) same.push(edge); else index.between.set(key, [edge])
    }
    edgeIndexes.set(chart, index)
  }
  return index
}

/** The edge a drawing id names (`L_A_B_0`, `L-A-B-0`): ids may hold `_` or `-` themselves, so every split is tried. */
export function findEdge(chart: Flowchart, id: string): FlowEdge & { index: number } | undefined {
  const { named: byId, between } = edgeIndex(chart), named = byId.get(id)
  if (named) return { ...named, index: between.get(pairOf(named.from, named.to))!.indexOf(named) }
  const parsed = /^L[-_](.+)[-_](\d+)$/.exec(id)
  if (!parsed) return undefined
  const [, joined, number] = parsed as unknown as [string, string, string]
  // Mermaid counts the edges between two nodes 0, 2, 3, … (its counter is their number so far plus one, the first one excepted).
  const index = Math.max(0, Number(number) - 1)
  for (let cut = 1; cut < joined.length - 1; cut++) {
    if (joined[cut] !== '_' && joined[cut] !== '-') continue
    const from = joined.slice(0, cut), to = joined.slice(cut + 1)
    const edge = between.get(pairOf(from, to))?.[index]
    if (edge) return { ...edge, index }
  }
  return undefined
}

/** The 1-based line a node or edge id from the drawing is written on (`A`, `L_A_B_0`). */
export function flowLine(source: string, id: string): number | undefined {
  const chart = readFlowchart(source)
  if (!chart) return undefined
  const node = chart.nodes.get(id)
  return node ? node.label?.line ?? node.line : findEdge(chart, id)?.line
}

/** Another edge on the line is written with the same token of a node: changing it here would change that edge too. */
const sharesToken = (chart: Flowchart, edge: FlowEdge, span: readonly [number, number]) =>
  chart.edges.some(item => item !== edge && item.line === edge.line && [item.fromSpan, item.toSpan].some(other => other[0] === span[0]))

/**
 * The source with one end of an edge on another node; its link and label stay. The node it leaves stays too: written as it was (its
 * text, its shape) on a line of its own above, when the source would no longer name it or draw it so. Undefined for an edge that
 * joins more pairs (`A & B --> C`), shares its node's token with the next one in a chain (`A --> B --> C`), or stands in a `subgraph`
 * that the new node is not named in (Mermaid would make it a member).
 */
export function reconnectEdge(source: string, from: string, to: string, index: number, end: 'from' | 'to', id: string): string | undefined {
  const chart = readFlowchart(source), edge = edgeAt(chart, from, to, index)
  if (!chart || !edge || edge.shared || !chart.nodes.has(id)) return undefined
  const span = end === 'from' ? edge.fromSpan : edge.toSpan, left = end === 'from' ? edge.from : edge.to
  if (sharesToken(chart, edge, span) || (edge.block && !chart.mentions.get(id)?.has(edge.block))) return undefined
  if (id === left) return source
  const lines = source.split('\n'), text = lines[edge.line - 1]!, token = text.slice(span[0], span[1])
  lines[edge.line - 1] = text.slice(0, span[0]) + id + text.slice(span[1])
  const after = readFlowchart(lines.join('\n'))
  if (after && (!after.nodes.has(left) || (chart.nodes.get(left)?.label && !after.nodes.get(left)?.label))) lines.splice(edge.line - 1, 0, text.match(/^\s*/)![0] + token)
  return lines.join('\n')
}

/** The source with an edge going the other way: its two nodes change places (their text and shape go with them); link and label stay. */
export function reverseEdge(source: string, from: string, to: string, index: number): string | undefined {
  const chart = readFlowchart(source), edge = edgeAt(chart, from, to, index)
  if (!chart || !edge || edge.shared || sharesToken(chart, edge, edge.fromSpan) || sharesToken(chart, edge, edge.toSpan)) return undefined
  const [a, b] = [edge.fromSpan, edge.toSpan]
  return replaceLine(source, edge.line, text => text.slice(0, a[0]) + text.slice(b[0], b[1]) + text.slice(a[1], b[0]) + text.slice(a[0], a[1]) + text.slice(b[1]))
}
