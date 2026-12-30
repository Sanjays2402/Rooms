/** One window waiting in a room. */
export interface Pane {
  id: string
  title: string
  app: string
  icon: string | null // a data: address
}
export interface LaunchApp {
  path: string
  name: string
}
export interface Device {
  id: string
  name: string
}
export type Look = 'keep' | 'light' | 'dark'
export type Wall = 'keep' | 'light' | 'picture'
export interface Room {
  id: string
  name: string
  light: LightName
  wall: Wall
  picture: string | null
  volume: number | null // null leaves the volume alone
  output: string | null // a sound device, or null to leave it alone
  opens: LaunchApp[]
  note: string
  panes: Pane[]
  /** Apps that were here before the computer restarted, and can be opened again. */
  before: LaunchApp[]
  /** Its door opens by itself when a game starts, or when one of these apps does. */
  games: boolean
  calls: LaunchApp[]
  /** Light or dark mode for Windows while you are here. */
  look: Look
  /** The screen stays on while you are here. */
  awake: boolean
  /** The microphone to use, or null to leave it alone. */
  input: string | null
  /** No pointer acceleration while you are here. */
  steady: boolean
  /** Its apps, windows and note aren't told to the page until you walk in. Only `waiting` is. */
  private: boolean
  /** How many windows it has. */
  waiting: number
  /** Seconds spent here today. */
  today: number
}
export interface Settings {
  walk: boolean
  hush: boolean
  autostart: boolean
  everywhere: LaunchApp[]
  clock: boolean
  /** The key for the hall, then one for each door, then the one that goes back to the last room. */
  keys: string[]
}
export const FIRST_KEYS = ['Ctrl+Alt+R', 'Ctrl+Alt+1', 'Ctrl+Alt+2', 'Ctrl+Alt+3', 'Ctrl+Alt+4', 'Ctrl+Alt+0']
export interface State {
  current: string
  rooms: Room[]
  outputs: Device[]
  inputs: Device[]
  settings: Settings
  /** Keys that another program already uses. */
  taken: string[]
  /** Seconds in each room, by day (2026-12-29) and then by room. */
  past: Record<string, Record<string, number>>
}
/** What happened on the way in. Windows that couldn't be moved are named, never silently left. */
export interface Arrival {
  state: State
  stuck: string[]
}

export const LIGHTS = {
  daybreak: { name: 'Daybreak', top: '#8dbbff', low: '#ffd09a', power: [1.5, 1.9] },
  ember: { name: 'Ember', top: '#ff2410', low: '#ff7f3a', power: [1.7, 1.9] },
  reef: { name: 'Reef', top: '#0f8fd6', low: '#4fe3c1', power: [1.7, 1.5] },
  moss: { name: 'Moss', top: '#3f9b4d', low: '#e2e36a', power: [1.7, 1.5] },
  rose: { name: 'Rose', top: '#ff6f91', low: '#ffc6a8', power: [1.5, 1.7] },
  moon: { name: 'Moon', top: '#b9c6e6', low: '#f3efe6', power: [1.3, 1.3] },
} as const satisfies Record<string, { name: string; top: string; low: string; power: [number, number] }>
export type LightName = keyof typeof LIGHTS
