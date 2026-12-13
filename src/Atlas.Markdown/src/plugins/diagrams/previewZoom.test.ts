// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachPreviewZoom } from './previewZoom'

afterEach(() => { document.body.replaceChildren() })

const place = (element: Element, x: number, y: number, width: number, height: number) => { element.getBoundingClientRect = () => new DOMRect(x, y, width, height) }

/** The dialog's preview (800 × 600, the drawing's box padded by 28 px) over a drawing of `natural` × natural/4 px. */
function preview(natural = 1600) {
  const pane = document.createElement('div'), visual = document.createElement('div'), host = document.createElement('div'), hint = document.createElement('p')
  // In the open dialog (runtime.ts marks the drawing so); on the page the zoom does nothing at all.
  host.setAttribute('data-zoomed', '')
  visual.style.padding = '28px'; visual.append(host); pane.append(visual, hint); document.body.append(pane)
  Object.defineProperties(pane, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
  place(pane, 0, 0, 800, 600)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', String(natural)); svg.setAttribute('height', String(natural / 4))
  const stage = document.createElement('div'); stage.className = 'stage'; stage.append(svg)
  host.attachShadow({ mode: 'open' }).append(stage)
  // The drawing is as wide as the scale applied says.
  svg.getBoundingClientRect = () => { const width = natural * (Number(host.style.getPropertyValue('--md-preview-scale')) || 1); return new DOMRect(28, 28, width, width / 4) }
  let zoomed = 0, drawn = true
  const zoom = attachPreviewZoom({ pane, host, drawing: () => drawn ? svg : null, zoomed: () => zoomed++, withDrawing: [hint] })
  pane.append(zoom.controls)
  const button = (label: string) => zoom.controls.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`)!
  return { pane, host, svg, hint, zoom, button, scale: () => host.style.getPropertyValue('--md-preview-scale'), zoomed: () => zoomed, undraw: () => { drawn = false } }
}

describe('the diagram dialog\'s preview zoom', () => {
  it('opens fitted to the preview, never above the natural size, then zooms by the board\'s steps', async () => {
    const { button, scale, zoom, zoomed } = preview()
    // Fitted: the room inside the padding (744 × 544) over the natural size, the narrower of the two.
    zoom.reset()
    expect(Number(scale())).toBeCloseTo(744 / 1600, 5)
    expect(button('Skutečná velikost').textContent).toBe('47 %')
    // The next round level up, as on a board.
    button('Přiblížit').click()
    expect(scale()).toBe('0.5')
    // The handles over the drawing are placed anew once the drawing has its new size.
    await Promise.resolve()
    expect(zoomed()).toBe(1)
    button('Oddálit').click(); button('Oddálit').click()
    expect(scale()).toBe('0.1')
    button('Skutečná velikost').click()
    expect(scale()).toBe('1')
    // A small drawing opens at its natural size; „Přizpůsobit oknu“ enlarges it to the room.
    const small = preview(400)
    small.zoom.reset()
    expect(small.scale()).toBe('1')
    small.button('Přizpůsobit oknu').click()
    expect(Number(small.scale())).toBeCloseTo(744 / 400, 5)
  })

  it('fits a new drawing at once when asked, before the redraw measures it and places its handles', () => {
    const { svg, scale, zoom } = preview(400)
    zoom.reset()
    expect(scale()).toBe('1')
    // The redraw (runtime.ts show) appended a wider drawing; its observer would fit it only after the measuring.
    svg.setAttribute('width', '1600'); svg.setAttribute('height', '400')
    zoom.refit()
    expect(Number(scale())).toBeCloseTo(744 / 1600, 5)
  })

  it('zooms with Ctrl and the wheel (a touchpad\'s pinch) and leaves a plain wheel to scrolling', () => {
    const { pane, scale, zoom } = preview(400)
    zoom.reset()
    const wheel = (init: WheelEventInit) => { const event = new WheelEvent('wheel', { cancelable: true, bubbles: true, clientX: 400, clientY: 300, ...init }); pane.dispatchEvent(event); return event }
    expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false)
    expect(scale()).toBe('1')
    expect(wheel({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(Number(scale())).toBeGreaterThan(1.2)
  })

  it('stays within the board\'s limits', () => {
    const { button, scale } = preview(1600)
    for (let step = 0; step < 20; step++) button('Přiblížit').click()
    expect(scale()).toBe('4')
    // At the limit the button says so and keeps the keyboard (a disabled one would drop it).
    expect([button('Přiblížit').disabled, button('Přiblížit').getAttribute('aria-disabled')]).toEqual([false, 'true'])
    for (let step = 0; step < 20; step++) button('Oddálit').click()
    expect(scale()).toBe('0.05')
    // A drawing far wider than the preview fits at the smallest level.
    const wide = preview(40000)
    wide.button('Přizpůsobit oknu').click()
    expect(wide.scale()).toBe('0.05')
  })

  it('shows its controls and the hint only over a drawing, fading', async () => {
    const { zoom, hint, undraw } = preview()
    zoom.reset()
    expect([zoom.controls.hidden, hint.hidden]).toEqual([false, false])
    // The source does not parse and nothing was drawn yet: the preview shows the source, no zoom and no hint over it.
    undraw(); zoom.reset()
    await vi.waitFor(() => expect([zoom.controls.hidden, hint.hidden]).toEqual([true, true]))
  })

  it('measures nothing while the drawing is on the page', async () => {
    const { host, svg, zoom } = preview()
    zoom.release(); host.removeAttribute('data-zoomed')
    let measured = 0
    svg.getBoundingClientRect = () => { measured++; return new DOMRect(0, 0, 100, 25) }
    // A new drawing on the page (the zoom's observer sees the stage change).
    host.shadowRoot!.querySelector('.stage')!.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'))
    await new Promise(resolve => setTimeout(resolve))
    expect(measured).toBe(0)
    expect(host.hasAttribute('data-scaled')).toBe(false)
  })
})
