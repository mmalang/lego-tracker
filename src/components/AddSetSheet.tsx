import { useEffect, useState } from 'react'
import { SET_LOCATIONS, type SetLocation } from '../db/schema'
import { addSet } from '../db/sets'
import { getClient, type ClientChoice } from '../rebrickable'
import { importSet, resolveSetNumber, type Resolution } from '../rebrickable/importer'
import { enqueue, parseSetList, runQueue } from '../rebrickable/bulk'
import type { RbSet } from '../rebrickable/types'
import { SetThumb } from './SetThumb'

type Tab = 'one' | 'list'

export function AddSetSheet({ onDone }: { onDone: () => void }) {
  const [tab, setTab] = useState<Tab>('one')
  const [choice, setChoice] = useState<ClientChoice | null>(null)
  const [location, setLocation] = useState<SetLocation>('Storage')

  useEffect(() => {
    getClient().then(setChoice)
  }, [])
  const defaults = { location }
  const source = choice?.mode === 'sample' ? 'sample' : 'rebrickable'

  return (
    <section className="card mb-4 space-y-3" aria-label="Add sets">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Add sets</h2>
        <button className="btn-secondary min-h-11 min-w-11 px-3" onClick={onDone} aria-label="Close">✕</button>
      </div>
      {choice?.mode === 'sample' && (
        <p className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          <b>Sample mode.</b> No Rebrickable key yet, so made-up sets are used. Try <b>90001</b> to <b>90006</b>.
          Add your key under More to look up real sets.
        </p>
      )}
      <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist">
        {(['one', 'list'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t}
            className={`min-h-11 rounded-lg text-sm font-semibold ${tab === t ? 'bg-white shadow dark:bg-zinc-900' : 'text-zinc-500'}`}
            onClick={() => setTab(t)}>
            {t === 'one' ? 'One set' : 'Paste a list'}
          </button>
        ))}
      </div>
      <div>
        <select className="input" aria-label="Location" value={location} onChange={(e) => setLocation(e.target.value as SetLocation)}>
          {SET_LOCATIONS.map((l) => <option key={l} value={l}>Location: {l}</option>)}
        </select>
      </div>
      {choice && tab === 'one' && <OneSet choice={choice} defaults={defaults} source={source} onDone={onDone} />}
      {choice && tab === 'list' && <PasteList choice={choice} defaults={defaults} source={source} onDone={onDone} />}
    </section>
  )
}

interface PaneProps {
  choice: ClientChoice
  defaults: { location: SetLocation }
  source: 'sample' | 'rebrickable'
  onDone: () => void
}

