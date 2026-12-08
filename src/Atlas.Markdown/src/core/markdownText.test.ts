// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createMarkdownEditorController, type MarkdownRichValue } from '.'
import { createMathPlugin } from '../plugins/math'

function markdownOf(text: string): string {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } as MarkdownRichValue['document']
  const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createMathPlugin()], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'math', version: 1 }], document: doc } } })
  try { controller.attachView(document.createElement('div'), { ariaLabel: 'Editor' }); return controller.getProjection().markdown } finally { controller.destroy() }
}

describe('dialect escapes', () => {
  it('keeps the == of an address and escapes its other openers', () => {
    // A $ ending a word opens math only before what is not a space, in an address too; EditorMarkdownWriter writes the same.
    expect(markdownOf('https://example.test/?a==b$c x==y $ www.a==b$')).toBe('https://example.test/?a==b\\$c x\\==y $ www.a==b\\$')
  })

  it('escapes many == in one word in linear time', () => {
    // A lookbehind for the address rescanned the word for every == (14 s for 300 KB).
    const started = performance.now()
    expect(markdownOf('a=='.repeat(100_000))).toBe('a\\=='.repeat(100_000))
    expect(performance.now() - started).toBeLessThan(5_000)
  })
})
