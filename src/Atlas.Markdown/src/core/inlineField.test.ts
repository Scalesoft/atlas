// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Editor } from '@tiptap/core'
import type {} from '@tiptap/starter-kit'
import { createInlineMarkdownField, plainInlineMarkdown, renderInlineMarkdown, type InlineMarkdownField } from './index'

const fields: InlineMarkdownField[] = []
afterEach(() => { fields.splice(0).forEach(field => field.destroy()); document.body.replaceChildren() })

function field(value: string, options: Partial<Parameters<typeof createInlineMarkdownField>[1]> = {}) {
  const host = document.createElement('div'); document.body.append(host)
  const onInput = vi.fn(), onContinue = vi.fn()
  const created = createInlineMarkdownField(host, { value, label: 'Název', onInput, onContinue, ...options })
  fields.push(created)
  const editable = host.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')!
  return { created, host, editable, editor: editable.editor!, onInput, onContinue }
}
const keyCodes: Record<string, number> = { Enter: 13, ArrowDown: 40 }
const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, keyCode: keyCodes[key], bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}
/** Text input as the browser reports it to ProseMirror: each piece through the input rules, else inserted as it is. */
function type(editor: Editor, text: string) {
  const view = editor.view
  for (const character of Array.from(text)) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(character, from, to)
    if (!view.someProp('handleTextInput', handle => handle(view, from, to, character, insert))) view.dispatch(insert())
  }
}

