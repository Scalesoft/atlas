// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import type { MarkdownRichValue } from '../core/types'
import { createMarkdownSourceSession, mergeLines, type MarkdownSourceSession } from './session'

const sessions: MarkdownSourceSession[] = []
afterEach(() => { sessions.splice(0).forEach(session => session.destroy()) })
const open = (...content: JSONContent[]) => {
  const session = createMarkdownSourceSession({ value: { format: 'atlas-rich', version: 1, document: { type: 'doc', content } as MarkdownRichValue['document'] } })
  sessions.push(session)
  return session
}
const p = (text: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] })
// Underline has no Markdown syntax: the paragraph becomes a protected block, with a new id in every session.
const underlined = () => p('Podtržený', [{ type: 'underline' }])

describe('mergeLines', () => {
  it('takes the changes of both sides, the same change once, and marks lines both changed differently', () => {
    expect(mergeLines(['a', 'b', 'c', 'd', 'e'], ['a', 'B', 'c', 'd', 'e'], ['a', 'b', 'c', 'D', 'e'])).toEqual({ lines: ['a', 'B', 'c', 'D', 'e'], conflicts: [] })
    expect(mergeLines(['a', 'b'], ['a', 'X', 'b'], ['a', 'X', 'b'])).toEqual({ lines: ['a', 'X', 'b'], conflicts: [] })
    expect(mergeLines(['a', 'b', 'c'], ['a', 'c'], ['a', 'b', 'c', 'd'])).toEqual({ lines: ['a', 'c', 'd'], conflicts: [] })
    expect(mergeLines(['a', 'b', 'c'], ['a', 'M', 'c'], ['a', 'T', 'c'])).toEqual({
      lines: ['a', '<<<<<<< Váš návrh', 'M', '=======', 'T', '>>>>>>> Aktuální verze', 'c'], conflicts: [2],
    })
    // Two different insertions at one place are a conflict too.
    expect(mergeLines(['a'], ['a', 'M'], ['a', 'T']).conflicts).toEqual([2])
  })
})

describe('MarkdownSourceSession.mergeDraft', () => {
  it('merges a draft of an older page into the current one, its protected blocks under the current ids', () => {
    const older = open(p('Úvod'), underlined(), p('Závěr'))
    const draft = older.text.replace('Úvod', 'Úvod upravený')
    const current = open(p('Úvod'), underlined(), p('Závěr od kolegy'))
    expect(current.protectedBlocks[0]!.id).not.toBe(older.protectedBlocks[0]!.id)

    const merged = current.mergeDraft(older.text, draft)
    expect(merged).toEqual({ text: current.text.replace('Úvod', 'Úvod upravený'), diagnostics: [] })
    const applied = current.apply(merged.text)
    expect(applied.ok && JSON.stringify(applied.value.document)).toContain('Úvod upravený')
  })

  it('marks a conflict with an error, and Apply refuses the text until its markers are gone', () => {
    const older = open(p('Úvod'), p('Závěr'))
    const current = open(p('Úvod od kolegy'), p('Závěr'))
    const merged = current.mergeDraft(older.text, older.text.replace('Úvod', 'Úvod můj'))
    expect(merged.text).toBe('<<<<<<< Váš návrh\nÚvod můj\n=======\nÚvod od kolegy\n>>>>>>> Aktuální verze\n\nZávěr\n')
    expect(merged.diagnostics).toEqual([{ line: 1, message: expect.stringContaining('kolize'), severity: 'error' }])

    const refused = current.apply(merged.text)
    expect(refused.ok).toBe(false)
    expect(refused.diagnostics.map(item => item.line)).toEqual([1, 5])
    expect(current.apply('Úvod můj a kolegy\n\nZávěr\n').ok).toBe(true)
  })

  it('applies a page that shows a conflict marker itself (a sample of this feature)', () => {
    const sample = open({ type: 'codeBlock', attrs: { language: 'text' }, content: [{ type: 'text', text: '<<<<<<< Váš návrh\nmůj\n=======\nkolegy\n>>>>>>> Aktuální verze' }] })
    expect(sample.apply(sample.text).ok).toBe(true)
  })
})
