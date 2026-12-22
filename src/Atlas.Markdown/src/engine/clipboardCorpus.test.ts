// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { createMarkdownEditorController, type MarkdownRichValue } from '../core'
import { markdownInputErrorEvent } from '../core/inputErrors'
import { editorForController } from '../core/internal'
import { registerMarkdownFileDropHandler } from '../features/images/fileDrop'
import { inputStrings } from '../ui/strings/input'
import { clipboardSamples, type ClipboardSample } from './fixtures/clipboard'

const cleanups: (() => void)[] = []
// jsdom has no ClipboardEvent; the real ProseMirror clipboard path stays.
beforeEach(() => vi.stubGlobal('ClipboardEvent', class extends Event { readonly clipboardData = null }))
afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); document.body.replaceChildren(); vi.unstubAllGlobals() })

const paragraph = (text?: string): JSONContent => ({ type: 'paragraph', ...text ? { content: [{ type: 'text', text }] } : {} })
function mount(content: JSONContent[] = [paragraph()]) {
  const upload = vi.fn(async (file: File) => ({ url: 'https://example.test/pasted.png', alt: file.name }))
  const controller = createMarkdownEditorController({ profile: 'rich', source: { kind: 'local', value: { format: 'atlas-rich', version: 1, document: { type: 'doc', content } } as MarkdownRichValue }, imageUpload: upload })
  cleanups.push(() => controller.destroy())
  const host = document.createElement('div')
  document.body.append(host)
  controller.attachView(host, { ariaLabel: 'Clipboard' })
  const messages: string[] = []
  host.addEventListener(markdownInputErrorEvent, event => messages.push((event as CustomEvent<{ message: string }>).detail.message))
  return { editor: editorForController(controller)!, upload, messages }
}
type TestEditor = ReturnType<typeof mount>['editor']

function paste(editor: TestEditor, sample: ClipboardSample & { files?: File[] }) {
  const files = sample.files ?? (sample.png ? [new File(['png'], 'image.png', { type: 'image/png' })] : [])
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: {
    getData: (type: string) => type === 'text/plain' ? sample.text : type === 'text/html' ? sample.html ?? '' : '',
    types: ['text/plain', ...sample.html ? ['text/html'] : [], ...files.length ? ['Files'] : []], files,
    items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
  } })
  editor.view.dom.dispatchEvent(event)
}

const shown = new Set(['checked', 'start', 'colspan', 'rowspan', 'colwidth', 'href', 'level', 'textAlign', 'src'])
/** A document in one line a block: type, the attributes that are not a default, text with its marks. */
const outline = (node: JSONContent): string => {
  if (node.type === 'text') return `${node.marks?.map(mark => `${mark.type}${mark.attrs?.href ? `=${mark.attrs.href}` : ''}:`).join('') ?? ''}${JSON.stringify(node.text)}`
  const attrs = Object.entries(node.attrs ?? {}).filter(([key, value]) => shown.has(key) && value != null && !(value === 1 && key !== 'level')).map(([key, value]) => ` ${key}=${JSON.stringify(value)}`).join('')
  return `${node.type}${attrs}(${node.content?.map(outline).join(', ') ?? ''})`
}
const pasted = (sample: ClipboardSample, content?: JSONContent[], at: number | 'end' = 'end') => {
  const mounted = mount(content)
  mounted.editor.commands.setTextSelection(at === 'end' ? mounted.editor.state.doc.content.size - 1 : at)
  paste(mounted.editor, sample)
  const blocks = (mounted.editor.getJSON().content ?? []).map(outline)
  // The empty line the editor keeps after a last list or table.
  if (blocks.length > 1 && blocks.at(-1) === 'paragraph()') blocks.pop()
  return { ...mounted, blocks }
}
const p = (text: string) => `paragraph(${JSON.stringify(text)})`
const li = (...parts: string[]) => `listItem(${parts.join(', ')})`