function OneSet({ choice, defaults, source, onDone }: PaneProps) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<Resolution | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [manual, setManual] = useState(false)

  async function lookUp(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setResult(null)
    setBusy('Looking up…')
    try {
      setResult(await resolveSetNumber(choice.client, input))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  async function add(set: RbSet) {
    setBusy(`Downloading ${set.num_parts.toLocaleString()} pieces…`)
    setError(null)
    try {
      await importSet(choice.client, set, defaults, source)
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(null)
    }
  }

  if (manual) return <ManualForm initial={input} defaults={defaults} onDone={onDone} onCancel={() => setManual(false)} />

  return (
    <div className="space-y-3">
      <form onSubmit={lookUp} className="flex gap-2">
        <input className="input" inputMode="search" autoFocus placeholder="Set number or name, e.g. 10294 or fire station"
          value={input} onChange={(e) => setInput(e.target.value)} aria-label="Set number" />
        <button className="btn-primary" type="submit" disabled={!input.trim() || !!busy}>Look up</button>
      </form>
      {busy && <p role="status" className="text-sm text-zinc-500">{busy}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {result?.kind === 'found' && <SetChoice set={result.set} onAdd={add} disabled={!!busy} />}
      {result?.kind === 'choose' && (
        <div className="space-y-2">
          <p className="text-sm text-zinc-500">
            {result.byKeyword
              ? result.total > result.options.length
                ? `${result.total} sets match. Showing the newest ${result.options.length}. Add more words or use the set number to narrow it down.`
                : `${result.total} sets match. Which one is yours?`
              : `This number has ${result.options.length} versions. Which one is yours?`}
          </p>
          {result.options.map((s) => <SetChoice key={s.set_num} set={s} onAdd={add} disabled={!!busy} />)}
        </div>
      )}
      {result?.kind === 'not-found' && (
        <p className="text-sm">
          {choice.mode === 'sample'
            ? <>Nothing matches <b>{input}</b> in the sample sets. You're in sample mode: save your Rebrickable key under <b>More</b> to search real sets.</>
            : choice.mode === 'catalog'
              ? <>No set matches <b>{input}</b> in the set list
                  {choice.catalogBuiltAt && <> (updated {new Date(choice.catalogBuiltAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })})</>}.
                  Very new sets can take a week to appear. You can enter it by hand for now.</>
              : <>No set matches <b>{input}</b> on Rebrickable.</>}
        </p>
      )}
      {(result?.kind === 'not-found' || error) && (
        <button className="btn-secondary w-full" onClick={() => setManual(true)}>Enter it by hand instead</button>
      )}
    </div>
  )
}

function SetChoice({ set, onAdd, disabled }: { set: RbSet; onAdd: (s: RbSet) => void; disabled: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-200 p-2 dark:border-zinc-800">
      <SetThumb url={set.set_img_url} size={56} />
      <div className="flex-1">
        <div className="font-semibold">{set.name}</div>
        <div className="text-xs text-zinc-500">{set.set_num} · {set.year} · {set.num_parts.toLocaleString()} pieces</div>
      </div>
      <button className="btn-primary" disabled={disabled} onClick={() => onAdd(set)}>Add</button>
    </div>
  )
}

function PasteList({ choice, defaults, source, onDone }: PaneProps) {
  const [text, setText] = useState('')
  const numbers = parseSetList(text)

  async function start() {
    await enqueue(numbers, defaults, source)
    runQueue(choice.client)
    onDone()
  }

  return (
    <div className="space-y-3">
      <textarea className="input min-h-32 py-2 font-mono" placeholder={'One set number per line, or separated by commas:\n10294\n31120\n21318-1'}
        value={text} onChange={(e) => setText(e.target.value)} aria-label="Set numbers" />
      <p className="text-sm text-zinc-500">
        {numbers.length ? `${numbers.length} set numbers found.` : 'Paste your list above.'} They're added one by one
        (about {Math.max(1, Math.ceil((numbers.length * 6) / 60))} min) and you can keep using the app. Closing it pauses the list; it carries on next time.
      </p>
      <button className="btn-primary w-full" disabled={!numbers.length} onClick={start}>
        Add {numbers.length || ''} sets
      </button>
    </div>
  )
}

function ManualForm({ initial, defaults, onDone, onCancel }: {
  initial: string; defaults: { location: SetLocation }; onDone: () => void; onCancel: () => void
}) {
  const [setNum, setSetNum] = useState(initial)
  const [name, setName] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const num = setNum.trim()
    await addSet({
      setNum: /-\d+$/.test(num) ? num : `${num}-1`, name: name.trim() || num, theme: '', year: null, imageUrl: null,
      numParts: 0, owner: '', status: 'Not started', location: defaults.location, subLocation: '', notes: '', source: 'manual',
    })
    onDone()
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <p className="text-sm text-zinc-500">Added without a parts list. You can look it up again later when online.</p>
      <input className="input" placeholder="Set number" value={setNum} onChange={(e) => setSetNum(e.target.value)} required aria-label="Set number" />
      <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
      <div className="flex gap-2">
        <button className="btn-primary flex-1" type="submit">Add by hand</button>
        <button className="btn-secondary" type="button" onClick={onCancel}>Back</button>
      </div>
    </form>
  )
}
