// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachDiagramHandles } from './diagramHandles'

afterEach(() => { document.body.replaceChildren() })

/** A flowchart drawn as Mermaid marks its nodes (`g.node[data-id]`) and edges (`path[data-id]`), in a shadow root like the diagram's. */
function drawing(source: string, markup?: string) {
  const element = document.createElement('div'); document.body.append(element)
  const root = element.attachShadow({ mode: 'open' })
  const stage = document.createElement('div'); stage.className = 'stage'; root.append(stage)
  stage.innerHTML = markup ?? '<svg><g class="edgePaths"><path data-id="L_A_B_0" d="M0,0L10,0"/></g>'
    + '<g class="node" data-id="A"><rect/></g><g class="node" data-id="B"><rect/></g><g class="node" data-id="Z"><rect/></g></svg>'
  const said: (string | undefined)[] = []
  const written: string[] = []
  const handles = attachDiagramHandles({ root, stage, doc: document, active: () => true, source: () => source, write: next => written.push(next), status: text => said.push(text) })
  handles.refresh()
  const node = (id: string) => stage.querySelector<SVGGElement>(`g.node[data-id="${id}"]`)!
  const port = (side: string) => {
    const button = root.querySelector<HTMLButtonElement>(`.port[data-side="${side}"]`)!
    button.setPointerCapture = vi.fn(); button.hasPointerCapture = () => false
    return button
  }
  const press = (target: Element, type: string, x = 0) => target.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, clientX: x, clientY: 0, bubbles: true, composed: true }))
  return { root, stage, node, port, press, said, written, handles }
}

describe('connecting two nodes of a flowchart', () => {
  it('marks where a drag may end once it moves, says it on the hint line and lets Esc cancel it', () => {
    const { node, port, press, said, written, stage } = drawing('flowchart LR\n  A --> B')
    node('A').dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const right = port('right')
    expect(right.hasAttribute('data-shown')).toBe(true)
    press(right, 'pointerdown')
    // A press alone may still be a click: nothing is marked before the pointer moves.
    expect(stage.hasAttribute('data-connecting')).toBe(false)
    press(right, 'pointermove', 30)
    // The other nodes the source knows are targets; the node it starts from and one Mermaid drew alone (Z) are not.
    expect(['A', 'B', 'Z'].map(id => node(id).hasAttribute('data-drop'))).toEqual([false, true, false])
    expect(stage.hasAttribute('data-connecting')).toBe(true)
    expect(said.at(-1)).toBe('Pusťte na zvýrazněný uzel, nebo do volného místa pro nový uzel. Esc tažení zruší.')
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.body.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(node('B').hasAttribute('data-drop')).toBe(false)
    expect(stage.hasAttribute('data-connecting')).toBe(false)
    expect(said.at(-1)).toBeUndefined()
    expect(written).toEqual([])
  })

  it('adds a following node from a point on a side and a preceding one from the side the flowchart comes from', () => {
    const { node, port, press, written } = drawing('flowchart LR\n  A --> B')
    for (const side of ['bottom', 'left']) {
      node('A').dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
      press(port(side), 'pointerdown'); press(port(side), 'pointerup')
    }
    expect(written).toEqual(['flowchart LR\n  A --> B\n  A --> N3[Nový]', 'flowchart LR\n  A --> B\n  N3[Nový] --> A'])
  })
})

