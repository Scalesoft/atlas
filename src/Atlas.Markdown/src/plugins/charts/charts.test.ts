// @vitest-environment jsdom
import { type Editor, type JSONContent } from '@tiptap/core'
import { Fragment } from '@tiptap/pm/model'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMarkdownEditorController, writeModuleGrid, type MarkdownEditorController, type MarkdownPlugin, type MarkdownRichValue } from '../../core'
import { chartNode, createChartsPlugin, defaultChart, insertChart, insertChartFromSelection, normalizeChart, parseChartNumber, type ChartData } from './index'
import { createMarkdownTableField } from '../../core/tableField'
import { moveRow } from '../../features/table/rowOrder'
import { createChartRuntime } from './runtime'
import { readChart } from './source'
import { chartText } from './data'

const chartRuntime = createChartRuntime(createMarkdownTableField)

/** The chart's data: the page's table in an editor of its own (core/tableField.ts). */
const dataTable = () => document.querySelector<HTMLElement & { editor: Editor }>('.md-table-field .ProseMirror')!
/** Writes a cell of it as a person does: the caret in the cell, its text typed over. */
function writeCell(row: number, column: number, text: string) {
  const { editor } = dataTable()
  editor.setOptions({ editorProps: { ...editor.options.editorProps, handleScrollToSelection: () => true } })
  let at = 0
  editor.state.doc.firstChild!.forEach((line, lineOffset, r) => line.forEach((_cell, offset, c) => { if (r === row && c === column) at = 4 + lineOffset + offset }))
  const end = at + editor.state.doc.resolve(at).parent.content.size
  editor.commands.setTextSelection({ from: at, to: end }); editor.commands.insertContent(text)
}
const canvasMocks = vi.hoisted(() => ({ cleanup: vi.fn(), render: vi.fn(), update: vi.fn() }))
vi.mock('./chartRenderer', () => ({ createChartRenderer: (...args: unknown[]) => { canvasMocks.render(...args); return { destroy: canvasMocks.cleanup, update: canvasMocks.update } } }))
const controllers: MarkdownEditorController[] = []
afterEach(() => { controllers.splice(0).forEach(controller => controller.destroy()); document.body.replaceChildren(); vi.useRealTimers(); vi.clearAllMocks() })
const tableJSON = (): JSONContent => ({ type: 'table', content: [['Měsíc', 'Příjem', 'Výdaj'], ['Leden', '1 250,50', '100'], ['Únor', '2000', '150']].map((row, r) => ({ type: 'tableRow', content: row.map(text => ({ type: r === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) })) })
function mount(document: JSONContent = { type: 'doc', content: [tableJSON(), { type: 'paragraph' }] }) {
  let editor!: Editor
  const driver: MarkdownPlugin = { id: 'chart-test-driver', apiVersion: 1, create: () => ({ onCreate(context) { editor = context.editor } }) }
  const value = { format: 'atlas-rich', version: 1, plugins: [{ id: 'charts', version: createChartsPlugin().schemaVersion ?? 1 }], document } as MarkdownRichValue
  const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createChartsPlugin(), driver], source: { kind: 'local', value } })
  controllers.push(controller)
  const host = window.document.createElement('div'); window.document.body.append(host); controller.attachView(host, { ariaLabel: 'Charts test editor' })
  return { controller, editor, host }
}
function selectTable(editor: Editor) {
  const map = TableMap.get(editor.state.doc.firstChild!)
  editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, 1 + map.map[0], 1 + map.map[map.map.length - 1])))
}
function chart(editor: Editor): ChartData {
  let data!: ChartData
  editor.state.doc.descendants(node => { if (node.type.name === 'chart') data = readChart(node) })
  return data
}
function replaceCell(editor: Editor, row: number, column: number, text: string) {
  const table = editor.state.doc.firstChild!, map = TableMap.get(table), pos = 1 + map.map[row * map.width + column]
  const cell = editor.state.doc.nodeAt(pos)!
  editor.view.dispatch(editor.state.tr.insertText(text, pos + 2, pos + cell.nodeSize - 2))
}

