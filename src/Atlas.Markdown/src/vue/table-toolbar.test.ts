// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import type { Editor } from '@tiptap/core'
import { MarkdownEditor, type MarkdownPlugin } from '../index'
import { createMarkdownTableField } from '../core/tableField'

let app: App
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} }) })
afterEach(() => { app?.unmount(); document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('the table\'s bar is a toolbar like the others: arrows, Home and End move between its buttons', async () => {
  let editor!: Editor
  const plugins: MarkdownPlugin[] = [{ id: 'test.table', apiVersion: 1, create: () => ({ onAttach: context => { editor = context.editor } }) }]
  const host = document.createElement('div'); document.body.append(host)
  app = createApp({ render: () => h(MarkdownEditor, { modelValue: 'Text', ariaLabel: 'Table', plugins }) })
  app.mount(host); await nextTick()
  editor.setOptions({ editorProps: { handleScrollToSelection: () => true } })
  const cell = (text: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  editor.commands.insertContentAt(0, { type: 'table', content: [{ type: 'tableRow', content: [cell('a'), cell('b')] }, { type: 'tableRow', content: [cell('c'), cell('d')] }] })
  ;(editor.view as unknown as { domObserver: { flush(): void } }).domObserver.flush = () => {}
  host.querySelector<HTMLElement>('.ProseMirror')!.focus(); editor.commands.setTextSelection(4)
  const bar = await vi.waitFor(() => { const element = document.querySelector<HTMLElement>('[data-testid=table-menu]'); expect(element?.querySelector('button')).toBeTruthy(); return element! })
  expect(bar.getAttribute('role')).toBe('toolbar')
  const buttons = [...bar.querySelectorAll<HTMLButtonElement>(':scope > button, :scope > .bb-group > button')].filter(button => !button.disabled)
  const key = (name: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  buttons[0]!.focus()
  key('ArrowRight'); expect(document.activeElement).toBe(buttons[1])
  key('ArrowLeft'); key('ArrowLeft'); expect(document.activeElement).toBe(buttons.at(-1))
  key('Home'); expect(document.activeElement).toBe(buttons[0])
  key('End'); expect(document.activeElement).toBe(buttons.at(-1))
  // The table's bubble menus update on a timer: let it run while the editor still stands.
  await new Promise(resolve => setTimeout(resolve, 300))
})

it('a table edited in a component\'s panel gets the same bar, without the bin of the table and without the cell menu, until it goes', async () => {
  let editor!: Editor
  const plugins: MarkdownPlugin[] = [{ id: 'test.field', apiVersion: 1, create: () => ({ onAttach: context => { editor = context.editor } }) }]
  const host = document.createElement('div'); document.body.append(host)
  app = createApp({ render: () => h(MarkdownEditor, { modelValue: 'Text', ariaLabel: 'Page', plugins }) })
  app.mount(host); await nextTick()
  const field = createMarkdownTableField(host, { editor, grid: [['', 'A'], ['x', '1']], label: 'Data', maxRows: 9, maxColumns: 9, maxLength: 99, columnName: index => `S${index}` })
  field.focus()
  const bar = await vi.waitFor(() => { const element = document.querySelector<HTMLElement>('[data-testid=table-menu]'); expect(element?.querySelector('button')).toBeTruthy(); return element! })
  expect(bar.querySelector('[data-testid=table-row-menu-trigger]')).toBeTruthy()
  expect(bar.querySelector('[data-testid=table-delete]')).toBeNull()
  expect(document.querySelector('[data-testid=cell-menu-trigger]')).toBeNull()
  // Esc is the open menu's first: a panel holding the table (a chart's data on a board) closes with the next one.
  const row = bar.querySelector<HTMLButtonElement>('[data-testid=table-row-menu-trigger]')!
  expect(row.closest('[data-md-own-escape]')).toBeNull()
  row.click(); await nextTick()
  expect(row.closest('[data-md-own-escape]')).toBe(bar)
  row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await nextTick()
  expect(row.closest('[data-md-own-escape]')).toBeNull()
  await new Promise(resolve => setTimeout(resolve, 300))
  field.destroy(); await nextTick()
  expect(document.querySelector('[data-testid=table-menu]')).toBeNull()
})
