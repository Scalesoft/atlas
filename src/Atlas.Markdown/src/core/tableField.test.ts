// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import { CellSelection } from '@tiptap/pm/tables'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runTableAxisCommand } from '../features/table/commands'
import { moveColumn } from '../features/table/columnOrder'
import { moveRow, sortSelectedColumn } from '../features/table/rowOrder'
import { tableFieldsOf } from '../features/table/fields'
import { parseTabSeparated } from '../features/table/tabSeparated'
import { queryCommand } from './commands'
import { createMarkdownTableField, type MarkdownTableField, type MarkdownTableFieldOptions } from './tableField'

const undone: string[] = []
const owner = { view: { dom: document.body }, commands: { undo: () => !!undone.push('undo'), redo: () => !!undone.push('redo') } } as unknown as Editor
const start = [['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '1'], ['Únor', '20', '2']]
let field: MarkdownTableField | undefined
afterEach(() => { field?.destroy(); field = undefined; undone.length = 0; document.body.replaceChildren() })

function mount(options: Partial<MarkdownTableFieldOptions> = {}) {
  field = createMarkdownTableField(document.body, { editor: owner, grid: start, label: 'Data', maxRows: 6, maxColumns: 5, maxLength: 20, columnName: index => `Řada ${index}`, ...options })
  const editor = tableFieldsOf(owner)[0]!
  editor.setOptions({ editorProps: { ...editor.options.editorProps, handleScrollToSelection: () => true } })
  const at = (row: number, column: number) => {
    let pos = -1
    editor.state.doc.firstChild!.forEach((line, lineOffset, r) => line.forEach((_cell, offset, c) => { if (r === row && c === column) pos = 2 + lineOffset + offset }))
    return pos
  }
  return {
    field, editor,
    caret: (row: number, column: number) => { editor.commands.setTextSelection(at(row, column) + 2) },
    select: (from: [number, number], to: [number, number]) => { editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, at(...from), at(...to)))) },
    key: (key: string, more: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
      editor.view.dom.dispatchEvent(event); return event.defaultPrevented
    },
    paste: (text: string) => {
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.assign(event, { clipboardData: { getData: (type: string) => type === 'text/plain' ? text : '', types: ['text/plain'], files: [], items: [] } })
      editor.view.dom.dispatchEvent(event)
    },
    here: () => { const { $head } = editor.state.selection; return [$head.index(1), $head.index(2)] },
  }
}

