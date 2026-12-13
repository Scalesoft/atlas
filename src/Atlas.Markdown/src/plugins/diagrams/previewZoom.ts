// The zoom of the diagram dialog's preview: „Přizpůsobit oknu“, out and in by steps, the natural size, and Ctrl with the wheel (a touchpad's
// pinch) around the pointer. Until the reader zooms the preview fits a drawing itself (drawing.css: at most 80 % of its natural size and
// it scrolls); a zoom is a share of the natural size (`--md-preview-scale`), so it holds for every new drawing while the source is typed.
import { animateMarkdownMotion, createIconElement, markdownMotion, type MarkdownIconName } from '../../core'
import { diagramsStrings } from './runtimeStrings'

const MIN = 0.1, MAX = 4, STEP = 1.25

export interface PreviewZoomOptions {
  /** The scrolling preview. */
  readonly pane: HTMLElement
  /** The drawing's host (its shadow root holds the SVG). */
  readonly host: HTMLElement
  readonly drawing: () => SVGSVGElement | null
  /** The drawing has another size: the handles over it are placed anew. */
  readonly zoomed?: () => void
}

export function attachPreviewZoom({ pane, host, drawing, zoomed }: PreviewZoomOptions): { controls: HTMLElement; reset(): void; destroy(): void } {
  const doc = pane.ownerDocument
  const controls = doc.createElement('div'); controls.className = 'md-diagram-zoom'; controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', diagramsStrings.zoomLabel)
  const button = (label: string, icon?: MarkdownIconName) => {
    const element = doc.createElement('button'); element.type = 'button'; element.className = 'md-btn md-diagram-icon-button'
    if (icon) element.append(createIconElement(doc, icon, 16))
    element.title = label; element.setAttribute('aria-label', label); controls.append(element)
    return element
  }
  const out = button(diagramsStrings.zoomOut, 'minus'), actual = button(diagramsStrings.zoomActual(100)), zoomIn = button(diagramsStrings.zoomIn, 'plus'), fit = button(diagramsStrings.zoomFit, 'scan')
  actual.classList.replace('md-diagram-icon-button', 'md-diagram-zoom-level')
  let scale: number | undefined
  const natural = (svg: SVGSVGElement) => ({ width: Number(svg.getAttribute('width')) || 0, height: Number(svg.getAttribute('height')) || 0 })
  /** What is shown: the zoom chosen, else the share of its natural size the preview fitted the drawing to. */
  const shown = () => {
    if (scale !== undefined) return scale
    const svg = drawing(), width = svg ? natural(svg).width : 0
    return svg && width ? svg.getBoundingClientRect().width / width : 1
  }
  // Only in the open dialog (runtime.ts marks the drawing `data-zoomed`): on the page a new drawing measures nothing.
  const sync = () => {
    if (!host.hasAttribute('data-zoomed')) return
    const percent = Math.round(shown() * 100)
    actual.textContent = `${percent} %`
    actual.title = diagramsStrings.zoomActual(percent); actual.setAttribute('aria-label', actual.title)
    // aria-disabled, not disabled: the button keeps the keyboard at a limit (zoom clamps, so a press there changes nothing).
    out.setAttribute('aria-disabled', String(shown() <= MIN)); zoomIn.setAttribute('aria-disabled', String(shown() >= MAX))
  }
  /** Zooms to `next` keeping the point under `at` (screen pixels; the preview's middle by default) where it is; a step moves smoothly. */
  const zoom = (next: number, at?: { x: number; y: number }, smooth = true, min = MIN) => {
    const svg = drawing()
    if (!svg || !natural(svg).width) return
    // Below the smallest step (a fitted wide drawing) a step out stays where it is instead of jumping in.
    next = Math.min(MAX, Math.max(Math.min(min, shown()), next))
    // A step still moving is measured at its end: its transform would skew where the point under the pointer is.
    for (const animation of svg.getAnimations?.() ?? []) animation.cancel()
    const room = pane.getBoundingClientRect(), x = at?.x ?? room.left + room.width / 2, y = at?.y ?? room.top + room.height / 2
    const before = svg.getBoundingClientRect(), fx = before.width ? (x - before.left) / before.width : .5, fy = before.height ? (y - before.top) / before.height : .5
    scale = next
    host.style.setProperty('--md-preview-scale', String(next)); host.setAttribute('data-scaled', '')
    const after = svg.getBoundingClientRect()
    pane.scrollLeft += after.left + fx * after.width - x; pane.scrollTop += after.top + fy * after.height - y
    sync()
    if (!smooth || !after.width) { zoomed?.(); return }
    // The drawing has its new size at once (the scroll follows it); it only grows or shrinks to it from the old one, a transform.
    const placed = svg.getBoundingClientRect(), motion = markdownMotion(pane)
    void animateMarkdownMotion(svg, [{ transform: `scale(${before.width / after.width})`, transformOrigin: `${x - placed.left}px ${y - placed.top}px` }, { transform: 'none', transformOrigin: `${x - placed.left}px ${y - placed.top}px` }],
      { duration: motion.duration('fast'), fill: 'none' }, motion).finished.then(() => zoomed?.(), () => undefined)
  }
  out.onclick = () => zoom(shown() / STEP)
  zoomIn.onclick = () => zoom(shown() * STEP)
  actual.onclick = () => zoom(1)
  fit.onclick = () => {
    const svg = drawing(), size = svg && natural(svg)
    if (!size?.width || !size.height || pane.clientWidth <= 0) return
    const style = doc.defaultView?.getComputedStyle(host.parentElement ?? host)
    const padX = (parseFloat(style?.paddingLeft ?? '') || 0) + (parseFloat(style?.paddingRight ?? '') || 0), padY = (parseFloat(style?.paddingTop ?? '') || 0) + (parseFloat(style?.paddingBottom ?? '') || 0)
    // A drawing many times wider than the preview fits it too, below the smallest step.
    zoom(Math.min((pane.clientWidth - padX) / size.width, (pane.clientHeight - padY) / size.height), undefined, true, 0)
  }
  // Ctrl or ⌘ with the wheel, as a touchpad's pinch arrives: a wheel's notch (100) is about one step, a pinch's small deltas go smoothly.
  const wheel = (event: WheelEvent) => {
    if (!(event.ctrlKey || event.metaKey) || !drawing()) return
    event.preventDefault()
    zoom(shown() * Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * .0045), { x: event.clientX, y: event.clientY }, false)
  }
  pane.addEventListener('wheel', wheel, { passive: false })
  // A new drawing, or the preview resized: the percentage says what is shown now.
  const view = doc.defaultView as (Window & typeof globalThis) | null
  const resized = view?.ResizeObserver ? new view.ResizeObserver(() => sync()) : undefined
  resized?.observe(pane)
  const stage = host.shadowRoot?.querySelector('.stage'), redrawn = view?.MutationObserver && stage ? new view.MutationObserver(() => sync()) : undefined
  if (stage) redrawn?.observe(stage, { childList: true })
  sync()
  return {
    controls,
    /** Back to the preview's own fitting (the dialog opens so). */
    reset: () => { scale = undefined; host.style.removeProperty('--md-preview-scale'); host.removeAttribute('data-scaled'); sync() },
    destroy: () => { pane.removeEventListener('wheel', wheel); resized?.disconnect(); redrawn?.disconnect() },
  }
}
