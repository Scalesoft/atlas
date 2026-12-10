// @vitest-environment jsdom
// A state diagram's handles on a drawing marked as Mermaid 12.3 marks it (ids as `<render>-state-<name>-<count>` and `edge<count>`).
import { afterEach, describe, expect, it } from 'vitest'
import { changedMeanwhile, click, dblclick, key, mount, place, press, stateDrawing } from './handlesTestKit'
import { diagramsStrings } from './runtimeStrings'

afterEach(() => { document.body.replaceChildren() })

const inSource = 'Tohle u stavu nebo přechodu udělejte ve zdroji: je ve složeném stavu, je to fork, volba nebo „[*]“, má víc popisů, nebo má zdroj řádek, kterému náhled nerozumí (středník, vlastní styl).'
const source = 'stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Schvaleni : odeslat\n  Schvaleni --> Hotovo\n  Hotovo --> [*]'
const states = ['root_start', 'Navrh', 'Schvaleni', 'Hotovo', 'root_end'], edges = ['edge0', 'edge1', 'edge2', 'edge3']
const editor = (initial = source) => mount(initial, stateDrawing(states, edges))
const lines = (text: string) => text.split('\n')

describe('a state diagram in the open editor', () => {
  it('offers its states, then its transitions, to Tab, each named for a screen reader; a `[*]` is no stop', () => {
    const { stage } = editor()
    expect([...stage.querySelectorAll('[tabindex="0"]')].map(element => element.getAttribute('aria-label'))).toEqual([
      'Stav Navrh', 'Stav Schvaleni', 'Stav Hotovo', 'Přechod [*] → Navrh', 'Přechod Navrh → Schvaleni, odeslat', 'Přechod Schvaleni → Hotovo', 'Přechod Hotovo → [*]',
    ])
  })

  it('offers no transition when the drawing has other ones than the source says, and still its states', () => {
    const { hits, redraw, stage } = editor()
    redraw(stateDrawing(states, ['edge0', 'edge1', 'edge2']))
    expect([hits().length, stage.querySelectorAll('g.node[tabindex="0"]').length]).toEqual([0, 3])
    // Mermaid counts a note too: a drawing counted as if it had none is no match; counted as the note says, it is.
    const noted = 'stateDiagram-v2\n  [*] --> Navrh\n  note right of Navrh : poznámka\n  Navrh --> Schvaleni', note = '<path data-id="Navrh-Navrh----note-1" d="M0,0L1,1"/>'
    const wrong = mount(noted, stateDrawing(states.slice(0, 3), ['edge0', 'edge1'], note)), right = mount(noted, stateDrawing(states.slice(0, 3), ['edge0', 'edge2'], note))
    expect([wrong.hits().length, right.hits().map(item => item.getAttribute('aria-label'))]).toEqual([0, ['Přechod [*] → Navrh', 'Přechod Navrh → Schvaleni']])
  })

  it('offers nothing that depends on a source it cannot follow, saying why', () => {
    const { hits, node, written, said } = editor('stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Schvaleni; Schvaleni --> Hotovo')
    expect(hits().length).toBe(0)
    key(node('Navrh'), { key: 'Delete' })
    key(node('Navrh'), { key: '+' })
    expect([written, said.at(-1)]).toEqual([[], inSource])
  })

  it('offers no transition of a source with a line it cannot follow, even when the drawing has as many as it read', () => {
    // The unknown line could be a transition or a note, which Mermaid counts: the numbers of the drawn ones are not to be trusted.
    const { hits, node } = mount('stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Schvaleni\n  state "Název" as Foo <<choice>>', stateDrawing(['root_start', 'Navrh', 'Schvaleni'], ['edge0', 'edge1']))
    expect([hits().length, node('Navrh').getAttribute('tabindex')]).toEqual([0, '0'])
  })

  it('renames a state by its text, which the source writes beside it and the next rename changes in place', () => {
    const { bar, node, field, written, redraw } = editor()
    press(node('Navrh'), 'pointerdown')
    expect([bar('node').hasAttribute('data-shown'), bar('node').getAttribute('aria-label')]).toEqual([true, 'Stav'])
    dblclick(node('Navrh'))
    expect(field().value).toBe('Navrh')
    field().value = 'Návrh: nový'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).slice(1, 4)).toEqual(['  state "Návrh#58; nový" as Navrh', '  [*] --> Navrh', '  Navrh --> Schvaleni : odeslat'])
    redraw(stateDrawing(states, edges))
    dblclick(node('Navrh'))
    expect(field().value).toBe('Návrh: nový')
    field().value = 'Návrh'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!)[1]).toBe('  state "Návrh" as Navrh')
  })

  it('adds a state after another with `+` or a click on its point, and opens its name once drawn', () => {
    const { node, port, pointerOver, field, written, redraw } = editor()
    key(node('Navrh'), { key: '+' })
    expect(lines(written.at(-1)!).slice(-2)).toEqual(['  state "Nový" as N6', '  Navrh --> N6'])
    redraw(stateDrawing([...states, 'N6'], [...edges, 'edge4']))
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, 'Nový'])
    field().value = 'Další'; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!).at(-2)).toBe('  state "Další" as N6')
    // The point on the side the diagram comes from (the top) adds one before; a state's end has no points at all.
    pointerOver(node('Hotovo'))
    press(port('top'), 'pointerdown'); press(port('top'), 'pointerup')
    expect(lines(written.at(-1)!).at(-1)).toBe('  N7 --> Hotovo')
    pointerOver(node('root_end'))
    expect(port('top').hasAttribute('data-shown')).toBe(false)
  })

  it('removes a state with its transitions, the keyboard going to its neighbour', () => {
    const { node, written, redraw, root } = editor()
    key(node('Schvaleni'), { key: 'Delete' })
    expect(written.at(-1)).toBe('stateDiagram-v2\n  [*] --> Navrh\n  Hotovo --> [*]')
    redraw(stateDrawing(['root_start', 'Navrh', 'Hotovo', 'root_end'], ['edge0', 'edge1']))
    expect(root.activeElement).toBe(node('Navrh'))
  })

  it('draws a transition from a state to another by a drag and asks for its text at once', () => {
    const { node, port, pointerOver, over, stage, said, field, written, redraw } = editor()
    pointerOver(node('Navrh'))
    press(port('bottom'), 'pointerdown', { clientX: 10, clientY: 10 })
    // A press alone may still be a click: nothing is marked before the pointer moves.
    expect(stage.hasAttribute('data-connecting')).toBe(false)
    over(node('Hotovo')); press(port('bottom'), 'pointermove', { clientX: 60, clientY: 60 })
    // The others a transition may end on: states, and the end `[*]`; not the state it starts from, nor the start `[*]`.
    expect(states.map(id => node(id).hasAttribute('data-drop'))).toEqual([false, false, true, true, true])
    expect([node('Hotovo').hasAttribute('data-drop-target'), said.at(-1)]).toEqual([true, 'Puštěním spojíte „Navrh“ → „Hotovo“.'])
    press(port('bottom'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(written.at(-1)).toBe(`${source}\n  Navrh --> Hotovo`)
    expect(stage.hasAttribute('data-connecting')).toBe(false)
    // The new transition is the last one: its text opens, empty.
    redraw(stateDrawing(states, [...edges, 'edge4']))
    expect([field().hasAttribute('data-shown'), field().value]).toEqual([true, ''])
    field().value = 'zpět'; key(field(), { key: 'Enter' })
    expect(written.at(-1)).toBe(`${source}\n  Navrh --> Hotovo : zpět`)
  })

  it('draws a transition into the end `[*]` and from the start `[*]`, written as `[*]`', () => {
    const { node, port, pointerOver, over, written } = editor()
    pointerOver(node('Hotovo'))
    press(port('bottom'), 'pointerdown', { clientX: 10, clientY: 10 }); over(node('root_end')); press(port('bottom'), 'pointermove', { clientX: 60, clientY: 60 }); press(port('bottom'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(written.at(-1)!.endsWith('\n  Hotovo --> [*]\n  Hotovo --> [*]')).toBe(true)
    pointerOver(node('root_start'))
    press(port('bottom'), 'pointerdown', { clientX: 10, clientY: 10 }); over(node('Hotovo')); press(port('bottom'), 'pointermove', { clientX: 60, clientY: 60 }); press(port('bottom'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(written.at(-1)!.endsWith('\n  [*] --> Hotovo')).toBe(true)
  })

  it('selects a transition by its line and turns it round, names it and removes it, each once', () => {
    const { bar, button, hit, field, written, redraw } = editor()
    press(hit(1), 'pointerdown')
    expect([bar('edge').hasAttribute('data-shown'), bar('edge').getAttribute('aria-label')]).toEqual([true, 'Přechod'])
    button('edge', 'Obrátit směr').click()
    expect(lines(written.at(-1)!)[2]).toBe('  Schvaleni --> Navrh : odeslat')
    // The new drawing selects it again, so the next choice is one click away.
    redraw(stateDrawing(states, edges))
    expect(hit(1).hasAttribute('data-selected')).toBe(true)
    key(hit(1), { key: 'F2' })
    expect(field().value).toBe('odeslat')
    field().value = ''; key(field(), { key: 'Enter' })
    expect(lines(written.at(-1)!)[2]).toBe('  Schvaleni --> Navrh')
    redraw(stateDrawing(states, edges))
    key(hit(1), { key: 'Delete' })
    expect(lines(written.at(-1)!).slice(1)).toEqual(['  [*] --> Navrh', '  Schvaleni --> Hotovo', '  Hotovo --> [*]'])
    expect(written).toHaveLength(3)
  })

  it('tells parallel transitions apart by their place among them, and finds one again when the first of them was removed', () => {
    const parallel = 'stateDiagram-v2\n  A --> B\n  A --> B'
    const both = mount(parallel, stateDrawing(['A', 'B'], ['edge0', 'edge1']))
    press(both.hit(1), 'pointerdown'); both.button('edge', 'Obrátit směr').click()
    expect(both.written).toEqual(['stateDiagram-v2\n  A --> B\n  B --> A'])
    const labelled = mount('stateDiagram-v2\n  A --> B : eins\n  A --> B : zwei', stateDrawing(['A', 'B'], ['edge0', 'edge1']))
    press(labelled.hit(1), 'pointerdown')
    labelled.type('stateDiagram-v2\n  A --> B : zwei')
    labelled.button('edge', 'Obrátit směr').click()
    expect(labelled.written).toEqual(['stateDiagram-v2\n  B --> A : zwei'])
  })

  it('selects a transition by its label as well as by its line, and no `[*]` at all', () => {
    const kit = mount(source, stateDrawing(states, edges, '', ['edge1']))
    press(kit.stage.querySelector('g.edgeLabel [data-id]')!, 'pointerdown')
    expect([kit.hit(1).hasAttribute('data-selected'), kit.bar('edge').hasAttribute('data-shown')]).toEqual([true, true])
    press(kit.node('root_start'), 'pointerdown')
    expect([kit.bar('node').hasAttribute('data-shown'), kit.stage.querySelector('[data-selected]')]).toEqual([false, null])
  })

  it('opens the name of a fork or choice never (its text is the source\'s), saying why', () => {
    const fork = 'stateDiagram-v2\n  state f <<fork>>\n  [*] --> f\n  f --> A'
    const kit = mount(fork, stateDrawing(['root_start', 'f', 'A'], ['edge0', 'edge1']))
    key(kit.node('f'), { key: 'F2' })
    expect([kit.field().hasAttribute('data-shown'), kit.written, kit.said.at(-1)]).toEqual([false, [], inSource])
  })

  it('leaves a transition from `[*]` turned round to the source, saying why', () => {
    const { button, hit, written, said } = editor()
    press(hit(0), 'pointerdown')
    button('edge', 'Obrátit směr').click()
    expect([written, said.at(-1)]).toEqual([[], inSource])
  })
})

describe('moving the end of a transition', () => {
  /** The transition Navrh → Schvaleni selected, and its ends where a drag may take hold (jsdom has no path geometry). */
  const selected = () => {
    const kit = editor()
    place(kit.hit(1), 50, 100, 20, 40)
    press(kit.hit(1), 'pointerdown')
    return kit
  }
  const drag = (kit: ReturnType<typeof editor>, end: 'from' | 'to', target: string, release = true) => {
    const grip = kit.grip(end), at = end === 'from' ? { clientX: 50, clientY: 100 } : { clientX: 70, clientY: 140 }
    press(grip, 'pointerdown', at)
    kit.over(kit.node(target)); press(grip, 'pointermove', { clientX: 200, clientY: 300 })
    if (release) press(grip, 'pointerup', { clientX: 200, clientY: 300 })
    return grip
  }

  it('shows a grip on each end of the selected transition, dragged onto another state, which one write moves', () => {
    const kit = selected()
    expect(['from', 'to'].map(end => kit.shadow(`.grip[data-end=${end}]`).hasAttribute('data-shown'))).toEqual([true, true])
    drag(kit, 'to', 'Hotovo', false)
    // A state it may end on is outlined, the one under the pointer lights up and says what a release does; not the one it ends on now.
    expect(states.map(id => kit.node(id).hasAttribute('data-drop'))).toEqual([false, true, false, true, true])
    expect([kit.node('Hotovo').hasAttribute('data-drop-target'), kit.said.at(-1)]).toEqual([true, 'Puštěním přesunete konec na „Hotovo“.'])
    press(kit.grip('to'), 'pointerup', { clientX: 200, clientY: 300 })
    expect(kit.written).toEqual(['stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Hotovo : odeslat\n  Schvaleni --> Hotovo\n  Hotovo --> [*]'])
    expect(kit.stage.hasAttribute('data-connecting')).toBe(false)
    // The new drawing selects the same transition again.
    kit.redraw(stateDrawing(states, edges))
    expect(kit.hit(1).hasAttribute('data-selected')).toBe(true)
  })

  it('moves the start of a transition the same way, and leaves the state it came from in the diagram', () => {
    const kit = editor('stateDiagram-v2\n  Navrh --> Schvaleni\n  Hotovo --> [*]')
    kit.redraw(stateDrawing(['Navrh', 'Schvaleni', 'Hotovo', 'root_end'], ['edge0', 'edge1']))
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    drag(kit, 'from', 'Hotovo')
    expect(kit.written).toEqual(['stateDiagram-v2\n  Hotovo --> Schvaleni\n  Navrh\n  Hotovo --> [*]'])
  })

  it('moves an end chosen with the keyboard from the bar: Tab goes through the states, Enter moves it, Esc leaves it', () => {
    const kit = selected()
    kit.button('edge', 'Přesunout konec jinam').click()
    // The states it may end on, the first one chosen; the transition stays selected while the keyboard is on them.
    expect(kit.said.at(-1)).toBe('Enter přesune konec na „Navrh“; Tab vybere další, Esc zruší.')
    expect(kit.root.activeElement).toBe(kit.node('Navrh'))
    key(kit.node('Navrh'), { key: 'Tab' })
    expect([kit.root.activeElement, kit.hit(1).hasAttribute('data-selected'), kit.said.at(-1)]).toEqual([kit.node('Hotovo'), true, 'Enter přesune konec na „Hotovo“; Tab vybere další, Esc zruší.'])
    key(kit.node('Hotovo'), { key: 'Enter' })
    expect(kit.written).toEqual(['stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Hotovo : odeslat\n  Schvaleni --> Hotovo\n  Hotovo --> [*]'])
    expect(kit.node('Navrh').hasAttribute('data-drop')).toBe(false)
    // Esc leaves it with nothing written, the keyboard back on the transition. A `[*]` has no name or Tab stop of its own: it gets both while
    // the choice is on it, and loses them after.
    kit.redraw(stateDrawing(states, edges))
    kit.button('edge', 'Přesunout začátek jinam').click()
    expect([kit.root.activeElement, kit.node('root_start').getAttribute('aria-label')]).toEqual([kit.node('root_start'), '[*]'])
    key(kit.node('root_start'), { key: 'Escape' })
    expect([kit.written.length, kit.root.activeElement, kit.node('Hotovo').hasAttribute('data-drop'), kit.node('root_start').hasAttribute('tabindex'), kit.node('root_start').hasAttribute('aria-label')]).toEqual([1, kit.hit(1), false, false, false])
  })

  it('connects a state to another chosen with the keyboard from its bar', () => {
    const { node, button, written, said } = editor()
    press(node('Navrh'), 'pointerdown')
    button('node', 'Spojit s dalším…').click()
    expect(said.at(-1)).toBe('Enter spojí „Navrh“ → „Schvaleni“; Tab vybere další, Esc zruší.')
    key(node('Schvaleni'), { key: 'Enter' })
    expect(written).toEqual([`${source}\n  Navrh --> Schvaleni`])
  })
})

describe('a state diagram changed meanwhile, by a colleague or beside the drawing', () => {
  it('writes nothing for a transition the source no longer has, and says so', () => {
    const kit = editor()
    place(kit.hit(1), 50, 100, 20, 40); press(kit.hit(1), 'pointerdown')
    press(kit.grip('to'), 'pointerdown', { clientX: 70, clientY: 140 })
    kit.over(kit.node('Hotovo')); press(kit.grip('to'), 'pointermove', { clientX: 200, clientY: 300 })
    // The colleague changes its text while it is dragged.
    kit.type(source.replace('odeslat', 'jinak'))
    press(kit.grip('to'), 'pointerup', { clientX: 200, clientY: 300 })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], changedMeanwhile])
  })

  it('finds a transition again at its new place, when another one came in above it', () => {
    const kit = editor()
    press(kit.hit(2), 'pointerdown')
    kit.type(source.replace('  Navrh --> Schvaleni : odeslat', '  Navrh --> Schvaleni : odeslat\n  Navrh --> Hotovo'))
    kit.button('edge', 'Obrátit směr').click()
    expect(lines(kit.written.at(-1)!).slice(3, 6)).toEqual(['  Navrh --> Hotovo', '  Hotovo --> Schvaleni', '  Hotovo --> [*]'])
  })

  it('does not take the keyboard or the selection to another transition that came to the place of the one it was on', () => {
    const kit = editor()
    press(kit.hit(2), 'pointerdown'); kit.hit(2).focus()
    // A colleague's transition comes in at the top: the third transition of the new drawing is another (Navrh → Schvaleni).
    kit.type(source.replace('\n  [*] --> Navrh', '\n  Hotovo --> Navrh : nový\n  [*] --> Navrh'))
    kit.redraw(stateDrawing(states, ['edge0', 'edge1', 'edge2', 'edge3', 'edge4']), true)
    expect([kit.root.activeElement === kit.hit(2), kit.hit(2).hasAttribute('data-selected'), kit.bar('edge').hasAttribute('data-shown')]).toEqual([false, false, false])
    // The keyboard stays in the drawing, on nothing in it (an undo that renamed the part goes the same way): Ctrl+Z goes on there.
    expect(kit.root.activeElement).toBe(kit.stage.querySelector(':scope > svg'))
    // One that has kept its place is found by the keyboard again.
    const other = editor()
    press(other.hit(2), 'pointerdown'); other.hit(2).focus()
    other.type(`${source}\n  Navrh --> Hotovo`)
    other.redraw(stateDrawing(states, [...edges, 'edge4']), true)
    expect(other.root.activeElement).toBe(other.hit(2))
  })

  it('says a part changed when the node a name was typed for is gone, not that it is left to the source', () => {
    const kit = editor()
    dblclick(kit.node('Navrh')); kit.field().value = 'Zmeškaný'
    kit.type('stateDiagram-v2\n  Schvaleni --> Hotovo\n  Hotovo --> [*]')
    key(kit.field(), { key: 'Enter' })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], changedMeanwhile])
  })

  it('closes a name whose transition is gone from the new drawing, writes nothing and says what was lost', () => {
    const kit = editor()
    press(kit.hit(1), 'pointerdown'); key(kit.hit(1), { key: 'F2' })
    expect(kit.field().hasAttribute('data-shown')).toBe(true)
    kit.field().value = 'zmeškaný'
    kit.type('stateDiagram-v2\n  [*] --> Navrh\n  Schvaleni --> Hotovo\n  Hotovo --> [*]')
    kit.redraw(stateDrawing(states, ['edge0', 'edge1', 'edge2']))
    expect([kit.field().hasAttribute('data-shown'), kit.written, kit.said.at(-1)]).toEqual([false, [], changedMeanwhile])
  })
})

