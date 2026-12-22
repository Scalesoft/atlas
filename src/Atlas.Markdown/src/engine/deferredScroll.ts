import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/**
 * ProseMirror scrolls the caret into view inside the transaction, right after the DOM changed: on every keystroke that forced a
 * layout and then measured each scroll parent (~20 reads, J12.5), and again for a collaborator's change that keeps the caret in
 * view. Here the transactions of a frame share one scroll in the next animation frame, after this task's other writes and before
 * paint, so the caret never shows outside the view; ProseMirror still scrolls only when the caret is near an edge.
 *
 * What the host lays over the bottom of the page (a phone's action bar) is the editor element's CSS `scroll-margin-bottom`, which the
 * browser itself applies only to its own scrolling: the caret stops above it.
 */
export const DeferredScrollToSelection = Extension.create({
  name: 'markdownDeferredScroll',
  addProseMirrorPlugins() {
    let frame = 0, scrolling = false, dom: HTMLElement | undefined
    const covered = () => dom ? parseFloat(dom.ownerDocument.defaultView?.getComputedStyle(dom).scrollMarginBottom ?? '') || 0 : 0
    // Read by ProseMirror at each scroll; 0 and 5 are its own defaults.
    const sides = (own: number) => ({ top: own, left: own, right: own, get bottom() { return own + covered() } })
    return [new Plugin({
      key: new PluginKey('markdownDeferredScroll'),
      props: {
        scrollThreshold: sides(0),
        scrollMargin: sides(5),
        handleScrollToSelection(view) {
          if (scrolling || typeof requestAnimationFrame !== 'function') return false
          frame ||= requestAnimationFrame(() => {
            frame = 0
            if (view.isDestroyed) return
            scrolling = true
            // shortcut: scrollToSelection is ProseMirror's own (internal) scroll, the only way to keep its scroll margins and parents.
            try { (view as EditorView & { scrollToSelection(): void }).scrollToSelection() } finally { scrolling = false }
          })
          return true
        },
      },
      view(view) {
        dom = view.dom
        return { destroy() { if (frame) cancelAnimationFrame(frame); frame = 0 } }
      },
    })]
  },
})
