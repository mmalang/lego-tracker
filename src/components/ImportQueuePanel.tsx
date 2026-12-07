import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { useEffect, useState } from 'react'
import { clearFinished, clearPause, confirmItem, runQueue, skipItem, type ImportQueue, type QueueItem } from '../rebrickable/bulk'
import { getClient } from '../rebrickable'

async function resume() {
  const q = await getQueue()
  if (q?.pausedUntil && Date.now() >= q.pausedUntil) await clearPause()
  runQueue((await getClient()).client)
}

async function getQueue() {
  return (await db.meta.get('importQueue'))?.value as ImportQueue | undefined
}

/** Progress of a pasted list, and the items that need a decision. */
export function ImportQueuePanel() {
  const q = useLiveQuery(getQueue)
  const [now, setNow] = useState(Date.now())
  const paused = !!q?.pausedUntil && now < q.pausedUntil
  // While paused, tick every 30 s and carry on by itself when the time is up.
  useEffect(() => {
    if (!q?.pausedUntil) return
    const t = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= q.pausedUntil!) resume()
    }, 30_000)
    return () => clearInterval(t)
  }, [q?.pausedUntil])
  if (!q?.items.length) return null
  const total = q.items.length
  const added = q.items.filter((i) => i.status === 'added').length
  const working = q.items.find((i) => i.status === 'working')
  const pending = q.items.filter((i) => i.status === 'pending').length
  const attention = q.items.filter((i) => ['choose', 'not-found', 'already-have', 'error'].includes(i.status))

  return (
    <section className="card mb-4 space-y-3" aria-label="Adding sets">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Adding sets · {added} of {total}</h2>
        {!working && !pending && <button className="min-h-11 min-w-11 px-2 text-sm font-semibold text-red-600" onClick={() => clearFinished()}>Done</button>}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
        <i className="block h-full rounded-full bg-red-600 transition-all" style={{ width: `${(added / total) * 100}%` }} />
      </div>
      {working && <p role="status" className="text-sm text-zinc-500">Downloading {working.input}… {pending ? `${pending} more waiting` : ''}</p>}
      {paused && (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          Rebrickable asked the app to slow down, so the list is paused until{' '}
          <b>{new Date(q.pausedUntil!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b> and will carry on by itself.
          Everything already added is saved.
        </p>
      )}
      {!working && !paused && pending > 0 && (
        <button className="btn-secondary w-full" onClick={resume}>Continue ({pending} waiting)</button>
      )}
      {attention.length > 0 && (
        <ul className="space-y-2">
          <li className="text-sm font-semibold text-amber-700 dark:text-amber-400">{attention.length} need you</li>
          {attention.map((i) => <AttentionRow key={i.id} item={i} />)}
        </ul>
      )}
    </section>
  )
}

function AttentionRow({ item }: { item: QueueItem }) {
  const after = async (p: Promise<void>) => { await p; resume() }
  return (
    <li className="rounded-xl border border-zinc-200 p-2 text-sm dark:border-zinc-800">
      <div className="mb-2"><b>{item.input}</b> — {label(item)}</div>
      <div className="flex flex-wrap gap-2">
        {item.status === 'choose' && item.options?.map((o) => (
          <button key={o.set_num} className="btn-secondary" onClick={() => after(confirmItem(item.id, o.set_num))}>
            {o.set_num} · {o.year}
          </button>
        ))}
        {item.status === 'already-have' && (
          <button className="btn-secondary" onClick={() => after(confirmItem(item.id))}>Add another copy</button>
        )}
        {item.status === 'error' && <button className="btn-secondary" onClick={() => after(confirmItem(item.id))}>Try again</button>}
        <button className="btn-secondary" onClick={() => skipItem(item.id)}>{item.status === 'already-have' ? 'Skip' : 'Remove'}</button>
      </div>
    </li>
  )
}

function label(i: QueueItem): string {
  switch (i.status) {
    case 'choose': return 'several versions, pick yours'
    case 'not-found': return 'not found on Rebrickable (add it by hand from Add set)'
    case 'already-have': return 'already in your collection'
    case 'error': return i.message ?? 'something went wrong'
    default: return ''
  }
}
