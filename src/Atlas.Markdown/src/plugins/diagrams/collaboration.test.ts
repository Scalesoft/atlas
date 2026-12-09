// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import * as Y from 'yjs'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { useCollab } from '../../collab/useCollab'
import { repairLegacyDocument } from '../../engine/legacyDocument'
import type { MarkdownModuleContext } from '../../core'
import { createDiagramsPlugin, type MarkdownDiagramData } from './index'

// The drawing is not under test: the runtime hands out its context, whose update writes the node as the diagram editor does, and
// records the sources its view is shown.
const shown = vi.hoisted(() => ({ contexts: [] as MarkdownModuleContext<MarkdownDiagramData>[], sources: new Map<unknown, string[]>() }))
vi.mock('./runtime', () => ({ diagramRuntime: { render: (context: MarkdownModuleContext<MarkdownDiagramData>) => {
  shown.contexts.push(context)
  return { update: (next: MarkdownModuleContext<MarkdownDiagramData>) => { shown.sources.get(next.editor)?.push(next.data.source) }, destroy() {} }
} } }))

const editors: Editor[] = []
const docs: Y.Doc[] = []
afterEach(() => {
  editors.splice(0).forEach(editor => editor.destroy())
  docs.splice(0).forEach(doc => doc.destroy())
  shown.contexts.length = 0; shown.sources.clear(); document.body.replaceChildren()
})

const diagramPlugin = () => createDiagramsPlugin().create({ profile: 'rich', signal: new AbortController().signal } as never).extensions!
const diagram = (source: string, data: Record<string, unknown> = {}): JSONContent =>
  ({ type: 'diagram', attrs: { data: { version: 1, caption: 'Tok', ...data } }, ...source ? { content: [{ type: 'text', text: source }] } : {} })

function editor(collaboration?: { doc: Y.Doc }) {
  const element = document.createElement('div'); document.body.append(element)
  const collab = collaboration ? useCollab({ documentId: 'diagram-test', user: { id: String(collaboration.doc.clientID), name: 'Test' }, ydoc: collaboration.doc }).extensions : []
  const created = new Editor({ element, extensions: [StarterKit.configure(collaboration ? { undoRedo: false } : {}), ...diagramPlugin(), ...collab] })
  editors.push(created); shown.sources.set(created, [])
  return created
}
function replica(clientID: number, snapshot?: Uint8Array) {
  // Fixed ids: of two concurrent writes of one attribute Yjs keeps the higher client's, so a stale write by Bob (2) would always win.
  const doc = new Y.Doc(); doc.clientID = clientID; docs.push(doc)
  if (snapshot) Y.applyUpdate(doc, snapshot)
  return { doc, editor: editor({ doc }) }
}
function pair(content: JSONContent) {
  const alice = replica(1)
  alice.editor.commands.setContent({ type: 'doc', content: [content, { type: 'paragraph' }] })
  yUndoPluginKey.getState(alice.editor.state)!.undoManager.clear()
  return { alice, bob: replica(2, Y.encodeStateAsUpdate(alice.doc)) }
}
function exchange(a: ReturnType<typeof replica>, b: ReturnType<typeof replica>) {
  const fromA = Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), fromB = Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc))
  Y.applyUpdate(a.doc, fromB); Y.applyUpdate(b.doc, fromA)
}
/** The diagram's data as every reader gets it, its text as `source`. */
const data = (editor: Editor): MarkdownDiagramData => ({ ...editor.state.doc.firstChild!.attrs.data, source: editor.state.doc.firstChild!.textContent })
/** The first diagram's write, as its editor makes it: selected, it draws and gets its context. */
async function writer(editor: Editor) {
  editor.commands.setNodeSelection(0)
  await vi.waitFor(() => expect(shown.contexts.some(context => context.editor === editor)).toBe(true))
  const context = shown.contexts.find(context => context.editor === editor)!
  return (change: Partial<MarkdownDiagramData>, options?: { history?: 'typing' }) => context.update!({ ...data(editor), ...change }, options)
}

