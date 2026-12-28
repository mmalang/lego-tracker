import { ViewablePartImage } from '../components/PartViewer'
import { createContext, useContext, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, SET_LOCATIONS, SET_STATUSES, type SetLocation, type SetPart, type SetStatus } from '../db/schema'
import { adjustFound, deleteSet, markAllFound, progressOf, resetFound, restoreSet, setFound, setMissing, undoChanges, updateSet } from '../db/sets'
import { applyOrder, freezeOrder, groupParts, matchesFilter, suggestStatus, type FrozenOrder, type GroupMode, type PartCard, type PieceFilter, type Section } from '../lib/grouping'
import { useCatalog } from '../components/useCatalog'
import { useToast } from '../components/Toast'
import { PartImage, Swatch } from '../components/PartImage'
import { SetThumb } from '../components/SetThumb'
import { locationLabel, statusLook } from '../lib/status'

const PREFS_KEY = 'checklistPrefs'
interface Prefs { mode: GroupMode; showSpares: boolean; showStickers: boolean; filter: PieceFilter }
const DEFAULT_PREFS: Prefs = { mode: 'shape', showSpares: false, showStickers: false, filter: 'all' }
const FILTERS: { key: PieceFilter; label: string }[] = [{ key: 'all', label: 'All' }, { key: 'missing', label: 'Missing' }, { key: 'found', label: 'Found' }]

