import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { ArrowLeft, ArrowRight, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Api } from '../lib/api'
import { LIGHTS, type LaunchApp, type LightName, type Room, type Settings, type State } from '../lib/types'
import { MAX_ROOMS } from '../scene/shader'
import { AppIcon, Button, Choice, Group, Key, Panel, Pick, Range, Toggle } from './kit'

function Apps({
  apps,
  empty,
  onChange,
  api,
}: {
  apps: LaunchApp[]
  empty: string
  onChange(a: LaunchApp[]): void
  api: Api
}) {
  const add = async () => {
    const a = await api.pickApp()
    if (a && !apps.some((x) => x.path === a.path)) onChange([...apps, a])
  }
  return (
    <>
      {apps.length ? (
        <ul className="mb-3">
          {apps.map((a) => (
            <li key={a.path} className="flex min-h-10 items-center gap-3">
              <span className="text-quiet">
                <AppIcon icon={null} size={18} />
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
      <Button onClick={add}>
        <Plus size={16} aria-hidden="true" />
        Add an App
      </Button>
    </>
  )
}

export function RoomPanel({
  room,
  at,
  count,
  outputs,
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
  outputs: State['outputs']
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
      {room && <RoomForm key={room.id} {...{ room, at, count, outputs, api, onSave, onMove, onRemove }} />}
    </Panel>
  )
}
function RoomForm({
  room,
  at,
  count,
  outputs,
  api,
  onSave,
  onMove,
  onRemove,
}: {
  room: Room
  at: number
  count: number
  outputs: State['outputs']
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
          maxLength={24}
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
      <Group title="Sound">
        <Pick
          label="Sound comes from"
          value={room.output ?? ''}
          options={[
            { value: '', label: 'Whatever is in use' },
            ...outputs.map((o) => ({ value: o.id, label: o.name })),
            ...(room.output && !outputs.some((o) => o.id === room.output)
              ? [{ value: room.output, label: 'A device that isn’t connected' }]
              : []),
          ]}
          onChange={(v) => save({ output: v || null })}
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
      <Group title="Opens with the Room" note="Started when you walk in, if they aren’t already here.">
        <Apps apps={room.opens} empty="Nothing yet." api={api} onChange={(opens) => save({ opens })} />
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
      {onRemove && (
        <Group
          title="Remove This Room"
          note={
            room.panes.length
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

const IDEAS: [name: string, light: LightName][] = [
  ['Movie', 'rose'],
  ['Study', 'moss'],
  ['Create', 'reef'],
  ['Quiet', 'moon'],
]
export function HallPanel({
  open,
  state,
  api,
  onSave,
  onAdd,
  onBringBack,
  onClose,
}: {
  open: boolean
  state: State
  api: Api
  onSave(s: Settings): void
  onAdd(name: string, light: LightName): void
  onBringBack(): void
  onClose(): void
}) {
  const s = state.settings,
    away = state.rooms.filter((r) => r.id !== state.current).reduce((n, r) => n + r.panes.length, 0),
    [sure, setSure] = useState(false)
  useEffect(() => setSure(false), [open])
  const keys = [
    ['Ctrl+Alt+R', 'Step into the hall'],
    ...state.rooms.map((r, i) => [`Ctrl+Alt+${i + 1}`, `Go straight to ${r.name}`]),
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
          </div>
        )}
      </Group>
      <Group title="Keys">
        <dl>
          {keys.map(([k, what]) => (
            <div key={k} className="flex min-h-9 items-center justify-between gap-4">
              <dt>
                {what}
                {state.taken.includes(k) && (
                  <span className="block text-small text-warn">Another app uses these keys</span>
                )}
              </dt>
              <dd className="flex gap-1">
                {k.split('+').map((x) => (
                  <Key key={x}>{x}</Key>
                ))}
              </dd>
            </div>
          ))}
        </dl>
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
