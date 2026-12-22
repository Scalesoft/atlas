import type { JSONContent } from '@tiptap/core'
import { Fragment, type Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

/**
 * A block module's grid kept as nodes (`gridField`, a chart's data): the module node holds rows (`<name>Row`), a row holds cells
 * (`<name>Cell`), a cell its text as the attribute `value`. Each cell is a Yjs element of its own, so two people changing different
 * cells both keep their change, and one cell is the last writer's. Atlas.Markdown.Sync ModuleGrid is the server's copy of the read.
 */
export const gridRowName = (name: string) => `${name}Row`
export const gridCellName = (name: string) => `${name}Cell`

/**
 * The node's grid, every row as wide as the first (a shorter one gets empty cells, a longer one loses its last ones: concurrent row and
 * column edits merge into such rows), or each row as stored (`rectangular` false: what a stored document's validation judges); null for a
 * node without rows, stored before its grid moved out of its data.
 */
export function readModuleGrid(node: PMNode, rectangular = true): string[][] | null {
  if (!node.childCount) return null
  const rows: string[][] = []
  node.forEach(row => { const cells: string[] = []; row.forEach(cell => { cells.push(typeof cell.attrs.value === 'string' ? cell.attrs.value : '') }); rows.push(cells) })
  const width = rows[0]!.length
  if (!rectangular) return rows
  return rows.map(row => row.length === width ? row : Array.from({ length: width }, (_, at) => row[at] ?? ''))
}

/** The rows of `grid` as node JSON. */
export const moduleGridContent = (name: string, grid: readonly (readonly string[])[]): JSONContent[] =>
  grid.map(row => ({ type: gridRowName(name), content: row.map(value => ({ type: gridCellName(name), attrs: { value } })) }))

/**
 * For each row (or column) of `after`, the one of `before` it continues, or -1 for a new one. The first is always the first. One moved
 * keeps its label, so labels that are unique on both sides come first, then whole rows that are; the rest stays where it was between the
 * same neighbours: one of equal rows, or a row with another label or other values. A row that is none of these is new: never a guess, as
 * a caret or an unwritten text goes along.
 */
function align(before: readonly (readonly string[])[], after: readonly (readonly string[])[]): number[] {
  const kept: number[] = after.map((_, at) => at || !before.length ? -1 : 0), free = new Set(before.keys()); free.delete(0)
  const keep = (at: number, old: number) => { kept[at] = old; free.delete(old) }
  const content = (line: readonly string[]) => JSON.stringify(line)
  for (const key of [(line: readonly string[]) => line[0] ?? '', content]) {
    const unique = (lines: readonly (readonly string[])[], open: (at: number) => boolean) => {
      const found = new Map<string, number>()
      lines.forEach((line, at) => { if (open(at)) found.set(key(line), found.has(key(line)) ? -1 : at) })
      return found
    }
    const olds = unique(before, at => free.has(at))
    for (const [text, at] of unique(after, at => kept[at]! < 0)) { const old = olds.get(text) ?? -1; if (at >= 0 && old >= 0) keep(at, old) }
  }
  const beside = (at: number, step: 1 | -1) => {
    const next = at + step === after.length ? before.length : kept[at + step] ?? -1, old = next - step
    if (kept[at]! < 0 && next >= 0 && free.has(old) && content(before[old]!) === content(after[at]!)) keep(at, old)
  }
  for (let at = 1; at < after.length; at++) beside(at, -1)
  for (let at = after.length - 1; at > 0; at--) beside(at, 1)
  for (let at = 1, end = at; at < after.length; at = end + 1) {
    for (end = at; end < after.length && kept[end]! < 0;) end++
    const from = kept[at - 1]! + 1
    if ((end < after.length ? kept[end]! : before.length) - from === end - at) for (let line = at; line < end; line++) {
      const old = from + line - at
      if (free.has(old) && (before[old]![0] === after[line]![0] || content(before[old]!.slice(1)) === content(after[line]!.slice(1)))) keep(line, old)
    }
  }
  return kept
}

/** Which row and column of `before` each of `after` continues (-1: a new one): rows by their label (first cell), columns by their name. */
export const alignGrid = (before: readonly (readonly string[])[], after: readonly (readonly string[])[]) => {
  const columns = (grid: readonly (readonly string[])[]) => (grid[0] ?? []).map((_, column) => grid.map(row => row[column] ?? ''))
  return { rows: align(before, after), columns: align(columns(before), columns(after)) }
}

/**
 * Writes `grid` into the grid node at `at` of `tr.doc` as the few changes it needs: the rows and columns that
 * changed (alignGrid), and only the cells whose text differs. Unchanged rows and cells stay the same nodes, which y-prosemirror keeps as
 * the same Yjs elements, so what a colleague changed elsewhere in the grid meanwhile stays. Nothing is written for an equal grid.
 */
export function writeModuleGrid(tr: Transaction, at: number, grid: readonly (readonly string[])[]): void {
  const node = tr.doc.nodeAt(at)
  if (!node) return
  const before = readModuleGrid(node) ?? []
  const rowType = node.type.schema.nodes[gridRowName(node.type.name)]!, cellType = node.type.schema.nodes[gridCellName(node.type.name)]!
  const { rows, columns } = alignGrid(before, grid)
  const next = grid.map((values, r) => {
    const old = rows[r]! >= 0 ? node.child(rows[r]!) : undefined
    const cells = values.map((value, c) => {
      const kept = old && columns[c]! >= 0 && columns[c]! < old.childCount ? old.child(columns[c]!) : undefined
      return kept?.attrs.value === value ? kept : cellType.create({ value })
    })
    return old && old.childCount === cells.length && cells.every((cell, c) => cell === old.child(c)) ? old : rowType.create(null, cells)
  })
  if (next.length === node.childCount && next.every((row, r) => row === node.child(r))) return
  tr.replaceWith(at + 1, at + node.nodeSize - 1, Fragment.from(next))
}
