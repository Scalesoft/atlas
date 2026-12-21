// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { Editor, JSONContent } from '@tiptap/core'
import { AllSelection } from '@tiptap/pm/state'
import { createMarkdownEditorController, type MarkdownRichValue } from '../core'
import { editorForController } from '../core/internal'

const cleanups: (() => void)[] = []
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); document.body.replaceChildren() })
function mount(...content: JSONContent[]) {
  const controller = createMarkdownEditorController({ profile: 'rich', source: { kind: 'local', value: { format: 'atlas-rich', version: 1, document: { type: 'doc', content } } as MarkdownRichValue } })
  cleanups.push(() => controller.destroy())
  const host = document.createElement('div')
  document.body.append(host)
  controller.attachView(host, { ariaLabel: 'Turns' })
  return editorForController(controller)!
}
const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const li = (...content: JSONContent[]) => ({ type: 'listItem', content }), ul = (...content: JSONContent[]) => ({ type: 'bulletList', content })
const nested = ul(li(p('a'), ul(li(p('a1')), li(p('a2')))), li(p('b')))
const table = { type: 'table', content: [{ type: 'tableRow', content: ['1', '2'].map(text => ({ type: 'tableCell', content: [p(text)] })) }] }
const mixed = [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H' }] }, p('p1'), ul(li(p('x'))), table, p('p2')]
const TABLE = 'table[tableRow[tableCell[1]|tableCell[2]]]'
/** The blocks, a paragraph as its text, without the empty line the editor keeps last. */
const blocks = (editor: Editor) => {
  const outline = (node: JSONContent): string => node.type === 'text' ? node.text! : node.type === 'paragraph' ? node.content?.map(outline).join('') ?? ''
    : `${node.type}${node.type === 'orderedList' && node.attrs!.start !== 1 ? node.attrs!.start : ''}[${node.content?.map(outline).join('|') ?? ''}]`
  const all = editor.getJSON().content!.map(outline)
  return all.at(-1) === '' ? all.slice(0, -1) : all
}
const at = (editor: Editor, text: string) => {
  let found = 0
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text === text) found = pos })
  return found
}

describe('a selection turned into code or a list', () => {
  it('joins the selected paragraphs into one code block', () => {
    const editor = mount(p('jedna'), p('dva'), p('tři'), p('mimo'))
    editor.commands.setTextSelection({ from: 2, to: at(editor, 'tři') + 1 })
    editor.commands.toggleCodeBlock()
    expect(blocks(editor)).toEqual(['codeBlock[jedna\ndva\ntři]', 'mimo'])
    editor.commands.undo()
    expect(blocks(editor)).toEqual(['jedna', 'dva', 'tři', 'mimo'])
  })

  it('takes only the selected items of a list into the code', () => {
    const editor = mount({ type: 'orderedList', content: ['a', 'b', 'c', 'd'].map(text => li(p(text))) })
    editor.commands.setTextSelection({ from: at(editor, 'b'), to: at(editor, 'c') + 1 })
    editor.commands.toggleCodeBlock()
    expect(blocks(editor)).toEqual(['orderedList[listItem[a]]', 'codeBlock[2. b\n3. c]', 'orderedList4[listItem[d]]'])
  })

  it('keeps the nesting of a whole list and adds no item', () => {
    const editor = mount(nested)
    editor.commands.selectAll()
    editor.commands.toggleTaskList()
    expect(blocks(editor)).toEqual(['taskList[taskItem[a|taskList[taskItem[a1]|taskItem[a2]]]|taskItem[b]]'])
    expect(editor.state.selection).toBeInstanceOf(AllSelection)
    editor.commands.toggleTaskList()
    expect(blocks(editor)).toEqual(['a', 'a1', 'a2', 'b'])
  })

  it.each([
    ['toggleCodeBlock', undefined, ['codeBlock[H\np1\n- x]', TABLE, 'codeBlock[p2]']],
    ['toggleTaskList', undefined, ['taskList[taskItem[H]|taskItem[p1]|taskItem[x]]', TABLE, 'taskList[taskItem[p2]]']],
    ['toggleHeading', { level: 2 }, ['heading[H]', 'heading[p1]', 'bulletList[listItem[x]]', TABLE, 'heading[p2]']],
  ] as const)('%s over the whole page leaves a table as it is', (command, attributes, expected) => {
    const editor = mount(...mixed)
    editor.commands.selectAll()
    ;(editor.commands[command] as (attributes?: object) => boolean)(attributes)
    expect(blocks(editor)).toEqual(expected)
  })
})

describe('a block key in a list item', () => {
  it.each([
    ['toggleHeading', { level: 2 }, 'heading[a1]'],
    ['toggleCodeBlock', undefined, 'codeBlock[a1]'],
    ['toggleBlockquote', undefined, 'blockquote[a1]'],
    ['setParagraph', undefined, 'a1'],
  ] as const)('%s takes the line out of its list', (command, attributes, expected) => {
    const editor = mount(nested)
    editor.commands.setTextSelection(at(editor, 'a1') + 1)
    ;(editor.commands[command] as (attributes?: object) => boolean)(attributes)
    expect(blocks(editor)).toEqual(['bulletList[listItem[a]]', expected, 'bulletList[listItem[a2]]', 'bulletList[listItem[b]]'].filter(Boolean))
    expect(editor.state.selection.$from.parent.textContent).toBe('a1')
    editor.commands.undo()
    editor.commands.setTextSelection(at(editor, 'a') + 1)
    ;(editor.commands[command] as (attributes?: object) => boolean)(attributes)
    expect(blocks(editor)).toEqual([expected.replace('a1', 'a'), 'bulletList[listItem[a1]|listItem[a2]]', 'bulletList[listItem[b]]'])
    editor.commands.undo()
    expect(blocks(editor)).toEqual(['bulletList[listItem[a|bulletList[listItem[a1]|listItem[a2]]]|listItem[b]]'])
  })
})

