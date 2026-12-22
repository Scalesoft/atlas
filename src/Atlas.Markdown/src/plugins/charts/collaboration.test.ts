// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import * as Y from 'yjs'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { useCollab } from '../../collab/useCollab'
import { repairLegacyDocument } from '../../engine/legacyDocument'
import type { MarkdownModuleContext, MarkdownModuleView } from '../../core'
import { createChartsPlugin, type ChartData } from './index'
import { normalizeChart } from './data'
import { readChart } from './source'
import { createMarkdownTableField } from '../../core/tableField'

// The plot is not under test: the runtime hands out its context, whose update writes the node as the chart's editing does.
const shown = vi.hoisted(() => ({ contexts: [] as MarkdownModuleContext<ChartData>[], views: new Map<Editor, MarkdownModuleView<ChartData>>() }))
vi.mock('./runtime', () => ({ createChartRuntime: () => ({ render: (context: MarkdownModuleContext<ChartData>) => {
  shown.contexts.push(context)
  return { update: (next: MarkdownModuleContext<ChartData>) => { Object.assign(shown.contexts.find(item => item.editor === next.editor)!, { data: next.data }); shown.views.get(next.editor as Editor)?.update(next) }, destroy() {} }
} }) }))

const editors: Editor[] = []
const docs: Y.Doc[] = []
afterEach(() => {
  shown.views.forEach(view => view.destroy()) // before their page's editor, as a node view goes
  editors.splice(0).forEach(editor => editor.destroy())
  docs.splice(0).forEach(doc => doc.destroy())
  shown.contexts.length = 0; shown.views.clear(); document.body.replaceChildren()
})

const base = { version: 1, title: 'Příjmy', kind: 'bar', source: null, sourceStatus: null } as const
const rows = (grid: string[][]) => grid.map(row => ({ type: 'chartRow', content: row.map(value => ({ type: 'chartCell', attrs: { value } })) }))
const chart = (grid: string[][], data: Record<string, unknown> = {}): JSONContent => ({ type: 'chart', attrs: { data: { ...base, ...data } }, content: rows(grid) })
const grid = [['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '1'], ['Únor', '20', '2'], ['Březen', '30', '3']]

function editor(collaboration?: { doc: Y.Doc }) {
  const element = document.createElement('div'); document.body.append(element)
  const collab = collaboration ? useCollab({ documentId: 'chart-test', user: { id: String(collaboration.doc.clientID), name: 'Test' }, ydoc: collaboration.doc }).extensions : []
  const plugin = createChartsPlugin().create({ profile: 'rich', signal: new AbortController().signal } as never).extensions!
  const created = new Editor({ element, extensions: [StarterKit.configure(collaboration ? { undoRedo: false } : {}), Table, TableRow, TableHeader, TableCell, ...plugin, ...collab] })
  editors.push(created)
  return created
}
function replica(clientID: number, snapshot?: Uint8Array) {
  // Fixed ids: of two concurrent writes of one attribute Yjs keeps the higher client's (Bob, 2).
  const doc = new Y.Doc(); doc.clientID = clientID; docs.push(doc)
  if (snapshot) Y.applyUpdate(doc, snapshot)
  return { doc, editor: editor({ doc }) }
}
function pair(content: JSONContent[]) {
  const alice = replica(1)
  alice.editor.commands.setContent({ type: 'doc', content: [...content, { type: 'paragraph' }] })
  yUndoPluginKey.getState(alice.editor.state)!.undoManager.clear()
  return { alice, bob: replica(2, Y.encodeStateAsUpdate(alice.doc)) }
}
function exchange(a: ReturnType<typeof replica>, b: ReturnType<typeof replica>) {
  const fromA = Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), fromB = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc))
  Y.applyUpdate(a.doc, fromB); Y.applyUpdate(b.doc, fromA)
}
const chartAt = (editor: Editor) => { let at = -1; editor.state.doc.descendants((node, pos) => { if (at < 0 && node.type.name === 'chart') at = pos; return at < 0 }); return at }
const data = (editor: Editor): ChartData => readChart(editor.state.doc.nodeAt(chartAt(editor))!)
/** The chart's write, as its editing makes it: selected, it draws and gets its context. */
async function writer(editor: Editor) {
  editor.commands.setNodeSelection(chartAt(editor))
  await vi.waitFor(() => expect(shown.contexts.some(context => context.editor === editor)).toBe(true))
  const context = shown.contexts.find(context => context.editor === editor)!
  return (change: (data: ChartData) => Partial<ChartData>) => context.update!(normalizeChart({ ...data(editor), ...change(data(editor)) }))
}
const cell = (r: number, c: number, value: string) => (current: ChartData) => ({ grid: current.grid.map((row, at) => at === r ? row.map((old, col) => col === c ? value : old) : row) })