describe('chart on a board', () => {
  const board = async (data: ChartData = { ...defaultChart, grid: [['Měsíc', 'Kč'], ['Leden', '12'], ['Únor', '18']] }) => {
    const mounted = mount({ type: 'doc', content: [chartNode(data)] })
    mounted.host.dataset.mdSingleBlock = ''
    await vi.waitFor(() => expect(mounted.host.querySelector('.md-chart-data-toggle')).not.toBeNull())
    mounted.editor.commands.setNodeSelection(0); mounted.editor.view.focus()
    const open = () => [...document.querySelectorAll<HTMLButtonElement>('.md-context-toolbar button')].find(button => /Graf/.test(button.getAttribute('aria-label') ?? button.textContent!))!.click()
    await vi.waitFor(open)
    return { ...mounted, open }
  }
  it('opens its data once, in a panel beside the item, and keeps a value not written yet when the panel closes', async () => {
    const { editor, host, open } = await board()
    await vi.waitFor(() => expect(document.querySelector('.md-chart-data-panel .md-table-field')).not.toBeNull())
    expect(document.querySelectorAll('.md-table-field')).toHaveLength(1)
    expect(host.querySelector('.md-table-field')).toBeNull()
    writeCell(1, 1, '15')
    expect(chart(editor).grid[1]).toEqual(['Leden', '15'])
    writeCell(2, 1, '18 ks')
    dataTable().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(document.querySelector('.md-chart-data-panel:not([data-leaving])')).toBeNull()
    expect(host.querySelector('.md-chart-data-draft')!.textContent).toContain('18 ks')
    open()
    await vi.waitFor(() => expect(document.querySelector('.md-chart-data-panel:not([data-leaving]) .md-table-field')!.textContent).toContain('18 ks'))
    expect(chart(editor).grid[2]).toEqual(['Únor', '18'])
  })
  it('offers to detach a chart whose table is on another page in the panel, and then its data are written', async () => {
    const { editor } = await board({ ...defaultChart, grid: [['Měsíc', 'Kč'], ['Leden', '12']], source: { tableId: 't', cells: [['a', 'b'], ['c', 'd']] }, sourceStatus: 'missing' })
    const detach = await vi.waitFor(() => { const found = [...document.querySelectorAll<HTMLButtonElement>('.md-chart-data-panel button')].find(button => /Odpojit/.test(button.textContent!)); expect(found).toBeTruthy(); return found! })
    detach.click()
    await vi.waitFor(() => expect(chart(editor).source).toBeNull())
    writeCell(1, 1, '7')
    expect(chart(editor).grid[1]).toEqual(['Leden', '7'])
    expect(document.querySelectorAll('.md-chart-data-panel:not([data-leaving]) .md-table-field')).toHaveLength(1)
  })
})

describe('chart data', () => {
  it('parses Czech numbers, preserves gaps, rejects malformed numbers and negative pie values', () => {
    expect(parseChartNumber('1\u00a0234,50')).toBe(1234.5)
    expect(parseChartNumber('-0.25')).toBe(-0.25)
    expect(parseChartNumber(' ')).toBeNull()
    for (const invalid of ['1 2', '1,000.50', '12 Kč', 'NaN', '1,2,3', '1e3']) expect(() => parseChartNumber(invalid)).toThrow()
    expect(() => normalizeChart({ ...defaultChart, grid: [['X', 'Y'], ['A', 'abc']] })).toThrow(/Řádek 2, sloupec 2/)
    expect(() => normalizeChart({ ...defaultChart, kind: 'pie', grid: [['X', 'Y'], ['A', '-1']] })).toThrow(/nezáporné/)
  })
  it('clones input and rejects malformed source refs or oversized grids', () => {
    const data = normalizeChart(defaultChart); data.grid[1][1] = '9'
    expect(defaultChart.grid[1][1]).toBe('12')
    expect(() => normalizeChart({ ...defaultChart, version: 9 })).toThrow()
    expect(() => normalizeChart({ ...defaultChart, source: { tableId: 't', cells: [['a', 'a'], ['b', 'c'], ['d', 'e']] }, sourceStatus: 'linked' })).toThrow(/sloučené/)
    expect(() => normalizeChart({ ...defaultChart, grid: Array.from({ length: 202 }, () => ['X', '1']) })).toThrow()
  })
})

