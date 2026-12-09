import { describe, expect, it } from 'vitest'
import { readFlowchart, reconnectEdge, reverseEdge } from './flowchart'

const text = (...lines: string[]) => ['flowchart LR', ...lines].join('\n')

describe('moving the end of a flowchart edge to another node', () => {
  it('replaces the node at that end and keeps the link and the label', () => {
    expect(reconnectEdge(text('  A -.->|ano| B', '  C'), 'A', 'B', 0, 'to', 'C')).toBe(text('  B', '  A -.->|ano| C', '  C'))
    expect(reconnectEdge(text('  A -- ne --> B', '  C'), 'A', 'B', 0, 'from', 'C')).toBe(text('  A', '  C -- ne --> B', '  C'))
    // The end an edge has at its own node: a loop, and a loop moved off again.
    expect(reconnectEdge(text('  A --> B'), 'A', 'B', 0, 'to', 'A')).toBe(text('  B', '  A --> A'))
    expect(reconnectEdge(text('  A --> A', '  B'), 'A', 'A', 0, 'to', 'B')).toBe(text('  A --> B', '  B'))
  })

  it('leaves the node it moves away from where the source still names it, and writes it on a line above where it does not', () => {
    // B is named by the second line too: nothing is added.
    expect(reconnectEdge(text('  A --> B', '  B --> C'), 'A', 'B', 0, 'to', 'C')).toBe(text('  A --> C', '  B --> C'))
    // The edge was the only mention, with its text and shape: they stay as they were written (and the line keeps its indent).
    expect(reconnectEdge(text('  subgraph s', '    A[Start] --> B{Platí?}', '    C', '  end'), 'A', 'B', 0, 'to', 'C')).toBe(text('  subgraph s', '    B{Platí?}', '    A[Start] --> C', '    C', '  end'))
    // Its text is written only there: it is not lost with the edge.
    const moved = reconnectEdge(text('  A[Začátek] --> B', '  C'), 'A', 'B', 0, 'from', 'C')!
    expect(readFlowchart(moved)!.nodes.get('A')!.label!.text).toBe('Začátek')
    // Another line names it without the text: the text would be lost, so its definition stays above. Defined again with its text elsewhere: nothing is added.
    expect(reconnectEdge(text('  A[Začátek] --> B', '  A --> C'), 'A', 'B', 0, 'from', 'C')).toBe(text('  A[Začátek]', '  C --> B', '  A --> C'))
    expect(reconnectEdge(text('  A[Začátek] --> B', '  A[Začátek] --> C'), 'A', 'B', 0, 'from', 'C')).toBe(text('  C --> B', '  A[Začátek] --> C'))
  })

  it('moves the one of several edges between the same nodes, by its place among them', () => {
    const parallel = text('  A -->|a| B', '  A -->|b| B', '  C')
    expect(reconnectEdge(parallel, 'A', 'B', 1, 'to', 'C')).toBe(text('  A -->|a| B', '  A -->|b| C', '  C'))
    expect(reconnectEdge(parallel, 'A', 'B', 2, 'to', 'C')).toBeUndefined()
  })

  it('keeps an edge\'s own name, so the `linkStyle` numbers and the edge itself stay', () => {
    expect(reconnectEdge(text('  A e1@--> B', '  C', '  linkStyle 0 stroke:red'), 'A', 'B', 0, 'to', 'C')).toBe(text('  B', '  A e1@--> C', '  C', '  linkStyle 0 stroke:red'))
  })

  it('does not make a node a member of a `subgraph` by naming it there, nor move it between two', () => {
    // C is named outside S only: an edge inside S that names it would make Mermaid put it in S.
    const inside = text('  subgraph S', '    A --> B', '  end', '  C')
    expect(reconnectEdge(inside, 'A', 'B', 0, 'to', 'C')).toBeUndefined()
    // One already named in S (or an edge outside every subgraph) is moved as anywhere.
    expect(reconnectEdge(text('  subgraph S', '    A --> B', '    C', '  end'), 'A', 'B', 0, 'to', 'C')).toBe(text('  subgraph S', '    B', '    A --> C', '    C', '  end'))
    expect(reconnectEdge(text('  subgraph S', '    A', '  end', '  X --> Y'), 'X', 'Y', 0, 'to', 'A')).toBe(text('  subgraph S', '    A', '  end', '  Y', '  X --> A'))
    // The same node again changes nothing, and keeps the text it was written with.
    expect(reconnectEdge(text('  A[Start] --> B'), 'A', 'B', 0, 'from', 'A')).toBe(text('  A[Start] --> B'))
  })

  it('leaves to the source an edge that joins more pairs or shares its node with the next one in a chain, and a node that is no node', () => {
    expect(reconnectEdge(text('  A & B --> C', '  D'), 'A', 'C', 0, 'to', 'D')).toBeUndefined()
    // `A --> B --> C`: the token B is both the end of the first edge and the start of the second.
    expect(reconnectEdge(text('  A --> B --> C', '  D'), 'A', 'B', 0, 'to', 'D')).toBeUndefined()
    expect(reconnectEdge(text('  A --> B --> C', '  D'), 'A', 'B', 0, 'from', 'D')).toBe(text('  A', '  D --> B --> C', '  D'))
    expect(reconnectEdge(text('  A --> B'), 'A', 'B', 0, 'to', 'Z')).toBeUndefined()
  })
})

describe('turning a flowchart edge round', () => {
  it('swaps its two nodes with their text and shape, and keeps the link and the label', () => {
    expect(reverseEdge(text('  A[Start] -.->|ano| B{Platí?}'), 'A', 'B', 0)).toBe(text('  B{Platí?} -.->|ano| A[Start]'))
    expect(reverseEdge(text('  A -- ne --> B'), 'A', 'B', 0)).toBe(text('  B -- ne --> A'))
    expect(reverseEdge(text('  A e1@==> B'), 'A', 'B', 0)).toBe(text('  B e1@==> A'))
  })

  it('leaves a chain and a joined edge to the source', () => {
    expect(reverseEdge(text('  A --> B --> C'), 'A', 'B', 0)).toBeUndefined()
    expect(reverseEdge(text('  A & B --> C'), 'A', 'C', 0)).toBeUndefined()
    expect(reverseEdge(text('  A --> B'), 'B', 'A', 0)).toBeUndefined()
  })
})