describe('a chart\'s data merges per cell', () => {
  it('keeps what two people write into different cells of one chart at once', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(cell(1, 1, '11'))
    bobWrites(cell(3, 2, '33'))
    exchange(alice, bob)
    expect(data(alice.editor).grid).toEqual([['Měsíc', 'Kč', 'Lidé'], ['Leden', '11', '1'], ['Únor', '20', '2'], ['Březen', '30', '33']])
    expect(bob.editor.getJSON()).toEqual(alice.editor.getJSON())
    expect(alice.editor.state.doc.nodeAt(chartAt(alice.editor))!.attrs.data).not.toHaveProperty('grid')
  })

  it('keeps one of two values written into one cell at once, whole, and both replicas agree', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(cell(2, 1, '12'))
    bobWrites(cell(2, 1, '13'))
    exchange(alice, bob)
    expect(data(alice.editor).grid[2]).toEqual(['Únor', '13', '2'])
    expect(data(bob.editor)).toEqual(data(alice.editor))
  })

  it('keeps the title, the type and a new row apart from cell values', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(current => ({ title: 'Výnosy', grid: [...current.grid, ['Duben', '40', '4']] }))
    bobWrites(cell(1, 2, '7'))
    exchange(alice, bob)
    for (const { editor } of [alice, bob]) {
      expect(data(editor)).toMatchObject({ title: 'Výnosy', grid: [['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '7'], ['Únor', '20', '2'], ['Březen', '30', '3'], ['Duben', '40', '4']] })
    }
  })

  it('removes the row a person removed and keeps a colleague\'s change of another row', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(current => ({ grid: current.grid.filter((_, r) => r !== 2) }))
    bobWrites(cell(3, 1, '31'))
    exchange(alice, bob)
    expect(data(alice.editor).grid).toEqual([['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '1'], ['Březen', '31', '3']])
    expect(data(bob.editor)).toEqual(data(alice.editor))
  })

  it('reads a column one person added and a row another added at once as a full grid, the same on both sides', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(current => ({ grid: current.grid.map((row, r) => [...row, r ? '5' : 'Nové']) }))
    bobWrites(current => ({ grid: [...current.grid, ['Duben', '40', '4']] }))
    exchange(alice, bob)
    expect(data(alice.editor).grid).toEqual([['Měsíc', 'Kč', 'Lidé', 'Nové'], ['Leden', '10', '1', '5'], ['Únor', '20', '2', '5'], ['Březen', '30', '3', '5'], ['Duben', '40', '4', '']])
    expect(data(bob.editor)).toEqual(data(alice.editor))
  })

  it('undoes one write as one step, leaving a colleague\'s', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(current => ({ title: 'Nový', ...cell(1, 1, '99')(current) }))
    bobWrites(cell(2, 2, '22'))
    exchange(alice, bob)
    const undo = yUndoPluginKey.getState(alice.editor.state)!.undoManager
    expect(undo.undoStack).toHaveLength(1)
    undo.undo()
    expect(data(alice.editor)).toMatchObject({ title: 'Příjmy', grid: [['Měsíc', 'Kč', 'Lidé'], ['Leden', '10', '1'], ['Únor', '20', '22'], ['Březen', '30', '3']] })
  })

  it('updates a linked chart cell by cell from its table, with a colleague\'s edit of another source cell', () => {
    const table = { type: 'table', attrs: { chartRef: 'chart-t' }, content: [['Měsíc', 'Kč'], ['Leden', '10'], ['Únor', '20']].map((values, r) => ({
      type: 'tableRow', attrs: { chartRef: `chart-r${r}` }, content: values.map((value, c) => ({ type: r ? 'tableCell' : 'tableHeader', attrs: { chartRef: `chart-${r}${c}` }, content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] })),
    })) }
    const linked = chart([['Měsíc', 'Kč'], ['Leden', '10'], ['Únor', '20']], { source: { tableId: 'chart-t', cells: [['chart-00', 'chart-01'], ['chart-10', 'chart-11'], ['chart-20', 'chart-21']] }, sourceStatus: 'linked' })
    const { alice, bob } = pair([table, linked])
    const typeInto = (editor: Editor, id: string, text: string) => {
      let at = -1; editor.state.doc.descendants((node, pos) => { if (node.attrs.chartRef === id && node.type.name === 'tableCell') at = pos; return at < 0 })
      editor.view.dispatch(editor.state.tr.insertText(text, at + 2 + editor.state.doc.nodeAt(at)!.textContent.length))
    }
    typeInto(alice.editor, 'chart-11', '1')
    typeInto(bob.editor, 'chart-21', '2')
    exchange(alice, bob)
    expect(data(alice.editor).grid).toEqual([['Měsíc', 'Kč'], ['Leden', '101'], ['Únor', '202']])
    expect(bob.editor.getJSON()).toEqual(alice.editor.getJSON())
  })

  it('shows a pie one person made while another typed a negative value as it merged, and a later edit keeps the cells', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(() => ({ kind: 'pie' }))
    bobWrites(cell(1, 1, '-3'))
    exchange(alice, bob)
    const shownTo = (editor: Editor) => shown.contexts.find(context => context.editor === editor)!.data
    for (const { editor } of [alice, bob]) expect(shownTo(editor)).toMatchObject({ kind: 'pie', grid: cell(1, 1, '-3')({ grid } as ChartData).grid })
  })

  it('never writes rows it refuses to show over the real ones: a title edit keeps them', async () => {
    const { alice } = pair([chart(grid)])
    const context = (await writer(alice.editor), shown.contexts.find(item => item.editor === alice.editor)!)
    // A value no merge of valid edits makes (only a client that skips the editor could): the chart is drawn without its rows.
    const at = chartAt(alice.editor) + 1 + alice.editor.state.doc.nodeAt(chartAt(alice.editor))!.child(0).nodeSize + 2
    alice.editor.view.dispatch(alice.editor.state.tr.setNodeAttribute(at, 'value', 'abc'))
    context.update!(normalizeChart({ ...context.data, title: 'Nový' }))
    const node = alice.editor.state.doc.nodeAt(chartAt(alice.editor))!
    expect(node.attrs.data.title).toBe('Nový')
    expect(node.child(1).child(1).attrs.value).toBe('abc')
    expect(node.childCount).toBe(4)
  })

  it('leaves a live chart of the old shape to the server: an edit keeps its grid in the data, read the same by every peer', async () => {
    const legacy: JSONContent = { type: 'chart', attrs: { data: { ...base, grid: [['a', 'b'], ['c', '1']] } } }
    const { alice, bob } = pair([legacy])
    expect(repairLegacyDocument(alice.editor.getJSON(), { live: true })).toEqual(alice.editor.getJSON())
    ;(await writer(alice.editor))(cell(1, 1, '2'))
    exchange(alice, bob)
    for (const { editor } of [alice, bob]) {
      expect(editor.state.doc.firstChild!.childCount).toBe(0)
      expect(editor.state.doc.firstChild!.attrs.data).toEqual({ ...base, grid: [['a', 'b'], ['c', '2']] })
    }
  })
})

