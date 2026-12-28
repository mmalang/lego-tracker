import { db, type LegoSet, type MissingPiece, type Order, type SetPart, type Vendor } from './schema'
import { adjustFound } from './sets'
import { adjustExtra } from './extras'
import { logActivity } from './activity'
import { newId } from './id'

/*
 * Missing pieces are always computed: shortfall = needed − found for each
 * inventory line. MissingPiece rows only record replacement orders, each with
 * a quantity, so one shortfall can be split across orders. A line's pieces are:
 *   Needed   = shortfall − (Ordered + Received)
 *   Ordered  = sum of order lines still in transit
 *   Received = sum of order lines delivered but not yet put in the set
 * Installing adds the pieces to the set's found count, which shrinks the shortfall.
 */

export interface MissingLine {
  line: SetPart
  set: LegoSet
  shortfall: number
  needed: number
  ordered: number
  received: number
  /** On order or received beyond what's still missing (e.g. found in the pile after ordering). */
  overOrdered: number
  /** Of the shortfall, how many she marked missing (broken, lost): certain to need replacing. */
  markedMissing: number
  rows: MissingPiece[]
}

export function computeMissing(parts: SetPart[], sets: LegoSet[], rows: MissingPiece[]): MissingLine[] {
  const live = new Map(sets.filter((s) => s.deletedAt === null).map((s) => [s.id, s]))
  const byLine = new Map<string, MissingPiece[]>()
  for (const r of rows) if (r.status === 'Ordered' || r.status === 'Received') (byLine.get(r.setPartId) ?? byLine.set(r.setPartId, []).get(r.setPartId)!).push(r)

  const out: MissingLine[] = []
  for (const line of parts) {
    const set = live.get(line.setId)
    if (!set || line.isSpare || line.isSticker) continue
    const shortfall = Math.max(0, line.qtyNeeded - line.qtyFound)
    const open = byLine.get(line.id) ?? []
    const ordered = open.filter((r) => r.status === 'Ordered').reduce((n, r) => n + r.qty, 0)
    const received = open.filter((r) => r.status === 'Received').reduce((n, r) => n + r.qty, 0)
    if (shortfall === 0 && open.length === 0) continue
    out.push({
      line, set, shortfall,
      needed: Math.max(0, shortfall - ordered - received),
      ordered, received,
      overOrdered: Math.max(0, ordered + received - shortfall),
      markedMissing: Math.min(line.qtyMissing ?? 0, shortfall),
      rows: open,
    })
  }
  return out
}

export interface MissingTotals { needed: number; ordered: number; received: number }

export function totals(lines: MissingLine[]): MissingTotals {
  return lines.reduce((t, l) => ({ needed: t.needed + l.needed, ordered: t.ordered + l.ordered, received: t.received + l.received }), { needed: 0, ordered: 0, received: 0 })
}

/** Pieces of one part+colour across sets, for the "By part" view. */
export interface PartGroup {
  key: string
  partName: string
  partNum: string
  colorName: string
  colorRgb: string
  imageUrl: string | null
  lines: MissingLine[]
  needed: number
  ordered: number
  received: number
}

export function groupByPart(lines: MissingLine[]): PartGroup[] {
  const m = new Map<string, PartGroup>()
  for (const l of lines) {
    const key = `${l.line.family}:${l.line.colorId}`
    let g = m.get(key)
    if (!g) m.set(key, (g = { key, partName: l.line.partName, partNum: l.line.partNum, colorName: l.line.colorName, colorRgb: l.line.colorRgb, imageUrl: l.line.imageUrl, lines: [], needed: 0, ordered: 0, received: 0 }))
    g.lines.push(l)
    g.needed += l.needed
    g.ordered += l.ordered
    g.received += l.received
  }
  return [...m.values()].sort((a, b) => b.needed - a.needed || a.partName.localeCompare(b.partName))
}

export interface OrderDetails {
  vendor: Vendor
  orderRef: string
  datePlaced: number
  cost: number | null
}