describe('editing an edge of a flowchart', () => {
  it('selects an edge by its line and draws it another way or removes it', () => {
    const { root, stage, written } = drawing('flowchart LR\n  A --> B')
    const hit = stage.querySelector<SVGPathElement>('path.md-edge-hit')!
    expect(hit.getAttribute('aria-label')).toBe('Šipka A → B')
    hit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    const bar = root.querySelector('.bar[data-for=edge]')!, button = (label: string) => bar.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
    expect(bar.hasAttribute('data-shown')).toBe(true)
    expect(['Se šipkou', 'Plná čára', 'Tečkovaná čára'].map(label => button(label).getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false'])
    button('Tečkovaná čára').click()
    // A press elsewhere in the drawing lets the edge go.
    stage.querySelector('g.node')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    expect(bar.hasAttribute('data-shown')).toBe(false)
    // Enter goes into the bar, arrows move in it, Esc comes back to the edge.
    hit.focus(); hit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(root.activeElement).toBe(button('Upravit popisek'))
    root.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(root.activeElement).toBe(button('Se šipkou'))
    root.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect([root.activeElement, bar.hasAttribute('data-shown')]).toEqual([hit, true])
    // Delete removes the edge once: its line answers no more until the new drawing comes.
    for (let press = 0; press < 2; press++) hit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    expect(written).toEqual(['flowchart LR\n  A -.-> B', 'flowchart LR\n  A\n  B'])
    expect(stage.querySelector('path.md-edge-hit')).toBeNull()
  })

  it('selects a node and draws it in another shape or removes it with its edges', () => {
    const { root, node, written } = drawing('flowchart LR\n  A --> B')
    node('A').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    const bar = root.querySelector('.bar[data-for=node]')!, button = (label: string) => bar.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
    expect(bar.hasAttribute('data-shown')).toBe(true)
    expect(['Obdélník', 'Kruh'].map(label => button(label).getAttribute('aria-pressed'))).toEqual(['true', 'false'])
    button('Kruh').click()
    node('A').dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    expect(written).toEqual(['flowchart LR\n  A((A)) --> B', 'flowchart LR\n  B'])
  })
})

describe('editing a text of another kind of diagram', () => {
  it('edits a text the source has once as a label and says why another one is left to the source', () => {
    const { root, stage, said, written } = drawing('erDiagram\n  ZAKAZNIK ||--o{ OBJEDNAVKA : zadava\n  OBJEDNAVKA ||--|{ POLOZKA : obsahuje',
      '<svg><text class="entity">OBJEDNAVKA</text><text class="relationship">zadava</text></svg>')
    const [entity, relationship] = [...stage.querySelectorAll('text')]
    relationship!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
    const field = root.querySelector<HTMLInputElement>('.rename')!
    expect(field.value).toBe('zadava')
    field.value = 'objedná'; field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(written).toEqual(['erDiagram\n  ZAKAZNIK ||--o{ OBJEDNAVKA : objedná\n  OBJEDNAVKA ||--|{ POLOZKA : obsahuje'])
    // An entity's name is what other lines refer to: no label of its own.
    entity!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
    expect(said.at(-1)).toMatch(/víckrát/)
    expect(written).toHaveLength(1)
  })

  it('leaves a flowchart\'s other texts (a subgraph title) to the source, whose syntax they follow', () => {
    const { root, stage, said, written } = drawing('flowchart LR\n  subgraph one [Fáze]\n    A --> B\n  end', '<svg><g class="cluster"><text>Fáze</text></g></svg>')
    stage.querySelector('text')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
    expect([root.querySelector('.rename[data-shown]'), written, said.filter(Boolean)]).toEqual([null, [], []])
  })
})

describe('the handles after the drawing changed its size', () => {
  it('leave no hidden handle where a larger drawing had a node: it would stretch the preview that scrolls', () => {
    const { node, root, handles } = drawing('flowchart LR\n  A --> B')
    node('A').getBoundingClientRect = () => new DOMRect(900, 500, 80, 40)
    node('A').dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const port = root.querySelector<HTMLElement>('.port[data-side="right"]')!
    expect([port.hasAttribute('data-shown'), port.style.left]).toEqual([true, '980px'])
    // Hidden once the pointer left, then the drawing was zoomed out or drawn smaller: a refresh puts the hidden ones at the origin.
    port.removeAttribute('data-shown')
    handles.refresh()
    expect([port.style.left, port.style.top]).toEqual(['0px', '0px'])
  })
})
