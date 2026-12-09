// @vitest-environment jsdom
// The handles when the source becomes another kind of diagram: typed over beside the drawing, or by a colleague.
import { afterEach, describe, expect, it } from 'vitest'
import { attachDiagramHandles } from './diagramHandles'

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
    expect([...stage.querySelectorAll('[data-handle]')].map(element => element.getAttribute('data-handle'))).toEqual(['A', 'B', 'L_A_B_0'])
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
