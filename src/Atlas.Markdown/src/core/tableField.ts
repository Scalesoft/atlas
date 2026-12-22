import { Extension, Node as TiptapNode, type CommandProps, type Editor } from '@tiptap/core'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TableRow from '@tiptap/extension-table-row'
import type { Node, Schema } from '@tiptap/pm/model'
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'
import { CellSelection, isInTable, selectedRect, TableMap } from '@tiptap/pm/tables'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { createTiptapEditor } from '../engine/editorFactory'
import { dispatchMarkdownHistoryOperation, endsWord } from '../engine/historyBoundary'
import { PlainTextCopy } from '../extensions/PlainTextCopy'
import { TableControls } from '../extensions/TableControls'
import { alignGrid } from '../features/modules/grid'
import { createUndoFromControls } from '../features/modules/undoFromControls'
import { registerTableField } from '../features/table/fields'
import { parseTabSeparated } from '../features/table/tabSeparated'
import { createMarkdownOverlayOwnerId, markdownOverlayOwnerAttribute } from './overlay'
import { MarkdownTable } from './tableMarkdown'

/**
 * A component's grid of plain text (a chart's data) edited as the page's table: the same table nodes, rails, drag, menus and styles in
 * a small editor of its own inside the component, whose document is that one table. Its cells hold one line of plain text, its first row
 * is the header, and the first row and the first column (the names) stay first. The component writes each change into its node at once
 * and hands the node's grid back (`follow`); the field keeps no history: undo and redo are the page's.
 */
export interface MarkdownTableFieldOptions {
  /** The page's editor: its history is the field's, and its controls draw the table toolbar. None in a page shown without an editor. */
  readonly editor?: Editor
  readonly grid: readonly (readonly string[])[]
  /** Its accessible name. */
  readonly label: string
  readonly readOnly?: boolean
  readonly maxRows: number
  readonly maxColumns: number
  /** As a field's maxlength, for each cell. */
  readonly maxLength: number
  /** The name of a new column: its position after the first one, from 1. */
  readonly columnName: (index: number) => string
  /** What is wrong with a cell, shown in it once the caret leaves it. Such a text stays in its cell only: `grid` holds the last right one. */
  readonly cellError?: (row: number, column: number, text: string) => string | null
  /** The person changed `grid`; `joins`: by typing on in the same word of a cell, one undo step with the change before. */
  readonly onInput?: (joins: boolean) => void
  /** Escape in a cell: the way out, into the component around. */
  readonly onEscape?: () => void
  /** A paste did not fit the limits and was cut to them. */
  readonly onClipped?: () => void
}

export interface MarkdownTableField {
  readonly element: HTMLElement
  /** Its cells, each with the last text `cellError` accepts. */
  readonly grid: string[][]
  /** Its cells as they are shown, when one of them holds a text `grid` does not; set, it shows them again (null: only `grid`). */
  drafts: string[][] | null
  readOnly: boolean
  /** Shows the component's grid as it is now, changing only the cells that differ: a text not in `grid` and the caret stay in their cell.
   *  Returns the texts whose row or column is gone. */
  follow(grid: readonly (readonly string[])[]): string[]
  /** The caret into the first cell. */
  focus(): void
  destroy(): void
}

/** The cell's text as the component has it: its text, or the last right one under a text `cellError` refuses. */
const written = (cell: Node): string => cell.attrs.written ?? cell.textContent
const paragraphOf = (schema: Schema, text: string) => schema.nodes.paragraph!.create(null, text ? schema.text(text) : null)

/** The table of `grid`; `kept`: the cell that goes on at that place, if any (its text stays while it is one the component does not have). */
function gridTable(schema: Schema, grid: readonly (readonly string[])[], cellError?: MarkdownTableFieldOptions['cellError'], kept?: (row: number, column: number) => Node | undefined): Node {
  const { table, tableRow, tableHeader, tableCell } = schema.nodes
  return table!.create(null, grid.map((row, r) => tableRow!.create(null, row.map((text, c) => {
    const type = r ? tableCell! : tableHeader!, old = kept?.(r, c)
    if (old?.type === type && written(old) === text) return old
    const draft = old?.type === type && old.attrs.written !== null ? old : undefined
    return type.create({ written: draft || cellError?.(r, c, text) ? text : null }, draft?.content ?? paragraphOf(schema, text))
  }))))
}

