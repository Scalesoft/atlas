// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { attachPreviewZoom } from './previewZoom'

afterEach(() => { document.body.replaceChildren() })

const place = (element: Element, x: number, y: number, width: number, height: number) => { element.getBoundingClientRect = () => new DOMRect(x, y, width, height) }

/** The dialog's preview (800 × 600, the drawing's box padded by 28 px) over a drawing of 1600 × 400 at its natural size, shown at `shown` px wide. */
function preview(shown = 1280) {
  const pane = document.createElement('div'), visual = document.createElement('div'), host = document.createElement('div')
  visual.style.padding = '28px'; visual.append(host); pane.append(visual); document.body.append(pane)
  Object.defineProperties(pane, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  place(pane, 0, 0, 800, 600)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', '1600'); svg.setAttribute('height', '400')
  host.attachShadow({ mode: 'open' }).append(svg)
  place(svg, 28, 28, shown, shown / 4)
  const zoom = attachPreviewZoom({ pane, host, drawing: () => svg })
  pane.append(zoom.controls)
  const button = (label: string) => zoom.controls.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!
  return { pane, host, svg, zoom, button, scale: () => host.style.getPropertyValue('--md-preview-scale') }
}

describe('the diagram dialog\'s preview zoom', () => {
  it('fits the drawing to the preview, zooms in and out by steps from what is shown and back to its natural size', () => {
    const { button, scale, host, zoom } = preview()
    // Shown at 1280 of 1600 px: 80 %, the preview's own fitting until the reader zooms.
    expect([host.hasAttribute('data-scaled'), button('Skutečná velikost').textContent]).toEqual([false, '80 %'])
    button('Přiblížit').click()
    expect([host.hasAttribute('data-scaled'), scale()]).toEqual([true, '1'])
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
    expect(button('Přiblížit').disabled).toBe(true)
  })
})
