// @vitest-environment jsdom
// The handles when the source becomes another kind of diagram: typed over beside the drawing, or by a colleague.
import { afterEach, describe, expect, it } from 'vitest'
import { attachDiagramHandles } from './diagramHandles'
import { classDrawing, dblclick, mount, press, stateDrawing } from './handlesTestKit'

afterEach(() => { document.body.replaceChildren() })

const SVG = 'http://www.w3.org/2000/svg'
const flowchartDrawing = () => {
  const svg = document.createElementNS(SVG, 'svg')
  svg.innerHTML = '<g class="edgePaths"><path data-id="L_A_B_0" d="M0,0L10,0"/></g><g class="node" data-id="A"><rect/><text>A</text></g><g class="node" data-id="B"><rect/><text>B</text></g>'
  return svg
}
const sequenceDrawing = () => {
  const svg = document.createElementNS(SVG, 'svg')
  svg.innerHTML = '<g><line data-et="life-line" data-id="K"/><g data-et="participant" data-id="K"><rect/><text>K</text></g></g>'
    + '<g><line data-et="life-line" data-id="S"/><g data-et="participant" data-id="S"><rect/><text>S</text></g></g>'
    + '<text class="messageText">Ping</text><line data-et="message" data-id="i0"/>'
  return svg
}
const flowchart = 'flowchart LR\n  A --> B'
const sequence = 'sequenceDiagram\n  K->>S: Ping'

function editor(initial: string, drawing: SVGSVGElement) {
  const element = document.createElement('div'); document.body.append(element)
  const root = element.attachShadow({ mode: 'open' })
  const stage = document.createElement('div'); stage.className = 'stage'; root.append(stage)
  stage.append(drawing)
  let source = initial
  const written: string[] = [], said: (string | undefined)[] = []
  const handles = attachDiagramHandles({ root, stage, doc: document, active: () => true, source: () => source, write: next => { written.push(next); source = next }, status: text => said.push(text) })
  handles.refresh(source)
  return {
    root, stage, written, said,
    /** The source changes; Mermaid has not drawn it yet. */
    type: (next: string) => { source = next },
    /** Mermaid draws the source as it is now. */
    draw: (next: SVGSVGElement) => { stage.querySelector(':scope > svg')!.replaceWith(next); handles.refresh(source) },
    /** The panel opens or closes again: the same drawing is prepared anew. */
    refresh: () => handles.refresh(),
    shown: (selector: string) => !!root.querySelector(`${selector}[data-shown]`),
  }
}
const pointer = (target: Element, type: string) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true }))
const key = (target: Element, name: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }))

describe('a diagram whose source becomes another kind', () => {
  it('lets the flowchart go and prepares the sequence diagram once it is drawn', () => {
    const { stage, type, draw, shown } = editor(flowchart, flowchartDrawing())
    pointer(stage.querySelector('g.node')!, 'pointerdown')
    expect(shown('.bar[data-for=node]')).toBe(true)
    type(sequence)
    draw(sequenceDrawing())
    expect([shown('.bar[data-for=node]'), stage.querySelectorAll('g.md-edge-hits, [data-handle="A"]').length]).toEqual([false, 0])
    expect([...stage.querySelectorAll('[data-handle]')].map(element => element.getAttribute('data-handle'))).toEqual(['participant:K', 'participant:S', 'message:0'])
    // And back: the sequence diagram's parts go, the flowchart's come.
    type(flowchart)
    draw(flowchartDrawing())
    expect([...stage.querySelectorAll('[data-handle]')].map(element => element.getAttribute('data-handle'))).toEqual(['A', 'B', 'edge:0'])
    expect(stage.querySelector('.md-sequence-hits')).toBeNull()
  })

  it('drops a name being typed for a part the new drawing does not have, writing nothing', () => {
    const { root, stage, written, type, draw } = editor(flowchart, flowchartDrawing())
    key(stage.querySelector('g.node')!, 'F2')
    const field = root.querySelector<HTMLInputElement>('.rename')!
    expect(field.hasAttribute('data-shown')).toBe(true)
    field.value = 'Start'
    type(sequence)
    draw(sequenceDrawing())
    expect(field.hasAttribute('data-shown')).toBe(false)
    expect(written).toEqual([])
  })

  it('prepares the parts the drawing shows, and a gesture on one the source has lost meanwhile writes nothing and says why', () => {
    const { stage, written, said, type, refresh } = editor(flowchart, flowchartDrawing())
    // A colleague removed the edge; the panel is prepared again before Mermaid draws that.
    type('flowchart LR\n  A\n  B')
    refresh()
    const hit = stage.querySelector('.md-edge-hit')!
    expect(hit.getAttribute('aria-label')).toBe('Šipka A → B')
    key(hit, 'Delete')
    expect([written, said.at(-1)]).toEqual([[], 'Tato část diagramu se mezitím změnila ve zdroji nebo u kolegy; nic se nezapsalo. Vyberte ji znovu.'])
  })

  it('does nothing on the old drawing while the new kind is not drawn yet, and says why', () => {
    const { stage, written, said, type, shown } = editor(flowchart, flowchartDrawing())
    type(sequence)
    const node = stage.querySelector('g.node')!
    pointer(node, 'pointerdown'); node.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    key(node, 'Delete')
    expect([shown('.bar[data-for=node]'), written]).toEqual([false, []])
    // A node of the old drawing is no part of the sequence diagram the source is now: no kind takes it, nothing is said either.
    expect(said.filter(Boolean)).toEqual([])
  })
})

