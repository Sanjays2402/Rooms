import type { Pane, Room } from './types'

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Windows whose title, app or room holds every word typed. Those whose title or app starts that way come first. */
export function search(rooms: Room[], typed: string): { pane: Pane; room: Room }[] {
  const words = plain(typed).split(/\s+/).filter(Boolean)
  const rank = (p: Pane) => {
    const starts = (s: string) => plain(s).startsWith(words.join(' '))
    return starts(p.title) || starts(p.app) ? 0 : 1
  }
  const all = rooms
    .flatMap((room) => room.panes.map((pane) => ({ pane, room })))
    .filter(({ pane, room }) => {
      const text = plain(`${pane.title} ${pane.app} ${room.name}`)
      return words.every((w) => text.includes(w))
    })
  return words.length ? all.sort((a, b) => rank(a.pane) - rank(b.pane)) : all
}
