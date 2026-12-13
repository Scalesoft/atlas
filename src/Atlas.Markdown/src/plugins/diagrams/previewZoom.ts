// The zoom of the diagram dialog's preview: „Přizpůsobit oknu“, out and in by the board's round levels, the natural size, and Ctrl with
// the wheel (a touchpad's pinch) around the pointer. The dialog opens with the drawing fitted to the preview, never above its natural size
// (as a board opens), and keeps fitting each new drawing while the source is typed until the reader zooms; a zoom is a share of the
// natural size (`--md-preview-scale`), so it then holds for every new drawing.
import { animateMarkdownMotion, clampZoom, createIconElement, formatMarkdownPercent, markdownMotion, MAX_ZOOM, MIN_ZOOM, zoomStep, type MarkdownIconName } from '../../core'
import { diagramsStrings } from './runtimeStrings'

export interface PreviewZoomOptions {
  /** The scrolling preview. */
  readonly pane: HTMLElement
  /** The drawing's host (its shadow root holds the SVG). */
  readonly host: HTMLElement
  readonly drawing: () => SVGSVGElement | null
  /** The drawing has another size: the handles over it are placed anew. */
  readonly zoomed?: () => void
  /** Shown only over a drawing, as the controls are (the hint about its handles); over the bare source there is nothing to zoom or click. */
  readonly withDrawing?: readonly HTMLElement[]
}

