import { db, type ActivityLog, type EntityType } from './schema'
import { newId } from './id'

/** Changes with the same merge key within this window become one history entry. */
export const MERGE_WINDOW_MS = 2 * 60 * 1000

/** Call inside a transaction that includes db.history when part of a larger write. */
export async function logActivity(
  entityType: EntityType,
  entityId: string,
  action: string,
  opts: { setId?: string | null; before?: unknown; after?: unknown } = {},
): Promise<void> {
  await db.history.add({
    id: newId(),
    timestamp: Date.now(),
    entityType,
    entityId,
    setId: opts.setId ?? null,
    action,
    before: summarise(opts.before),
    after: summarise(opts.after),
    mergeKey: null,
    delta: null,
  })
}

/**
 * Logs a count change, merging it into the previous entry for the same key if
 * that entry is recent. Tapping +1 five times gives one "+5" entry; tapping +1
 * then undo cancels out and removes the entry.
 */
export async function logCountChange(
  mergeKey: string,
  entityType: EntityType,
  entityId: string,
  setId: string | null,
  label: string, // e.g. "Brick 2 × 4, Red"
  delta: number,
  after: number,
  now = Date.now(),
): Promise<void> {
  const prev = await db.history.where('mergeKey').equals(mergeKey).reverse().sortBy('timestamp').then((r) => r[0])
  if (prev && now - prev.timestamp <= MERGE_WINDOW_MS && prev.delta !== null) {
    const total = prev.delta + delta
    if (total === 0) {
      await db.history.delete(prev.id)
      return
    }
    await db.history.update(prev.id, {
      timestamp: now,
      delta: total,
      action: countAction(total, label),
      after: String(after),
    })
    return
  }
  const entry: ActivityLog = {
    id: newId(),
    timestamp: now,
    entityType,
    entityId,
    setId,
    action: countAction(delta, label),
    before: String(after - delta),
    after: String(after),
    mergeKey,
    delta,
  }
  await db.history.add(entry)
}

function countAction(delta: number, label: string): string {
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)} ${label}`
}

function summarise(v: unknown): string | null {
  if (v === undefined || v === null) return null
  return typeof v === 'string' ? v : JSON.stringify(v)
}

/** Fields that changed between two objects, for compact before/after summaries. */
export function diff<T extends object>(before: T, after: Partial<T>): { before: Partial<T>; after: Partial<T> } | null {
  const b: Partial<T> = {}
  const a: Partial<T> = {}
  let changed = false
  for (const k of Object.keys(after) as (keyof T)[]) {
    if (k === 'updatedAt') continue
    if (before[k] !== after[k]) {
      b[k] = before[k]
      a[k] = after[k] as T[keyof T]
      changed = true
    }
  }
  return changed ? { before: b, after: a } : null
}