describe('a diagram without a drawing', () => {
  it.each([['flowchart LR\n  A --> B'], ['stateDiagram-v2\n  A --> B'], ['classDiagram\n  A --> B'], ['sequenceDiagram\n  K->>S: Ping']])('is prepared with nothing to prepare, as when its first drawing failed (%s)', source => {
    const kit = mount(source, stateDrawing(['A'], []))
    kit.stage.replaceChildren()
    expect(() => kit.handles.refresh(kit.source())).not.toThrow()
    expect(kit.root.querySelector('[data-shown]')).toBeNull()
  })
})

describe('a panel that is not open or a page that may not be written', () => {
  it.each([['flowchart LR\n  A --> B', '<svg><g class="node" id="r-flowchart-A-0"><rect/></g></svg>'], ['stateDiagram-v2\n  A --> B', stateDrawing(['A', 'B'], ['edge0'])],
    ['classDiagram\n  A --> B', classDrawing(['A', 'B'], ['id_A_B_1'])]])('offers nothing to Tab or press, and writes nothing (%s)', (source, markup) => {
    const kit = mount(source, markup, { active: false })
    expect([kit.stage.querySelectorAll('[tabindex="0"]').length, kit.stage.querySelectorAll('.md-edge-hit').length]).toEqual([0, 0])
    const node = kit.stage.querySelector('g.node')!
    press(node, 'pointerdown'); key(node, 'Delete'); key(node, '+'); dblclick(node)
    expect([kit.root.querySelector('[data-shown]'), kit.written]).toEqual([null, []])
  })
})

describe('a diagram going through every kind that has handles', () => {
  const stateSource = 'stateDiagram-v2\n  [*] --> A\n  A --> B : dál'
  const classSource = 'classDiagram\n  A <|-- B : dědí'
  const handles = (stage: Element) => [...stage.querySelectorAll('[data-handle]')].map(element => element.getAttribute('data-handle'))

  it('prepares the parts of the kind the source is and none of another, with one bar of each sort showing only the choices of its kind', () => {
    const kit = mount('flowchart LR\n  A --> B', '<svg><g class="edgePaths"><path data-id="L_A_B_0" d="M0,0L1,1"/></g><g class="node" data-id="A"><rect/></g><g class="node" data-id="B"><rect/></g></svg>')
    expect(handles(kit.stage)).toEqual(['A', 'B', 'edge:0'])
    kit.type(stateSource); kit.redraw(stateDrawing(['root_start', 'A', 'B'], ['edge0', 'edge1']))
    expect(handles(kit.stage)).toEqual(['A', 'B', 'edge:0', 'edge:1'])
    press(kit.node('A'), 'pointerdown')
    // The shapes are a flowchart's, not a state's: they are there, hidden, and the keyboard skips them.
    expect([kit.button('node', 'Obdélník').hidden, kit.bar('node').getAttribute('aria-label')]).toEqual([true, 'Stav'])
    kit.type(classSource); kit.redraw(classDrawing(['A', 'B'], ['id_A_B_1']))
    expect([handles(kit.stage), kit.bar('node').hasAttribute('data-shown')]).toEqual([['A', 'B', 'edge:0'], false])
    press(kit.hit(0), 'pointerdown')
    expect([kit.button('edge', 'Dědičnost').hidden, kit.button('edge', 'Tečkovaná čára').hidden, kit.bar('edge').getAttribute('aria-label')]).toEqual([false, true, 'Vztah'])
    kit.type('sequenceDiagram\n  K->>S: Ping'); kit.redraw('<svg><text class="messageText">Ping</text></svg>')
    expect([handles(kit.stage), kit.root.querySelector('.md-edge-hit')]).toEqual([[], null])
    kit.type('flowchart LR\n  A --> B'); kit.redraw('<svg><g class="edgePaths"><path data-id="L_A_B_0" d="M0,0L1,1"/></g><g class="node" data-id="A"><rect/></g><g class="node" data-id="B"><rect/></g></svg>')
    expect(handles(kit.stage)).toEqual(['A', 'B', 'edge:0'])
    press(kit.node('A'), 'pointerdown')
    expect([kit.button('node', 'Obdélník').hidden, kit.bar('node').getAttribute('aria-label')]).toEqual([false, 'Uzel'])
  })

  it('closes a name typed for a part of the old kind even where the new kind has a part of the same name, writing nothing', () => {
    const kit = mount(stateSource, stateDrawing(['root_start', 'A', 'B'], ['edge0', 'edge1']))
    dblclick(kit.node('A'))
    expect(kit.field().hasAttribute('data-shown')).toBe(true)
    kit.field().value = 'Zmeškaný'
    kit.type(classSource); kit.redraw(classDrawing(['A', 'B'], ['id_A_B_1']))
    expect([kit.field().hasAttribute('data-shown'), kit.written]).toEqual([false, []])
  })

  it('writes nothing for a gesture dragged across a change of kind', () => {
    const kit = mount(stateSource, stateDrawing(['root_start', 'A', 'B'], ['edge0', 'edge1']))
    kit.pointerOver(kit.node('A'))
    press(kit.port('right'), 'pointerdown', { clientX: 10, clientY: 10 })
    kit.over(kit.node('B')); press(kit.port('right'), 'pointermove', { clientX: 60, clientY: 60 })
    // The source is a sequence diagram by the time it is released: no kind has the node.
    kit.type('sequenceDiagram\n  A->>B: x')
    press(kit.port('right'), 'pointerup', { clientX: 60, clientY: 60 })
    expect(kit.written).toEqual([])
  })
})