describe('the inline Markdown field (one line of an object: a title, a caption)', () => {
  it('shows the line formatted and names itself; its value is the Markdown', () => {
    const { editable, created, editor, onInput } = field('Tok **dat** a `kód`')
    expect(editable.getAttribute('aria-label')).toBe('Název')
    expect(editable.querySelector('strong')?.textContent).toBe('dat')
    expect(editable.querySelector('code')?.textContent).toBe('kód')
    expect(created.value).toBe('Tok **dat** a `kód`')
    editor.chain().setTextSelection({ from: 1, to: 4 }).toggleItalic().run()
    expect(onInput).toHaveBeenLastCalledWith('*Tok* **dat** a `kód`')
    expect(created.value).toBe('*Tok* **dat** a `kód`')
  })

  it('types ** and ` as marks, but never a block: „1. “, „- “, „# “ and „> “ stay the text of the line', () => {
    const { editor, created } = field('')
    type(editor, '1. Úvod a **tučně**')
    expect(editor.getJSON().content).toHaveLength(1)
    expect(editor.getJSON().content![0]!.type).toBe('paragraph')
    expect(created.value).toMatch(/^1\\?\. Úvod a \*\*tučně\*\*$/)
    for (const start of ['- ', '# ', '> ', '```js ', '---']) {
      editor.commands.clearContent()
      type(editor, `${start}x`)
      expect(editor.getJSON().content).toHaveLength(1)
      expect(editor.getJSON().content![0]!.type).toBe('paragraph')
      // The page's typography still applies (-- is a dash); only no block is made.
      expect(editor.getText()).toBe(start === '---' ? '—-x' : `${start}x`)
    }
  })

  it('hands the caret on with Enter or Down at its end, and takes no line break', () => {
    const { editable, editor, onContinue, created } = field('Návod')
    expect(press(editable, 'Enter').defaultPrevented).toBe(true)
    expect(onContinue).toHaveBeenCalledTimes(1)
    editor.commands.setTextSelection(2)
    press(editable, 'ArrowDown')
    expect(onContinue).toHaveBeenCalledTimes(1)
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    press(editable, 'ArrowDown')
    expect(onContinue).toHaveBeenCalledTimes(2)
    press(editable, 'Enter', { shiftKey: true })
    press(editable, 'Enter', { ctrlKey: true })
    expect(editor.getJSON().content).toHaveLength(1)
    expect(JSON.stringify(editor.getJSON())).not.toContain('hardBreak')
    expect(created.value).toBe('Návod')
  })

  it('takes its Enter inside an editor whose own popup is open (a block toolbar of the component it names)', () => {
    const outer = document.createElement('div'); outer.setAttribute('data-md-overlay-owner', 'outer-editor'); document.body.append(outer)
    const toolbar = document.createElement('div'); toolbar.setAttribute('data-md-overlay-for', 'outer-editor'); document.body.append(toolbar)
    const onContinue = vi.fn()
    const created = createInlineMarkdownField(outer, { value: 'Tržby', label: 'Název', onContinue }); fields.push(created)
    press(created.element.querySelector<HTMLElement>('.ProseMirror')!, 'Enter')
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('reports no change nobody made: an untouched line keeps its own spelling, whatever the editor would write for it', () => {
    for (const stored of ['1. Úvod', 'Q1 [draft]', 'a < b', '__b__', 'x  y']) {
      const { created, editor, editable, onInput } = field(stored)
      editable.focus(); editor.commands.setTextSelection(2); editor.commands.setTextSelection(1)
      expect(onInput).not.toHaveBeenCalled()
      expect(created.value).toBe(stored)
    }
  })

  it('keeps what is typed at the start of the line, and makes no block of a shortcut or a paste', () => {
    const { editor, created } = field('')
    type(editor, '1) a')
    expect(editor.getText()).toBe('1) a')
    expect(plainInlineMarkdown(created.value)).toBe('1) a')
    editor.commands.setCodeBlock()
    editor.commands.insertContentAt(editor.state.doc.content.size, [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'druhý' }] }])
    expect(editor.getJSON().content).toHaveLength(1)
    expect(editor.getJSON().content![0]!.type).toBe('paragraph')
    expect(plainInlineMarkdown(created.value)).toBe('1) a druhý')
  })

  it('leaves a modified Enter to whoever listens around it (a form confirms on Ctrl+Enter), writing no break', () => {
    const { editable, host, editor, onContinue } = field('Tržby')
    const heard = vi.fn()
    host.addEventListener('keydown', heard)
    press(editable, 'Enter', { ctrlKey: true })
    expect(heard).toHaveBeenCalledOnce()
    expect(onContinue).not.toHaveBeenCalled()
    expect(JSON.stringify(editor.getJSON())).not.toContain('hardBreak')
  })

  it('lets its host take Enter first (a dialog closes on it): then the caret is not handed on', () => {
    const onKeydown = vi.fn((event: KeyboardEvent) => event.preventDefault())
    const { editable, onContinue } = field('Návod', { onKeydown })
    press(editable, 'Enter')
    expect(onKeydown).toHaveBeenCalledOnce()
    expect(onContinue).not.toHaveBeenCalled()
  })

  it('keeps its maxLength, takes a value from outside without reporting it, and reads only when read-only', () => {
    const { editor, created, onInput, editable } = field('Plán', { maxLength: 6 })
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent('ek').run()
    expect(created.value).toBe('Plánek')
    editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent(' dlouhý').run()
    expect(created.value).toBe('Plánek')
    expect(editable.textContent).toBe('Plánek')
    onInput.mockClear()
    created.value = 'Jiný **název**'
    expect(editable.querySelector('strong')?.textContent).toBe('název')
    expect(onInput).not.toHaveBeenCalled()
    created.readOnly = true
    expect(editable.getAttribute('contenteditable')).toBe('false')
  })

  it('projects and draws a line without an editor: plain text for aria and alt, inline elements for reading', () => {
    expect(plainInlineMarkdown('Tok **dat** a `kód` \\*hvězda\\* [odkaz](https://example.test) A -&gt; B')).toBe('Tok dat a kód *hvězda* odkaz A -> B')
    expect(plainInlineMarkdown('1. Úvod')).toBe('1. Úvod')
    expect(plainInlineMarkdown('Viz <https://example.test/a> a <mailto:a@example.test>')).toBe('Viz https://example.test/a a mailto:a@example.test')
    const { editor } = field('')
    const target = document.createElement('span')
    renderInlineMarkdown(target, 'Tok **dat** a `kód` <img src=x onerror=alert(1)> [odkaz](javascript:alert(1))', editor)
    expect(target.querySelector('strong')?.textContent).toBe('dat')
    expect(target.querySelector('code')?.textContent).toBe('kód')
    expect(target.querySelector('img, a, script')).toBeNull()
    expect(target.textContent).toContain('odkaz')
    // Without an editor to read it, its plain text.
    renderInlineMarkdown(target, 'Tok **dat**')
    expect(target.textContent).toBe('Tok dat')
  })
})
