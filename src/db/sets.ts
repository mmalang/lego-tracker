import { db, type LegoSet, type SetPart } from './schema'
import { diff, logActivity, logCountChange } from './activity'
import { newId } from './id'

export type NewSet = Omit<LegoSet, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>
export type NewPart = Omit<SetPart, 'id' | 'setId'>

export const RECENTLY_DELETED_DAYS = 30

export async function addSet(input: NewSet, parts: NewPart[] = []): Promise<string> {
  const now = Date.now()
  const set: LegoSet = { ...input, id: newId(), createdAt: now, updatedAt: now, deletedAt: null }
  await db.transaction('rw', db.sets, db.parts, db.history, async () => {
    await db.sets.add(set)
    if (parts.length) await db.parts.bulkAdd(parts.map((p) => ({ ...p, id: newId(), setId: set.id })))
    await logActivity('set', set.id, 'Added set', {
      setId: set.id,
      after: `${set.setNum} ${set.name} (${parts.length} inventory lines, ${set.source})`,
    })
  })
  return set.id
}

export async function updateSet(id: string, changes: Partial<Omit<LegoSet, 'id' | 'createdAt' | 'deletedAt'>>): Promise<void> {
  await db.transaction('rw', db.sets, db.history, async () => {
    const before = await db.sets.get(id)
    if (!before) throw new Error(`Set ${id} not found`)
    const d = diff(before, changes)
    if (!d) return
    await db.sets.update(id, { ...changes, updatedAt: Date.now() })
    await logActivity('set', id, 'Updated set', { setId: id, ...d })
  })
}

/** Moves a set to Recently deleted. Its parts and progress are kept until purged. */
export async function deleteSet(id: string): Promise<void> {
  await db.transaction('rw', db.sets, db.history, async () => {
    const set = await db.sets.get(id)
    if (!set || set.deletedAt) return
    await db.sets.update(id, { deletedAt: Date.now() })
    await logActivity('set', id, 'Deleted set', { setId: id, before: `${set.setNum} ${set.name}` })
  })
}

export async function restoreSet(id: string): Promise<void> {
  await db.transaction('rw', db.sets, db.history, async () => {
    const set = await db.sets.get(id)
    if (!set?.deletedAt) return
    await db.sets.update(id, { deletedAt: null, updatedAt: Date.now() })
    await logActivity('set', id, 'Restored set', { setId: id, after: `${set.setNum} ${set.name}` })
  })
}

/** Permanently removes sets deleted more than 30 days ago. Run on app start. */
export async function purgeDeletedSets(now = Date.now()): Promise<number> {
  const cutoff = now - RECENTLY_DELETED_DAYS * 86_400_000
  return db.transaction('rw', db.sets, db.parts, db.missing, async () => {
    const old = (await db.sets.toArray()).filter((s) => s.deletedAt !== null && s.deletedAt < cutoff)
    for (const s of old) {
      await db.parts.where('setId').equals(s.id).delete()
      await db.missing.where('setId').equals(s.id).delete()
      await db.sets.delete(s.id)
    }
    return old.length
  })
}

export async function activeSets(): Promise<LegoSet[]> {
  return (await db.sets.toArray()).filter((s) => s.deletedAt === null)
}

export async function deletedSets(): Promise<LegoSet[]> {
  return (await db.sets.toArray()).filter((s) => s.deletedAt !== null)
}

/**
 * Changes a part's found count by `delta`, clamped to 0..needed.
 * Returns the change actually applied, so undo can pass back its negative.
 */
export async function adjustFound(partId: string, delta: number): Promise<number> {
  return db.transaction('rw', db.parts, db.sets, db.history, async () => {
    const p = await db.parts.get(partId)
    if (!p) throw new Error(`Part line ${partId} not found`)
    const next = Math.max(0, Math.min(p.qtyNeeded, p.qtyFound + delta))
    const applied = next - p.qtyFound
    if (applied === 0) return 0
    // Found one that was marked missing after all: it's no longer missing.
    const missing = Math.min(p.qtyMissing ?? 0, p.qtyNeeded - next)
    await db.parts.update(partId, missing === (p.qtyMissing ?? 0) ? { qtyFound: next } : { qtyFound: next, qtyMissing: missing })
    await db.sets.update(p.setId, { updatedAt: Date.now() })
    await logCountChange(`found:${partId}`, 'setPart', partId, p.setId, `${p.partName}, ${p.colorName}`, applied, next)
    return applied
  })
}

