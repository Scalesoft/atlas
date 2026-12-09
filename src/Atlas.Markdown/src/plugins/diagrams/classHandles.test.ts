// @vitest-environment jsdom
// A class diagram's handles on a drawing marked as Mermaid 12.3 marks it (ids as `<render>-classId-<name>-<count>` and `id_<from>_<to>_<n>`).
import { afterEach, describe, expect, it } from 'vitest'
import { changedMeanwhile, classDrawing, dblclick, key, mount, place, press } from './handlesTestKit'

afterEach(() => { document.body.replaceChildren() })

const inSource = 'Tohle u třídy nebo vztahu udělejte ve zdroji: má generický zápis, vztah je označený na obou koncích, smazáním by diagram zůstal bez třídy, nebo má zdroj řádek, kterému náhled nerozumí (lízátko „()“, středník).'
const source = 'classDiagram\n  class Zvire["Zvíře"]\n  Zvire <|-- Kachna : dědí\n  Zvire "1" *-- "*" Noha : má\n  Kachna ..> Rybnik'
const classes = ['Zvire', 'Kachna', 'Noha', 'Rybnik'], relations = ['id_Zvire_Kachna_1', 'id_Zvire_Noha_2', 'id_Kachna_Rybnik_3']
const editor = (initial = source) => mount(initial, classDrawing(classes, relations))
const lines = (text: string) => text.split('\n')

describe('a class diagram in the open editor', () => {
  it('offers its classes, then its relations, to Tab, each named for a screen reader', () => {
    const { stage } = editor()
    expect([...stage.querySelectorAll('[tabindex="0"]')].map(element => element.getAttribute('aria-label'))).toEqual([
      'Třída Zvíře', 'Třída Kachna', 'Třída Noha', 'Třída Rybnik', 'Vztah Zvíře → Kachna, dědí', 'Vztah Zvíře → Noha, má', 'Vztah Kachna → Rybnik',
    ])
  })

  it('offers no relation when the drawing has other ones than the source says, and still its classes', () => {
    const { hits, redraw, stage } = editor()
    redraw(classDrawing(classes, ['id_Zvire_Kachna_1', 'id_Zvire_Noha_2', 'id_Kachna_Rybnik_4']))
    expect([hits().length, stage.querySelectorAll('g.node[tabindex="0"]').length]).toEqual([0, 4])
  })

  it('offers nothing that depends on a source it cannot follow, saying why', () => {
    const { hits, node, written, said } = editor('classDiagram\n  Zvire <|-- Kachna\n  bar ()-- foo')
    expect(hits().length).toBe(0)
    key(node('Kachna'), { key: 'Delete' })
    expect([written, said.at(-1)]).toEqual([[], inSource])
  })

  it('renames a class by its text: its declaration gets the text, a class the source never declared gets one', () => {
    const { node, field, written, redraw } = editor()
    dblclick(node('Zvire'))
    expect(field().value).toBe('Zvíře')
    field().value = 'Zvíře: obecné'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!)[1]).toBe('  class Zvire["Zvíře#58; obecné"]')
    redraw(classDrawing(classes, relations))
    dblclick(node('Rybnik')); field().value = 'Rybník'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).slice(-2)).toEqual(['  Kachna ..> Rybnik', '  class Rybnik["Rybník"]'])
  })

  it('adds a class after another with `+`, related to it, and opens its name once drawn', () => {
    const { node, field, written, redraw } = editor()
    key(node('Kachna'), { key: '+' })
    expect(lines(written.at(-1)!).slice(-2)).toEqual(['  class N5["Nová"]', '  Kachna --> N5'])
    redraw(classDrawing([...classes, 'N5'], [...relations, 'id_Kachna_N5_4']))
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, 'Nová'])
    field().value = 'Vejce'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).at(-2)).toBe('  class N5["Vejce"]')
  })

  it('removes a class with its relations, and leaves the last one to the source', () => {
    const { node, written, said } = editor()
    key(node('Kachna'), { key: 'Delete' })
    // Rybnik was named only by the relation that goes: it stays, declared where that line was.
    expect(written.at(-1)).toBe('classDiagram\n  class Zvire["Zvíře"]\n  class Rybnik\n  Zvire "1" *-- "*" Noha : má')
    const last = mount('classDiagram\n  class A', classDrawing(['A'], []))
    key(last.node('A'), { key: 'Delete' })
    expect([last.written, last.said.at(-1)]).toEqual([[], inSource])
  })

  it('draws a relation from a class to another by a drag and asks for its text at once', () => {
    const { node, port, pointerOver, over, said, field, written, redraw } = editor()
    pointerOver(node('Kachna'))
    press(port('right'), 'pointerdown', { clientX: 10, clientY: 10 })
    over(node('Noha')); press(port('right'), 'pointermove', { clientX: 60, clientY: 60 })
    expect([node('Noha').hasAttribute('data-drop-target'), said.at(-1)]).toEqual([true, 'Puštěním spojíte „Kachna“ → „Noha“.'])
    press(port('right'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(written.at(-1)).toBe(`${source}\n  Kachna --> Noha`)
    redraw(classDrawing(classes, [...relations, 'id_Kachna_Noha_4']))
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, ''])
    field().value = 'plave'; key(field(), { key: 'Enter' })
    expect(written.at(-1)).toBe(`${source}\n  Kachna --> Noha : plave`)
  })
})

