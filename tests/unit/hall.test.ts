import { describe, expect, it } from 'vitest'
import { LIGHTS } from '../../src/lib/types'
import { detailFor, doorBox, DOOR_X, HOME, light, project } from '../../src/scene/hall'
import { ROOM_COUNT } from '../../src/scene/shader'

describe('where things land on screen', () => {
  const view = { cam: HOME }
  it.each([
    [1280, 720],
    [1707, 1067],
    [2560, 1080],
    [1024, 768],
  ])('both doors and their signs fit at %i × %i', (w, h) => {
    for (let i = 0; i < ROOM_COUNT; i++) {
      const b = doorBox(i, view, w, h)
      expect(b.left).toBeGreaterThan(0)
      expect(b.left + b.width).toBeLessThan(w)
      expect(b.top).toBeGreaterThan(110) // room for the name above
      expect(b.top + b.height).toBeLessThan(h - 110) // and the buttons below
    }
  })
  it('is symmetrical about the middle', () => {
    const [a, b] = DOOR_X.map((x) => project(x, 1, view, 1000, 800).x)
    expect(a + b).toBeCloseTo(1000)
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
