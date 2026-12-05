import { describe, expect, it } from 'vitest'
import { addNode, connectNodes, findEdge, flowLabel, flowLine, readFlowchart, renameEdge, renameNode, setDirection } from './flowchart'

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
    // Text that would read as an arrow stays the label; an empty name changes nothing.
    expect(renameEdge(source, 'B', 'A', 0, 'a --> b')!.split('\n')[4]).toBe('  B -- "a --#gt; b" --> A')
    expect(renameEdge(source, 'B', 'A', 0, ' ')).toBeUndefined()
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
})
