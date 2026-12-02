import type { LegoSet, SetPart } from '../db/schema'

/*
 * "Where does this piece go?" — all of it works on data already on the phone,
 * so it works offline. A "piece" is a part family: moulds, alternates and
 * prints of the same shape share one family key (set during import).
 */

export interface PieceColour {
  colorId: number
  name: string
  rgb: string
  imageUrl: string | null
  /** Still to find across all sets, for this piece in this colour. */
  remaining: number
}

export interface Piece {
  family: string
  partNums: string[]
  name: string
  imageUrl: string | null
  categoryId: number | null
  colours: PieceColour[]
  remaining: number
  setCount: number
}

/** Lines that count for finding pieces: not spares, not stickers, in sets that aren't deleted. */
export function countableLines(parts: SetPart[], sets: LegoSet[]): SetPart[] {
  const live = new Set(sets.filter((s) => s.deletedAt === null).map((s) => s.id))
  return parts.filter((p) => live.has(p.setId) && !p.isSpare && !p.isSticker)
}

/** Every distinct piece in the collection, with the colours it comes in. */
export function buildPieces(lines: SetPart[]): Map<string, Piece> {
  const out = new Map<string, Piece>()
  const setsByFamily = new Map<string, Set<string>>()
  const tally = new Map<string, { family: string; partNum: string; name: string; imageUrl: string | null; count: number }>()
  for (const p of lines) {
    let piece = out.get(p.family)
    if (!piece) {
      piece = { family: p.family, partNums: [], name: p.partName, imageUrl: p.imageUrl, categoryId: p.partCategoryId, colours: [], remaining: 0, setCount: 0 }
      out.set(p.family, piece)
      setsByFamily.set(p.family, new Set())
    }
    if (!piece.partNums.includes(p.partNum)) piece.partNums.push(p.partNum)
    const t = tally.get(`${p.family}|${p.partNum}`)
    if (t) t.count++
    else tally.set(`${p.family}|${p.partNum}`, { family: p.family, partNum: p.partNum, name: p.partName, imageUrl: p.imageUrl, count: 1 })
    const rem = Math.max(0, p.qtyNeeded - p.qtyFound)
    let c = piece.colours.find((x) => x.colorId === p.colorId)
    if (!c) piece.colours.push((c = { colorId: p.colorId, name: p.colorName, rgb: p.colorRgb, imageUrl: p.imageUrl, remaining: 0 }))
    c.remaining += rem
    piece.remaining += rem
    setsByFamily.get(p.family)!.add(p.setId)
  }
  // Name and picture: the version used most in the collection, preferring plain parts over printed ones.
  const best = new Map<string, { score: number; name: string; imageUrl: string | null }>()
  for (const t of tally.values()) {
    const score = t.count * 10 + (/pr\d/i.test(t.partNum) ? 0 : 1000) + (/old mould/i.test(t.name) ? 0 : 1)
    const cur = best.get(t.family)
    if (!cur || score > cur.score) best.set(t.family, { score, name: t.name, imageUrl: t.imageUrl })
  }
  for (const piece of out.values()) {
    const b = best.get(piece.family)
    if (b) { piece.name = b.name; piece.imageUrl = b.imageUrl ?? piece.imageUrl }
    piece.setCount = setsByFamily.get(piece.family)!.size
    piece.colours.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name))
  }
  return out
}

/** "2x4", "2 x 4" and "2 × 4" all mean the same thing. */
function normalise(s: string): string {
  return s.toLowerCase().replace(/×/g, 'x').replace(/(\d)\s*x\s*(\d)/g, '$1x$2').replace(/\s+/g, ' ').trim()
}

/**
 * Search by part number (any number in the family, prefix match) or by words
 * in the name ("2x4 brick", "slope 45"). Number matches rank first; then
 * pieces still needed; then name.
 */
export function searchPieces(pieces: Iterable<Piece>, query: string, limit = 40): Piece[] {
  const q = normalise(query)
  if (!q) return []
  const words = q.split(' ')
  const scored: { p: Piece; score: number }[] = []
  for (const p of pieces) {
    const nums = p.partNums.map((n) => n.toLowerCase())
    let score = -1
    if (nums.includes(q)) score = 3
    else if (nums.some((n) => n.startsWith(q))) score = 2
    else {
      const name = normalise(p.name)
      if (words.every((w) => name.includes(w))) score = 1
    }
    if (score >= 0) scored.push({ p, score })
  }
  return scored
    .sort((a, b) => b.score - a.score || Number(b.p.remaining > 0) - Number(a.p.remaining > 0) || a.p.name.localeCompare(b.p.name))
    .slice(0, limit)
    .map((x) => x.p)
}

export interface Match {
  line: SetPart
  set: LegoSet
  remaining: number
  /** 0 = on the table / building, 1 = sorting, 2 = everything else. */
  priority: number
  setPct: number
}

export function setPriority(s: Pick<LegoSet, 'status' | 'location'>): number {
  if (s.status === 'Building' || s.location === 'In progress (table)') return 0
  if (s.status === 'Sorting') return 1
  return 2
}

/**
 * Sets that use this piece in this colour. Order (agreed in the spec):
 * still needed first; then sets on the table / being built, then sorting,
 * then the rest; ties go to the set closest to complete.
 */
export function findMatches(
  lines: SetPart[],
  sets: LegoSet[],
  family: string,
  colorId: number,
  setProgress: Map<string, number>,
): Match[] {
  const byId = new Map(sets.map((s) => [s.id, s]))
  const out: Match[] = []
  for (const line of lines) {
    if (line.family !== family || line.colorId !== colorId) continue
    const set = byId.get(line.setId)
    if (!set) continue
    out.push({ line, set, remaining: Math.max(0, line.qtyNeeded - line.qtyFound), priority: setPriority(set), setPct: setProgress.get(set.id) ?? 0 })
  }
  return out.sort(
    (a, b) =>
      Number(b.remaining > 0) - Number(a.remaining > 0) ||
      a.priority - b.priority ||
      b.setPct - a.setPct ||
      a.set.name.localeCompare(b.set.name),
  )
}

/** Categories that appear in the collection, for the shape grid. */
export function categoriesInUse(pieces: Iterable<Piece>): { categoryId: number | null; pieces: number; remaining: number; imageUrl: string | null }[] {
  const m = new Map<number | null, { categoryId: number | null; pieces: number; remaining: number; imageUrl: string | null }>()
  for (const p of pieces) {
    let c = m.get(p.categoryId)
    if (!c) m.set(p.categoryId, (c = { categoryId: p.categoryId, pieces: 0, remaining: 0, imageUrl: null }))
    c.pieces++
    c.remaining += p.remaining
    if (!c.imageUrl && p.imageUrl) c.imageUrl = p.imageUrl
  }
  return [...m.values()].sort((a, b) => b.remaining - a.remaining || b.pieces - a.pieces)
}
