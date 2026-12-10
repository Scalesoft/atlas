// @vitest-environment jsdom
// The state reading and every gesture's edit held against Mermaid's own model (its `db.getData()`, which needs no layout), on sources
// that use what a state diagram can say: `[*]`, composite states, notes, choices and forks, descriptions, classes, `direction`.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import {
  addState, connectStates, readState, removeState, removeTransition, renameState, renameTransition, reconnectTransition, reverseTransition, stateFixed, stateLabel,
} from './state'
import { shownText } from './textEdits'

type Data = { nodes: { id: string; shape: string; label: unknown }[]; edges: { id: string; start: string; end: string; label?: string }[] }
const shown = (text: unknown) => shownText(String(text ?? '')).replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/ﬂ°(\w+)¶ß/g, (_, name: string) => shownText(`#${name};`))
/** What Mermaid makes of a source: its states with their text and its transitions (notes and dividers aside), in its order. */
async function parsed(source: string) {
  const { db } = await (mermaid as unknown as { mermaidAPI: { getDiagramFromText(text: string): Promise<{ db: { getData(): Data } }> } }).mermaidAPI.getDiagramFromText(source)
  const data = db.getData()
  return {
    states: Object.fromEntries(data.nodes.filter(node => !/----(?:parent|note)/.test(node.id) && node.shape !== 'divider').map(node => [node.id, shown(node.label)])),
    transitions: data.edges.filter(edge => !edge.id.includes('----note')).map(edge => ({ id: edge.id, from: edge.start, to: edge.end, label: shown(edge.label) })),
  }
}

const corpus: Record<string, string> = {
  plain: 'stateDiagram-v2\n  [*] --> Still\n  Still --> [*]\n  Still --> Moving : push\n  Moving --> Crash\n  Crash --> [*]',
  text: 'stateDiagram-v2\n  state "Dlouhý název" as A\n  B : popis\n  C : jedna\n  C : dvě\n  A --> B : a #58; b #59; c\n  B-->C:bez mezer\n  C --> A',
  composite: 'stateDiagram-v2\n  [*] --> Moving\n  state Moving {\n    [*] --> Fast\n    Fast --> Slow\n    Slow --> [*]\n  }\n  Moving --> Crash\n  Crash --> [*]',
  notes: 'stateDiagram-v2\n  A --> B\n  note right of A : poznámka\n  B --> C\n  note left of C\n    víc řádků\n  end note\n  C --> A',
  special: 'stateDiagram-v2\n  state fork_state <<fork>>\n  state if_state <<choice>>\n  [*] --> fork_state\n  fork_state --> A\n  fork_state --> B\n  A --> if_state\n  if_state --> C : ano\n  if_state --> D : ne',
  styled: 'stateDiagram-v2\n  direction LR\n  classDef bad fill:#f00\n  %% komentář\n  A:::bad --> B\n  B --> A : zpět\n  class B bad\n  style A fill:#fff',
  // A label that itself begins with a colon (Mermaid reads `: x`): the label is what follows the first colon.
  colons: 'stateDiagram-v2\n  A --> B :: x\n  B --> C : y : z\n  C --> A',
  self: 'stateDiagram-v2\n  A --> A : opakuj\n  A --> B\n  A --> B : znovu\n  B --> [*]',
  divider: 'stateDiagram-v2\n  state Active {\n    X --> Y\n    --\n    P --> Q\n  }\n  [*] --> Active',
}
// Sources this reading cannot follow: nothing that depends on their states or transitions is offered.
const uncertain: Record<string, string> = {
  semicolons: 'stateDiagram-v2\n  A --> B; B --> C',
  floatingNote: 'stateDiagram-v2\n  A --> B\n  note "volná" as N1',
}

