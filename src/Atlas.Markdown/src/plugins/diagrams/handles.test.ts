// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachFlowchartHandles } from './handles'

afterEach(() => { document.body.replaceChildren() })

/** A flowchart drawn as Mermaid marks its nodes (`g.node[data-id]`), in a shadow root like the diagram's. */
function drawing(source: string) {
  const element = document.createElement('div'); document.body.append(element)
  const root = element.attachShadow({ mode: 'open' })
  const stage = document.createElement('div'); stage.className = 'stage'; root.append(stage)
  stage.innerHTML = '<svg><g class="node" data-id="A"><rect/></g><g class="node" data-id="B"><rect/></g><g class="node" data-id="Z"><rect/></g></svg>'
  const said: (string | undefined)[] = []
  const written: string[] = []
  const handles = attachFlowchartHandles({ root, stage, doc: document, active: () => true, source: () => source, write: next => written.push(next), status: text => said.push(text) })
  handles.refresh()
  const node = (id: string) => stage.querySelector<SVGGElement>(`g.node[data-id="${id}"]`)!
  return { root, stage, node, said, written, grip: root.querySelector<HTMLButtonElement>('.grip')! }
}

describe('connecting two nodes of a flowchart', () => {
  it('marks where a drag may end, says it on the hint line and lets Esc cancel it', () => {
    const { node, said, written, stage, grip } = drawing('flowchart LR\n  A --> B')
    node('A').dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    grip.setPointerCapture = vi.fn(); grip.hasPointerCapture = () => false
    grip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, bubbles: true }))
    // The other nodes the source knows are targets; the node it starts from and one Mermaid drew alone (Z) are not.
    expect(['A', 'B', 'Z'].map(id => node(id).hasAttribute('data-drop'))).toEqual([false, true, false])
    expect(stage.hasAttribute('data-connecting')).toBe(true)
    expect(said.at(-1)).toBe('Pusťte na zvýrazněný uzel, se kterým ho chcete spojit. Esc tažení zruší.')
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.body.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(node('B').hasAttribute('data-drop')).toBe(false)
    expect(stage.hasAttribute('data-connecting')).toBe(false)
    expect(said.at(-1)).toBeUndefined()
    expect(written).toEqual([])
  })
})