describe('the relation bar of a class diagram', () => {
  it('shows the kind of the selected relation and draws it as another, which the next drawing selects again', () => {
    const { bar, button, hit, written, redraw } = editor()
    press(hit(0), 'pointerdown')
    expect([bar('edge').getAttribute('aria-label'), ['Dědičnost', 'Kompozice', 'Závislost'].map(label => button('edge', label).getAttribute('aria-pressed'))]).toEqual(['Vztah', ['true', 'false', 'false']])
    button('edge', 'Kompozice').click()
    expect(lines(written.at(-1)!)[2]).toBe('  Zvire *-- Kachna : dědí')
    redraw(classDrawing(classes, relations))
    expect([hit(0).hasAttribute('data-selected'), button('edge', 'Kompozice').getAttribute('aria-pressed')]).toEqual([true, 'true'])
    // An arrow keeps the end it was on; a dotted line with a diamond is no kind of the bar.
    press(hit(2), 'pointerdown')
    button('edge', 'Realizace').click()
    expect(lines(written.at(-1)!)[4]).toBe('  Kachna ..|> Rybnik')
  })

  it('writes nothing when the kind chosen is the one the relation is', () => {
    const { button, hit, written } = editor()
    press(hit(0), 'pointerdown')
    button('edge', 'Dědičnost').click()
    expect(written).toEqual([])
  })

  it('offers no relation of a source with a line it cannot follow, even when the drawing has as many as it read', () => {
    const { hits, node } = mount('classDiagram\n  A --> B\n  bar ()-- foo', classDrawing(['A', 'B'], ['id_A_B_1']))
    expect([hits().length, node('A').getAttribute('tabindex')]).toEqual([0, '0'])
  })

  it('leaves a relation marked at both ends to the source: its kinds are off and say why', () => {
    const { button, hit, written } = mount('classDiagram\n  Zvire <|--|> Kachna', classDrawing(['Zvire', 'Kachna'], ['id_Zvire_Kachna_1']))
    press(hit(0), 'pointerdown')
    expect([button('edge', 'Dědičnost').disabled, button('edge', 'Dědičnost').title, written]).toEqual([true, inSource, []])
  })

  it('turns a relation round with its cardinalities, names it and removes it', () => {
    const { button, hit, field, written, redraw } = editor()
    press(hit(1), 'pointerdown')
    button('edge', 'Obrátit směr').click()
    expect(lines(written.at(-1)!)[3]).toBe('  Noha "*" *-- "1" Zvire : má')
    redraw(classDrawing(classes, ['id_Zvire_Kachna_1', 'id_Noha_Zvire_2', 'id_Kachna_Rybnik_3']))
    key(hit(1), { key: 'F2' })
    expect(field().value).toBe('má')
    field().value = 'je částí'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!)[3]).toBe('  Noha "*" *-- "1" Zvire : je částí')
    redraw(classDrawing(classes, ['id_Zvire_Kachna_1', 'id_Noha_Zvire_2', 'id_Kachna_Rybnik_3']))
    key(hit(1), { key: 'Delete' })
    // Noha was named only by that relation: it stays.
    expect(lines(written.at(-1)!).slice(1)).toEqual(['  class Zvire["Zvíře"]', '  Zvire <|-- Kachna : dědí', '  class Noha', '  Kachna ..> Rybnik'])
  })

  it('moves the end of a relation by a grip and leaves the class it came from declared', () => {
    const { hit, grip, node, over, written, redraw } = editor()
    place(hit(2), 50, 100, 20, 40); press(hit(2), 'pointerdown')
    press(grip('to'), 'pointerdown', { clientX: 70, clientY: 140 })
    over(node('Noha')); press(grip('to'), 'pointermove', { clientX: 200, clientY: 300 })
    expect(['Zvire', 'Kachna', 'Noha', 'Rybnik'].map(id => node(id).hasAttribute('data-drop'))).toEqual([true, true, true, false])
    press(grip('to'), 'pointerup', { clientX: 200, clientY: 300 })
    expect(lines(written.at(-1)!).slice(-2)).toEqual(['  Kachna ..> Noha', '  class Rybnik'])
    redraw(classDrawing(classes, ['id_Zvire_Kachna_1', 'id_Zvire_Noha_2', 'id_Kachna_Noha_3']))
    expect(hit(2).hasAttribute('data-selected')).toBe(true)
  })

  it('writes nothing for a relation a colleague has changed while its end is dragged', () => {
    const { hit, grip, node, over, written, said, type } = editor()
    place(hit(0), 50, 100, 20, 40); press(hit(0), 'pointerdown')
    press(grip('from'), 'pointerdown', { clientX: 50, clientY: 100 })
    over(node('Noha')); press(grip('from'), 'pointermove', { clientX: 200, clientY: 300 })
    type(source.replace('<|--', '*--'))
    press(grip('from'), 'pointerup', { clientX: 200, clientY: 300 })
    expect([written, said.at(-1)]).toEqual([[], changedMeanwhile])
  })
})
