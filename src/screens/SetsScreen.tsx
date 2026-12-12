import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, SET_LOCATIONS, SET_STATUSES } from '../db/schema'
import { deleteSet, progressOf, restoreSet } from '../db/sets'
import { useToast } from '../components/Toast'
import { SwipeToDelete } from '../components/SwipeToDelete'
import { AddSetSheet } from '../components/AddSetSheet'
import { ImportQueuePanel } from '../components/ImportQueuePanel'
import { SetThumb } from '../components/SetThumb'
import { ScreenHeader } from '../components/ScreenHeader'
import { locationLabel, statusLook } from '../lib/status'
import { countBy, EMPTY_FILTER, filterSets, type CollectionFilter, type SetRow, type SortKey } from '../lib/collection'
import { SetDetailScreen } from './SetDetailScreen'

const FILTER_KEY = 'collectionFilter'

export function SetsScreen({ onOpenBackup }: { onOpenBackup: () => void }) {
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [showFilters, setShowFilters] = useState(false)
  const toast = useToast()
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
    // Read the state rather than always closing: closing a piece pop-up also goes back one step.
    const onPop = () => setOpenId((history.state?.set as string | undefined) ?? null)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const open = (id: string) => { history.pushState({ set: id }, ''); setOpenId(id); window.scrollTo(0, 0) }
  const close = () => { if (history.state?.set) history.back(); else setOpenId(null) }

  if (openId) return <SetDetailScreen setId={openId} onBack={close} />
  if (!rows || !filter) return null

  async function askDelete(s: { id: string; name: string }) {
    if (!confirm(`Delete ${s.name}? It stays in Overview → Settings → Recently deleted for 30 days.`)) return
    await deleteSet(s.id)
    toast({ text: `Deleted ${s.name}`, onAction: () => restoreSet(s.id) })
  }

  const save = (f: Partial<CollectionFilter>) => db.meta.put({ key: FILTER_KEY, value: { ...filter, ...f } })
  const shown = filterSets(rows, filter)
  const active = [filter.status, filter.location, filter.theme].filter(Boolean).length
  const themes = countBy(rows, 'theme')

  const totals = rows.reduce((t, r) => ({ found: t.found + r.progress.found, needed: t.needed + r.progress.needed }), { found: 0, needed: 0 })
  const overallPct = totals.needed ? Math.round((totals.found / totals.needed) * 100) : 0

  return (
    <section>
      <ScreenHeader
        title="Sets"
        subtitle={rows.length ? `${rows.length} ${rows.length === 1 ? 'set' : 'sets'} · ${overallPct}% of pieces found` : undefined}
        onOpenBackup={onOpenBackup}
      />
      {adding && <AddSetSheet onDone={() => setAdding(false)} />}
      <ImportQueuePanel />

      {rows.length > 0 && (
        <div className="mb-2 space-y-3">
          <div className="flex gap-2">
            <label className="flex min-h-11 flex-1 items-center gap-2.5 rounded-xl bg-zinc-100 px-3.5 dark:bg-zinc-900">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-zinc-500" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
              <input className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-500" type="search" placeholder="Search sets or bins" aria-label="Search sets"
                value={filter.query} onChange={(e) => save({ query: e.target.value })} />
            </label>
            <button className={`btn-secondary relative w-11 px-0 ${active ? 'ring-2 ring-red-600' : ''}`} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}
              aria-label={active ? `Filters, ${active} on` : 'Filters'}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
              {active > 0 && <span className="absolute -top-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-[11px] font-bold text-white">{active}</span>}
            </button>
          </div>
          <div className="flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900" aria-label="Location">
            <Segment on={!filter.location} label="All" count={rows.length} onClick={() => save({ location: null })} />
            {SET_LOCATIONS.map((l) => {
              const n = rows.filter((r) => r.location === l).length
              return n ? <Segment key={l} on={filter.location === l} label={l === 'In progress (table)' ? 'Table' : l} count={n} onClick={() => save({ location: filter.location === l ? null : l })} /> : null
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
        <div className="card text-zinc-500">No sets yet. Tap <b>Add set</b> to look one up by number or name, or paste your whole list.</div>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="card text-zinc-500">No sets match. Try clearing the search or filters.</p>}

      <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {shown.map((s) => {
          const pct = Math.round(s.progress.pct * 100)
          const look = statusLook(s.status)
          const where = [locationLabel(s.location), s.subLocation].filter(Boolean).join(' · ')
          return (
            <li key={s.id}>
              <SwipeToDelete onDelete={() => askDelete(s)} label={`Swipe right to delete ${s.name}`}>
              <button className="flex w-full items-center gap-3.5 py-3 text-left" onClick={() => open(s.id)}>
                <SetThumb url={s.imageUrl} size={52} />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-semibold">{s.name}</span>
                    {s.progress.needed > 0 && <span className="shrink-0 font-display text-[15px] font-semibold tabular-nums">{pct}%</span>}
                  </div>
                  <div className="flex items-center gap-2.5 text-[13px] text-zinc-600 dark:text-zinc-400">
                    <span className={`inline-flex shrink-0 items-center gap-1.5 font-semibold ${look.text}`}><i className={`h-2 w-2 rounded-full ${look.dot}`} />{look.short}</span>
                    <span className="truncate">{where}</span>
                    {s.source === 'sample' && <span className="shrink-0 rounded-full bg-sky-100 px-1.5 text-[11px] font-semibold text-sky-900 dark:bg-sky-950 dark:text-sky-200">Sample</span>}
                  </div>
                  {s.progress.needed > 0 ? (
                    <div className="h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-label={`${s.progress.found.toLocaleString()} of ${s.progress.needed.toLocaleString()} pieces · ${pct}%`} role="img">
                      <i className={`block h-full rounded-full ${look.dot}`} style={{ width: `${pct}%` }} />
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-500">No parts list (added by hand)</div>
                  )}
                </div>
              </button>
              </SwipeToDelete>
            </li>
          )
        })}
      </ul>

      {!adding && (
        <button onClick={() => { setAdding(true); window.scrollTo(0, 0) }}
          className="fixed right-5 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 inline-flex min-h-13 items-center gap-2 rounded-full bg-zinc-900 pr-5 pl-4 font-semibold text-white shadow-lg shadow-black/25 active:scale-[0.98] dark:bg-zinc-100 dark:text-zinc-900">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Add set
        </button>
      )}
    </section>
  )
}

function Segment({ on, label, count, onClick }: { on: boolean; label: string; count: number; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`min-h-9 flex-1 rounded-lg px-2 text-sm whitespace-nowrap ${on ? 'bg-white font-semibold shadow-sm dark:bg-zinc-700' : 'text-zinc-600 dark:text-zinc-400'}`}>
      {label} <span className="font-normal">{count}</span>
    </button>
  )
}