describe('a text of a state diagram that is no part with handles', () => {
  const noted = 'stateDiagram-v2\n  [*] --> Navrh\n  note right of Navrh : poznámka\n  Navrh --> Schvaleni'
  const withNote = (text: string) => mount(noted, `${stateDrawing(states.slice(0, 3), ['edge0', 'edge2'], '<path data-id="Navrh-Navrh----note-1" d="M0,0L1,1"/>')}<g class="node" id="r-note-0"><text>${text}</text></g>`)

  it('is edited in the source by a double click, as in a diagram of another kind: a note\'s text', () => {
    const kit = withNote('poznámka')
    dblclick(kit.stage.querySelector('#r-note-0 text')!)
    expect(kit.field().hasAttribute('data-shown')).toBe(true)
    kit.field().value = 'nová'; key(kit.field(), { key: 'Enter' })
    expect(kit.written).toEqual([noted.replace('poznámka', 'nová')])
  })

  it('says so on the hint line when the source does not have it once', () => {
    const kit = withNote('jiný text')
    dblclick(kit.stage.querySelector('#r-note-0 text')!)
    expect([kit.field().hasAttribute('data-shown'), kit.written, kit.said.at(-1)]).toEqual([false, [], diagramsStrings.textInSource])
  })

  it('leaves a state to its own double click, which names it: no second field for the same text', () => {
    const kit = withNote('poznámka')
    dblclick(kit.node('Navrh'))
    expect(kit.field().value).toBe('Navrh')
  })
})

