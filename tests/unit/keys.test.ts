import { describe, expect, it } from 'vitest'
import { chord, spent } from '../../src/lib/keys'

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
