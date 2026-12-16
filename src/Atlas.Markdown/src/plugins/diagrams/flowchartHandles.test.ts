// @vitest-environment jsdom
// What a flowchart's handles do beyond handles.test.ts: moving the end of an edge, turning it round, connecting from the keyboard.
import { afterEach, describe, expect, it } from 'vitest'
import { click, key, mount, place, press, changedMeanwhile } from './handlesTestKit'

afterEach(() => { document.body.replaceChildren() })

// Mermaid 12.3 gives a node only its id (`<render>-flowchart-<name>-<count>`), and a line its own (`L_<from>_<to>_<n>`).
const drawing = (nodes: string[], edges: string[]) =>
  `<svg><g class="edgePaths">${edges.map(id => `<path data-id="${id}" d="M0,0L10,10"/>`).join('')}</g>${nodes.map((id, index) => `<g class="node default" id="r-flowchart-${id}-${index}"><rect/></g>`).join('')}</svg>`
const shared = 'Tohle u šipky udělejte ve zdroji: spojuje několik uzlů najednou („A & B --> C“) nebo sdílí uzel s další šipkou v řetězci.'
const chart = 'flowchart LR\n  A --> B\n  B --> C'
const editor = (source = chart, nodes = ['A', 'B', 'C'], edges = ['L_A_B_0', 'L_B_C_0']) => mount(source, drawing(nodes, edges))
const drag = (kit: ReturnType<typeof editor>, end: 'from' | 'to', target: string) => {
  const grip = kit.grip(end)
  press(grip, 'pointerdown', end === 'from' ? { clientX: 50, clientY: 100 } : { clientX: 70, clientY: 140 })
  kit.over(kit.node(target)); press(grip, 'pointermove', { clientX: 200, clientY: 300 }); press(grip, 'pointerup', { clientX: 200, clientY: 300 })
}