describe('a choice with the keyboard, and a name asked for, that outlive their moment', () => {
  const picking = () => {
    const kit = editor()
    place(kit.hit(1), 50, 100, 20, 40); press(kit.hit(1), 'pointerdown')
    kit.button('edge', 'Přesunout konec jinam').click()
    return kit
  }
  const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })

  it('is given up when a new drawing comes, and Enter then writes nothing', () => {
    const kit = picking()
    expect(kit.node('Hotovo').hasAttribute('data-drop')).toBe(true)
    kit.redraw(stateDrawing(states, edges))
    expect([kit.stage.hasAttribute('data-connecting'), kit.node('Hotovo').hasAttribute('data-drop')]).toEqual([false, false])
    // It says so: the choice was the reader's, and the diagram changed under it. The keyboard does not jump to a node.
    expect([kit.said.at(-1), kit.bar('node').hasAttribute('data-shown')]).toEqual([changedMeanwhile, false])
    key(kit.node('Hotovo'), { key: 'Enter' })
    expect(kit.written).toEqual([])
  })

  it('leaves Delete, Backspace, F2 and + to the choice: none acts on the state the keyboard is on while a target is chosen', () => {
    const kit = picking(), on = kit.root.activeElement!
    expect(on.closest('g.node')).not.toBeNull()
    for (const name of ['Delete', 'Backspace', 'F2', '+']) key(on, { key: name })
    expect([kit.written, kit.field().hasAttribute('data-shown'), kit.stage.hasAttribute('data-connecting')]).toEqual([[], false, true])
    // Once the choice is over the same key acts again.
    key(on, { key: 'Escape' }); key(on, { key: 'Delete' })
    expect(kit.written).toHaveLength(1)
  })

  it('puts the keyboard back on the transition whose end it moved, though it is another transition by its ends now', () => {
    const kit = picking()
    click(kit.node('Hotovo'))
    expect(kit.written).toEqual([source.replace('Navrh --> Schvaleni : odeslat', 'Navrh --> Hotovo : odeslat')])
    kit.redraw(stateDrawing(states, edges), true)
    expect([kit.root.activeElement, kit.bar('edge').hasAttribute('data-shown')]).toEqual([kit.hit(1), true])
  })

  it('is given up when the keyboard or the pointer goes to the source, whose Enter and Tab stay its own', () => {
    const kit = picking(), source = document.createElement('textarea'); document.body.append(source)
    const press1 = enter(); source.dispatchEvent(press1)
    expect([press1.defaultPrevented, kit.written, kit.node('Hotovo').hasAttribute('data-drop')]).toEqual([false, [], false])
    const again = picking()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(again.node('Hotovo').hasAttribute('data-drop')).toBe(false)
  })

  it('does not take the keyboard from the source for a name asked for when its drawing comes late', () => {
    const kit = editor(), source = document.createElement('textarea'); document.body.append(source)
    key(kit.node('Navrh'), { key: '+' })
    source.focus()
    kit.redraw(stateDrawing([...states, 'N6'], [...edges, 'edge4']))
    expect([kit.field().hasAttribute('data-shown'), document.activeElement]).toEqual([false, source])
  })

  it('does not open the name of a transition a colleague drew meanwhile in the place of the one asked for', () => {
    const kit = editor()
    kit.pointerOver(kit.node('Navrh'))
    press(kit.port('bottom'), 'pointerdown', { clientX: 10, clientY: 10 }); kit.over(kit.node('Hotovo')); press(kit.port('bottom'), 'pointermove', { clientX: 60, clientY: 60 }); press(kit.port('bottom'), 'pointerup', { clientX: 60, clientY: 60 })
    // The drawing that comes has a colleague's transition above the new one: the asked-for index (4) is another transition.
    kit.type(source.replace('  Hotovo --> [*]', '  Navrh --> Navrh : kolega\n  Hotovo --> [*]') + '\n  Navrh --> Hotovo')
    kit.redraw(stateDrawing(states, [...edges, 'edge4', 'edge5']))
    expect(kit.field().hasAttribute('data-shown')).toBe(false)
    // And a name asked for once is not asked for again by a later drawing.
    kit.redraw(stateDrawing(states, [...edges, 'edge4', 'edge5']))
    expect(kit.field().hasAttribute('data-shown')).toBe(false)
  })

  it('does not replace a name being typed for another part with the one it asked for', () => {
    const kit = editor()
    key(kit.node('Navrh'), { key: '+' })
    dblclick(kit.node('Hotovo')); kit.field().value = 'Dokončeno'
    kit.redraw(stateDrawing([...states, 'N6'], [...edges, 'edge4']))
    expect([kit.field().value, kit.written.length]).toEqual(['Dokončeno', 1])
  })
})