/** The table's cells with their place and position. */
function cells(doc: Node): { row: number; column: number; pos: number; cell: Node }[] {
  const all: { row: number; column: number; pos: number; cell: Node }[] = []
  doc.firstChild!.forEach((row, rowOffset, r) => row.forEach((cell, cellOffset, column) => { all.push({ row: r, column, pos: 1 + rowOffset + 1 + cellOffset, cell }) }))
  return all
}
function tableGrid(doc: Node, text: (cell: Node) => string = written): string[][] {
  const grid: string[][] = []
  for (const { row, cell } of cells(doc)) (grid[row] ??= []).push(text(cell))
  return grid
}

const selectCell = (tr: Transaction, pos: number): Transaction => {
  const $cell = tr.doc.resolve(pos + 1)
  return tr.setSelection(TextSelection.between($cell, tr.doc.resolve(pos + tr.doc.nodeAt(pos)!.nodeSize - 1))).scrollIntoView()
}
const setText = (tr: Transaction, pos: number, text: string) => { const cell = tr.doc.nodeAt(pos)!; return tr.replaceWith(pos + 1, pos + cell.nodeSize - 1, paragraphOf(cell.type.schema, text)) }

/** Whether the change is typing inside one cell's text. */
function isTyping(transaction: Transaction): boolean {
  const step = transaction.steps[0]
  if (transaction.steps.length !== 1 || !(step instanceof ReplaceStep) || transaction.getMeta('uiEvent')) return false
  const $from = transaction.before.resolve(step.from)
  return $from.parent.isTextblock && $from.sameParent(transaction.before.resolve(step.to)) && (step.slice.content.firstChild?.isText ?? true)
}

