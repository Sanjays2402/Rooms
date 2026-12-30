import { describe, expect, it } from 'vitest'
import { chord, spent } from '../../src/lib/keys'
import { lastDays } from '../../src/lib/week'

const press = (code: string, held = 'ca') => ({
  code,
  ctrlKey: held.includes('c'),
  altKey: held.includes('a'),
  shiftKey: held.includes('s'),
})

describe('choosing a key', () => {
  it('names a press by where the key is', () => {
    expect(chord(press('KeyH'))).toBe('Ctrl+Alt+H')
    expect(chord(press('Digit7', 'as'))).toBe('Alt+Shift+7')
    expect(chord(press('F12', 'c'))).toBe('Ctrl+F12')
  })
  it('refuses keys that would get in the way of typing', () => {
    for (const p of [
      press('KeyH', ''),
      press('KeyH', 's'),
      press('Enter'),
      press('ControlLeft'),
      press('F13'),
    ])
      expect(chord(p)).toBeNull()
  })
})

it('says how long, plainly', () => {
  expect([0, 59, 60, 3600, 7860].map(spent)).toEqual(['', '', '1 min', '1 h', '2 h 11 min'])
})

it('names the last seven days, across the end of a year', () => {
  const days = lastDays(new Date(2027, 0, 2, 0, 5))
  expect(days).toHaveLength(7)
  expect([days[0], days[5], days[6]]).toEqual(['2026-12-27', '2027-01-01', '2027-01-02'])
})