describe('clipboard corpus', () => {
  it.each([
    ['wordLists', [
      'heading level=1("Postup")',
      `bulletList(${li('paragraph("První ", bold:"tučně")', `bulletList(${li(p('Vnořená'))})`)}, ${li(p('Druhá'))})`,
      p('Mezi seznamy'),
      `orderedList start=3(${li(p('Třetí krok'), `orderedList(${li(p('Podkrok'))})`)}, ${li(p('Čtvrtý krok'))})`,
    ]],
    ['wordRomanList', [`orderedList(${['i.', 'ii.', 'iii.', 'iv.'].map(text => li(p(text))).join(', ')})`]],
    ['wordLetterList', [`orderedList(${li(p('první'), `orderedList(${[...'abcdefghijk'].map(text => li(p(text))).join(', ')})`)}, ${li(p('druhý'), `orderedList(${li(p('znovu'))})`)})`]],
    ['footnoteLink', ['paragraph("Text", link=https://e.test/x:"¹", " a ", link=https://e.test/2:"2", ",", link=https://e.test/3:"3")']],
    ['wordFormatting', ['paragraph("Voda je H₂O, plocha 5 m² a ", highlight:"pozor", ".")']],
    ['excel', [
      'table(tableRow(tableCell colspan=2 colwidth=[64,64](paragraph("Dodavatel")), tableCell colwidth=[164](paragraph("Poznámka"))),'
      + ' tableRow(tableCell colwidth=[64](paragraph("Alfa")), tableCell textAlign="right" colwidth=[64](paragraph("1 200,50")), tableCell colwidth=[164](paragraph())))',
    ]],
    ['googleSheets', ['table(tableRow(tableCell colwidth=[100](paragraph("Alfa")), tableCell textAlign="right" colwidth=[100](paragraph("5"))))']],
    ['googleDocs', [
      'taskList(taskItem checked=true(paragraph("hotovo")), taskItem checked=false(paragraph(bold:"zbývá")))',
      `bulletList(${li(p('bod'), `bulletList(${li(p('vnořený'))})`)})`,
    ]],
    ['gitHubTasks', ['taskList(taskItem checked=true(paragraph("Hotovo")), taskItem checked=false(paragraph("Zbývá"), taskList(taskItem checked=false(paragraph("Vnořený")))))']],
    ['webTable', [
      p('Ceník'),
      'table(tableRow(tableHeader(paragraph("Plán")), tableHeader textAlign="center" colwidth=[120](paragraph("Cena"))),'
      + ' tableRow(tableCell rowspan=2(paragraph("Základ")), tableCell colwidth=[120](paragraph("10"))), tableRow(tableCell colwidth=[120](paragraph("12"))))',
    ]],
    ['webCheckboxes', [p('[x] Souhlasím')]],
    ['initials', [p('J. Novák')]],
    ['floor', [p('2. NP, dveře 5')]],
    ['legalForm', [p('a. s. Firma')]],
    ['dates', ['paragraph("3. 5. 2026 Porada", hardBreak(), "7. 5. 2026 Odevzdání")']],
    ['datesWithoutYear', ['paragraph("3. 5. Porada", hardBreak(), "7. 5. Odevzdání")']],
    ['datesInWords', ['paragraph("3. května Porada", hardBreak(), "30. listopadu Odevzdání")']],
    ['datesInARow', ['paragraph("3. 5. a", hardBreak(), "4. 5. b")', p('5. 5. c')]],
    ['datesInBullets', [`bulletList(${li(p('3. 5. porada'))}, ${li(p('4. 5. oslava'))}, ${li(p('30. listopadu'))})`]],
    ['floorsInAList', [`orderedList(${li(p('přízemí'))}, ${li(p('3. patro'))}, ${li(p('5. patro'))})`]],
    ['dateInAList', [`orderedList(${li(p('a'))}, ${li(p('1. května je svátek'))}, ${li(p('c'))})`]],
    ['looseList', [`orderedList(${li(p('a pokračování'), `bulletList(${li(p('bod'))})`)}, ${li(p('3. patro'))})`]],
    ['nestedFloors', [`bulletList(${li(p('dům'), `orderedList(${li(p('a'))}, ${li(p('3. patro'))})`)})`]],
    ['dateAfterAList', [`orderedList(${li(p('a'))})`, p('Text'), p('2. 5. porada')]],
    ['fullDateAfterAList', [`orderedList(${li(p('a'))})`, p('2. 5. 2026 porada')]],
    ['dateUnderAHeading', [`orderedList(${li(p('a'))})`, 'heading level=1("Květen")', p('2. 5. porada')]],
    ['dateBelowANestedList', [`orderedList(${li(p('a'), `orderedList(${li(p('b'))})`)}, ${li(p('c'), p('2. 5. porada'))})`]],
    ['numbersWithGaps', [`orderedList(${li(p('a'))})`, `orderedList start=5(${li(p('b'))})`, `orderedList start=9(${li(p('c'))})`]],
    ['numbersAllOnes', [`orderedList(${li(p('a'))}, ${li(p('b'))}, ${li(p('c'))})`]],
    ['numbersInARow', [`orderedList start=4(${li(p('a'))}, ${li(p('b'), `orderedList(${li(p('c'))})`, `orderedList start=3(${li(p('d'))})`)}, ${li(p('e'))})`]],
    ['fileNames', ['paragraph("Viz README.md a setup.py na ", link=https://example.test/a:"https://example.test/a", ", ", link=http://www.example.com:"www.example.com", " a ", link=mailto:jan@example.com:"jan@example.com")']],
    ['arithmetic', [p('a * b * c a 2 _ x _ 3')]],
    ['tabSeparated', ['paragraph("Jméno\\tČástka", hardBreak(), "Alfa\\t5")']],
  ] satisfies [keyof typeof clipboardSamples, string[]][])('%s', (name, expected) => {
    const { blocks, messages } = pasted(clipboardSamples[name])
    expect(blocks).toEqual(expected)
    expect(messages).toEqual([])
  })

  it('keeps the text around an image the document cannot load and says the image is missing', () => {
    const { blocks, messages } = pasted(clipboardSamples.outlookImage)
    expect(blocks).toEqual([p('Dobrý den,'), 'paragraph("S pozdravem", hardBreak(), "Jana Nováková")'])
    expect(messages).toEqual([inputStrings.pastedImagesSkipped(1)])
  })

  it('uploads no picture of a pasted table, only a picture that comes alone', async () => {
    const { upload } = pasted(clipboardSamples.excel, [paragraph('před')])
    expect(upload).not.toHaveBeenCalled()
    const alone = pasted({ text: '', html: '<meta charset="utf-8"><img src="file:///C:/temp/clip_image001.png">', png: true })
    await vi.waitFor(() => expect(outline(alone.editor.getJSON())).toContain('image src="https://example.test/pasted.png"'))
    expect(alone.upload).toHaveBeenCalledTimes(1)
    expect(alone.messages).toEqual([])
  })

  it('hands a pasted file that is no picture to the attachments, at the caret', async () => {
    const { editor } = mount([paragraph('před'), paragraph('za')])
    const pdf = new File(['%PDF'], 'smlouva.pdf', { type: 'application/pdf' })
    cleanups.push(registerMarkdownFileDropHandler(editor, { id: 'test.attachment', accept: () => true, resolve: async file => paragraph(file.name) }))
    editor.commands.setTextSelection(5)
    paste(editor, { text: '', files: [pdf] })
    await vi.waitFor(() => expect(editor.getJSON().content!.map(outline)).toEqual([p('před'), p('smlouva.pdf'), p('za')]))
  })

  it.each([
    ['a heading', [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Osoba: ' }] }], 'heading level=2("Osoba: J. Novák")'],
    ['running text', [paragraph('Autor: ')], p('Autor: J. Novák')],
    ['a code block', [{ type: 'codeBlock', content: [{ type: 'text', text: 'echo ' }] }], 'codeBlock("echo J. Novák")'],
  ])('keeps initials as text in %s', (_name, content, expected) => {
    expect(pasted(clipboardSamples.initials, content).blocks[0]).toBe(expected)
  })

  it('spreads tab-separated text over the cells of a table', () => {
    const cell = (text: string): JSONContent => ({ type: 'tableCell', content: [paragraph(text)] })
    const { editor } = pasted(clipboardSamples.tabSeparated, [{ type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('b')] }, { type: 'tableRow', content: [cell('c'), cell('d')] }] }], 4)
    const texts: string[] = []
    editor.state.doc.descendants(node => { if (node.type.name === 'tableCell') texts.push(node.textContent); return true })
    expect(texts).toEqual(['Jméno', 'Částka', 'Alfa', '5'])
  })
})
