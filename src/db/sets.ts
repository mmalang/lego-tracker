import { db, type LegoSet, type SetPart } from './schema'
import { newId } from './id'
import { diff, logActivity } from './activity'

export type NewSet = Omit<LegoSet, 'id' | 'createdAt' | 'updatedAt'>

export async function addSet(input: NewSet, parts: Omit<SetPart, 'id' | 'setId'>[] = []): Promise<string> {
  const now = Date.now()
  const set: LegoSet = { ...input, id: newId(), createdAt: now, updatedAt: now }
  await db.transaction('rw', db.sets, db.setParts, db.activity, async () => {
    await db.sets.add(set)
    if (parts.length) await db.setParts.bulkAdd(parts.map((p) => ({ ...p, setId: set.id })))
    await logActivity('set', set.id, 'Added set', {
      setId: set.id,
      after: `${set.setNum} ${set.name} (${parts.length} inventory lines, ${set.source})`,
    })
  })
  return set.id
}

export async function updateSet(id: string, changes: Partial<Omit<LegoSet, 'id' | 'createdAt'>>): Promise<void> {
  await db.transaction('rw', db.sets, db.activity, async () => {
    const before = await db.sets.get(id)
    if (!before) throw new Error(`Set ${id} not found`)
    const d = diff(before, changes)
    if (!d) return
    await db.sets.update(id, { ...changes, updatedAt: Date.now() })
    await logActivity('set', id, 'Updated set', { setId: id, ...d })
  })
}

export async function deleteSet(id: string): Promise<void> {
  await db.transaction('rw', [db.sets, db.setParts, db.missingPieces, db.activity], async () => {
    const set = await db.sets.get(id)
    if (!set) return
    await db.setParts.where('setId').equals(id).delete()
    await db.missingPieces.where('setId').equals(id).delete()
    await db.sets.delete(id)
    await logActivity('set', id, 'Deleted set', { setId: id, before: `${set.setNum} ${set.name}` })
  })
}

export interface SetProgress {
  needed: number
  found: number
  pct: number
}

/** Progress over non-spare parts. */
export function progressOf(parts: Pick<SetPart, 'qtyNeeded' | 'qtyFound' | 'isSpare'>[]): SetProgress {
  let needed = 0
  let found = 0
  for (const p of parts) {
    if (p.isSpare) continue
    needed += p.qtyNeeded
    found += Math.min(p.qtyFound, p.qtyNeeded)
  }
  return { needed, found, pct: needed ? found / needed : 0 }
}