export function SetDetailScreen({ setId, onBack }: { setId: string; onBack: () => void }) {
  const set = useLiveQuery(() => db.sets.get(setId), [setId])
  const parts = useLiveQuery(() => db.parts.where('setId').equals(setId).toArray(), [setId])
  const onOrder = useLiveQuery(async () => {
    const rows = await db.missing.where('setId').equals(setId).toArray()
    return rows.filter((r) => r.status === 'Ordered' || r.status === 'Received').reduce((n, r) => n + r.qty, 0)
  }, [setId])
  const prefs = useLiveQuery(async () => ({ ...DEFAULT_PREFS, ...((await db.meta.get(PREFS_KEY))?.value as Partial<Prefs> | undefined) }))
  const { categoryNames } = useCatalog()
  const [tab, setTab] = useState<'parts' | 'history'>('parts')
  const [editing, setEditing] = useState(false)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const toast = useToast()

  const savePrefs = (p: Partial<Prefs>) => db.meta.put({ key: PREFS_KEY, value: { ...prefs, ...p } })
  // The list keeps the order it had when it was first shown (or when the grouping
  // or filter changed), so a part you tap doesn't jump to the bottom when it's finished.
  // The same goes for the Missing/Found filter: which pieces it shows is decided when
  // you pick it, so a piece you mark found stays put (ticked) instead of vanishing.
  const frozen = useRef<{ sig: string; keep: Set<string>; order: FrozenOrder } | null>(null)
  const sections = useMemo(() => {
    if (!parts || !prefs) return []
    const sig = `${setId}|${prefs.mode}|${prefs.showSpares}|${prefs.showStickers}|${prefs.filter}|${categoryNames.size}`
    if (frozen.current?.sig !== sig) {
      const keep = new Set(parts.filter((p) => matchesFilter(p, prefs.filter)).map((p) => p.id))
      frozen.current = { sig, keep, order: freezeOrder(groupParts(parts, { ...prefs, categoryNames, keep })) }
    }
    return applyOrder(groupParts(parts, { ...prefs, categoryNames, keep: frozen.current.keep }), frozen.current.order)
  }, [setId, parts, prefs, categoryNames])

  if (set === undefined || !parts || !prefs) return null
  if (!set || set.deletedAt) {
    return (
      <section>
        <BackButton onBack={onBack} />
        <p className="card mt-4 text-zinc-500">This set was deleted. It's in Overview → Settings → Recently deleted.</p>
      </section>
    )
  }

  const progress = progressOf(parts)
  const pct = Math.round(progress.pct * 100)
  // Pieces marked missing (broken, lost) aren't looked for, so they don't count as "to find".
  const markedMissing = parts.reduce((n, p) => (p.isSpare || p.isSticker ? n : n + Math.min(p.qtyMissing ?? 0, p.qtyNeeded - p.qtyFound)), 0)
  const toFind = progress.needed - progress.found - markedMissing
  const suggestion = suggestStatus(set.status, progress.found, progress.needed, (onOrder ?? 0) + markedMissing)
  const sheetPart = sheetId ? parts.find((p) => p.id === sheetId) ?? null : null

  async function change(p: SetPart, delta: number) {
    const applied = await adjustFound(p.id, delta)
    if (!applied) return
    const now = Math.min(p.qtyNeeded, Math.max(0, p.qtyFound + applied))
    toast({
      text: `${applied > 0 ? '+' : '−'}${Math.abs(applied)} ${p.partName}, ${p.colorName} → ${now}/${p.qtyNeeded}`,
      onAction: () => adjustFound(p.id, -applied).then(() => undefined),
    })
  }

  async function setExact(p: SetPart, qty: number) {
    const applied = await setFound(p.id, qty)
    if (applied) toast({ text: `${p.partName}, ${p.colorName} set to ${p.qtyFound + applied}/${p.qtyNeeded}`, onAction: () => adjustFound(p.id, -applied).then(() => undefined) })
  }

  async function onMarkAll() {
    if (!confirm(`Mark all ${progress.needed - progress.found} remaining pieces in ${set!.name} as found?`)) return
    const changes = await markAllFound(setId)
    toast({ text: `Marked ${changes.reduce((n, c) => n + c.applied, 0)} pieces found`, onAction: () => undoChanges(changes) })
  }

  async function onReset() {
    if (!confirm(`Reset all pieces in ${set!.name} to 0 found?`)) return
    const changes = await resetFound(setId)
    toast({ text: `Reset ${changes.reduce((n, c) => n - c.applied, 0)} pieces to 0`, onAction: () => undoChanges(changes) })
  }

  async function onDelete() {
    if (!confirm(`Delete ${set!.name}? It stays in Overview → Settings → Recently deleted for 30 days.`)) return
    await deleteSet(setId)
    onBack()
    toast({ text: `Deleted ${set!.name}`, onAction: () => restoreSet(setId) })
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <BackButton onBack={onBack} />
        <button className="btn min-h-11 gap-1.5 px-3 text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950" onClick={onDelete}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
          Delete set
        </button>
      </div>

      <div className="flex gap-3">
        <SetThumb url={set.imageUrl} size={80} />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl leading-tight font-bold tracking-tight">{set.name}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{[set.setNum, set.theme, set.year].filter(Boolean).join(' · ')}</p>
        </div>
      </div>

      {/* Status and location: one tappable line, so the parts list starts higher up. */}
      <div className="rounded-2xl bg-zinc-100 dark:bg-zinc-900">
        <button className="flex min-h-12 w-full items-center gap-2.5 px-3.5 text-left text-sm" onClick={() => setEditing(!editing)} aria-expanded={editing}
          aria-label={`${set.status}, ${locationLabel(set.location)}${set.subLocation ? `, ${set.subLocation}` : ''}. ${editing ? 'Done editing' : 'Edit'}`}>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${statusLook(set.status).chip}`}>
            <i className={`h-2 w-2 rounded-full ${statusLook(set.status).dot}`} />{statusLook(set.status).short}
          </span>
          <span className="min-w-0 flex-1 truncate text-zinc-700 dark:text-zinc-300">
            {locationLabel(set.location)}{set.subLocation ? ` · ${set.subLocation}` : ''}
          </span>
          <span className="shrink-0 font-semibold text-red-700 dark:text-red-400">{editing ? 'Done' : 'Edit'}</span>
        </button>
        {editing && (
          <div className="grid grid-cols-2 gap-2 px-3 pb-3">
            <select className="input bg-white dark:bg-zinc-800" aria-label="Status" value={set.status} onChange={(e) => updateSet(setId, { status: e.target.value as SetStatus })}>
              {SET_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className="input bg-white dark:bg-zinc-800" aria-label="Location" value={set.location} onChange={(e) => updateSet(setId, { location: e.target.value as SetLocation })}>
              {SET_LOCATIONS.map((l) => <option key={l} value={l}>{locationLabel(l)}</option>)}
            </select>
            <input key={set.subLocation} className="input col-span-2 bg-white dark:bg-zinc-800" aria-label="Where exactly" placeholder="Where exactly? e.g. Bin 3, Living room shelf"
              defaultValue={set.subLocation} onBlur={(e) => e.target.value !== set.subLocation && updateSet(setId, { subLocation: e.target.value.trim() })} />
          </div>
        )}
      </div>

      {progress.needed > 0 && (
        <div className="space-y-2">
          <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            <i className={`block h-full rounded-full ${statusLook(set.status).dot}`} style={{ width: `${pct}%` }} />
          </div>
          {/* Always the same height, so nothing below moves when the suggestion appears. */}
          <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
            {suggestion ? (
              <>
                <span role="status" className="min-w-0 font-semibold text-green-800 dark:text-green-300">{suggestion.why}.</span>
                <button className="btn-primary min-h-11 shrink-0 px-3 text-sm" onClick={() => updateSet(setId, { status: suggestion.to })}>Mark {suggestion.to === 'Complete' ? 'complete' : 'complete (missing)'}</button>
              </>
            ) : (
              <>
                <span className="text-zinc-600 dark:text-zinc-400">{progress.found.toLocaleString()} of {progress.needed.toLocaleString()} pieces · {pct}%</span>
                <span className="text-right text-zinc-600 dark:text-zinc-400">{toFind.toLocaleString()} to find{markedMissing ? <><br /><span className="font-semibold text-orange-800 dark:text-orange-300">{markedMissing} marked missing</span></> : null}</span>
              </>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary min-h-11 gap-1.5 text-sm" onClick={onMarkAll} disabled={progress.found >= progress.needed}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7" /></svg>
              Mark all found
            </button>
            <button className="btn-secondary min-h-11 gap-1.5 text-sm" onClick={onReset} disabled={!parts.some((p) => p.qtyFound > 0)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
              Reset to 0
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist">
        {(['parts', 'history'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`min-h-11 rounded-lg text-sm font-semibold capitalize ${tab === t ? 'bg-white shadow dark:bg-zinc-900' : 'text-zinc-500'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'history' ? (
        <SetHistory setId={setId} />
      ) : parts.length === 0 ? (
        <p className="card text-zinc-500">No parts list: this set was added by hand.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <div className="inline-flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" aria-label="Group by">
              {(['shape', 'colour'] as const).map((m) => (
                <button key={m} aria-pressed={prefs.mode === m} onClick={() => savePrefs({ mode: m })}
                  className={`min-h-11 rounded-lg px-3 font-semibold ${prefs.mode === m ? 'bg-white shadow dark:bg-zinc-900' : 'text-zinc-500'}`}>
                  By {m}
                </button>
              ))}
            </div>
            <Toggle label="Spares" on={prefs.showSpares} set={(v) => savePrefs({ showSpares: v })} />
            <Toggle label="Stickers" on={prefs.showStickers} set={(v) => savePrefs({ showStickers: v })} />
          </div>

          <div className="grid grid-cols-3 rounded-xl bg-zinc-100 p-1 text-sm dark:bg-zinc-800" role="group" aria-label="Show pieces">
            {FILTERS.map((f) => (
              <button key={f.key} aria-pressed={prefs.filter === f.key} onClick={() => savePrefs({ filter: f.key })}
                className={`min-h-11 rounded-lg font-semibold ${prefs.filter === f.key ? 'bg-white shadow dark:bg-zinc-900' : 'text-zinc-500'}`}>
                {f.label}
              </button>
            ))}
          </div>

          {sections.length === 0 ? (
            <p className="card text-zinc-500">
              {prefs.filter === 'missing' ? 'Nothing missing: every piece in this set is found.' : prefs.filter === 'found' ? 'No pieces fully found yet.' : 'No pieces to show. Try turning on Spares or Stickers.'}
            </p>
          ) : (
            <PieceSheetCtx.Provider value={(p) => setSheetId(p.id)}>
              <div className="space-y-5">
                {sections.map((s) => (
                  <SectionView key={`${prefs.filter}|${s.key}`} section={s} mode={prefs.mode} startOpen={prefs.filter !== 'all'} onChange={change} onExact={setExact} />
                ))}
              </div>
            </PieceSheetCtx.Provider>
          )}

          <div className="pt-2">
            <OfflineImagesButton parts={parts} />
          </div>
        </>
      )}

      {sheetPart && <PieceSheet p={sheetPart} onClose={() => setSheetId(null)} />}
    </section>
  )
}

