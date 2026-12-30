import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { ArrowLeft, ArrowRight, File, Folder, Globe, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Api } from '../lib/api'
import { chord, choosing, link, withShift } from '../lib/keys'
import {
  type Device,
  FIRST_KEYS,
  LIGHTS,
  type LaunchApp,
  type LightName,
  type Room,
  type Settings,
  type State,
} from '../lib/types'
import { MAX_ROOMS } from '../scene/shader'
import { Week } from './week'
import { AppIcon, Button, Choice, Group, Key, Panel, Pick, Range, Toggle } from './kit'

const ROOM_NAME_LIMIT = 24

const Kind = ({ path }: { path: string }) => {
  if (/\.(exe|lnk)$/i.test(path) && !/^https?:/i.test(path)) return <AppIcon icon={null} size={18} />
  const Icon = /^https?:/i.test(path) ? Globe : /\.[a-z0-9]{1,5}$/i.test(path) ? File : Folder
  return <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
}
function Apps({
  apps,
  empty,
  places = false,
  onChange,
  api,
}: {
  apps: LaunchApp[]
  empty: string
  /** Files, folders and links can be added too. */
  places?: boolean
  onChange(a: LaunchApp[]): void
  api: Api
}) {
  const [typed, setTyped] = useState<string | null>(null),
    [problem, setProblem] = useState('')
  const keep = (a: LaunchApp | null) => {
    if (a && !apps.some((x) => x.path === a.path)) onChange([...apps, a])
  }
  const keepLink = () => {
    const url = link(typed ?? '')
    if (!url) return setProblem('That doesn’t look like a web address.')
    keep({ path: url, name: url.replace(/^https?:\/\/(www\.)?|\/$/g, '') })
    setTyped(null)
  }
  return (
    <>
      {apps.length ? (
        <ul className="mb-3">
          {apps.map((a) => (
            <li key={a.path} className="flex min-h-10 items-center gap-3">
              <span className="text-quiet">
                <Kind path={a.path} />
              </span>
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              <button
                type="button"
                aria-label={`Remove ${a.name}`}
                onClick={() => onChange(apps.filter((x) => x !== a))}
                className="grid size-8 place-items-center rounded-control text-quiet transition-colors duration-150 hover:bg-field hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-small text-quiet">{empty}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void api.pickApp().then(keep)}>
          <Plus size={16} aria-hidden="true" />
          Add an App
        </Button>
        {places && (
          <>
            <Button aria-label="Add a File" onClick={() => void api.pickFile().then(keep)}>
              File
            </Button>
            <Button aria-label="Add a Folder" onClick={() => void api.pickFolder().then(keep)}>
              Folder
            </Button>
            <Button
              aria-label="Add a Link"
              aria-expanded={typed !== null}
              onClick={() => {
                setProblem('')
                setTyped(typed === null ? '' : null)
              }}
            >
              Link
            </Button>
          </>
        )}
      </div>
      {typed !== null && (
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault()
            keepLink()
          }}
        >
          <div className="flex gap-2">
            <input
              autoFocus
              name="link"
              aria-label="Web address"
              aria-invalid={!!problem}
              placeholder="example.com"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value)
                setProblem('')
              }}
              className="h-9 min-w-0 flex-1 rounded-control bg-field px-3 placeholder:text-quiet"
            />
            <Button type="submit">Add</Button>
          </div>
          <p role="status" className="mt-1.5 text-small text-warn">
            {problem}
          </p>
        </form>
      )}
    </>
  )
}

