import { db, type Extra } from './schema'
import { logCountChange } from './activity'

export const extraId = (partNum: string, colorId: number) => `${partNum}:${colorId}`

/** Adds (or removes, with a negative delta) loose pieces that belong to none of the sets. */
export async function adjustExtra(
  piece: Omit<Extra, 'id' | 'qty' | 'updatedAt'>,
  delta: number,
): Promise<number> {
  const id = extraId(piece.partNum, piece.colorId)
  return db.transaction('rw', db.extras, db.history, async () => {
    const cur = await db.extras.get(id)
    const next = Math.max(0, (cur?.qty ?? 0) + delta)
    const applied = next - (cur?.qty ?? 0)
    if (applied === 0) return 0
    if (next === 0) await db.extras.delete(id)
    else await db.extras.put({ ...piece, id, qty: next, updatedAt: Date.now() })
    await logCountChange(`extra:${id}`, 'extra', id, null, `${piece.partName}, ${piece.colorName} to Extras`, applied, next)
    return applied
  })
}

export async function extraCount(partNum: string, colorId: number): Promise<number> {
  return (await db.extras.get(extraId(partNum, colorId)))?.qty ?? 0
}
