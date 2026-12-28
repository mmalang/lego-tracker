import type { SetPart } from '../db/schema'

export type GroupMode = 'shape' | 'colour'

export interface PartCard {
  /** One shape (part number) with a row per colour, or one colour+part in colour mode. */
  key: string
  partNum: string
  partName: string
  imageUrl: string | null
  lines: SetPart[]
  found: number
  needed: number
}

export interface Section {
  key: string
  title: string
  swatch?: string // hex, colour mode only
  cards: PartCard[]
  found: number
  needed: number
}

export type PieceFilter = 'all' | 'missing' | 'found'

/**
 * Missing = at least one still to find (partly found counts as missing).
 * Found = every piece of that part and colour is found.
 */
export function matchesFilter(p: SetPart, filter: PieceFilter): boolean {
  if (filter === 'missing') return p.qtyFound < p.qtyNeeded
  if (filter === 'found') return p.qtyFound >= p.qtyNeeded
  return true
}

export interface GroupOptions {
  mode: GroupMode
  categoryNames: Map<number, string>
  showSpares: boolean
  showStickers: boolean
  filter?: PieceFilter
  /**
   * Line ids to show, taken when the filter was chosen. Used instead of `filter`
   * so a piece you've just marked found stays on the Missing list (ticked) until
   * you change the filter or reopen the set, instead of vanishing under your thumb.
   */
  keep?: ReadonlySet<string>
}

const MINIFIG_PREFIX = 'Minifig: '

/**
 * Builds checklist sections.
 * - Shape mode: one section per part category (Bricks, Plates…), one card per
 *   part with a row per colour. Minifigures get one section each at the end,
 *   because they're assembled as a figure.
 * - Colour mode: one section per colour, one card per part.
 * Sections and cards with something still to find come first; finished ones sink.
 */
export function groupParts(parts: SetPart[], o: GroupOptions): Section[] {
  const visible = parts.filter(
    (p) =>
      (o.showSpares || !p.isSpare) &&
      (o.showStickers || !p.isSticker) &&
      (o.keep ? o.keep.has(p.id) : matchesFilter(p, o.filter ?? 'all')),
  )
  const sections = new Map<string, Section>()
  const section = (key: string, title: string, swatch?: string) => {
    let s = sections.get(key)
    if (!s) sections.set(key, (s = { key, title, swatch, cards: [], found: 0, needed: 0 }))
    return s
  }

  for (const p of visible) {
    const isFig = p.group.startsWith(MINIFIG_PREFIX)
    let s: Section
    let cardKey: string
    if (o.mode === 'shape') {
      s = isFig
        ? section(`fig:${p.group}`, p.group)
        : section(`cat:${p.partCategoryId ?? 'none'}`, o.categoryNames.get(p.partCategoryId ?? -1) ?? 'Other parts')
      cardKey = `${p.partNum}${p.isSpare ? ':spare' : ''}`
    } else {
      s = section(`col:${p.colorId}`, p.colorName, p.colorRgb)
      cardKey = `${p.partNum}:${p.group}${p.isSpare ? ':spare' : ''}`
    }
    let card = s.cards.find((c) => c.key === cardKey)
    if (!card) s.cards.push((card = { key: cardKey, partNum: p.partNum, partName: p.partName, imageUrl: p.imageUrl, lines: [], found: 0, needed: 0 }))
    card.lines.push(p)
    if (!p.isSpare && !p.isSticker) {
      const f = Math.min(p.qtyFound, p.qtyNeeded)
      card.found += f
      card.needed += p.qtyNeeded
      s.found += f
      s.needed += p.qtyNeeded
    }
  }

  const done = (x: { found: number; needed: number }) => x.needed > 0 && x.found >= x.needed
  const out = [...sections.values()]
  for (const s of out) {
    s.cards.sort((a, b) => Number(done(a)) - Number(done(b)) || a.partName.localeCompare(b.partName))
    for (const c of s.cards) c.lines.sort((a, b) => Number(a.qtyFound >= a.qtyNeeded) - Number(b.qtyFound >= b.qtyNeeded) || a.colorName.localeCompare(b.colorName))
  }
  return out.sort(
    (a, b) =>
      Number(a.key.startsWith('fig:')) - Number(b.key.startsWith('fig:')) ||
      Number(done(a)) - Number(done(b)) ||
      b.needed - b.found - (a.needed - a.found) ||
      a.title.localeCompare(b.title),
  )
}

export type StatusSuggestion = { to: 'Complete' | 'Complete (missing pieces)'; why: string } | null

/**
 * The app only suggests status changes; it never changes status by itself.
 * `onOrder` = pieces of this set that are ordered or received but not yet installed.
 */
export function suggestStatus(status: string, found: number, needed: number, onOrder = 0): StatusSuggestion {
  if (needed > 0 && found >= needed && status !== 'Complete') return { to: 'Complete', why: 'All pieces found' }
  if (needed > 0 && found < needed && found + onOrder >= needed && status !== 'Complete (missing pieces)' && status !== 'Complete')
    return { to: 'Complete (missing pieces)', why: 'Everything not found is on order or marked missing' }
  return null
}

/** Where each section, card and line sat when the list was first shown. */
export interface FrozenOrder { sections: Map<string, number>; cards: Map<string, number>; lines: Map<string, number> }

export function freezeOrder(sections: Section[]): FrozenOrder {
  const o: FrozenOrder = { sections: new Map(), cards: new Map(), lines: new Map() }
  sections.forEach((s, i) => {
    o.sections.set(s.key, i)
    s.cards.forEach((c, j) => {
      o.cards.set(`${s.key}|${c.key}`, j)
      c.lines.forEach((l, k) => o.lines.set(`${s.key}|${c.key}|${l.id}`, k))
    })
  })
  return o
}

/**
 * Keeps sections, cards and lines where they were when the list was first
 * shown, so the piece you just tapped doesn't jump away. groupParts puts
 * finished parts last; that order only refreshes the next time the set opens.
 * Anything new goes after what was already there.
 */
export function applyOrder(sections: Section[], o: FrozenOrder): Section[] {
  const at = (m: Map<string, number>, k: string) => m.get(k) ?? Number.MAX_SAFE_INTEGER
  return [...sections]
    .map((s) => ({
      ...s,
      cards: [...s.cards]
        .map((c) => ({ ...c, lines: [...c.lines].sort((a, b) => at(o.lines, `${s.key}|${c.key}|${a.id}`) - at(o.lines, `${s.key}|${c.key}|${b.id}`)) }))
        .sort((a, b) => at(o.cards, `${s.key}|${a.key}`) - at(o.cards, `${s.key}|${b.key}`)),
    }))
    .sort((a, b) => at(o.sections, a.key) - at(o.sections, b.key))
}
