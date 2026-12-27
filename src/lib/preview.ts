import type { Api } from './api'
import type { Pane, State } from './types'

const pane = (id: string, app: string, title: string): Pane => ({ id, app, title, icon: null })
/** A made-up desk, so the hallway can be designed and tested without touching anybody's windows. */
export function preview(): Api {
  const q = new URLSearchParams(location.search)
  let state: State = {
    current: 'work',
    outputs: [
      { id: 'speakers', name: 'Speakers (Realtek)' },
      { id: 'headset', name: 'Headset' },
    ],
    settings: { walk: true, hush: true, autostart: false, everywhere: [] },
    taken: q.has('taken') ? ['Ctrl+Alt+R'] : [],
    rooms: [
      {
        id: 'work',
        name: 'Work',
        light: 'daybreak',
        wall: 'keep',
        picture: null,
        volume: null,
        output: null,
        opens: [],
        note: '',
        before: q.has('restart') ? [{ path: 'x', name: 'Word' }] : [],
        panes: q.has('empty')
          ? []
          : [
              pane('1', 'Word', 'Lease draft'),
              pane('2', 'Edge', 'Invoices'),
              pane('3', 'Excel', 'Budget 2027'),
              pane('4', 'Mail', 'Inbox'),
            ],
      },
      {
        id: 'game',
        name: q.get('name') ?? 'Game',
        light: 'ember',
        wall: 'light',
        picture: null,
        volume: 80,
        output: null,
        opens: [{ path: 'C:\\Epic\\Launcher.exe', name: 'Epic Games Launcher' }],
        note: q.get('note') ?? '',
        before: q.has('before') ? [{ path: 'x', name: 'Discord' }] : [],
        panes: q.has('fresh') ? [] : [pane('5', 'Epic Games', 'Library'), pane('6', 'Discord', 'Friends')],
      },
    ],
  }
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  const edit = async (next: Partial<State>) => (state = { ...state, ...next })
  return {
    state: async () => state,
    async enter(id, note) {
      await wait(60)
      if (q.has('fail')) throw new Error('Windows didn’t answer. Nothing was moved.')
      const rooms = state.rooms.map((r) =>
        r.id === state.current && note !== null ? { ...r, note } : r.id === id ? { ...r } : r,
      )
      return { state: await edit({ current: id, rooms }), stuck: q.has('stuck') ? ['Task Manager'] : [] }
    },
    saveRoom: (room) => edit({ rooms: state.rooms.map((r) => (r.id === room.id ? { ...r, ...room } : r)) }),
    saveSettings: (settings) => edit({ settings }),
    reopen: () =>
      edit({ rooms: state.rooms.map((r) => (r.id === state.current ? { ...r, before: [] } : r)) }),
    bringBack: () =>
      edit({ rooms: state.rooms.map((r) => (r.id === state.current ? r : { ...r, panes: [] })) }),
    saveWall: async () => {},
    pickPicture: async () => 'C:\\Pictures\\Mountains.jpg',
    pickApp: async () => ({ path: 'C:\\Apps\\Spotify.exe', name: 'Spotify' }),
    gone: async () => {},
    quit: async () => {},
    onCall: (run) => Object.assign(window, { call: run }),
  }
}
