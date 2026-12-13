import { describe, expect, it } from 'vitest'
import { addNode, connectNodes, edgeStyle, findEdge, flowLabel, flowLine, nodeShape, readFlowchart, removeEdge, removeNode, renameEdge, renameNode, reshapeNode, restyleEdge, setDirection } from './flowchart'

const source = [
  'flowchart LR',
  '  %% the start',
  '  A[Začátek] --> B{Platí?}',
  '  B -->|ano| C(Konec) & D',
  '  B -- ne --> A',
  '  D:::warn --> E[["Krok (x)"]]',
  '  classDef warn fill:#fee',
].join('\n')

describe('flowchart reading', () => {
  it('finds where every node and edge is written', () => {
    const chart = readFlowchart(source)!
    expect(chart.direction).toBe('LR')
    expect([...chart.nodes.keys()]).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(chart.nodes.get('E')!.label!.text).toBe('Krok (x)')
    expect(chart.edges.map(edge => `${edge.from}>${edge.to}@${edge.line}:${edge.label?.text ?? ''}`))
      .toEqual(['A>B@3:', 'B>C@4:ano', 'B>D@4:ano', 'B>A@5:ne', 'D>E@6:'])
    expect(readFlowchart('sequenceDiagram\n  A->>B: x')).toBeUndefined()
  })

  it('maps a drawing id to its line', () => {
    expect(flowLine(source, 'B')).toBe(3)
    expect(flowLine(source, 'L_B_D_0')).toBe(4)
    expect(flowLine('graph TD\n  my_a --> b_c', 'L_my_a_b_c_0')).toBe(2)
    expect(findEdge(readFlowchart(source)!, 'L-B-A-0')?.line).toBe(5)
    expect(flowLine(source, 'nothing')).toBeUndefined()
  })

  it('writes each gesture as one text edit', () => {
    expect(renameNode(source, 'B', 'Platí (vždy)?')!.split('\n')[2]).toBe('  A[Začátek] --> B{"Platí (vždy)?"}')
    expect(renameNode(source, 'D', 'Dál')!.split('\n')[3]).toBe('  B -->|ano| C(Konec) & D[Dál]')
    expect(renameEdge(source, 'A', 'B', 0, 'jde')!.split('\n')[2]).toBe('  A[Začátek] -->|jde| B{Platí?}')
    expect(renameEdge(source, 'B', 'A', 0, 'nikdy')!.split('\n')[4]).toBe('  B -- nikdy --> A')
    expect(connectNodes(source, 'C', 'A').split('\n').at(-1)).toBe('  C --> A')
    expect(addNode(source, 'C', 'Nový')).toMatchObject({ id: 'N6', source: expect.stringMatching(/\n  C --> N6\[Nový\]$/) })
    expect(setDirection(source, 'TD')!.split('\n')[0]).toBe('flowchart TD')
    expect(setDirection('graph\n  A', 'LR')).toBe('graph LR\n  A')
    expect(flowLabel('a "b"')).toBe('"a #quot;b#quot;"')
    expect(flowLabel('a<b')).toBe('"a#lt;b"')
  })

  it('reads Mermaid\'s numbering of parallel edges and keeps edge text a label', () => {
    // Mermaid numbers the edges between two nodes 0, 2, 3 (its counter is their number so far plus one).
    const parallel = 'flowchart LR\n  A --> B\n  A -->|two| B\n  A --> B'
    expect(flowLine(parallel, 'L_A_B_0')).toBe(2)
    expect(flowLine(parallel, 'L_A_B_2')).toBe(3)
    expect(flowLine(parallel, 'L_A_B_3')).toBe(4)
    // Text that would read as an arrow stays the label; an empty name removes the label, and on an edge without one changes nothing.
    expect(renameEdge(source, 'B', 'A', 0, 'a --> b')!.split('\n')[4]).toBe('  B -- "a --#gt; b" --> A')
    expect(renameEdge(source, 'B', 'A', 0, ' ')!.split('\n')[4]).toBe('  B --> A')
    expect(renameEdge(source, 'A', 'B', 0, '')).toBeUndefined()
    // A node in the shape syntax names its label inside and is not renamed; a new node takes an id no line uses.
    expect(renameNode('flowchart LR\n  A@{ shape: rect, label: "Old" } --> B', 'A', 'New')).toBeUndefined()
    expect(addNode('flowchart LR\n  A --> B\n  subgraph N3\n  end', 'A', 'x').id).toBe('N4')
  })

  it('reads trapezoids and statements joined by ; as Mermaid does, so a gesture edits the right text', () => {
    // A shape ends at its nearest closer, not at a later node's: renaming A keeps the edge and B.
    expect(renameNode('flowchart LR\n  A[/in\\] --> B[/out/]', 'A', 'x')).toBe('flowchart LR\n  A[/x\\] --> B[/out/]')
    // Mermaid numbers the second edge of the first statement L_A_B_2: it is on line 2, not line 3.
    expect(flowLine('flowchart LR\n  A --> B; A --> B\n  A --> B', 'L_A_B_2')).toBe(2)
    // A name starting with a slash is quoted, or Mermaid would read a trapezoid.
    expect(flowLabel('/api')).toBe('"/api"')
    // Groups joined by & make every pair an edge: past Mermaid's limit the chart is none, not millions of edges (4900 × 4900 here).
    const group = Array.from({ length: 4900 }, (_, i) => `n${i}`).join(' & ')
    expect(readFlowchart(`flowchart LR\n  ${group} --> ${group}`)).toBeUndefined()
    // A text arrow never closed after a long run of spaces reads in linear time (it was cubic: 12 s at 5000 spaces), and a label
    // with spaces inside still reads.
    expect(readFlowchart(`flowchart LR\n  A -- ${' '.repeat(19_000)}x -- ${' '.repeat(100)}`)).toBeDefined()
    expect(readFlowchart('flowchart LR\n  A -- ja ne --> B')!.edges[0]!.label?.text).toBe('ja ne')
  })

  it('draws a node in another shape and removes a node with its edges and the lines that name it', () => {
    const chart = readFlowchart(source)!
    expect(['A', 'B', 'C', 'D', 'E'].map(id => nodeShape(chart.nodes.get(id)!))).toEqual(['rect', 'diamond', 'round', 'rect', 'subroutine'])
    expect(reshapeNode(source, 'B', 'circle')!.split('\n')[2]).toBe('  A[Začátek] --> B((Platí?))')
    // A quoted label keeps its quotes; a label that would end the new brackets is quoted; a bare node gets its id as the label.
    expect(reshapeNode(source, 'E', 'round')!.split('\n')[5]).toBe('  D:::warn --> E("Krok (x)")')
    expect(reshapeNode('flowchart LR\n  A[a)b] --> B', 'A', 'round')).toBe('flowchart LR\n  A("a)b") --> B')
    expect(reshapeNode('flowchart LR\n  A --> B', 'B', 'stadium')).toBe('flowchart LR\n  A --> B([B])')
    expect(reshapeNode('flowchart LR\n  A@{ shape: rect } --> B', 'A', 'circle')).toBeUndefined()
    const styled = 'flowchart LR\n  A[Start] --> B --> C\n  B --> D\n  style B fill:#fee\n  class A,B warn\n  click B href "#x"\n  linkStyle 2 stroke:red'
    expect(removeNode(styled, 'B')).toBe('flowchart LR\n  A[Start]\n  C\n  D\n  class A warn')
    // A node in a group is left to the source; statements joined by `;` lose the ones that name only the node.
    expect(removeNode(source, 'C')).toBeUndefined()
    expect(removeNode('flowchart LR\n  A --> B; B --> C', 'B')).toBe('flowchart LR\n  A\n  C')
    expect(removeNode('flowchart LR\n  X --> Y; A --> B', 'A')).toBe('flowchart LR\n  X --> Y\n  B')
    // Mermaid draws a node as its last definition: that one changes.
    expect(reshapeNode('flowchart LR\n  A[One] --> B\n  A(Two)', 'A', 'circle')).toBe('flowchart LR\n  A[One] --> B\n  A((Two))')
    // An edge with its own id is read (the numbers in linkStyle stay right), found by that id and keeps it.
    const named = 'flowchart LR\n  A e1@--> B\n  C --> D\n  linkStyle 0 stroke:red'
    expect(findEdge(readFlowchart(named)!, 'e1')).toMatchObject({ from: 'A', to: 'B', edgeId: 'e1' })
    expect(removeEdge(named, 'C', 'D', 0)).toBe('flowchart LR\n  A e1@--> B\n  C\n  D\n  linkStyle 0 stroke:red')
    expect(restyleEdge(named, 'A', 'B', 0, { line: 'thick' })!.split('\n')[1]).toBe('  A e1@==> B')
  })

  it('draws an edge another way, removes it and adds a node before another, each as one text edit', () => {
    expect(['-->', '-.-', '<==>', '----->', '~~~', '--o'].map(edgeStyle)).toEqual([{ line: 'solid', head: 'arrow' }, { line: 'dotted', head: 'none' },
      { line: 'thick', head: 'both' }, { line: 'solid', head: 'arrow' }, { line: undefined, head: 'none' }, { line: 'solid', head: undefined }])
    // The text form becomes the pipe form; the link of `C & D` changes for both pairs.
    expect(restyleEdge(source, 'B', 'A', 0, { line: 'dotted' })!.split('\n')[4]).toBe('  B -.->|ne| A')
    expect(restyleEdge(source, 'B', 'D', 0, { head: 'both', line: 'thick' })!.split('\n')[3]).toBe('  B <==>|ano| C(Konec) & D')
    expect(restyleEdge(source, 'B', 'C', 0, { label: '' })!.split('\n')[3]).toBe('  B --> C(Konec) & D')
    // A label left as it is stays a Markdown string; ends of their own (a circle, a cross) stay when only the line changes.
    expect(restyleEdge('flowchart LR\n  A -- "`**Ano**`" --> B', 'A', 'B', 0, { line: 'dotted' })).toBe('flowchart LR\n  A -.->|"`**Ano**`"| B')
    expect(restyleEdge('flowchart LR\n  A --o B', 'A', 'B', 0, { line: 'dotted' })).toBe('flowchart LR\n  A -.-o B')
    expect(restyleEdge('flowchart LR\n  A x--x B', 'A', 'B', 0, { line: 'thick' })).toBe('flowchart LR\n  A x==x B')
    expect(restyleEdge('flowchart LR\n  A <--> B', 'A', 'B', 0, { head: 'none' })).toBe('flowchart LR\n  A --- B')
    // A longer link (one rank more for each extra dash, dot or equals sign) keeps its length in every form.
    expect(restyleEdge('flowchart LR\n  A ---> B', 'A', 'B', 0, { line: 'dotted' })).toBe('flowchart LR\n  A -..-> B')
    expect(restyleEdge('flowchart LR\n  A -...-> B', 'A', 'B', 0, { line: 'thick' })).toBe('flowchart LR\n  A ====> B')
    expect(restyleEdge('flowchart LR\n  A ----> B', 'A', 'B', 0, { head: 'none' })).toBe('flowchart LR\n  A ----- B')
    expect(restyleEdge('flowchart LR\n  A ==== B', 'A', 'B', 0, { head: 'both' })).toBe('flowchart LR\n  A <===> B')
    expect(restyleEdge('flowchart LR\n  A -- a ---> B', 'A', 'B', 0, { label: 'b' })).toBe('flowchart LR\n  A --->|b| B')
    expect(restyleEdge('flowchart LR\n  A -- a ---> B', 'A', 'B', 0, { label: '' })).toBe('flowchart LR\n  A ---> B')
    expect(restyleEdge('flowchart LR\n  A == a ===> B', 'A', 'B', 0, { line: 'solid' })).toBe('flowchart LR\n  A --->|a| B')
    // A chain splits where the link was; a node drawn elsewhere does not stay behind alone; a shared link is left to the source.
    const chain = 'flowchart LR\n  A[Start] --> B --> C\n  C --> D'
    expect(removeEdge(chain, 'A', 'B', 0)).toBe('flowchart LR\n  A[Start]\n  B --> C\n  C --> D')
    expect(removeEdge(chain, 'B', 'C', 0)).toBe('flowchart LR\n  A[Start] --> B\n  C --> D')
    expect(removeEdge('flowchart LR\n  A --> B', 'A', 'B', 0)).toBe('flowchart LR\n  A\n  B')
    expect(removeEdge(source, 'B', 'C', 0)).toBeUndefined()
    expect(addNode(source, 'C', 'Před', true).source.split('\n').at(-1)).toBe('  N6[Před] --> C')
    // An edge's number in `linkStyle` follows the removal.
    expect(removeEdge('flowchart LR\n  A --> B\n  B --> C\n  C --> D\n  linkStyle 0,2 stroke:red\n  linkStyle 1 stroke:blue', 'B', 'C', 0))
      .toBe('flowchart LR\n  A --> B\n  C --> D\n  linkStyle 0,1 stroke:red')
    // A text `-` is found after its opener, not in it.
    expect(readFlowchart('flowchart LR\n  A -- - --> B')!.edges[0]!.label).toMatchObject({ start: 7, text: '-' })
  })
})