describe('linked charts', () => {
  it('queries without changes, inserts after selected table, updates values and keeps a fallback when source vanishes', () => {
    const { controller, editor } = mount(); selectTable(editor)
    const before = editor.getJSON()
    expect(controller.query(insertChartFromSelection()).enabled).toBe(true)
    expect(editor.getJSON()).toEqual(before)
    expect(controller.dispatch(insertChartFromSelection())).toBe(true)
    const original = chart(editor)
    expect(original.sourceStatus).toBe('linked'); expect(original.grid[1][1]).toBe('1 250,50')
    expect(new Set(original.source!.cells.flat()).size).toBe(9)
    expect(editor.state.doc.child(1).type.name).toBe('chart')
    replaceCell(editor, 1, 1, '3 500,25')
    expect(chart(editor).grid[1][1]).toBe('3 500,25')
    replaceCell(editor, 1, 1, 'chyba')
    expect(chart(editor).sourceStatus).toBe('invalid'); expect(chart(editor).grid[1][1]).toBe('3 500,25')
    replaceCell(editor, 1, 1, '4')
    expect(chart(editor).sourceStatus).toBe('linked')
    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.firstChild!.nodeSize))
    expect(chart(editor).sourceStatus).toBe('missing'); expect(chart(editor).grid[1][1]).toBe('4')
    expect(controller.getProjection().markdownLossy).toBe(true)
    expect(controller.getProjection().markdown).toContain('Graf z tabulky')
  })
  it('walks the page again only for a change to a block holding a chart or a chart ID', () => {
    const { controller, editor } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    // The chart's data made stale in place (no transaction): typing in the paragraph leaves the chart and the table untouched...
    ;(editor.state.doc.child(1).child(1).child(1).attrs as { value: string }).value = '7'
    editor.view.dispatch(editor.state.tr.insertText('psaní', editor.state.doc.content.size - 1))
    expect(chart(editor).grid[1][1]).toBe('7')
    // ...a change to the source table reads it again.
    replaceCell(editor, 1, 2, '120')
    expect(chart(editor).grid[1]).toEqual(['Leden', '1 250,50', '120'])
  })
  it('tracks original cell identities after row/column moves and duplicate-table paste', () => {
    const { controller, editor } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    const original = chart(editor)
    const table = editor.state.doc.firstChild!
    const rows = [table.child(0), table.child(2), table.child(1)].map(row => row.copy(Fragment.fromArray([row.child(0), row.child(2), row.child(1)])))
    const reordered = table.copy(Fragment.fromArray(rows))
    editor.view.dispatch(editor.state.tr.replaceWith(0, table.nodeSize, reordered))
    expect(chart(editor).grid).toEqual(original.grid)
    replaceCell(editor, 2, 2, '999')
    expect(chart(editor).grid[1][1]).toBe('999')
    // Paste a table copy before the linked original. The original must retain IDs.
    const originalTable = editor.state.doc.firstChild!
    editor.view.dispatch(editor.state.tr.insert(0, originalTable))
    const tables = [editor.state.doc.child(0), editor.state.doc.child(1)]
    expect(tables[1].attrs.chartRef).toBe(original.source!.tableId)
    expect(tables[0].attrs.chartRef).not.toBe(tables[1].attrs.chartRef)
    replaceCell(editor, 1, 1, '777')
    expect(chart(editor).grid[1][1]).toBe('999')
  })
  it('undo/redo restores snapshots together with source values without append loops', () => {
    const { controller, editor } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    // Break the previous history group using the public history command timing boundary.
    vi.useFakeTimers(); vi.advanceTimersByTime(1000)
    replaceCell(editor, 1, 1, '50')
    expect(chart(editor).grid[1][1]).toBe('50')
    controller.dispatch({ type: 'undo' })
    expect(chart(editor).grid[1][1]).toBe('1 250,50')
    controller.dispatch({ type: 'redo' })
    expect(chart(editor).grid[1][1]).toBe('50')
    vi.useRealTimers()
  })
  it('rejects non-table and invalid-number selection; a standalone chart has a lossless Markdown form', () => {
    const { controller, editor } = mount()
    expect(controller.dispatch(insertChartFromSelection())).toBe(false)
    replaceCell(editor, 1, 1, 'not a number'); selectTable(editor)
    expect(controller.query(insertChartFromSelection()).enabled).toBe(false)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    expect(controller.dispatch(insertChart(defaultChart))).toBe(true)
    const value = controller.getValue()
    controller.setValue(value)
    expect(chart(editor)).toEqual(defaultChart)
    expect(controller.getProjection().markdownLossy).toBe(false)
    expect(controller.getProjection().markdown).toContain('```a-chart\ntitle: Nový graf\n---\n| Období | Hodnota |')
  })
})