/** Sets an exact count (stepper / long-press). Returns the change applied. */
export async function setFound(partId: string, qty: number): Promise<number> {
  const p = await db.parts.get(partId)
  if (!p) throw new Error(`Part line ${partId} not found`)
  return adjustFound(partId, qty - p.qtyFound)
}

export interface SetProgress {
  needed: number
  found: number
  pct: number
}

/** Progress over non-spare, non-sticker parts. */
export function progressOf(parts: Pick<SetPart, 'qtyNeeded' | 'qtyFound' | 'isSpare' | 'isSticker'>[]): SetProgress {
  let needed = 0
  let found = 0
  for (const p of parts) {
    if (p.isSpare || p.isSticker) continue
    needed += p.qtyNeeded
    found += Math.min(p.qtyFound, p.qtyNeeded)
  }
  return { needed, found, pct: needed ? found / needed : 0 }
}

export interface CountChange {
  partId: string
  applied: number
  /** Pieces marked missing before a reset cleared them, so Undo can put them back. */
  missingBefore?: number
}

/**
 * Marks how many of a line she knows are missing (broken or lost), so she
 * stops looking for them. Can't be more than what isn't found. Returns the change.
 */
export async function setMissing(partId: string, qty: number): Promise<number> {
  return db.transaction('rw', db.parts, db.sets, db.history, async () => {
    const p = await db.parts.get(partId)
    if (!p) throw new Error(`Part line ${partId} not found`)
    const before = p.qtyMissing ?? 0
    const next = Math.max(0, Math.min(p.qtyNeeded - p.qtyFound, Math.round(qty)))
    if (next === before) return 0
    await db.parts.update(partId, { qtyMissing: next })
    await db.sets.update(p.setId, { updatedAt: Date.now() })
    await logActivity('setPart', partId,
      next ? `Marked ${next} missing: ${p.partName}, ${p.colorName}` : `No longer missing: ${p.partName}, ${p.colorName}`,
      { setId: p.setId, before: { missing: before }, after: { missing: next } })
    return next - before
  })
}

/** Marks every (non-spare) line of a set as found. Returns the changes so they can be undone. */
export async function markAllFound(setId: string): Promise<CountChange[]> {
  const parts = await db.parts.where('setId').equals(setId).toArray()
  const changes: CountChange[] = []
  for (const p of parts) {
    if (p.isSpare || p.qtyFound >= p.qtyNeeded) continue
    const applied = await adjustFound(p.id, p.qtyNeeded - p.qtyFound)
    if (applied) changes.push({ partId: p.id, applied })
  }
  return changes
}

/** Sets every line of a set (spares too) back to 0 found and 0 marked missing. Returns the changes so they can be undone. */
export async function resetFound(setId: string): Promise<CountChange[]> {
  const parts = await db.parts.where('setId').equals(setId).toArray()
  const changes: CountChange[] = []
  for (const p of parts) {
    const missingBefore = p.qtyMissing ?? 0
    if (p.qtyFound === 0 && !missingBefore) continue
    const applied = p.qtyFound ? await adjustFound(p.id, -p.qtyFound) : 0
    if (missingBefore) await setMissing(p.id, 0)
    changes.push({ partId: p.id, applied, ...(missingBefore ? { missingBefore } : {}) })
  }
  return changes
}

/** Reverses changes returned by adjustFound / markAllFound / resetFound. */
export async function undoChanges(changes: CountChange[]): Promise<void> {
  for (const c of [...changes].reverse()) {
    if (c.applied) await adjustFound(c.partId, -c.applied)
    if (c.missingBefore) await setMissing(c.partId, c.missingBefore)
  }
}
