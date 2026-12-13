/** The zoom of every zoomable surface, a board (Atlas's boardViewport.ts) and a diagram's preview alike: one minimum, one maximum and the
 * round levels the − and + buttons step through. */
export const MIN_ZOOM = 0.05, MAX_ZOOM = 4
const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/** The next round zoom level up or down from `zoom`. */
export function zoomStep(zoom: number, direction: 1 | -1): number {
  const next = direction > 0 ? STEPS.find(step => step > zoom + 1e-6) : [...STEPS].reverse().find(step => step < zoom - 1e-6)
  return next ?? (direction > 0 ? MAX_ZOOM : MIN_ZOOM)
}
