import { animate, useReducedMotion } from 'motion/react'
import { ArrowLeft, Settings as Gear } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Api } from './lib/api'
import { LIGHTS, type Room, type State } from './lib/types'
import { doorBox, DOOR_X, Hall, HOME, light, type Light, type Vec3, type View } from './scene/hall'
import { AppIcon, Button, cx, Key } from './ui/kit'
import { HallPanel, RoomPanel } from './ui/panels'

const OPEN = 1.3,
  AJAR = 0.34,
  EYE = HOME[1]
const SETTLE = [0.22, 1, 0.36, 1] as const
const inside = (i: number): Vec3 => [DOOR_X[i], EYE, -0.3]
const lightOf = (r: Room): Light => {
  const l = LIGHTS[r.light]
  return { top: light(l.top, l.power[0]), low: light(l.low, l.power[1]) }
}
type Phase = 'away' | 'hall' | 'walking'

export function App({ api }: { api: Api }) {
  const [state, setState] = useState<State | null>(null)
  useEffect(() => {
    void api.state().then(setState)
  }, [api])
  return state && <Hallway api={api} state={state} setState={setState} />
}

function Hallway({ api, state, setState }: { api: Api; state: State; setState(s: State): void }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    hall = useRef<Hall | null>(null),
    shell = useRef<HTMLDivElement>(null),
    still = useReducedMotion(),
    dark = useDark()
  const here = state.rooms.findIndex((r) => r.id === state.current)
  const [phase, setPhase] = useState<Phase>('away'),
    [chosen, setChosen] = useState(1 - here),
    [peek, setPeek] = useState<number | null>(null),
    [panel, setPanel] = useState<'room' | 'hall' | null>(null),
    [problem, setProblem] = useState(''),
    [note, setNote] = useState(state.rooms[here].note)
  const [view, setView] = useState<View>(() => ({
    cam: inside(here),
    day: dark ? 0 : 1,
    angle: state.rooms.map((_, i) => (i === here ? OPEN : 0)),
    glow: state.rooms.map(() => 1),
    lights: state.rooms.map(lightOf),
  }))
  const size = useSize()
  const live = useRef({ view, state, phase, note })
  live.current = { ...live.current, state, phase, note }

  const change = useCallback((next: Partial<View>) => {
    live.current.view = { ...live.current.view, ...next }
    setView(live.current.view)
  }, [])

  useLayoutEffect(() => {
    try {
      hall.current = new Hall(canvas.current!)
    } catch (e) {
      console.error(e) // the words and doors still work on a plain wall
    }
    return () => hall.current?.dispose()
  }, [])
  useLayoutEffect(() => {
    hall.current?.show(view)
  }, [view])
  useLayoutEffect(() => hall.current?.resize(), [size])
  useEffect(() => {
    if (phase === 'away') hall.current?.rest()
  }, [phase])
  useEffect(() => change({ day: dark ? 0 : 1 }), [dark, change])
  useEffect(() => change({ lights: state.rooms.map(lightOf) }), [state.rooms, change])

  /** Moves the camera and the doors together. */
  const move = useCallback(
    (to: { cam?: Vec3; angle?: number[] }, duration: number, ease: readonly number[] = SETTLE) => {
      const from = live.current.view
      return animate(0, 1, {
        duration: still ? 0 : duration,
        ease: ease as [number, number, number, number],
        onUpdate: (t) => {
          const mix = (a: number, b: number) => a + (b - a) * t
          change({
            ...(to.cam ? { cam: from.cam.map((v, i) => mix(v, to.cam![i])) as Vec3 } : {}),
            ...(to.angle ? { angle: from.angle.map((v, i) => mix(v, to.angle![i])) } : {}),
          })
        },
      })
    },
    [change, still],
  )
  const fade = useCallback(
    (to: number, duration: number) => animate(shell.current!, { opacity: to }, { duration, ease: 'easeOut' }),
    [],
  )

  // Doors follow attention: the one you are in stands open, and the one you look at comes ajar.
  const doors = useRef<ReturnType<typeof animate>>(undefined)
  useEffect(() => {
    if (phase !== 'hall') return
    doors.current?.stop()
    doors.current = move(
      {
        angle: state.rooms.map((_, i) =>
          i === here ? OPEN : i === (peek ?? -1) || (panel === 'room' && i === chosen) ? AJAR : 0,
        ),
      },
      0.55,
    )
  }, [phase, peek, here, panel, chosen, move, state.rooms.length])
  useEffect(() => {
    if (phase !== 'hall') return
    const run = move(
      { cam: panel ? [panel === 'room' ? 1.35 + DOOR_X[chosen] * 0.35 : 1.25, EYE, HOME[2]] : HOME },
      0.5,
    )
    return () => run.stop()
  }, [phase, panel, chosen, move])

  const leave = useCallback(
    async (to: string) => {
      const { state: s, note: written } = live.current,
        from = s.rooms.findIndex((r) => r.id === s.current),
        i = s.rooms.findIndex((r) => r.id === to)
      if (i < 0) return
      setPhase('walking')
      setPanel(null)
      setPeek(null)
      setProblem('')
      doors.current?.stop()
      const angle = s.rooms.map((_, k) => (k === i ? 1.5 : k === from ? live.current.view.angle[k] : 0))
      // The hallway already covers the screen, so the rooms can change over during the walk.
      const swap = i === from ? null : api.enter(to, written)
      const [result] = await Promise.allSettled([
        swap,
        s.settings.walk ? move({ cam: inside(i), angle }, 0.72, [0.6, 0, 0.35, 1]) : null,
      ])
      if (result.status === 'rejected') {
        change({ cam: HOME })
        setPhase('hall')
        setProblem(result.reason instanceof Error ? result.reason.message : String(result.reason))
        return
      }
      if (result.value) {
        setState(result.value.state)
        live.current.state = result.value.state
        setNote(result.value.state.rooms[i].note)
        if (result.value.stuck.length) {
          // Stay a moment: a window that didn't move should never be a surprise.
          change({ cam: HOME, angle: s.rooms.map((_, k) => (k === i ? OPEN : 0)) })
          setChosen(1 - i)
          setPhase('hall')
          setProblem(
            `${new Intl.ListFormat('en').format(result.value.stuck)} stayed on screen. Windows doesn’t let Rooms move apps that run as administrator.`,
          )
          return
        }
      }
      await fade(0, still ? 0.1 : 0.24)
      setPhase('away')
      await api.gone()
    },
    [api, change, fade, move, setState, still],
  )

  useEffect(() => {
    api.onCall(async (to) => {
      if (live.current.phase !== 'away') {
        if (live.current.phase === 'hall') void leave(to ?? live.current.state.current)
        return
      }
      const s = await api.state(),
        i = s.rooms.findIndex((r) => r.id === s.current)
      setState(s)
      live.current.state = s
      setNote(s.rooms[i].note)
      setChosen(1 - i)
      setProblem('')
      setPhase('walking')
      change({ cam: inside(i), angle: s.rooms.map((_, k) => (k === i ? OPEN : 0)) })
      live.current.note = s.rooms[i].note
      hall.current?.resize()
      await fade(1, still ? 0.1 : 0.16)
      if (to && to !== s.current) {
        if (s.settings.walk) await move({ cam: [DOOR_X[i] * 0.55, EYE, 4.2] }, 0.42, [0.3, 0, 0.4, 1])
        return leave(to)
      }
      if (to) return leave(s.current)
      if (s.settings.walk) await move({ cam: HOME }, 0.8)
      else change({ cam: HOME })
      setPhase('hall')
      shell.current
        ?.querySelector<HTMLElement>(`[data-door="${1 - i}"]`)
        ?.focus({ focusVisible: false } as FocusOptions)
    })
    if (!('__TAURI_INTERNALS__' in window)) (window as unknown as { call(to: null): void }).call(null)
    // The door to the computer is opened once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (phase !== 'hall' || panel) return
      const typing = (e.target as HTMLElement).tagName === 'TEXTAREA'
      if (e.key === 'Escape') {
        e.preventDefault()
        void leave(state.current)
      } else if (typing) return
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const i = e.key === 'ArrowLeft' ? 0 : 1
        shell.current?.querySelector<HTMLElement>(`[data-door="${i}"]`)?.focus()
      } else if (/^[12]$/.test(e.key)) void leave(state.rooms[+e.key - 1].id)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [phase, panel, leave, state])

  /** Shows a change at once and builds it on the newest state, so two quick ones can't undo each other. */
  const saves = useRef(0)
  const keep = (next: State, send: () => Promise<State>) => {
    const mine = ++saves.current
    live.current.state = next
    setState(next)
    void send().then(
      (s) => mine === saves.current && setState(s),
      (e) => setProblem(e instanceof Error ? e.message : String(e)),
    )
  }
  const save = (id: string, change: Partial<Room>) => {
    const s = live.current.state,
      room = { ...s.rooms.find((r) => r.id === id)!, ...change }
    keep({ ...s, rooms: s.rooms.map((r) => (r.id === id ? room : r)) }, () => api.saveRoom(room))
    if (room.wall === 'light' && (change.wall || change.light))
      void paint(lightOf(room)).then((png) => api.saveWall(id, png))
  }
  const target = state.rooms[chosen],
    ready = phase === 'hall'

  return (
    <div
      ref={shell}
      className="fixed inset-0 overflow-hidden bg-panel"
      style={{ opacity: 0 }}
      data-phase={phase}
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden="true" />
      <main
        inert={!ready}
        className={cx(
          'absolute inset-0 transition-opacity ease-out',
          ready ? 'opacity-100 duration-300' : 'opacity-0 duration-150',
        )}
      >
        <h1 className="sr-only">Hallway</h1>
        {state.rooms.map((r, i) => (
          <Doorway
            key={r.id}
            {...{ room: r, index: i, view, size }}
            here={i === here}
            onLook={(on) => {
              setPeek(on && i !== here ? i : null)
              if (on && i !== here) setChosen(i)
            }}
            onEnter={() => leave(r.id)}
            onReopen={() => void api.reopen().then(setState)}
          />
        ))}
        <NotePaper
          {...{ view, size, index: here, room: state.rooms[here], note, setNote }}
          onDone={() => note !== state.rooms[here].note && save(state.current, { note })}
        />
        {!panel && (
          <footer className="absolute inset-x-8 bottom-7 grid grid-cols-[1fr_auto_1fr] items-center">
            <Button look="bare" className="-ml-3 justify-self-start" onClick={() => leave(state.current)}>
              <ArrowLeft size={18} aria-hidden="true" />
              Back to {state.rooms[here].name}
              <Key>Esc</Key>
            </Button>
            <div className="flex items-center gap-2">
              <Button look="solid" onClick={() => leave(target.id)}>
                Enter {target.name}
              </Button>
              <Button look="bare" onClick={() => setPanel('room')}>
                Arrange It
              </Button>
            </div>
            <Button look="bare" className="-mr-3 justify-self-end" onClick={() => setPanel('hall')}>
              <Gear size={18} aria-hidden="true" />
              Settings
            </Button>
          </footer>
        )}
        <p
          role="status"
          className="absolute top-8 left-1/2 w-[34rem] max-w-[90vw] -translate-x-1/2 text-center text-balance text-ink"
        >
          {problem}
        </p>
      </main>
      <RoomPanel
        room={panel === 'room' ? target : null}
        outputs={state.outputs}
        api={api}
        onSave={(change) => save(target.id, change)}
        onClose={() => setPanel(null)}
      />
      <HallPanel
        open={panel === 'hall'}
        state={state}
        api={api}
        onSave={(settings) => keep({ ...live.current.state, settings }, () => api.saveSettings(settings))}
        onBringBack={() => void api.bringBack().then(setState)}
        onClose={() => setPanel(null)}
      />
    </div>
  )
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
function Doorway({
  room,
  index,
  here,
  view,
  size,
  onLook,
  onEnter,
  onReopen,
}: {
  room: Room
  index: number
  here: boolean
  view: View
  size: Size
  onLook(on: boolean): void
  onEnter(): void
  onReopen(): void
}) {
  const box = doorBox(index, view, size.width, size.height),
    windows = room.panes.length,
    back = room.before.length,
    status = here
      ? 'You’re here'
      : windows
        ? `${plural(windows, 'window')} waiting`
        : back
          ? `${plural(back, 'app')} will reopen`
          : 'Empty'
  const apps = [...new Map(room.panes.map((p) => [p.app, p])).values()]
  return (
    <section aria-label={room.name}>
      <div
        className="absolute w-80 -translate-x-1/2 -translate-y-full text-center"
        style={{ left: box.left + box.width / 2, top: box.top - box.scale * 0.13 }}
      >
        <h2 className="truncate text-sign font-medium tracking-[-0.015em]">{room.name}</h2>
        <p className="mt-1 text-quiet">{status}</p>
      </div>
      <button
        type="button"
        data-door={index}
        aria-label={here ? `Back to ${room.name}` : `Enter ${room.name}, ${status.toLowerCase()}`}
        onClick={onEnter}
        onPointerEnter={() => onLook(true)}
        onPointerLeave={() => onLook(false)}
        onFocus={() => onLook(true)}
        onBlur={() => onLook(false)}
        className="absolute rounded-[0.125rem]"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      />
      {!here && room.note && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 rotate-[-1.2deg] bg-paper p-4 text-on-paper shadow-(--paper-shadow)"
          style={{ left: box.left + box.width / 2, top: box.top + box.scale * 0.62, width: box.scale * 0.78 }}
        >
          <p className="line-clamp-6 font-hand text-[1.0625rem] leading-snug break-words">{room.note}</p>
        </div>
      )}
      <ul
        aria-label={`Apps in ${room.name}`}
        className="absolute flex -translate-x-1/2 items-center gap-3 text-ink"
        style={{ left: box.left + box.width / 2, top: box.top + box.height + box.scale * 0.17 }}
      >
        {apps.slice(0, 6).map((p) => (
          <li key={p.id} title={p.title} className="grid place-items-center">
            <AppIcon icon={p.icon} />
            <span className="sr-only">{p.app}</span>
          </li>
        ))}
        {apps.length > 6 && <li className="text-small tabular-nums">+{apps.length - 6}</li>}
        {here && !!back && (
          <li>
            <Button onClick={onReopen}>Reopen {plural(back, 'app')} from before the restart</Button>
          </li>
        )}
      </ul>
    </section>
  )
}

