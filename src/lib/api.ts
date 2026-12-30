import type { Arrival, LaunchApp, LightName, Room, Settings, State } from './types'

/** Everything the hallway asks of the computer. The browser preview answers with a made-up desk. */
export interface Api {
  state(): Promise<State>
  /** Puts away one room's windows and brings back the other's. Windows in `carry` come along. */
  enter(id: string, note: string | null, carry: string[]): Promise<Arrival>
  /** Moves windows to another room, while you stay in this one. */
  moveWindows(ids: string[], to: string): Promise<Arrival>
  addRoom(name: string, light: LightName): Promise<State>
  /** Moves a door one place left (-1) or right (+1). Its key follows the door. */
  moveRoom(id: string, by: -1 | 1): Promise<State>
  /** Its windows come to the room you are in. */
  removeRoom(id: string): Promise<State>
  saveRoom(room: Omit<Room, 'panes' | 'today' | 'waiting'>): Promise<State>
  saveSettings(settings: Settings): Promise<State>
  /** Saves a copy of the rooms to a file the user picks. False when they change their mind. */
  exportRooms(): Promise<boolean>
  /** Replaces the rooms with a copy the user picks. Null when they change their mind. */
  importRooms(): Promise<State | null>
  /** Opens again what was in this room before a restart. Other rooms do it by themselves when you walk in. */
  reopen(): Promise<State>
  /** Every hidden window comes back at once, whatever room it is in. */
  bringBack(): Promise<State>
  /** The room's light, painted as a wallpaper. */
  saveWall(id: string, png: Uint8Array): Promise<void>
  pickPicture(): Promise<string | null>
  pickApp(): Promise<LaunchApp | null>
  pickFile(): Promise<LaunchApp | null>
  pickFolder(): Promise<LaunchApp | null>
  /** The hallway has faded out and its window can go. `focus` is the window to bring forward. */
  gone(focus: string | null): Promise<void>
  quit(): Promise<void>
  /** The key was pressed: step out into the hall, or walk straight to a room. */
  onCall(run: (to: string | null) => void): void
}

const COPY = [{ name: 'Rooms', extensions: ['json'] }]
const named = (path: string): LaunchApp => ({
  path,
  name: path.split(/[\\/]/).filter(Boolean).at(-1) ?? path,
})
async function desktop(): Promise<Api> {
  const [{ invoke }, { listen }, dialog] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
    import('@tauri-apps/plugin-dialog'),
  ])
  return {
    state: () => invoke('state'),
    enter: (id, note, carry) => invoke('enter', { id, note, carry }),
    moveWindows: (ids, to) => invoke('move_windows', { ids, to }),
    addRoom: (name, light) => invoke('add_room', { name, light }),
    moveRoom: (id, by) => invoke('move_room', { id, by }),
    removeRoom: (id) => invoke('remove_room', { id }),
    saveRoom: (room) => invoke('save_room', { room }),
    saveSettings: (settings) => invoke('save_settings', { settings }),
    reopen: () => invoke('reopen'),
    async exportRooms() {
      const path = await dialog.save({
        title: 'Save a copy of your rooms',
        defaultPath: 'My rooms.json',
        filters: COPY,
      })
      if (path) await invoke('export_rooms', { path })
      return !!path
    },
    async importRooms() {
      const path = await dialog.open({ title: 'Restore your rooms', filters: COPY })
      return path ? invoke<State>('import_rooms', { path }) : null
    },
    bringBack: () => invoke('bring_back'),
    saveWall: (id, png) => invoke('save_wall', { id, png: [...png] }),
    pickPicture: () =>
      dialog.open({
        title: 'Choose a wallpaper',
        filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'bmp'] }],
      }),
    async pickApp() {
      const path = await dialog.open({
        title: 'Choose an app',
        filters: [{ name: 'Apps', extensions: ['exe', 'lnk'] }],
      })
      return path
        ? {
            path,
            name: path
              .split(/[\\/]/)
              .at(-1)!
              .replace(/\.(exe|lnk)$/i, ''),
          }
        : null
    },
    async pickFile() {
      const path = await dialog.open({ title: 'Choose a file' })
      return path ? named(path) : null
    },
    async pickFolder() {
      const path = await dialog.open({ title: 'Choose a folder', directory: true })
      return path ? named(path) : null
    },
    gone: (focus) => invoke('gone', { focus }),
    quit: () => invoke('quit'),
    onCall: (run) => void listen<string | null>('call', (e) => run(e.payload)).then(() => invoke('ready')),
  }
}

export const api: Promise<Api> =
  '__TAURI_INTERNALS__' in window ? desktop() : import('./preview').then((m) => m.preview())
