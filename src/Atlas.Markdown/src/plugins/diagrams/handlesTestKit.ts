// What the tests of the diagram handles share: an editor over a drawing marked as Mermaid 12.3 marks its own (the shadow root, the stage,
// the source the handles read and write), the events a pointer and a keyboard send, and the drawings of a state diagram and a class diagram.
import { vi } from 'vitest'
import { attachDiagramHandles } from './diagramHandles'

export const place = (element: Element, x: number, y: number, width = 0, height = 0) => { element.getBoundingClientRect = () => new DOMRect(x, y, width, height) }
export const press = (target: Element, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, bubbles: true, composed: true, ...init }))
export const key = (target: Element, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init }))
export const dblclick = (target: Element) => target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, composed: true }))
export const click = (target: Element) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true }))
/** The text the hint line shows when a part the source no longer has as it was drawn is asked for something. */
export const changedMeanwhile = 'Tato část diagramu se mezitím změnila ve zdroji nebo u kolegy; nic se nezapsalo. Vyberte ji znovu.'

/** The drawings below are what goes inside the `svg`; `mount` and `redraw` take that or a whole drawing. */
/** A state diagram's drawing: each state `g.node` with Mermaid's id (`<render>-state-<name>-<count>`) and each transition `path[data-id=edge<n>]`. */
export const stateDrawing = (states: string[], edges: string[], extra = '', labelled: string[] = []) =>
  `<g class="root"><g class="edgePaths">${edges.map(id => `<path id="r-${id}" data-et="edge" data-id="${id}" d="M0,0L10,10"/>`).join('')}${extra}</g>`
  + `<g class="edgeLabels">${labelled.map(id => `<g class="edgeLabel"><g class="label" data-id="${id}"><rect/></g></g>`).join('')}</g>`
  + `<g class="nodes">${states.map((id, index) => `<g class="node" id="r-state-${id}-${index}"><rect/><text>${id}</text></g>`).join('')}</g></g>`
/** A class diagram's drawing: each class `g.node` (`<render>-classId-<name>-<count>`) and each relation `path[data-id=id_<from>_<to>_<n>]`. */
export const classDrawing = (classes: string[], relations: string[]) =>
  `<g class="root"><g class="edgePaths">${relations.map(id => `<path id="r-${id}" data-et="edge" data-id="${id}" d="M0,0L10,10"/>`).join('')}</g>`
  + `<g class="nodes">${classes.map((id, index) => `<g class="node default" id="r-classId-${id}-${index}"><rect/><text>${id}</text></g>`).join('')}</g></g>`

/** An ER diagram's drawing: each entity `g.node` (`<render>-entity-<name>-<order>`) and each relationship `path[data-id=id_entity-…_entity-…_<n>]`. */
export const erDrawing = (entities: string[], relations: string[]) =>
  `<g class="root"><g class="edgePaths">${relations.map(id => `<path id="r-${id}" data-et="edge" data-id="${id}" d="M0,0L10,10"/>`).join('')}</g>`
  + `<g class="nodes">${entities.map((id, index) => `<g class="node default" id="r-entity-${id}-${index}"><rect/><text>${id}</text></g>`).join('')}</g></g>`

/** A mindmap's drawing: each node `g.node` (`<render>-node_<n>`, its place in the source) and each branch `path[data-id=edge_<parent>_<child>]`. */
export const mindmapDrawing = (texts: string[], edges: string[]) =>
  `<g class="root"><g class="edgePaths">${edges.map(id => `<path data-et="edge" data-id="${id}" d="M0,0L10,10"/>`).join('')}</g>`
  + `<g class="nodes">${texts.map((text, index) => `<g class="node mindmap-node" id="r-node_${index}"><rect/><text>${text}</text></g>`).join('')}</g></g>`

/** An editor over a drawing, in a shadow root like the diagram's. `source` is what the handles read and write; `type` changes it before the drawing does. */
/** `room`: the part of the page the drawing is seen in (the editor's preview as it is scrolled), when the test says. */
export function mount(initial: string, markup: string, options: { active?: boolean; room?: () => DOMRect; reserved?: () => DOMRect[] } = {}) {
  const room = document.createElement('div'); place(room, 0, 0, 1200, 900); document.body.append(room)
  const element = document.createElement('div'); room.append(element)
  const root = element.attachShadow({ mode: 'open' })
  const stage = document.createElement('div'); stage.className = 'stage'; root.append(stage)
  const draw = (next: string) => {
    if (/^\s*<svg/.test(next)) { stage.innerHTML = next; return }
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); drawing.innerHTML = next
    stage.replaceChildren(drawing)
  }
  draw(markup)
  let source = initial, under: Element | undefined
  const said: (string | undefined)[] = [], written: string[] = []
  const handles = attachDiagramHandles({ root, stage, doc: document, active: () => options.active ?? true, source: () => source, write: next => { written.push(next); source = next }, status: text => said.push(text), room: options.room, reserved: options.reserved })
  // jsdom has no layout: what lies under the pointer is what the test says.
  ;(root as unknown as { elementFromPoint: () => Element | undefined }).elementFromPoint = () => under
  handles.refresh(source)
  const shadow = (selector: string) => root.querySelector<HTMLElement>(selector)!
  const bar = (part: string) => shadow(`.bar[data-for=${part}]`)
  const button = (part: string, label: string) => bar(part).querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
  const node = (id: string) => [...stage.querySelectorAll<SVGGElement>('g.node')].find(item => item.getAttribute('data-handle') === id || item.id.includes(`-${id}-`))!
  const hit = (index: number) => stage.querySelector<SVGPathElement>(`path.md-edge-hit[data-handle="edge:${index}"]`)!
  const hits = () => [...stage.querySelectorAll<SVGPathElement>('path.md-edge-hit')]
  const grip = (end: 'from' | 'to') => {
    const element = shadow(`.grip[data-end=${end}]`) as HTMLButtonElement
    element.setPointerCapture = vi.fn(); element.hasPointerCapture = () => false
    return element
  }
  const port = (side: string) => {
    const element = shadow(`.port[data-side="${side}"]`) as HTMLButtonElement
    element.setPointerCapture = vi.fn(); element.hasPointerCapture = () => false
    return element
  }
  return {
    root, stage, written, said, shadow, bar, button, node, hit, hits, grip, port, source: () => source,
    field: () => shadow('.rename') as HTMLInputElement,
    type: (next: string) => { source = next },
    /** Mermaid draws the source as it is now. */
    redraw: (next: string, leaving = false) => {
      // The runtime lets the old drawing fade out beside the new one: the keyboard may still be on a part of it when the new one is prepared.
      const old = leaving ? stage.querySelector(':scope > svg') : undefined
      old?.setAttribute('data-leaving', '')
      if (old) { const drawn = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); drawn.innerHTML = next; stage.append(drawn) } else draw(next)
      handles.refresh(source)
      old?.remove()
    },
    /** The node the pointer is over (what `elementFromPoint` finds), for a drag that ends there. */
    over: (target: Element | undefined) => { under = target },
    pointerOver: (target: Element) => target.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true })),
    handles,
  }
}