describe('chart data edited in the table under the plot', () => {
  /** A page of a chart and a paragraph, its data unfolded by their button. */
  async function unfolded(data: Partial<ChartData> = {}) {
    const page = mount({ type: 'doc', content: [chartNode({ ...defaultChart, title: 'Graf', ...data }), { type: 'paragraph' }] })
    const toggle = await vi.waitFor(() => { const button = page.host.querySelector<HTMLButtonElement>('.md-chart-data-toggle'); expect(button).not.toBeNull(); return button! })
    toggle.click()
    return { ...page, toggle, invalid: () => page.host.querySelector<HTMLElement>('td[aria-invalid=true] p')?.dataset.error,
      caret: (row: number, column: number) => { const { editor } = dataTable(); editor.commands.setTextSelection(editor.view.posAtDOM(dataTable().querySelectorAll('tr')[row]!.children[column]!, 0) + 1) },
      key: (key: string, more: KeyboardEventInit = {}) => { dataTable().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })) },
      /** A colleague's grid, as their transaction. */
      remote: (grid: string[][]) => { const tr = page.editor.state.tr.setMeta('addToHistory', false); writeModuleGrid(tr, 0, grid); page.editor.view.dispatch(tr) } }
  }
  it('shows the data once: the page\'s table in the unfolded region, made on the first unfolding, no panel and no inputs', async () => {
    const { host, toggle } = await unfolded()
    expect(host.querySelectorAll('.md-chart-data-reveal[data-open=true] .editor-body .tableWrapper > table.tt-table')).toHaveLength(1)
    expect(host.querySelectorAll('table')).toHaveLength(1)
    expect(dataTable().getAttribute('aria-label')).toBe('Data grafu')
    expect(document.querySelector('[role=dialog], .md-chart input')).toBeNull()
    const table = dataTable(); toggle.click(); toggle.click()
    expect(dataTable()).toBe(table)
  })
  it('writes a valid cell at once as the page\'s undo step, typing in one cell as one, and follows the page\'s undo and redo', async () => {
    const { editor, caret, key } = await unfolded(), grid = () => chart(editor).grid
    const type = (text: string) => { for (const letter of text) dataTable().editor.view.dispatch(dataTable().editor.state.tr.insertText(letter)) }
    caret(1, 1); type('34'); expect(grid()[1]).toEqual(['Leden', '3412'])
    caret(2, 1); type('5'); expect(grid()[2]).toEqual(['Únor', '518'])
    dataTable().editor.commands.addRowAfter(); expect(grid()).toHaveLength(4)
    key('z', { ctrlKey: true }); expect(grid()).toHaveLength(3); expect(dataTable().editor.state.doc.firstChild!.childCount).toBe(3)
    key('z', { ctrlKey: true }); expect(grid().map(row => row[1])).toEqual(['Hodnota', '3412', '18'])
    expect(dataTable().textContent).not.toContain('518')
    key('z', { ctrlKey: true }); expect(grid()).toEqual(defaultChart.grid)
    key('y', { ctrlKey: true }); expect(grid()[1]![1]).toBe('3412'); expect(dataTable().textContent).toContain('3412')
  })
  it('keeps a cell that is not a number to itself: the chart holds its last value, the other cells are written', async () => {
    const { editor, invalid, key, caret } = await unfolded()
    writeCell(1, 1, 'dvanáct'); expect(invalid()).toBeUndefined()
    writeCell(2, 1, '20')
    expect(invalid()).toContain('„dvanáct“ není číslo'); expect(chart(editor).grid.map(row => row[1])).toEqual(['Hodnota', '12', '20'])
    // Moved with its row, it still stands for its own last value.
    moveRow(dataTable().editor, 0, 1, 2)
    expect(chart(editor).grid.map(row => row.join())).toEqual(['Období,Hodnota', 'Únor,20', 'Leden,12'])
    // Undo takes back the unwritten text first.
    caret(2, 1); key('z', { ctrlKey: true })
    expect(dataTable().textContent).not.toContain('dvanáct'); expect(chart(editor).grid).toHaveLength(3)
    writeCell(2, 1, '15,5'); expect(chart(editor).grid[2]![1]).toBe('15,5')
  })
  it('marks a value a pie cannot show in its cell, and writes it once the type can', async () => {
    const { editor, caret, invalid } = await unfolded({ kind: 'pie' })
    writeCell(2, 1, '-3'); caret(1, 1)
    expect(invalid()).toContain('nezáporné'); expect(chart(editor).grid[2]![1]).toBe('18')
    editor.view.dispatch(editor.state.tr.setNodeAttribute(0, 'data', { ...editor.state.doc.firstChild!.attrs.data, kind: 'bar' }))
    await vi.waitFor(() => expect(chart(editor).grid[2]![1]).toBe('-3')); expect(invalid()).toBeUndefined()
  })
  it('takes a colleague\'s change of other cells in place: the invalid cell being typed, the caret and the row they added stay', async () => {
    const { editor, remote } = await unfolded()
    writeCell(1, 1, '12x')
    const cell = dataTable().querySelectorAll('td')[1]!, selection = () => { const { $head } = dataTable().editor.state.selection; return [$head.index(1), $head.index(2), $head.parentOffset] }
    remote([['Období', 'Hodnota'], ['Leden', '12'], ['Únor', '99']])
    expect(dataTable().querySelectorAll('td')[1]).toBe(cell); expect(cell.textContent).toBe('12x'); expect(selection()).toEqual([1, 1, 3])
    remote([['Období', 'Hodnota'], ['Prosinec', '1'], ['Leden', '12'], ['Únor', '99']])
    expect(selection()).toEqual([2, 1, 3]); expect(dataTable().textContent).toContain('12x')
    dataTable().editor.commands.deleteRange({ from: dataTable().editor.state.selection.head - 1, to: dataTable().editor.state.selection.head })
    dataTable().editor.commands.insertContent('5')
    expect(chart(editor).grid).toEqual([['Období', 'Hodnota'], ['Prosinec', '1'], ['Leden', '125'], ['Únor', '99']])
  })
  it('says what was typed when a colleague removes the row under an unwritten cell', async () => {
    const { host, remote } = await unfolded()
    writeCell(1, 1, 'dvanáct'); remote([['Období', 'Hodnota'], ['Únor', '18']])
    expect(host.querySelector('.md-chart-foot [role=alert]')!.textContent).toContain('dvanáct')
  })
  it('keeps a value not written yet when the chart is moved, and unfolds the data with it', async () => {
    const { editor, host } = await unfolded()
    writeCell(1, 1, '12 ks')
    const node = editor.state.doc.firstChild!
    editor.view.dispatch(editor.state.tr.delete(0, node.nodeSize)); expect(dataTable()).toBeNull()
    editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, node))
    await vi.waitFor(() => expect(dataTable()?.textContent).toContain('12 ks'))
    expect(host.querySelector('.md-chart-data-toggle')!.getAttribute('aria-expanded')).toBe('true'); expect(chart(editor).grid).toEqual(defaultChart.grid)
  })
  it('says under the folded data that a value is not written, and nothing while they are unfolded', async () => {
    const { host, toggle } = await unfolded(), note = () => host.querySelector('.md-chart-data-draft')!.textContent
    writeCell(1, 1, '12 ks'); expect(note()).toBe('')
    toggle.click(); expect(note()).toContain('12 ks')
    toggle.click(); expect(note()).toBe(''); writeCell(1, 1, '12'); toggle.click(); expect(note()).toBe('')
  })
  it('writes other cells of a pie that holds a negative value (a merge of two edits), its title and its undo; a reader hears of no draft', async () => {
    const { controller, editor, host, caret, key, invalid, remote } = await unfolded({ kind: 'pie' }), announced = vi.fn()
    editor.view.dom.addEventListener('markdown-input-error', announced)
    remote([['Období', 'Hodnota'], ['Leden', '-3'], ['Únor', '18']]); expect(invalid()).toContain('nezáporné')
    writeCell(2, 1, '20'); const grid = () => { const rows: unknown[] = []; editor.state.doc.firstChild!.forEach(row => { rows.push(row.child(1).attrs.value) }); return rows }
    expect(grid()).toEqual(['Hodnota', '-3', '20']); expect(dataTable().textContent).toContain('20')
    caret(1, 1); key('z', { ctrlKey: true }); expect(grid()).toEqual(['Hodnota', '-3', '18'])
    // No new negative value.
    writeCell(2, 1, '-1'); caret(1, 1); expect(grid()).toEqual(['Hodnota', '-3', '18']); key('z', { ctrlKey: true }); writeCell(2, 1, '18'); caret(1, 1)
    controller.setEditable(false); await Promise.resolve(); expect(host.querySelector('.md-chart-data-draft')!.textContent).toBe(''); expect(announced).not.toHaveBeenCalled()
  })
  it('shows a chart whose rows cannot be shown read-only, with the reason', async () => {
    const { editor, host, remote } = await unfolded()
    remote([['Období', 'Hodnota'], ...Array.from({ length: 201 }, (_, at) => [`${at}`, '1'])])
    expect(dataTable().getAttribute('contenteditable')).toBe('false'); expect(host.querySelector('.md-chart-status')!.textContent).toContain('200')
    remote(defaultChart.grid); expect(dataTable().getAttribute('contenteditable')).toBe('true'); expect(host.querySelector('.md-chart-status')!.textContent).toBe('')
    expect(chart(editor).grid).toEqual(defaultChart.grid)
  })
  it('Enter on the selected chart unfolds the data with the caret in the first cell, Esc goes back to the chart', async () => {
    const { editor, key, toggle } = await unfolded(); toggle.click()
    editor.view.focus(); editor.commands.setNodeSelection(0)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
    expect(toggle.getAttribute('aria-expanded')).toBe('true'); expect(document.activeElement).toBe(dataTable())
    expect(dataTable().editor.state.selection.$head.index(1)).toBe(0)
    key('Escape')
    expect(document.activeElement).toBe(editor.view.dom); expect(editor.state.selection).toMatchObject({ from: 0, node: expect.anything() })
  })
  it('leaves the right button in the table to it: the page\'s menu is not about its cells', async () => {
    const { host } = await unfolded(), right = (target: Element) => { const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }); target.dispatchEvent(event); return event.defaultPrevented }
    expect(right(dataTable().querySelector('td')!)).toBe(false); expect(right(host.querySelector('.md-chart-visual')!)).toBe(true)
  })
  it('a reader gets the same table, read-only', async () => {
    const { controller, editor, host } = await unfolded()
    controller.setEditable(false)
    await vi.waitFor(() => expect(dataTable().getAttribute('contenteditable')).toBe('false')); expect(host.querySelectorAll('.md-table-field table.tt-table')).toHaveLength(1)
    controller.setEditable(true); await vi.waitFor(() => expect(dataTable().getAttribute('contenteditable')).toBe('true'))
    expect(chart(editor).grid).toEqual(defaultChart.grid)
  })
  it('a linked chart shows no copy of its data: a way to its table and a way to detach', async () => {
    const { controller, editor, host } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.md-chart-foot button')].find(item => item.textContent === label && !item.hidden)
    const source = await vi.waitFor(() => { const found = button('Data z tabulky na stránce'); expect(found).toBeTruthy(); return found! })
    expect(button('Data grafu')).toBeUndefined(); expect(host.querySelector('.md-table-field')).toBeNull()
    source.click()
    expect(editor.state.selection.$from.node(-3).type.name).toBe('table'); expect(editor.state.selection.$from.parent.textContent).toBe('Měsíc')
    // A reader is taken to the table too.
    const cell = host.querySelector<HTMLElement>('.tableWrapper th')!, scroll = cell.scrollIntoView = vi.fn()
    controller.setEditable(false); await vi.waitFor(() => expect(button('Odpojit od tabulky')).toBeUndefined()); source.click(); expect(scroll).toHaveBeenCalledTimes(1)
    controller.setEditable(true); await vi.waitFor(() => button('Odpojit od tabulky')!.click())
    expect(chart(editor)).toMatchObject({ source: null, sourceStatus: null }); expect(document.activeElement).toBe(dataTable())
    writeCell(1, 1, '5'); expect(chart(editor).grid[1]).toEqual(['Leden', '5', '100'])
    editor.commands.undo(); editor.commands.undo(); expect(chart(editor).sourceStatus).toBe('linked')
    expect(host.querySelector('.md-table-field')).toBeNull(); expect(document.activeElement).toBe(editor.view.dom)
    expect(editor.state.doc.firstChild!.textContent).toContain('1 250,50')
    // A value not written yet is named while its table is not there, and is back with it.
    button('Odpojit od tabulky')!.click(); writeCell(1, 1, '12 ks'); editor.commands.undo(); expect(chart(editor).sourceStatus).toBe('linked')
    const note = () => host.querySelector('.md-chart-data-draft')!.textContent
    expect(note()).toContain('12 ks'); editor.commands.redo(); expect(dataTable().textContent).toContain('12 ks'); expect(note()).toBe('')
  })
  it('a chart whose table is gone shows its last values read-only, and can be detached', async () => {
    const { controller, editor, host } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    await vi.waitFor(() => expect(host.querySelector('.md-chart-data-toggle')).not.toBeNull())
    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.firstChild!.nodeSize))
    await vi.waitFor(() => host.querySelector<HTMLButtonElement>('.md-chart-data-toggle')!.click())
    expect(host.querySelector('.md-chart-status')!.textContent).toContain('odstraněna')
    expect(dataTable().getAttribute('contenteditable')).toBe('false')
    ;[...host.querySelectorAll<HTMLButtonElement>('.md-chart-foot button')].find(item => item.textContent === 'Odpojit od tabulky')!.click()
    expect(dataTable().getAttribute('contenteditable')).toBe('true')
  })
})