function BackButton({ onBack }: { onBack: () => void }) {
  return <button className="btn-secondary min-h-11 px-3" onClick={onBack}>‹ Sets</button>
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button aria-pressed={on} onClick={() => set(!on)}
      className={`min-h-11 rounded-full px-3 font-medium ring-1 ${on ? 'bg-zinc-900 text-white ring-zinc-900 dark:bg-zinc-100 dark:text-zinc-900' : 'ring-zinc-300 dark:ring-zinc-700'}`}>
      {on ? '✓ ' : ''}{label}
    </button>
  )
}

function SectionView({ section, mode, startOpen, onChange, onExact }: {
  section: Section; mode: GroupMode; startOpen: boolean; onChange: (p: SetPart, d: number) => void; onExact: (p: SetPart, q: number) => void
}) {
  const complete = section.needed > 0 && section.found >= section.needed
  // With a filter on, you chose to see these pieces, so every section starts open
  // (otherwise the Found view would open with everything folded away).
  const [open, setOpen] = useState(startOpen || !complete)
  return (
    <div>
      <button className="mb-2 flex w-full items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        {section.swatch && <Swatch rgb={section.swatch} size={18} />}
        <span className="flex-1 font-bold">{section.title}</span>
        <span className={`text-sm ${complete ? 'text-green-700 dark:text-green-400' : 'text-zinc-500'}`}>
          {complete ? '✓ ' : ''}{section.found} of {section.needed}
        </span>
        <span className="text-zinc-400" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="space-y-2">
          {section.cards.map((c) => <CardView key={c.key} card={c} mode={mode} onChange={onChange} onExact={onExact} />)}
        </div>
      )}
    </div>
  )
}

