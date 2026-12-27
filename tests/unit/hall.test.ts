import { describe, expect, it } from 'vitest'
import { LIGHTS } from '../../src/lib/types'
import { detailFor, doorBox, doorsFor, homeFor, light, project } from '../../src/scene/hall'

describe('where things land on screen', () => {
  const sizes = [
    [1280, 720],
    [1707, 1067],
    [2560, 1080],
    [1024, 768],
  ]
  it.each(sizes.flatMap(([w, h]) => [2, 3, 4].map((n) => [n, w, h])))(
    '%i doors fit at %i × %i',
    (n, w, h) => {
      const doors = doorsFor(n),
        view = { doors, cam: homeFor(doors, w, h) },
        boxes = doors.map((_, i) => doorBox(i, view, w, h))
      expect(boxes[0].left).toBeGreaterThan(195) // wall for a note
      for (const [i, b] of boxes.entries()) {
        expect(b.left + b.width).toBeLessThan(boxes[i + 1]?.left ?? w - 195)
        expect(b.top).toBeGreaterThan(110) // space for the name above
        expect(b.top + b.height).toBeLessThan(h - 110) // and the buttons below
      }
    },
  )
  it('is symmetrical about the middle', () => {
    for (const n of [2, 3, 4]) {
      const doors = doorsFor(n),
        cam = homeFor(doors, 1000, 800),
        x = doors.map((d) => project(d, 1, { cam }, 1000, 800).x)
      expect(x[0] + x.at(-1)!).toBeCloseTo(1000)
    }
  })
})
it('turns a colour into light', () => {
  expect(light('#ffffff')).toEqual([1, 1, 1])
  expect(light('#000000', 3)).toEqual([0, 0, 0])
  expect(light('#808080')[0]).toBeCloseTo(0.216, 2)
  for (const l of Object.values(LIGHTS)) expect(l.top + l.low).toMatch(/^#[\da-f]{6}#[\da-f]{6}$/)
})
it('draws in full on a fast computer, and softer on a slow one', () => {
  const screen = 2560 * 1600
  expect(detailFor(0.5 / (1707 * 1067 * 4), screen)).toEqual([1, 4]) // a gaming laptop
  expect(detailFor(0, screen)).toEqual([1, 4])
  expect(detailFor(1e-6, screen)[1]).toBe(1)
  expect(detailFor(1, screen)).toEqual([0.18, 1]) // no graphics card at all
})
