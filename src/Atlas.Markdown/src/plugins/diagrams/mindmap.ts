// A light reading of a Mermaid mindmap: its nodes in source order (Mermaid numbers them so: `node_<n>`, `edge_<parent>_<child>`), each
// with its text and its parent, which Mermaid takes from the indentation: the nearest node above with a smaller one. So what the source
// says is unambiguous for a rename, a new branch under a node (one step deeper than its own) and a branch moved under another (its lines
// one indentation over); not for removing a node with branches (they would go too, or climb a level) nor for a node above another. Not a
// parser: Mermaid stays the judge (mindmap.mermaid.test.ts holds the reading against its own model).
import { diagramText, freeName, remembered, replaceLine } from './textEdits'

export interface MindmapNode {
  /** 0-based line. */
  readonly line: number
  /** Its indentation as Mermaid counts it (characters before the text). */
  readonly indent: number
  /** Index of its parent among the nodes; none for the root. */
  readonly parent?: number
  /** The text it is drawn with, and where it is written: inside its shape, or the whole line for a bare text. */
  readonly label: string
  readonly start: number; readonly end: number
  /** Its shape's brackets (`[`…`]`); none for a bare text. */
  readonly shaped: boolean
  /** The last line (0-based) of its own: the decorations after it (`::icon(…)`, `:::class`). */
  readonly last: number
}
export interface Mindmap { readonly nodes: readonly MindmapNode[] }

const header = /^\s*mindmap\s*$/
const comment = /^\s*%%/
const decoration = /^\s*(?:::icon\(|:::)/
// Shape openers with their closers, longest first: `((circle))`, `))bang((`, `)cloud(`, `{{hexagon}}`, `(rounded)`, `[square]`.
const shapes: readonly [string, string][] = [['((', '))'], ['))', '(('], ['{{', '}}'], ['(-', '-)'], ['(', ')'], ['[', ']'], [')', '(']]

const readings = remembered(parseMindmap)

/** The mindmap a source holds, or undefined for another kind of diagram. */
export function readMindmap(source: string): Mindmap | undefined {
  return readings(source)
}

function parseMindmap(source: string): Mindmap | undefined {
  const lines = source.split('\n')
  const headerIndex = lines.findIndex(line => line.trim() !== '' && !comment.test(line))
  if (headerIndex < 0 || !header.test(lines[headerIndex]!)) return undefined
  const nodes: MindmapNode[] = []
  for (let index = headerIndex + 1; index < lines.length; index++) {
    const text = lines[index]!
    if (!text.trim() || comment.test(text)) continue
    if (decoration.test(text)) { if (nodes.length) nodes[nodes.length - 1] = { ...nodes.at(-1)!, last: index }; continue }
    const indent = text.length - text.trimStart().length, body = text.trimEnd()
    let label = body.slice(indent), start = indent, end = body.length, shaped = false
    for (const [open, close] of shapes) {
      const at = body.indexOf(open, indent)
      // The first opener on the line that the line ends with its closer (an id before it has no bracket of its own).
      if (at < 0 || !body.endsWith(close) || at + open.length > body.length - close.length || /[([{)]/.test(body.slice(indent, at))) continue
      start = at + open.length; end = body.length - close.length; shaped = true
      label = body.slice(start, end).replace(/^"`?([\s\S]*?)`?"$/, '$1')
      break
    }
    // Mermaid's parent: the last node above with a smaller indentation (the root has none).
    let parent: number | undefined
    for (let other = nodes.length - 1; other >= 0; other--) if (nodes[other]!.indent < indent) { parent = other; break }
    nodes.push({ line: index, indent, label, start, end, shaped, last: index, ...nodes.length && parent !== undefined && { parent } })
  }
  return nodes.length ? { nodes } : undefined
}

/** The node and all below it, and the last line of them. */
function branch(mindmap: Mindmap, index: number): { members: number[]; last: number } {
  const members = [index]
  for (let other = index + 1; other < mindmap.nodes.length && members.includes(mindmap.nodes[other]!.parent ?? -1); other++) members.push(other)
  return { members, last: mindmap.nodes[members.at(-1)!]!.last }
}
/** The indentation a new branch of a node gets: its first branch's, else one step (two spaces) deeper than its own. */
const childIndent = (mindmap: Mindmap, index: number, source: string) => {
  const child = mindmap.nodes.find(node => node.parent === index)
  const lines = source.split('\n'), own = lines[mindmap.nodes[index]!.line]!.slice(0, mindmap.nodes[index]!.indent)
  return child ? lines[child.line]!.slice(0, child.indent) : `${own}  `
}
/** A text as a shape holds it: quoted when it has a bracket that would end or open one. */
const shapeText = (text: string) => { const written = diagramText(text); return /[()[\]{}]/.test(written) ? `"${written}"` : written }

/** The source with a node drawn with another text: inside its shape; a bare text becomes the id of a shape that holds the new one. */
export function renameBranch(source: string, index: number, text: string): string | undefined {
  const node = readMindmap(source)?.nodes[index], next = diagramText(text)
  if (!node || !next) return undefined
  if (!node.shaped) return replaceLine(source, node.line, line => `${line.slice(0, node.end)}["${next}"]${line.slice(node.end)}`)
  return replaceLine(source, node.line, line => line.slice(0, node.start) + shapeText(text) + line.slice(node.end))
}

/** The source with a new branch under a node, after its last one, and the new node's index. */
export function addBranch(source: string, under: number, label: string): { source: string; id: string } | undefined {
  const mindmap = readMindmap(source)
  if (!mindmap?.nodes[under]) return undefined
  const { members, last } = branch(mindmap, under), lines = source.split('\n')
  lines.splice(last + 1, 0, `${childIndent(mindmap, under, source)}${freeName(source, 'N', 1)}[${shapeText(label)}]`)
  return { source: lines.join('\n'), id: String(members.at(-1)! + 1) }
}

/** The source without a node that has no branches (its line and decorations). Undefined for the root and for a node with branches. */
export function removeBranch(source: string, index: number): string | undefined {
  const mindmap = readMindmap(source), node = mindmap?.nodes[index]
  if (!mindmap || !node || node.parent === undefined || mindmap.nodes.some(other => other.parent === index)) return undefined
  const lines = source.split('\n')
  lines.splice(node.line, node.last - node.line + 1)
  return lines.join('\n')
}

/**
 * The source with a branch (a node and all below it) moved under another node, after its last branch: its lines one indentation over.
 * Undefined for the root and for a node under itself.
 */
export function moveBranch(source: string, index: number, under: number): string | undefined {
  const mindmap = readMindmap(source), node = mindmap?.nodes[index]
  if (!mindmap || !node || node.parent === undefined || !mindmap.nodes[under]) return undefined
  const moving = branch(mindmap, index)
  if (moving.members.includes(under)) return undefined
  const lines = source.split('\n'), indent = childIndent(mindmap, under, source), was = lines[node.line]!.slice(0, node.indent)
  // Every line of the branch keeps what it has beyond the node's own indentation.
  const block = lines.slice(node.line, moving.last + 1).map(line => line.trim() ? indent + (line.startsWith(was) ? line.slice(was.length) : line.trimStart()) : line)
  const target = branch(mindmap, under).last
  lines.splice(node.line, block.length)
  // Under a node below it, or above it with the branch at its end (its parent's last child): the target moved up by the branch's lines.
  lines.splice(target >= node.line ? target - block.length + 1 : target + 1, 0, ...block)
  return lines.join('\n')
}
