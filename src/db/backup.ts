import { db, DATA_TABLES, type DataTable } from './schema'
import { logActivity } from './activity'
import { setSetting } from './meta'

export const BACKUP_APP_ID = 'rebuild-tracker'
export const BACKUP_SCHEMA_VERSION = 1

export interface BackupFile {
  app: typeof BACKUP_APP_ID
  schemaVersion: number
  exportedAt: string
  counts: Record<DataTable, number>
  tables: Record<DataTable, unknown[]>
}

export async function createBackup(): Promise<BackupFile> {
  return db.transaction('r', DATA_TABLES.map((t) => db.table(t)), async () => {
    const tables = {} as Record<DataTable, unknown[]>
    const counts = {} as Record<DataTable, number>
    for (const t of DATA_TABLES) {
      tables[t] = await db.table(t).toArray()
      counts[t] = tables[t].length
    }
    return {
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      counts,
      tables,
    }
  })
}

export function backupFilename(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `rebuild-tracker-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`
}

/** Serialises a backup, triggers a download, and records the backup time. */
export async function downloadBackup(): Promise<BackupFile> {
  const backup = await createBackup()
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = backupFilename()
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  await markBackedUp()
  return backup
}

export async function markBackedUp(at = Date.now()): Promise<void> {
  await setSetting('lastBackupAt', at)
}

export class BackupError extends Error {}

/**
 * Upgrades an older backup to the current schema version, one step at a time.
 * Add a case per version bump: `case 1: data = v1ToV2(data)` (falls through).
 */
function migrate(file: BackupFile): BackupFile {
  const data = file
  switch (data.schemaVersion) {
    case BACKUP_SCHEMA_VERSION:
      return data
    default:
      throw new BackupError(`Unsupported backup schema version ${data.schemaVersion}`)
  }
}

export function parseBackup(text: string): BackupFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BackupError('This file is not valid JSON.')
  }
  const f = raw as Partial<BackupFile>
  if (!f || f.app !== BACKUP_APP_ID) throw new BackupError('This is not a Rebuild Tracker backup file.')
  if (typeof f.schemaVersion !== 'number') throw new BackupError('Backup is missing its schema version.')
  if (f.schemaVersion > BACKUP_SCHEMA_VERSION)
    throw new BackupError('This backup was made by a newer version of the app. Update the app first.')
  if (!f.tables || typeof f.tables !== 'object') throw new BackupError('Backup has no data tables.')
  for (const t of DATA_TABLES) {
    if (!Array.isArray(f.tables[t])) throw new BackupError(`Backup is missing the "${t}" table.`)
  }
  return migrate(f as BackupFile)
}

/**
 * Replaces all data with the backup's contents in one transaction:
 * if anything fails, the existing data is left untouched.
 * The API response cache is kept, since it is not user data.
 */
export async function restoreBackup(file: BackupFile): Promise<void> {
  const tables = DATA_TABLES.map((t) => db.table(t))
  await db.transaction('rw', tables, async () => {
    for (const t of DATA_TABLES) {
      await db.table(t).clear()
      await db.table(t).bulkAdd(file.tables[t])
    }
    await logActivity('backup', 'restore', 'Restored backup', {
      after: `Backup from ${file.exportedAt}: ${DATA_TABLES.map((t) => `${file.tables[t].length} ${t}`).join(', ')}`,
    })
    // The backup's own meta was captured before its export time was recorded,
    // so stamp it here: the data is now exactly as safe as that file.
    const exportedAt = Date.parse(file.exportedAt)
    await markBackedUp(Number.isNaN(exportedAt) ? Date.now() : exportedAt)
  })
}

export async function importBackupText(text: string): Promise<BackupFile> {
  const file = parseBackup(text)
  await restoreBackup(file)
  return file
}

export const BACKUP_REMINDER_DAYS = 14

export function backupIsOverdue(lastBackupAt: number | null, hasData: boolean, now = Date.now()): boolean {
  if (!hasData) return false
  if (lastBackupAt === null) return true
  return now - lastBackupAt > BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000
}

/** Asks the browser not to evict our storage. Returns whether it is persisted. */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null
  if (await navigator.storage.persisted()) return true
  return navigator.storage.persist()
}