describe('the gestures every kind of diagram shares', () => {
  const room = () => editor()
  const drag = (kit: ReturnType<typeof editor>, to: string | undefined, at = { clientX: 200, clientY: 300 }) => {
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    const grip = kit.grip('to')
    press(grip, 'pointerdown', { clientX: 70, clientY: 140 }); kit.over(to ? kit.node(to) : undefined); press(grip, 'pointermove', at)
    return grip
  }

  it('writes nothing when a drag is let go over no node, or ended with Esc from the line that has the keyboard, which stays selected', () => {
    const kit = room(), grip = drag(kit, 'C')
    kit.over(undefined); press(grip, 'pointerup', { clientX: 900, clientY: 900 })
    expect(kit.written).toEqual([])
    const again = kit.grip('to')
    press(again, 'pointerdown', { clientX: 70, clientY: 140 }); kit.over(kit.node('C')); press(again, 'pointermove', { clientX: 200, clientY: 300 })
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true })
    kit.hit(0).dispatchEvent(escape)
    press(again, 'pointerup', { clientX: 200, clientY: 300 })
    // The Esc was the drag's: it did not go on to let the selection go; the drag's marks, wire and origin are gone.
    expect([escape.defaultPrevented, kit.written, kit.hit(0).hasAttribute('data-selected'), kit.node('C').hasAttribute('data-drop'), kit.node('C').hasAttribute('data-drop-target'),
      kit.shadow('.wire').hasAttribute('data-shown'), again.hasAttribute('data-origin'), kit.said.at(-1)]).toEqual([true, [], true, false, false, false, false, undefined])
  })

  it('draws the line from the end that stays to the nearest side of the node it is over', () => {
    const kit = room()
    place(kit.node('C'), 300, 400, 50, 50)
    drag(kit, 'C')
    const line = kit.shadow('.wire line')
    // The start of the edge (50, 100) is nearest to the top side of C, whose middle is (325, 400).
    expect(['x1', 'y1', 'x2', 'y2'].map(name => line.getAttribute(name))).toEqual(['50', '100', '325', '400'])
  })

  // Hundreds of outlines each with a transition of its own held a large drawing up for tens of milliseconds as a drag began and ended
  // (drawing.css): while the stage is quiet only the outlines one can see ease; those out of view change at once.
  it('eases the outlines in view while a line is dragged, one out of view once the pointer is over it, and ends the quiet with the drag', () => {
    const kit = room()
    place(kit.node('A'), 5000, 5000, 40, 20)
    const grip = drag(kit, 'C')
    expect([kit.stage.hasAttribute('data-quiet'), ...['A', 'C'].map(id => kit.node(id).hasAttribute('data-drop-eased'))]).toEqual([true, false, true])
    kit.over(kit.node('A')); press(grip, 'pointermove', { clientX: 210, clientY: 300 })
    expect(kit.node('A').hasAttribute('data-drop-eased')).toBe(true)
    kit.over(undefined); press(grip, 'pointerup', { clientX: 900, clientY: 900 })
    expect([kit.stage.hasAttribute('data-quiet'), kit.stage.hasAttribute('data-connecting'), ...['A', 'C'].map(id => kit.node(id).hasAttribute('data-drop-eased'))]).toEqual([false, false, false, false])
  })

  // A drawing wider than the editor's preview scrolls in it: the bar of a part and a drop into free space are measured against what is
  // seen of it (the preview as it is scrolled), not against the drawing's own box, which scrolls away with it.
  it('places the bar where the part is and takes a drop into free space in a preview scrolled sideways', () => {
    const kit = mount(chart, drawing(['A', 'B', 'C'], ['L_A_B_0', 'L_B_C_0']), { room: () => new DOMRect(2000, 0, 600, 900) })
    place(kit.node('C'), 2200, 300, 80, 40)
    click(kit.node('C'))
    expect([kit.bar('node').hasAttribute('data-shown'), kit.bar('node').style.left]).toEqual([true, '2240px'])
    kit.pointerOver(kit.node('C'))
    const port = kit.port('right')
    press(port, 'pointerdown', { clientX: 2280, clientY: 320 }); kit.over(undefined); press(port, 'pointermove', { clientX: 2450, clientY: 320 }); press(port, 'pointerup', { clientX: 2450, clientY: 320 })
    expect(kit.written).toHaveLength(1)
  })

  // A phone's preview is narrower than a bar of twelve choices: the bar stays in one row inside it and scrolls there, and it never stands
  // over what the host reserves (the zoom control in a corner).
  it('keeps the bar of a node inside a narrow preview in one scrolling row, and out of the room the host reserves', () => {
    const at = (room: DOMRect, reserved: DOMRect[] = []) => {
      const kit = mount(chart, drawing(['A', 'B', 'C'], ['L_A_B_0', 'L_B_C_0']), { room: () => room, reserved: () => reserved })
      place(kit.node('C'), room.left + 100, room.top + 300, 80, 40)
      click(kit.node('C'))
      return kit.bar('node')
    }
    const wide = at(new DOMRect(0, 0, 900, 700)), narrow = at(new DOMRect(0, 0, 388, 700))
    expect([wide.hasAttribute('data-scroll'), narrow.hasAttribute('data-scroll'), narrow.style.maxWidth]).toEqual([false, true, '372px'])
    // Above the node by default; the corner's zoom control is in the way there, so the bar goes below the node.
    expect(narrow.hasAttribute('data-below')).toBe(false)
    const avoiding = at(new DOMRect(0, 0, 388, 700), [new DOMRect(0, 0, 388, 290)])
    expect(avoiding.hasAttribute('data-below')).toBe(true)
  })

  it('lets the outline of the node selected before a line is drawn from it ease off', () => {
    const kit = room()
    click(kit.node('A')); kit.pointerOver(kit.node('A'))
    place(kit.node('A'), 5000, 5000, 40, 20)
    const port = kit.port('right')
    press(port, 'pointerdown', { clientX: 0, clientY: 0 }); kit.over(kit.node('C')); press(port, 'pointermove', { clientX: 50, clientY: 50 })
    expect([kit.node('A').hasAttribute('data-selected'), kit.node('A').hasAttribute('data-drop-eased')]).toEqual([false, true])
  })

  // An undo that removes the part the keyboard was on (a node just added) left the keyboard nowhere: the next Ctrl+Z or Ctrl+Shift+Z did
  // nothing until a click in the drawing. It stays in the drawing, on nothing in it.
  it('keeps the keyboard in the drawing when the part it was on is gone from the new drawing', () => {
    const kit = room()
    kit.node('C').focus()
    kit.type('flowchart LR\n  A --> B')
    kit.redraw(drawing(['A', 'B'], ['L_A_B_0']), true)
    expect(kit.root.activeElement).toBe(kit.stage.querySelector(':scope > svg'))
    // The next undo redraws again: the drawing that has the keyboard hands it to the new one.
    kit.type('flowchart LR\n  A')
    kit.redraw(drawing(['A'], []), true)
    expect(kit.root.activeElement).toBe(kit.stage.querySelector(':scope > svg'))
  })

  it('lights only the node under the pointer when the handles are prepared again over the same drawing while a line is dragged', () => {
    const kit = room(), grip = drag(kit, 'C')
    kit.handles.refresh(kit.source())
    kit.over(kit.node('A')); press(grip, 'pointermove', { clientX: 210, clientY: 300 })
    expect(['A', 'C'].map(id => kit.node(id).hasAttribute('data-drop-target'))).toEqual([true, false])
  })

  it('goes on when a colleague\'s edit redraws the diagram while a line is dragged: the new nodes are the candidates, the line is still held', () => {
    const kit = room(), grip = drag(kit, 'C')
    kit.type(`${chart}\n  C --> A`)
    kit.redraw(drawing(['A', 'B', 'C'], ['L_A_B_0', 'L_B_C_0', 'L_C_A_0']))
    expect([kit.node('C').hasAttribute('data-drop'), kit.shadow('.wire').hasAttribute('data-shown'), grip.hasAttribute('data-shown'), grip.hasAttribute('data-origin')]).toEqual([true, true, true, true])
    kit.over(kit.node('C')); press(grip, 'pointerup', { clientX: 200, clientY: 300 })
    expect(kit.written).toEqual(['flowchart LR\n  A --> C\n  B --> C\n  C --> A'])
  })

  it('ends a keyboard choice with Esc from the node that has the keyboard, and wraps round at its ends', () => {
    const kit = room()
    press(kit.hit(0), 'pointerdown')
    kit.button('edge', 'Přesunout začátek jinam').click()
    // B and C may take the start (not A, which has it): Shift+Tab from the first goes to the last.
    expect(kit.root.activeElement).toBe(kit.node('B'))
    key(kit.node('B'), { key: 'Tab', shiftKey: true })
    expect(kit.root.activeElement).toBe(kit.node('C'))
    // The points of the node under the pointer stay away while a line is being chosen.
    kit.pointerOver(kit.node('B'))
    expect(['top', 'right', 'bottom', 'left'].map(side => kit.port(side).hasAttribute('data-shown'))).toEqual([false, false, false, false])
    key(kit.node('C'), { key: 'Escape' })
    expect([kit.hit(0).hasAttribute('data-selected'), kit.node('B').hasAttribute('data-drop'), kit.said.at(-1)]).toEqual([true, false, undefined])
  })

  it('moves an end on a click on a node while it is chosen, and gives it up on a click elsewhere', () => {
    const kit = room()
    press(kit.hit(0), 'pointerdown')
    kit.button('edge', 'Přesunout začátek jinam').click()
    kit.node('C').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }))
    // A has no edge left, so it stays on a line of its own.
    expect(kit.written).toEqual(['flowchart LR\n  A\n  C --> B\n  B --> C'])
    kit.redraw(drawing(['A', 'B', 'C'], ['L_C_B_0', 'L_B_C_0']))
    kit.button('edge', 'Přesunout začátek jinam').click()
    expect(kit.node('A').hasAttribute('data-drop')).toBe(true)
    kit.stage.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect([kit.written.length, kit.node('A').hasAttribute('data-drop')]).toEqual([1, false])
  })

  it('adds a node from a press on a point that moved a few pixels (a click), and from a line let go in free space, but not over a node or outside the room', () => {
    const kit = room()
    kit.pointerOver(kit.node('A'))
    const left = kit.port('left')
    press(left, 'pointerdown', { clientX: 10, clientY: 10 }); press(left, 'pointermove', { clientX: 12, clientY: 10 }); press(left, 'pointerup', { clientX: 12, clientY: 10 })
    expect(kit.written.at(-1)).toBe(`${chart}\n  N4[Nový] --> A`)
    const right = kit.port('right'), free = (to: Element | undefined, x: number, y: number) => {
      kit.pointerOver(kit.node('A')); press(right, 'pointerdown', { clientX: 10, clientY: 10 }); kit.over(to); press(right, 'pointermove', { clientX: x, clientY: y }); press(right, 'pointerup', { clientX: x, clientY: y })
    }
    // Over A itself (it is no end for its own line), and far outside the room (1200 × 900): nothing.
    free(kit.node('A'), 100, 100); free(undefined, 2000, 100)
    expect(kit.written).toHaveLength(1)
    free(undefined, 100, 100)
    expect(kit.written.at(-1)).toBe(`${kit.written[0]}\n  A --> N5[Nový]`)
  })

  it('keeps the points of a node where the diagram is, under a board\'s zoom', () => {
    const kit = room()
    // The stage is laid out 400 wide and drawn 800: a zoom of 2.
    place(kit.stage, 0, 0, 800, 600); Object.defineProperty(kit.stage, 'offsetWidth', { value: 400 })
    place(kit.node('A'), 100, 100, 100, 40)
    kit.pointerOver(kit.node('A'))
    expect([kit.port('right').style.left, kit.port('right').style.top]).toEqual(['100px', '60px'])
  })

  it('writes nothing for a drag begun in one kind of diagram and let go after the source became another that has nodes of the same names', () => {
    const kit = room()
    kit.pointerOver(kit.node('A'))
    const right = kit.port('right')
    press(right, 'pointerdown', { clientX: 10, clientY: 10 }); kit.over(kit.node('C')); press(right, 'pointermove', { clientX: 60, clientY: 60 })
    kit.type('stateDiagram-v2\n  A --> B\n  B --> C')
    press(right, 'pointerup', { clientX: 60, clientY: 60 })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], changedMeanwhile])
  })
})

