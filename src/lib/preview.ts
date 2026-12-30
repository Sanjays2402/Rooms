import type { Api } from './api'
import { lastDays } from './week'
import { FIRST_KEYS, type LightName, type Pane, type Room, type State } from './types'

// Plain drawings, not real logos: a letter, a globe, a table, an envelope, a controller and a speech bubble.
const DRAWN: Record<string, [color: string, path: string]> = {
  Letter: ['#3f7fe0', 'M10 9h12M10 14h12M10 19h7'],
  Browser: ['#2f9e8f', 'M16 7a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM7 16h18M16 7c4 5 4 13 0 18M16 7c-4 5-4 13 0 18'],
  Budget: ['#4a9a52', 'M8 9h16v14H8zM8 14h16M8 18.500h16M14 9v14'],
  Mail: ['#c9822b', 'M7 10h18v12H7zM7 10.500l9 7 9-7'],
  Library: [
    '#d2492a',
    'M10 12h12a4 4 0 0 1 4 4l.5 4a2.500 2.500 0 0 1-4.500 1.500L20 19h-8l-2 2.500A2.500 2.500 0 0 1 5.500 20l.5-4a4 4 0 0 1 4-4ZM11 14v3M9.500 15.500h3M21 15.500v.01',
  ],
  Chat: ['#6a62c9', 'M8 9h16v11h-9l-4 4v-4H8z'],
}
const draw = (app: string) => {
  const [color, path] = DRAWN[app]
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  )}`
}
const pane = (id: string, app: string, title: string): Pane => ({ id, app, title, icon: draw(app) })
const blank = (id: string, name: string, light: LightName): Room => ({
  id,
  name,
  light,
  wall: 'keep',
  picture: null,
  volume: null,
  output: null,
  opens: [],
  note: '',
  before: [],
  games: false,
  calls: [],
  look: 'keep',
  awake: false,
  input: null,
  steady: false,
  private: false,
  waiting: 0,
  today: 0,
  panes: [],
})
/** A made-up desk, so the hallway can be designed and tested without touching anybody's windows. */
export function preview(): Api {
  const q = new URLSearchParams(location.search)
  let state: State = {
    current: 'work',
    outputs: [
      { id: 'speakers', name: 'Speakers (Realtek)' },
      { id: 'headset', name: 'Headset' },
    ],
    inputs: [
      { id: 'webcam', name: 'Webcam' },
      { id: 'headset', name: 'Headset' },
    ],
    settings: {
      walk: true,
      hush: true,
      autostart: false,
      everywhere: [],
      clock: true,
      keys: [...FIRST_KEYS],
    },
    taken: q.has('taken') ? ['Ctrl+Alt+R'] : [],
    past: q.has('time')
      ? Object.fromEntries(
          lastDays().map((d, i) => [
            d,
            {
              work: [18900, 21600, 14400, 23400, 16200, 0, 7860][i],
              game: [3600, 0, 5400, 2700, 9000, 14400, 2520][i],
            },
          ]),
        )
      : {},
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
        games: false,
        calls: [],
        look: 'keep',
        awake: false,
        input: null,
        steady: false,
        private: false,
        waiting: 0,
        today: q.has('time') ? 7860 : 0,
        panes: q.has('empty')
          ? []
          : [
              pane('1', 'Letter', 'Lease draft'),
              pane('2', 'Browser', 'Invoices'),
              pane('3', 'Budget', 'Budget 2027'),
              pane('4', 'Mail', 'Inbox'),
              // More apps than fit under a door.
              ...(q.has('many') ? ['Photos', 'Music', 'Maps', 'Terminal', 'Notes'] : []).map((app, i) => ({
                ...pane(`m${i}`, Object.keys(DRAWN)[i], app),
                app,
              })),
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
        games: false,
        calls: [],
        look: 'keep',
        awake: false,
        input: null,
        steady: false,
        private: false,
        waiting: 0,
        today: q.has('time') ? 2520 : 0,
        panes: q.has('fresh') ? [] : [pane('5', 'Library', 'Library'), pane('6', 'Chat', 'Friends')],
      },
    ],
  }
  const more = [blank('movie', 'Movie', 'rose'), blank('study', 'Study', 'moss')]
  state.rooms.push(...more.slice(0, +(q.get('more') ?? 0)))
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  // As the real one does: a private room tells only how many windows it has.
  const told = (): State => ({
    ...state,
    rooms: state.rooms.map((r) => ({
      ...r,
      waiting: r.panes.length,
      ...(r.private && r.id !== state.current ? { note: '', before: [], panes: [] } : {}),
    })),
  })
  const edit = async (next: Partial<State>) => {
    state = { ...state, ...next }
    return told()
  }
  return {
    state: async () => told(),
    async enter(id, note, carry) {
      await wait(60)
      if (q.has('fail')) throw new Error('Windows didn’t answer. Nothing was moved.')
      const coming = state.rooms
        .find((r) => r.id === state.current)!
        .panes.filter((p) => carry.includes(p.id))
      const rooms = state.rooms.map((r) =>
        r.id === state.current
          ? { ...r, note: note ?? r.note, panes: r.panes.filter((p) => !carry.includes(p.id)) }
          : r.id === id
            ? { ...r, panes: [...coming, ...r.panes] }
            : r,
      )
      return { state: await edit({ current: id, rooms }), stuck: q.has('stuck') ? ['Task Manager'] : [] }
    },
    async moveWindows(ids, to) {
      const moving = state.rooms.flatMap((r) => r.panes).filter((p) => ids.includes(p.id))
      const rooms = state.rooms.map((r) => {
        const panes = r.panes.filter((p) => !ids.includes(p.id))
        return { ...r, panes: r.id === to ? [...panes, ...moving] : panes }
      })
      return { state: await edit({ rooms }), stuck: [] }
    },
    addRoom: (name, light) =>
      edit({ rooms: [...state.rooms, blank(`room-${state.rooms.length + 1}`, name, light)] }),
    moveRoom(id, by) {
      const at = state.rooms.findIndex((r) => r.id === id),
        to = at + by,
        rooms = [...state.rooms]
      if (at >= 0 && to >= 0 && to < rooms.length) {
        const [room] = rooms.splice(at, 1)
        rooms.splice(to, 0, room)
      }
      return edit({ rooms })
    },
    removeRoom(id) {
      const gone = state.rooms.find((r) => r.id === id)!
      const rooms = state.rooms.filter((r) => r !== gone)
      return edit({
        rooms: rooms.map((r) => (r.id === state.current ? { ...r, panes: [...r.panes, ...gone.panes] } : r)),
      })
    },
    saveRoom: (room) =>
      edit({
        rooms: state.rooms.map((r) =>
          r.id === room.id
            ? {
                ...r,
                ...room,
                panes: r.panes,
                before: r.before,
                note: r.id === state.current ? room.note : r.note,
              }
            : r,
        ),
      }),
    saveSettings: (settings) => edit({ settings }),
    reopen: () =>
      edit({ rooms: state.rooms.map((r) => (r.id === state.current ? { ...r, before: [] } : r)) }),
    bringBack: () =>
      edit({ rooms: state.rooms.map((r) => (r.id === state.current ? r : { ...r, panes: [] })) }),
    exportRooms: async () => true,
    importRooms: () =>
      edit({ rooms: state.rooms.map((r) => (r.id === 'game' ? { ...r, name: 'Restored' } : r)) }),
    saveWall: async () => {},
    pickPicture: async () => 'C:\\Pictures\\Mountains.jpg',
    pickApp: async () => ({ path: 'C:\\Apps\\Spotify.exe', name: 'Spotify' }),
    pickFile: async () => ({ path: 'C:\\Papers\\Lease.pdf', name: 'Lease.pdf' }),
    pickFolder: async () => ({ path: 'C:\\Papers', name: 'Papers' }),
    gone: async (focus) => void Object.assign(window, { focused: focus }),
    quit: async () => {},
    onCall: (run) => Object.assign(window, { call: run }),
  }
}