describe('what a state diagram leaves to its source', () => {
  const composite = 'stateDiagram-v2\n  [*] --> Moving\n  state Moving {\n    [*] --> Fast\n    Fast --> Slow\n  }\n  Moving --> Crash'
  const drawn = () => mount(composite, stateDrawing(['root_start', 'Moving_start', 'Fast', 'Slow', 'Crash'], ['edge0', 'edge1', 'edge2', 'edge3']))

  it('adds no state beside one in a composite, joins none to it and moves no end of a transition inside it', () => {
    const kit = drawn()
    key(kit.node('Fast'), { key: '+' })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], inSource])
    // A state inside is no end a transition drawn from outside may take, and its own transition keeps its ends.
    kit.pointerOver(kit.node('Crash'))
    press(kit.port('bottom'), 'pointerdown', { clientX: 10, clientY: 10 }); press(kit.port('bottom'), 'pointermove', { clientX: 60, clientY: 60 })
    expect(['Fast', 'Slow', 'Crash'].map(id => kit.node(id).hasAttribute('data-drop'))).toEqual([false, false, false])
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    // The transition inside the composite has no grip and no choice to move an end: a drag would only be refused at its end.
    press(kit.hit(2), 'pointerdown')
    const move = ['Přesunout začátek jinam', 'Přesunout konec jinam'].map(label => kit.button('edge', label))
    expect([move.map(button => button.disabled), move.map(button => button.title), ['from', 'to'].map(end => kit.shadow(`.grip[data-end=${end}]`).hasAttribute('data-shown'))])
      .toEqual([[true, true], [inSource, inSource], [false, false]])
    move[1]!.click()
    expect([kit.stage.hasAttribute('data-connecting'), kit.written]).toEqual([false, []])
  })

  it('removes no state of a composite and renames one by its text beside its first line', () => {
    const kit = drawn()
    key(kit.node('Fast'), { key: 'Delete' })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], inSource])
    dblclick(kit.node('Fast')); kit.field().value = 'Rychle'; key(kit.field(), { key: 'Enter' })
    expect(lines(kit.written.at(-1)!).slice(3, 6)).toEqual(['    state "Rychle" as Fast', '    [*] --> Fast', '    Fast --> Slow'])
  })
})
