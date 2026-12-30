import { Dialog } from '@base-ui/react/dialog'
import { Menu } from '@base-ui/react/menu'
import { ArrowRightLeft, CornerDownLeft, Search } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { search } from '../lib/search'
import { LIGHTS, type LightName, type State } from '../lib/types'
import { AppIcon, cx, Key } from './kit'

const Swatch = ({ light }: { light: LightName }) => (
  <span
    aria-hidden="true"
    className="inline-block h-3 w-2 shrink-0 rounded-[0.0625rem]"
    style={{ background: `linear-gradient(${LIGHTS[light].top}, ${LIGHTS[light].low})` }}
  />
)

/** Every window in every room, by name. */
export function Find({
  open,
  words,
  state,
  onWords,
  onGo,
  onMove,
  onClose,
}: {
  open: boolean
  words: string
  state: State
  onWords(w: string): void
  onGo(room: string, pane: string): void
  /** Says what happened, in words. */
  onMove(pane: string, to: string): Promise<string>
  onClose(): void
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-veil transition-opacity duration-200 ease-out data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          className={cx(
            'fixed top-[14vh] left-1/2 flex max-h-[min(34rem,72vh)] w-[36rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl bg-panel text-ink',
            'shadow-[0_0_0_1px_var(--panel-edge),0_24px_60px_-20px_rgb(0_0_0/0.5)] outline-none',
            'transition-[translate,opacity] duration-200 ease-settle data-[ending-style]:-translate-y-2 data-[ending-style]:opacity-0 data-[starting-style]:-translate-y-2 data-[starting-style]:opacity-0',
          )}
        >
          <Dialog.Title className="sr-only">Find a Window</Dialog.Title>
          <Results {...{ words, state, onWords, onGo, onMove }} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Results({
  words,
  state,
  onWords,
  onGo,
  onMove,
}: {
  words: string
  state: State
  onWords(w: string): void
  onGo(room: string, pane: string): void
  onMove(pane: string, to: string): Promise<string>
}) {
  const [said, setSaid] = useState(''),
    [typing, setTyping] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const found = search(state.rooms, words)
  const arrows = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    // The box and then each window, in order. The menus have arrows of their own.
    const stops = [...box.current!.querySelectorAll<HTMLElement>('[data-stop]')],
      at = stops.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    e.preventDefault()
    // The first window is already chosen while you type, so the arrow goes on to the second.
    const next = at === 0 && e.key === 'ArrowDown' ? 2 : at + (e.key === 'ArrowDown' ? 1 : -1)
    stops[Math.max(0, Math.min(stops.length - 1, next))]?.focus()
  }
  return (
    <div ref={box} onKeyDown={arrows} className="flex min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line px-5">
        <Search size={18} className="shrink-0 text-quiet" aria-hidden="true" />
        <input
          data-stop
          name="find"
          aria-label="Find a window"
          placeholder="Find a window in any room…"
          autoComplete="off"
          spellCheck={false}
          value={words}
          onFocus={(e) => {
            setTyping(true)
            const end = e.target.value.length
            e.target.setSelectionRange(end, end)
          }}
          onBlur={() => setTyping(false)}
          onChange={(e) => {
            onWords(e.target.value)
            setSaid('')
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !found.length) return
            e.preventDefault()
            onGo(found[0].room.id, found[0].pane.id)
          }}
          className="h-14 min-w-0 flex-1 bg-transparent text-[1.0625rem] outline-none placeholder:text-quiet"
        />
        <Key>Esc</Key>
      </div>
      {found.length ? (
        <ul aria-label="Windows" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {found.map(({ pane, room }, i) => (
            <li
              key={pane.id}
              className={cx(
                'group flex items-center gap-1 rounded-control pr-1.5 transition-colors duration-100 focus-within:bg-field hover:bg-field',
                typing && i === 0 && 'bg-field',
              )}
            >
              <button
                type="button"
                data-stop
                onClick={() => onGo(room.id, pane.id)}
                className="flex h-14 min-w-0 flex-1 items-center gap-3.5 rounded-control px-3 text-left -outline-offset-2"
              >
                <AppIcon icon={pane.icon} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{pane.title}</span>
                  <span className="flex items-center gap-1.5 text-small text-quiet">
                    <span className="truncate">{pane.app}</span>
                    <span aria-hidden="true">·</span>
                    <Swatch light={room.light} />
                    <span className="truncate">
                      {room.name}
                      {room.id === state.current && ', you’re here'}
                    </span>
                  </span>
                </span>
                {typing && i === 0 && (
                  <CornerDownLeft size={16} className="shrink-0 text-quiet" aria-hidden="true" />
                )}
              </button>
              <Menu.Root>
                <Menu.Trigger
                  aria-label={`Move ${pane.title} to another room`}
                  className="grid size-9 shrink-0 place-items-center rounded-control text-quiet transition-colors duration-150 -outline-offset-2 hover:bg-field-hover hover:text-ink data-[popup-open]:bg-field-hover data-[popup-open]:text-ink"
                >
                  <ArrowRightLeft size={16} aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={6} align="end" className="z-10">
                    <Menu.Popup className="min-w-44 rounded-xl bg-panel p-1 text-ink shadow-[0_0_0_1px_var(--panel-edge),0_16px_40px_-12px_rgb(0_0_0/0.55)] outline-none transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0">
                      {state.rooms
                        .filter((r) => r.id !== room.id)
                        .map((r) => (
                          <Menu.Item
                            key={r.id}
                            onClick={() => void onMove(pane.id, r.id).then(setSaid)}
                            className="flex min-h-9 items-center gap-2.5 rounded-lg px-3 outline-none data-[highlighted]:bg-field"
                          >
                            <Swatch light={r.light} />
                            {r.id === state.current ? 'Bring Here' : `Move to ${r.name}`}
                          </Menu.Item>
                        ))}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-8 text-center text-quiet">
          {words.trim() ? 'No window has that name.' : 'No windows are open.'}
        </p>
      )}
      <p role="status" className={cx('px-5 text-small text-quiet', said && 'border-t border-line py-3')}>
        {said}
      </p>
    </div>
  )
}
