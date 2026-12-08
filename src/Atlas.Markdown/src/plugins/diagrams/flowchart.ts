// A light reading of a Mermaid flowchart source: where each node and edge is written, so a click in the drawing finds
// its line and a gesture on it becomes one text edit (docs/diagrams-5.4-analysis.md § 4.5, § 4.6). Not a parser: a
// line it does not understand is skipped, and Mermaid stays the judge of what the source means.
import { DIAGRAM_EDGE_LIMIT } from './index'

export interface FlowLabel { readonly line: number; readonly start: number; readonly end: number; readonly text: string }
export interface FlowNode { readonly id: string; readonly line: number; readonly label?: FlowLabel; readonly idEnd: number; readonly fixed?: boolean }
export interface FlowEdge { readonly from: string; readonly to: string; readonly line: number; readonly label?: FlowLabel; readonly arrowEnd: number }
export interface Flowchart {
  readonly headerLine: number
  readonly direction?: string
  /** First place of every node: its labelled definition when it has one. */
  readonly nodes: ReadonlyMap<string, FlowNode>
  /** Every edge in source order. */
  readonly edges: readonly FlowEdge[]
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
const textArrow = /\s*(?:<|x|o)?(--|==|-\.)\s+(?=\S)([^\n]*?\S)\s+(-{2,}>|={2,}>|\.-+>|-{2,}|={2,})\s*/y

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
  return { node: { id: id[0], line, label, idEnd, ...fixed && { fixed } }, end }
}

/** Reads `A & B` at `at`. */
function readGroup(text: string, at: number, line: number): { nodes: FlowNode[]; end: number } | undefined {
  const nodes: FlowNode[] = []
  let end = at
  for (;;) {
    const read = readNode(text, end, line)
    if (!read) return nodes.length ? { nodes, end } : undefined
    nodes.push(read.node); end = read.end
    const amp = /\s*&\s*/y; amp.lastIndex = end
    if (!amp.exec(text)) return { nodes, end }
    end = amp.lastIndex
  }
}

const unquote = (label: string) => label.length > 1 && label.startsWith('"') && label.endsWith('"') ? label.slice(1, -1) : label

// The same source is read many times a keystroke (the runtime's update, completion) and on every pointer move over the drawing.
let lastReading: { source: string; chart: Flowchart | undefined } | undefined

/** The flowchart a source holds, or undefined for another kind of diagram. */
export function readFlowchart(source: string): Flowchart | undefined {
  if (lastReading?.source !== source) lastReading = { source, chart: parseFlowchart(source) }
  return lastReading.chart
}

function parseFlowchart(source: string): Flowchart | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !/^\s*%%/.test(line))
  const header = headerIndex < 0 ? null : lines[headerIndex]!.match(flowHeader)
  if (!header) return undefined
  const nodes = new Map<string, FlowNode>(), edges: FlowEdge[] = []
  const remember = (node: FlowNode) => {
    const known = nodes.get(node.id)
    if (!known || (!known.label && node.label)) nodes.set(node.id, node)
  }
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (!text.trim() || statementKeyword.test(text)) continue
    const line = index + 1
    // Statements on one line are separated by `;` (`A --> B; A --> C`): each is read, so edges keep Mermaid's numbering.
    for (let at = text.length - text.trimStart().length; at < text.length;) {
      let group = readGroup(text, at, line)
      if (!group) break
      group.nodes.forEach(remember); at = group.end
      for (;;) {
        let label: FlowLabel | undefined, arrowEnd: number
        textArrow.lastIndex = at
        const spoken = textArrow.exec(text)
        if (spoken) {
          const start = text.indexOf(spoken[2]!, at + spoken[1]!.length)
          label = { line, start, end: start + spoken[2]!.length, text: unquote(spoken[2]!) }
          at = arrowEnd = textArrow.lastIndex
        } else {
          arrow.lastIndex = at
          if (!arrow.exec(text)) break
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
        for (const from of group.nodes) for (const to of next.nodes) edges.push({ from: from.id, to: to.id, line, label, arrowEnd })
        group = next; at = next.end
      }
      const separator = /\s*;\s*/y; separator.lastIndex = at
      if (!separator.exec(text)) break
      at = separator.lastIndex
    }
  }
  return { headerLine: headerIndex + 1, direction: header[3], nodes, edges }
}

