import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, SET_LOCATIONS, SET_STATUSES } from '../db/schema'
import { progressOf } from '../db/sets'
import { AddSetSheet } from '../components/AddSetSheet'
import { ImportQueuePanel } from '../components/ImportQueuePanel'
import { SetThumb } from '../components/SetThumb'
import { countBy, EMPTY_FILTER, filterSets, type CollectionFilter, type SetRow, type SortKey } from '../lib/collection'
import { SetDetailScreen } from './SetDetailScreen'

const FILTER_KEY = 'collectionFilter'

export function SetsScreen() {
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const filter = useLiveQuery(async () => ({ ...EMPTY_FILTER, ...((await db.meta.get(FILTER_KEY))?.value as Partial<CollectionFilter> | undefined) }))
  const rows = useLiveQuery(async () => {
    const sets = (await db.sets.toArray()).filter((s) => s.deletedAt === null)
    const parts = await db.parts.toArray()
    const bySet = new Map<string, typeof parts>()
    for (const p of parts) (bySet.get(p.setId) ?? bySet.set(p.setId, []).get(p.setId)!).push(p)
    return sets.map((s): SetRow => ({ ...s, progress: progressOf(bySet.get(s.id) ?? []) }))
  })

  // The phone's back gesture closes the set detail instead of leaving the app.
  useEffect(() => {
    const onPop = () => setOpenId(null)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const open = (id: string) => { history.pushState({ set: id }, ''); setOpenId(id); document.querySelector('main')?.scrollTo(0, 0) }
  const close = () => { if (history.state?.set) history.back(); else setOpenId(null) }

  if (openId) return <SetDetailScreen setId={openId} onBack={close} />
  if (!rows || !filter) return null

  const save = (f: Partial<CollectionFilter>) => db.meta.put({ key: FILTER_KEY, value: { ...filter, ...f } })
  const shown = filterSets(rows, filter)
  const active = [filter.status, filter.location, filter.theme].filter(Boolean).length
  const themes = countBy(rows, 'theme')

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Sets</h1>
        {!adding && <button className="btn-primary" onClick={() => setAdding(true)}>+ Add</button>}
      </div>
      {adding && <AddSetSheet onDone={() => setAdding(false)} />}
      <ImportQueuePanel />

      {rows.length > 0 && (
        <div className="mb-3 space-y-2">
          <div className="flex gap-2">
            <input className="input" type="search" placeholder="Search name or number" aria-label="Search sets"
              value={filter.query} onChange={(e) => save({ query: e.target.value })} />
            <button className={`btn-secondary ${active ? 'ring-2 ring-red-600' : ''}`} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
              Filters{active ? ` · ${active}` : ''}
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 text-sm" aria-label="Location">
            <Chip on={!filter.location} label={`All ${rows.length}`} onClick={() => save({ location: null })} />
            {SET_LOCATIONS.map((l) => {
              const n = rows.filter((r) => r.location === l).length
              return n ? <Chip key={l} on={filter.location === l} label={`${l === 'In progress (table)' ? 'On the table' : l} ${n}`} onClick={() => save({ location: filter.location === l ? null : l })} /> : null
            })}
          </div>
          {showFilters && (
            <div className="card grid grid-cols-1 gap-2">
              <select className="input" aria-label="Status filter" value={filter.status ?? ''} onChange={(e) => save({ status: e.target.value || null })}>
                <option value="">Any status</option>
                {SET_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
              <select className="input" aria-label="Theme filter" value={filter.theme ?? ''} onChange={(e) => save({ theme: e.target.value || null })}>
                <option value="">Any theme</option>
                {themes.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}
              </select>
              <select className="input" aria-label="Sort" value={filter.sort} onChange={(e) => save({ sort: e.target.value as SortKey })}>
                <option value="recent">Sort: recently updated</option>
                <option value="name">Sort: name</option>
                <option value="progress">Sort: most complete</option>
              </select>
              {active > 0 && <button className="btn-secondary" onClick={() => save({ status: null, location: null, theme: null })}>Clear filters</button>}
            </div>
          )}
        </div>
      )}

      {rows.length === 0 && !adding && (
        <div className="card text-zinc-500">No sets yet. Tap <b>+ Add</b> to look one up by number or name, or paste your whole list.</div>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="card text-zinc-500">No sets match. Try clearing the search or filters.</p>}

      <ul className="space-y-3">
        {shown.map((s) => {
          const pct = Math.round(s.progress.pct * 100)
          const done = s.progress.needed > 0 && s.progress.found === s.progress.needed
          return (
            <li key={s.id}>
              <button className="card flex w-full gap-3 text-left" onClick={() => open(s.id)}>
                <SetThumb url={s.imageUrl} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{s.name}</span>
                    <span className="shrink-0 text-xs text-zinc-500">{s.setNum}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <span className={`rounded-full px-2 py-0.5 ${statusTone(s.status)}`}>{s.status}</span>
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{s.location}{s.subLocation ? ` · ${s.subLocation}` : ''}</span>
                    {s.source === 'sample' && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-900 dark:bg-sky-950 dark:text-sky-100">Sample</span>}
                  </div>
                  {s.progress.needed > 0 ? (
                    <>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <i className={`block h-full rounded-full ${done ? 'bg-green-600' : 'bg-red-600'}`} style={{ width: `${pct}%` }} />
                      </div>
                      <div className="mt-1 text-xs text-zinc-500">{s.progress.found.toLocaleString()} of {s.progress.needed.toLocaleString()} pieces · {pct}%</div>
                    </>
                  ) : (
                    <div className="mt-2 text-xs text-zinc-500">No parts list (added by hand)</div>
                  )}
                </div>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Chip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`min-h-9 shrink-0 whitespace-nowrap rounded-full px-3 font-medium ${on ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'bg-zinc-100 dark:bg-zinc-800'}`}>
      {label}
    </button>
  )
}

function statusTone(s: string): string {
  switch (s) {
    case 'Building': return 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-100'
    case 'Sorting': return 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'
    case 'Complete': return 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-100'
    case 'Complete (missing pieces)': return 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-100'
    default: return 'bg-zinc-100 dark:bg-zinc-800'
  }
}