export function attachPreviewZoom({ pane, host, drawing, zoomed, withDrawing = [] }: PreviewZoomOptions): { controls: HTMLElement; reset(): void; refit(): void; release(): void; destroy(): void } {
  const doc = pane.ownerDocument
  const controls = doc.createElement('div'); controls.className = 'md-diagram-zoom'; controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', diagramsStrings.zoomLabel)
  const button = (label: string, icon?: MarkdownIconName) => {
    const element = doc.createElement('button'); element.type = 'button'; element.className = 'md-btn md-diagram-icon-button'
    if (icon) element.append(createIconElement(doc, icon, 16))
    element.title = label; element.setAttribute('aria-label', label); controls.append(element)
    return element
  }
  const out = button(diagramsStrings.zoomOut, 'minus'), actual = button(diagramsStrings.zoomActual(formatMarkdownPercent(100))), zoomIn = button(diagramsStrings.zoomIn, 'plus'), fit = button(diagramsStrings.zoomFit, 'scan')
  actual.classList.replace('md-diagram-icon-button', 'md-diagram-zoom-level')
  /** The zoom the reader chose; none while the preview fits the drawing itself. */
  let scale: number | undefined
  const natural = (svg: SVGSVGElement) => ({ width: Number(svg.getAttribute('width')) || 0, height: Number(svg.getAttribute('height')) || 0 })
  /** The share of its natural size that shows the drawing whole in the room inside the drawing's padding, at most `max`. */
  const fitted = (max: number) => {
    const svg = drawing(), size = svg && natural(svg)
    if (!size?.width || !size.height || pane.clientWidth <= 0) return undefined
    const style = doc.defaultView?.getComputedStyle(host.parentElement ?? host)
    const padX = (parseFloat(style?.paddingLeft ?? '') || 0) + (parseFloat(style?.paddingRight ?? '') || 0), padY = (parseFloat(style?.paddingTop ?? '') || 0) + (parseFloat(style?.paddingBottom ?? '') || 0)
    return clampZoom(Math.min((pane.clientWidth - padX) / size.width, (pane.clientHeight - padY) / size.height, max))
  }
  const apply = (value: number) => { host.style.setProperty('--md-preview-scale', String(value)); host.setAttribute('data-scaled', '') }
  const shown = () => scale ?? fitted(1) ?? 1
  // The controls and the hint come and go with the drawing, fading (they would otherwise blink in and out over the source).
  let away = false
  const show = (hide: boolean) => {
    if (away === hide) return
    away = hide
    const motion = markdownMotion(pane)
    for (const element of [controls, ...withDrawing]) {
      if (!hide) element.hidden = false
      void animateMarkdownMotion(element, hide ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { duration: motion.duration('fast'), fill: 'none' }, motion)
        .finished.then(() => { if (away) element.hidden = true }, () => undefined)
    }
  }
  // Only in the open dialog (runtime.ts marks the drawing `data-zoomed`): on the page a new drawing measures nothing.
  const sync = () => {
    if (!host.hasAttribute('data-zoomed')) return
    const hidden = !drawing()
    show(hidden)
    if (hidden) return
    if (scale === undefined) { const value = fitted(1); if (value !== undefined) apply(value) }
    const percent = formatMarkdownPercent(Math.round(shown() * 100))
    actual.textContent = percent
    actual.title = diagramsStrings.zoomActual(percent); actual.setAttribute('aria-label', actual.title)
    // aria-disabled, not disabled: the button keeps the keyboard at a limit (zoom clamps, so a press there changes nothing).
    out.setAttribute('aria-disabled', String(shown() <= MIN_ZOOM)); zoomIn.setAttribute('aria-disabled', String(shown() >= MAX_ZOOM))
  }
  /** Zooms to `next` keeping the point under `at` (screen pixels; the preview's middle by default) where it is; a step moves smoothly. */
  const zoom = (next: number, at?: { x: number; y: number }, smooth = true) => {
    const svg = drawing()
    if (!svg || !natural(svg).width) return
    next = clampZoom(next)
    // A step still moving is measured at its end: its transform would skew where the point under the pointer is.
    for (const animation of svg.getAnimations?.() ?? []) animation.cancel()
    const room = pane.getBoundingClientRect(), x = at?.x ?? room.left + room.width / 2, y = at?.y ?? room.top + room.height / 2
    const before = svg.getBoundingClientRect(), fx = before.width ? (x - before.left) / before.width : .5, fy = before.height ? (y - before.top) / before.height : .5
    scale = next
    apply(next)
    const after = svg.getBoundingClientRect()
    pane.scrollLeft += after.left + fx * after.width - x; pane.scrollTop += after.top + fy * after.height - y
    sync()
    if (!smooth || !after.width) { zoomed?.(); return }
    // The drawing has its new size at once (the scroll follows it); it only grows or shrinks to it from the old one, a transform, in the
    // board's time for a change of its view.
    const placed = svg.getBoundingClientRect(), motion = markdownMotion(pane)
    void animateMarkdownMotion(svg, [{ transform: `scale(${before.width / after.width})`, transformOrigin: `${x - placed.left}px ${y - placed.top}px` }, { transform: 'none', transformOrigin: `${x - placed.left}px ${y - placed.top}px` }],
      { duration: motion.duration('slow'), fill: 'none' }, motion).finished.then(() => zoomed?.(), () => undefined)
  }
  out.onclick = () => zoom(zoomStep(shown(), -1))
  zoomIn.onclick = () => zoom(zoomStep(shown(), 1))
  actual.onclick = () => zoom(1)
  // As a board's „fit“: a small drawing grows to the room too.
  fit.onclick = () => { const value = fitted(MAX_ZOOM); if (value !== undefined) zoom(value) }
  // Ctrl or ⌘ with the wheel, as a touchpad's pinch arrives: a wheel's notch (100) is about one step, a pinch's small deltas go smoothly.
  const wheel = (event: WheelEvent) => {
    if (!(event.ctrlKey || event.metaKey) || !drawing()) return
    event.preventDefault()
    zoom(shown() * Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * .0045), { x: event.clientX, y: event.clientY }, false)
  }
  pane.addEventListener('wheel', wheel, { passive: false })
  // A new drawing, or the preview resized: fitted anew (until the reader zooms), and the percentage says what is shown now.
  const view = doc.defaultView as (Window & typeof globalThis) | null
  const resized = view?.ResizeObserver ? new view.ResizeObserver(() => sync()) : undefined
  resized?.observe(pane)
  const stage = host.shadowRoot?.querySelector('.stage'), redrawn = view?.MutationObserver && stage ? new view.MutationObserver(() => sync()) : undefined
  if (stage) redrawn?.observe(stage, { childList: true })
  sync()
  return {
    controls,
    /** The drawing fitted to the preview again (the dialog opens so). */
    reset: () => { scale = undefined; sync() },
    /** A new drawing fitted now (the redraw measures it and places its handles next; the stage's observer would come after). */
    refit: () => sync(),
    /** The drawing back on the page: the page's own fitting. */
    release: () => { scale = undefined; host.style.removeProperty('--md-preview-scale'); host.removeAttribute('data-scaled') },
    destroy: () => { pane.removeEventListener('wheel', wheel); resized?.disconnect(); redrawn?.disconnect() },
  }
}