export function RoomPanel({
  room,
  at,
  count,
  outputs,
  inputs,
  api,
  onSave,
  onMove,
  onRemove,
  onClose,
}: {
  room: Room | null
  /** Where this room's door stands, and how many doors there are. */
  at: number
  count: number
  outputs: Device[]
  inputs: Device[]
  api: Api
  onSave(change: Partial<Room>): void
  onMove(by: -1 | 1): void
  onRemove: (() => void) | null
  onClose(): void
}) {
  return (
    <Panel
      open={!!room}
      title={room ? `Arrange ${room.name}` : ''}
      note="What this room does when you walk in."
      onClose={onClose}
    >
      {room && (
        <RoomForm key={room.id} {...{ room, at, count, outputs, inputs, api, onSave, onMove, onRemove }} />
      )}
    </Panel>
  )
}
function DevicePick({
  title,
  label,
  value,
  devices,
  onChange,
}: {
  title: string
  label: string
  value: string | null
  devices: Device[]
  onChange(id: string | null): void
}) {
  return (
    <div className="mb-3">
      <p aria-hidden="true" className="mb-1.5 text-small text-quiet">
        {title}
      </p>
      <Pick
        label={label}
        value={value ?? ''}
        options={[
          { value: '', label: 'Whatever is in use' },
          ...devices.map((d) => ({ value: d.id, label: d.name })),
          ...(value && !devices.some((d) => d.id === value)
            ? [{ value, label: 'A device that isn’t connected' }]
            : []),
        ]}
        onChange={(v) => onChange(v || null)}
      />
    </div>
  )
}
function RoomForm({
  room,
  at,
  count,
  outputs,
  inputs,
  api,
  onSave,
  onMove,
  onRemove,
}: {
  room: Room
  at: number
  count: number
  outputs: Device[]
  inputs: Device[]
  api: Api
  onSave(change: Partial<Room>): void
  onMove(by: -1 | 1): void
  onRemove: (() => void) | null
}) {
  const [volume, setVolume] = useState(room.volume ?? 50),
    [name, setName] = useState(room.name),
    [sure, setSure] = useState(false)
  const save = onSave
  return (
    <>
      <Group title="Name">
        <input
          name="room-name"
          aria-label="Name"
          autoComplete="off"
          maxLength={ROOM_NAME_LIMIT}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() ? save({ name: name.trim() }) : setName(room.name))}
          className="h-10 w-full rounded-control bg-field px-3.5 transition-colors duration-150 hover:bg-field-hover"
        />
      </Group>
      <Group title="Its Door" note="Move it along the hallway. Its key follows the door.">
        <div className="flex flex-wrap gap-2">
          <Button disabled={at <= 0} onClick={() => onMove(-1)}>
            <ArrowLeft size={16} aria-hidden="true" />
            Move Left
          </Button>
          <Button disabled={at >= count - 1} onClick={() => onMove(1)}>
            Move Right
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>
      </Group>
      <Group title="Light">
        <RadioGroup
          aria-label="Light"
          value={room.light}
          onValueChange={(v) => save({ light: v as LightName })}
          className="grid grid-cols-6 gap-2"
        >
          {(Object.keys(LIGHTS) as LightName[]).map((k) => (
            <label key={k} className="group text-center">
              <Radio.Root
                value={k}
                aria-label={LIGHTS[k].name}
                style={{ background: `linear-gradient(${LIGHTS[k].top}, ${LIGHTS[k].low})` }}
                className="block h-16 w-full rounded-[0.1875rem] shadow-[inset_0_0_0_1px_var(--line)] transition-[box-shadow] duration-150 data-[checked]:shadow-[0_0_0_2px_var(--panel),0_0_0_4px_var(--ink)]"
              />
              <span className="mt-2 block text-[0.75rem] text-quiet group-has-[[data-checked]]:text-ink">
                {LIGHTS[k].name}
              </span>
            </label>
          ))}
        </RadioGroup>
      </Group>
      <Group title="Wallpaper">
        <Choice
          label="Wallpaper"
          value={room.wall}
          options={[
            ['keep', 'Your Own'],
            ['light', 'This Light'],
            ['picture', 'A Picture'],
          ]}
          onChange={async (wall) => {
            if (wall !== 'picture') return save({ wall })
            const picture = await api.pickPicture()
            if (picture) save({ wall, picture })
          }}
        />
        {room.wall === 'picture' && room.picture && (
          <p className="mt-2 truncate text-small text-quiet">{room.picture.split(/[\\/]/).at(-1)}</p>
        )}
      </Group>
      <Group title="Screen and Mouse">
        <Choice
          label="Light or dark mode"
          value={room.look}
          options={[
            ['keep', 'Your Own'],
            ['light', 'Light Mode'],
            ['dark', 'Dark Mode'],
          ]}
          onChange={(look) => save({ look })}
        />
        <div className="mt-2">
          <Toggle
            label="Keep the screen on"
            note="Good for films, and for games played with a controller."
            on={room.awake}
            onChange={(awake) => save({ awake })}
          />
          <Toggle
            label="Steady aim"
            note="Turns off pointer acceleration, so the same hand movement always goes the same distance."
            on={room.steady}
            onChange={(steady) => save({ steady })}
          />
        </div>
      </Group>
      <Group title="Sound">
        <DevicePick
          title="Plays through"
          label="Sound comes from"
          value={room.output}
          devices={outputs}
          onChange={(output) => save({ output })}
        />
        <DevicePick
          title="Microphone"
          label="Microphone"
          value={room.input}
          devices={inputs}
          onChange={(input) => save({ input })}
        />
        <div className="mt-2">
          <Toggle
            label="Set the volume"
            on={room.volume !== null}
            onChange={(on) => save({ volume: on ? volume : null })}
          />
          {room.volume !== null && (
            <Range label="Volume" value={volume} onChange={setVolume} onDone={(v) => save({ volume: v })} />
          )}
        </div>
      </Group>
      <Group
        title="Opens with the Room"
        note="Apps start when you walk in, if they aren’t already here. Files, folders and links open on your first visit after Rooms starts."
      >
        <Apps places apps={room.opens} empty="Nothing yet." api={api} onChange={(opens) => save({ opens })} />
      </Group>
      <Group
        title="Opens by Itself"
        note="The door opens when one of these starts, and you walk back when it closes."
      >
        <div className="mb-2">
          <Toggle
            label="When a game starts"
            note="Games from Steam, Epic, Xbox, GOG, Riot, EA and Ubisoft."
            on={room.games}
            onChange={(games) => save({ games })}
          />
        </div>
        <Apps apps={room.calls} empty="No other apps." api={api} onChange={(calls) => save({ calls })} />
      </Group>
      <Group title="Privacy">
        <Toggle
          label="Keep this room private"
          note="Its apps, window names and note stay out of the hallway until you walk in. Useful when you share your screen."
          on={room.private}
          onChange={(on) => save({ private: on })}
        />
      </Group>
      {onRemove && (
        <Group
          title="Remove This Room"
          note={
            room.waiting
              ? 'Its windows come to the room you’re in. Nothing is closed.'
              : 'Its light, note and settings are forgotten.'
          }
        >
          <Button onClick={() => (sure ? onRemove() : setSure(true))}>
            {sure ? `Remove ${room.name}` : 'Remove…'}
          </Button>
        </Group>
      )}
    </>
  )
}

