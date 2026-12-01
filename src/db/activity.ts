import { db, type ActivityLog, type EntityType } from './schema'

/** Must be called inside a transaction that includes db.activity when part of a larger write. */
export async function logActivity(
  entityType: EntityType,
  entityId: string | number,
  action: string,
  opts: { setId?: string | null; before?: unknown; after?: unknown } = {},
): Promise<void> {
  const entry: ActivityLog = {
    timestamp: Date.now(),
    entityType,
    entityId: String(entityId),
    setId: opts.setId ?? null,
    action,
    before: summarise(opts.before),
    after: summarise(opts.after),
  }
  await db.activity.add(entry)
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