describe('lazy readonly chart rendering', () => {
  it('provides labelled visual and actual data table, then destroys chart resources', async () => {
    const container = document.createElement('div'), abort = new AbortController()
    const cleanup = await chartRuntime.render({ container, data: defaultChart, document: { type: 'doc' }, signal: abort.signal })
    await vi.waitFor(() => expect(canvasMocks.render).toHaveBeenCalledTimes(1))
    expect(container.querySelector('.md-chart-visual')!.getAttribute('aria-label')).toContain(defaultChart.title)
    // No table before it is asked for; without an editor around it is read-only.
    expect(container.querySelector('table')).toBeNull()
    container.querySelector<HTMLButtonElement>('.md-chart-data-toggle')!.click()
    expect([...container.querySelectorAll('td, th')].map(cell => cell.textContent)).toEqual(defaultChart.grid.flat())
    expect(container.querySelector('.md-table-field .ProseMirror')!.getAttribute('contenteditable')).toBe('false')
    // A reader has no editing control; the data disclosure, zoom and copy are for everyone.
    expect([...container.querySelectorAll('button')].filter(button => !button.hidden && !button.classList.contains('md-read-action') && !button.classList.contains('md-chart-data-toggle'))).toEqual([])
    if (typeof cleanup === 'function') cleanup()
    else cleanup?.destroy()
    expect(canvasMocks.cleanup).toHaveBeenCalledTimes(1)
  })
  it('does not create a canvas runtime after the consumer has aborted', async () => {
    const container = document.createElement('div'), abort = new AbortController(); abort.abort()
    const cleanup = await chartRuntime.render({ container, data: defaultChart, document: { type: 'doc' }, signal: abort.signal })
    await Promise.resolve()
    expect(canvasMocks.render).not.toHaveBeenCalled()
    if (typeof cleanup === 'function') cleanup()
    else cleanup?.destroy()
  })
  it('retains the same renderer during linked data edits and unrelated typing', async () => {
    const { controller, editor, host } = mount(); selectTable(editor); controller.dispatch(insertChartFromSelection())
    await vi.waitFor(() => expect(canvasMocks.render).toHaveBeenCalledTimes(1))
    const visual = host.querySelector('.md-chart-visual')!
    replaceCell(editor, 1, 1, '44')
    await vi.waitFor(() => expect(canvasMocks.update).toHaveBeenCalledTimes(1))
    expect(canvasMocks.update.mock.calls[0][0].grid[1][1]).toBe('44')
    expect(host.querySelector('.md-chart-visual')).toBe(visual)
    expect(canvasMocks.render).toHaveBeenCalledTimes(1); expect(canvasMocks.cleanup).not.toHaveBeenCalled()
    editor.view.dispatch(editor.state.tr.insertText('Unrelated', editor.state.doc.content.size - 1))
    expect(canvasMocks.update).toHaveBeenCalledTimes(1)
    editor.commands.setNodeSelection(editor.state.doc.firstChild!.nodeSize); editor.commands.deleteSelection()
    expect(canvasMocks.cleanup).toHaveBeenCalledTimes(1)
  })
})