function KeyRow({
  what,
  value,
  first,
  taken,
  shiftTaken,
  others,
  onChange,
}: {
  what: string
  value: string
  first: string
  taken: boolean
  shiftTaken: boolean
  others: string[]
  onChange(k: string): void
}) {
  const [listening, setListening] = useState(false),
    [problem, setProblem] = useState('')
  const stop = () => {
    choosing.key = false
    setListening(false)
  }
  useEffect(() => () => void (choosing.key = false), [])
  return (
    <li className="flex min-h-10 items-center justify-between gap-4">
      <span className="min-w-0">
        <span className="block truncate">{what}</span>
        <span role="status" className="block text-small text-warn">
          {problem ||
            (!listening &&
              (taken
                ? 'Another app uses these keys'
                : shiftTaken && 'Another app uses these keys with Shift'))}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {value !== first && !listening && !others.includes(first) && (
          <Button onClick={() => onChange(first)} aria-label={`Reset the key for: ${what}`}>
            Reset
          </Button>
        )}
        <button
          type="button"
          onClick={() => {
            choosing.key = true
            setProblem('')
            setListening(true)
          }}
          onBlur={stop}
          onKeyDown={(e) => {
            if (!listening || e.key === 'Tab') return
            e.preventDefault()
            e.stopPropagation() // Escape ends the choosing, not the panel
            if (e.key === 'Escape') return stop()
            if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
            const next = chord(e.nativeEvent)
            if (!next) return setProblem('Hold Ctrl or Alt, then a letter, number or F key')
            if (others.includes(next)) return setProblem('Rooms already uses that one')
            setProblem('')
            stop()
            if (next !== value) onChange(next)
          }}
          className="flex h-9 items-center gap-1 rounded-control px-2 transition-colors duration-150 hover:bg-field"
        >
          {listening ? (
            <span className="text-small text-quiet">Press keys…</span>
          ) : (
            value.split('+').map((x) => <Key key={x}>{x}</Key>)
          )}
          {/* The keys shown are part of the name, so saying what you see presses the button. */}
          <span className="sr-only">, change the key for: {what}</span>
        </button>
      </span>
    </li>
  )
}