function CardView({ card, mode, onChange, onExact }: {
  card: PartCard; mode: GroupMode; onChange: (p: SetPart, d: number) => void; onExact: (p: SetPart, q: number) => void
}) {
  const first = card.lines[0]
  return (
    <div className="card p-2.5">
      <div className="flex items-center gap-3">
        <ViewablePartImage size={56} showColour={mode === 'colour'}
          part={{ partNum: card.partNum, blPartId: first.blPartId, family: first.family, partName: card.partName, imageUrl: card.imageUrl, colorId: first.colorId, colorName: first.colorName, colorRgb: first.colorRgb }} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{card.partName}</div>
          <div className="text-xs text-zinc-500">
            {card.partNum}
            {first.isSpare && ' · spare'}
            {mode === 'shape' && card.lines.length > 1 && ` · ${card.lines.length} colours`}
            {mode === 'colour' && first.group !== 'set' && ` · ${first.group}`}
          </div>
        </div>
      </div>
      {card.lines.map((p) => <LineRow key={p.id} p={p} showColour={mode === 'shape'} onChange={onChange} onExact={onExact} />)}
    </div>
  )
}

/** Opens the piece sheet (found count + mark missing) for a line. */
const PieceSheetCtx = createContext<(p: SetPart) => void>(() => undefined)

