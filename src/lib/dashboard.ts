import type { ActivityLog, LegoSet, MissingPiece, Order, SetPart } from '../db/schema'
import { SET_LOCATIONS, SET_STATUSES } from '../db/schema'
import { progressOf } from '../db/sets'
import { computeMissing, totals } from '../db/missing'

export interface Dashboard {
  sets: number
  piecesFound: number
  piecesNeeded: number
  pctRebuilt: number
  completeSets: number
  completeThisMonth: number
  byStatus: { status: string; count: number }[]
  missing: { needed: number; ordered: number; received: number; total: number }
  openOrders: { count: number; pieces: number }
  extras: number
  byLocation: { location: string; count: number; subLocations: { name: string; count: number }[] }[]
}

/** True if a history entry records a set's status changing to Complete. */
function becameComplete(h: ActivityLog): boolean {
  if (h.entityType !== 'set' || !h.after) return false
  try {
    return (JSON.parse(h.after) as { status?: string }).status === 'Complete'
  } catch {
    return false
  }
}

export function buildDashboard(
  allSets: LegoSet[],
  parts: SetPart[],
  rows: MissingPiece[],
  orders: Order[],
  history: ActivityLog[],
  extrasQty: number,
  now = new Date(),
): Dashboard {
  const sets = allSets.filter((s) => s.deletedAt === null)
  const live = new Set(sets.map((s) => s.id))
  const liveParts = parts.filter((p) => live.has(p.setId))
  const prog = progressOf(liveParts)

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const completeIds = new Set(sets.filter((s) => s.status === 'Complete').map((s) => s.id))
  const thisMonth = new Set(history.filter((h) => h.timestamp >= monthStart && h.setId && completeIds.has(h.setId) && becameComplete(h)).map((h) => h.setId!))

  const m = totals(computeMissing(liveParts, sets, rows))
  const openOrderIds = new Set(orders.filter((o) => o.status === 'Placed').map((o) => o.id))
  const inTransit = rows.filter((r) => r.status === 'Ordered' && r.orderId && openOrderIds.has(r.orderId) && live.has(r.setId))

  const byLocation = SET_LOCATIONS.map((location) => {
    const here = sets.filter((s) => s.location === location)
    const subs = new Map<string, number>()
    for (const s of here) if (s.subLocation) subs.set(s.subLocation, (subs.get(s.subLocation) ?? 0) + 1)
    return {
      location,
      count: here.length,
      subLocations: [...subs].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    }
  })

  return {
    sets: sets.length,
    piecesFound: prog.found,
    piecesNeeded: prog.needed,
    pctRebuilt: prog.pct,
    completeSets: completeIds.size,
    completeThisMonth: thisMonth.size,
    byStatus: SET_STATUSES.map((status) => ({ status, count: sets.filter((s) => s.status === status).length })),
    missing: { ...m, total: m.needed + m.ordered + m.received },
    openOrders: { count: new Set(inTransit.map((r) => r.orderId)).size, pieces: inTransit.reduce((n, r) => n + r.qty, 0) },
    extras: extrasQty,
    byLocation,
  }
}
