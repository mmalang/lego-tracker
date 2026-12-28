import { ViewablePartImage } from '../components/PartViewer'
import { SetThumb } from '../components/SetThumb'
import { ScreenHeader } from '../components/ScreenHeader'
import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, VENDORS, type MissingPiece, type Order, type Vendor } from '../db/schema'
import {
  cancelLine, cancelOrder, computeMissing, groupByPart, installInto, markOrdered, markReceived, restoreLine,
  totals, undoInstall, unmarkReceived, type InstallResult, type MissingLine,
} from '../db/missing'
import { buildWantedList, toBrickLinkXml, toCsv } from '../lib/exports'
import { planInstall, setTargetQty, type InstallGroup } from '../lib/install'
import { progressOf } from '../db/sets'
import { useBottomBarSpace, useToast } from '../components/Toast'
import { PartImage, Swatch } from '../components/PartImage'

type View = 'set' | 'part'
type Filter = 'all' | 'needed' | 'ordered' | 'received'

const matchesFilter = (l: MissingLine, f: Filter) =>
  f === 'all' || (f === 'needed' && l.needed > 0) || (f === 'ordered' && l.ordered > 0) || (f === 'received' && l.received > 0)

export function MissingScreen({ onOpenBackup }: { onOpenBackup: () => void }) {
  const data = useLiveQuery(async () => {
    const [parts, sets, rows, orders] = await Promise.all([db.parts.toArray(), db.sets.toArray(), db.missing.toArray(), db.orders.toArray()])
    return { lines: computeMissing(parts, sets, rows), orders: new Map(orders.map((o) => [o.id, o])) }
  })
  const [view, setView] = useState<View>('set')
  const [filter, setFilter] = useState<Filter>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sheet, setSheet] = useState<'order' | 'export' | null>(null)
  const [installing, setInstalling] = useState<MissingPiece[] | null>(null)
  const toast = useToast()
  const barRef = useRef<HTMLDivElement>(null)
  useBottomBarSpace(barRef, selected.size > 0)

  const lines = useMemo(() => (data ? data.lines.filter((l) => matchesFilter(l, filter)) : []), [data, filter])
  if (!data) return null
  const t = totals(data.lines)
  const chosen = data.lines.filter((l) => selected.has(l.line.id))
  const toggle = (ids: string[], on: boolean) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n })
  const clear = () => setSelected(new Set())

  const canOrder = chosen.some((l) => l.needed > 0)
  const orderedRows = chosen.flatMap((l) => l.rows.filter((r) => r.status === 'Ordered'))
  const receivedRows = chosen.flatMap((l) => l.rows.filter((r) => r.status === 'Received'))

  async function receive(rows: MissingPiece[]) {
    const ids = await markReceived(rows.map((r) => r.id))
    clear()
    toast({ text: `Marked ${rows.reduce((n, r) => n + r.qty, 0)} pieces received`, onAction: () => unmarkReceived(ids) })
  }
  // Installing asks where the pieces go (see InstallSheet).
  const install = (rows: MissingPiece[]) => setInstalling(rows)

  async function cancel(r: MissingPiece) {
    const removed = await cancelLine(r.id)
    if (removed) toast({ text: `Removed ${r.qty} from the order`, onAction: () => restoreLine(removed) })
  }

  return (
    <section className={`space-y-4 ${selected.size ? 'pb-20' : ''}`}>
      <ScreenHeader title="Missing" onOpenBackup={onOpenBackup}>
        <button className="btn-secondary" onClick={() => setSheet('export')} disabled={!data.lines.length}>Export</button>
      </ScreenHeader>

      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Show">
        {([['needed', t.needed, 'Needed', 'text-amber-700 dark:text-amber-400'], ['ordered', t.ordered, 'Ordered', 'text-blue-700 dark:text-blue-400'], ['received', t.received, 'Received', 'text-green-700 dark:text-green-400']] as const).map(([f, n, label, tone]) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(filter === f ? 'all' : f)}
            className={`card p-3 text-center ${filter === f ? 'ring-2 ring-zinc-900 dark:ring-zinc-100' : ''}`}>
            <div className={`font-display text-2xl font-bold tabular-nums ${tone}`}>{n.toLocaleString()}</div>
            <div className="text-xs text-zinc-500">{label}</div>
          </button>
        ))}
      </div>

      {!data.lines.length ? (
        <p className="card text-zinc-500">Nothing missing. As you check off sets, pieces that are still short show up here.</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
              {(['set', 'part'] as const).map((v) => (
                <button key={v} aria-pressed={view === v} onClick={() => setView(v)}
                  className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${view === v ? 'bg-white shadow dark:bg-zinc-900' : 'text-zinc-500'}`}>
                  By {v}
                </button>
              ))}
            </div>
            {filter !== 'all' && <button className="min-h-11 px-2 text-sm font-semibold text-red-600" onClick={() => setFilter('all')}>Show all</button>}
          </div>
          {!lines.length && <p className="card text-sm text-zinc-500">Nothing {filter} right now.</p>}
          {view === 'set' ? (
            <BySet lines={lines} orders={data.orders} selected={selected} toggle={toggle} onReceive={(r) => receive([r])} onInstall={(r) => install([r])} onCancel={cancel} />
          ) : (
            <ByPart lines={lines} selected={selected} toggle={toggle} />
          )}
        </>
      )}

      {selected.size > 0 && (
        <div ref={barRef} role="toolbar" aria-label="Selected pieces" className="fixed inset-x-0 bottom-16 z-10 mx-auto flex max-w-xl flex-wrap items-center gap-2 border-t border-zinc-200 bg-white/95 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
          <span className="flex-1 text-sm font-semibold">{chosen.length} selected</span>
          <button className="btn-secondary min-h-11 px-3" onClick={clear}>Clear</button>
          {receivedRows.length > 0 && <button className="btn-secondary min-h-11 px-3" onClick={() => install(receivedRows)}>Installed</button>}
          {orderedRows.length > 0 && <button className="btn-secondary min-h-11 px-3" onClick={() => receive(orderedRows)}>Received</button>}
          {canOrder && <button className="btn-primary min-h-11 px-3" onClick={() => setSheet('order')}>Mark ordered…</button>}
        </div>
      )}

      {sheet === 'order' && (
        <OrderSheet lines={chosen.filter((l) => l.needed > 0)} onClose={() => setSheet(null)}
          onDone={(orderId, pieces) => { clear(); setSheet(null); toast({ text: `Ordered ${pieces} pieces`, onAction: () => cancelOrder(orderId) }) }} />
      )}
      {sheet === 'export' && <ExportSheet lines={data.lines} onClose={() => setSheet(null)} />}
      {installing && (
        <InstallSheet rows={installing} onClose={() => setInstalling(null)}
          onDone={(summary, undo) => { clear(); setInstalling(null); toast({ text: summary, onAction: undo }) }} />
      )}
    </section>
  )
}

function Check({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="checkbox" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={`grid h-11 w-11 shrink-0 place-items-center`}>
      <span className={`grid h-6 w-6 place-items-center rounded-md border-2 text-sm font-black text-white ${on ? 'border-red-600 bg-red-600' : 'border-zinc-400'}`}>{on ? '✓' : ''}</span>
    </button>
  )
}

function Counts({ l }: { l: { needed: number; ordered: number; received: number } }) {
  return (
    <span className="flex flex-wrap gap-1 text-xs">
      {l.needed > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900 dark:bg-amber-950 dark:text-amber-100">{l.needed} needed</span>}
      {l.ordered > 0 && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-blue-900 dark:bg-blue-950 dark:text-blue-100">{l.ordered} ordered</span>}
      {l.received > 0 && <span className="rounded-full bg-green-100 px-2 py-0.5 text-green-900 dark:bg-green-950 dark:text-green-100">{l.received} received</span>}
    </span>
  )
}

interface BySetProps {
  lines: MissingLine[]
  orders: Map<string, Order>
  selected: Set<string>
  toggle: (ids: string[], on: boolean) => void
  onReceive: (r: MissingPiece) => void
  onInstall: (r: MissingPiece) => void
  onCancel: (r: MissingPiece) => void
}

const PAGE = 50

function BySet({ lines, orders, selected, toggle, onReceive, onInstall, onCancel }: BySetProps) {
  const [open, setOpen] = useState<string | null>(null)
  const bySet = new Map<string, MissingLine[]>()
  for (const l of lines) (bySet.get(l.set.id) ?? bySet.set(l.set.id, []).get(l.set.id)!).push(l)
  const groups = [...bySet.values()].sort((a, b) => a[0].set.name.localeCompare(b[0].set.name))
  // With several sets, start folded: one line per set keeps the tab quick with thousands of pieces.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(groups.length <= 3 ? groups.map((g) => g[0].set.id) : []))
  const [shown, setShown] = useState<Record<string, number>>({})
  const flip = (id: string) => setExpanded((e) => { const n = new Set(e); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="divide-y divide-zinc-200 dark:divide-zinc-800 [&>*]:py-2">
      {groups.map((g) => {
        const ids = g.map((l) => l.line.id)
        const all = ids.every((id) => selected.has(id))
        const pieces = g.reduce((n, l) => n + l.shortfall, 0)
        const setId = g[0].set.id
        const isOpen = expanded.has(setId)
        const limit = shown[setId] ?? PAGE
        const sorted = isOpen ? g.sort((a, b) => b.needed - a.needed || a.line.partName.localeCompare(b.line.partName)) : []
        return (
          <div key={setId}>
            <div className="mb-1 flex items-center">
              <Check on={all} onChange={(v) => toggle(ids, v)} label={`Select all from ${g[0].set.name}`} />
              <button className="flex min-h-11 min-w-0 flex-1 items-center gap-3 py-1 text-left" onClick={() => flip(setId)} aria-expanded={isOpen}>
                <SetThumb url={g[0].set.imageUrl} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{g[0].set.name}</span>
                  <span className="block text-[13px] text-zinc-600 dark:text-zinc-400">{pieces} missing · {g.length} {g.length === 1 ? 'kind' : 'kinds'}</span>
                </span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              </button>
            </div>
            {!isOpen && (
              // A peek at what's missing, most-needed first, so the pieces are recognisable without opening the set.
              <button className="mb-1 ml-11 flex gap-1.5" onClick={() => flip(setId)} aria-label={`Show the ${g.length} missing kinds from ${g[0].set.name}`}>
                {[...g].sort((a, b) => b.needed - a.needed).slice(0, 6).map((l) => (
                  <PartImage key={l.line.id} url={l.line.imageUrl} rgb={l.line.colorRgb} size={36} />
                ))}
                {g.length > 6 && <span className="grid h-9 min-w-9 place-items-center rounded-xl bg-zinc-100 px-1.5 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">+{g.length - 6}</span>}
              </button>
            )}
            <div className="space-y-2">
              {sorted.slice(0, limit).map((l) => (
                <div key={l.line.id} className="card p-2">
                  <div className="flex items-center gap-2">
                    <Check on={selected.has(l.line.id)} onChange={(v) => toggle([l.line.id], v)} label={`Select ${l.line.partName}, ${l.line.colorName}`} />
                    <ViewablePartImage size={44} part={l.line} />
                    <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === l.line.id ? null : l.line.id)} aria-expanded={open === l.line.id}>
                      <div className="text-sm font-semibold">{l.shortfall || l.ordered + l.received} × {l.line.partName}</div>
                      <div className="mb-1 flex items-center gap-1 text-xs text-zinc-500">
                        <Swatch rgb={l.line.colorRgb} size={12} />{l.line.colorName} · {l.line.partNum}{l.line.group !== 'set' ? ` · ${l.line.group}` : ''}
                        {l.markedMissing > 0 && <span className="ml-1 rounded-full bg-orange-100 px-1.5 font-semibold text-orange-900 dark:bg-orange-950 dark:text-orange-200">{l.markedMissing} broken/lost</span>}
                      </div>
                      <Counts l={l} />
                    </button>
                  </div>
                  {l.overOrdered > 0 && (
                    <p className="mx-2 mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                      {l.overOrdered} on order no longer needed (found since ordering). Remove it from the order below if you can still cancel it.
                    </p>
                  )}
                  {open === l.line.id && l.rows.length > 0 && (
                    <ul className="mt-2 space-y-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
                      {l.rows.map((r) => {
                        const o = r.orderId ? orders.get(r.orderId) : undefined
                        return (
                          <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="flex-1">
                              <b>{r.qty}</b> {r.status.toLowerCase()} · {o?.vendor ?? 'Order'}{o?.orderRef ? ` ${o.orderRef}` : ''}
                              {o && <span className="text-xs text-zinc-500"> · {new Date(o.datePlaced).toLocaleDateString()}</span>}
                            </span>
                            {r.status === 'Ordered' && <button className="btn-secondary min-h-11 px-3" onClick={() => onReceive(r)}>Received</button>}
                            <button className="btn-secondary min-h-11 px-3" onClick={() => onInstall(r)}>Installed</button>
                            <button className="min-h-11 px-2 text-xs font-semibold text-red-600" onClick={() => onCancel(r)}>Remove</button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              ))}
              {isOpen && sorted.length > limit && (
                <button className="btn-secondary w-full" onClick={() => setShown({ ...shown, [setId]: limit + PAGE })}>
                  Show {Math.min(PAGE, sorted.length - limit)} more of {sorted.length - limit}
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ByPart({ lines, selected, toggle }: { lines: MissingLine[]; selected: Set<string>; toggle: (ids: string[], on: boolean) => void }) {
  const [limit, setLimit] = useState(PAGE)
  const groups = useMemo(() => groupByPart(lines), [lines])
  return (
    <ul className="space-y-2">
      {groups.slice(0, limit).map((g) => {
        const ids = g.lines.map((l) => l.line.id)
        return (
          <li key={g.key} className="card flex items-center gap-2 p-2">
            <Check on={ids.every((id) => selected.has(id))} onChange={(v) => toggle(ids, v)} label={`Select ${g.partName}, ${g.colorName}`} />
            <ViewablePartImage size={44} part={{ ...g.lines[0].line, imageUrl: g.imageUrl }} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{g.needed + g.ordered + g.received} × {g.partName}</div>
              <div className="mb-1 flex flex-wrap items-center gap-1 text-xs text-zinc-500"><Swatch rgb={g.colorRgb} size={12} />{g.colorName} · {g.lines.map((l) => l.set.name).join(', ')}
                {g.lines.some((l) => l.markedMissing > 0) && <span className="rounded-full bg-orange-100 px-1.5 font-semibold text-orange-900 dark:bg-orange-950 dark:text-orange-200">{g.lines.reduce((n, l) => n + l.markedMissing, 0)} broken/lost</span>}
              </div>
              <Counts l={g} />
            </div>
          </li>
        )
      })}
      {groups.length > limit && (
        <li><button className="btn-secondary w-full" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, groups.length - limit)} more of {groups.length - limit}</button></li>
      )}
    </ul>
  )
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-30 flex items-end bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label={title} className="mx-auto max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button className="btn-secondary min-h-11 min-w-11 px-3" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function OrderSheet({ lines, onClose, onDone }: { lines: MissingLine[]; onClose: () => void; onDone: (orderId: string, pieces: number) => void }) {
  const today = new Date().toISOString().slice(0, 10)
  const [vendor, setVendor] = useState<Vendor>('BrickLink')
  const [ref, setRef] = useState('')
  const [date, setDate] = useState(today)
  const [cost, setCost] = useState('')
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(lines.map((l) => [l.line.id, l.needed])))
  const pieces = Object.values(qty).reduce((n, q) => n + q, 0)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const c = cost.trim() ? Number(cost.replace(',', '.')) : null
    const id = await markOrdered(lines.map((l) => ({ setPartId: l.line.id, qty: qty[l.line.id] ?? 0 })), {
      vendor, orderRef: ref.trim(), datePlaced: new Date(date).getTime() || Date.now(), cost: c !== null && Number.isFinite(c) ? c : null,
    })
    onDone(id, pieces)
  }

  return (
    <Sheet title="Mark ordered" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <select className="input" aria-label="Where from" value={vendor} onChange={(e) => setVendor(e.target.value as Vendor)}>
          {VENDORS.map((v) => <option key={v}>{v}</option>)}
        </select>
        <input className="input" placeholder="Order number (optional)" aria-label="Order number" value={ref} onChange={(e) => setRef(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <input className="input" type="date" aria-label="Date ordered" value={date} onChange={(e) => setDate(e.target.value)} />
          <input className="input" inputMode="decimal" placeholder="Cost (optional)" aria-label="Cost" value={cost} onChange={(e) => setCost(e.target.value)} />
        </div>
        <ul className="max-h-60 space-y-1 overflow-y-auto">
          {lines.map((l) => (
            <li key={l.line.id} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{l.line.partName}, {l.line.colorName} <span className="text-zinc-500">· {l.set.name}</span></span>
              <input className="input w-20 text-center" type="number" min={0} max={l.needed} inputMode="numeric" aria-label={`How many ${l.line.partName}`}
                value={qty[l.line.id]} onChange={(e) => setQty({ ...qty, [l.line.id]: Math.max(0, Math.min(l.needed, Number(e.target.value) || 0)) })} />
            </li>
          ))}
        </ul>
        <button className="btn-primary w-full" type="submit" disabled={!pieces}>Mark {pieces} pieces ordered</button>
      </form>
    </Sheet>
  )
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function ExportSheet({ lines, onClose }: { lines: MissingLine[]; onClose: () => void }) {
  const [withOrdered, setWithOrdered] = useState(false)
  const [copied, setCopied] = useState(false)
  const list = buildWantedList(lines, withOrdered ? 'needed+ordered' : 'needed')
  const xmlText = toBrickLinkXml(list)
  const pieces = list.items.reduce((n, i) => n + i.qty, 0)
  const stamp = new Date().toISOString().slice(0, 10)

  return (
    <Sheet title="Export missing pieces" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2">
          <h3 className="font-semibold">BrickLink wanted list</h3>
          <p className="text-sm text-zinc-500">
            {list.items.length} lots, {pieces} pieces. On bricklink.com go to <b>Want → Upload</b>, then choose the file or paste the text.
          </p>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={withOrdered} onChange={(e) => setWithOrdered(e.target.checked)} />
            Include pieces already on order
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" disabled={!list.items.length} onClick={() => download(`bricklink-wanted-${stamp}.xml`, xmlText, 'application/xml')}>Download XML</button>
            <button className="btn-secondary" disabled={!list.items.length} onClick={async () => {
              try { await navigator.clipboard.writeText(xmlText); setCopied(true) } catch { setCopied(false) }
            }}>{copied ? '✓ Copied' : 'Copy XML'}</button>
          </div>
          {list.unmapped.length > 0 && (
            <details className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
              <summary className="cursor-pointer font-semibold">{list.unmapped.length} pieces have no BrickLink number: add them by hand</summary>
              <ul className="mt-2 list-disc pl-5">
                {list.unmapped.map((u, i) => <li key={i}>{u.qty} × {u.partName} ({u.partNum}), {u.colorName} · {u.setName}</li>)}
              </ul>
            </details>
          )}
        </div>
        <div className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <h3 className="font-semibold">Spreadsheet (CSV)</h3>
          <p className="text-sm text-zinc-500">Every missing piece by set, with needed, ordered and received counts. Opens in Excel, Numbers or Google Sheets.</p>
          <button className="btn-secondary w-full" onClick={() => download(`missing-pieces-${stamp}.csv`, toCsv(lines), 'text/csv')}>Download CSV</button>
        </div>
      </div>
    </Sheet>
  )
}

/** "Put pieces into sets": choose which sets received pieces go into; the rest go to Extras. */
function InstallSheet({ rows, onClose, onDone }: { rows: MissingPiece[]; onClose: () => void; onDone: (summary: string, undo: () => Promise<void>) => void }) {
  const initial = useLiveQuery(async () => {
    const [parts, sets] = await Promise.all([db.parts.toArray(), db.sets.toArray()])
    const bySet = new Map<string, typeof parts>()
    for (const p of parts) (bySet.get(p.setId) ?? bySet.set(p.setId, []).get(p.setId)!).push(p)
    const progress = new Map(sets.map((s) => [s.id, progressOf(bySet.get(s.id) ?? []).pct]))
    return planInstall(rows, parts, sets, progress)
  }, [rows])
  const [groups, setGroups] = useState<InstallGroup[] | null>(null)
  const plan = groups ?? initial
  if (!plan) return null
  const update = (key: string, lineId: string, qty: number) =>
    setGroups(plan.map((g) => (g.key === key ? setTargetQty(g, lineId, qty) : g)))
  const toSets = plan.reduce((n, g) => n + g.targets.reduce((m, t) => m + t.qty, 0), 0)
  const toExtras = plan.reduce((n, g) => n + g.leftover, 0)

  async function confirm() {
    const results: InstallResult[] = []
    for (const g of plan!) {
      results.push(await installInto({
        rowIds: g.rows.map((r) => r.id),
        allocations: g.targets.map((t) => ({ setPartId: t.line.id, qty: t.qty })),
        extras: g.leftover > 0 ? { qty: g.leftover, family: g.family, colorId: g.colorId, partName: g.partName, colorName: g.colorName, imageUrl: g.imageUrl } : null,
      }))
    }
    const where = new Map<string, number>()
    for (const r of results) for (const f of r.found) if (f.applied) where.set(f.setName, (where.get(f.setName) ?? 0) + f.applied)
    const extras = results.reduce((n, r) => n + (r.extras?.applied ?? 0), 0)
    const parts = [...where].map(([name, n]) => `${n} → ${name}`)
    if (extras) parts.push(`${extras} → Extras`)
    onDone(`Installed: ${parts.join(', ') || 'nothing'}`, async () => { for (const r of [...results].reverse()) await undoInstall(r) })
  }

  return (
    <Sheet title="Put pieces into sets" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-zinc-500">Choose which sets these pieces go into. They're added to each set's found count. Anything not placed goes to Extras.</p>
        {plan.map((g) => (
          <div key={g.key} className="space-y-2">
            <div className="flex items-center gap-3">
              <PartImage url={g.imageUrl} rgb={g.colorRgb} size={44} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{g.received} × {g.partName}</div>
                <div className="flex items-center gap-1 text-xs text-zinc-500"><Swatch rgb={g.colorRgb} size={12} />{g.colorName}</div>
              </div>
            </div>
            <ul className="space-y-1">
              {g.targets.map((t) => (
                <li key={t.line.id} className="flex items-center gap-2 rounded-xl bg-zinc-50 p-2 dark:bg-zinc-800/60">
                  <span className="min-w-0 flex-1 text-sm">
                    <b>{t.set.name}</b>
                    <span className="block text-xs text-zinc-500">
                      {t.room > 0 ? `${t.room} still missing` : 'nothing missing now'}{t.orderedFor ? ' · ordered for this set' : ''}{t.line.group !== 'set' ? ` · ${t.line.group}` : ''}
                    </span>
                  </span>
                  <div className="flex h-10 items-center rounded-xl bg-white dark:bg-zinc-900">
                    <button className="h-10 w-10 text-xl font-semibold text-zinc-500 disabled:opacity-30" disabled={t.qty === 0} onClick={() => update(g.key, t.line.id, t.qty - 1)} aria-label={`One less into ${t.set.name}`}>−</button>
                    <span className="w-8 text-center font-bold tabular-nums">{t.qty}</span>
                    <button className="h-10 w-10 text-xl font-semibold text-zinc-500 disabled:opacity-30" disabled={t.qty >= t.room || g.leftover === 0} onClick={() => update(g.key, t.line.id, t.qty + 1)} aria-label={`One more into ${t.set.name}`}>+</button>
                  </div>
                </li>
              ))}
              <li className="flex items-center gap-2 p-2 text-sm">
                <span className="flex-1 text-zinc-500">Extras (not in any set)</span>
                <span className="w-[6.5rem] text-center font-bold tabular-nums">{g.leftover}</span>
              </li>
            </ul>
          </div>
        ))}
        <button className="btn-primary w-full" onClick={confirm}>
          Put {toSets} in sets{toExtras ? ` · ${toExtras} in Extras` : ''}
        </button>
      </div>
    </Sheet>
  )
}