/** The paper by the door you came out of. What you write is on that door when you come back. */
function NotePaper({
  view,
  size,
  index,
  room,
  note,
  setNote,
  onDone,
}: {
  view: View
  size: Size
  index: number
  room: Room
  note: string
  setNote(s: string): void
  onDone(): void
}) {
  // It hangs on the wall between the door and the edge of the screen, however narrow that is.
  const box = doorBox(index, view, size.width, size.height),
    wall = doorBox(0, { cam: HOME }, size.width, size.height).left,
    width = Math.min(Math.max(168, box.scale * 0.78), wall - 32),
    gap = Math.min(box.scale * 0.18, (wall - width) / 2) + width / 2,
    at = { x: index === 0 ? box.left - gap : box.left + box.width + gap, y: box.top + box.scale * 0.62 }
  return (
    <div
      className="absolute -translate-x-1/2 rotate-[0.8deg] bg-paper p-4 text-on-paper shadow-(--paper-shadow) transition-[rotate] duration-200 ease-settle focus-within:rotate-0 outline-offset-4 outline-ink has-[:focus-visible]:outline-2"
      style={{ left: at.x, top: at.y, width }}
    >
      <label htmlFor="note" className="sr-only">
        A note for when you come back to {room.name}
      </label>
      <textarea
        id="note"
        name="note"
        rows={5}
        maxLength={160}
        autoComplete="off"
        placeholder="Leave a note for when you’re back…"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onBlur={onDone}
        className="block w-full resize-none bg-transparent font-hand text-[1.0625rem] leading-snug outline-none placeholder:text-paper-quiet"
      />
    </div>
  )
}

interface Size {
  width: number
  height: number
}
function useSize(): Size {
  const read = () => ({ width: innerWidth, height: innerHeight })
  const [size, set] = useState(read)
  useEffect(() => {
    const on = () => set(read())
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return size
}
function useDark() {
  const query = '(prefers-color-scheme: dark)',
    [dark, set] = useState(() => matchMedia(query).matches)
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-day', !dark)
  }, [dark])
  useEffect(() => {
    const m = matchMedia(query),
      on = () => set(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return dark
}

/** The view from inside a room, at the size of the screen, for use as a wallpaper. */
async function paint(l: Light): Promise<Uint8Array> {
  const c = document.createElement('canvas')
  c.width = Math.round(screen.width * devicePixelRatio)
  c.height = Math.round(screen.height * devicePixelRatio)
  const h = new Hall(c)
  h.view = { cam: inside(0), day: 0, angle: [OPEN, 0], glow: [1, 1], lights: [l, l] }
  h.draw()
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'))
  h.dispose()
  return new Uint8Array(await blob!.arrayBuffer())
}
