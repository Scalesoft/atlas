// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createMarkdownEditorController } from '../core'
import { editorForController } from '../core/internal'

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren() })

it('keeps the caret above what the host lays over the bottom of the page: the editor\'s scroll-margin-bottom, read at each scroll', () => {
  const controller = createMarkdownEditorController({ profile: 'rich', source: { kind: 'local', value: { format: 'atlas-rich', version: 1, document: { type: 'doc', content: [{ type: 'paragraph' }] } } } })
  const host = document.createElement('div'); document.body.append(host)
  controller.attachView(host, { ariaLabel: 'Editor' })
  const { view } = editorForController(controller)!
  let margin = '80px'
  const computed = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => element === view.dom ? { scrollMarginBottom: margin } as CSSStyleDeclaration : computed(element, pseudo))
  // ProseMirror's own shape of the two props (prosemirror-view scrollRectIntoView): how near the edge, and how far from it.
  const side = (name: 'scrollThreshold' | 'scrollMargin') => view.someProp(name) as { top: number; bottom: number }
  expect([side('scrollThreshold').bottom, side('scrollMargin').bottom, side('scrollThreshold').top, side('scrollMargin').top]).toEqual([80, 85, 0, 5])
  margin = '0px'
  expect([side('scrollThreshold').bottom, side('scrollMargin').bottom]).toEqual([0, 5])
  controller.destroy()
})