/**
 * Records an order covering the given lines. Each entry orders `qty` pieces
 * (default: everything still Needed on that line). Returns the new order id.
 */
export async function markOrdered(items: { setPartId: string; qty: number }[], details: OrderDetails): Promise<string> {
  const orderId = newId()
  const now = Date.now()
  await db.transaction('rw', db.orders, db.missing, db.parts, db.history, async () => {
    const order: Order = { id: orderId, ...details, status: 'Placed' }
    await db.orders.add(order)
    let pieces = 0
    for (const it of items) {
      if (it.qty <= 0) continue
      const line = await db.parts.get(it.setPartId)
      if (!line) continue
      await db.missing.add({ id: newId(), setPartId: line.id, setId: line.setId, qty: it.qty, status: 'Ordered', orderId, notes: '', updatedAt: now, receivedAt: null, installedAt: null })
      await logActivity('missingPiece', line.id, `Ordered ${it.qty} ${line.partName}, ${line.colorName}`, { setId: line.setId, after: `${details.vendor}${details.orderRef ? ` ${details.orderRef}` : ''}` })
      pieces += it.qty
    }
    await logActivity('order', orderId, `Placed order: ${pieces} pieces`, { after: `${details.vendor}${details.orderRef ? ` ${details.orderRef}` : ''}` })
  })
  return orderId
}

/** Undo for markOrdered. */
export async function cancelOrder(orderId: string): Promise<void> {
  await db.transaction('rw', db.orders, db.missing, db.history, async () => {
    await db.missing.where('orderId').equals(orderId).delete()
    await db.orders.delete(orderId)
    await logActivity('order', orderId, 'Cancelled order')
  })
}

export async function markReceived(rowIds: string[]): Promise<string[]> {
  const changed: string[] = []
  const now = Date.now()
  await db.transaction('rw', db.missing, db.orders, db.parts, db.history, async () => {
    for (const id of rowIds) {
      const r = await db.missing.get(id)
      if (!r || r.status !== 'Ordered') continue
      await db.missing.update(id, { status: 'Received', receivedAt: now, updatedAt: now })
      const line = await db.parts.get(r.setPartId)
      await logActivity('missingPiece', r.setPartId, `Received ${r.qty} ${line?.partName ?? ''}, ${line?.colorName ?? ''}`, { setId: r.setId })
      changed.push(id)
      if (r.orderId) await refreshOrderStatus(r.orderId)
    }
  })
  return changed
}

/** Undo for markReceived. */
export async function unmarkReceived(rowIds: string[]): Promise<void> {
  await db.transaction('rw', db.missing, db.orders, async () => {
    for (const id of rowIds) {
      const r = await db.missing.get(id)
      if (!r || r.status !== 'Received') continue
      await db.missing.update(id, { status: 'Ordered', receivedAt: null, updatedAt: Date.now() })
      if (r.orderId) await refreshOrderStatus(r.orderId)
    }
  })
}

/**
 * Puts received pieces into their sets: adds them to the found count.
 * Returns what was applied, so it can be undone.
 */
export async function markInstalled(rowIds: string[]): Promise<{ rowId: string; setPartId: string; applied: number }[]> {
  const done: { rowId: string; setPartId: string; applied: number }[] = []
  for (const id of rowIds) {
    const r = await db.missing.get(id)
    if (!r || (r.status !== 'Received' && r.status !== 'Ordered')) continue
    const applied = await adjustFound(r.setPartId, r.qty)
    await db.missing.update(id, { status: 'Installed', installedAt: Date.now(), receivedAt: r.receivedAt ?? Date.now(), updatedAt: Date.now() })
    if (r.orderId) await refreshOrderStatus(r.orderId)
    done.push({ rowId: id, setPartId: r.setPartId, applied })
  }
  return done
}

/** Undo for markInstalled. */
export async function unmarkInstalled(done: { rowId: string; setPartId: string; applied: number }[]): Promise<void> {
  for (const d of [...done].reverse()) {
    if (d.applied) await adjustFound(d.setPartId, -d.applied)
    await db.missing.update(d.rowId, { status: 'Received', installedAt: null, updatedAt: Date.now() })
  }
}

