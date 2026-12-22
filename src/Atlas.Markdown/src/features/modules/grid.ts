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
 * For each item of `after`, the index in `before` it continues, or -1 for a new one: the common start and end by key stay, the rest
 * pairs by position (a removed row is found by its label, the others keep their cells).
 */
function align(before: readonly string[], after: readonly string[]): number[] {
  const shorter = Math.min(before.length, after.length)
  let start = 0, end = 0
  while (start < shorter && before[start] === after[start]) start++
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return after.map((_, at) => at < start ? at : at >= after.length - end ? before.length - (after.length - at)
    : at - start < before.length - start - end ? at : -1)
}

/** Which row and column of `before` each of `after` continues (-1: a new one): rows by their label (first cell), columns by their name. */
export const alignGrid = (before: readonly (readonly string[])[], after: readonly (readonly string[])[]) => ({
  rows: align(before.map(row => row[0] ?? ''), after.map(row => row[0] ?? '')), columns: align(before[0] ?? [], after[0] ?? []),
})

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