describe('a diagram\'s source is document text', () => {
  it('keeps what two people type into one source at once, character by character', async () => {
    const { alice, bob } = pair(diagram('flowchart LR\n  A --> B\n  B --> C'))
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites({ source: 'flowchart LR\n  A --> B2\n  B --> C' }, { history: 'typing' })
    bobWrites({ source: 'flowchart LR\n  A --> B\n  B --> C3' }, { history: 'typing' })
    // Into one line too: Alice at its start, Bob at its end.
    aliceWrites({ source: 'flowchart TD LR\n  A --> B2\n  B --> C' }, { history: 'typing' })
    bobWrites({ source: 'flowchart LR!\n  A --> B\n  B --> C3' }, { history: 'typing' })
    exchange(alice, bob)
    expect(data(alice.editor).source).toBe('flowchart TD LR!\n  A --> B2\n  B --> C3')
    expect(bob.editor.getJSON()).toEqual(alice.editor.getJSON())
  })

  it('keeps the caption and the look apart from the source', async () => {
    const { alice, bob } = pair(diagram('flowchart LR\n  A --> B'))
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites({ caption: 'Schválení', layout: 'elk' })
    bobWrites({ source: 'flowchart LR\n  A --> B\n  B --> C' }, { history: 'typing' })
    exchange(alice, bob)
    for (const { editor } of [alice, bob]) {
      expect(data(editor)).toEqual({ version: 1, caption: 'Schválení', layout: 'elk', source: 'flowchart LR\n  A --> B\n  B --> C' })
      expect(editor.state.doc.firstChild!.attrs.data).not.toHaveProperty('source')
    }
  })

  it('writes a gesture that rewrites two lines as two edits around a colleague\'s typing, one undo step, shown once', async () => {
    const { alice, bob } = pair(diagram('flowchart LR\n  A --> B\n  B --> C\n  C --> D\n  D --> E'))
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    bobWrites({ source: 'flowchart LR\n  A --> B\n  B --> C typed\n  C --> D\n  D --> E' }, { history: 'typing' })
    shown.sources.set(alice.editor, [])
    aliceWrites({ source: 'flowchart LR\n  A --> B1\n  B --> C\n  C --> D1\n  D --> E' })
    // Alice's runtime saw the end of the gesture, not the state between its two edits.
    expect(shown.sources.get(alice.editor)).toEqual(['flowchart LR\n  A --> B1\n  B --> C\n  C --> D1\n  D --> E'])
    exchange(alice, bob)
    expect(data(alice.editor).source).toBe('flowchart LR\n  A --> B1\n  B --> C typed\n  C --> D1\n  D --> E')
    expect(data(bob.editor).source).toBe(data(alice.editor).source)
    const undo = yUndoPluginKey.getState(alice.editor.state)!.undoManager
    expect(undo.undoStack).toHaveLength(1)
    undo.undo()
    expect(data(alice.editor).source).toBe('flowchart LR\n  A --> B\n  B --> C typed\n  C --> D\n  D --> E')
  })

  it('writes a gesture as one edit when a state between its edits would be a source the diagram refuses', async () => {
    // The second line grows before the first one shrinks (last edit first): for a moment the source would be over its 20 000 characters,
    // which the server refuses, ending the session.
    const middle = 'm'.repeat(19_800)
    const { alice } = pair(diagram(`flowchart LR ${'x'.repeat(100)}\n${middle}\nend`))
    const after = `flowchart LR\n${middle}\nend ${'y'.repeat(100)}`
    ;(await writer(alice.editor))({ source: after })
    expect(data(alice.editor).source).toBe(after)
    expect(yUndoPluginKey.getState(alice.editor.state)!.undoManager.undoStack).toHaveLength(1)
  })

  it('shows and writes out no source two valid edits merged into one the diagram refuses', async () => {
    const { alice, bob } = pair(diagram('flowchart LR\n  A --> B\n'))
    const [aliceWrites, bobWrites] = [await writer(alice.editor), await writer(bob.editor)]
    aliceWrites({ source: 'flowchart LR\n  A --> B\n%%' }, { history: 'typing' })
    bobWrites({ source: 'flowchart LR\n  A --> B\n{' }, { history: 'typing' })
    exchange(alice, bob)
    expect(alice.editor.state.doc.firstChild!.textContent).toBe('flowchart LR\n  A --> B\n%%{')
    expect(alice.editor.getText()).not.toContain('%%{')
    expect(alice.editor.getHTML()).not.toContain('%%{')
  })

  it('leaves a live diagram of the old shape to the server: an edit keeps its source in the data, read the same by every peer', async () => {
    const { alice, bob } = pair({ type: 'diagram', attrs: { data: { version: 1, source: 'graph TD\n  A', caption: '' } } })
    expect(repairLegacyDocument(alice.editor.getJSON(), { live: true })).toEqual(alice.editor.getJSON())
    const aliceWrites = await writer(alice.editor)
    aliceWrites({ source: 'graph TD\n  A --> B' })
    exchange(alice, bob)
    for (const { editor } of [alice, bob]) {
      expect(editor.state.doc.firstChild!.childCount).toBe(0)
      expect(editor.state.doc.firstChild!.attrs.data).toEqual({ version: 1, source: 'graph TD\n  A --> B', caption: '' })
    }
  })
})

