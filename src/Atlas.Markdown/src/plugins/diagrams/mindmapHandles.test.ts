// @vitest-environment jsdom
// A mindmap's handles on a drawing marked as Mermaid 12.3 marks it (nodes `<render>-node_<n>` in source order, branches `edge_<parent>_<child>`).
import { afterEach, describe, expect, it } from 'vitest'
import { dblclick, key, mindmapDrawing, mount, press } from './handlesTestKit'

afterEach(() => { document.body.replaceChildren() })

const inSource = 'Tohle u uzlu udělejte ve zdroji: kořen myšlenkové mapy zůstává, uzel s větvemi se maže i s nimi nebo je posouvá výš (rozhodněte ve zdroji) a uzel nejde přesunout pod svou vlastní větev.'
const source = 'mindmap\n  root((Atlas))\n    A[Stránky]\n      B[Tabule]\n    C[Diagramy]'
const texts = ['Atlas', 'Stránky', 'Tabule', 'Diagramy'], edges = ['edge_0_1', 'edge_1_2', 'edge_0_3']
const editor = (initial = source) => mount(initial, mindmapDrawing(texts, edges))
const lines = (text: string) => text.split('\n')

describe('a mindmap in the open editor', () => {
  it('offers its nodes to Tab, each named for a screen reader, and no branch of its own', () => {
    const { stage, hits } = editor()
    expect([...stage.querySelectorAll('[tabindex="0"]')].map(element => element.getAttribute('aria-label'))).toEqual(['Uzel Atlas', 'Uzel Stránky', 'Uzel Tabule', 'Uzel Diagramy'])
    expect(hits()).toEqual([])
  })

  it('renames a node in its shape and adds a branch under it with `+`', () => {
    const { node, field, written, redraw } = editor()
    dblclick(node('2')); field().value = 'Tabule a plátno'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!)[3]).toBe('      B[Tabule a plátno]')
    redraw(mindmapDrawing(texts, edges))
    key(node('1'), { key: '+' })
    expect(lines(written.at(-1)!).slice(2, 5)).toEqual(['    A[Stránky]', '      B[Tabule a plátno]', '      N1[Nová]'])
  })

  it('removes a node without branches and leaves one with branches to the source, saying why', () => {
    const { node, written, said } = editor()
    key(node('1'), { key: 'Delete' })
    expect([written, said.at(-1)]).toEqual([[], inSource])
    key(node('3'), { key: 'Delete' })
    expect(written.at(-1)).toBe('mindmap\n  root((Atlas))\n    A[Stránky]\n      B[Tabule]')
  })

  it('moves a node with its branches under the node a line is drawn from', () => {
    const { node, port, pointerOver, over, written } = editor()
    pointerOver(node('3'))
    press(port('right'), 'pointerdown', { clientX: 10, clientY: 10 })
    over(node('1')); press(port('right'), 'pointermove', { clientX: 60, clientY: 60 }); press(port('right'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(written.at(-1)).toBe('mindmap\n  root((Atlas))\n    C[Diagramy]\n      A[Stránky]\n        B[Tabule]')
  })
})
