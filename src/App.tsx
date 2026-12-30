import { animate, useReducedMotion } from 'motion/react'
import { ArrowLeft, Lock, Search, Settings as Gear } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Api } from './lib/api'
import { choosing, spent } from './lib/keys'
import { LIGHTS, type Room, type State } from './lib/types'
import { doorBox, doorsFor, EYE, Hall, homeFor, light, type Light, type Vec3, type View } from './scene/hall'
import { Find } from './ui/find'
import { AppIcon, Button, cx, Key, Tip } from './ui/kit'
import { HallPanel, RoomPanel } from './ui/panels'

const OPEN = 1.3,
  AJAR = 0.34
const SETTLE = [0.22, 1, 0.36, 1] as const
const inside = (doors: number[], i: number): Vec3 => [doors[i], EYE, -0.3]
const beside = (i: number) => (i === 0 ? 1 : i - 1)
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
  const here = state.rooms.findIndex((r) => r.id === state.current),
    size = useSize(),
    doors = useMemo(() => doorsFor(state.rooms.length), [state.rooms.length]),
    home = useMemo(() => homeFor(doors, size.width, size.height), [doors, size])
  const [phase, setPhase] = useState<Phase>('away'),
    [chosen, setChosen] = useState(beside(here)),
    [peek, setPeek] = useState<number | null>(null),
    [panel, setPanel] = useState<'room' | 'hall' | 'find' | null>(null),
    [words, setWords] = useState(''),
    [problem, setProblem] = useState(''),
    [carry, setCarry] = useState<string[]>([]),
    [note, setNote] = useState(state.rooms[here].note)
  const [view, setView] = useState<View>(() => ({
    cam: inside(doors, here),
    day: dark ? 0 : 1,
    angle: state.rooms.map((_, i) => (i === here ? OPEN : 0)),
    glow: state.rooms.map(() => 1),
    lights: state.rooms.map(lightOf),
    doors,
  }))
  const live = useRef({ view, state, phase, note, carry, home, panel })
  live.current = { ...live.current, state, phase, note, carry, home, panel }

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
  useEffect(() => {
    // A room can change light or dark mode as you walk in. The hallway waits until you are through the door.
    if (phase !== 'walking') change({ day: dark ? 0 : 1 })
  }, [dark, phase, change])
  useLayoutEffect(() => {
    // A new door starts shut, and the others keep the angle they have.
    const { angle } = live.current.view
    change({
      lights: state.rooms.map(lightOf),
      doors,
      angle: state.rooms.map((_, i) => angle[i] ?? 0),
      glow: state.rooms.map(() => 1),
    })
  }, [state.rooms, doors, change])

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
  const swinging = useRef<ReturnType<typeof animate>>(undefined)
  useEffect(() => {
    if (phase !== 'hall') return
    swinging.current?.stop()
    swinging.current = move(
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
      {
        cam:
          panel && panel !== 'find'
            ? [panel === 'room' ? doors[chosen] * 0.75 + home[2] * 0.12 : home[2] * 0.2, EYE, home[2]]
            : home,
      },
      0.5,
    )
    return () => run.stop()
  }, [phase, panel, chosen, move, doors, home])

  const leave = useCallback(
    async (to: string, focus: string | null = null) => {
      const { state: s, note: written, carry: along } = live.current,
        doors = doorsFor(s.rooms.length),
        from = s.rooms.findIndex((r) => r.id === s.current),
        i = s.rooms.findIndex((r) => r.id === to)
      if (i < 0) return
      setPhase('walking')
      setPanel(null)
      setPeek(null)
      setProblem('')
      swinging.current?.stop()
      const angle = s.rooms.map((_, k) => (k === i ? 1.5 : k === from ? live.current.view.angle[k] : 0))
      // The hallway already covers the screen, so the rooms can change over during the walk.
      const swap = i === from ? null : api.enter(to, written, along)
      const [result] = await Promise.allSettled([
        swap,
        s.settings.walk ? move({ cam: inside(doors, i), angle }, 0.72, [0.6, 0, 0.35, 1]) : null,
      ])
      if (result.status === 'rejected') {
        change({ cam: live.current.home })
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
          change({ cam: live.current.home, angle: s.rooms.map((_, k) => (k === i ? OPEN : 0)) })
          setChosen(beside(i))
          setPhase('hall')
          setProblem(
            `${new Intl.ListFormat('en').format(result.value.stuck)} stayed on screen. Windows doesn’t let Rooms move apps that run as administrator.`,
          )
          return
        }
      }
      await fade(0, still ? 0.1 : 0.24)
      setPhase('away')
      await api.gone(focus)
    },
    [api, change, fade, move, setState, still],
  )

  useEffect(() => {
    api.onCall(async (to) => {
      if (choosing.key) return
      if (live.current.phase !== 'away') {
        if (live.current.phase === 'hall') void leave(to ?? live.current.state.current)
        return
      }
      const s = await api.state(),
        i = s.rooms.findIndex((r) => r.id === s.current)
      setState(s)
      live.current.state = s
      setNote(s.rooms[i].note)
      setChosen(beside(i))
      setProblem('')
      setPhase('walking')
      const stand = doorsFor(s.rooms.length)
      setCarry([])
      live.current.carry = []
      change({
        cam: inside(stand, i),
        doors: stand,
        lights: s.rooms.map(lightOf),
        glow: s.rooms.map(() => 1),
        angle: s.rooms.map((_, k) => (k === i ? OPEN : 0)),
      })
      live.current.note = s.rooms[i].note
      hall.current?.resize()
      await fade(1, still ? 0.1 : 0.16)
      if (to && to !== s.current) {
        if (s.settings.walk) await move({ cam: [stand[i] * 0.55, EYE, 4.2] }, 0.42, [0.3, 0, 0.4, 1])
        return leave(to)
      }
      if (to) return leave(s.current)
      if (s.settings.walk) await move({ cam: live.current.home }, 0.8)
      else change({ cam: live.current.home })
      setPhase('hall')
      shell.current
        ?.querySelector<HTMLElement>(`[data-door="${beside(i)}"]`)
        ?.focus({ focusVisible: false } as FocusOptions)
    })
    if (!('__TAURI_INTERNALS__' in window)) (window as unknown as { call(to: null): void }).call(null)
    // The door to the computer is opened once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const find = useCallback((first: string) => {
    setWords(first)
    setPanel('find')
    live.current.panel = 'find' // at once, for whoever types quickly
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { phase, panel, state } = live.current
      if (
        phase === 'hall' &&
        panel === 'find' &&
        !(e.target as HTMLElement).closest('[role=dialog]') &&
        e.key.length === 1 &&
        !e.ctrlKey
      ) {
        // Typed before the box had the keyboard. No letter is lost.
        e.preventDefault()
        return setWords((w) => w + e.key)
      }
      if (phase !== 'hall' || panel) return
      const typing = (e.target as HTMLElement).tagName === 'TEXTAREA'
      if (e.key === 'Escape') {
        e.preventDefault()
        void leave(state.current)
      } else if (typing) return
      else if (e.ctrlKey && e.code === 'KeyF') {
        e.preventDefault()
        find('')
      } else if (/^\p{L}$/u.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        // Just start typing: the letter is the first of what you're looking for.
        e.preventDefault()
        find(e.key)
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const at = document.activeElement?.getAttribute('data-door'),
          from = at ? +at : state.rooms.findIndex((r) => r.id === state.current),
          to = Math.min(state.rooms.length - 1, Math.max(0, from + (e.key === 'ArrowLeft' ? -1 : 1)))
        shell.current?.querySelector<HTMLElement>(`[data-door="${to}"]`)?.focus()
      } else if (/^[1-4]$/.test(e.key) && state.rooms[+e.key - 1]) void leave(state.rooms[+e.key - 1].id)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [leave, find])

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
  const target = state.rooms[chosen] ?? state.rooms[beside(here)],
    timed = state.settings.clock && state.rooms.some((r) => spent(r.today)),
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
            {...{ room: r, index: i, view, size, timed }}
            here={i === here}
            chosen={r === target}
            onGo={(pane) => leave(r.id, pane)}
            onMore={() => find(r.name)}
            onLook={(on) => {
              setPeek(on && i !== here ? i : null)
              if (on && i !== here) setChosen(i)
            }}
            onEnter={() => leave(r.id)}
            onReopen={() => void api.reopen().then(setState)}
            carry={carry}
            onCarry={(ids) =>
              setCarry((c) =>
                ids.every((x) => c.includes(x))
                  ? c.filter((x) => !ids.includes(x))
                  : [...new Set([...c, ...ids])],
              )
            }
          />
        ))}
        <NotePaper
          {...{
            view,
            size,
            home,
            index: here,
            last: here === state.rooms.length - 1,
            room: state.rooms[here],
            note,
            setNote,
          }}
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
            <div className="-mr-3 flex items-center justify-self-end">
              <Button look="bare" onClick={() => find('')}>
                <Search size={18} aria-hidden="true" />
                Find a Window
              </Button>
              <Button look="bare" onClick={() => setPanel('hall')}>
                <Gear size={18} aria-hidden="true" />
                Settings
              </Button>
            </div>
          </footer>
        )}
        <p
          role="status"
          className="absolute top-8 left-1/2 w-[34rem] max-w-[90vw] -translate-x-1/2 text-center text-balance text-ink"
        >
          {problem}
        </p>
      </main>
      <Find
        open={panel === 'find'}
        words={words}
        onWords={setWords}
        state={state}
        onGo={(room, pane) => leave(room, pane)}
        onMove={async (pane, to) => {
          const title = state.rooms.flatMap((r) => r.panes).find((p) => p.id === pane)?.title
          try {
            const { state: next, stuck } = await api.moveWindows([pane], to)
            live.current.state = next
            setState(next)
            setCarry((c) => c.filter((x) => x !== pane))
            if (stuck.length) return `${title} stayed here. Windows doesn’t let Rooms move it.`
            return to === next.current
              ? `${title} is here now.`
              : `${title} is in ${next.rooms.find((r) => r.id === to)!.name} now.`
          } catch (e) {
            return e instanceof Error ? e.message : String(e)
          }
        }}
        onClose={() => setPanel(null)}
      />
      <RoomPanel
        room={panel === 'room' ? target : null}
        at={target ? state.rooms.findIndex((r) => r.id === target.id) : 0}
        count={state.rooms.length}
        outputs={state.outputs}
        inputs={state.inputs}
        api={api}
        onSave={(change) => save(target.id, change)}
        onMove={(by) => {
          const id = target.id
          void api.moveRoom(id, by).then(
            (s) => {
              live.current.state = s
              setState(s)
              setChosen(s.rooms.findIndex((r) => r.id === id))
            },
            (e) => setProblem(e instanceof Error ? e.message : String(e)),
          )
        }}
        onRemove={
          state.rooms.length > 2 && target.id !== state.current
            ? () => {
                setPanel(null)
                setChosen(beside(here))
                void api.removeRoom(target.id).then(setState)
              }
            : null
        }
        onClose={() => setPanel(null)}
      />
      <HallPanel
        open={panel === 'hall'}
        state={state}
        api={api}
        onSave={(settings) => keep({ ...live.current.state, settings }, () => api.saveSettings(settings))}
        onAdd={(name, l) => {
          setPanel(null)
          void api.addRoom(name, l).then((s) => {
            setState(s)
            setChosen(s.rooms.length - 1)
          })
        }}
        onRestore={(next) => {
          setState(next)
          live.current.state = next
          setNote(next.rooms.find((r) => r.id === next.current)!.note)
          setChosen(beside(next.rooms.findIndex((r) => r.id === next.current)))
          // The painted wallpapers belonged to the old rooms.
          for (const room of next.rooms.filter((r) => r.wall === 'light'))
            void paint(lightOf(room)).then((png) => api.saveWall(room.id, png))
        }}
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
  chosen,
  timed,
  view,
  size,
  onGo,
  onMore,
  onLook,
  onEnter,
  onReopen,
  carry,
  onCarry,
}: {
  room: Room
  index: number
  here: boolean
  /** The door that Enter and Arrange It are about. */
  chosen: boolean
  /** Some room has a time to show, so every room keeps a line for it and the names stay level. */
  timed: boolean
  view: View
  size: Size
  onGo(pane: string): void
  onMore(): void
  onLook(on: boolean): void
  onEnter(): void
  onReopen(): void
  carry: string[]
  onCarry(ids: string[]): void
}) {
  const box = doorBox(index, view, size.width, size.height),
    windows = room.waiting,
    shut = room.private && !here,
    along = here ? room.panes.filter((p) => carry.includes(p.id)).length : 0,
    back = room.before.length,
    status = here
      ? along
        ? `${plural(along, 'window')} coming with you`
        : 'You’re here'
      : windows
        ? `${plural(windows, 'window')} ${shut ? 'inside' : 'waiting'}`
        : back
          ? `${plural(back, 'app')} will reopen`
          : 'Empty',
    time = spent(room.today)
  const apps = [...Map.groupBy(room.panes, (p) => p.app).values()],
    // As many icons as fit before they would meet the ones under the next door.
    apart = (view.doors[1] - view.doors[0]) * box.scale,
    tight = apart < 260,
    fit = Math.min(7, Math.floor((apart - 8) / (tight ? 38 : 46))),
    some = apps.length > fit ? apps.slice(0, fit - 1) : apps,
    icon = tight ? 24 : 28,
    tile = cx(
      'grid place-items-center rounded-control transition-[translate,background-color,box-shadow] duration-200 ease-settle',
      tight ? 'size-9' : 'size-11',
    )
  return (
    <section aria-label={room.name}>
      <div
        className="absolute w-80 -translate-x-1/2 -translate-y-full text-center"
        style={{ left: box.left + box.width / 2, top: box.top - box.scale * 0.13 }}
      >
        <h2
          className={cx(
            'truncate text-sign font-medium tracking-[-0.015em] transition-colors duration-200',
            !here && !chosen && 'text-quiet',
          )}
        >
          {room.name}
        </h2>
        <p className="mt-1 text-quiet">{status}</p>
        {timed && (
          <p className="min-h-[1.4em] text-small text-quiet tabular-nums">{time && `${time} today`}</p>
        )}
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
          className={cx(
            'pointer-events-none absolute -translate-x-1/2 rotate-[-1.2deg] bg-paper text-on-paper shadow-(--paper-shadow)',
            box.width < 150 ? 'p-2.5 text-small' : 'p-4 text-[1.0625rem]',
          )}
          style={{ left: box.left + box.width / 2, top: box.top + box.scale * 0.62, width: box.scale * 0.78 }}
        >
          <p className="line-clamp-6 font-hand leading-snug break-words">{room.note}</p>
        </div>
      )}
      <ul
        aria-label={`Apps in ${room.name}`}
        className="absolute flex -translate-x-1/2 items-center gap-0.5 text-ink"
        style={{ left: box.left + box.width / 2, top: box.top + box.height + box.scale * 0.07 }}
      >
        {shut && (
          <li className="flex h-11 items-center gap-2 text-small text-quiet">
            <Lock size={14} aria-hidden="true" />
            Private
          </li>
        )}
        {some.map((list) => {
          const [p] = list,
            ids = list.map((x) => x.id),
            on = ids.every((x) => carry.includes(x)),
            titles = list.slice(0, 5).map((x) => x.title)
          return (
            <li key={p.app}>
              {here ? (
                <Tip title={on ? `${p.app} comes with you` : `Take ${p.app} with you`} lines={titles}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`Take ${p.app} with you`}
                    onClick={() => onCarry(ids)}
                    className={cx(
                      tile,
                      on
                        ? '-translate-y-1.5 bg-solid/15 shadow-[0_0_0_1.5px_var(--ink)]'
                        : 'hover:bg-solid/10',
                    )}
                  >
                    <AppIcon icon={p.icon} size={icon} />
                  </button>
                </Tip>
              ) : (
                <Tip title={`Go to ${p.app}`} lines={titles}>
                  <button
                    type="button"
                    aria-label={`Go to ${p.app} in ${room.name}`}
                    onClick={() => onGo(p.id)}
                    className={cx(tile, 'hover:bg-solid/10')}
                  >
                    <AppIcon icon={p.icon} size={icon} />
                  </button>
                </Tip>
              )}
            </li>
          )
        })}
        {apps.length > some.length && (
          <li>
            <button
              type="button"
              aria-label={`+${apps.length - some.length}, show every window in ${room.name}`}
              onClick={onMore}
              className={cx(tile, 'text-small font-medium tabular-nums hover:bg-solid/10')}
            >
              +{apps.length - some.length}
            </button>
          </li>
        )}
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
  home,
  index,
  last,
  room,
  note,
  setNote,
  onDone,
}: {
  view: View
  size: Size
  home: Vec3
  index: number
  last: boolean
  room: Room
  note: string
  setNote(s: string): void
  onDone(): void
}) {
  // It hangs on the wall between the door and the edge of the screen, however narrow that is.
  const box = doorBox(index, view, size.width, size.height),
    boxAt = (i: number) => doorBox(i, { cam: home, doors: view.doors }, size.width, size.height),
    // The outer wall for the first and last door, or the gap to the next door for one in the middle.
    wall =
      index === 0 || last ? boxAt(0).left : boxAt(index + 1).left - boxAt(index).left - boxAt(index).width,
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
  h.view = { cam: inside([0], 0), day: 0, angle: [OPEN], glow: [1], lights: [l], doors: [0] }
  h.draw()
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'))
  h.dispose()
  return new Uint8Array(await blob!.arrayBuffer())
}
