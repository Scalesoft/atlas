// Part of the eager `@atlas/markdown/source` entry: plain DOM, no Monaco.
export const SOURCE_EDITOR_LOADING = 'Načítá se editor zdroje…'

/**
 * The type and rhythm of a source editor, shared by the skeleton and Monaco (passed to the lazy chunk), so the swap moves
 * nothing. The font is the host's monospace (`--font-mono`): the source reads in the type of the page's code.
 */
export interface SourceLook {
  readonly fontFamily: string
  readonly fontSize: number
  readonly lineHeight: number
  /** Space above the first and below the last line. */
  readonly padding: number
}

const fallbackFont = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
export function sourceLook(host: HTMLElement): SourceLook {
  const font = host.ownerDocument.defaultView?.getComputedStyle(host).getPropertyValue('--font-mono').trim()
  return { fontFamily: font || fallbackFont, fontSize: 13, lineHeight: 20, padding: 12 }
}

/** Monaco's gutter as editor.ts sets it up: at least three digits, then 10 px of line decorations and 16 px of folding. */
export const SOURCE_LINE_NUMBER_DIGITS = 3
const DECORATIONS_WIDTH = 10 + 16

/**
 * A static, read-only rendering of the source shown until Monaco is ready, laid out like Monaco (numbered lines that wrap,
 * gutter, type, padding), so the editor fades in over it without a jump. The loading status appears only when loading
 * takes longer than ~300 ms, in the corner, never pushing the text. A host that already reports the loading itself (an
 * ancestor with `aria-busy="true"` owning its own `role="status"`, like `MarkdownSourcePanel`) gets the visual skeleton
 * only, so exactly one status speaks. Returns the remover.
 */
export function showSourceSkeleton(host: HTMLElement, value: string, loading = SOURCE_EDITOR_LOADING, options: { look?: SourceLook; glyphMargin?: boolean } = {}): () => void {
  const doc = host.ownerDocument
  const look = options.look ?? sourceLook(host)
  const skeleton = doc.createElement('div')
  skeleton.className = 'md-source-skeleton'
  const announced = !host.closest('[aria-busy="true"]')
  if (announced) {
    skeleton.setAttribute('role', 'status')
    skeleton.setAttribute('aria-busy', 'true')
  }
  const digits = Math.max(SOURCE_LINE_NUMBER_DIGITS, String(value.split('\n').length).length)
  const gutter = `calc(${options.glyphMargin ? look.lineHeight : 0}px + ${digits}ch)`
  skeleton.style.cssText = `position:absolute;inset:0;margin:0;overflow:hidden;box-sizing:border-box;padding-top:${look.padding}px;background:inherit;font:${look.fontSize}px/${look.lineHeight}px ${look.fontFamily};`
  // Numbers come from a counter, so the text of the <pre> stays the source itself.
  const style = doc.createElement('style')
  style.textContent = `.md-source-skeleton pre>div{display:grid;grid-template-columns:${gutter} 1fr;column-gap:${DECORATIONS_WIDTH}px;counter-increment:md-source-line}`
    + `.md-source-skeleton pre>div::before{content:counter(md-source-line);text-align:right;color:var(--text-dim, #586574);opacity:.7}`
  const text = doc.createElement('pre')
  text.setAttribute('aria-hidden', 'true')
  text.style.cssText = 'margin:0;padding-right:14px;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;color:var(--text, #17212b);counter-reset:md-source-line;'
  // Only what fits on screen; a 512 KiB source must not cost layout time here.
  for (const line of value.split('\n', 80)) {
    const row = doc.createElement('div')
    row.textContent = line
    text.append(row)
  }
  const label = doc.createElement('span')
  label.style.cssText = 'position:absolute;top:6px;right:16px;font:12px/1.4 var(--font-sans, inherit);color:var(--text-dim, #586574);'
  const timer = announced ? setTimeout(() => { label.textContent = loading }, 300) : undefined
  skeleton.append(style, text, label)
  const position = host.style.position
  if (doc.defaultView?.getComputedStyle(host).position === 'static') host.style.position = 'relative'
  host.append(skeleton)
  return () => {
    clearTimeout(timer)
    if (skeleton.isConnected) { skeleton.remove(); host.style.position = position }
  }
}
