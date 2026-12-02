import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { progressOf } from '../db/sets'
import { AddSetSheet } from '../components/AddSetSheet'
import { ImportQueuePanel } from '../components/ImportQueuePanel'
import { SetThumb } from '../components/SetThumb'

/** Step-2 version. Search, filters, sorting and the set detail screen come in step 3. */
export function SetsScreen() {
  const [adding, setAdding] = useState(false)
  const sets = useLiveQuery(async () => {
    const all = (await db.sets.orderBy('updatedAt').reverse().toArray()).filter((s) => s.deletedAt === null)
    return Promise.all(all.map(async (s) => ({ ...s, progress: progressOf(await db.parts.where('setId').equals(s.id).toArray()) })))
  })

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Sets</h1>
        {!adding && <button className="btn-primary" onClick={() => setAdding(true)}>+ Add</button>}
      </div>
      {adding && <AddSetSheet onDone={() => setAdding(false)} />}
      <ImportQueuePanel />
      {sets?.length === 0 && !adding && (
        <div className="card text-zinc-500">No sets yet. Tap <b>+ Add</b> to look one up, or paste your whole list.</div>
      )}
      <ul className="space-y-3">
        {sets?.map((s) => {
          const pct = Math.round(s.progress.pct * 100)
          const done = s.progress.needed > 0 && s.progress.found === s.progress.needed
          return (
            <li key={s.id} className="card flex gap-3">
              <SetThumb url={s.imageUrl} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{s.name}</span>
                  <span className="shrink-0 text-xs text-zinc-500">{s.setNum}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{s.status}</span>
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{s.location}{s.subLocation ? ` · ${s.subLocation}` : ''}</span>
                  <span className="rounded-full bg-zinc-100 px-2 py-0.5 dark:bg-zinc-800">{s.owner}</span>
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
            </li>
          )
        })}
      </ul>
    </section>
  )
}
