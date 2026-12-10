// @vitest-environment jsdom
// The handles stay quick on large diagrams. A pointer move while a line is dragged does the same work on a flowchart of 400 nodes, a
// state diagram of 150 states, a class diagram of 100 classes and a sequence of 80 participants and 500 messages as on a small one:
// the same DOM calls, counted, and about the same time, measured beside the small one (a budget relative to it, not in milliseconds, so
// it holds under the parallel suite). Preparing a new drawing and selecting a part take time linear in the diagram, not quadratic.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readClasses } from './classDiagram'
import { key, mount, place, press } from './handlesTestKit'
import { readState } from './state'

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren() })

interface Fixture { source: string; markup: string; size: number }
const edgesOf = (ids: readonly string[], labelled = true) => `<g class="edgePaths">${ids.map(id => `<path data-id="${id}" d="M0,0L10,10"/>`).join('')}</g>`
  + (labelled ? `<g class="edgeLabels">${ids.map(id => `<g class="edgeLabel"><g class="label" data-id="${id}"><rect/></g></g>`).join('')}</g>` : '')
/** A flowchart of `nodes` nodes: a chain, and from every fourth node a labelled branch seven nodes on. */
function flowchart(nodes: number): Fixture {
  const lines = ['flowchart TD'], edges: string[] = []
  for (let i = 1; i < nodes; i++) { lines.push(`  N${i - 1}[Krok ${i - 1}] --> N${i}`); edges.push(`L_N${i - 1}_N${i}_0`) }
  for (let i = 0; i + 7 < nodes; i += 4) { lines.push(`  N${i} -->|ano| N${i + 7}`); edges.push(`L_N${i}_N${i + 7}_0`) }
  const markup = `<g class="root">${edgesOf(edges)}<g class="nodes">${Array.from({ length: nodes }, (_, i) => `<g class="node default" id="r-flowchart-N${i}-${i}"><rect/><text>Krok ${i}</text></g>`).join('')}</g></g>`
  return { source: lines.join('\n'), markup, size: nodes + edges.length }
}
/** A state diagram of `states` states in a row with a way back from every third one. */
function stateDiagram(states: number): Fixture {
  const lines = ['stateDiagram-v2', '  [*] --> S0']
  for (let i = 1; i < states; i++) lines.push(`  S${i - 1} --> S${i} : dál ${i}`)
  for (let i = 0; i + 5 < states; i += 3) lines.push(`  S${i + 5} --> S${i} : zpět`)
  lines.push(`  S${states - 1} --> [*]`)
  const source = lines.join('\n'), diagram = readState(source)!, ids = [...diagram.nodes.keys()]
  const markup = `<g class="root">${edgesOf(diagram.transitions.map(item => `edge${item.counter}`))}`
    + `<g class="nodes">${ids.map((id, i) => `<g class="node" id="r-state-${id}-${i}"><rect/><text>${id}</text></g>`).join('')}</g></g>`
  return { source, markup, size: ids.length + diagram.transitions.length }
}
/** A class diagram of `count` classes with a field and a method each: an inheritance tree and a few uses. */
function classDiagram(count: number): Fixture {
  const lines = ['classDiagram']
  for (let i = 0; i < count; i++) lines.push(`  class C${i} {`, `    +String name${i}`, '    +save() bool', '  }')
  for (let i = 1; i < count; i++) lines.push(`  C${Math.floor((i - 1) / 2)} <|-- C${i}`)
  for (let i = 0; i + 3 < count; i += 5) lines.push(`  C${i} --> C${i + 3} : používá`)
  const source = lines.join('\n'), diagram = readClasses(source)!, ids = [...diagram.nodes.keys()]
  const markup = `<g class="root">${edgesOf(diagram.relations.map(item => `id_${item.from}_${item.to}_${item.number}`), false)}`
    + `<g class="nodes">${ids.map((id, i) => `<g class="node default" id="r-classId-${id}-${i}"><rect/><text>${id}</text></g>`).join('')}</g></g>`
  return { source, markup, size: ids.length + diagram.relations.length }
}
/** A sequence diagram drawn as Mermaid 12.3 writes it (sequenceHandles.test.ts): lifeline i at x = 100 (i + 1), message i at y = 100 (i + 1). */
function sequence(participants: number, messages: number): Fixture {
  const ids = Array.from({ length: participants }, (_, i) => `P${i}`)
  const lines = ['sequenceDiagram', ...ids.map((id, i) => `  participant ${id} as Služba ${i}`)], texts: string[] = []
  for (let i = 0; i < messages; i++) {
    const from = i % participants, to = (i * 7 + 3) % participants
    lines.push(`  P${from} ->> P${to === from ? (to + 1) % participants : to}: zpráva ${i}`); texts.push(`zpráva ${i}`)
  }
  const markup = `<svg>${[...ids].reverse().map(id => `<g><line data-et="life-line" data-id="${id}"/><g data-et="participant" data-id="${id}"><rect class="actor actor-top" name="${id}"/><text class="actor actor-box">${id}</text></g></g>`).join('')}`
    + `${texts.map((text, index) => `<text class="messageText">${text}</text><line data-et="message" data-id="i${index}" x1="0" y1="0" x2="1" y2="0"/>`).join('')}</svg>`
  return { source: lines.join('\n'), markup, size: participants + messages }
}

