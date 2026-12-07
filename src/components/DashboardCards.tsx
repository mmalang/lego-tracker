import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { buildDashboard } from '../lib/dashboard'
import { statusLook } from '../lib/status'

/** Overall progress and the headline numbers. */
export function DashboardCards({ onShowLocation, onShowMissing }: { onShowLocation: (location: string) => void; onShowMissing: () => void }) {
  const d = useLiveQuery(async () => {
    const [sets, parts, rows, orders, history, extras] = await Promise.all([
      db.sets.toArray(), db.parts.toArray(), db.missing.toArray(), db.orders.toArray(), db.history.toArray(), db.extras.toArray(),
    ])
    return buildDashboard(sets, parts, rows, orders, history, extras.reduce((n, e) => n + e.qty, 0))
  })
  if (!d) return null
  if (d.sets === 0) return <p className="card text-zinc-500">Add your sets (Sets → Add set) to see your progress here.</p>
  const pct = Math.round(d.pctRebuilt * 100)

  return (
    <div className="space-y-3">
      <div className="card space-y-2">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold text-zinc-500">Collection rebuilt</span>
          <span className="text-sm text-zinc-500">{d.piecesFound.toLocaleString()} of {d.piecesNeeded.toLocaleString()} pieces</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-display text-4xl font-bold tabular-nums">{pct}%</span>
          <div className="h-3 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <i className={`block h-full rounded-full ${pct === 100 ? 'bg-green-600' : 'bg-red-600'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
        <StatusBar byStatus={d.byStatus} total={d.sets} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Stat value={`${d.completeSets} / ${d.sets}`} label="sets complete" />
        <Stat value={d.completeThisMonth} label="completed this month" />
        <Stat value={d.missing.total.toLocaleString()} label="pieces still missing" onClick={onShowMissing}
          note={d.missing.total ? `${d.missing.needed} needed · ${d.missing.ordered} ordered · ${d.missing.received} received` : undefined} />
        <Stat value={d.openOrders.count} label={d.openOrders.count === 1 ? 'open order' : 'open orders'} onClick={onShowMissing}
          note={d.openOrders.count ? `${d.openOrders.pieces} pieces on the way` : undefined} />
      </div>

      <div className="card space-y-2">
        <h3 className="font-display text-lg font-semibold">Where things are</h3>
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {d.byLocation.map((l) => (
            <li key={l.location}>
              <button className="flex min-h-12 w-full items-start gap-3 py-2 text-left disabled:opacity-50" disabled={!l.count} onClick={() => onShowLocation(l.location)}>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{l.location === 'In progress (table)' ? 'On the table' : l.location}</span>
                  {l.subLocations.length > 0 && (
                    <span className="block text-xs text-zinc-500">{l.subLocations.map((s) => `${s.name} (${s.count})`).join(' · ')}</span>
                  )}
                </span>
                <span className="text-lg font-bold tabular-nums">{l.count}</span>
                <span className="pt-1 text-zinc-400" aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
        {d.extras > 0 && <p className="text-xs text-zinc-500">Plus {d.extras} loose pieces in Extras (below).</p>}
      </div>
    </div>
  )
}

function Stat({ value, label, note, onClick }: { value: string | number; label: string; note?: string; onClick?: () => void }) {
  const body = (
    <>
      <span className="block font-display text-2xl font-bold tabular-nums">{value}</span>
      <span className="block text-xs text-zinc-500">{label}</span>
      {note && <span className="mt-1 block text-[11px] leading-tight text-zinc-500">{note}</span>}
    </>
  )
  return onClick ? <button className="card p-3 text-left" onClick={onClick}>{body}</button> : <div className="card p-3">{body}</div>
}

/** Sets by status, as a legend of coloured dots (the bar above already shows pieces). */
function StatusBar({ byStatus }: { byStatus: { status: string; count: number }[]; total: number }) {
  const shown = byStatus.filter((s) => s.count > 0)
  return (
    <ul className="flex flex-wrap gap-x-3.5 gap-y-1 pt-1 text-[13px] text-zinc-700 dark:text-zinc-300" aria-label="Sets by status">
      {shown.map((s) => (
        <li key={s.status} className="flex items-center gap-1.5"><i className={`inline-block h-2 w-2 rounded-full ${statusLook(s.status).dot}`} />{statusLook(s.status).short} <b className="tabular-nums">{s.count}</b></li>
      ))}
    </ul>
  )
}
