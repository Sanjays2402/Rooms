import { expect, it } from 'vitest'
import { search } from '../../src/lib/search'
import type { Room } from '../../src/lib/types'

const room = (name: string, ...panes: [title: string, app: string][]) =>
  ({
    id: name,
    name,
    panes: panes.map(([title, app]) => ({ id: title, title, app, icon: null })),
  }) as unknown as Room
const rooms = [
  room('Work', ['Budget 2027', 'Excel'], ['Café menu', 'Word']),
  room('Game', ['Friends', 'Chat'], ['Word Quest', 'Steam']),
]
const titles = (typed: string) => search(rooms, typed).map((f) => f.pane.title)

it('finds windows by title, app or room, whatever the case or accents', () => {
  expect(titles('')).toHaveLength(4)
  expect(titles('EXC')).toEqual(['Budget 2027'])
  expect(titles('cafe')).toEqual(['Café menu'])
  expect(titles('game fri')).toEqual(['Friends'])
  expect(titles('nothing')).toEqual([])
})
it('puts names that start that way first', () => {
  expect(titles('m')[0]).toBe('Café menu')
  expect(titles('que wor')).toEqual(['Word Quest'])
  expect(titles('fr')).toEqual(['Friends'])
})