function LineRow({ p, showColour, onChange, onExact }: {
  p: SetPart; showColour: boolean; onChange: (p: SetPart, d: number) => void; onExact: (p: SetPart, q: number) => void
}) {
  const openSheet = useContext(PieceSheetCtx)
  const missing = Math.min(p.qtyMissing ?? 0, p.qtyNeeded - p.qtyFound)
  const done = p.qtyFound >= p.qtyNeeded
  // Found or marked missing: nothing left to look for in the pile.
  const settled = p.qtyFound + missing >= p.qtyNeeded
  return (
    <div className={`mt-2 flex items-center gap-2 border-t border-zinc-100 pt-2 dark:border-zinc-800 ${settled ? 'opacity-55' : ''}`}>
      {/* Tapping the row body adds one: the quickest action at the sorting table. */}
      <button className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" onClick={() => !settled && onChange(p, 1)}
        aria-label={`Found one ${p.partName}, ${p.colorName}`} disabled={settled}>
        {showColour && <Swatch rgb={p.colorRgb} />}
        <span className="min-w-0 text-sm leading-tight">
          {showColour ? p.colorName : 'Found'}
          {missing > 0 && <span className="block text-xs font-semibold text-orange-800 dark:text-orange-300">{missing} missing</span>}
        </span>
      </button>
      <div className="flex h-11 items-center rounded-xl bg-zinc-100 dark:bg-zinc-800">
        <button className="h-11 w-11 text-2xl font-semibold text-zinc-500 disabled:opacity-30" onClick={() => onChange(p, -1)} disabled={p.qtyFound === 0} aria-label="One less">−</button>
        {/* Tap the count for more: exact number, or mark pieces missing (broken, lost). */}
        <button className="min-w-14 text-center font-bold tabular-nums" onClick={() => openSheet(p)} aria-label={`More for ${p.partName}, ${p.colorName}: exact count or mark missing`}>
          {done ? '✓ ' : ''}{p.qtyFound}/{p.qtyNeeded}
        </button>
        <button className="h-11 w-11 text-2xl font-semibold text-zinc-500 disabled:opacity-30" onClick={() => onChange(p, 1)} disabled={done} aria-label="One more">+</button>
      </div>
      {/* All of this piece at once (e.g. 6 of 6), instead of tapping + six times. Same width either way, so the row doesn't shift. */}
      {p.qtyNeeded > 1 && !settled ? (
        <button className="h-11 w-12 shrink-0 rounded-xl bg-green-100 text-sm font-bold text-green-900 dark:bg-green-950 dark:text-green-200"
          onClick={() => onExact(p, p.qtyNeeded - missing)} aria-label={`All ${p.qtyNeeded - missing} found: ${p.partName}, ${p.colorName}`}>
          All
        </button>
      ) : (
        <span className="w-12 shrink-0" aria-hidden="true" />
      )}
    </div>
  )
}

/** One piece: set the exact number found, and mark pieces missing (broken or lost) so you stop looking for them. */
function PieceSheet({ p, onClose }: { p: SetPart; onClose: () => void }) {
  const toast = useToast()
  const missing = Math.min(p.qtyMissing ?? 0, p.qtyNeeded - p.qtyFound)
  const unaccounted = p.qtyNeeded - p.qtyFound - missing
  async function found(q: number) {
    const applied = await setFound(p.id, q)
    if (applied) toast({ text: `${p.partName}, ${p.colorName} → ${p.qtyFound + applied}/${p.qtyNeeded}`, onAction: () => adjustFound(p.id, -applied).then(() => undefined) })
  }
  async function markMissing(q: number) {
    const before = missing
    const applied = await setMissing(p.id, q)
    if (applied) toast({ text: q ? `${q} marked missing: ${p.partName}` : `No longer missing: ${p.partName}`, onAction: () => setMissing(p.id, before).then(() => undefined) })
  }
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={onClose}>
      <div role="dialog" aria-label={`${p.partName}, ${p.colorName}`} onClick={(e) => e.stopPropagation()}
        className="mx-auto w-full max-w-xl space-y-4 rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:bg-zinc-900">
        <div className="flex items-start gap-3">
          <PartImage url={p.imageUrl} rgb={p.colorRgb} size={56} />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg leading-tight font-bold">{p.partName}</h2>
            <p className="flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400"><Swatch rgb={p.colorRgb} size={12} />{p.colorName} · {p.partNum} · needs {p.qtyNeeded}</p>
          </div>
          <button className="btn-secondary h-11 w-11 shrink-0 px-0" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <Counter label="Found" value={p.qtyFound} max={p.qtyNeeded} onSet={found} />
        <div className="space-y-1.5">
          <Counter label="Missing or broken" value={missing} max={p.qtyNeeded - p.qtyFound} onSet={markMissing} tone="orange" />
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Pieces you know won't turn up. They stop counting as "to find" and stay on the Missing list so you can replace them.
          </p>
        </div>
        {unaccounted > 0 && (
          <button className="btn w-full bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200" onClick={() => markMissing(missing + unaccounted)}>
            Mark {unaccounted === 1 ? 'it' : `all ${unaccounted} not found`} missing
          </button>
        )}
        <button className="btn-primary w-full" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}

