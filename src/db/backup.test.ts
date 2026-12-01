import { beforeEach, describe, expect, it } from 'vitest'
import { db, DATA_TABLES } from './schema'
import { addSet, updateSet, progressOf } from './sets'
import { setSetting, getSetting } from './meta'
import {
  BackupError,
  backupIsOverdue,
  createBackup,
  importBackupText,
  parseBackup,
} from './backup'

const sampleSet = {
  setNum: '10294-1',
  name: 'Sample Ship',
  theme: 'Icons',
  year: 2021,
  imageUrl: null,
  numParts: 3,
  owner: 'Shared',
  status: 'Sorting' as const,
  location: 'In progress (table)' as const,
  subLocation: 'Bin 3',
  notes: '',
  source: 'manual' as const,
}
const part = (partNum: string, colorId: number, qtyNeeded: number, qtyFound = 0, isSpare = false) => ({
  partNum,
  colorId,
  colorName: 'Red',
  colorRgb: 'C91A09',
  partName: `Part ${partNum}`,
  partCategoryId: 11,
  imageUrl: null,
  qtyNeeded,
  qtyFound,
  isSpare,
})

beforeEach(async () => {
  await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
})

describe('backup round trip', () => {
  it('restores every table, including history, into an empty database', async () => {
    const id = await addSet(sampleSet, [part('3001', 4, 2, 1), part('3003', 4, 1)])
    await updateSet(id, { status: 'Building', location: 'Display' })
    await setSetting('ownerTags', ['Mom', 'Son'])

    const backup = await createBackup()
    const text = JSON.stringify(backup)
    expect(backup.counts.activity).toBe(2)

    // Simulate a fresh browser.
    await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
    expect(await db.sets.count()).toBe(0)

    await importBackupText(text)
    const restored = await db.sets.get(id)
    expect(restored?.status).toBe('Building')
    expect(restored?.subLocation).toBe('Bin 3')
    expect(await db.setParts.where('[partNum+colorId]').equals(['3001', 4]).count()).toBe(1)
    expect(await getSetting('ownerTags')).toEqual(['Mom', 'Son'])
    // Two original entries plus the restore entry itself.
    const log = await db.activity.orderBy('timestamp').toArray()
    expect(log.map((l) => l.action)).toEqual(['Added set', 'Updated set', 'Restored backup'])
    expect(await getSetting('lastBackupAt')).toBe(Date.parse(backup.exportedAt))
  })

  it('replaces existing data rather than merging', async () => {
    await addSet(sampleSet)
    const text = JSON.stringify(await createBackup())
    await addSet({ ...sampleSet, setNum: '99999-1' })
    await importBackupText(text)
    expect((await db.sets.toArray()).map((s) => s.setNum)).toEqual(['10294-1'])
  })

  it('leaves existing data untouched when the backup is invalid', async () => {
    await addSet(sampleSet)
    await expect(importBackupText('{"app":"something-else"}')).rejects.toBeInstanceOf(BackupError)
    await expect(importBackupText('not json')).rejects.toBeInstanceOf(BackupError)
    expect(await db.sets.count()).toBe(1)
  })

  it('rolls back if a row fails to insert midway', async () => {
    await addSet(sampleSet)
    const bad = await createBackup()
    // Duplicate primary keys make bulkAdd fail after earlier tables were cleared.
    bad.tables.setParts = [{ ...part('1', 1, 1), id: 1, setId: 'x' }, { ...part('2', 1, 1), id: 1, setId: 'x' }]
    await expect(importBackupText(JSON.stringify(bad))).rejects.toThrow()
    expect(await db.sets.count()).toBe(1)
  })
})

describe('parseBackup', () => {
  it('rejects backups from a newer app version', () => {
    const f = { app: 'rebuild-tracker', schemaVersion: 999, tables: {} }
    expect(() => parseBackup(JSON.stringify(f))).toThrow(/newer version/)
  })
  it('rejects a backup missing a table', () => {
    const f = { app: 'rebuild-tracker', schemaVersion: 1, tables: { sets: [] } }
    expect(() => parseBackup(JSON.stringify(f))).toThrow(/missing the/)
  })
})

describe('backupIsOverdue', () => {
  const day = 86_400_000
  const now = 100 * day
  it('is quiet with no data', () => expect(backupIsOverdue(null, false, now)).toBe(false))
  it('nags when never backed up', () => expect(backupIsOverdue(null, true, now)).toBe(true))
  it('is fine within 14 days', () => expect(backupIsOverdue(now - 13 * day, true, now)).toBe(false))
  it('nags after 14 days', () => expect(backupIsOverdue(now - 15 * day, true, now)).toBe(true))
})

describe('progressOf', () => {
  it('ignores spares and caps over-counting', () => {
    expect(progressOf([part('a', 1, 4, 6), part('b', 1, 4, 1), part('c', 1, 9, 0, true)])).toEqual({
      needed: 8,
      found: 5,
      pct: 5 / 8,
    })
  })
})
