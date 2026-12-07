import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, DATA_TABLES } from '../db/schema'
import { downloadBackup, importBackupText, parseBackup, BackupError } from '../db/backup'
import { getAllSettings } from '../db/meta'
import { getApiKey, maskKey, removeApiKey, setApiKey } from '../db/secrets'
import { adjustExtra } from '../db/extras'
import { PartImage } from '../components/PartImage'
import { DashboardCards } from '../components/DashboardCards'
import { ScreenHeader } from '../components/ScreenHeader'
import { activeSets, deleteSet, deletedSets, restoreSet, RECENTLY_DELETED_DAYS } from '../db/sets'

/** The Overview tab: progress at a glance. Settings sit behind the gear. */
export function MoreScreen({ onShowLocation, onShowMissing, onOpenSettings }: { onShowLocation: (location: string) => void; onShowMissing: () => void; onOpenSettings: () => void }) {
  return (
    <section>
      <ScreenHeader title="Overview" onOpenBackup={onOpenSettings}>
        <button className="btn-secondary w-11 px-0" onClick={onOpenSettings} aria-label="Settings">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </ScreenHeader>
      <DashboardCards onShowLocation={onShowLocation} onShowMissing={onShowMissing} />
    </section>
  )
}

/** Backup, API key, extras, sample sets, recently deleted, clear all. */
export function SettingsScreen({ onBack }: { onBack: () => void }) {
  const settings = useLiveQuery(() => getAllSettings())
  const counts = useLiveQuery(async () => ({ sets: await db.sets.count(), history: await db.history.count() }))
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function onExport() {
    const b = await downloadBackup()
    setMsg({ ok: true, text: `Backup saved: ${b.counts.sets} sets, ${b.counts.history} history entries.` })
  }

  async function onImport(file: File) {
    try {
      const text = await file.text()
      const parsed = parseBackup(text)
      const ok = confirm(
        `Restore backup from ${new Date(parsed.exportedAt).toLocaleString()}?\n\n` +
          `It has ${parsed.tables.sets.length} sets. This REPLACES everything currently in the app.`,
      )
      if (!ok) return
      await importBackupText(text)
      setMsg({ ok: true, text: `Restored ${parsed.tables.sets.length} sets.` })
    } catch (e) {
      setMsg({ ok: false, text: e instanceof BackupError ? e.message : `Restore failed: ${String(e)}` })
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function onClearAll() {
    if (!confirm('Delete ALL sets, progress and history from this device?')) return
    if (prompt('Type DELETE to confirm') !== 'DELETE') return
    await db.transaction('rw', DATA_TABLES.map((t) => db.table(t)), async () => {
      for (const t of DATA_TABLES) await db.table(t).clear()
    })
    setMsg({ ok: true, text: 'All data cleared.' })
  }

  if (!settings) return null
  return (
    <section className="space-y-4">
      <button className="btn-secondary" onClick={onBack}>‹ Back</button>
      <h1 className="title">Settings</h1>

      <div className="card space-y-3">
        <h2 className="text-lg font-semibold">Backup</h2>
        <p className="text-sm text-zinc-500">
          {counts?.sets ?? 0} sets · {counts?.history ?? 0} history entries ·{' '}
          {settings.lastBackupAt ? `last backup ${new Date(settings.lastBackupAt).toLocaleDateString()}` : 'never backed up'}
        </p>
        <button className="btn-primary w-full" onClick={onExport}>Export backup</button>
        <button className="btn-secondary w-full" onClick={() => fileRef.current?.click()}>Restore from backup…</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
        {msg && <p role="status" className={`text-sm ${msg.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>{msg.text}</p>}
        <p className="text-xs text-zinc-500">
          Storage: {settings.persistGranted ? 'persistent (protected from automatic clearing)' : 'not persistent — the browser may clear it; back up regularly'}
        </p>
      </div>

      <ExtrasCard />
      <ApiKeyCard />
      <SampleSets />
      <RecentlyDeleted />

      <div className="card">
        <button className="btn-danger w-full" onClick={onClearAll}>Clear all data</button>
      </div>
    </section>
  )
}

function ApiKeyCard() {
  const key = useLiveQuery(() => getApiKey())
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  if (key === undefined) return null

  return (
    <div className="card space-y-3">
      <h2 className="text-lg font-semibold">Rebrickable API key</h2>
      <p className="text-sm text-zinc-500">
        Optional. Sets are looked up in the app's own copy of the set list
        from <a className="underline" href="https://rebrickable.com" target="_blank" rel="noreferrer">Rebrickable</a>, so no key is needed.
        A key lets you add sets released since that list was last updated (it's refreshed weekly).
      </p>
      <p className="text-sm text-zinc-500">
        Stored only on this device. It is never included in backups or history, and is sent only to rebrickable.com.
      </p>
      {key && !editing ? (
        <>
          <p className="font-mono text-sm" aria-label="Saved key, masked">{maskKey(key)}</p>
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={() => setEditing(true)}>Replace</button>
            <button className="btn-danger flex-1" onClick={() => removeApiKey()}>Remove</button>
          </div>
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault()
            await setApiKey(draft)
            setDraft('')
            setEditing(false)
          }}
        >
          <input
            className="input font-mono"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste your key"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="flex gap-2">
            <button className="btn-primary flex-1" type="submit" disabled={!draft.trim()}>Save key</button>
            {editing && <button className="btn-secondary" type="button" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </form>
      )}
    </div>
  )
}

function RecentlyDeleted() {
  const sets = useLiveQuery(() => deletedSets())
  if (!sets?.length) return null
  return (
    <div className="card space-y-3">
      <h2 className="text-lg font-semibold">Recently deleted</h2>
      <p className="text-sm text-zinc-500">Kept for {RECENTLY_DELETED_DAYS} days, then removed for good.</p>
      <ul className="space-y-2">
        {sets.map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            <span className="flex-1 text-sm"><b>{s.name}</b> · {s.setNum}</span>
            <button className="btn-secondary" onClick={() => restoreSet(s.id)}>Restore</button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SampleSets() {
  const n = useLiveQuery(async () => (await activeSets()).filter((s) => s.source === 'sample').length)
  if (!n) return null
  return (
    <div className="card space-y-3">
      <h2 className="text-lg font-semibold">Sample sets</h2>
      <p className="text-sm text-zinc-500">{n} made-up sample {n === 1 ? 'set is' : 'sets are'} in your collection.</p>
      <button className="btn-secondary w-full" onClick={async () => {
        for (const s of (await activeSets()).filter((x) => x.source === 'sample')) await deleteSet(s.id)
      }}>Remove sample sets</button>
    </div>
  )
}

/** Loose pieces that belong to none of the sets, counted from Find Piece. */
function ExtrasCard() {
  const extras = useLiveQuery(() => db.extras.toArray())
  const [open, setOpen] = useState(false)
  if (!extras?.length) return null
  const total = extras.reduce((n, e) => n + e.qty, 0)
  return (
    <div className="card space-y-3">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h2 className="text-lg font-semibold">Extras</h2>
        <span className="text-sm text-zinc-500">{total} pieces · {extras.length} kinds {open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <ul className="space-y-2">
          {extras.sort((a, b) => a.partName.localeCompare(b.partName)).map((e) => (
            <li key={e.id} className="flex items-center gap-3">
              <PartImage url={e.imageUrl} size={40} />
              <span className="min-w-0 flex-1 text-sm">
                <b>{e.partName}</b>
                <span className="block text-xs text-zinc-500">{e.colorName}</span>
              </span>
              <button className="btn-secondary min-h-11 px-3" onClick={() => adjustExtra(e, -1)} aria-label="One less">−</button>
              <span className="w-6 text-center font-bold tabular-nums">{e.qty}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
