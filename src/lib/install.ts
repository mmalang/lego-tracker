import type { LegoSet, MissingPiece, SetPart } from '../db/schema'
import { setPriority } from './findPiece'

/*
 * Plans where received pieces go. Pieces arrive per order line (tied to the set
 * they were ordered for), but the user decides which sets they go into:
 * any set that needs the same piece (family) in the same colour is a target.
 */

export interface InstallTarget {
  line: SetPart
  set: LegoSet
  /** Still missing in this set (needed − found). */
  room: number
  /** Suggested / chosen number to put in. */
  qty: number
  /** True for the set(s) the pieces were ordered for. */
  orderedFor: boolean
}

export interface InstallGroup {
  key: string // family:colorId
  family: string
  colorId: number
  partName: string
  colorName: string
  colorRgb: string
  imageUrl: string | null
  rows: MissingPiece[]
  received: number
  targets: InstallTarget[]
  /** received − Σ target.qty; goes to Extras. */
  leftover: number
}

export function planInstall(
  rows: MissingPiece[],
  lines: SetPart[],
  sets: LegoSet[],
  setProgress: Map<string, number>,
): InstallGroup[] {
  const lineById = new Map(lines.map((l) => [l.id, l]))
  const live = new Map(sets.filter((s) => s.deletedAt === null).map((s) => [s.id, s]))
  const groups = new Map<string, InstallGroup>()

  for (const r of rows) {
    const l = lineById.get(r.setPartId)
    if (!l) continue
    const key = `${l.family}:${l.colorId}`
    let g = groups.get(key)
    if (!g) {
      groups.set(key, (g = { key, family: l.family, colorId: l.colorId, partName: l.partName, colorName: l.colorName, colorRgb: l.colorRgb, imageUrl: l.imageUrl, rows: [], received: 0, targets: [], leftover: 0 }))
    }
    g.rows.push(r)
    g.received += r.qty
  }

  for (const g of groups.values()) {
    const orderedFor = new Set(g.rows.map((r) => r.setPartId))
    const targets: InstallTarget[] = []
    for (const l of lines) {
      if (l.family !== g.family || l.colorId !== g.colorId || l.isSpare || l.isSticker) continue
      const set = live.get(l.setId)
      if (!set) continue
      const room = Math.max(0, l.qtyNeeded - l.qtyFound)
      if (room === 0 && !orderedFor.has(l.id)) continue
      targets.push({ line: l, set, room, qty: 0, orderedFor: orderedFor.has(l.id) })
    }
    // Ordered-for sets first, then the usual best-match order.
    targets.sort(
      (a, b) =>
        Number(b.orderedFor) - Number(a.orderedFor) ||
        setPriority(a.set) - setPriority(b.set) ||
        (setProgress.get(b.set.id) ?? 0) - (setProgress.get(a.set.id) ?? 0) ||
        a.set.name.localeCompare(b.set.name),
    )
    let left = g.received
    for (const t of targets) {
      t.qty = Math.min(t.room, left)
      left -= t.qty
    }
    g.targets = targets
    g.leftover = left
  }
  return [...groups.values()]
}

/** Changes one target's quantity, keeping the total within what was received. */
export function setTargetQty(g: InstallGroup, lineId: string, qty: number): InstallGroup {
  const others = g.targets.filter((t) => t.line.id !== lineId).reduce((n, t) => n + t.qty, 0)
  const targets = g.targets.map((t) => (t.line.id === lineId ? { ...t, qty: Math.max(0, Math.min(qty, t.room, g.received - others)) } : t))
  return { ...g, targets, leftover: g.received - targets.reduce((n, t) => n + t.qty, 0) }
}