describe('a diagram stays a diagram', () => {
  const opened = (source = 'flowchart LR\n  A --> B') => {
    const created = editor()
    created.commands.setContent({ type: 'doc', content: [diagram(source), { type: 'paragraph' }] })
    return created
  }
  const textOf = (created: Editor) => created.state.doc.firstChild!.textContent

  it('is not turned into a heading, a paragraph or a code block', () => {
    const created = opened()
    created.commands.setNodeSelection(0)
    created.commands.setHeading({ level: 2 }); created.commands.setParagraph(); created.commands.setCodeBlock()
    expect(created.state.doc.firstChild!.type.name).toBe('diagram')
    expect(textOf(created)).toBe('flowchart LR\n  A --> B')
  })

  it('keeps its type when a range around it is turned into headings: the paragraphs change, the diagram does not', () => {
    const created = editor()
    created.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Před' }] }, diagram('graph TD'), { type: 'paragraph', content: [{ type: 'text', text: 'Za' }] }] })
    created.commands.selectAll()
    created.commands.setHeading({ level: 2 })
    // (The kit adds its trailing paragraph after a last heading.)
    expect(created.getJSON().content!.map(block => block.type).slice(0, 3)).toEqual(['heading', 'diagram', 'heading'])
    expect(created.getJSON().content![1]).toEqual(diagram('graph TD'))
  })

  it('takes a replace in its text only when the diagram accepts the result', () => {
    const created = opened()
    created.view.dispatch(created.state.tr.insertText('C', 22, 23))
    expect(textOf(created)).toBe('flowchart LR\n  A --> C')
    created.view.dispatch(created.state.tr.insertText('<b>C</b>', 22, 23))
    expect(textOf(created)).toBe('flowchart LR\n  A --> C')
  })

  it('stays closed when a paste that ends with it lands inside a paragraph: the text after it stays the paragraph\'s', () => {
    const created = editor()
    created.commands.setContent('<p>Hello world</p>')
    created.commands.setTextSelection(7)
    // jsdom has no ClipboardEvent; view.pasteHTML only passes it on.
    vi.stubGlobal('ClipboardEvent', class extends Event { readonly clipboardData = null })
    try {
      // The diagram as a copy carries it: the editor's own HTML of the node, its source in data-value.
      const copied = editor(); copied.commands.setContent({ type: 'doc', content: [diagram('graph TD', { caption: '' })] })
      created.view.pasteHTML(`<p>Intro</p>${copied.getHTML().match(/<section[\s\S]*?<\/section>/)![0]}`)
    } finally { vi.unstubAllGlobals() }
    const blocks = created.getJSON().content!
    expect(blocks.find(block => block.type === 'diagram')).toEqual(diagram('graph TD', { caption: '' }))
    expect(created.getText()).toContain('world')
    expect(blocks.filter(block => block.type === 'paragraph').map(block => block.content?.map(text => (text as { text?: string }).text).join('') ?? '')).toContain('world')
  })

  it('is not inserted with a text the diagram refuses (the attribute\'s validator cannot see the text)', () => {
    const created = opened()
    created.commands.insertContentAt(created.state.doc.content.size, diagram('<script>alert(1)</script>'))
    expect(created.getJSON().content!.filter(block => block.type === 'diagram')).toHaveLength(1)
    created.commands.insertContentAt(created.state.doc.content.size, diagram('graph TD'))
    expect(created.getJSON().content!.filter(block => block.type === 'diagram')).toHaveLength(2)
  })
})