function fieldExtensions(options: MarkdownTableFieldOptions) {
  const { maxRows, maxColumns, maxLength, columnName, cellError, editor: page } = options
  // The limits belong to the commands: the rails, the toolbar (its `can()`) and Tab all ask them.
  const grow = (axis: 'row' | 'column', side: 'before' | 'after') => (parent: (props: CommandProps) => boolean) => (props: CommandProps): boolean => {
    if (!isInTable(props.state)) return false
    const rect = selectedRect(props.state), row = axis === 'row'
    if ((row ? rect.map.height >= maxRows : rect.map.width >= maxColumns) || (side === 'before' && (row ? rect.top : rect.left) < 1)) return false
    const done = parent(props)
    if (done && props.dispatch && !row) {
      const at = TableMap.get(props.tr.doc.firstChild!).map[side === 'before' ? rect.left : rect.right]!
      props.tr.insertText(columnName(rect.map.width), 1 + at + 2)
    }
    return done
  }
  const remove = (axis: 'row' | 'column') => (parent: (props: CommandProps) => boolean) => (props: CommandProps): boolean => {
    if (!isInTable(props.state)) return false
    const rect = selectedRect(props.state)
    const [from, count, size] = axis === 'row' ? [rect.top, rect.bottom - rect.top, rect.map.height] : [rect.left, rect.right - rect.left, rect.map.width]
    return from > 0 && size - count > 1 && parent(props)
  }
  const Grid = MarkdownTable.extend({
    extendNodeSchema(extension) {
      return { ...this.parent?.(extension), ...(extension.name === 'table' ? { gridField: true } : {}) }
    },
    // Tiptap copies what is not named here from the parent and calls the parent too: its plugins would come twice.
    addProseMirrorPlugins() { return this.parent?.() ?? [] },
    addCommands() {
      const parent = this.parent!() as Record<string, () => (props: CommandProps) => boolean>
      return {
        ...parent,
        addRowBefore: () => grow('row', 'before')(parent.addRowBefore!()), addRowAfter: () => grow('row', 'after')(parent.addRowAfter!()),
        addColumnBefore: () => grow('column', 'before')(parent.addColumnBefore!()), addColumnAfter: () => grow('column', 'after')(parent.addColumnAfter!()),
        deleteRow: () => remove('row')(parent.deleteRow!()), deleteColumn: () => remove('column')(parent.deleteColumn!()),
      }
    },
    addKeyboardShortcuts() {
      const enter = (step: 1 | -1) => () => {
        const { state, view } = this.editor
        if (!isInTable(state)) return true
        const rect = selectedRect(state), row = step > 0 ? rect.bottom : rect.top - 1
        if (row >= 0 && row < rect.map.height) view.dispatch(selectCell(state.tr, 1 + rect.map.map[row * rect.map.width + rect.left]!))
        return true
      }
      return {
        // As in the page's table, but an empty last row lets the keyboard go on, out of the field.
        Tab: () => {
          const { editor } = this
          if (editor.commands.goToNextCell()) return true
          if (!editor.state.doc.firstChild!.lastChild!.textContent) return false
          return editor.can().addRowAfter() && editor.chain().addRowAfter().goToNextCell().run()
        },
        'Shift-Tab': () => this.editor.commands.goToPreviousCell(),
        Enter: enter(1), 'Shift-Enter': enter(-1),
        'Mod-a': () => {
          const { state, view } = this.editor, all = cells(state.doc)
          view.dispatch(state.tr.setSelection(CellSelection.create(state.doc, all[0]!.pos, all.at(-1)!.pos)))
          return true
        },
      }
    },
  })
  const Field = Extension.create({
    name: 'tableField',
    // Ahead of the table's own paste.
    priority: 1_000,
    addCommands() {
      // `preventDispatch`: the page's undo comes back as `follow`, which changes this state before the command would dispatch its own.
      const history = (name: 'undo' | 'redo') => () => ({ tr, dispatch, view }: CommandProps): boolean => {
        if (!dispatch) return (page?.can() as unknown as Record<string, (() => boolean) | undefined>)?.[name]?.() ?? false
        tr.setMeta('preventDispatch', true)
        // A text the component does not have is newer than the page's last step.
        const { from, to } = view.state.selection, drafts = cells(view.state.doc).filter(({ pos, cell }) => cell.attrs.written !== null && from <= pos + cell.nodeSize && to >= pos)
        if (name === 'undo' && drafts.length) { const back = view.state.tr; for (const { pos, cell } of drafts.reverse()) setText(back, pos, written(cell)); view.dispatch(back); return true }
        return (page?.commands as unknown as Record<string, (() => boolean) | undefined>)?.[name]?.() ?? false
      }
      return { undo: history('undo'), redo: history('redo') } as object
    },
    addKeyboardShortcuts() {
      const run = (name: 'undo' | 'redo') => () => { (this.editor.commands as unknown as Record<string, () => boolean>)[name]!(); return true }
      return { 'Mod-z': run('undo'), 'Mod-y': run('redo'), 'Shift-Mod-z': run('redo'), Escape: () => { options.onEscape?.(); return !!options.onEscape } }
    },
    addProseMirrorPlugins() {
      const { editor } = this
      return [new Plugin({
        // Each cell with an error remembers the last right text, wherever it is moved to.
        appendTransaction(_transactions, before, state) {
          let tr: Transaction | undefined, old: string[][] | undefined
          for (const { row, column, pos, cell } of cells(state.doc)) {
            const wrong = !!cellError?.(row, column, cell.textContent)
            if (wrong !== (cell.attrs.written !== null)) (tr ??= state.tr).setNodeAttribute(pos, 'written', wrong ? (old ??= tableGrid(before.doc))[row]?.[column] ?? '' : null)
          }
          return tr
        },
        // Whatever a paste, a drop or a cut made of it stays the grid the options allow.
        filterTransaction(tr) {
          if (!tr.docChanged) return true
          const table = tr.doc.firstChild!, width = table.firstChild!.childCount
          let valid = table.childCount > 1 && table.childCount <= maxRows && width > 1 && width <= maxColumns
          table.forEach((row, _offset, r) => {
            if (row.childCount !== width) valid = false
            row.forEach(cell => { if (cell.type.name !== (r ? 'tableCell' : 'tableHeader') || cell.attrs.colspan > 1 || cell.attrs.rowspan > 1 || cell.textContent.length > maxLength) valid = false })
          })
          return valid
        },
        props: {
          attributes(state): Record<string, string> {
            // A phone's keyboard for the values, as the caret stands in one.
            const { $head } = state.selection
            return $head.depth > 1 && $head.index(1) > 0 && $head.index(2) > 0 ? { inputmode: 'decimal' } : {}
          },
          decorations(state) {
            const caret = state.selection instanceof TextSelection ? state.selection.head : -1
            return DecorationSet.create(state.doc, cells(state.doc).flatMap(({ row, column, pos, cell }) => {
              const end = pos + cell.nodeSize
              const error = cell.attrs.written === null || caret > pos && caret < end ? null : cellError?.(row, column, cell.textContent)
              if (!error) return []
              // The message is drawn by the paragraph's own ::after: no element the caret or a click could end up in.
              return [Decoration.node(pos, end, { 'aria-invalid': 'true' }), Decoration.node(pos + 1, end - 1, { 'data-error': error })]
            }))
          },
          // Excel, Google Sheets, a page's table and a plain list all give their cells as tab-separated text; formatting has no place here.
          handlePaste(view, event) {
            const text = event.clipboardData?.getData('text/plain')
            if (!text || !isInTable(view.state)) return false
            const data = parseTabSeparated(text), { state } = view, width = Math.max(...data.map(row => row.length))
            const clean = (value: string) => value.replace(/\s*\n\s*/g, ' ').slice(0, maxLength)
            if (data.length === 1 && width === 1 && !(state.selection instanceof CellSelection)) { view.dispatch(state.tr.insertText(clean(data[0]![0]!)).setMeta('uiEvent', 'paste').scrollIntoView()); return true }
            const rect = selectedRect(state), grid = tableGrid(state.doc, cell => cell.textContent), columns = grid[0]!.length
            // A larger selection repeats the values, as in the page's table and in Excel.
            const selected = state.selection instanceof CellSelection
            const down = Math.max(data.length, selected ? rect.bottom - rect.top : 0), right = Math.max(width, selected ? rect.right - rect.left : 0)
            const bottom = Math.min(maxRows, rect.top + down), end = Math.min(maxColumns, rect.left + right)
            const next = Array.from({ length: Math.max(grid.length, bottom) }, (_, r) => Array.from({ length: Math.max(columns, end) }, (_, c) =>
              r >= rect.top && r < bottom && c >= rect.left && c < end ? clean(data[(r - rect.top) % data.length]![(c - rect.left) % width] ?? '')
                : grid[r]?.[c] ?? (r === 0 ? columnName(c) : '')))
            // A wrong text gets the right one of its place from the plugin above.
            const tr = state.tr.replaceWith(0, state.doc.content.size, gridTable(state.schema, next)), { map, width: across } = TableMap.get(tr.doc.firstChild!)
            tr.setSelection(CellSelection.create(tr.doc, 1 + map[rect.top * across + rect.left]!, 1 + map[(bottom - 1) * across + end - 1]!))
            dispatchMarkdownHistoryOperation(editor, tr.scrollIntoView())
            if (bottom < rect.top + down || end < rect.left + right) options.onClipped?.()
            return true
          },
        },
      })]
    },
  })
  const attributes = { written: { default: null, rendered: false } }
  return [
    TiptapNode.create({ name: 'doc', topNode: true, content: 'table' }),
    StarterKit.configure({ document: false, paragraph: false, blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false, dropcursor: false, gapcursor: false,
      hardBreak: false, heading: false, horizontalRule: false, italic: false, link: false, listItem: false, listKeymap: false, orderedList: false, strike: false, trailingNode: false, underline: false, undoRedo: false }),
    // One line of text; `pre` keeps a line break a stored grid may hold.
    TiptapNode.create({ name: 'paragraph', content: 'text*', whitespace: 'pre', parseHTML: () => [{ tag: 'p' }], renderHTML: () => ['p', 0] }),
    Grid.configure({ resizable: false, renderWrapper: true, HTMLAttributes: { class: 'tt-table' } }),
    TableRow, TableHeader.extend({ content: 'paragraph', addAttributes() { return { ...this.parent?.(), ...attributes } } }),
    TableCell.extend({ content: 'paragraph', addAttributes() { return { ...this.parent?.(), ...attributes } } }),
    PlainTextCopy, TableControls, Field,
  ]
}

