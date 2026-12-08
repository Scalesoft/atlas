import { describe, expect, it } from 'vitest'
import { diagramText, editableText, replaceText } from './textEdits'

const sequence = 'sequenceDiagram\n  autonumber\n  A->>B: Step 1\n  loop Every minute\n    B-->>A: OK\n  end\n  A->>B: OK'

describe('a text edited in the drawing of another kind of diagram', () => {
  it('rewrites a whole label written once, with what would end it as entity codes', () => {
    expect(replaceText(sequence, 'Step 1', 'Fix #12; then: "go" <b>')).toBe(sequence.replace('Step 1', 'Fix #35;12#59; then#58; #quot;go#quot; #lt;b#gt;'))
    expect(replaceText('gantt\n  title Plán\n  section Vývoj\n  Návrh :a1, 2026-01-01, 5d', 'Návrh', 'Analýza'))
      .toBe('gantt\n  title Plán\n  section Vývoj\n  Analýza :a1, 2026-01-01, 5d')
    expect(replaceText('pie title Zdroje\n  "Web" : 60', 'Zdroje', 'Kanály')).toBe('pie title Kanály\n  "Web" : 60')
    expect(replaceText('pie title Zdroje\n  "Web" : 60', 'Web', 'Weby')).toBe('pie title Zdroje\n  "Weby" : 60')
    expect(replaceText('mindmap\n  root((Atlas))\n    Tabule', 'Atlas', 'Wiki')).toBe('mindmap\n  root((Wiki))\n    Tabule')
    expect(diagramText('  a \n b ')).toBe('a b')
  })

  it('leaves to the source a keyword, a number Mermaid counts, a text it composes and a label written twice', () => {
    // `loop` is a keyword, `1` the autonumber, `[Every minute]` how Mermaid draws the loop's text, `OK` two messages.
    for (const text of ['loop', '1', '[Every minute]', 'OK']) expect(editableText(sequence, text)).toBeUndefined()
    expect(editableText('xychart-beta\n  y-axis 0 --> 100\n  bar [10, 20]', '10')).toBeUndefined()
    // A colleague changed the label meanwhile: nothing is written.
    expect(replaceText(sequence.replace('Step 1', 'Krok 1'), 'Step 1', 'Krok 2')).toBeUndefined()
  })
})
