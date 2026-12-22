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
  /** Escape in a cell: the way out, into the component around; what is around that does not get the key. */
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
  /** Shows the component's grid as it is now, changing only the cells that differ: a text not in `grid` and the caret stay in their cell,
   *  wherever it is now. Returns the texts whose row or column is gone or cannot be told; the caret of such a one leaves the table. */
  follow(grid: readonly (readonly string[])[]): string[]
  /** The caret into the first cell. */
  focus(): void
  destroy(): void
}

/** The cell's text as the component has it: its text, or the last right one under a text `cellError` refuses. */
const written = (cell: Node): string => cell.attrs.written ?? cell.textContent
/** The cell holds a text the component does not have; one it has and cannot show any more (a merge) is only marked. */
const isDraft = (cell: Node): boolean => cell.attrs.written !== null && cell.attrs.written !== cell.textContent
const paragraphOf = (schema: Schema, text: string) => schema.nodes.paragraph!.create(null, text ? schema.text(text) : null)

/** The table of `grid`; `kept`: the cell that goes on at that place, if any (its text stays while it is one the component does not have). */
function gridTable(schema: Schema, grid: readonly (readonly string[])[], cellError?: MarkdownTableFieldOptions['cellError'], kept?: (row: number, column: number) => Node | undefined): Node {
  const { table, tableRow, tableHeader, tableCell } = schema.nodes
  return table!.create(null, grid.map((row, r) => tableRow!.create(null, row.map((text, c) => {
    const type = r ? tableCell! : tableHeader!, old = kept?.(r, c)
    if (old?.type === type && written(old) === text) return old
    const draft = old?.type === type && isDraft(old) ? old : undefined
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

/** `component`: its grid as the field last had it or reported it; `undoing`: the page's undo runs from the field. */
function fieldExtensions(options: MarkdownTableFieldOptions, component: { grid: readonly (readonly string[])[]; undoing: boolean }) {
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
        const { from, to } = view.state.selection, drafts = cells(view.state.doc).filter(({ pos, cell }) => isDraft(cell) && from <= pos + cell.nodeSize && to >= pos)
        if (name === 'undo' && drafts.length) { const back = view.state.tr; for (const { pos, cell } of drafts.reverse()) setText(back, pos, written(cell)); view.dispatch(back); return true }
        component.undoing = true
        try { return (page?.commands as unknown as Record<string, (() => boolean) | undefined>)?.[name]?.() ?? false } finally { component.undoing = false }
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
        // Each cell with an error remembers the last right text, wherever it is moved to. Marking a cell draws it anew, which would end an
        // input method's composition in it: after it. What the component's own change made right stays marked until it is written (follow).
        appendTransaction(transactions, _before, state) {
          if (editor.view.composing) return
          const following = transactions.some(transaction => transaction.getMeta('follow'))
          let tr: Transaction | undefined
          for (const { row, column, pos, cell } of cells(state.doc)) {
            const wrong = !!cellError?.(row, column, cell.textContent)
            if (wrong !== (cell.attrs.written !== null) && (wrong || !following)) (tr ??= state.tr).setNodeAttribute(pos, 'written', wrong ? component.grid[row]?.[column] ?? '' : null)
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
          handleDOMEvents: {
            // Once ProseMirror has read the composed text (its own delay is 20 ms).
            compositionend(view) { setTimeout(() => { if (!view.isDestroyed && !view.composing) view.dispatch(view.state.tr) }, 50); return false },
          },
          attributes(state): Record<string, string> {
            // A phone's keyboard for the values, as the caret stands in one.
            const { $head } = state.selection
            return $head.depth > 1 && $head.index(1) > 0 && $head.index(2) > 0 ? { inputmode: 'decimal' } : {}
          },
          decorations(state) {
            const caret = state.selection instanceof TextSelection ? state.selection.head : -1
            return DecorationSet.create(state.doc, cells(state.doc).flatMap(({ row, column, pos, cell }) => {
              const end = pos + cell.nodeSize
              // A value held only here: the host asks before the person leaves it.
              const draft = isDraft(cell) ? [Decoration.node(pos, end, { 'data-md-draft': '' })] : []
              const error = cell.attrs.written === null || caret > pos && caret < end ? null : cellError?.(row, column, cell.textContent)
              if (!error) return draft
              // The message is drawn by the paragraph's own ::after: no element the caret or a click could end up in.
              return [...draft, Decoration.node(pos, end, { 'aria-invalid': 'true' }), Decoration.node(pos + 1, end - 1, { 'data-error': error })]
            }))
          },
          // Excel, Google Sheets, a page's table and a plain list all give their cells as tab-separated text; formatting has no place here.
          handlePaste(view, event) {
            const text = event.clipboardData?.getData('text/plain')
            if (!text || !isInTable(view.state)) return false
            const data = parseTabSeparated(text), { state } = view, width = data.reduce((most, row) => Math.max(most, row.length), 0)
            let clipped = false
            const clean = (value: string, room = maxLength) => { if (value.length > room) clipped = true; return value.slice(0, room).replace(/\s*\n\s*/g, ' ') }
            if (data.length === 1 && width === 1 && !(state.selection instanceof CellSelection)) {
              const { $from, from, to } = state.selection, added = clean(data[0]![0]!, maxLength - $from.parent.content.size + to - from)
              if (added) view.dispatch(state.tr.insertText(added).setMeta('uiEvent', 'paste').scrollIntoView())
              if (clipped) options.onClipped?.()
              return true
            }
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
            if (clipped || bottom < rect.top + down || end < rect.left + right) options.onClipped?.()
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
  const component = { grid: options.grid, undoing: false }
  let known = JSON.stringify(options.grid), typed = '', parted = false
  const editor = createTiptapEditor({
    element: body, extensions: fieldExtensions(options, component), editable: !options.readOnly, editorProps: { attributes: attributes(!!options.readOnly) },
    onUpdate({ transaction }) {
      const { $head } = editor.state.selection, cell = isTyping(transaction) ? `${$head.index(1)},${$head.index(2)}` : '', joins = !!cell && cell === typed
      typed = endsWord(transaction) ? '' : cell
      // A step of its own whose first letters were not a value yet stays one.
      if (!joins) parted = true
      const now = grid(), text = JSON.stringify(now)
      if (text === known) return
      known = text; component.grid = now
      const apart = parted; parted = false; options.onInput?.(!apart)
    },
  })
  /** The component's grid with what was written since: of a cell just being composed that is no value yet, the last one. */
  const grid = () => tableGrid(editor.state.doc).map((row, r) => row.map((text, c) => editor.view.composing && options.cellError?.(r, c, text) ? component.grid[r]?.[c] ?? '' : text))
  const { schema } = editor
  const filled = editor.state.tr.replaceWith(0, editor.state.doc.content.size, gridTable(schema, options.grid, options.cellError))
  editor.view.dispatch(filled.setSelection(TextSelection.atStart(filled.doc)).setMeta('preventUpdate', true))
  // The field took Escape (ProseMirror's own handling lets it bubble): a board's card around must not end its editing with it.
  element.addEventListener('keydown', event => { if (event.key === 'Escape' && options.onEscape && editor.isEditable) event.stopPropagation() })
  // Ctrl+Z on a rail undoes as in the cells.
  element.addEventListener('keydown', createUndoFromControls(editor))
  const unregister = options.editor && registerTableField(options.editor, editor)
  return {
    element,
    get grid() { return grid() },
    get drafts() { return cells(editor.state.doc).some(({ cell }) => isDraft(cell)) ? tableGrid(editor.state.doc, cell => cell.textContent) : null },
    set drafts(texts) {
      const { tr } = editor.state
      for (const { row, column, pos, cell } of cells(editor.state.doc).reverse()) { const text = texts ? texts[row]?.[column] : written(cell); if (text !== undefined && text !== cell.textContent) setText(tr, pos, text) }
      if (tr.docChanged) editor.view.dispatch(tr)
    },
    get readOnly() { return !editor.isEditable },
    set readOnly(readOnly) { editor.setOptions({ editorProps: { attributes: attributes(readOnly) } }); editor.setEditable(!readOnly, false) },
    follow(next) {
      const { state } = editor, table = state.doc.firstChild!, before = grid(), all = cells(state.doc)
      const { rows, columns } = alignGrid(before, next), { tr } = state
      known = JSON.stringify(next); component.grid = next
      let away = false
      if (known !== JSON.stringify(before)) {
        const now = gridTable(schema, next, options.cellError, (r, c) => rows[r]! < 0 || columns[c]! < 0 ? undefined : table.child(rows[r]!).child(columns[c]!))
        if (before.length === next.length && before[0]!.length === next[0]!.length) for (const { row, column, pos, cell } of [...all].reverse()) { const other = now.child(row).child(column); if (other !== cell && next[row]![column] !== before[row]![column] || rows[row] !== row || columns[column] !== column) tr.replaceWith(pos, pos + cell.nodeSize, other) }
        else tr.replaceWith(0, state.doc.content.size, now)
        // The selection stays in its cells, wherever they are now. When they are gone it leaves the table, so the next letter goes into nobody's
        // value; the person's own undo keeps it in their place.
        const map = TableMap.get(tr.doc.firstChild!), { selection } = state
        const place = ($pos: typeof selection.$head) => { const now = (kept: number[], at: number) => { if (kept.includes(at)) return kept.indexOf(at); if (!component.undoing) away = true; return Math.min(at, kept.length - 1) }; return 1 + map.map[now(rows, $pos.index(1)) * map.width + now(columns, $pos.index(2))]! }
        const text = selection instanceof TextSelection, [anchor, head] = text ? [selection.$anchor, selection.$head] : selection instanceof CellSelection ? [selection.$anchorCell, selection.$headCell] : []
        const [from, to] = [anchor ? place(anchor) : -1, head ? place(head) : -1]
        const inside = (pos: number, offset: number) => pos + 2 + Math.min(offset, tr.doc.nodeAt(pos)!.content.size - 2)
        if (away) tr.setSelection(TextSelection.atStart(tr.doc))
        else if (from >= 0 && to >= 0) tr.setSelection(text ? TextSelection.create(tr.doc, inside(from, anchor!.parentOffset), inside(to, head!.parentOffset)) : CellSelection.create(tr.doc, from, to))
      }
      const drafts = all.filter(({ cell }) => isDraft(cell))
      // Dispatched for the drafts alone too: what is wrong with a cell may have changed with the component (a pie takes no negative value).
      const marks = drafts.length || tr.docChanged || all.some(({ row, column, cell }) => (cell.attrs.written === null) === !!options.cellError?.(row, column, cell.textContent))
      if (marks) editor.view.dispatch(tr.setMeta('follow', true))
      if (away && editor.view.hasFocus()) { element.tabIndex = -1; element.focus() }
      // What became right is written once the page's own update is over: inside a colleague's change the collaboration would not see it.
      if (drafts.length) queueMicrotask(() => { if (!editor.isDestroyed && editor.isEditable) editor.view.dispatch(editor.state.tr) })
      return drafts.filter(({ row, column }) => !rows.includes(row) || !columns.includes(column)).map(({ cell }) => cell.textContent)
    },
    focus() { editor.view.focus(); editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)).scrollIntoView()) },
    destroy() { unregister?.(); editor.destroy(); element.remove() },
  }
}