describe('table field', () => {
  it('shows the grid as the page\'s table, reads it back and reports only the person\'s changes', () => {
    const onInput = vi.fn(), { field, editor } = mount({ onInput })
    expect(field.element.querySelectorAll('.md-editor .editor-body .tableWrapper > table.tt-table th')).toHaveLength(3)
    expect(field.grid).toEqual(start)
    field.follow([['a', 'b'], ['c', '']])
    expect(field.grid).toEqual([['a', 'b'], ['c', '']]); expect(onInput).not.toHaveBeenCalled()
    editor.commands.insertContent('x')
    expect(field.grid[0]).toEqual(['xa', 'b']); expect(onInput).toHaveBeenCalledTimes(1)
  })
  it('moves with Tab and Enter; Tab adds a row after the last one, an empty last row lets the keyboard go', () => {
    const { field, caret, key, here } = mount()
    caret(1, 1)
    expect(key('Tab')).toBe(true); expect(here()).toEqual([1, 2])
    expect(key('Tab', { shiftKey: true })).toBe(true); expect(here()).toEqual([1, 1])
    expect(key('Enter')).toBe(true); expect(here()).toEqual([2, 1])
    expect(key('Enter')).toBe(true); expect(here()).toEqual([2, 1])
    expect(key('Enter', { shiftKey: true })).toBe(true); expect(here()).toEqual([1, 1])
    caret(2, 2); key('Tab')
    expect(field.grid).toHaveLength(4); expect(here()).toEqual([3, 0])
    caret(3, 2)
    expect(key('Tab')).toBe(false); expect(field.grid).toHaveLength(4)
    caret(0, 0)
    expect(key('Tab', { shiftKey: true })).toBe(false)
    // The panel's own key.
    expect(key('Enter', { ctrlKey: true })).toBe(false)
  })
  it('adds rows and named columns up to the limits, and keeps the first row, the first column and one of each other', () => {
    const { field, editor, caret, select } = mount({ maxRows: 4, maxColumns: 4 })
    caret(1, 1)
    expect(editor.commands.addColumnBefore()).toBe(true)
    expect(field.grid.map(row => row[1])).toEqual(['Řada 3', '', ''])
    expect(editor.can().addColumnAfter()).toBe(false)
    expect(queryCommand(editor, 'markdown-safe', { type: 'add-column', side: 'after' }).enabled).toBe(false)
    expect(queryCommand(editor, 'markdown-safe', { type: 'add-row', side: 'after' }).enabled).toBe(true)
    editor.commands.addRowAfter()
    expect(editor.can().addRowAfter()).toBe(false)
    caret(0, 0)
    for (const command of ['deleteRow', 'deleteColumn', 'addRowBefore', 'addColumnBefore'] as const) expect(editor.can()[command]()).toBe(false)
    select([1, 1], [3, 3])
    expect(editor.can().deleteRow()).toBe(false); expect(editor.can().deleteColumn()).toBe(false)
    expect(runTableAxisCommand(editor, 0, 'column', 1, 'delete')).toBe(true)
    expect(field.grid[0]).toEqual(['Měsíc', 'Kč', 'Lidé'])
    expect(runTableAxisCommand(editor, 0, 'row', 0, 'delete')).toBe(false)
  })
  it('moves and sorts rows and columns, never over the header or the names', () => {
    const { field, editor } = mount()
    expect(moveRow(editor, 0, 2, 1)).toBe(true)
    expect(field.grid.map(row => row[0])).toEqual(['Měsíc', 'Únor', 'Leden'])
    expect(moveColumn(editor, 0, 2, 1)).toBe(true)
    expect(field.grid[0]).toEqual(['Měsíc', 'Lidé', 'Kč'])
    expect(moveColumn(editor, 0, 1, 0)).toBe(false); expect(moveColumn(editor, 0, 0, 1)).toBe(false); expect(moveRow(editor, 0, 1, 0)).toBe(false)
    moveColumn(editor, 0, 2, 1)
    runTableAxisCommand(editor, 0, 'column', 1, 'select')
    expect(editor.commands.command(sortSelectedColumn(editor, 'ascending'))).toBe(true)
    expect(field.grid.map(row => row[1])).toEqual(['Kč', '10', '20'])
  })
  it('clears selected cells and keeps the table when all of them are selected', () => {
    const { field, key, select } = mount()
    select([1, 1], [2, 2]); key('Delete')
    expect(field.grid).toEqual([['Měsíc', 'Kč', 'Lidé'], ['Leden', '', ''], ['Únor', '', '']])
    key('a', { ctrlKey: true }); key('Backspace')
    expect(field.grid).toEqual([['', '', ''], ['', '', ''], ['', '', '']])
  })
  it('pastes a copied range from its cell on, growing the table, as one change', () => {
    const onInput = vi.fn(), { field, caret, paste } = mount({ onInput })
    caret(2, 2); paste('3\t4\r\n5\t6\r\n')
    expect(field.grid).toEqual([['Měsíc', 'Kč', 'Lidé', 'Řada 3'], ['Leden', '10', '1', ''], ['Únor', '20', '3', '4'], ['', '', '5', '6']])
    expect(onInput.mock.calls).toEqual([[false]])
  })
  it('pastes one value as text, a list down a column, and one value over a selection into each cell', () => {
    const { field, caret, paste, select } = mount()
    caret(1, 1); paste('5\n'); expect(field.grid[1]![1]).toBe('510')
    caret(1, 1); paste('7\n8'); expect(field.grid.map(row => row[1])).toEqual(['Kč', '7', '8'])
    select([1, 1], [2, 2]); paste('0'); expect(field.grid.slice(1)).toEqual([['Leden', '0', '0'], ['Únor', '0', '0']])
  })
  it('cuts a paste to the limits and says so', () => {
    const onClipped = vi.fn(), { field, caret, paste } = mount({ onClipped })
    caret(1, 1); paste(Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => '1'.repeat(30)).join('\t')).join('\n'))
    expect([field.grid.length, field.grid[0]!.length, field.grid[5]![4]]).toEqual([6, 5, '1'.repeat(20)])
    expect(onClipped).toHaveBeenCalledTimes(1)
  })
  it('refuses a character past the cell\'s length', () => {
    const { field, editor, caret } = mount({ maxLength: 5 })
    caret(1, 0); editor.commands.insertContent('x')
    expect(field.grid[1]![0]).toBe('Leden')
  })
  const cellError = (row: number, column: number, text: string) => row && column && !/^\d*$/.test(text) ? 'není číslo' : null
  it('shows a cell\'s error in it once the caret leaves, and holds its last right text for the component', () => {
    const onInput = vi.fn(), { field, editor, caret } = mount({ cellError, onInput })
    const shown = () => [...field.element.querySelectorAll<HTMLElement>('td[aria-invalid=true] p')].map(item => item.dataset.error)
    caret(1, 1); editor.commands.insertContent('x'); expect(shown()).toEqual([])
    // The host asks before leaving while a value is only here, also with the caret still in it.
    expect([...field.element.querySelectorAll('[data-md-draft]')].map(cell => cell.textContent)).toEqual(['x10'])
    expect(onInput).not.toHaveBeenCalled(); expect(field.grid).toEqual(start); expect(field.drafts![1]).toEqual(['Leden', 'x10', '1'])
    caret(1, 0); expect(shown()).toEqual(['není číslo'])
    const { drafts } = field; field.drafts = null
    expect(field.element.textContent).not.toContain('x10'); expect(field.drafts).toBeNull(); expect(field.element.querySelector('[data-md-draft]')).toBeNull()
    field.drafts = drafts; expect(shown()).toEqual(['není číslo']); expect(field.grid).toEqual(start)
  })
  it('joins typing on in a word of one cell into one step, never typing elsewhere or another change', () => {
    const onInput = vi.fn(), { editor, caret } = mount({ onInput }), type = (text: string) => editor.view.dispatch(editor.state.tr.insertText(text))
    caret(1, 0); type('a'); type('b'); type(' '); type('c'); caret(2, 0); type('d'); editor.commands.addRowAfter(); type('e')
    expect(onInput.mock.calls.map(([joins]) => joins)).toEqual([false, true, true, false, false, false, false])
  })
  it('undoes and redoes with the page around it, a text the component does not have first', () => {
    const { field, editor, caret, key } = mount({ cellError })
    caret(1, 1); editor.commands.insertContent('x'); key('z', { ctrlKey: true })
    expect(undone).toEqual([]); expect(field.drafts).toBeNull(); expect(field.element.textContent).not.toContain('x')
    key('z', { ctrlKey: true }); key('y', { ctrlKey: true }); key('Z', { ctrlKey: true, shiftKey: true })
    expect(undone).toEqual(['undo', 'redo', 'redo'])
  })
  it('follows the component\'s grid cell by cell: other cells, the caret and a refused text stay, one whose row went is given back', () => {
    const onInput = vi.fn(), { field, editor, caret, here } = mount({ cellError, onInput }), cell = () => field.element.querySelectorAll('td')[1]!
    caret(1, 1); editor.commands.insertContent('x')
    const before = cell()
    expect(field.follow([['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '5'], ['Únor', '20', '2']])).toEqual([])
    expect(cell()).toBe(before); expect(here()).toEqual([1, 1]); expect(editor.state.selection.$head.parentOffset).toBe(1)
    field.follow([['Měsíc', 'Nová', 'Kč', 'Lidé'], ['Prosinec', '', '1', '1'], ['Leden', '', '10', '5'], ['Únor', '', '20', '2']])
    expect(here()).toEqual([2, 2]); expect(field.drafts![2]![2]).toBe('x10'); expect(onInput).not.toHaveBeenCalled()
    expect(field.follow([['Měsíc', 'Nová', 'Kč', 'Lidé'], ['Prosinec', '', '1', '1'], ['Únor', '', '20', '2']])).toEqual(['x10'])
    expect(field.drafts).toBeNull()
  })
  describe('a colleague moves what the caret is in', () => {
    const at = (field: MarkdownTableField, text: string) => field.drafts?.flatMap((row, r) => row.flatMap((cell, c) => cell === text ? [[r, c]] : []))[0]
    it.each([
      ['a row dragged below', start, [start[0]!, start[2]!, start[1]!], [1, 1], [2, 1]],
      ['two columns swapped', start, start.map(row => [row[0]!, row[2]!, row[1]!]), [1, 1], [1, 2]],
      ['a row above, no labels', [['', 'Kč'], ['', '10'], ['', '20']], [['', 'Kč'], ['', ''], ['', '10'], ['', '20']], [1, 1], [2, 1]],
      ['a row above, equal labels', [['', 'Kč'], ['a', '10'], ['a', '20']], [['', 'Kč'], ['a', '5'], ['a', '10'], ['a', '20']], [2, 1], [3, 1]],
      ['a rename', start, [start[0]!, ['Prosinec', '10', '1'], start[2]!], [1, 1], [1, 1]],
    ] as [string, string[][], string[][], [number, number], [number, number]][])('%s: the caret and the unwritten text go along', (_name, grid, next, from, to) => {
      const { field, editor, caret, here } = mount({ cellError, grid, maxLength: 2000 })
      caret(...from); editor.commands.insertContent('x'); editor.view.focus()
      expect(field.follow(next)).toEqual([]); expect(here()).toEqual(to); expect(at(field, `x${grid[from[0]]![from[1]]}`)).toEqual(to)
      expect(field.grid).toEqual(next); expect(document.activeElement).toBe(editor.view.dom)
    })
    it('gives the text back and leaves the field when the row cannot be told: the next letter is in nobody\'s value', () => {
      const { field, editor, caret, here } = mount({ cellError })
      caret(1, 1); editor.commands.insertContent('x'); editor.view.focus()
      expect(field.follow([start[0]!, ['Duben', '40', '4'], start[2]!])).toEqual(['x10'])
      expect(field.drafts).toBeNull(); expect(here()).toEqual([0, 0]); expect(document.activeElement).toBe(field.element)
    })
  })
  it('takes a stored text the component cannot show any more for no draft: it is marked, and undo is the page\'s', () => {
    const { field, caret, key, editor } = mount({ cellError, grid: [start[0]!, ['Leden', 'x', '1']] })
    expect(field.element.querySelectorAll('td[aria-invalid=true]')).toHaveLength(1); expect(field.drafts).toBeNull()
    caret(1, 1); key('z', { ctrlKey: true }); expect(undone).toEqual(['undo'])
    editor.commands.insertContent('x'); expect(field.drafts![1]![1]).toBe('xx')
    key('z', { ctrlKey: true }); expect(field.drafts).toBeNull(); expect(undone).toEqual(['undo'])
  })
  it('starts a new undo step for a cell whose first letters were not a value yet', () => {
    const onInput = vi.fn(), { editor, caret } = mount({ onInput, cellError: (row, column, text) => row && column && !/^(-?\d+)?$/.test(text) ? 'není číslo' : null, grid: [start[0]!, ['Leden', '', '']] })
    const type = (text: string) => editor.view.dispatch(editor.state.tr.insertText(text))
    caret(1, 1); type('5'); caret(1, 2); type('-'); type('3'); type('4')
    expect(onInput.mock.calls.map(([joins]) => joins)).toEqual([false, false, true])
  })
  it('pastes any amount: 130 000 lines, a quoted cell of 10 MB, more than a cell holds', () => {
    const onClipped = vi.fn(), { field, caret, paste } = mount({ onClipped })
    caret(1, 1); paste('1\n'.repeat(130_000)); expect(field.grid).toHaveLength(6); expect(onClipped).toHaveBeenCalledTimes(1)
    caret(1, 0); paste(`"${'a'.repeat(10_000_000)}\n"`); expect(field.grid[1]![0]).toBe(`${'a'.repeat(15)}Leden`); expect(onClipped).toHaveBeenCalledTimes(2)
    caret(2, 0); paste(`${'b'.repeat(30)}\tc`); expect(field.grid[2]![0]).toBe('b'.repeat(20)); expect(onClipped).toHaveBeenCalledTimes(3)
  })
  it('leaves the cell alone while an input method composes in it, and marks it after', async () => {
    const onInput = vi.fn(), { field, editor, caret } = mount({ cellError, onInput }), cell = () => field.element.querySelectorAll('td')[1]!
    caret(1, 1); const before = cell(), fire = (type: string) => editor.view.dom.dispatchEvent(new CompositionEvent(type, { bubbles: true, data: 'x' }))
    fire('compositionstart'); editor.view.dispatch(editor.state.tr.insertText('x'))
    expect(cell()).toBe(before); expect(onInput).not.toHaveBeenCalled(); expect(field.grid).toEqual(start)
    expect(field.follow([start[0]!, start[1]!, ['Únor', '21', '2']])).toEqual([]); expect(cell()).toBe(before)
    fire('compositionend')
    await vi.waitFor(() => expect(field.drafts?.[1]).toEqual(['Leden', 'x10', '1'])); expect(field.grid[1]).toEqual(start[1]); expect(onInput).not.toHaveBeenCalled()
  })
  it('keeps Escape to itself when it leads out into the component: what is around must not end too', () => {
    const onEscape = vi.fn(), outer = vi.fn(), { key, caret } = mount({ onEscape }); document.body.addEventListener('keydown', outer)
    caret(1, 1); key('Escape'); document.body.removeEventListener('keydown', outer)
    expect(onEscape).toHaveBeenCalledTimes(1); expect(outer).not.toHaveBeenCalled()
  })
  it('is not written into while read-only, and leaves nothing behind', () => {
    const { field, editor } = mount({ readOnly: true })
    expect(editor.view.editable).toBe(false)
    field.readOnly = false
    expect(editor.view.editable).toBe(true); expect(editor.view.dom.getAttribute('aria-label')).toBe('Data')
    field.destroy()
    expect(tableFieldsOf(owner)).toEqual([]); expect(document.querySelector('.md-table-field')).toBeNull()
  })
})

it('reads copied spreadsheet cells, unquoting only what the spreadsheet quoted', () => {
  expect(parseTabSeparated('a\tb\r\n1\t\r\n')).toEqual([['a', 'b'], ['1', '']])
  expect(parseTabSeparated('"a\nb"\t"""x"" y"\n"slovo"\t"')).toEqual([['a\nb', '"x" y'], ['"slovo"', '"']])
})
