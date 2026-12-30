import { spent } from '../lib/keys'
import type { State } from '../lib/types'
import { lastDays } from '../lib/week'
import { cx, Tip } from './kit'

const name = (day: string, weekday: 'narrow' | 'long') =>
  new Intl.DateTimeFormat('en', { weekday }).format(new Date(`${day}T12:00`))

/** A row of seven small bars for each room, all to one scale. A real table underneath, so it reads aloud as one. */
export function Week({ state }: { state: State }) {
  const days = lastDays(),
    at = (day: string, room: string) => state.past[day]?.[room] ?? 0,
    top = Math.max(1, ...days.flatMap((d) => state.rooms.map((r) => at(d, r.id))))
  return (
    <table className="w-full table-fixed border-collapse">
      <caption className="sr-only">Time in each room over the last seven days</caption>
      <colgroup>
        <col className="w-32" />
        <col span={7} />
      </colgroup>
      <thead className="sr-only">
        <tr>
          <th scope="col">Room</th>
          {days.map((d, i) => (
            <th key={d} scope="col">
              {i === 6 ? 'Today' : name(d, 'long')}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {state.rooms.map((r) => {
          const total = days.reduce((n, d) => n + at(d, r.id), 0)
          return (
            <tr key={r.id}>
              <th scope="row" className="pt-3 pr-3 text-left align-bottom font-normal">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block text-small text-quiet tabular-nums">
                  {spent(total) || 'No time yet'}
                </span>
              </th>
              {days.map((d, i) => {
                const seconds = at(d, r.id),
                  said = spent(seconds) || 'No time'
                return (
                  <td key={d} className="p-0 pt-3 align-bottom">
                    <Tip title={said} lines={[`${r.name}, ${i === 6 ? 'today' : name(d, 'long')}`]}>
                      <div className="group flex h-11 items-end justify-center border-b border-line">
                        {seconds >= 60 && (
                          <span
                            aria-hidden="true"
                            style={{ height: `${Math.max(5, (seconds / top) * 100)}%` }}
                            className={cx(
                              'w-3.5 rounded-t-[0.25rem] transition-colors duration-150 group-hover:bg-solid',
                              i === 6 ? 'bg-solid' : 'bg-quiet/60',
                            )}
                          />
                        )}
                        <span className="sr-only">{said}</span>
                      </div>
                    </Tip>
                  </td>
                )
              })}
            </tr>
          )
        })}
      </tbody>
      <tfoot aria-hidden="true">
        <tr className="text-center text-[0.75rem] text-quiet">
          <td />
          {days.map((d, i) => (
            <td key={d} className={cx('pt-1.5', i === 6 && 'font-semibold text-ink')}>
              {name(d, 'narrow')}
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  )
}