/** Reads of a part's box, counted also where the test placed it (its own getBoundingClientRect). */
let reads = 0
const placed = (element: Element, x: number, y: number, width = 0, height = 0) => { place(element, x, y, width, height); const box = element.getBoundingClientRect; element.getBoundingClientRect = () => { reads++; return box() } }
const domCalls = ['querySelectorAll', 'querySelector', 'getBoundingClientRect', 'contains', 'toggleAttribute', 'getAttribute', 'closest', 'matches'] as const
/** The DOM calls `body` makes. */
function domWork(body: () => void) {
  reads = 0
  const spies = domCalls.map(name => vi.spyOn(Element.prototype, name))
  try { body(); return spies.reduce((sum, spy) => sum + spy.mock.calls.length, reads) } finally { for (const spy of spies) spy.mockRestore() }
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

/**
 * A drag that moves the pointer `moves` times: `move(step)` is one move, `start` and `finish` take the line up and let it go writing
 * nothing, `armed` says the line is being dragged. (A part is selected in `start`: a press in another editor lets the selection go.)
 */
interface Drag { start(): void; move(step: number): void; finish(): void; armed(): boolean }
type Kit = ReturnType<typeof mount>
const armed = (kit: Kit) => () => kit.stage.hasAttribute('data-connecting')

/** Dragging the end of an edge of a drawing of nodes and lines: over the first five nodes and free space in turn. */
function edgeEnd(kit: Kit): Drag {
  const nodes = [...kit.stage.querySelectorAll('g.node')].slice(0, 5)
  const grip = kit.grip('to')
  return {
    start: () => { press(kit.hit(1), 'pointerdown'); press(grip, 'pointerdown', { clientX: 0, clientY: 0 }) },
    move: step => { kit.over(step % 3 === 2 ? undefined : nodes[step % nodes.length]); press(grip, 'pointermove', { clientX: 10 + step % 50, clientY: 20 }) },
    finish: () => { kit.over(undefined); press(grip, 'pointerup', { clientX: -9000, clientY: 0 }) },
    armed: armed(kit),
  }
}
/** Drawing a new line from the point on a node's side. */
function newLine(kit: Kit): Drag {
  const nodes = [...kit.stage.querySelectorAll('g.node')].slice(0, 5)
  const port = kit.port('right')
  return {
    start: () => { kit.pointerOver(nodes[0]!); press(port, 'pointerdown', { clientX: 0, clientY: 0 }) },
    move: step => { kit.over(step % 3 === 2 ? undefined : nodes[step % nodes.length]); press(port, 'pointermove', { clientX: 10 + step % 50, clientY: 20 }) },
    finish: () => { kit.over(undefined); press(port, 'pointerup', { clientX: -9000, clientY: 0 }) },
    armed: armed(kit),
  }
}
/** A sequence diagram's drawing placed as sequenceHandles.test.ts places it, prepared again. */
function placeSequence(kit: Kit) {
  kit.stage.querySelectorAll('[data-et=life-line]').forEach(line => { const index = Number(line.getAttribute('data-id')!.slice(1)); placed(line, 100 * (index + 1), 0, 0, 600) })
  kit.stage.querySelectorAll('[data-et=participant]').forEach(box => { const index = Number(box.getAttribute('data-id')!.slice(1)); placed(box, 100 * (index + 1) - 40, 0, 80, 40) })
  kit.stage.querySelectorAll('[data-et=message]').forEach((line, index) => placed(line, 100, 100 * (index + 1), 200, 0))
  kit.handles.refresh(kit.source())
}
/** Moving the end of a message: over the lifelines of the first five participants in turn. */
function messageEnd(kit: Kit): Drag {
  const grip = kit.grip('to')
  return {
    start: () => { press(kit.stage.querySelectorAll('.md-sequence-hits > .md-edge-hit')[1]!, 'pointerdown'); press(grip, 'pointerdown', { clientX: 0, clientY: 0 }) },
    move: step => press(grip, 'pointermove', { clientX: 100 * (1 + step % 5) + 10, clientY: 300 }),
    // Let go anywhere, the end lands on the nearest participant: Esc ends the drag writing nothing.
    finish: () => { key(grip, { key: 'Escape' }); press(grip, 'pointerup', { clientX: -9000, clientY: 0 }) },
    armed: armed(kit),
  }
}
/** A new message from the point under the first participant. */
function newMessage(kit: Kit): Drag {
  const port = kit.shadow('.port[data-for=message]') as HTMLElement
  port.setPointerCapture = vi.fn(); port.hasPointerCapture = () => false
  return {
    start: () => { kit.pointerOver(kit.stage.querySelector('[data-et=participant][data-id="P0"]')!); press(port, 'pointerdown', { clientX: 0, clientY: 0 }) },
    move: step => press(port, 'pointermove', { clientX: 100 * (1 + step % 5) + 10, clientY: 300 }),
    finish: () => press(port, 'pointerup', { clientX: -9000, clientY: 0 }),
    armed: armed(kit),
  }
}

/** The DOM calls of `moves` moves of a drag after its first two, which take the line up (they find the candidates once). */
function movesWork(drag: Drag, moves: number) {
  drag.start(); drag.move(0); drag.move(1)
  expect(drag.armed()).toBe(true)
  const calls = domWork(() => { for (let step = 2; step < moves + 2; step++) drag.move(step) })
  drag.finish()
  return calls
}
/** Milliseconds per move of a drag of `moves` moves, after the two that take the line up. */
function perMove(drag: Drag, moves: number) {
  drag.start(); drag.move(0); drag.move(1)
  expect(drag.armed()).toBe(true)
  const started = performance.now()
  for (let step = 2; step < moves + 2; step++) drag.move(step)
  const each = (performance.now() - started) / moves
  drag.finish()
  return each
}
/** The time of `run` on the large fixture relative to the small one, each the fastest of rounds measured in turn (load only adds time). */
function relative(small: () => number, large: () => number, rounds = 7) {
  const a: number[] = [], b: number[] = []
  for (let round = 0; round < rounds; round++) { a.push(small()); b.push(large()) }
  return Math.min(...b) / Math.min(...a)
}

const kinds = [
  { name: 'flowchart', small: () => flowchart(12), large: () => flowchart(400) },
  { name: 'state diagram', small: () => stateDiagram(10), large: () => stateDiagram(150) },
  { name: 'class diagram', small: () => classDiagram(8), large: () => classDiagram(100) },
] as const

describe('a pointer move while a line is dragged on a large diagram', { timeout: 60_000 }, () => {
  for (const kind of kinds) {
    for (const [gesture, drag] of [['the end of an edge', edgeEnd], ['a new line', newLine]] as const) {
      it(`does the DOM work of a small one: ${kind.name}, ${gesture}`, () => {
        const small = mount(kind.small().source, kind.small().markup), large = mount(kind.large().source, kind.large().markup)
        // Moving among the same nodes and free space, every move does the same DOM work however many nodes and lines the drawing has.
        expect(movesWork(drag(large), 30)).toBe(movesWork(drag(small), 30))
      })
      it(`takes about the time of a small one: ${kind.name}, ${gesture}`, () => {
        const small = mount(kind.small().source, kind.small().markup), large = mount(kind.large().source, kind.large().markup)
        const smallDrag = drag(small), largeDrag = drag(large)
        expect(relative(() => perMove(smallDrag, 60), () => perMove(largeDrag, 60))).toBeLessThan(2)
      })
    }
  }
  for (const [gesture, drag] of [['the end of a message', messageEnd], ['a new message', newMessage]] as const) {
    it(`does the DOM work of a small one: sequence diagram, ${gesture}`, () => {
      const small = mount(sequence(8, 40).source, sequence(8, 40).markup), large = mount(sequence(80, 500).source, sequence(80, 500).markup)
      placeSequence(small); placeSequence(large)
      expect(movesWork(drag(large), 30)).toBe(movesWork(drag(small), 30))
    })
    it(`takes about the time of a small one: sequence diagram, ${gesture}`, () => {
      const small = mount(sequence(8, 40).source, sequence(8, 40).markup), large = mount(sequence(80, 500).source, sequence(80, 500).markup)
      placeSequence(small); placeSequence(large)
      const smallDrag = drag(small), largeDrag = drag(large)
      expect(relative(() => perMove(smallDrag, 60), () => perMove(largeDrag, 60))).toBeLessThan(2)
    })
  }
})

describe('a large diagram after a change and when a part is selected', { timeout: 60_000 }, () => {
  /** The time of `body` on the large fixture relative to the small one, divided by how many times larger it is: about 1 for linear work. */
  const linear = (small: Fixture, large: Fixture, prepare: (kit: Kit) => void, body: (kit: Kit, run: number) => void) => {
    const a = mount(small.source, small.markup), b = mount(large.source, large.markup)
    prepare(a); prepare(b)
    const time = (kit: Kit) => () => { const started = performance.now(); for (let run = 0; run < 4; run++) body(kit, run); return performance.now() - started }
    return relative(time(a), time(b), 5) / (large.size / small.size)
  }
  const none = () => {}
  const redraw = (kit: Kit) => kit.handles.refresh(kit.source())
  it('prepares a new drawing in time linear in its size', () => {
    expect(linear(flowchart(40), flowchart(400), none, redraw)).toBeLessThan(2)
    expect(linear(stateDiagram(15), stateDiagram(150), none, redraw)).toBeLessThan(2)
    expect(linear(sequence(8, 50), sequence(80, 500), placeSequence, redraw)).toBeLessThan(2)
  })
  it('selects a line or a message in time linear in the diagram', () => {
    const select = (selector: string) => (kit: Kit, run: number) => { press(kit.stage.querySelectorAll(selector)[run % 2 + 1]!, 'pointerdown') }
    expect(linear(flowchart(40), flowchart(400), none, select('path.md-edge-hit'))).toBeLessThan(2)
    expect(linear(sequence(8, 50), sequence(80, 500), placeSequence, select('.md-sequence-hits > .md-edge-hit'))).toBeLessThan(2)
  })
})
