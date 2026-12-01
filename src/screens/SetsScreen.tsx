import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, SET_LOCATIONS, type SetLocation } from '../db/schema'
import { addSet } from '../db/sets'
import { getSetting } from '../db/meta'

/** Step-1 version: list + manual add. Rebrickable lookup, filters and detail come in steps 2–3. */
export function SetsScreen() {
  const sets = useLiveQuery(async () => (await db.sets.orderBy('updatedAt').reverse().toArray()).filter((s) => s.deletedAt === null))
  const [adding, setAdding] = useState(false)

  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Sets</h1>
        <button className="btn-primary" onClick={() => setAdding(true)}>+ Add set</button>
      </div>
      {adding && <ManualAddForm onDone={() => setAdding(false)} />}
      {sets?.length === 0 && !adding && (
        <div className="card text-zinc-500">No sets yet. Add your first one to get started.</div>
      )}
      <ul className="space-y-3">
        {sets?.map((s) => (
          <li key={s.id} className="card">
            <div className="font-semibold">{s.name}</div>
            <div className="text-sm text-zinc-500">{s.setNum} · {s.owner}</div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-zinc-100 px-2 py-1 dark:bg-zinc-800">{s.status}</span>
              <span className="rounded-full bg-zinc-100 px-2 py-1 dark:bg-zinc-800">
                {s.location}{s.subLocation ? ` · ${s.subLocation}` : ''}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ManualAddForm({ onDone }: { onDone: () => void }) {
  const owners = useLiveQuery(() => getSetting('ownerTags')) ?? []
  const [setNum, setSetNum] = useState('')
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [location, setLocation] = useState<SetLocation>('Storage')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const num = setNum.trim()
    await addSet({
      setNum: /-\d+$/.test(num) ? num : `${num}-1`,
      name: name.trim() || num,
      theme: '',
      year: null,
      imageUrl: null,
      numParts: 0,
      owner: owner || owners[owners.length - 1] || 'Shared',
      status: 'Not started',
      location,
      subLocation: '',
      notes: '',
      source: 'manual',
    })
    onDone()
  }

  return (
    <form onSubmit={submit} className="card mb-4 space-y-3">
      <input className="input" placeholder="Set number, e.g. 10294" value={setNum} onChange={(e) => setSetNum(e.target.value)} required autoFocus />
      <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <select className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
        <option value="">Owner…</option>
        {owners.map((o) => <option key={o}>{o}</option>)}
      </select>
      <select className="input" value={location} onChange={(e) => setLocation(e.target.value as SetLocation)}>
        {SET_LOCATIONS.map((l) => <option key={l}>{l}</option>)}
      </select>
      <div className="flex gap-2">
        <button className="btn-primary flex-1" type="submit">Add</button>
        <button className="btn-secondary" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