/** Every gesture on every part, with what Mermaid should read after it. */
function gestures(source: string, before: Awaited<ReturnType<typeof parsed>>) {
  const diagram = readState(source)!, root = [...diagram.nodes.values()].filter(node => node.scope === 'root')
  const states = root.filter(node => node.kind === 'state'), edges = diagram.transitions
  const out: [string, string | undefined, (after: Awaited<ReturnType<typeof parsed>>) => void][] = []
  for (const node of states) {
    out.push([`rename ${node.id}`, renameState(source, node.id, 'Nový: text; "x"'), after => {
      expect(after.states).toEqual({ ...before.states, [node.id]: 'Nový: text; "x"' }); expect(after.transitions).toEqual(before.transitions)
    }])
    out.push([`remove ${node.id}`, removeState(source, node.id), after => {
      const kept = before.transitions.filter(item => item.from !== node.id && item.to !== node.id)
      expect(after.transitions.map(item => [item.from, item.to, item.label])).toEqual(kept.map(item => [item.from, item.to, item.label]))
      // The state goes, the ones its transitions joined it to stay (a `[*]` is drawn only while a transition has it): none is lost, none appears.
      const real = (states: Record<string, string>) => Object.entries(states).filter(([name]) => !/_(?:start|end)$/.test(name))
      expect(real(after.states).sort()).toEqual(real(before.states).filter(([name]) => name !== node.id).sort())
    }])
  }
  for (const from of root.filter(node => node.kind !== 'composite' && node.kind !== 'end')) {
    const [name, to] = [from.id, states[0]?.id ?? 'A']
    out.push([`add after ${name}`, addState(source, name, 'Nový', false)?.source, after => {
      const added = Object.keys(after.states).filter(id => !(id in before.states))
      expect(added).toHaveLength(1); expect(after.states[added[0]!]).toBe('Nový')
      expect(after.transitions.at(-1)).toMatchObject({ from: from.kind === 'start' ? 'root_start' : name, to: added[0] })
      expect(after.transitions.slice(0, -1).map(item => item.label)).toEqual(before.transitions.map(item => item.label))
    }])
    out.push([`connect ${name}`, connectStates(source, name, to), after => {
      expect(after.transitions.length).toBe(before.transitions.length + 1)
      expect(after.transitions.at(-1)).toMatchObject({ to })
    }])
  }
  for (const [index, edge] of edges.entries()) {
    const at = edges.filter(item => item.from === edge.from && item.to === edge.to).indexOf(edge)
    const same = (change: (item: (typeof before.transitions)[number]) => object) => (after: Awaited<ReturnType<typeof parsed>>) =>
      expect(after.transitions.map(item => [item.from, item.to, item.label])).toEqual(before.transitions.map((item, i) => { const next = { ...item, ...(i === index ? change(item) : {}) }; return [next.from, next.to, next.label] }))
    out.push([`label ${index}`, renameTransition(source, edge.from, edge.to, at, 'a: b; #c'), same(() => ({ label: 'a: b; #c' }))])
    out.push([`unlabel ${index}`, renameTransition(source, edge.from, edge.to, at, ''), same(() => ({ label: '' }))])
    out.push([`reverse ${index}`, reverseTransition(source, edge.from, edge.to, at), same(item => ({ from: item.to, to: item.from }))])
    out.push([`remove edge ${index}`, removeTransition(source, edge.from, edge.to, at), after => {
      // No state is lost with the line that was all that named it.
      expect(Object.keys(after.states).filter(name => !/_(?:start|end)$/.test(name)).sort()).toEqual(Object.keys(before.states).filter(name => !/_(?:start|end)$/.test(name)).sort())
      expect(after.transitions.map(item => [item.from, item.to, item.label])).toEqual(before.transitions.filter((_, i) => i !== index).map(item => [item.from, item.to, item.label]))
    }])
    for (const target of states) {
      // The state an end leaves stays in the diagram (a `[*]` does not: nothing writes it).
      const stays = (change: object) => (after: Awaited<ReturnType<typeof parsed>>) => { same(() => change)(after); for (const name of Object.keys(before.states)) if (!/_(?:start|end)$/.test(name)) expect(after.states, name).toHaveProperty([name]); for (const name of Object.keys(after.states)) if (!/_(?:start|end)$/.test(name)) expect(before.states, name).toHaveProperty([name]) }
      out.push([`from ${index} to ${target.id}`, reconnectTransition(source, edge.from, edge.to, at, 'from', target.id), stays({ from: target.id })])
      out.push([`to ${index} to ${target.id}`, reconnectTransition(source, edge.from, edge.to, at, 'to', target.id), stays({ to: target.id })])
    }
  }
  return out
}

beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await mermaid.parse('stateDiagram-v2\n  A --> B')
})

describe('the state reading against Mermaid', () => {
  it.each(Object.entries(corpus))('reads the states and transitions Mermaid reads (%s)', async (_, source) => {
    const reading = readState(source)!, model = await parsed(source)
    expect(reading.uncertain).toBe(false)
    expect([...reading.nodes.keys()].sort()).toEqual(Object.keys(model.states).sort())
    // Its counting of transitions and notes is Mermaid's `edge<n>`, which names the drawn line.
    expect(reading.transitions.map(item => ({ id: `edge${item.counter}`, from: item.from, to: item.to, label: shownText(item.label?.text ?? '') })))
      .toEqual(model.transitions)
    for (const node of reading.nodes.values()) if (node.kind === 'state') expect(shownText(stateLabel(node)), node.id).toBe(model.states[node.id])
  })

  it.each(Object.entries(uncertain))('knows when it cannot follow a source (%s)', async (_, source) => {
    await mermaid.parse(source)
    expect(readState(source)!.uncertain).toBe(true)
  })

  it('is no reading of another kind of diagram, nor of the old stateDiagram that another renderer draws', () => {
    expect([readState('flowchart LR\n  A --> B'), readState('stateDiagram\n  Idle --> Busy')]).toEqual([undefined, undefined])
  })
})