describe('chart edited where it is shown', () => {
  // The editor's part: a chart that goes takes its title's and its data's editors along (a view left alive reads the DOM later).
  const goes: (() => void)[] = []
  afterEach(() => goes.splice(0).forEach(go => go()))
  async function shown(toolbar?: unknown, data: ChartData = defaultChart) {
    HTMLDialogElement.prototype.showModal = vi.fn()
    const { editor } = mount(), update = vi.fn(), abort = new AbortController(), container = document.createElement('div'); document.body.append(container)
    const cleanup = await chartRuntime.render({ container, data, document: editor.getJSON(), signal: abort.signal, editor, update, toolbar } as never)
    goes.push(() => {
      const views = [...container.querySelectorAll<HTMLElement & { editor: Editor }>('.ProseMirror')].map(element => element.editor)
      if (typeof cleanup === 'function') cleanup(); else cleanup?.destroy()
      expect(views.map(view => view.isDestroyed)).toEqual(views.map(() => true))
    })
    return { editor, update, container }
  }
  it('opens a formatted title for editing from any of its words', async () => {
    const { container } = await shown(undefined, { ...defaultChart, title: 'Tržby **2026**' })
    const title = container.querySelector<HTMLElement>('.md-chart-title')!
    expect(title.querySelector('strong')?.textContent).toBe('2026')
    title.querySelector('strong')!.click()
    expect(title.querySelector('.md-inline-field')).not.toBeNull()
  })
  it('reads a title of inline Markdown as its words where only text fits (the text projection)', () => {
    expect(chartText({ ...defaultChart, title: 'Tržby **2026** a `kód`' }).split('\n')[0]).toBe('Tržby 2026 a kód')
  })
  it('edits the title in place: Enter saves, Esc cancels', async () => {
    const { update, container } = await shown()
    const title = container.querySelector<HTMLElement>('.md-chart-title')!
    title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    // The title is one line of inline Markdown, written with the page editor's inline field.
    const field = () => title.querySelector<HTMLElement & { editor?: Editor }>('.md-inline-field .ProseMirror')!
    field().editor!.chain().selectAll().insertContent('Zrušeno').run()
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(update).not.toHaveBeenCalled(); expect(title.textContent).toBe(defaultChart.title)
    title.click()
    field().editor!.chain().selectAll().insertContent('Nový ').toggleBold().insertContent('název').run()
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
    expect(update).toHaveBeenCalledTimes(1); expect(update.mock.calls[0][0].title).toBe('Nový **název**'); expect(update.mock.calls[0][0].grid).toEqual(defaultChart.grid)
  })
  it('changes the type in one way only, the toolbar\'s button: no second control on the chart, the choices apply at once', async () => {
    const buttons: { label: string; onClick: (anchor: HTMLElement) => void }[] = []
    const toolbar = { addButton: (options: { label: string; onClick: (anchor: HTMLElement) => void }) => { buttons.push(options); return document.createElement('button') } }
    const { update, container } = await shown(toolbar)
    expect(container.querySelector('.md-chart-kind-chip')).toBeNull()
    expect(buttons.map(button => button.label)).toEqual(['Typ grafu'])
    buttons[0]!.onClick(container); document.querySelector<HTMLButtonElement>('button[aria-label="Spojnicový"]')!.click()
    expect(update.mock.calls[0][0].kind).toBe('line')
  })
  it('opens and closes the data disclosure with an animation state, not abruptly: the button flips aria-expanded and the region its data-open', async () => {
    const { container } = await shown()
    const toggle = container.querySelector<HTMLButtonElement>('.md-chart-data-toggle')!, region = container.querySelector<HTMLElement>('.md-chart-data-reveal')!
    expect([toggle.getAttribute('aria-expanded'), region.dataset.open, region.inert]).toEqual(['false', 'false', true])
    expect(toggle.getAttribute('aria-controls')).toBe(region.id)
    toggle.click()
    expect([toggle.getAttribute('aria-expanded'), region.dataset.open, region.inert]).toEqual(['true', 'true', false])
    toggle.click()
    expect([toggle.getAttribute('aria-expanded'), region.dataset.open, region.inert]).toEqual(['false', 'false', true])
  })
})