function Backup({ api, onRestore }: { api: Api; onRestore(s: State): void }) {
  const [sure, setSure] = useState(false),
    [said, setSaid] = useState('')
  const run = (work: () => Promise<string>) => {
    setSaid('')
    work().then(setSaid, (e) => setSaid(e instanceof Error ? e.message : String(e)))
  }
  return (
    <Group
      title="Back Up and Move"
      note={
        sure
          ? 'Your rooms here will be replaced, and every window comes back first. Rooms can open apps, so only restore a file you saved.'
          : 'Keep your rooms, notes and settings in one file, or take them to another computer.'
      }
    >
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => run(async () => ((await api.exportRooms()) ? 'Saved.' : ''))}>
          Save a Copy…
        </Button>
        <Button
          onClick={() => {
            if (!sure) return setSure(true)
            setSure(false)
            run(async () => {
              const state = await api.importRooms()
              if (!state) return ''
              onRestore(state)
              return 'Restored.'
            })
          }}
        >
          {sure ? 'Choose a File and Replace' : 'Restore from a Copy…'}
        </Button>
      </div>
      <p role="status" className="mt-2 text-small text-quiet">
        {said}
      </p>
    </Group>
  )
}

const IDEAS: [name: string, light: LightName][] = [
  ['Movie', 'rose'],
  ['Study', 'moss'],
  ['Create', 'reef'],
  ['Quiet', 'moon'],
]
function NewRoom({ onAdd }: { onAdd(name: string): void }) {
  const [name, setName] = useState('')
  const trimmed = name.trim()
  return (
    <form
      className="flex w-full gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (trimmed) onAdd(trimmed)
      }}
    >
      <input
        name="new-room-name"
        aria-label="New room name"
        placeholder="New room name"
        autoComplete="off"
        maxLength={ROOM_NAME_LIMIT}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-9 min-w-0 flex-1 rounded-control bg-field px-3 placeholder:text-quiet"
      />
      <Button type="submit" disabled={!trimmed}>
        Add Room
      </Button>
    </form>
  )
}
export function HallPanel({
  open,
  state,
  api,
  onSave,
  onAdd,
  onRestore,
  onBringBack,
  onClose,
}: {
  open: boolean
  state: State
  api: Api
  onSave(s: Settings): void
  onAdd(name: string, light: LightName): void
  onRestore(s: State): void
  onBringBack(): void
  onClose(): void
}) {
  const s = state.settings,
    away = state.rooms.filter((r) => r.id !== state.current).reduce((n, r) => n + r.waiting, 0),
    [sure, setSure] = useState(false)
  useEffect(() => setSure(false), [open])
  // Each with its place in the settings, where the last room's key comes after every door's.
  const keys: [string, number][] = [
    ['Step into the hall', 0],
    ...state.rooms.map((r, i): [string, number] => [`Go straight to ${r.name}`, i + 1]),
    ['Back to the last room', FIRST_KEYS.length - 1],
  ]
  return (
    <Panel open={open} title="The Hallway" note="How moving between rooms works." onClose={onClose}>
      <Group
        title="Rooms"
        note={
          state.rooms.length < MAX_ROOMS
            ? 'Add a door. You can change its name and light later.'
            : 'The hallway is full. Remove a room to make space for another.'
        }
      >
        {state.rooms.length < MAX_ROOMS && (
          <div className="flex flex-wrap gap-2">
            {IDEAS.filter(([n]) => !state.rooms.some((x) => x.name === n)).map(([n, l]) => (
              <Button key={n} onClick={() => onAdd(n, l)}>
                <span
                  aria-hidden="true"
                  className="h-4 w-2.5 rounded-[0.0625rem]"
                  style={{ background: `linear-gradient(${LIGHTS[l].top}, ${LIGHTS[l].low})` }}
                />
                {n}
              </Button>
            ))}
            <NewRoom
              onAdd={(name) => {
                const unused = IDEAS.find(([, light]) => !state.rooms.some((r) => r.light === light))
                onAdd(name, unused?.[1] ?? 'moon')
              }}
            />
          </div>
        )}
      </Group>
      <Group
        title="Keys"
        note="Press a key to change it. It works from anywhere in Windows. Add Shift to a room’s key to send the window in front to that room."
      >
        <ul>
          {keys.map(([what, i]) => (
            <KeyRow
              key={what}
              what={what}
              value={s.keys[i]}
              first={FIRST_KEYS[i]}
              taken={state.taken.includes(s.keys[i])}
              shiftTaken={i > 0 && i <= MAX_ROOMS && state.taken.includes(withShift(s.keys[i]) ?? '')}
              others={s.keys.filter((_, k) => k !== i)}
              onChange={(k) => onSave({ ...s, keys: s.keys.map((old, j) => (j === i ? k : old)) })}
            />
          ))}
        </ul>
      </Group>
      <Group title="Moving">
        <Toggle
          label="Walk through the hall"
          note="Off, the screen simply fades."
          on={s.walk}
          onChange={(walk) => onSave({ ...s, walk })}
        />
        <Toggle
          label="Rooms you leave go quiet"
          note="Apps you left behind are muted until you’re back."
          on={s.hush}
          onChange={(hush) => onSave({ ...s, hush })}
        />
        <Toggle
          label="Show time in each room"
          note="How long you’ve been there today. It stays on this computer."
          on={s.clock}
          onChange={(clock) => onSave({ ...s, clock })}
        />
        <Toggle
          label="Start with Windows"
          on={s.autostart}
          onChange={(autostart) => onSave({ ...s, autostart })}
        />
      </Group>
      <Group title="In Every Room" note="These apps never get put away. Good for music or chat.">
        <Apps
          apps={s.everywhere}
          empty="Nothing yet."
          api={api}
          onChange={(everywhere) => onSave({ ...s, everywhere })}
        />
      </Group>
      {s.clock && (
        <Group title="Your Week" note="Time in each room. It stays on this computer.">
          <Week state={state} />
        </Group>
      )}
      <Backup api={api} onRestore={onRestore} />
      <Group
        title="Bring Everything Back"
        note={
          away
            ? `${away} window${away === 1 ? ' is' : 's are'} waiting in other rooms. Nothing is ever closed, only hidden.`
            : 'No windows are hidden right now.'
        }
      >
        <div className="flex flex-wrap gap-2">
          <Button disabled={!away} onClick={onBringBack}>
            Bring Them All Here
          </Button>
          <Button onClick={() => (sure ? void api.quit() : setSure(true))}>
            {sure ? 'Quit and Show All Windows' : 'Quit Rooms'}
          </Button>
        </div>
      </Group>
    </Panel>
  )
}
