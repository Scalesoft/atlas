// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import mermaid from 'mermaid'
import { cleanPaste, describeParseError, originalLine, secondDiagramLine, twoDiagramsProblem, unsafeProblem, withoutFetches } from './problems'

const parses = (text: string) => mermaid.parse(text).then(() => true, () => false)
const failure = async (source: string) => { try { await mermaid.parse(source) } catch (cause) { return cause } throw new Error('parsed') }

describe('diagram source problems', () => {
  it('finds the second diagram of the owner\'s pasted-twice source and keeps only the first', async () => {
    const first = 'flowchart LR\n  A --> B\n  class D,F,M done'
    const source = `${first}\nDiagram (Mermaid):\nflowchart LR\n  A --> B`
    expect(secondDiagramLine(source)).toBe(4)
    expect(await twoDiagramsProblem(source, parses)).toMatchObject({ line: 4, fix: { source: first } })
    // The caption a copied block carried above its „Diagram (Mermaid):“ goes with the second diagram: Mermaid reads the first one
    // without that line and not with it. A last statement Mermaid reads stays.
    expect(await twoDiagramsProblem(`${first}\nPostup objednávky\nDiagram (Mermaid):\nflowchart LR\n  A --> B`, parses)).toMatchObject({ line: 5, fix: { source: first } })
    expect(await twoDiagramsProblem(`${first}\n\nPostup objednávky\nDiagram (Mermaid):\nflowchart LR\n  A --> B`, parses)).toMatchObject({ fix: { source: first } })
    // A statement after a blank line that Mermaid reads with the first diagram is no caption.
    expect(await twoDiagramsProblem(`${first}\n\n  classDef done fill:#9f9\nDiagram (Mermaid):\nflowchart LR\n  A --> B`, parses)).toMatchObject({ fix: { source: `${first}\n\n  classDef done fill:#9f9` } })
    expect(await twoDiagramsProblem(`${first}\n  B --> C\nDiagram (Mermaid):\nflowchart LR\n  A --> B`, parses)).toMatchObject({ fix: { source: `${first}\n  B --> C` } })
    // A second header is no copy: nothing above it is a caption.
    expect(await twoDiagramsProblem('flowchart LR\n  A --> B\nPostup objednávky\nsequenceDiagram\n  A->>B: x', parses))
      .toMatchObject({ line: 4, fix: { source: 'flowchart LR\n  A --> B\nPostup objednávky' } })
    expect(secondDiagramLine('flowchart LR\n  A --> B\nsequenceDiagram\n  A->>B: x')).toBe(3)
    // A node named like a diagram type is no second diagram.
    expect(secondDiagramLine('flowchart LR\n  pie --> graph\n  block')).toBeUndefined()
    expect(secondDiagramLine('%% note\nflowchart LR\n  A --> B')).toBeUndefined()
  })

  it('takes out a copy of the diagram pasted into its own source, also in the middle of a line', async () => {
    // The owner's page: the copied block landed before the last ` dev`, its „Diagram (Mermaid):“ glued to the line.
    const original = 'flowchart LR\n  D["develop"] --> F["feature/"]\n  classDef dev fill:#ede9fe\n  class D,F dev'
    const glued = `flowchart LR\n  D["develop"] --> F["feature/"]\n  classDef dev fill:#ede9fe\n  class D,FDiagram (Mermaid):\n${original} dev`
    expect(secondDiagramLine(glued)).toBe(4)
    expect(await twoDiagramsProblem(glued, parses)).toMatchObject({ line: 4, fix: { source: original } })
    // Pasted at the start of a line, the marker has a line of its own; the rest of that line follows the copy.
    const atLineStart = `flowchart LR\n  A --> B\nDiagram (Mermaid):\nflowchart LR\n  A --> B\n  B --> C  B --> C`
    expect(await twoDiagramsProblem(atLineStart, parses)).toMatchObject({ line: 3, fix: { source: 'flowchart LR\n  A --> B\n  B --> C' } })
  })

  it('strips what a copied block carries and replaces a source that already is a diagram', () => {
    expect(cleanPaste('Postup\nDiagram (Mermaid):\nflowchart LR\n  A --> B', 'flowchart TD\n  X')).toEqual({ text: 'flowchart LR\n  A --> B', replace: true })
    expect(cleanPaste('```mermaid\nsequenceDiagram\n  A->>B: x\n```', '')).toEqual({ text: 'sequenceDiagram\n  A->>B: x', replace: false })
    expect(cleanPaste('  C --> D', 'flowchart LR\n  A --> B')).toEqual({ text: '  C --> D', replace: false })
    expect(cleanPaste('flowchart LR\n  A --> B', 'flowchart LR\n  A --> B')).toMatchObject({ replace: true })
    // A header alone is an edit of the first line, not a new diagram.
    expect(cleanPaste('flowchart TD', 'flowchart LR\n  A --> B')).toMatchObject({ replace: false })
    // The same copied block pasted twice, with or without its caption: one copy.
    expect(cleanPaste('Diagram (Mermaid):\nflowchart LR\n  A --> B\nDiagram (Mermaid):\nflowchart LR\n  A --> B', '').text).toBe('flowchart LR\n  A --> B')
    expect(cleanPaste('Tok\nDiagram (Mermaid):\nflowchart LR\n  A --> B\nTok\nDiagram (Mermaid):\nflowchart LR\n  A --> B', '').text).toBe('flowchart LR\n  A --> B')
    // A long paste opening a fence it never closes reads in linear time (a regex over it was quadratic: 30 s for 200 KB).
    expect(cleanPaste(`\`\`\`mermaid\n${'\n'.repeat(200_000)}`, '').text.length).toBeGreaterThan(0)
  })

  it('says in Czech where the parser stopped and offers quotes for a bracket in a label', async () => {
    const source = '%% comment\nflowchart LR\n  A[Start] --> B[Text (x)]'
    const problem = describeParseError(await failure(source), source)
    expect(problem.line).toBe(3)
    expect(problem.message).toContain('„(“')
    expect(problem.fix?.source).toBe('%% comment\nflowchart LR\n  A[Start] --> B["Text (x)"]')
    expect(describeParseError(await failure('flowchart LR\n A --> B\n C -->\n'), 'flowchart LR\n A --> B\n C -->\n')).toMatchObject({ line: 3 })
    expect(describeParseError(await failure('foo\n a'), 'foo\n a').line).toBe(1)
    expect(describeParseError(await failure('gitGraph\n commit\n  brunch x'), 'gitGraph\n commit\n  brunch x')).toMatchObject({ line: 3, message: expect.stringContaining('„brunch“') })
    // A bracket left open at the end (a label being typed): the parser names the end with a number; still a Czech sentence at the line.
    const typing = 'flowchart LR\n  A --> B[Tex'
    expect(describeParseError(await failure(typing), typing)).toMatchObject({ line: 2, message: expect.stringContaining('Zdroj končí uprostřed zápisu') })
    // Mermaid's own limit on lines has no line of its own: the sentence says the diagram is too large.
    expect(describeParseError(new Error('Edge limit exceeded. 520 edges found, but the limit is 500.'), 'flowchart LR\n  A --> B').message).toContain('500 čar')
  })

  it('maps a line of the comment-free text Mermaid parses back to the source', () => {
    expect(originalLine('\n%% a\n  %% b\nflowchart LR\n%% c\n  A', 2)).toBe(6)
    expect(originalLine('flowchart LR\n  A', 2)).toBe(2)
  })

  it('points at the line of text the node refuses', () => {
    expect(unsafeProblem('flowchart LR\n  A[x<y] --> B')).toMatchObject({ line: 2 })
    expect(unsafeProblem('flowchart LR\n  A --> B')).toBeUndefined()
  })

  it('renders without what Mermaid would fetch while it draws, line for line', () => {
    const source = 'flowchart TD\n  A@{ img: "https://evil.example.test/t.png", label: "x" }\n  classDef k fill:url(https://evil.example.test/p.png),stroke:url(#m)'
    const drawable = withoutFetches(source)
    expect(drawable).not.toContain('evil.example.test')
    expect(drawable).toContain('url(#m)')
    expect(drawable.split('\n')).toHaveLength(3)
    // Other spellings: a quoted or escaped key, a CSS escape on a style line, image-set.
    for (const sneaky of ['  A@{ "img": "https://evil.example.test/q.png" }', '  A@{ "\\x69mg": "https://evil.example.test/x.png" }',
      '  style A fill:u\\72l(//evil.example.test/e)', "  classDef c background:-webkit-image-set('https://evil.example.test/s' 1x)",
      '  A@{\n    img: "https://evil.example.test/m.png" }', '  A@{ label: "}", img: "https://evil.example.test/b.png" }',
      '  S1 --> S2; style S1 background:u\\72l(//evil.example.test/c.png)']) {
      const drawable = withoutFetches(`flowchart LR\n${sneaky}`)
      expect(drawable).not.toContain('evil.example.test')
      expect(drawable.split('\n')).toHaveLength(`flowchart LR\n${sneaky}`.split('\n').length)
    }
    // A label with a backslash that spells no fetch keeps it.
    expect(withoutFetches('flowchart LR\n  A["C:\\temp"]')).toBe('flowchart LR\n  A["C:\\temp"]')
  })

  it('reads unclosed shape data and an unclosed bracketed label in linear time', () => {
    // Both were regexes retried from every opener: 126 ms for 18 KB of `@{` at every reader's paint, 93 s for a 20 000-character
    // line of `a[(` under a parse error.
    const started = performance.now()
    expect(withoutFetches(`flowchart LR\n${'@{'.repeat(100_000)}img`)).toHaveLength(200_016)
    const unclosed = 'a[('.repeat(7_000)
    const error = Object.assign(new Error('Parse error'), { hash: { token: 'PS', text: '(', loc: { first_line: 1, last_line: 1 } } })
    expect(describeParseError(error, unclosed)).toMatchObject({ line: 1, fix: undefined })
    expect(performance.now() - started).toBeLessThan(2_000)
    // Shape data still ends at its first `}` outside a quote, after a `@{` that never closes.
    expect(withoutFetches(`flowchart LR\n  A@{ 'x\n  B@{ img: "https://evil.example.test/i.png", label: "}" }`)).toBe(`flowchart LR\n  A@{ 'x\n  B`)
  })
})
