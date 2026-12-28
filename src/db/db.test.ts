import { beforeEach, describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { db, DATA_TABLES, RebuildDB } from './schema'
import { addSet, adjustFound, deleteSet, restoreSet, purgeDeletedSets, activeSets, deletedSets, progressOf, updateSet } from './sets'
import { adjustExtra, extraCount } from './extras'
import { getApiKey, setApiKey, removeApiKey, maskKey } from './secrets'
import { setSetting, getSetting } from './meta'
import { BackupError, backupIsOverdue, createBackup, importBackupText, parseBackup } from './backup'
import { MERGE_WINDOW_MS, logCountChange } from './activity'
import { sampleSet, part } from './fixtures'

const FAKE_KEY = 'test-key-0123456789abcdef0123456789abcdef'

beforeEach(async () => {
  await Promise.all([...DATA_TABLES, 'secrets'].map((t) => db.table(t).clear()))
})

describe('API key protection', () => {
  it('is stored device-only and never appears in a backup', async () => {
    await setApiKey(FAKE_KEY)
    await addSet(sampleSet, [part('3001', 4, 2)])
    const text = JSON.stringify(await createBackup())
    expect(text).not.toContain(FAKE_KEY)
    expect(text).not.toContain('rebrickableApiKey')
  })

  it('never appears in the history log', async () => {
    await setApiKey(FAKE_KEY)
    const id = await addSet(sampleSet, [part('3001', 4, 2)])
    await updateSet(id, { status: 'Building' })
    expect(JSON.stringify(await db.history.toArray())).not.toContain(FAKE_KEY)
  })

  it('survives a restore, and a restore never brings in a key from the file', async () => {
    await setApiKey(FAKE_KEY)
    const backup = await createBackup()
    // A hand-edited or old v1 file that contains a key must not overwrite ours.
    backup.tables.meta.push({ key: 'rebrickableApiKey', value: 'planted-key' })
    await importBackupText(JSON.stringify(backup))
    expect(await getApiKey()).toBe(FAKE_KEY)
    expect(await db.meta.get('rebrickableApiKey')).toBeUndefined()
  })

  it('can be removed, and is masked for display', async () => {
    await setApiKey(`  ${FAKE_KEY}  `)
    expect(await getApiKey()).toBe(FAKE_KEY)
    expect(maskKey(FAKE_KEY)).toBe('••••••••cdef')
    await removeApiKey()
    expect(await getApiKey()).toBe('')
  })
})

describe('backup round trip', () => {
  it('restores every table, including history and Extras, into an empty database', async () => {
    const id = await addSet(sampleSet, [part('3001', 4, 2, 1), part('3003', 4, 1)])
    await updateSet(id, { status: 'Building', location: 'Display' })
    await adjustExtra({ partNum: '3005', colorId: 1, partName: 'Brick 1 × 1', colorName: 'Blue', imageUrl: null }, 3)
    await setSetting('ownerTags', ['Mom', 'Son'])

    const backup = await createBackup()
    await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
    await importBackupText(JSON.stringify(backup))

    const restored = await db.sets.get(id)
    expect(restored?.status).toBe('Building')
    expect(await db.parts.where('[partNum+colorId]').equals(['3001', 4]).count()).toBe(1)
    expect(await extraCount('3005', 1)).toBe(3)
    expect(await getSetting('ownerTags')).toEqual(['Mom', 'Son'])
    const log = await db.history.orderBy('timestamp').toArray()
    expect(log.map((l) => l.action)).toContain('Restored backup')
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
    bad.tables.parts = [{ ...part('1', 1, 1), id: 'dup', setId: 'x' }, { ...part('2', 1, 1), id: 'dup', setId: 'x' }]
    await expect(importBackupText(JSON.stringify(bad))).rejects.toThrow()
    expect(await db.sets.count()).toBe(1)
  })

  it('imports a v1 backup from the first prototype, dropping any API key in it', async () => {
    const v1 = {
      app: 'rebuild-tracker', schemaVersion: 1, exportedAt: '2026-12-01T10:00:00.000Z', counts: {},
      tables: {
        sets: [{ ...sampleSet, id: 's1', createdAt: 1, updatedAt: 1 }],
        setParts: [{ ...part('3001', 4, 2, 1), id: 7, setId: 's1' }],
        missingPieces: [{ id: 1, setPartId: 7, setId: 's1', status: 'Ordered', orderId: 3, notes: '' }],
        orders: [{ id: 3, vendor: 'BrickLink', orderRef: 'A1', datePlaced: 1, status: 'Placed', cost: null, missingPieceIds: [1] }],
        activity: [{ id: 1, timestamp: 1, entityType: 'set', entityId: 's1', setId: 's1', action: 'Added set', before: null, after: null }],
        meta: [{ key: 'rebrickableApiKey', value: 'old-key' }, { key: 'ownerTags', value: ['A'] }],
      },
    }
    await importBackupText(JSON.stringify(v1))
    const [p] = await db.parts.toArray()
    expect(typeof p.id).toBe('string')
    const [m] = await db.missing.toArray()
    const [o] = await db.orders.toArray()
    expect(m.setPartId).toBe(p.id)
    expect(m.orderId).toBe(o.id)
    expect((await db.sets.get('s1'))?.deletedAt).toBeNull()
    expect(await db.meta.get('rebrickableApiKey')).toBeUndefined()
    expect(await getSetting('ownerTags')).toEqual(['A'])
  })
})

describe('database upgrade from the step-1 prototype', () => {
  it('keeps sets and history and moves the API key to device-only storage', async () => {
    const name = 'upgrade-test'
    await Dexie.delete(name)
    const v1 = new Dexie(name)
    v1.version(1).stores({
      sets: 'id, setNum, status, location, owner, theme, updatedAt',
      setParts: '++id, setId, partNum, [partNum+colorId], colorId, [setId+partNum+colorId]',
      missingPieces: '++id, &setPartId, setId, status, orderId',
      orders: '++id, status, datePlaced',
      activity: '++id, timestamp, setId, [entityType+entityId]',
      meta: 'key',
      apiCache: 'url, fetchedAt',
    })
    await v1.table('sets').add({ ...sampleSet, id: 's1', createdAt: 1, updatedAt: 1 })
    await v1.table('activity').add({ timestamp: 1, entityType: 'set', entityId: 's1', setId: 's1', action: 'Added set', before: null, after: null })
    await v1.table('meta').put({ key: 'rebrickableApiKey', value: FAKE_KEY })
    v1.close()

    const v3 = new RebuildDB(name)
    await v3.open()
    expect((await v3.sets.get('s1'))?.deletedAt).toBeNull()
    const [h] = await v3.history.toArray()
    expect(h.action).toBe('Added set')
    expect(typeof h.id).toBe('string')
    expect((await v3.secrets.get('rebrickableApiKey'))?.value).toBe(FAKE_KEY)
    expect(await v3.meta.get('rebrickableApiKey')).toBeUndefined()
    v3.close()
  })
})

describe('found counts, undo and merged history', () => {
  it('clamps to 0..needed and returns the change actually applied', async () => {
    const id = await addSet(sampleSet, [part('3001', 4, 2)])
    const [p] = await db.parts.where('setId').equals(id).toArray()
    expect(await adjustFound(p.id, 1)).toBe(1)
    expect(await adjustFound(p.id, 5)).toBe(1)
    expect(await adjustFound(p.id, 1)).toBe(0)
    expect((await db.parts.get(p.id))?.qtyFound).toBe(2)
    expect(await adjustFound(p.id, -9)).toBe(-2)
  })

  it('merges rapid taps into one history entry, and undo cancels it out', async () => {
    const id = await addSet(sampleSet, [part('3001', 4, 9)])
    const [p] = await db.parts.where('setId').equals(id).toArray()
    for (let i = 0; i < 5; i++) await adjustFound(p.id, 1)
    let counts = (await db.history.toArray()).filter((h) => h.mergeKey)
    expect(counts).toHaveLength(1)
    expect(counts[0].action).toBe('+5 Part 3001, Red')

    const applied = await adjustFound(p.id, 1)
    await adjustFound(p.id, -applied) // undo
    counts = (await db.history.toArray()).filter((h) => h.mergeKey)
    expect(counts[0].action).toBe('+5 Part 3001, Red')
  })

  it('starts a new entry after the merge window', async () => {
    const t0 = 1_000_000
    await logCountChange('k', 'setPart', 'p', null, 'X', 1, 1, t0)
    await logCountChange('k', 'setPart', 'p', null, 'X', 1, 2, t0 + MERGE_WINDOW_MS + 1)
    expect(await db.history.where('mergeKey').equals('k').count()).toBe(2)
  })
})

describe('Recently deleted', () => {
  it('soft-deletes, restores, and purges after 30 days', async () => {
    const id = await addSet(sampleSet, [part('3001', 4, 2)])
    await deleteSet(id)
    expect(await activeSets()).toHaveLength(0)
    expect(await deletedSets()).toHaveLength(1)
    await restoreSet(id)
    expect(await activeSets()).toHaveLength(1)

    await deleteSet(id)
    expect(await purgeDeletedSets(Date.now() + 29 * 86_400_000)).toBe(0)
    expect(await purgeDeletedSets(Date.now() + 31 * 86_400_000)).toBe(1)
    expect(await db.sets.count()).toBe(0)
    expect(await db.parts.count()).toBe(0)
  })
})

describe('Extras', () => {
  it('counts up and down and removes the row at zero', async () => {
    const piece = { partNum: '3005', colorId: 1, partName: 'Brick 1 × 1', colorName: 'Blue', imageUrl: null }
    await adjustExtra(piece, 2)
    expect(await extraCount('3005', 1)).toBe(2)
    expect(await adjustExtra(piece, -5)).toBe(-2)
    expect(await db.extras.count()).toBe(0)
  })
})

describe('parseBackup', () => {
  it('rejects backups from a newer app version', () => {
    const f = { app: 'rebuild-tracker', schemaVersion: 999, tables: {} }
    expect(() => parseBackup(JSON.stringify(f))).toThrow(/newer version/)
  })
  it('rejects a backup missing a table', () => {
    const f = { app: 'rebuild-tracker', schemaVersion: 2, tables: { sets: [] } }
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
  it('ignores spares and stickers and caps over-counting', () => {
    expect(progressOf([
      part('a', 1, 4, 6), part('b', 1, 4, 1),
      part('c', 1, 9, 0, { isSpare: true }), part('d', 1, 1, 0, { isSticker: true }),
    ])).toEqual({ needed: 8, found: 5, pct: 5 / 8 })
  })
})

describe('resetFound', () => {
  it('sets every line back to 0 and can be undone', async () => {
    const { markAllFound, resetFound, undoChanges } = await import('./sets')
    const setId = await addSet(sampleSet, [part('3001', 4, 4, 1), part('3003', 15, 2, 2), { ...part('3004', 4, 1, 1), isSpare: true }])
    await markAllFound(setId)
    const changes = await resetFound(setId)
    expect((await db.parts.where('setId').equals(setId).toArray()).every((p) => p.qtyFound === 0)).toBe(true)
    expect(changes.length).toBe(3)
    await undoChanges(changes)
    expect((await db.parts.where('setId').equals(setId).toArray()).map((p) => p.qtyFound).sort()).toEqual([1, 2, 4])
  })
})

describe('setMissing', () => {
  it('marks pieces missing, capped at what is not found, and shows them on the Missing list', async () => {
    const { setMissing, adjustFound } = await import('./sets')
    const { computeMissing } = await import('./missing')
    const setId = await addSet(sampleSet, [part('3001', 4, 6, 2)])
    const [line] = await db.parts.where('setId').equals(setId).toArray()
    expect(await setMissing(line.id, 9)).toBe(4) // only 4 aren't found
    expect((await db.parts.get(line.id))!.qtyMissing).toBe(4)
    const [m] = computeMissing(await db.parts.toArray(), await db.sets.toArray(), [])
    expect(m).toMatchObject({ shortfall: 4, markedMissing: 4 })
    // Finding one after all makes it no longer missing.
    await adjustFound(line.id, 1)
    expect(await db.parts.get(line.id)).toMatchObject({ qtyFound: 3, qtyMissing: 3 })
    expect((await db.history.where('setId').equals(setId).toArray()).some((h) => h.action.startsWith('Marked 4 missing'))).toBe(true)
  })

  it('reset clears missing too, and undo brings it back', async () => {
    const { setMissing, resetFound, undoChanges } = await import('./sets')
    const setId = await addSet(sampleSet, [part('3001', 4, 6, 2)])
    const [line] = await db.parts.where('setId').equals(setId).toArray()
    await setMissing(line.id, 1)
    const changes = await resetFound(setId)
    expect(await db.parts.get(line.id)).toMatchObject({ qtyFound: 0, qtyMissing: 0 })
    await undoChanges(changes)
    expect(await db.parts.get(line.id)).toMatchObject({ qtyFound: 2, qtyMissing: 1 })
  })
})