describe('the data table under the plot, two people in it', () => {
  /** The chart's own rendering on the chart's context, its data unfolded. */
  async function table(editor: Editor) {
    await writer(editor)
    const context = shown.contexts.find(item => item.editor === editor)!, container = document.body.appendChild(document.createElement('div'))
    const { createChartRuntime } = await vi.importActual<typeof import('./runtime')>('./runtime')
    shown.views.set(editor, await createChartRuntime(createMarkdownTableField).render({ ...context, container }) as MarkdownModuleView<ChartData>)
    container.querySelector<HTMLButtonElement>('.md-chart-data-toggle')!.click()
    const field = container.querySelector<HTMLElement & { editor: Editor }>('.md-table-field .ProseMirror')!
    const cellOf = (r: number, c: number) => field.querySelectorAll('tr')[r]!.children[c] as HTMLElement
    return { field: field.editor, caret: (r: number, c: number) => { const at = field.editor.view.posAtDOM(cellOf(r, c), 0) + 1; field.editor.commands.setTextSelection(at + cellOf(r, c).textContent!.length) },
      text: () => [...field.querySelectorAll('tr')].map(row => [...row.children].map(item => item.textContent)),
      type: (r: number, c: number, text: string) => { const from = field.editor.view.posAtDOM(cellOf(r, c), 0) + 1; field.editor.view.dispatch(field.editor.state.tr.insertText(text, from, from + cellOf(r, c).textContent!.length)) } }
  }
  it('shows each the other\'s cell at once and keeps both, also under a cell that is not a number yet', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [a, b] = [await table(alice.editor), await table(bob.editor)]
    a.type(1, 1, '11'); b.type(3, 2, '33'); b.type(2, 1, '2x')
    exchange(alice, bob)
    const both = [['Měsíc', 'Kč', 'Lidé'], ['Leden', '11', '1'], ['Únor', '20', '2'], ['Březen', '30', '33']]
    expect(data(alice.editor).grid).toEqual(both); expect(data(bob.editor).grid).toEqual(both)
    expect(a.text()).toEqual(both); expect(b.text()).toEqual(cell(2, 1, '2x')({ grid: both } as ChartData).grid)
    b.type(2, 1, '22'); a.type(1, 0, 'Led'); exchange(alice, bob)
    expect(a.text()).toEqual(b.text()); expect(a.text().map(row => row.join())).toEqual(['Měsíc,Kč,Lidé', 'Led,11,1', 'Únor,22,2', 'Březen,30,33'])
  })
  /** The caret behind a cell's text, and typing there: what a person does, whatever the colleague did meanwhile. */
  const typeAt = (field: Editor, text: string) => { for (const letter of text) field.view.dispatch(field.state.tr.insertText(letter)) }
  it.each([
    ['row', (current: ChartData) => ({ grid: [current.grid[0]!, current.grid[2]!, current.grid[1]!, current.grid[3]!] }), ['Únor', '20', '2'], ['Leden', '105', '1']],
    ['column', (current: ChartData) => ({ grid: current.grid.map(row => [row[0]!, row[2]!, row[1]!]) }), ['Leden', '1', '105'], ['Únor', '2', '20']],
  ] as const)('goes on typing in its own value after the colleague moved its %s', async (_axis, move, first, second) => {
    const { alice, bob } = pair([chart(grid)])
    const [a, bobWrites] = [await table(alice.editor), await writer(bob.editor)]
    a.caret(1, 1); bobWrites(move); exchange(alice, bob); typeAt(a.field, '5'); exchange(alice, bob)
    for (const { editor } of [alice, bob]) expect(data(editor).grid.slice(1, 3)).toEqual([first, second])
  })
  it('a row moved while the colleague types into another one: both changes stay, in their own rows', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites(current => ({ grid: [current.grid[0]!, current.grid[2]!, current.grid[3]!, current.grid[1]!] })); bobWrites(cell(3, 1, '305')); exchange(alice, bob)
    for (const { editor } of [alice, bob]) expect(data(editor).grid.slice(1)).toEqual([['Únor', '20', '2'], ['Březen', '305', '3'], ['Leden', '10', '1']])
  })
  it('writes a value the colleague\'s change of the type made right, to both', async () => {
    const { alice, bob } = pair([chart(grid, { kind: 'pie' })])
    const [a, bobWrites] = [await table(alice.editor), await writer(bob.editor)]
    a.type(1, 1, '-3'); exchange(alice, bob); expect(data(bob.editor).grid[1]![1]).toBe('10')
    bobWrites(() => ({ kind: 'bar' })); exchange(alice, bob); await Promise.resolve(); exchange(alice, bob)
    for (const { editor } of [alice, bob]) expect(data(editor)).toMatchObject({ kind: 'bar', grid: cell(1, 1, '-3')({ grid } as ChartData).grid })
    expect(a.text()[1]![1]).toBe('-3')
  })
  it('a negative value typed while the colleague made a pie of it: the other cells are still written, to both', async () => {
    const { alice, bob } = pair([chart(grid)])
    const [a, bobWrites] = [await table(alice.editor), await writer(bob.editor)]
    bobWrites(() => ({ kind: 'pie' })); a.type(1, 1, '-3'); exchange(alice, bob)
    a.type(2, 1, '21'); exchange(alice, bob)
    for (const { editor } of [alice, bob]) { const rows = editor.state.doc.nodeAt(chartAt(editor))!; expect([1, 2].map(row => rows.child(row).child(1).attrs.value)).toEqual(['-3', '21']) }
  })
})
