// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import { CollaborationCarets } from './carets'
import { markdownOutsideCarets } from '../core'

const editors: Editor[] = []
afterEach(() => { editors.splice(0).forEach(editor => editor.destroy()) })

/** Two people on one document: their Yjs documents and awareness states pass to each other as a provider would pass them. */
function pair() {
  const docs = [new Y.Doc(), new Y.Doc()] as const, presence = docs.map(doc => new Awareness(doc))
  // Ana's edits can be held back (her caret arrives before the edit it points into, as over a network); `release` delivers them.
  let holding = false
  const held: Uint8Array[] = []
  docs[0].on('update', (update: Uint8Array, origin: unknown) => { if (origin !== 'peer') { if (holding) held.push(update); else Y.applyUpdate(docs[1], update, 'peer') } })
  docs[1].on('update', (update: Uint8Array, origin: unknown) => { if (origin !== 'peer') Y.applyUpdate(docs[0], update, 'peer') })
  presence.forEach((awareness, index) => awareness.on('update', ({ added, updated, removed }: Record<string, number[]>, origin: unknown) => {
    if (origin !== 'peer') applyAwarenessUpdate(presence[1 - index]!, encodeAwarenessUpdate(awareness, [...added!, ...updated!, ...removed!]), 'peer')
  }))
  const people = [{ name: 'Ana', color: '#2f6fdb' }, { name: 'Bob', color: '#c0392b' }]
  const [ana, bob] = docs.map((doc, index) => new Editor({ extensions: [
    StarterKit.configure({ undoRedo: false }), Collaboration.configure({ document: doc, field: 'default' }),
    CollaborationCarets.configure({ provider: { awareness: presence[index]! }, user: people[index]! }),
  ] }))
  editors.push(ana!, bob!)
  ana!.commands.setContent('<p>flowchart LR</p>')
  const outside = (editor: Editor) => markdownOutsideCarets(editor)!
  let sent = 0
  presence[0]!.on('update', (_: unknown, origin: unknown) => { if (origin !== 'peer') sent++ })
  return { ana: ana!, bob: bob!, outside, hold: () => { holding = true }, release: () => { holding = false; held.splice(0).forEach(update => Y.applyUpdate(docs[1], update, 'peer')) }, sent: () => sent }
}

// A diagram's source is written in Monaco in a dialog, outside the editor's view, which publishes a caret only while it has the focus:
// a colleague saw nobody in the source.
it('publishes a caret from outside the editor’s view and shows it to a colleague where the text moved it, until it is taken back', () => {
  const { ana, bob, outside } = pair()
  outside(ana).publishOutside({ anchor: 3, head: 5 })
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ name: 'Ana', anchor: 3, head: 5, light: '#2f6fdb' })])
  // Ana's typing reaches the document while her editor's view has no focus: its own caret publishing leaves hers alone.
  ana.view.dispatch(ana.state.tr.insertText('%% ', 1))
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ anchor: 6, head: 8 })])
  // Bob's text before it moves it along.
  bob.view.dispatch(bob.state.tr.insertText('AB', 1))
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ anchor: 8, head: 10 })])
  let heard = 0
  const stop = outside(bob).watch(() => heard++)
  outside(ana).publishOutside(undefined)
  expect(outside(bob).carets()).toEqual([])
  expect(heard).toBeGreaterThan(0)
  stop()
})

// Over a network a caret often arrives before the edit it points into: until the edit arrives it stays where it was, instead of blinking
// out and in while the colleague types (as on the page, decorations above). The same caret again is not sent again.
it('keeps a colleague’s caret where it was until the edit it points into arrives, and sends an unchanged caret once', () => {
  const { ana, bob, outside, hold, release, sent } = pair()
  outside(ana).publishOutside({ anchor: 3, head: 3 })
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ anchor: 3, head: 3 })])
  const once = sent()
  outside(ana).publishOutside({ anchor: 3, head: 3 })
  expect(sent()).toBe(once)
  hold()
  ana.view.dispatch(ana.state.tr.insertText('XYZ', 3))
  outside(ana).publishOutside({ anchor: 5, head: 5 })
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ anchor: 3, head: 3 })])
  release()
  expect(outside(bob).carets()).toEqual([expect.objectContaining({ anchor: 5, head: 5 })])
})