export function createMarkdownTableField(host: HTMLElement, options: MarkdownTableFieldOptions): MarkdownTableField {
  const element = host.ownerDocument.createElement('div'), body = host.ownerDocument.createElement('div')
  // The classes the page's table styles are written for.
  element.className = 'md-editor compact md-table-field'; body.className = 'editor-body'
  element.setAttribute(markdownOverlayOwnerAttribute, createMarkdownOverlayOwnerId())
  element.append(body); host.append(element)
  const attributes = (readOnly: boolean): Record<string, string> => ({ 'aria-label': options.label, ...readOnly ? { role: 'group' } : { role: 'textbox', 'aria-multiline': 'true' } })
  let known = JSON.stringify(options.grid), typed = ''
  const editor = createTiptapEditor({
    element: body, extensions: fieldExtensions(options), editable: !options.readOnly, editorProps: { attributes: attributes(!!options.readOnly) },
    onUpdate({ transaction }) {
      const { $head } = editor.state.selection, cell = isTyping(transaction) ? `${$head.index(1)},${$head.index(2)}` : '', joins = !!cell && cell === typed
      typed = endsWord(transaction) ? '' : cell
      const now = JSON.stringify(tableGrid(editor.state.doc))
      if (now === known) return
      known = now; options.onInput?.(joins)
    },
  })
  const { schema } = editor
  const filled = editor.state.tr.replaceWith(0, editor.state.doc.content.size, gridTable(schema, options.grid, options.cellError))
  editor.view.dispatch(filled.setSelection(TextSelection.atStart(filled.doc)).setMeta('preventUpdate', true))
  // Ctrl+Z on a rail undoes as in the cells.
  element.addEventListener('keydown', createUndoFromControls(editor))
  const unregister = options.editor && registerTableField(options.editor, editor)
  return {
    element,
    get grid() { return tableGrid(editor.state.doc) },
    get drafts() { return cells(editor.state.doc).some(({ cell }) => cell.attrs.written !== null) ? tableGrid(editor.state.doc, cell => cell.textContent) : null },
    set drafts(texts) {
      const { tr } = editor.state
      for (const { row, column, pos, cell } of cells(editor.state.doc).reverse()) { const text = texts ? texts[row]?.[column] : written(cell); if (text !== undefined && text !== cell.textContent) setText(tr, pos, text) }
      if (tr.docChanged) editor.view.dispatch(tr)
    },
    get readOnly() { return !editor.isEditable },
    set readOnly(readOnly) { editor.setOptions({ editorProps: { attributes: attributes(readOnly) } }); editor.setEditable(!readOnly, false) },
    follow(grid) {
      const { state } = editor, table = state.doc.firstChild!, before = tableGrid(state.doc), all = cells(state.doc)
      const { rows, columns } = alignGrid(before, grid), { tr } = state
      known = JSON.stringify(grid)
      if (known !== JSON.stringify(before)) {
        const next = gridTable(schema, grid, options.cellError, (r, c) => rows[r]! < 0 || columns[c]! < 0 ? undefined : table.child(rows[r]!).child(columns[c]!))
        if (before.length === grid.length && before[0]!.length === grid[0]!.length) for (const { row, column, pos, cell } of [...all].reverse()) { const now = next.child(row).child(column); if (now !== cell) tr.replaceWith(pos, pos + cell.nodeSize, now) }
        else tr.replaceWith(0, state.doc.content.size, next)
        // The selection stays in its cells, wherever they are now; in their place when they are gone.
        const map = TableMap.get(tr.doc.firstChild!), { selection } = state
        const place = ($pos: typeof selection.$head) => { const now = (kept: number[], at: number) => kept.includes(at) ? kept.indexOf(at) : Math.min(at, kept.length - 1); return 1 + map.map[now(rows, $pos.index(1)) * map.width + now(columns, $pos.index(2))]! }
        const text = selection instanceof TextSelection, [anchor, head] = text ? [selection.$anchor, selection.$head] : selection instanceof CellSelection ? [selection.$anchorCell, selection.$headCell] : []
        const [from, to] = [anchor ? place(anchor) : -1, head ? place(head) : -1]
        const inside = (pos: number, offset: number) => pos + 2 + Math.min(offset, tr.doc.nodeAt(pos)!.content.size - 2)
        if (from >= 0 && to >= 0) tr.setSelection(text ? TextSelection.create(tr.doc, inside(from, anchor!.parentOffset), inside(to, head!.parentOffset)) : CellSelection.create(tr.doc, from, to))
      }
      const drafts = all.filter(({ cell }) => cell.attrs.written !== null)
      // Dispatched for the drafts alone too: what is wrong with a cell may have changed with the component (a pie takes no negative value).
      if (tr.docChanged || drafts.length) editor.view.dispatch(tr)
      return drafts.filter(({ row, column }) => !rows.includes(row) || !columns.includes(column)).map(({ cell }) => cell.textContent)
    },
    focus() { editor.view.focus(); editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)).scrollIntoView()) },
    destroy() { unregister?.(); editor.destroy(); element.remove() },
  }
}
