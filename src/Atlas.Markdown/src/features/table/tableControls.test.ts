// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { createMarkdownKit } from '../../createMarkdownKit'
import { runTableAxisCommand } from './commands'

const editors: Editor[] = []
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0

beforeEach(() => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
    frames.set(++frameId, callback)
    return frameId
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
})
afterEach(() => {
  editors.splice(0).forEach(editor => editor.destroy())
  frames.clear()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function renderFrame() {
  const pending = [...frames.values()]
  frames.clear()
  pending.forEach(callback => callback(0))
}
function mount() {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({ element, content: '| Name | Status |\n| --- | --- |\n| Alpha | Ready |\n\nAfter', extensions: createMarkdownKit({ profile: 'rich' }).extensions })
  editors.push(editor)
  renderFrame()
  return editor
}
function pointer(type: string, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientY: y })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  return event
}

describe('table control ownership and transactions', () => {
  it('cancels a captured column drag when a document edit invalidates its positions', () => {
    const editor = mount()
    const handle = editor.view.dom.querySelector<HTMLElement>('.tt-table-col-chip')!
    handle.dispatchEvent(pointer('pointerdown', 0))
    const move = pointer('pointermove', 0)
    Object.defineProperty(move, 'clientX', { value: 60 })
    document.dispatchEvent(move)
    expect(editor.view.dom.querySelector('[data-column-dragging]')).not.toBeNull()
    editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'New paragraph' }] })
    expect(editor.view.dom.querySelector('[data-column-dragging]')).toBeNull()
    document.dispatchEvent(pointer('pointerup', 0))
    expect(editor.view.dom.querySelectorAll('th')[0].textContent).toBe('Name')
  })

  it('releases the column drag and its Escape ownership when the view unmounts', () => {
    const editor = mount()
    editor.view.dom.querySelector<HTMLElement>('.tt-table-col-chip')!.dispatchEvent(pointer('pointerdown', 0))
    const move = pointer('pointermove', 0)
    Object.defineProperty(move, 'clientX', { value: 60 })
    document.dispatchEvent(move)
    expect(document.querySelector('[data-md-overlay-consumes-escape="true"]')).not.toBeNull()
    editor.destroy()
    expect(document.querySelector('[data-md-overlay-consumes-escape="true"]')).toBeNull()
    expect(document.querySelector('[data-column-dragging]')).toBeNull()
  })

  it('draws controls only for the selected and the hovered table', () => {
    const element = document.createElement('div')
    document.body.appendChild(element)
    const md = '| A | B |\n| --- | --- |\n| 1 | 2 |\n\nmid\n\n| C | D |\n| --- | --- |\n| 3 | 4 |\n\n| E | F |\n| --- | --- |\n| 5 | 6 |'
    editors.push(new Editor({ element, content: md, extensions: createMarkdownKit({ profile: 'rich' }).extensions }))
    renderFrame()
    const controls = () => [...element.querySelectorAll('.tt-table-controls')].map(c => c.parentElement!.querySelector('th')!.textContent)
    expect(controls()).toEqual(['A'])
    element.querySelectorAll('th')[2]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    renderFrame()
    expect(controls()).toEqual(['A', 'C'])
    element.querySelectorAll('th')[4]!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    renderFrame()
    expect(controls()).toEqual(['A', 'E'])
    expect(element.querySelector('.tt-table-controls svg')).toBeNull()
  })

  it('removes and restores controls when editability changes without a document edit', () => {
    const editor = mount()
    expect(editor.view.dom.querySelectorAll('.tt-table-controls')).toHaveLength(1)
    editor.setEditable(false)
    renderFrame()
    expect(editor.view.dom.querySelector('.tt-table-controls')).toBeNull()
    editor.setEditable(true)
    renderFrame()
    expect(editor.view.dom.querySelectorAll('.tt-table-controls')).toHaveLength(1)
  })

  it('moves the stable inserters through compositor offsets instead of layout coordinates', () => {
    const editor = mount()
    const row = editor.view.dom.querySelector<HTMLElement>('.tt-table-row-insert')!
    const column = editor.view.dom.querySelector<HTMLElement>('.tt-table-col-insert')!
    expect(row.style.top).toBe('')
    expect(column.style.left).toBe('')
    expect(row.style.getPropertyValue('--tt-insert-offset')).toMatch(/px$/)
    expect(column.style.getPropertyValue('--tt-insert-offset')).toMatch(/px$/)

    editor.view.dom.querySelector('th')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(row.hasAttribute('data-active')).toBe(true)
    expect(column.hasAttribute('data-active')).toBe(true)
    expect(row.style.top).toBe('')
    expect(column.style.left).toBe('')
  })

  it('moves the hidden inserters to the edges of a table that got smaller', () => {
    let width = 400, rowHeight = 40
    const rect = (left: number, top: number, w: number, h: number) =>
      ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }) as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('table')) return rect(0, 0, width, rowHeight * 2)
      if (this.matches('tr')) return rect(0, (this as HTMLTableRowElement).rowIndex * rowHeight, width, rowHeight)
      if (this.matches('th, td')) return this.matches(':last-child') ? rect(100, 0, width - 100, rowHeight) : rect(0, 0, 100, rowHeight)
      return rect(0, 0, 0, 0)
    })
    const editor = mount()
    const row = editor.view.dom.querySelector<HTMLElement>('.tt-table-row-insert')!
    const column = editor.view.dom.querySelector<HTMLElement>('.tt-table-col-insert')!
    expect([column.style.getPropertyValue('--tt-insert-offset'), row.style.getPropertyValue('--tt-insert-offset')]).toEqual(['400px', '80px'])
    width = 300; rowHeight = 30
    window.dispatchEvent(new Event('resize'))
    renderFrame()
    expect(editor.view.dom.querySelector('.tt-table-col-insert')).toBe(column)
    expect([column.style.getPropertyValue('--tt-insert-offset'), row.style.getPropertyValue('--tt-insert-offset')]).toEqual(['300px', '60px'])
  })

  it('cancels pending rendering and detached-table listeners on destroy', () => {
    const editor = mount()
    const table = editor.view.dom.querySelector('table')!
    const overlay = editor.view.dom.querySelector('.tt-table-controls')!
    const cell = table.querySelector('th')!
    editor.commands.insertContent('edit')
    editor.destroy()
    renderFrame()
    cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(overlay.querySelector('[data-active]')).toBeNull()
    expect(document.querySelector('.tt-table-controls')).toBeNull()
    expect(frames.size).toBe(0)
  })

  it('normalizes column widths within the structural edit and undoes both together', () => {
    const editor = mount()
    const tr = editor.state.tr
    tr.doc.descendants((node, pos) => {
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') tr.setNodeAttribute(pos, 'colwidth', [140])
    })
    editor.view.dispatch(tr)
    const before = editor.getJSON()
    const transactions = vi.fn()
    editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) transactions() })
    expect(runTableAxisCommand(editor, 0, 'column', 0, 'insertAfter')).toBe(true)
    expect(transactions).toHaveBeenCalledTimes(1)
    const widths: unknown[] = []
    editor.state.doc.descendants(node => {
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') widths.push(node.attrs.colwidth)
    })
    expect(widths).toEqual(Array(6).fill(null))
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  })

  it('cancels a resize before a document edit can move its captured row', () => {
    const editor = mount()
    const handle = editor.view.dom.querySelector<HTMLElement>('.tt-table-row-resize')!
    const row = editor.view.dom.querySelector('tr')!
    const original = row.style.height
    handle.dispatchEvent(pointer('pointerdown', 20))
    handle.dispatchEvent(pointer('pointermove', 90))
    expect(document.body.classList.contains('tt-row-resizing')).toBe(true)
    expect(row.style.height).not.toBe(original)
    editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] })
    handle.dispatchEvent(pointer('pointerup', 90))
    expect(document.body.classList.contains('tt-row-resizing')).toBe(false)
    expect(row.style.height).toBe(original)
    const heights: unknown[] = []
    editor.state.doc.descendants(node => { if (node.type.name === 'tableRow') heights.push(node.attrs.height) })
    expect(heights).toEqual([null, null])
  })

  it('releases an active resize when the editor unmounts', () => {
    const editor = mount()
    const handle = editor.view.dom.querySelector<HTMLElement>('.tt-table-row-resize')!
    handle.dispatchEvent(pointer('pointerdown', 20))
    handle.dispatchEvent(pointer('pointermove', 60))
    editor.destroy()
    handle.dispatchEvent(pointer('pointerup', 60))
    expect(document.body.classList.contains('tt-row-resizing')).toBe(false)
    expect(frames.size).toBe(0)
  })

  it('previews row resizing without document edits and commits one undoable change', () => {
    const editor = mount()
    const before = editor.getJSON()
    const handle = editor.view.dom.querySelector<HTMLElement>('.tt-table-row-resize')!
    const transactions = vi.fn()
    editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) transactions() })
    handle.dispatchEvent(pointer('pointerdown', 20))
    handle.dispatchEvent(pointer('pointermove', 60))
    handle.dispatchEvent(pointer('pointermove', 80))
    expect(transactions).not.toHaveBeenCalled()
    handle.dispatchEvent(pointer('pointerup', 80))
    expect(transactions).toHaveBeenCalledTimes(1)
    expect(editor.state.doc.firstChild!.firstChild!.attrs.height).toBe(60)
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  })

  it('previews a dragged column in its drop slot and redraws the rails where the cells settle', async () => {
    // Columns as wide as their content: the dragged column must land in the slot it is shown in, not over its neighbours.
    const widths: Record<string, number> = { A: 100, 1: 100, B: 200, 2: 200, C: 50, 3: 50 }
    const shift = new WeakMap<Element, number>()
    const settling: Array<() => void> = []
    const rect = (left: number, w: number) => ({ left, top: 0, right: left + w, bottom: 40, width: w, height: 40, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('table, tr')) return rect(0, 350)
      if (!this.matches('th, td')) return rect(0, 0)
      const before = [...this.parentElement!.children].slice(0, (this as HTMLTableCellElement).cellIndex)
      return rect(before.reduce((sum, cell) => sum + widths[cell.textContent!]!, 0) + (shift.get(this) ?? 0), widths[this.textContent!]!)
    })
    // A preview animation holds its end; a settling one starts where the preview left the cell and runs until it finishes.
    const offset = (frame?: Keyframe) => Number(/\((-?[\d.]+)px\)/.exec(String(frame?.transform))?.[1] ?? 0)
    Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value(this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
      const forwards = options.fill === 'forwards'
      shift.set(this, offset(frames[forwards ? frames.length - 1 : 0]))
      let done!: () => void
      const finished = new Promise<void>(resolve => { done = () => { if (!forwards) shift.delete(this); resolve() } })
      if (!forwards) settling.push(done)
      return { finished, cancel: () => { shift.delete(this); done() } }
    } })
    try {
      const element = document.createElement('div')
      document.body.appendChild(element)
      const editor = new Editor({ element, content: '| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n\nAfter', extensions: createMarkdownKit({ profile: 'rich' }).extensions })
      editors.push(editor)
      renderFrame()
      const at = (type: string, x: number) => Object.defineProperty(pointer(type, 0), 'clientX', { value: x })
      element.querySelector<HTMLElement>('.tt-table-col-chip')!.dispatchEvent(at('pointerdown', 50))
      document.dispatchEvent(at('pointermove', 340))
      const cell = (text: string) => [...element.querySelectorAll('th, td')].find(item => item.textContent === text)!
      // A moves behind B and C (250 px): the faded original sits in the reserved slot the drop guide frames.
      expect([cell('A'), cell('1'), cell('B'), cell('C')].map(item => item.getBoundingClientRect().left)).toEqual([250, 250, 0, 200])
      expect(element.querySelector<HTMLElement>('.tt-column-drop-guide')!.style.left).toBe('250px')
      expect(element.querySelector<HTMLElement>('.tt-table-col-chip')!.style.transform).toBe('translateX(250px)')
      // Escape returns every column home with a settling animation; the rails follow once the cells are back.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      renderFrame()
      expect(settling.length).toBeGreaterThan(0)
      settling.splice(0).forEach(done => done())
      await Promise.resolve(); await Promise.resolve()
      renderFrame()
      expect([...element.querySelectorAll<HTMLElement>('.tt-table-col-chip')].map(chip => chip.style.left)).toEqual(['0px', '100px', '300px'])
      // A drop leaves the moved, selected column's grip over the column, not where the column was.
      element.querySelector<HTMLElement>('.tt-table-col-chip')!.dispatchEvent(at('pointerdown', 50))
      document.dispatchEvent(at('pointermove', 340))
      document.dispatchEvent(at('pointerup', 340))
      renderFrame()
      settling.splice(0).forEach(done => done())
      await Promise.resolve(); await Promise.resolve()
      renderFrame()
      const chips = [...element.querySelectorAll<HTMLElement>('.tt-table-col-chip')]
      expect(chips.map(chip => chip.style.left)).toEqual(['0px', '200px', '250px'])
      expect(chips.map(chip => chip.dataset.selected === 'true')).toEqual([false, false, true])
    } finally {
      delete (HTMLElement.prototype as { animate?: unknown }).animate
    }
  })
})
