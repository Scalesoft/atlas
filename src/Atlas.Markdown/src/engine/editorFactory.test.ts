// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { CellSelection, TableMap } from '@tiptap/pm/tables'
import { createMarkdownKit } from '../createMarkdownKit'
import { createTiptapEditor } from './editorFactory'

const editors: Editor[] = []
afterEach(() => { editors.splice(0).forEach(editor => editor.destroy()); document.body.replaceChildren() })
function mount(content: object | string = { type: 'doc', content: [{ type: 'horizontalRule' }, { type: 'horizontalRule' }, { type: 'paragraph' }] }) {
  const element = document.createElement('div'); document.body.appendChild(element)
  const editor = createTiptapEditor({ element, extensions: createMarkdownKit({ profile: 'rich' }).extensions, content })
  editors.push(editor)
  return editor
}

// 3.6 perf F5: the hidden selection restyled the whole page at each block selection (Tiptap's `.ProseMirror-hideselection *` rules).
describe('the hidden native selection', () => {
  it('is scoped to the selected blocks, never a rule over every element under the root', () => {
    mount()
    const css = document.querySelector('style[data-tiptap-style]')!.textContent!
    expect(css).not.toMatch(/\.ProseMirror-hideselection\s+\*/)
    expect(css).not.toMatch(/\.ProseMirror-hideselection\s*\{/)
    expect(css).toContain('.ProseMirror-selectednode, .ProseMirror-selectednoderange, .tt-cell-selection) *::selection')
    // A :has() over the table (`.tableWrapper:has(.selectedCell)`) made every DOM change of a page with tables restyle them.
    expect(css).not.toContain(':has(')
    expect(css).toContain('.ProseMirror.md-gap-cursor { caret-color: transparent; }')
    // A second editor reuses the one style tag as it is.
    mount()
    expect(document.querySelectorAll('style[data-tiptap-style]')).toHaveLength(1)
  })

  it('hides the caret only at a gap cursor, not at a block selection', () => {
    const editor = mount()
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
    expect(editor.view.dom.classList.contains('md-gap-cursor')).toBe(false)
    editor.view.dispatch(editor.state.tr.setSelection(new GapCursor(editor.state.doc.resolve(1))))
    expect(editor.view.dom.classList.contains('md-gap-cursor')).toBe(true)
  })

  it('marks the table of a cell selection, whose native selection it hides, and only while it lasts', () => {
    const editor = mount('| One | Two |\n| --- | --- |\n| Alpha | Beta |\n\nAfter')
    const map = TableMap.get(editor.state.doc.firstChild!)
    const table = editor.view.nodeDOM(0) as HTMLElement
    expect(table.classList.contains('tt-cell-selection')).toBe(false)
    editor.view.dispatch(editor.state.tr.setSelection(new CellSelection(editor.state.doc.resolve(map.map[0] + 1), editor.state.doc.resolve(map.map[3] + 1))))
    expect((editor.view.nodeDOM(0) as HTMLElement).classList.contains('tt-cell-selection')).toBe(true)
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atEnd(editor.state.doc)))
    expect((editor.view.nodeDOM(0) as HTMLElement).classList.contains('tt-cell-selection')).toBe(false)
  })
})
