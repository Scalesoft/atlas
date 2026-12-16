// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMarkdownEditorController, type MarkdownEditorController, type MarkdownModuleContext, type MarkdownOutsideCaret, type MarkdownPlugin } from '../../core'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { createDiagramNode, createDiagramsPlugin, insertDiagram, normalizeDiagram, type MarkdownDiagramData } from './index'
import { diagramRuntime } from './runtime'
import diagramStyles from './style.css?raw'

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn(), parse: vi.fn() }))
vi.mock('mermaid', () => ({ default: mermaid }))
// The render frame (frame.ts) cannot draw in jsdom: by default the page draws, as where a browser has no frame for it.
const frame = vi.hoisted(() => ({ drawInFrame: vi.fn(async (): Promise<unknown> => undefined) }))
vi.mock('./frame', () => frame)
// The source editor (Monaco) mounts only where a fine pointer is (matchMedia, which jsdom lacks): a test that stubs it gets this double.
const source = vi.hoisted(() => ({ ready: Promise.resolve(), options: undefined as undefined | Record<string, unknown>, setPeers: vi.fn() }))
vi.mock('../../source', async original => ({ ...await original<typeof import('../../source')>(), mountSourceEditor: vi.fn(async (_host: HTMLElement, options: Record<string, unknown>) => {
  source.options = options; await source.ready
  return { getValue: () => options.value, setValue() {}, syncValue() {}, setLanguage() {}, setDiagnostics() {}, setReadonly() {}, setPeers: source.setPeers,
    revealLine() {}, focus() {}, layout() {}, destroy() {} }
}) }))
const data: MarkdownDiagramData = { version: 1, source: 'flowchart LR\n A --> B', caption: 'Postup' }
const controllers: MarkdownEditorController[] = []
const aborts: AbortController[] = []
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>'
/** The drawing shown now: inline SVG in the block's shadow root. */
const drawn = (root: ParentNode) => root.querySelector('.md-diagram-drawing:not(.md-diagram-still)')?.shadowRoot?.querySelector('.stage > svg:not([data-leaving])') ?? null
async function mountedEditor({ board = false } = {}) {
  mermaid.render.mockResolvedValue({ svg })
  let editor!: Editor
  const capture: MarkdownPlugin = { id: 'capture', apiVersion: 1, create: () => ({ onCreate(context) { editor = context.editor } }) }
  const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createDiagramsPlugin(), capture], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'diagrams', version: 2 }], document: { type: 'doc', content: [createDiagramNode(data)] } } } })
  controllers.push(controller)
  const host = document.createElement('div'); if (board) host.dataset.mdSingleBlock = ''
  document.body.append(host); controller.attachView(host, { ariaLabel: 'Diagrams' })
  await vi.waitFor(() => expect(drawn(document)).not.toBeNull())
  // A click on the drawing only selects the block; a double click (or the corner's „Otevřít diagram“, or the toolbar's „Diagram“) opens its dialog.
  document.querySelector<HTMLElement>('.md-module')!.click()
  document.querySelector<HTMLElement>('.md-diagram-visual')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  // The source opens in the wide editor dialog, outside the block's host.
  const textarea = document.querySelector<HTMLTextAreaElement>('.md-diagram-source-editor textarea')!
  const input = (source: string) => { textarea.value = source; textarea.dispatchEvent(new Event('input', { bubbles: true })) }
  return { controller, editor, host, textarea, input }
}

afterEach(() => { controllers.splice(0).forEach(controller => controller.destroy()); aborts.splice(0).forEach(abort => abort.abort()); document.body.replaceChildren(); vi.clearAllMocks(); vi.restoreAllMocks() })

