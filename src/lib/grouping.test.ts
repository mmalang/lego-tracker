import { describe, expect, it } from 'vitest'
import { groupParts, suggestStatus } from './grouping'
import type { SetPart } from '../db/schema'
import { part } from '../db/fixtures'

let n = 0
const line = (partNum: string, colorId: number, colorName: string, needed: number, found: number, extra: Partial<SetPart> = {}): SetPart => ({
  ...part(partNum, colorId, needed, found), colorName, partName: `Part ${partNum}`, id: `p${n++}`, setId: 's', ...extra,
})
const cats = new Map([[11, 'Bricks'], [19, 'Tiles'], [58, 'Stickers']])
const base = { categoryNames: cats, showSpares: false, showStickers: false }

const parts = [
  line('3001', 4, 'Red', 4, 3),
  line('3001', 15, 'White', 8, 8),
  line('3001', 14, 'Yellow', 2, 0),
  line('3069b', 4, 'Red', 2, 2, { partCategoryId: 19 }),
  line('3004', 4, 'Red', 1, 0, { isSpare: true }),
  line('stk', 15, 'White', 1, 0, { partCategoryId: 58, isSticker: true }),
  line('973', 4, 'Red', 1, 0, { group: 'Minifig: Keeper', partCategoryId: 60 }),
]

describe('groupParts by shape', () => {
  const s = groupParts(parts, { ...base, mode: 'shape' })
  it('puts each shape on one card with a row per colour', () => {
    const bricks = s.find((x) => x.title === 'Bricks')!
    expect(bricks.cards).toHaveLength(1)
    expect(bricks.cards[0].lines.map((l) => l.colorName)).toEqual(['Red', 'Yellow', 'White']) // unfinished first
    expect([bricks.found, bricks.needed]).toEqual([11, 14])
  })
  it('orders unfinished sections first and minifigures last', () => {
    expect(s.map((x) => x.title)).toEqual(['Bricks', 'Tiles', 'Minifig: Keeper'])
  })
  it('hides spares and stickers unless asked', () => {
    expect(s.flatMap((x) => x.cards).some((c) => c.partNum === '3004' || c.partNum === 'stk')).toBe(false)
    const all = groupParts(parts, { ...base, mode: 'shape', showSpares: true, showStickers: true })
    expect(all.map((x) => x.title)).toContain('Stickers')
    expect(all.flatMap((x) => x.cards).some((c) => c.key === '3004:spare')).toBe(true)
  })
})

describe('groupParts by colour', () => {
  it('makes one section per colour with its swatch', () => {
    const s = groupParts(parts, { ...base, mode: 'colour' })
    const red = s.find((x) => x.title === 'Red')!
    expect(red.swatch).toBe('C91A09')
    expect(red.cards.map((c) => c.partNum).sort()).toEqual(['3001', '3069b', '973'])
  })
})

describe('suggestStatus', () => {
  it('suggests Complete only when everything is found', () => {
    expect(suggestStatus('Building', 10, 10)).toEqual({ to: 'Complete', why: 'All pieces found' })
    expect(suggestStatus('Building', 9, 10)).toBeNull()
    expect(suggestStatus('Complete', 10, 10)).toBeNull()
    expect(suggestStatus('Not started', 0, 0)).toBeNull()
  })
  it('suggests Complete (missing pieces) when everything still missing is on order', () => {
    expect(suggestStatus('Building', 8, 10, 2)?.to).toBe('Complete (missing pieces)')
    expect(suggestStatus('Building', 8, 10, 1)).toBeNull()
    expect(suggestStatus('Complete (missing pieces)', 8, 10, 2)).toBeNull()
  })
})
