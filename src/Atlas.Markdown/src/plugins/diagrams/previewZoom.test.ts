// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { attachPreviewZoom } from './previewZoom'

afterEach(() => { document.body.replaceChildren() })

const place = (element: Element, x: number, y: number, width: number, height: number) => { element.getBoundingClientRect = () => new DOMRect(x, y, width, height) }

/** The dialog's preview (800 × 600, the drawing's box padded by 28 px) over a drawing of 1600 × 400 at its natural size, shown at `shown` px wide. */
function preview(shown = 1280, natural = 1600) {
  const pane = document.createElement('div'), visual = document.createElement('div'), host = document.createElement('div')
  // In the open dialog (runtime.ts marks the drawing so); on the page the zoom does nothing at all.
  host.setAttribute('data-zoomed', '')
  visual.style.padding = '28px'; visual.append(host); pane.append(visual); document.body.append(pane)
  Object.defineProperties(pane, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  place(pane, 0, 0, 800, 600)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', String(natural)); svg.setAttribute('height', String(natural / 4))
  const stage = document.createElement('div'); stage.className = 'stage'; stage.append(svg)
  host.attachShadow({ mode: 'open' }).append(stage)
  place(svg, 28, 28, shown, shown / 4)
  let zoomed = 0
  const zoom = attachPreviewZoom({ pane, host, drawing: () => svg, zoomed: () => zoomed++ })
  pane.append(zoom.controls)
  const button = (label: string) => zoom.controls.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!
  return { pane, host, svg, zoom, button, scale: () => host.style.getPropertyValue('--md-preview-scale'), zoomed: () => zoomed }
}

describe('the diagram dialog\'s preview zoom', () => {
  it('fits the drawing to the preview, zooms in and out by steps from what is shown and back to its natural size', async () => {
    const { button, scale, host, zoom, zoomed } = preview()
    // Shown at 1280 of 1600 px: 80 %, the preview's own fitting until the reader zooms.
    expect([host.hasAttribute('data-scaled'), button('Skutečná velikost').textContent]).toEqual([false, '80 %'])
    button('Přiblížit').click()
    expect([host.hasAttribute('data-scaled'), scale()]).toEqual([true, '1'])
    // The handles over the drawing are placed anew once the drawing has its new size.
    await Promise.resolve()
    expect(zoomed()).toBe(1)
    button('Oddálit').click(); button('Oddálit').click()
    expect(Number(scale())).toBeCloseTo(0.64, 5)
    // Fitted: the room inside the padding (744 × 544) over the natural size, the narrower of the two.
    button('Přizpůsobit oknu').click()
    expect(Number(scale())).toBeCloseTo(744 / 1600, 5)
    button('Skutečná velikost').click()
    expect(scale()).toBe('1')
    // Released, the preview is the page's drawing again.
    zoom.reset()
    expect(host.hasAttribute('data-scaled')).toBe(false)
  })

  it('zooms with Ctrl and the wheel (a touchpad\'s pinch) and leaves a plain wheel to scrolling', () => {
    const { pane, scale } = preview(1600)
    const wheel = (init: WheelEventInit) => { const event = new WheelEvent('wheel', { cancelable: true, bubbles: true, clientX: 400, clientY: 300, ...init }); pane.dispatchEvent(event); return event }
    expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false)
    expect(scale()).toBe('')
    expect(wheel({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(Number(scale())).toBeGreaterThan(1.2)
  })

  it('stays within its limits', () => {
    const { button, scale } = preview(1600)
    for (let step = 0; step < 20; step++) button('Přiblížit').click()
    expect(scale()).toBe('4')
    // At the limit the button says so and keeps the keyboard (a disabled one would drop it).
    expect([button('Přiblížit').disabled, button('Přiblížit').getAttribute('aria-disabled')]).toEqual([false, 'true'])
  })

  it('fits a drawing far wider than the preview below the smallest step', () => {
    const { button, scale } = preview(1280, 16000)
    button('Přizpůsobit oknu').click()
    expect(Number(scale())).toBeCloseTo(744 / 16000, 5)
  })

  it('measures nothing while the drawing is on the page', async () => {
    const { host, svg, zoom } = preview()
    zoom.reset(); host.removeAttribute('data-zoomed')
    let measured = 0
    svg.getBoundingClientRect = () => { measured++; return new DOMRect(0, 0, 100, 25) }
    // A new drawing on the page (the zoom's observer sees the stage change).
    host.shadowRoot!.querySelector('.stage')!.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    await new Promise(resolve => setTimeout(resolve))
    expect(measured).toBe(0)
  })
})
