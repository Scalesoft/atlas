// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { createMarkdownEditorController, type MarkdownRichValue } from '../core'
import { editorForController } from '../core/internal'

const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); document.body.replaceChildren() })
function mount(...content: JSONContent[]) {
  const controller = createMarkdownEditorController({ profile: 'rich', source: { kind: 'local', value: { format: 'atlas-rich', version: 1, document: { type: 'doc', content } } as MarkdownRichValue } })
  cleanups.push(() => controller.destroy())
  const host = document.createElement('div')
  document.body.append(host)
  controller.attachView(host, { ariaLabel: 'Copy' })
  return editorForController(controller)!
}
const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const li = (...content: JSONContent[]) => ({ type: 'listItem', content }), ul = (...content: JSONContent[]) => ({ type: 'bulletList', content })
const row = (...cells: string[]) => ({ type: 'tableRow', content: cells.map(text => ({ type: 'tableCell', content: [p(text)] })) })
const copied = (editor: ReturnType<typeof mount>) => editor.view.serializeForClipboard(editor.state.selection.content()).text

describe('the plain text of a copy', () => {
  it('writes lists with their markers, a table as a grid and blocks one blank line apart', () => {
    const editor = mount(p('2 * 3_a'), ul(li(p('a'), { type: 'orderedList', attrs: { start: 3 }, content: [li(p('x')), li(p('y'))] }), li(p('b'))),
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('hotovo')] }, { type: 'taskItem', content: [p('zbývá')] }] },
      { type: 'table', content: [row('A', 'B'), row('1', '2')] }, { type: 'codeBlock', content: [{ type: 'text', text: 'x\n\n  y' }] }, p('konec'))
    editor.commands.selectAll()
    expect(copied(editor)).toBe('2 * 3_a\n\n- a\n  3. x\n  4. y\n- b\n\n- [x] hotovo\n- [ ] zbývá\n\nA\tB\n1\t2\n\nx\n\n  y\n\nkonec')
  })

  it('writes part of one line alone and several items as items', () => {
    const editor = mount(ul(li(p('první')), li(p('druhý')), li(p('třetí'))))
    const select = (from: string, to: string) => {
      const at: Record<string, number> = {}
      editor.state.doc.descendants((node, pos) => { if (node.isText) at[node.text!] = pos })
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at[from]! + 2, at[to]! + 4)))
    }
    select('druhý', 'druhý')
    expect(copied(editor)).toBe('uh')
    select('první', 'druhý')
    expect(copied(editor)).toBe('- vní\n- druh')
  })

  it.each([
    [1, 'cc', 'dd', '3. cc\n   1. xx\n   2. yy\n4. dd'], [5, 'cc', 'dd', '7. cc\n   1. xx\n   2. yy\n8. dd'], [1, 'yy', 'dd', '3. 2. yy\n4. dd'], [1, 'xx', 'yy', '1. xx\n2. yy'],
  ])(
    'keeps the numbers of the copied items (from %i, %s to %s)', (start, from, to, text) => {
      const ol = (attrs: JSONContent['attrs'], ...content: JSONContent[]) => ({ type: 'orderedList', attrs, content })
      const editor = mount(ol({ start }, li(p('aa')), li(p('bb')), li(p('cc'), ol({}, li(p('xx')), li(p('yy')))), li(p('dd'))))
      const at: Record<string, number> = {}
      editor.state.doc.descendants((node, pos) => { if (node.isText) at[node.text!] = pos })
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at[from]!, at[to]! + 2)))
      expect(copied(editor)).toBe(text)
    })
})
