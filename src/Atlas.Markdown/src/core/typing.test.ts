// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { createMarkdownEditorController, type MarkdownRichValue } from '.'
import { editorForController } from './internal'

const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); document.body.replaceChildren() })

const doc = (...content: JSONContent[]): MarkdownRichValue => ({ format: 'atlas-rich', version: 1, document: { type: 'doc', content } } as MarkdownRichValue)
function mount(value = doc({ type: 'paragraph' })) {
  const controller = createMarkdownEditorController({ profile: 'rich', source: { kind: 'local', value } })
  cleanups.push(() => controller.destroy())
  const host = document.createElement('div')
  document.body.append(host)
  controller.attachView(host, { ariaLabel: 'Typing' })
  const editor = editorForController(controller)!
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}
type TestEditor = ReturnType<typeof mount>

/** Characters as the browser sends them, `\n` as the Enter key. */
function type(editor: TestEditor, text: string) {
  const { view } = editor
  for (const char of text) {
    if (char === '\n') { view.someProp('handleKeyDown', handle => handle(view, new KeyboardEvent('keydown', { key: 'Enter' }))); continue }
    const { from, to } = view.state.selection, insert = () => view.state.tr.insertText(char, from, to)
    if (!view.someProp('handleTextInput', handle => handle(view, from, to, char, insert))) view.dispatch(insert())
  }
}
/** Types into an empty page and gives its blocks: a paragraph as its text, any other as `type[…]`. */
const typed = (text: string, value?: MarkdownRichValue) => {
  const editor = mount(value)
  type(editor, text)
  const outline = (node: JSONContent): string => node.type === 'text' ? `${node.marks?.map(mark => `${mark.type}:`).join('') ?? ''}${node.text}`
    : `${node.type === 'paragraph' ? '' : `${node.type}${node.attrs?.start > 1 ? node.attrs!.start : ''}${node.attrs?.checked ? '✓' : ''}`}[${node.content?.map(outline).join('|') ?? ''}]`
  return editor.getJSON().content!.map(outline).filter((block, index, all) => index === 0 || index < all.length - 1 || block !== '[]')
}

describe('typographic replacement', () => {
  it.each([
    'git commit --amend ', '`git commit -- a', 'https://example.test/b--c ', 'npm run test -- --watch ', 'dotnet run --project src -- help ',
    'x^2 a^3 (c) (r) (tm) ', '1/2 1/4 2x2 0x10 ', 'a != b += c << d >> e +/- 1 ', 'main...feature ../.. a ...rest ', 'x->y a<-b ', 'x <- 5 ', 'Řekl "ahoj" a \'nic\' ',
  ])('leaves %j as typed', text => {
    // An address is linked; its characters stay.
    const editor = mount()
    type(editor, text)
    expect(editor.getText()).toBe(text)
  })

  it('writes a dash, an arrow and an ellipsis typed between words', () => {
    expect(typed('ano -- ne -> dál... konec')).toEqual(['[ano — ne → dál… konec]'])
  })

  it('takes the dash of a command written as prose back on Backspace', () => {
    const editor = mount()
    type(editor, 'git checkout -- f')
    expect(editor.getText()).toBe('git checkout — f')
    editor.view.someProp('handleKeyDown', handle => handle(editor.view, new KeyboardEvent('keydown', { key: 'Backspace' })))
    expect(editor.getText()).toBe('git checkout -- f')
  })

  it('starts a new paragraph on Enter after a fraction', () => {
    expect(typed('text 1/2\ndál')).toEqual(['[text 1/2]', '[dál]'])
  })
})

describe('typed Markdown', () => {
  it.each([
    ['- [ ] úkol', ['taskList[taskItem[[úkol]]]']],
    ['- a\n[x] b', ['bulletList[listItem[[a]]]', 'taskList[taskItem✓[[b]]]']],
    ['1) první', ['orderedList[listItem[[první]]]']],
    ['3. třetí', ['orderedList3[listItem[[třetí]]]']],
    ['1. 5. 2026 schůzka', ['[1. 5. 2026 schůzka]']],
    ['30. listopadu byl', ['[30. listopadu byl]']],
    ['1. a\n5. bod', ['orderedList[listItem[[a]]|listItem[[5. bod]]]']],
    ['a * b * c ', ['[a * b * c ]']],
    ['a *b* c', ['[a |italic:b| c]']],
    ['viz [web](https://example.test/a) dál', ['[viz |link:web| dál]']],
    ['viz [stránka](#/pages/1) dál', ['[viz |link:stránka| dál]']],
    ['see arr[0](x) y', ['[see arr[0](x) y]']],
    ['README.md setup.py asp.net ', ['[README.md setup.py asp.net ]']],
    ['www.example.com a@example.com ', ['[link:www.example.com| |link:a@example.com| ]']],
  ])('%j', (text, expected) => {
    expect(typed(text)).toEqual(expected)
  })
})