/** Removes one order line (e.g. the piece turned up in the pile after all). */
export async function cancelLine(rowId: string): Promise<MissingPiece | undefined> {
  const r = await db.missing.get(rowId)
  if (!r) return undefined
  await db.transaction('rw', db.missing, db.orders, db.history, async () => {
    await db.missing.delete(rowId)
    await logActivity('missingPiece', r.setPartId, `Cancelled ${r.qty} on order`, { setId: r.setId })
    if (r.orderId) await refreshOrderStatus(r.orderId)
  })
  return r
}

export async function restoreLine(r: MissingPiece): Promise<void> {
  await db.missing.put(r)
  if (r.orderId) await refreshOrderStatus(r.orderId)
}

async function refreshOrderStatus(orderId: string): Promise<void> {
  const rows = await db.missing.where('orderId').equals(orderId).toArray()
  const allIn = rows.length > 0 && rows.every((r) => r.status === 'Received' || r.status === 'Installed')
  await db.orders.update(orderId, { status: allIn ? 'Received' : 'Placed' })
}

export interface InstallPlanInput {
  rowIds: string[]
  allocations: { setPartId: string; qty: number }[]
  extras: { qty: number; family: string; colorId: number; partName: string; colorName: string; imageUrl: string | null } | null
}

export interface InstallResult {
  rows: { rowId: string; prevStatus: MissingPiece['status']; prevReceivedAt: number | null | undefined }[]
  found: { setPartId: string; applied: number; setName: string }[]
  extras: { family: string; colorId: number; partName: string; colorName: string; applied: number } | null
}

/**
 * Puts received pieces where the user chose: into one or more sets (adds to
 * their found count) and the rest into Extras. The order lines become Installed.
 */
export async function installInto(input: InstallPlanInput): Promise<InstallResult> {
  const result: InstallResult = { rows: [], found: [], extras: null }
  const now = Date.now()
  for (const id of input.rowIds) {
    const r = await db.missing.get(id)
    if (!r || (r.status !== 'Received' && r.status !== 'Ordered')) continue
    result.rows.push({ rowId: id, prevStatus: r.status, prevReceivedAt: r.receivedAt })
    await db.missing.update(id, { status: 'Installed', installedAt: now, receivedAt: r.receivedAt ?? now, updatedAt: now })
    if (r.orderId) await refreshOrderStatus(r.orderId)
  }
  for (const a of input.allocations) {
    if (a.qty <= 0) continue
    const applied = await adjustFound(a.setPartId, a.qty)
    const line = await db.parts.get(a.setPartId)
    const set = line ? await db.sets.get(line.setId) : undefined
    result.found.push({ setPartId: a.setPartId, applied, setName: set?.name ?? '' })
  }
  if (input.extras && input.extras.qty > 0) {
    const e = input.extras
    const applied = await adjustExtra({ partNum: e.family, colorId: e.colorId, partName: e.partName, colorName: e.colorName, imageUrl: e.imageUrl }, e.qty)
    result.extras = { family: e.family, colorId: e.colorId, partName: e.partName, colorName: e.colorName, applied }
  }
  return result
}

/** Undo for installInto. */
export async function undoInstall(res: InstallResult): Promise<void> {
  for (const f of [...res.found].reverse()) if (f.applied) await adjustFound(f.setPartId, -f.applied)
  if (res.extras?.applied) {
    const e = res.extras
    await adjustExtra({ partNum: e.family, colorId: e.colorId, partName: e.partName, colorName: e.colorName, imageUrl: null }, -e.applied)
  }
  for (const r of res.rows) {
    await db.missing.update(r.rowId, { status: r.prevStatus, installedAt: null, receivedAt: r.prevReceivedAt ?? null, updatedAt: Date.now() })
    const row = await db.missing.get(r.rowId)
    if (row?.orderId) await refreshOrderStatus(row.orderId)
  }
}
