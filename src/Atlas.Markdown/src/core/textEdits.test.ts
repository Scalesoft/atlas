import { describe, expect, it } from 'vitest'
import { applyTextEdits, mapTextPosition, mergeTexts, textEdits } from './textEdits'

describe('textEdits', () => {
  it('is one small edit for a keystroke, none for no change', () => {
    expect(textEdits('A --> B', 'A --> B')).toEqual([])
    expect(textEdits('A --> B\nB --> C', 'A --> B\nB --> D')).toEqual([{ from: 14, to: 15, text: 'D' }])
    expect(textEdits('aaa', 'aaaa')).toEqual([{ from: 3, to: 3, text: 'a' }])
    expect(textEdits('abc', '')).toEqual([{ from: 0, to: 3, text: '' }])
  })
  it('keeps the unchanged lines between two changes out of the edits', () => {
    const before = 'flowchart LR\n  A[Start] --> B\n  B --> C\n  C --> D[Konec]\n'
    const after = 'flowchart TD\n  A[Start] --> B\n  B --> C\n  C --> D[Hotovo]\n'
    const edits = textEdits(before, after)
    expect(edits).toEqual([{ from: 10, to: 12, text: 'TD' }, { from: 50, to: 55, text: 'Hotovo' }])
    // The lines in between are not touched: a colleague's characters there stay where they are.
    expect(edits.every(edit => edit.to <= 12 || edit.from >= 40)).toBe(true)
  })
  it('turns a moved line into a removal and an insertion, not a rewrite of the lines it passes', () => {
    const before = 'sequenceDiagram\n  A->>B: one\n  B->>C: two\n  C->>A: three\n'
    const after = 'sequenceDiagram\n  B->>C: two\n  C->>A: three\n  A->>B: one\n'
    const edits = textEdits(before, after)
    expect(applyTextEdits(before, edits)).toBe(after)
    expect(edits.reduce((size, edit) => size + edit.text.length + edit.to - edit.from, 0)).toBeLessThan(30)
  })
  it('rebuilds the text exactly on varied changes', () => {
    const texts = ['', 'a', 'a\n', '\n', 'x\ny\nz', 'x\nY\nz\n', 'line one\nline two\nline three', 'line one\nline 2\nline three\nline four', 'graph LR\n A-->B\n', 'graph LR\n A-->B\n B-->C\n']
    for (const before of texts) for (const after of texts) expect(applyTextEdits(before, textEdits(before, after))).toBe(after)
  })
  it('rebuilds the text exactly on 2000 seeded random edits, each edit ascending and apart', () => {
    let seed = 7
    const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % below }
    const piece = () => ['A', 'B', '-->', ' ', '\n', 'x\n', '  C[Č]', ''][random(8)]!
    const text = (length: number) => Array.from({ length }, piece).join('')
    for (let round = 0; round < 2000; round++) {
      const before = text(random(14)), after = random(3) ? before.slice(0, random(before.length + 1)) + text(random(5)) + before.slice(random(before.length + 1)) : text(random(14))
      const edits = textEdits(before, after)
      expect(applyTextEdits(before, edits)).toBe(after)
      edits.forEach((edit, index) => { expect(edit.from).toBeLessThanOrEqual(edit.to); if (index) expect(edit.from).toBeGreaterThan(edits[index - 1]!.to - 1) })
    }
  })
  it('replaces the middle part as one edit when the lines are too many to compare', () => {
    const before = Array.from({ length: 600 }, (_, index) => `n${index} --> m${index}`).join('\n')
    const after = Array.from({ length: 600 }, (_, index) => `m${index} --> n${index}`).join('\n')
    const edits = textEdits(before, after)
    expect(edits).toHaveLength(1)
    expect(applyTextEdits(before, edits)).toBe(after)
  })
  it('merges two versions of one text that change different places, and none that change the same place', () => {
    const base = 'flowchart LR\n  A --> B\n  B --> C'
    expect(mergeTexts(base, 'flowchart LR\n  A --> B\n  B --> C\n<b', 'flowchart TD\n  A --> B\n  B --> C')).toBe('flowchart TD\n  A --> B\n  B --> C\n<b')
    expect(mergeTexts(base, base, 'flowchart TD\n  A --> B\n  B --> C')).toBe('flowchart TD\n  A --> B\n  B --> C')
    expect(mergeTexts(base, 'flowchart LR\n  A --> X\n  B --> C', 'flowchart LR\n  A --> Y\n  B --> C')).toBeUndefined()
    expect(mergeTexts(base, base + '!', base + '?')).toBeUndefined()
  })
  it('maps a caret through edits: before one it stays, after one it shifts, inside a replaced stretch it goes to its end', () => {
    const edits = textEdits('ab cd ef', 'ab XYZ ef')
    expect([0, 2, 4, 5, 8].map(position => mapTextPosition(position, edits))).toEqual([0, 2, 6, 6, 9])
    expect(mapTextPosition(3, textEdits('abc', 'ab--c'))).toBe(5)
  })
})