describe('moving the end of a flowchart edge', () => {
  it('drags the end grip of the selected edge onto another node, which one write moves, the edge staying selected', () => {
    const kit = editor()
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    drag(kit, 'to', 'C')
    expect(kit.written).toEqual(['flowchart LR\n  A --> C\n  B --> C'])
    kit.redraw(drawing(['A', 'B', 'C'], ['L_A_C_0', 'L_B_C_0']))
    expect([kit.hit(0).hasAttribute('data-selected'), kit.hit(0).getAttribute('aria-label')]).toEqual([true, 'Šipka A → C'])
  })

  it('keeps the node the end leaves, with its text, where the source names it nowhere else', () => {
    const kit = editor('flowchart LR\n  A[Start] --> B\n  C', ['A', 'B', 'C'], ['L_A_B_0'])
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    drag(kit, 'from', 'C')
    expect(kit.written).toEqual(['flowchart LR\n  A[Start]\n  C --> B\n  C'])
  })

  it('leaves an edge joining more pairs to the source, saying why, and its grips and turn-round off', () => {
    const kit = editor('flowchart LR\n  A & B --> C', ['A', 'B', 'C'], ['L_A_C_0', 'L_B_C_0'])
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    expect(['Obrátit směr', 'Přesunout začátek jinam', 'Přesunout konec jinam', 'Smazat šipku'].map(label => kit.button('edge', label).disabled)).toEqual([true, true, true, true])
    expect(['from', 'to'].map(end => kit.shadow(`.grip[data-end=${end}]`).hasAttribute('data-shown'))).toEqual([false, false])
    drag(kit, 'to', 'B')
    expect([kit.written, kit.said.at(-1)]).toEqual([[], shared])
  })

  it('offers no grip and no choice to move the end of a line that it shares with the next one in a chain, which the source would refuse; its other end keeps its own', () => {
    const kit = editor('flowchart LR\n  A --> B --> C', ['A', 'B', 'C'], ['L_A_B_0', 'L_B_C_0'])
    place(kit.hit(0), 50, 100, 20, 40); press(kit.hit(0), 'pointerdown')
    const [from, to] = ['Přesunout začátek jinam', 'Přesunout konec jinam'].map(label => kit.button('edge', label))
    expect([from!.disabled, to!.disabled, kit.shadow('.grip[data-end=from]').hasAttribute('data-shown'), kit.shadow('.grip[data-end=to]').hasAttribute('data-shown')]).toEqual([false, true, true, false])
    expect(to!.title).toBe(shared)
    // The same edge written alone has both.
    const alone = editor()
    place(alone.hit(0), 50, 100, 20, 40); press(alone.hit(0), 'pointerdown')
    expect([alone.button('edge', 'Přesunout konec jinam').disabled, alone.shadow('.grip[data-end=to]').hasAttribute('data-shown')]).toEqual([false, true])
  })

  it('turns an edge round from its bar, and moves its start with the keyboard', () => {
    const kit = editor()
    press(kit.hit(0), 'pointerdown')
    kit.button('edge', 'Obrátit směr').click()
    expect(kit.written.at(-1)).toBe('flowchart LR\n  B --> A\n  B --> C')
    kit.redraw(drawing(['A', 'B', 'C'], ['L_B_A_0', 'L_B_C_0']))
    kit.button('edge', 'Přesunout začátek jinam').click()
    // The nodes the start may move to: not the one it is on. Tab goes on from the first, Enter takes it.
    expect([kit.node('A').hasAttribute('data-drop'), kit.node('B').hasAttribute('data-drop'), kit.node('C').hasAttribute('data-drop')]).toEqual([true, false, true])
    expect(kit.root.activeElement).toBe(kit.node('A'))
    key(kit.node('A'), { key: 'ArrowRight' })
    key(kit.node('C'), { key: 'Enter' })
    // B is still named by the second line: no line is added for it.
    expect(kit.written.at(-1)).toBe('flowchart LR\n  C --> A\n  B --> C')
  })

  it('connects a node to another from its bar with the keyboard, and shows only the flowchart\'s own choices', () => {
    const kit = editor()
    press(kit.node('A'), 'pointerdown')
    expect([kit.button('node', 'Obdélník').hidden, kit.button('edge', 'Tečkovaná čára').hidden]).toEqual([false, false])
    kit.button('node', 'Spojit s dalším…').click()
    key(kit.node('B'), { key: 'Tab' })
    key(kit.node('C'), { key: 'Enter' })
    expect(kit.written).toEqual([`${chart}\n  A --> C`])
  })

  it('writes nothing, and says so, for a node a colleague removed while a line was dragged to it (it would come back as a bare name)', () => {
    const kit = editor()
    kit.pointerOver(kit.node('A'))
    const point = kit.port('right')
    press(point, 'pointerdown', { clientX: 10, clientY: 10 }); kit.over(kit.node('C')); press(point, 'pointermove', { clientX: 60, clientY: 60 })
    kit.type('flowchart LR\n  A --> B')
    press(point, 'pointerup', { clientX: 60, clientY: 60 })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], changedMeanwhile])
  })

  it('says a part changed, not that it is left to the source, when the node asked for is gone', () => {
    const kit = editor()
    press(kit.node('C'), 'pointerdown')
    kit.type('flowchart LR\n  A --> B')
    kit.button('node', 'Přejmenovat').click()
    kit.button('node', 'Smazat uzel i jeho šipky').click()
    expect([kit.written, kit.said.filter(Boolean)]).toEqual([[], [changedMeanwhile, changedMeanwhile]])
  })

  it('writes nothing for an edge changed by a colleague while a key chooses where its end goes', () => {
    const kit = editor()
    press(kit.hit(0), 'pointerdown')
    kit.button('edge', 'Přesunout konec jinam').click()
    kit.type(chart.replace('A --> B', 'A -.-> B'))
    key(kit.node('A'), { key: 'Enter' })
    expect([kit.written, kit.said.at(-1)]).toEqual([[], changedMeanwhile])
  })
})