function Counter({ label, value, max, onSet, tone }: { label: string; value: number; max: number; onSet: (q: number) => void; tone?: 'orange' }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`font-semibold ${tone === 'orange' ? 'text-orange-800 dark:text-orange-300' : ''}`}>{label}</span>
      <div className="flex h-11 items-center rounded-xl bg-zinc-100 dark:bg-zinc-800">
        <button className="h-11 w-11 text-2xl font-semibold text-zinc-600 disabled:opacity-30" onClick={() => onSet(value - 1)} disabled={value <= 0} aria-label={`${label}: one less`}>−</button>
        <input type="number" inputMode="numeric" min={0} max={max} defaultValue={value} aria-label={label} key={value}
          className="h-11 w-14 bg-transparent text-center text-base font-bold tabular-nums outline-none"
          onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== value) onSet(Math.max(0, Math.min(max, v))) }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
        <button className="h-11 w-11 text-2xl font-semibold text-zinc-600 disabled:opacity-30" onClick={() => onSet(value + 1)} disabled={value >= max} aria-label={`${label}: one more`}>+</button>
      </div>
    </div>
  )
}

function SetHistory({ setId }: { setId: string }) {
  const entries = useLiveQuery(() => db.history.where('setId').equals(setId).reverse().sortBy('timestamp'), [setId])
  if (!entries) return null
  if (!entries.length) return <p className="card text-zinc-500">No changes yet.</p>
  return (
    <ol className="ml-2 border-l-2 border-zinc-200 pl-4 dark:border-zinc-800">
      {entries.slice(0, 200).map((h) => (
        <li key={h.id} className="relative pb-3">
          <span className="absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-red-600 bg-white dark:bg-zinc-950" />
          <div className="text-xs text-zinc-500">{new Date(h.timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</div>
          <div className="text-sm font-semibold">{h.action}</div>
          {h.after && h.entityType === 'set' && <div className="text-xs text-zinc-500">{readable(h.before, h.after)}</div>}
        </li>
      ))}
    </ol>
  )
}

function readable(before: string | null, after: string): string {
  try {
    const a = JSON.parse(after) as Record<string, unknown>
    const b = before ? (JSON.parse(before) as Record<string, unknown>) : {}
    return Object.keys(a).map((k) => `${k}: ${b[k] ?? '—'} → ${a[k]}`).join(', ')
  } catch {
    return after
  }
}

/** Loads every part picture once so the service worker keeps them for offline use. */
function OfflineImagesButton({ parts }: { parts: SetPart[] }) {
  const urls = useMemo(() => [...new Set(parts.map((p) => p.imageUrl).filter((u): u is string => !!u))], [parts])
  const [done, setDone] = useState<number | null>(null)
  if (!urls.length) return null
  async function run() {
    setDone(0)
    let n = 0
    for (const u of urls) {
      await fetch(u, { mode: 'no-cors' }).catch(() => undefined)
      setDone(++n)
    }
  }
  return (
    <button className="btn-secondary w-full" onClick={run} disabled={done !== null && done < urls.length}>
      {done === null ? `Save ${urls.length} part pictures for offline` : done < urls.length ? `Saving pictures… ${done}/${urls.length}` : '✓ Pictures saved for offline'}
    </button>
  )
}