describe('diagram module', () => {
  it('rejects executable/configuration source and oversize documents but accepts an empty live source', () => {
    for (const source of ['%%{init: {securityLevel:"loose"}}%%\ngraph LR\nA-->B', '---\nconfig: {}\n---\ngraph LR\nA-->B', `flowchart LR\n${String.fromCharCode(0xa0)}---\nconfig: {}`, '<img src=x onerror=alert(1)>', 'x'.repeat(20_001)]) {
      expect(() => normalizeDiagram({ ...data, source })).toThrow()
    }
    expect(normalizeDiagram(data)).toEqual(data)
    expect(normalizeDiagram({ ...data, source: '' }).source).toBe('')
    expect(createDiagramsPlugin().schemaVersion).toBe(4)
    expect(() => normalizeDiagram({ ...data, version: 2 })).toThrow()
  })
  it('migrates version one source into the node’s text and writes the caption on the fence line', () => {
    // As every version before 4 stored it: the source in the attribute.
    const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createDiagramsPlugin()], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'diagrams', version: 1 }], document: { type: 'doc', content: [{ type: 'diagram', attrs: { data: { version: 1, source: data.source, caption: data.caption } } }] } } } })
    try {
      controller.attachView(document.createElement('div'), { ariaLabel: 'Editor' })
      expect(controller.getProjection().rich.document).toEqual({ type: 'doc', content: [{ type: 'diagram', attrs: { data: { version: 1, caption: 'Postup' } }, content: [{ type: 'text', text: data.source }] }] })
      expect(controller.getValue().plugins).toEqual([{ id: 'diagrams', version: 4 }])
      expect(controller.getProjection().markdownLossy).toBe(false)
      expect(controller.getProjection().markdown).toContain('```mermaid caption="Postup"')
      expect(controller.dispatch(insertDiagram({ ...data, source: '<script>bad</script>' }))).toBe(false)
    } finally { controller.destroy() }
  })
  it('writes a diagram without a caption as a ```mermaid fence longer than any backtick run in its source', () => {
    const source = 'flowchart LR\n  A["```"] --> B'
    const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createDiagramsPlugin()], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'diagrams', version: 2 }], document: { type: 'doc', content: [createDiagramNode({ ...data, source, caption: '' })] } } } })
    try {
      controller.attachView(document.createElement('div'), { ariaLabel: 'Editor' })
      expect(controller.getProjection()).toMatchObject({ markdown: `\`\`\`\`mermaid\n${source}\n\`\`\`\``, markdownLossy: false })
    } finally { controller.destroy() }
  })
  it('uses editor theme and strict SVG image rendering while retaining accessible readonly source', async () => {
    mermaid.render.mockResolvedValue({ svg })
    const container = document.createElement('div'); document.body.append(container)
    const abort = new AbortController(); aborts.push(abort)
    await diagramRuntime.render({ container, data, document: { type: 'doc' }, signal: abort.signal })
    await vi.waitFor(() => expect(drawn(container)).not.toBeNull())
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict', htmlLabels: false, maxTextSize: 20_000 }))
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ theme: 'base', themeVariables: expect.objectContaining({ primaryColor: '#e3f4f7', primaryTextColor: '#102f36', fontSize: '14px' }) }))
    // One look for every kind: the rows of an entity in the colour of its header, the label of a relation on the paper (not tinted), both from the theme.
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({
      themeVariables: expect.objectContaining({ rowOdd: '#e3f4f7', rowEven: '#e3f4f7', edgeLabelBackground: '#ffffff' }),
      themeCSS: expect.stringContaining('.edgeLabel rect.background { fill: #ffffff;'),
    }))
    // A stored diagram keeps the drawing it always had: Mermaid 12 alone would lay it out with ELK, in its "neo" look, with other lines.
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ layout: 'dagre', look: 'classic', flowchart: expect.objectContaining({ curve: 'basis' }) }))
    // Rendering parses the source itself: a parse is asked only to explain a failure.
    expect(mermaid.parse).not.toHaveBeenCalled()
    expect(drawn(container)?.textContent).toBe('A')
    expect(container.querySelector('.md-diagram-drawing')?.getAttribute('aria-label')).toBe('Postup')
    expect(container.querySelector('.md-diagram-visual svg')).toBeNull()
    // No inline source: its one detail is the dialog; the corner opens it or copies the source.
    expect(container.querySelector('details')).toBeNull()
    expect([...container.querySelectorAll('.md-diagram-foot .md-read-action')].map(button => button.getAttribute('aria-label'))).toEqual(['Otevřít diagram', 'Kopírovat zdroj diagramu'])
    expect(container.querySelector<HTMLElement>('.md-diagram-source-editor')!.hidden).toBe(true)
    expect(document.body.children).toHaveLength(1)
  })
  it('draws in the render frame where there is one, with the same configuration, and loads no Mermaid into the page', async () => {
    const container = document.createElement('div'); document.body.append(container)
    const abort = new AbortController(); aborts.push(abort)
    frame.drawInFrame.mockResolvedValueOnce({ svg })
    await diagramRuntime.render({ container, data, document: { type: 'doc' }, signal: abort.signal })
    await vi.waitFor(() => expect(drawn(container)?.textContent).toBe('A'))
    expect(frame.drawInFrame).toHaveBeenCalledWith(document, expect.objectContaining({ id: expect.stringMatching(/^md-diagram-\d+$/), source: data.source,
      config: expect.objectContaining({ securityLevel: 'strict', htmlLabels: false, layout: 'dagre', look: 'classic', themeVariables: expect.objectContaining({ primaryColor: '#e3f4f7' }) }) }), expect.any(String))
    expect(mermaid.initialize).not.toHaveBeenCalled(); expect(mermaid.render).not.toHaveBeenCalled()
    // The parser's refusal from the frame is said at its line, as the page's own.
    frame.drawInFrame.mockResolvedValueOnce({ parseError: { name: 'Error', message: 'Parse error', hash: { token: 'EOF', loc: { first_line: 2, last_line: 2 } } } })
    const refused = document.createElement('div'); document.body.append(refused)
    await diagramRuntime.render({ container: refused, data, document: { type: 'doc' }, signal: abort.signal })
    await vi.waitFor(() => expect(refused.querySelector('[role=status]')?.textContent).toMatch(/^Řádek 2/))
    expect(mermaid.render).not.toHaveBeenCalled()
  })
  it('preserves readable source on errors and does not paint after unmount', async () => {
    const container = document.createElement('div'); document.body.append(container)
    const abort = new AbortController(); aborts.push(abort)
    const context: MarkdownModuleContext<MarkdownDiagramData> = { container, data, document: { type: 'doc' }, signal: abort.signal }
    mermaid.render.mockRejectedValue(new Error('Syntax error'))
    await diagramRuntime.render(context)
    await vi.waitFor(() => expect(container.querySelector('[role=status]')?.textContent).toContain('Syntax error'))
    expect(container.querySelector('pre')?.textContent).toBe(data.source)
    let resolve!: (value: { svg: string }) => void
    mermaid.render.mockImplementation(() => new Promise(yes => { resolve = yes }))
    await diagramRuntime.render(context)
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    abort.abort(); resolve({ svg: '<svg></svg>' })
    await vi.waitFor(() => expect(document.body.children).toHaveLength(1))
    expect(drawn(container)).toBeNull()
  })
  it('edits source inline without remounting, preserves focus and groups typing for undo/redo', async () => {
    const { host, textarea, input, editor } = await mountedEditor()
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.querySelector<HTMLElement>('.md-diagram-source-editor')!.hidden).toBe(false)
    expect(document.activeElement).toBe(textarea)
    input(`${data.source}\n B --> C`)
    input(`${data.source}\n B --> CD`)
    expect(document.querySelector('textarea')).toBe(textarea); expect(document.activeElement).toBe(textarea)
    expect(editor.state.doc.firstChild!.textContent).toBe(`${data.source}\n B --> CD`)
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
    expect(editor.state.doc.firstChild!.textContent).toBe(data.source); expect(textarea.value).toBe(data.source)
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
    expect(textarea.value).toBe(`${data.source}\n B --> CD`)
  })
  it('keeps last valid image and invalid syntax, rejecting security directives without losing local text', async () => {
    const { host, textarea, input, editor } = await mountedEditor()
    const originalImage = drawn(document)
    mermaid.render.mockRejectedValue(new Error('Incomplete Mermaid syntax'))
    input('flowchart LR\n BROKEN[')
    await vi.waitFor(() => expect(document.querySelector('.md-diagram-status[role=status]')!.textContent).toContain('poslední platný náhled'))
    await vi.waitFor(() => expect(document.querySelectorAll('[role=status]')).toHaveLength(1))
    expect(drawn(document)).toBe(originalImage)
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart LR\n BROKEN[')
    expect(textarea.value).toBe('flowchart LR\n BROKEN[')
    input('%%{init: {securityLevel:"loose"}}%%')
    expect(textarea.value).toContain('securityLevel')
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart LR\n BROKEN[')
    expect(document.querySelector('.md-diagram-status[role=status]')!.textContent).toContain('Řádek 1: Konfigurační direktivy')
  })
  it('says at which line the parser stopped and fixes it with one click', async () => {
    const { host, input, editor } = await mountedEditor()
    const parseError = Object.assign(new Error('Parse error'), { hash: { token: 'PS', text: '(', expected: ["'SQE'"], loc: { first_line: 2, last_line: 2 } } })
    mermaid.render.mockRejectedValueOnce(parseError); mermaid.parse.mockRejectedValueOnce(parseError)
    input('flowchart LR\n  A[Text (x)] --> B')
    await vi.waitFor(() => expect(document.querySelector('.md-diagram-status')!.textContent).toBe('Řádek 2: Tady Mermaid nečeká „(“; čeká třeba „]“. Text se závorkou dejte do uvozovek.'))
    const fix = document.querySelector<HTMLButtonElement>('.md-diagram-fix')!
    expect(fix.hidden).toBe(false)
    fix.click()
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart LR\n  A["Text (x)"] --> B')
    // Fixed, the sentence folds and its button no longer acts: pressed later it would undo what was typed since.
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.md-diagram-message')!.inert).toBe(true))
    // Folded, its words leave the page too (once the fold has played): find, copy and readers of the page text met the fixed problem there.
    const sheet = document.createElement('style'); sheet.textContent = diagramStyles; document.head.append(sheet)
    expect(getComputedStyle(document.querySelector('.md-diagram-message')!).visibility).toBe('hidden')
    sheet.remove()
    input('flowchart LR\n  A["Text (x)"] --> B\n  B --> C')
    fix.click()
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart LR\n  A["Text (x)"] --> B\n  B --> C')
  })
  it('keeps its undo to the diagram: refused typing goes first, a page edit behind the dialog stays', async () => {
    const { textarea, input, editor } = await mountedEditor()
    const undo = () => textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
    // Text the document refuses is not saved; Ctrl+Z takes it back to what the drawing shows, and a gesture cannot overwrite it meanwhile.
    input(`${data.source}\n<img src=x>`)
    expect(editor.state.doc.firstChild!.textContent).toBe(data.source)
    undo()
    expect(textarea.value).toBe(data.source)
    // A colleague's change while the field holds refused typing: the typing stays (it was never saved), and the editor says so.
    input(`${data.source}\n<img src=x>`)
    editor.view.dispatch(editor.state.tr.insertText('flowchart LR\n  X --> Y', 1, editor.state.doc.firstChild!.nodeSize - 1).setMeta('addToHistory', false))
    expect(textarea.value).toBe(`${data.source}\n<img src=x>`)
    expect(document.querySelector('.md-diagram-status')!.textContent).toContain('mezitím změnil')
    undo()
    expect(textarea.value).toBe('flowchart LR\n  X --> Y')
    // A page edit behind the dialog is not the diagram's to undo: it stays, and the editor says so.
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [{ type: 'text', text: 'Za diagramem' }] })
    undo()
    expect(editor.getText()).toContain('Za diagramem')
    expect(document.querySelector('.md-diagram-status')!.textContent).toBe('V diagramu už není co vrátit.')
  })
  it('takes a colleague\'s change into a field that holds refused typing, so the next save keeps both', async () => {
    const { textarea, input, editor } = await mountedEditor()
    input(`${data.source}\n<img src=x>`)
    // The colleague changes the first line; the refused typing is at the end.
    editor.view.dispatch(editor.state.tr.insertText('TD', 11, 13).setMeta('addToHistory', false))
    expect(textarea.value).toBe('flowchart TD\n A --> B\n<img src=x>')
    input('flowchart TD\n A --> B\n B --> C')
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n A --> B\n B --> C')
  })
  it('replaces the source with a pasted copy of a whole diagram instead of appending it', async () => {
    const { host, textarea, editor } = await mountedEditor()
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'Postup\nDiagram (Mermaid):\nflowchart TD\n  X --> Y' } })
    textarea.setSelectionRange(textarea.value.length, textarea.value.length)
    textarea.dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(true)
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n  X --> Y')
    // The note outlives the drawing of the pasted source.
    const before = drawn(document)
    await vi.waitFor(() => expect(drawn(document)).not.toBe(before))
    expect(document.querySelector('.md-diagram-message')!.hasAttribute('data-shown')).toBe(true)
    expect(document.querySelector('.md-diagram-status')!.textContent).toContain('nahradil zdroj')
  })
  // The source typed over beside the drawing becomes another kind: the drawing's handles follow it, on a page and on a board.
  it.each([{ board: false }, { board: true }])('switches the handles to the kind the source is typed into (board: $board)', async ({ board }) => {
    const { editor, input } = await mountedEditor({ board })
    const hint = document.querySelector('.md-diagram-editor-hint')!
    mermaid.render.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g class="node" data-id="A" id="md-diagram-9-flowchart-A-0"><rect/><text>A</text></g></svg>' })
    input('flowchart LR\n  A --> B')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=A]')?.getAttribute('tabindex')).toBe('0'))
    expect(hint.textContent).toContain('vybere uzel nebo šipku')
    mermaid.render.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g><line data-et="life-line" data-id="K"/><g data-et="participant" data-id="K"><rect/><text>K</text></g></g>'
      + '<g><line data-et="life-line" data-id="S"/><g data-et="participant" data-id="S"><rect/><text>S</text></g></g><text class="messageText">Ping</text><line data-et="message" data-id="i0"/></svg>' })
    input('sequenceDiagram\n  K->>S: Ping')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('.md-participant-hit[data-id=K]')?.getAttribute('tabindex')).toBe('0'))
    expect([drawn(document)!.querySelector('[data-id=A]'), drawn(document)!.querySelectorAll('.md-edge-hit').length]).toEqual([null, 1])
    expect(hint.textContent).toContain('vybere účastníka nebo zprávu')
    // A gesture there writes the document as typing into the source does.
    drawn(document)!.querySelector('.md-participant-hit[data-id=K]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true }))
    const field = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!.querySelector<HTMLInputElement>('.rename')!
    field.value = 'Klient'; field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(editor.state.doc.firstChild!.textContent).toBe('sequenceDiagram\n  participant K as Klient\n  K->>S: Ping')
  })

  // Every move of a drag says what a release does; the line is written only when that changes (each write laid the page out again), and
  // a move puts it back over the rest of the hint another update wrote meanwhile.
  it('writes the hint line of a drag only when its sentence changes', async () => {
    const { input } = await mountedEditor()
    const hint = document.querySelector('.md-diagram-editor-hint')!, announce = document.querySelector('.md-diagram-announce')!
    mermaid.render.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g class="node" data-id="A" id="md-diagram-9-flowchart-A-0"><rect/><text>A</text></g></svg>' })
    input('flowchart LR\n  A --> B')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=A]')?.getAttribute('tabindex')).toBe('0'))
    drawn(document)!.querySelector('[data-id=A]')!.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const port = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!.querySelector<HTMLElement>('.port[data-side=right]')!
    port.setPointerCapture = vi.fn(); port.hasPointerCapture = () => false
    const move = (x: number) => port.dispatchEvent(new PointerEvent('pointermove', { button: 0, pointerId: 1, clientX: x, clientY: 50, bubbles: true, composed: true }))
    port.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0, bubbles: true, composed: true }))
    move(50)
    const said = hint.firstChild, read = announce.firstChild
    expect([hint.textContent, hint.hasAttribute('data-live'), announce.textContent]).toEqual([expect.stringContaining('Pusťte na zvýrazněný uzel'), true, hint.textContent])
    move(60); move(70)
    // The same text nodes: neither line was written again.
    expect([hint.firstChild === said, announce.firstChild === read]).toEqual([true, true])
    hint.textContent = 'Klik v náhledu skočí na řádek ve zdroji.'
    move(80)
    expect(hint.textContent).toBe(announce.textContent)
  })

  // Mermaid asks every line it draws for its length, which laid the whole page out once per line (a third of a second on a large
  // flowchart) for a value the classic look does not use: while it draws, a path is measured on a detached copy of its `d`.
  it('measures the lines Mermaid draws on a detached copy of each, and leaves paths as they were afterwards, a failed drawing too', async () => {
    // As in a browser, the methods are inherited (SVGGeometryElement's): a path's own prototype gets them only while Mermaid draws.
    type Measured = { getTotalLength?: () => number; getPointAtLength?: (at: number) => { x: number; y: number } }
    const inherited = Element.prototype as unknown as Measured, own = () => Object.getOwnPropertyNames(SVGElement.prototype).filter(name => name.endsWith('Length'))
    const connected: boolean[] = [], lengths: number[] = []
    inherited.getTotalLength = function (this: SVGElement) { connected.push(this.isConnected); return this.getAttribute('d') === 'M0 0L30 40' ? 50 : 0 }
    inherited.getPointAtLength = function (this: SVGElement, at: number) { connected.push(this.isConnected); return { x: at, y: 0 } }
    const path = () => { const line = document.createElementNS('http://www.w3.org/2000/svg', 'path'); line.setAttribute('d', 'M0 0L30 40'); document.body.append(line); return line as unknown as Required<Measured> & SVGElement }
    try {
      const { input } = await mountedEditor()
      mermaid.render.mockImplementation(async () => { const line = path(); lengths.push(line.getTotalLength(), line.getPointAtLength(7).x); line.remove(); return { svg } })
      input('flowchart LR\n  A --> B')
      await vi.waitFor(() => expect(lengths).toHaveLength(2))
      expect([lengths, connected, own()]).toEqual([[50, 7], [false, false], []])
      path().getTotalLength()
      expect(connected.at(-1)).toBe(true)
      mermaid.render.mockImplementation(async () => { lengths.push(path().getTotalLength()); throw new Error('Lexical error') })
      input('flowchart LR\n  A --> C')
      await vi.waitFor(() => expect(lengths).toHaveLength(3))
      await vi.waitFor(() => expect(own()).toEqual([]))
      path().getTotalLength()
      expect(connected.slice(-2)).toEqual([false, true])
    } finally { delete inherited.getTotalLength; delete inherited.getPointAtLength }
  })

  // Each read Mermaid makes laid out again every text of every drawing already shown: on a board of eleven large diagrams one drawing took
  // 14 s, 2.2 s with those texts out of the layout. They are set aside while it measures, and are back before any frame is painted.
  it('sets the texts of the drawings shown aside while Mermaid measures, and has them back at every frame, for the reads of a drawing itself and when it is done', async () => {
    const win = window as unknown as Record<string, unknown>
    const measure = () => 10, box = () => ({ x: 0, y: 0, width: 1, height: 1 })
    const text = { prototype: { getComputedTextLength: measure } }, graphics = { prototype: { getBBox: box } }
    const aside = () => [...document.querySelectorAll('.md-diagram-drawing')].map(host => host.hasAttribute('data-texts-aside'))
    const seen: boolean[][] = [], atFrame: boolean[][] = []
    try {
      const { input } = await mountedEditor()
      win.SVGTextContentElement = text; win.SVGGraphicsElement = graphics
      mermaid.render.mockImplementation(async () => {
        seen.push(aside())
        // Mermaid measures in its scratch element: the texts of the drawings shown go aside.
        text.prototype.getComputedTextLength.call(document.body)
        seen.push(aside())
        // A drawing's own part read meanwhile (another diagram's handles) is read with the texts back.
        graphics.prototype.getBBox.call(drawn(document)!)
        seen.push(aside())
        text.prototype.getComputedTextLength.call(document.body)
        // A frame between two of Mermaid's steps: the texts are back for it, and a read in that frame leaves them so.
        await new Promise(resolve => requestAnimationFrame(() => { graphics.prototype.getBBox.call(document.body); atFrame.push(aside()); resolve(undefined) }))
        await new Promise(resolve => setTimeout(resolve, 0))
        graphics.prototype.getBBox.call(document.body)
        seen.push(aside())
        return { svg }
      })
      input('flowchart LR\n  A --> B')
      await vi.waitFor(() => expect(seen).toHaveLength(4))
      expect([seen, atFrame]).toEqual([[[false, false], [true, true], [false, false], [true, true]], [[false, false]]])
      await vi.waitFor(() => expect(aside()).toEqual([false, false]))
      // A drawing that fails after a read leaves nothing aside, and the reads are the browser's own again.
      const drawings = mermaid.render.mock.calls.length
      mermaid.render.mockImplementation(async () => { text.prototype.getComputedTextLength.call(document.body); throw new Error('Lexical error') })
      input('flowchart LR\n  A --> C')
      await vi.waitFor(() => expect(mermaid.render.mock.calls.length).toBe(drawings + 1))
      await vi.waitFor(() => expect([aside(), text.prototype.getComputedTextLength, graphics.prototype.getBBox]).toEqual([[false, false], measure, box]))
    } finally { delete win.SVGTextContentElement; delete win.SVGGraphicsElement }
  })

  // A drawing takes the main thread for as long as Mermaid lays it out (seconds on a large diagram): one due while a line is dragged
  // waits for the release, so the drag never stops halfway.
  /** An open editor with a flowchart drawn and a line being dragged from its node A. */
  const dragging = async () => {
    const { input } = await mountedEditor()
    mermaid.render.mockResolvedValue({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><g class="node" data-id="A" id="md-diagram-9-flowchart-A-0"><rect/><text>A</text></g></svg>' })
    input('flowchart LR\n  A --> B')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=A]')?.getAttribute('tabindex')).toBe('0'))
    drawn(document)!.querySelector('[data-id=A]')!.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const port = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!.querySelector<HTMLElement>('.port[data-side=right]')!
    port.setPointerCapture = vi.fn(); port.hasPointerCapture = () => false
    const pointer = (type: string, x: number) => port.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, clientX: x, clientY: 50, bubbles: true, composed: true }))
    pointer('pointerdown', 0); pointer('pointermove', 50)
    return { input, pointer, drawings: mermaid.render.mock.calls.length }
  }
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  it('draws only the newest of the changes that came while a line was dragged, once the line is let go', async () => {
    const { input, pointer, drawings } = await dragging()
    input('flowchart LR\n  A --> B\n  B --> C')
    await pause(300)
    input('flowchart LR\n  A --> B\n  B --> D')
    await pause(500)
    expect(mermaid.render.mock.calls.length).toBe(drawings)
    pointer('pointerup', -5000)
    await vi.waitFor(() => expect(mermaid.render.mock.calls.length).toBe(drawings + 1))
    await pause(300)
    expect([mermaid.render.mock.calls.length, mermaid.render.mock.calls.at(-1)![1]]).toEqual([drawings + 1, 'flowchart LR\n  A --> B\n  B --> D'])
  })
  it('holds no drawing back for a drag whose drawing was emptied under it', async () => {
    const { input, drawings } = await dragging()
    // A colleague empties the source: the drawing goes, and the point the line was dragged from with it.
    input('')
    await vi.waitFor(() => expect(drawn(document)).toBeNull())
    input('flowchart LR\n  A --> E')
    await vi.waitFor(() => expect(mermaid.render.mock.calls.length).toBe(drawings + 1))
  })

  // A state diagram and a class diagram are edited in the drawing as the others are: a gesture is one edit of the document's source,
  // and the source typed over (or changed by a colleague) into another kind takes the handles with it, on a page and on a board.
  it.each([{ board: false }, { board: true }])('writes state and class gestures as edits of the source and follows a change of kind (board: $board)', async ({ board }) => {
    const { editor, input } = await mountedEditor({ board })
    const hint = document.querySelector('.md-diagram-editor-hint')!
    const shadow = () => document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!
    const svg = (parts: string) => ({ svg: `<svg xmlns="http://www.w3.org/2000/svg">${parts}</svg>` })
    mermaid.render.mockResolvedValue(svg('<g class="edgePaths"><path data-et="edge" data-id="edge0" d="M0,0L10,10"/></g>'
      + '<g class="node" id="md-diagram-9-state-A-0"><rect/><text>A</text></g><g class="node" id="md-diagram-9-state-B-1"><rect/><text>B</text></g>'))
    input('stateDiagram-v2\n  A --> B : dál')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('g.node')?.getAttribute('data-handle')).toBe('A'))
    expect([hint.textContent, drawn(document)!.querySelectorAll('.md-edge-hit').length]).toEqual([expect.stringContaining('vybere stav nebo přechod'), 1])
    drawn(document)!.querySelector('g.node')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true }))
    const field = shadow().querySelector<HTMLInputElement>('.rename')!
    field.value = 'Začátek'; field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(editor.state.doc.firstChild!.textContent).toBe('stateDiagram-v2\n  state "Začátek" as A\n  A --> B : dál')
    editor.commands.undo()
    expect(editor.state.doc.firstChild!.textContent).toBe('stateDiagram-v2\n  A --> B : dál')
    // The same names in a class diagram: a name typed for the state is not written into it.
    drawn(document)!.querySelector('g.node')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true }))
    expect(shadow().querySelector('.rename')!.hasAttribute('data-shown')).toBe(true)
    mermaid.render.mockResolvedValue(svg('<g class="edgePaths"><path data-et="edge" data-id="id_A_B_1" d="M0,0L10,10"/></g>'
      + '<g class="node default" id="md-diagram-9-classId-A-0"><rect/><text>A</text></g><g class="node default" id="md-diagram-9-classId-B-1"><rect/><text>B</text></g>'))
    input('classDiagram\n  A <|-- B')
    await vi.waitFor(() => expect(hint.textContent).toContain('vybere třídu nebo vztah'))
    await vi.waitFor(() => expect(drawn(document)!.querySelector('g.node')?.getAttribute('aria-label')).toBe('Třída A'))
    expect(shadow().querySelector('.rename')!.hasAttribute('data-shown')).toBe(false)
    // A gesture there: the relation becomes a composition, one edit of the document.
    drawn(document)!.querySelector('.md-edge-hit')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }))
    shadow().querySelector<HTMLButtonElement>('.bar[data-for=edge] [aria-label="Kompozice"]')!.click()
    expect(editor.state.doc.firstChild!.textContent).toBe('classDiagram\n  A *-- B')
  })

  it('writes flowchart gestures in the open drawing as one edit of the source each', async () => {
    const { host, editor } = await mountedEditor()
    const node = '<g class="node" data-id="B" id="md-diagram-9-flowchart-B-1"><rect/><text>B</text></g>'
    mermaid.render.mockResolvedValue({ svg: `<svg xmlns="http://www.w3.org/2000/svg">${node}</svg>` })
    document.querySelector<HTMLButtonElement>('[aria-label="Směr: Shora dolů"]')!.click()
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n A --> B')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=B]')!.getAttribute('tabindex')).toBe('0'))
    const shadow = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!
    const b = drawn(document)!.querySelector('[data-id=B]')!
    expect(b.getAttribute('aria-label')).toBe('Uzel B')
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true }))
    const rename = shadow.querySelector<HTMLInputElement>('.rename')!
    expect(rename.hasAttribute('data-shown')).toBe(true)
    rename.value = 'Konec (vždy)'
    rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n A --> B["Konec (vždy)"]')
    editor.commands.undo()
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n A --> B')
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=B]')!.getAttribute('tabindex')).toBe('0'))
    drawn(document)!.querySelector('[data-id=B]')!.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, composed: true }))
    expect(editor.state.doc.firstChild!.textContent).toBe('flowchart TD\n A --> B\n B --> N3[Nový]')
    // A key on a focused node is the drawing's, never the editor's: the selected block is not deleted or typed over.
    editor.commands.setNodeSelection(0)
    for (const type of ['cut', 'paste']) drawn(document)!.querySelector('[data-id=B]')!.dispatchEvent(new Event(type, { bubbles: true, composed: true, cancelable: true }))
    for (const key of ['Backspace', 'x']) {
      drawn(document)!.querySelector('[data-id=B]')!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true }))
      drawn(document)!.querySelector('[data-id=B]')!.dispatchEvent(new KeyboardEvent('keypress', { key, bubbles: true, composed: true, cancelable: true }))
    }
    expect(editor.state.doc.firstChild!.type.name).toBe('diagram')
  })
  // A press on a node's point is work in the drawing: the keyboard goes there from the source, so the node it adds opens its name, as a
  // message dragged in a sequence diagram does (it stayed in the source and the new node had no name field).
  it('opens the name of a node added by a click on a point while the keyboard was in the source', async () => {
    const { textarea } = await mountedEditor()
    const nodes = (...ids: string[]) => ids.map((id, i) => `<g class="node" data-id="${id}" id="md-diagram-9-flowchart-${id}-${i}"><rect/><text>${id}</text></g>`).join('')
    mermaid.render.mockResolvedValue({ svg: `<svg xmlns="http://www.w3.org/2000/svg">${nodes('A', 'B')}</svg>` })
    textarea.value = 'flowchart TD\n A --> B'; textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=B]')!.getAttribute('tabindex')).toBe('0'))
    textarea.focus()
    const shadow = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!
    drawn(document)!.querySelector('[data-id=B]')!.dispatchEvent(new Event('pointerover', { bubbles: true, composed: true }))
    const port = shadow.querySelector<HTMLElement>('.port[data-side=bottom]')!
    port.setPointerCapture = vi.fn(); port.hasPointerCapture = () => false
    mermaid.render.mockResolvedValue({ svg: `<svg xmlns="http://www.w3.org/2000/svg">${nodes('A', 'B', 'N3')}</svg>` })
    for (const type of ['pointerdown', 'pointerup']) port.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, clientX: 5, clientY: 5, bubbles: true, composed: true }))
    expect(document.activeElement).not.toBe(textarea)
    await vi.waitFor(() => expect([shadow.querySelector('.rename')!.hasAttribute('data-shown'), shadow.activeElement]).toEqual([true, shadow.querySelector('.rename')]))
  })

  // A click on an empty spot of the dialog takes the keyboard to the dialog itself: Ctrl+Z and Ctrl+Shift+Z did nothing there.
  it('undoes and redoes the diagram with the keyboard on the dialog itself', async () => {
    const { input, editor } = await mountedEditor()
    input(`${data.source}\n B --> C`)
    const dialog = document.querySelector('dialog.md-diagram-editor')!
    const press = (init: KeyboardEventInit) => dialog.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
    press({ key: 'z', ctrlKey: true })
    expect(editor.state.doc.firstChild!.textContent).toBe(data.source)
    press({ key: 'Z', ctrlKey: true, shiftKey: true })
    expect(editor.state.doc.firstChild!.textContent).toBe(`${data.source}\n B --> C`)
  })

  it('leaves the keyboard in the source when an undo redraws after a node was added from a focused node', async () => {
    const { textarea, editor } = await mountedEditor()
    const nodes = (...ids: string[]) => ids.map((id, i) => `<g class="node" data-id="${id}" id="md-diagram-9-flowchart-${id}-${i}"><rect/><text>${id}</text></g>`).join('')
    mermaid.render.mockResolvedValue({ svg: `<svg xmlns="http://www.w3.org/2000/svg">${nodes('A', 'B', 'N3')}</svg>` })
    textarea.value = 'flowchart TD\n A --> B'; textarea.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(drawn(document)!.querySelector('[data-id=B]')!.getAttribute('tabindex')).toBe('0'))
    const b = drawn(document)!.querySelector<SVGElement>('[data-id=B]')!
    b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, composed: true }))
    const shadow = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!
    await vi.waitFor(() => expect(shadow.querySelector('.rename')!.hasAttribute('data-shown')).toBe(true))
    shadow.querySelector('.rename')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    textarea.focus()
    const before = drawn(document)
    editor.commands.undo()
    await vi.waitFor(() => expect(drawn(document)).not.toBe(before))
    expect(document.activeElement).toBe(textarea)
  })
  it('opens again while its closing still animates by playing the closing back on the same dialog', async () => {
    const { host, textarea } = await mountedEditor()
    let leave!: () => void
    const reverse = vi.fn()
    const animate = vi.fn(() => ({ finished: new Promise<void>(resolve => { leave = resolve }), cancel() {}, reverse }))
    Object.defineProperty(HTMLDialogElement.prototype, 'animate', { value: animate, configurable: true })
    try {
      const dialog = document.querySelector('dialog.md-diagram-editor')!
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(animate).toHaveBeenCalledTimes(2)
      document.querySelector<HTMLElement>('.md-diagram-foot .md-read-action')!.click()
      // The dialog and its backdrop turn back from where they are; nothing new opens.
      expect(reverse).toHaveBeenCalledTimes(2)
      expect(animate).toHaveBeenCalledTimes(2)
      expect([...document.querySelectorAll('dialog.md-diagram-editor')]).toEqual([dialog])
      expect(document.activeElement).toBe(textarea)
      // The played-back closing ends where the dialog is open: it takes nothing away.
      leave()
      await new Promise(resolve => setTimeout(resolve))
      expect(dialog.isConnected).toBe(true)
      expect(dialog.querySelector('.md-diagram-editor-preview .md-diagram-drawing')).not.toBeNull()
      expect(host.querySelectorAll('.md-diagram-still')).toHaveLength(1)
    } finally { delete (HTMLDialogElement.prototype as { animate?: unknown }).animate }
  })
  it('measures no layout to draw on the page, only in the open editor where the height eases', async () => {
    const measured = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    const stageReads = () => measured.mock.contexts.filter(element => (element as Element).classList.contains('stage')).length
    try {
      // Drawn on the page first (the dialog opens after it), then redrawn in the dialog.
      const { textarea, input, editor } = await mountedEditor()
      expect(stageReads()).toBe(0)
      const before = drawn(document)
      input(`${data.source}\n B --> C`)
      await vi.waitFor(() => expect(drawn(document)).not.toBe(before))
      const inDialog = stageReads()
      expect(inDialog).toBeGreaterThan(0)
      // Closed, a colleague's edit redraws without measuring the page.
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      const shown = drawn(document)
      editor.view.dispatch(editor.state.tr.insertText('flowchart LR\n  X --> Y', 1, editor.state.doc.firstChild!.nodeSize - 1))
      await vi.waitFor(() => expect(drawn(document)).not.toBe(shown))
      expect(stageReads()).toBe(inDialog)
    } finally { measured.mockRestore() }
  })
  // A Gantt chart takes the width of what Mermaid draws it in, a scratch element of no width: every chart came out 300 px wide, its
  // bars and labels over each other. It is drawn as wide as it is shown.
  it('draws a Gantt chart as wide as the drawing is shown', async () => {
    const { input } = await mountedEditor()
    const stage = document.querySelector('.md-diagram-drawing:not(.md-diagram-still)')!.shadowRoot!.querySelector('.stage')!
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 824 })
    input('gantt\n  dateFormat YYYY-MM-DD\n  section Vývoj\n  Návrh :a1, 2026-01-01, 5d')
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ gantt: expect.objectContaining({ useWidth: 824 }) })))
  })

  it('sets the layout and lines as optional fields that typing keeps and Mermaid draws with', async () => {
    const { host, input, editor } = await mountedEditor()
    const press = (group: string, text: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${group}"] button[aria-label^="${group}: ${text}"]`)!.click()
    press('Rozvržení', 'Přehledné'); press('Čáry', 'Pravoúhlé')
    expect(editor.state.doc.firstChild!.attrs.data).toEqual({ version: 1, caption: data.caption, layout: 'elk', curve: 'step' })
    input(`${data.source}\n B --> C`)
    expect(editor.state.doc.firstChild!.attrs.data).toMatchObject({ layout: 'elk', curve: 'step' })
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ layout: 'elk', flowchart: expect.objectContaining({ curve: 'step' }) })))
    // Past ELK's limit the flowchart is drawn classically and says so; the stored choice stays.
    input(`flowchart LR\n${Array.from({ length: 201 }, (_, i) => ` N${i} --> N${i + 1}`).join('\n')}`)
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ layout: 'dagre' })))
    await vi.waitFor(() => expect(document.querySelector('.md-diagram-status')!.textContent).toContain('201 čar'))
    expect(editor.state.doc.firstChild!.attrs.data).toMatchObject({ layout: 'elk' })
    press('Rozvržení', 'Klasické')
    expect(editor.state.doc.firstChild!.attrs.data).not.toHaveProperty('layout')
    // A sequence diagram has neither choice.
    input('sequenceDiagram\n  A->>B: x')
    expect(['Směr', 'Rozvržení', 'Čáry'].map(group => document.querySelector<HTMLElement>(`[aria-label="${group}"]`)!.hidden)).toEqual([true, true, true])
  })
  it('edits in a wide dialog, the page keeping a still copy, and returns the drawing when it closes', async () => {
    const { host, textarea, input, editor } = await mountedEditor()
    const dialog = document.querySelector('dialog.md-diagram-editor')!
    expect(dialog.contains(textarea)).toBe(true)
    expect(dialog.querySelector('.md-diagram-editor-preview .md-diagram-drawing')).not.toBeNull()
    expect(host.querySelector('.md-diagram .md-diagram-still')).not.toBeNull()
    const maximize = dialog.querySelector<HTMLButtonElement>('.md-diagram-editor-tools [aria-label="Maximalizovat editor"]')!
    maximize.click()
    expect(dialog.classList.contains('is-maximized')).toBe(true)
    // A click on a spot that takes no focus (the title, a label in the preview) focuses the dialog itself: the editor stays open.
    dialog.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(document.querySelector('dialog.md-diagram-editor')).toBe(dialog)
    input(`${data.source}\n B --> C`)
    expect(editor.state.doc.firstChild!.textContent).toBe(`${data.source}\n B --> C`)
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(document.querySelector('dialog.md-diagram-editor')).toBeNull())
    expect(host.querySelector('.md-diagram-still')).toBeNull()
    expect(host.querySelector('.md-diagram-visual .md-diagram-drawing')).not.toBeNull()
    expect(host.querySelector<HTMLElement>('.md-diagram .md-diagram-source-editor')!.hidden).toBe(true)
  })
  it('edits a block in a box of its own (a board item) in the same dialog, out of the board zoom', async () => {
    const { host, textarea } = await mountedEditor({ board: true })
    expect(document.querySelector('dialog.md-diagram-editor textarea')).not.toBeNull()
    // Closing it ends the item's editing too (the board hears an Esc from its editor), so the item is at rest and can be dragged.
    const heard: string[] = []
    host.addEventListener('keydown', event => heard.push(event.key))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(heard).toContain('Escape')
    expect(document.querySelector('dialog.md-diagram-editor')).toBeNull()
  })
  it('opens the same dialog to read for a reader, and to edit once writing is allowed', async () => {
    mermaid.render.mockResolvedValue({ svg })
    const controller = createMarkdownEditorController({ profile: 'rich', editable: false, plugins: [createDiagramsPlugin()], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'diagrams', version: 2 }], document: { type: 'doc', content: [createDiagramNode(data)] } } } })
    controllers.push(controller)
    const host = document.createElement('div'); document.body.append(host); controller.attachView(host, { ariaLabel: 'Diagrams' })
    await vi.waitFor(() => expect(drawn(document)).not.toBeNull())
    host.querySelector<HTMLElement>('.md-diagram-foot .md-read-action')!.click()
    const dialog = document.querySelector<HTMLDialogElement>('dialog.md-diagram-editor')!
    // A reader reads the name as the dialog's title; one bar on top, its last button closes.
    expect(dialog.getAttribute('aria-label')).toBe('Postup')
    expect(dialog.querySelector('.md-diagram-editor-head h2')!.textContent).toBe('Postup')
    expect(dialog.querySelector<HTMLElement>('.md-diagram-name')!.hidden).toBe(true)
    expect(dialog.querySelector('textarea')!.readOnly).toBe(true)
    expect(dialog.querySelector<HTMLElement>('.md-diagram-look')!.hidden).toBe(true)
    expect(dialog.querySelector('.md-diagram-editor-tools > :last-child')!.textContent).toBe('Zavřít')
    expect(dialog.querySelector('footer')).toBeNull()
    expect(dialog.querySelector('.md-diagram-editor-hint')!.textContent).toBe('Klik v náhledu skočí na řádek ve zdroji. Esc zavře.')
    controller.setEditable(true)
    await vi.waitFor(() => expect(dialog.getAttribute('aria-label')).toBe('Upravit diagram'))
    expect(dialog.querySelector('textarea')!.readOnly).toBe(false)
    // A writer renames it in place; Hotovo sits where the page source has Použít.
    expect(dialog.querySelector<HTMLElement>('.md-diagram-editor-head h2')!.hidden).toBe(true)
    // The name is one line of inline Markdown, written with the page editor's inline field.
    const name = dialog.querySelector<HTMLElement>('.md-diagram-name')!
    const field = name.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')!
    expect([name.hidden, field.textContent, field.getAttribute('aria-label')]).toEqual([false, 'Postup', 'Název diagramu'])
    expect(dialog.querySelector('.md-diagram-editor-tools > .md-btn-primary')!.textContent).toBe('Hotovo')
    field.editor!.chain().selectAll().insertContent('Schválení ').toggleBold().insertContent('plánu').run()
    expect(controller.getProjection().markdown).toContain('```mermaid caption="Schválení **plánu**"')
    // Read under the drawing: its marks drawn, its plain text the drawing's name.
    expect(host.querySelector('figcaption')!.innerHTML).toBe('Schválení <strong>plánu</strong>')
    expect(dialog.getAttribute('aria-label') === 'Upravit diagram' || dialog.getAttribute('aria-label') === 'Schválení plánu').toBe(true)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(document.activeElement).toBe(dialog.querySelector('textarea')))
  })
  it('stores empty source and closes editing on readonly without accepting late inputs', async () => {
    const { controller, host, textarea, input, editor } = await mountedEditor()
    input('')
    expect(editor.state.doc.firstChild!.textContent).toBe('')
    await vi.waitFor(() => expect(drawn(document)).toBeNull())
    controller.setEditable(false)
    await vi.waitFor(() => expect(document.querySelector<HTMLElement>('.md-diagram-source-editor')!.hidden).toBe(true))
    textarea.value = 'flowchart LR\n Evil --> Saved'; textarea.dispatchEvent(new Event('input'))
    expect(editor.state.doc.firstChild!.textContent).toBe('')
  })
  it('leaves composing Escape and undo to the input method', async () => {
    const { host, textarea, editor } = await mountedEditor()
    const undo = vi.spyOn(editor.commands, 'undo')
    textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    for (const key of ['Escape', 'z']) {
      const event = new KeyboardEvent('keydown', { key, ctrlKey: key === 'z', bubbles: true, cancelable: true })
      textarea.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(undo).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLElement>('.md-diagram-source-editor')!.hidden).toBe(false)
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(document.querySelector<HTMLElement>('.md-diagram-source-editor')!.hidden).toBe(true)
    // Opened by a block click: Escape returns to the block's own „Otevřít diagram“, the diagram still selected in the editor.
    expect(document.activeElement).toBe(host.querySelector('.md-diagram-foot .md-read-action')); expect(editor.state.selection.from).toBe(0)
  })
  // Esc closes the dialog in 160 ms: typing on meanwhile went into the leaving source unseen, and once it had left the browser gave the
  // keyboard back to the page with the block selected, where the next key replaced or deleted the diagram.
  it('takes no keys while it closes and gives the keyboard back to the block, where a key deletes nothing', async () => {
    const { host, textarea, editor } = await mountedEditor()
    let leave!: () => void
    const animate = vi.fn(() => ({ finished: new Promise<void>(resolve => { leave = resolve }), cancel() {}, reverse() {} }))
    Object.defineProperty(HTMLDialogElement.prototype, 'animate', { value: animate, configurable: true })
    try {
      const dialog = document.querySelector<HTMLDialogElement>('dialog.md-diagram-editor')!
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(dialog.inert).toBe(true)
      leave()
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false))
      const open = host.querySelector<HTMLElement>('.md-diagram-foot .md-read-action')!
      expect(document.activeElement).toBe(open)
      // The button is inside the editor: the browser types at the editor's selection (the selected block) wherever the focus is in it.
      expect(document.getSelection()!.rangeCount).toBe(0)
      for (const key of ['Backspace', 'Delete']) open.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      expect(editor.state.doc.firstChild!.textContent).toBe(data.source)
      expect(host.querySelectorAll('.md-diagram')).toHaveLength(1)
      // The block is still the selected one: the next Esc gives the caret back to the text (contract P3), not a third.
      open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect([document.activeElement, editor.state.selection instanceof NodeSelection]).toEqual([editor.view.dom, false])
    } finally { delete (HTMLDialogElement.prototype as { animate?: unknown }).animate }
  })
  // A board of eleven large diagrams opened in one task of 13 s: the drawings ran back to back without the page answering in between.
  // Each is made in a task of its own, the ones in view first.
  it('draws several diagrams each in a task of its own, those in view first', async () => {
    const far = new DOMRect(0, 5000, 600, 300), near = new DOMRect(0, 100, 600, 300)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return this.textContent?.includes('Far') ? far : near })
    const order: string[] = [], ticks: boolean[] = []
    let ticked = true
    mermaid.render.mockImplementation(async (_id: string, source: string) => {
      ticks.push(ticked); ticked = false; setTimeout(() => { ticked = true }, 0)
      order.push(source.includes('Far') ? 'far' : 'near')
      return { svg: `<svg xmlns="http://www.w3.org/2000/svg"><text>${source.includes('Far') ? 'Far' : 'Near'}</text></svg>` }
    })
    const controller = createMarkdownEditorController({ profile: 'rich', plugins: [createDiagramsPlugin()], source: { kind: 'local', value: { format: 'atlas-rich', version: 1, plugins: [{ id: 'diagrams', version: 2 }],
      document: { type: 'doc', content: [createDiagramNode({ ...data, source: 'flowchart LR\n  Far --> X' }), createDiagramNode({ ...data, source: 'flowchart LR\n  Near --> Y' })] } } } })
    controllers.push(controller)
    const host = document.createElement('div'); document.body.append(host); controller.attachView(host, { ariaLabel: 'Diagrams' })
    await vi.waitFor(() => expect(order).toHaveLength(2))
    // The page answered (a task ran) before each drawing, and the one in view went first.
    expect([order, ticks]).toEqual([['near', 'far'], [true, true]])
  })

  it('discards old rendering results after a newer source has been saved', async () => {
    const { host, input } = await mountedEditor()
    const pending: { source: string; resolve: (value: { svg: string }) => void }[] = []
    mermaid.render.mockImplementation((_id, source: string) => new Promise(resolve => { pending.push({ source, resolve }) }))
    input('flowchart LR\n Old --> Result')
    await vi.waitFor(() => expect(pending).toHaveLength(1))
    input('flowchart LR\n New --> Result')
    pending[0]!.resolve({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Old</text></svg>' })
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    expect(drawn(document)!.textContent).not.toContain('Old')
    pending[1]!.resolve({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>New</text></svg>' })
    await vi.waitFor(() => expect(drawn(document)!.textContent).toContain('New'))
  })
  // The source is written in Monaco in the dialog, outside the editor's view, which shares a caret only while it has the focus: a colleague
  // saw nobody in the source. The source is the node's own text, so a caret in it is a document position after the node's start.
  it('shares the caret in the source with collaborators and shows theirs that are in this diagram', async () => {
    let heard = () => {}, ready!: () => void
    source.ready = new Promise<void>(resolve => { ready = resolve })
    const unwatch = vi.fn(), carets: MarkdownOutsideCaret[] = []
    const shared = { publishOutside: vi.fn(), carets: () => carets, watch: vi.fn((listener: () => void) => { heard = listener; return unwatch }) }
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    try {
      const { controller, editor } = await mountedEditor()
      ;(editor.storage as unknown as Record<string, unknown>).collaborationCaret = shared
      ready(); await vi.waitFor(() => expect(shared.watch).toHaveBeenCalled())
      const onCaret = source.options!.onCaret as (caret?: { anchor: number; head: number }) => void
      // The diagram is the document's first node (position 0): its text starts at 1.
      onCaret({ anchor: 2, head: 5 })
      expect(shared.publishOutside).toHaveBeenLastCalledWith({ anchor: 3, head: 6 })
      // Bob is in this diagram's source, Ann in text further on.
      carets.push({ id: 7, name: 'Bob', light: '#111111', dark: '#222222', anchor: 4, head: 4 }, { id: 8, name: 'Ann', light: '#333333', dark: '#444444', anchor: 40, head: 40 })
      heard()
      expect(source.setPeers).toHaveBeenLastCalledWith([{ id: '7', name: 'Bob', light: '#111111', dark: '#222222', offset: 3 }])
      onCaret(undefined)
      expect(shared.publishOutside).toHaveBeenLastCalledWith(undefined)
      controller.destroy()
      expect(unwatch).toHaveBeenCalled()
    } finally { vi.unstubAllGlobals(); source.ready = Promise.resolve() }
  })
  // Mermaid derives a pie's slices from the theme's pale surfaces: they could hardly be told apart. They take the chart palette.
  it('colours a pie’s slices with the editor’s chart palette', async () => {
    await mountedEditor()
    const theme = (mermaid.initialize.mock.calls.at(-1)![0] as { themeVariables: Record<string, string> }).themeVariables
    // As a chart's series: the palette starts over after its eighth colour.
    expect([theme.pie1, theme.pie2, theme.pie8, theme.pie9, theme.pie12]).toEqual(['#3997a9', '#9b8ac4', '#81949a', '#3997a9', '#689c87'])
  })
  it('repaints for changed theme tokens without editing source or losing the inline editor', async () => {
    const { host, textarea, editor } = await mountedEditor()
    const before = editor.getJSON()
    // jsdom does not inherit CSS custom properties; set the computed runtime token explicitly (on the block and the editor around it).
    for (let element = document.querySelector<HTMLElement>('.md-diagram')!.parentElement; element && element !== host.parentElement; element = element.parentElement) element.style.setProperty('--accent-soft', '#ddeeff')
    host.classList.add('updated-theme')
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ themeVariables: expect.objectContaining({ primaryColor: '#ddeeff' }) })))
    expect(editor.getJSON()).toEqual(before)
    expect(document.querySelector('textarea')).toBe(textarea)
    expect(document.activeElement).toBe(textarea)
    // The open dialog takes the new theme with its drawing: a drawing in the new theme on the old one's ground was unreadable.
    expect(document.querySelector<HTMLElement>('dialog.md-diagram-editor')!.style.getPropertyValue('--accent-soft')).toBe('#ddeeff')
  })
  // A board's pan or zoom restyles an ancestor (transform) on every frame: that is no theme change and reads nothing; a token set on
  // an ancestor in a burst of restyles is read once, after the burst has settled.
  it('ignores ancestor restyles that are no theme and reads a token change once after its burst', async () => {
    const { host } = await mountedEditor()
    const parent = document.querySelector<HTMLElement>('.md-diagram')!.parentElement!
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenCalled())
    // Whatever the mounting itself scheduled has settled first.
    await new Promise(resolve => setTimeout(resolve, 300))
    const painted = vi.mocked(mermaid.initialize).mock.calls.length
    // Reading the theme inserts a probe into the diagram (diagramTheme): none may come.
    const probes: Node[] = []
    const watching = new MutationObserver(records => records.forEach(record => probes.push(...record.addedNodes)))
    watching.observe(host, { childList: true, subtree: true })
    for (let frame = 0; frame < 10; frame++) {
      host.style.transform = `translate(${frame}px, 0)`
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(probes).toEqual([])
    // jsdom keeps no custom property in a style attribute's text: the theme changes by a class, as an app's theme switch does. Reading
    // it again adds nothing to the diagram either (a probe there restyled the whole drawing at every class change of an ancestor).
    parent.style.setProperty('--accent-soft', 'rgb(204, 221, 238)')
    host.classList.add('next-theme')
    for (let frame = 0; frame < 10; frame++) {
      host.style.transform = `translate(${frame}px, 1px)`
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    expect(mermaid.initialize).toHaveBeenCalledTimes(painted)
    await vi.waitFor(() => expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ themeVariables: expect.objectContaining({ primaryColor: '#ccddee' }) })))
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(mermaid.initialize).toHaveBeenCalledTimes(painted + 1)
    watching.disconnect()
    // The new drawing itself comes (its still copy on the page), no probe with it.
    expect(probes.filter(node => node.nodeName === 'SPAN')).toEqual([])
  })
})