/** A label as Mermaid reads it back: quoted when it holds a character that would end or change the shape; `<`/`>` as entities (no HTML). */
export function flowLabel(text: string): string {
  const clean = text.replace(/\n/g, ' ').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;')
  // A leading `/` or `\` would read as a trapezoid's opener (`[/…`).
  return /[[\](){}|<>&;:#]|^[\s/\\]|\s$/.test(clean) || clean === '' ? `"${clean}"` : clean
}

const replaceLine = (source: string, line: number, edit: (text: string) => string) =>
  source.split('\n').map((text, index) => index === line - 1 ? edit(text) : text).join('\n')

/** The source with a node's label renamed: its first labelled definition, or a label added to its first mention. */
export function renameNode(source: string, id: string, label: string): string | undefined {
  const node = readFlowchart(source)?.nodes.get(id)
  if (!node || node.fixed) return undefined
  if (node.label) return replaceLine(source, node.label.line, text => text.slice(0, node.label!.start) + flowLabel(label) + text.slice(node.label!.end))
  return replaceLine(source, node.line, text => `${text.slice(0, node.idEnd)}[${flowLabel(label)}]${text.slice(node.idEnd)}`)
}

/** The source with the `index`-th edge from `from` to `to` labelled (Mermaid's `L_from_to_index`). */
export function renameEdge(source: string, from: string, to: string, index: number, label: string): string | undefined {
  const edge = readFlowchart(source)?.edges.filter(item => item.from === from && item.to === to)[index]
  // shortcut: an empty name does not remove a label (the source does); upgrade when a gesture needs to unlabel an edge.
  if (!edge || !label.trim()) return undefined
  if (edge.label) return replaceLine(source, edge.line, text => text.slice(0, edge.label!.start) + flowLabel(label) + text.slice(edge.label!.end))
  return replaceLine(source, edge.line, text => `${text.slice(0, edge.arrowEnd).trimEnd()}|${flowLabel(label)}| ${text.slice(edge.arrowEnd).trimStart()}`)
}

/** Indentation of the last statement, so a new line looks like the ones around it. */
function indentOf(source: string): string {
  const last = source.split('\n').reverse().find(line => line.trim())
  return last && !flowHeader.test(last) ? last.match(/^\s*/)![0] : '  '
}

/** The source with one more line: an edge from `from` to `to`. */
export const connectNodes = (source: string, from: string, to: string) => `${source.trimEnd()}\n${indentOf(source)}${from} --> ${to}`

/** The source with a new node after `from`, and the new node's id (unused so far). */
export function addNode(source: string, from: string, label: string): { source: string; id: string } {
  const known = readFlowchart(source)?.nodes ?? new Map<string, FlowNode>()
  let number = known.size + 1
  // Not only the nodes read: an id in a line the reading skips (`subgraph N4`, `class N4 …`) is taken too.
  while (known.has(`N${number}`) || new RegExp(`(^|[^\\p{L}\\p{N}_])N${number}($|[^\\p{L}\\p{N}_])`, 'u').test(source)) number++
  const id = `N${number}`
  return { id, source: `${source.trimEnd()}\n${indentOf(source)}${from} --> ${id}[${flowLabel(label)}]` }
}

/** The source with the flowchart's direction set on its first line. */
export function setDirection(source: string, direction: 'TB' | 'TD' | 'BT' | 'RL' | 'LR'): string | undefined {
  const chart = readFlowchart(source)
  if (!chart) return undefined
  return replaceLine(source, chart.headerLine, text => text.replace(flowHeader, (_all, indent: string, kind: string) => `${indent}${kind} ${direction}`))
}

/** The edge a drawing id names (`L_A_B_0`, `L-A-B-0`): ids may hold `_` or `-` themselves, so every split is tried. */
export function findEdge(chart: Flowchart, id: string): FlowEdge & { index: number } | undefined {
  const parsed = /^L[-_](.+)[-_](\d+)$/.exec(id)
  if (!parsed) return undefined
  const [, joined, number] = parsed as unknown as [string, string, string]
  // Mermaid counts the edges between two nodes 0, 2, 3, … (its counter is their number so far plus one, the first one excepted).
  const index = Math.max(0, Number(number) - 1)
  for (let cut = 1; cut < joined.length - 1; cut++) {
    if (joined[cut] !== '_' && joined[cut] !== '-') continue
    const from = joined.slice(0, cut), to = joined.slice(cut + 1)
    const edge = chart.edges.filter(item => item.from === from && item.to === to)[index]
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
