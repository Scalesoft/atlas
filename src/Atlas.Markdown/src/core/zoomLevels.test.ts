import { describe, expect, it } from 'vitest'
import { clampZoom, MAX_ZOOM, MIN_ZOOM, zoomStep } from './zoomLevels'

describe('the zoom levels of a board and a diagram\'s preview', () => {
  it('steps to the next round level and stops at the limits', () => {
    expect([zoomStep(1, 1), zoomStep(1, -1), zoomStep(0.8, -1), zoomStep(0.8, 1)]).toEqual([1.25, 0.75, 0.75, 1])
    expect([zoomStep(MAX_ZOOM, 1), zoomStep(MIN_ZOOM, -1), zoomStep(0.01, 1)]).toEqual([4, 0.05, 0.05])
    expect([clampZoom(9), clampZoom(0), clampZoom(0.3)]).toEqual([4, 0.05, 0.3])
  })
})