describe('every gesture\'s edit against Mermaid', () => {
  it.each(Object.entries(corpus))('leaves a source Mermaid reads, changed as the gesture says (%s)', async (_, source) => {
    const before = await parsed(source)
    let applied = 0
    for (const [gesture, result, check] of gestures(source, before)) {
      if (result === undefined) continue
      applied++
      let after: Awaited<ReturnType<typeof parsed>>
      try { after = await parsed(result) } catch (failure) { throw new Error(`${gesture} wrote a source Mermaid refuses:\n${result}\n${String(failure)}`) }
      // A `[*]` is never written as a line of its own (it is not a state to name).
      expect(result.split('\n').some(line => line.trim() === '[*]'), `${gesture}:\n${result}`).toBe(false)
      try { check(after) } catch (failure) { throw new Error(`${gesture}:\n${result}\n${String(failure)}`) }
    }
    expect(applied).toBeGreaterThan(5)
  })

  it('keeps the `:::class` of a state with the state when a transition is turned round or moved, and does not take a state named like a `[*]` for one', async () => {
    const cls = 'stateDiagram-v2\n  classDef bad fill:#f00\n  A:::bad --> B\n  C'
    expect(reverseTransition(cls, 'A', 'B', 0)).toBe('stateDiagram-v2\n  classDef bad fill:#f00\n  B --> A:::bad\n  C')
    // The state the transition leaves stays with its class on a line of its own; the one it moves to takes none.
    expect(reconnectTransition(cls, 'A', 'B', 0, 'from', 'C')).toBe('stateDiagram-v2\n  classDef bad fill:#f00\n  C --> B\n  A:::bad\n  C')
    // A name inside another (`a` in `active`) is not the end.
    expect(reverseTransition('stateDiagram-v2\n  A:::active --> a', 'A', 'a', 0)).toBe('stateDiagram-v2\n  a --> A:::active')
    const named = 'stateDiagram-v2\n  Pay_start --> Done\n  Pay_end'
    expect(connectStates(named, 'Pay_start', 'Pay_end')).toBe(`${named}\n  Pay_start --> Pay_end`)
    expect(reverseTransition(named, 'Pay_start', 'Done', 0)).toBe('stateDiagram-v2\n  Done --> Pay_start\n  Pay_end')
    expect(addState(named, 'Pay_end', 'Nový')!.source).toContain('  Pay_end --> N')
    await mermaid.parse(addState(named, 'Pay_end', 'Nový')!.source)
  })

  it('writes the text of a state above the line that first names it, never into a note, and leaves a text that two lines make to the source', async () => {
    const noted = 'stateDiagram-v2\n  note right of A\n    poznámka\n  end note\n  A --> B'
    const renamed = renameState(noted, 'A', 'Alfa')!
    expect(renamed).toBe('stateDiagram-v2\n  state "Alfa" as A\n  note right of A\n    poznámka\n  end note\n  A --> B')
    expect((await parsed(renamed)).states.A).toBe('Alfa')
    // A description and an alias together draw a title and a body: no one text to change.
    expect(renameState('stateDiagram-v2\n  A : první\n  state "X" as A', 'A', 'Y')).toBeUndefined()
  })

  it('removes the note of the state and reads no note of another state as lines of states: a bare name or a `class` line in it stays', async () => {
    const source = 'stateDiagram-v2\n  A --> B\n  note left of B\n    A\n    class A,B jsou propojené\n  end note\n  note right of A\n    poznámka\n  end note\n  B --> C'
    const removed = removeState(source, 'A')!
    expect(removed).toBe('stateDiagram-v2\n  note left of B\n    A\n    class A,B jsou propojené\n  end note\n  B --> C')
    expect(Object.keys((await parsed(removed)).states).sort()).toEqual(['B', 'C'])
  })

  it('refuses what the scopes or a `[*]` would not hold', () => {
    const { composite, plain, notes } = corpus as Record<string, string>
    // A state inside a composite, a composite itself and a `[*]` are not removed, renamed or joined from outside.
    expect([removeState(composite!, 'Fast'), removeState(composite!, 'Moving'), removeState(plain!, 'root_start'), renameState(composite!, 'Moving', 'x')]).toEqual([undefined, undefined, undefined, undefined])
    expect([connectStates(composite!, 'Fast', 'Crash'), connectStates(plain!, 'root_end', 'Still'), connectStates(plain!, 'Still', 'root_start')]).toEqual([undefined, undefined, undefined])
    // `[*]` does not turn round, and a transition inside a composite keeps its ends.
    expect([reverseTransition(plain!, 'root_start', 'Still', 0), reconnectTransition(composite!, 'Fast', 'Slow', 0, 'to', 'Crash')]).toEqual([undefined, undefined])
    // A fork or a choice has no text of its own; a state with two descriptions has no one text to change.
    expect([renameState(corpus.special!, 'fork_state', 'x'), renameState(corpus.text!, 'C', 'x')]).toEqual([undefined, undefined])
    expect(removeState(notes!, 'A')).not.toContain('poznámka')
  })

  it('writes no alias in a source it cannot follow, where a description it did not see could already stand, but changes the text it has read', async () => {
    // `B : skrytý` is on a line with a `;`, which is not read: an alias written for `B` would stand beside it and Mermaid would draw both.
    const hidden = 'stateDiagram-v2\n  A --> B\n  B : skrytý; A --> C\n  A : popis'
    const { nodes, uncertain } = readState(hidden)!
    expect(uncertain).toBe(true)
    await mermaid.parse(hidden)
    expect(renameState(hidden, 'B', 'Be')).toBeUndefined()
    expect(renameState(hidden, 'A', 'Alfa')).toBe('stateDiagram-v2\n  A --> B\n  B : skrytý; A --> C\n  A : Alfa')
    expect([stateFixed(nodes.get('B')!, uncertain), stateFixed(nodes.get('A')!, uncertain)]).toEqual([true, false])
  })

  it.each(Object.entries(uncertain))('offers nothing that depends on a source it cannot follow (%s)', (_, source) => {
    expect([removeState(source, 'A'), connectStates(source, 'A', 'B'), addState(source, 'A', 'x'), reconnectTransition(source, 'A', 'B', 0, 'to', 'A')]).toEqual([undefined, undefined, undefined, undefined])
  })
})
