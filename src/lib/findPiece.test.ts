import { describe, expect, it } from 'vitest'
import { buildPieces, categoriesInUse, countableLines, findMatches, searchPieces, setPriority } from './findPiece'
import type { LegoSet, SetPart } from '../db/schema'
import { part, sampleSet } from '../db/fixtures'

const set = (id: string, name: string, extra: Partial<LegoSet> = {}): LegoSet => ({
  ...sampleSet, id, name, setNum: `${id}-1`, status: 'Not started', location: 'Storage', createdAt: 0, updatedAt: 0, deletedAt: null, ...extra,
})
let n = 0
const line = (setId: string, partNum: string, colorId: number, needed: number, found: number, extra: Partial<SetPart> = {}): SetPart => ({
  ...part(partNum, colorId, needed, found), id: `l${n++}`, setId, partName: extra.partName ?? 'Brick 2 x 4', ...extra,
})

const sets = [
  set('a', 'Castle', { status: 'Sorting' }),
  set('b', 'Fire Station', { status: 'Building' }),
  set('c', 'Treehouse'),
  set('d', 'Ship', { location: 'In progress (table)' }),
  set('x', 'Deleted', { deletedAt: 1 }),
]
const parts = [
  line('a', '3001', 4, 4, 1),
  line('b', '3001', 4, 2, 0),
  line('c', '3001', 4, 3, 3),
  line('d', '3001', 4, 6, 1),
  line('x', '3001', 4, 9, 0),
  line('a', '3001', 15, 2, 0, { colorName: 'White', colorRgb: 'FFFFFF' }),
  line('a', '3069b', 4, 2, 0, { partName: 'Tile 1 x 2', family: '3069', partCategoryId: 19 }),
  line('b', '3069bpr0001', 4, 1, 0, { partName: 'Tile 1 x 2 with Print', family: '3069', partCategoryId: 19 }),
  line('c', '3004', 4, 1, 0, { partName: 'Brick 1 x 2', isSpare: true }),
  line('c', 'stk', 15, 1, 0, { partName: 'Sticker Sheet', isSticker: true, partCategoryId: 58 }),
]
const lines = countableLines(parts, sets)
const pieces = buildPieces(lines)

describe('countableLines', () => {
  it('drops spares, stickers and deleted sets', () => {
    expect(lines.some((l) => l.isSpare || l.isSticker || l.setId === 'x')).toBe(false)
  })
})

describe('buildPieces', () => {
  it('groups moulds and prints into one piece, named after the plain part', () => {
    const tile = pieces.get('3069')!
    expect(tile.partNums.sort()).toEqual(['3069b', '3069bpr0001'])
    expect(tile.name).toBe('Tile 1 x 2')
    expect(tile.remaining).toBe(3)
  })
  it('names a piece after its most-used plain version, not an old mould or a print', () => {
    const ps = buildPieces([
      line('a', '3069', 4, 1, 0, { partName: 'Tile 1 x 2 (old mould)', family: '3069' }),
      line('a', '3069b', 4, 1, 0, { partName: 'Tile 1 x 2', family: '3069' }),
      line('b', '3069b', 15, 1, 0, { partName: 'Tile 1 x 2', family: '3069' }),
      line('b', '3069bpr1', 15, 1, 0, { partName: 'Tile 1 x 2 with Print', family: '3069' }),
    ])
    expect(ps.get('3069')!.name).toBe('Tile 1 x 2')
  })
  it('lists colours, most needed first', () => {
    const b = pieces.get('3001')!
    expect(b.colours.map((c) => [c.name, c.remaining])).toEqual([['Red', 10], ['White', 2]])
    expect(b.setCount).toBe(4)
  })
})

describe('searchPieces', () => {
  it('finds by exact number, number prefix, and any number in the family', () => {
    expect(searchPieces(pieces.values(), '3001')[0].family).toBe('3001')
    expect(searchPieces(pieces.values(), '3069bpr')[0].family).toBe('3069')
  })
  it('finds by name words, treating 2x4, 2 x 4 and 2 × 4 alike', () => {
    for (const q of ['2x4 brick', 'brick 2 x 4', 'BRICK 2 × 4']) expect(searchPieces(pieces.values(), q).map((p) => p.family)).toEqual(['3001'])
    expect(searchPieces(pieces.values(), 'tile')[0].family).toBe('3069')
    expect(searchPieces(pieces.values(), 'nothing like this')).toEqual([])
  })
})

describe('findMatches', () => {
  const progress = new Map([['a', 0.2], ['b', 0.5], ['c', 1], ['d', 0.9]])
  it('orders: still needed, then table/building, then sorting, then rest; ties by closest to done', () => {
    const m = findMatches(lines, sets, '3001', 4, progress)
    expect(m.map((x) => [x.set.name, x.remaining])).toEqual([
      ['Ship', 5], // on the table, 90% done
      ['Fire Station', 2], // building, 50% done
      ['Castle', 3], // sorting
      ['Treehouse', 0], // complete for this piece: last
    ])
  })
  it('only matches the chosen colour, and never deleted sets', () => {
    const m = findMatches(lines, sets, '3001', 15, progress)
    expect(m.map((x) => x.set.name)).toEqual(['Castle'])
  })
  it('matches a printed variant through its family', () => {
    expect(findMatches(lines, sets, '3069', 4, progress).map((x) => x.line.partNum).sort()).toEqual(['3069b', '3069bpr0001'])
  })
})

describe('setPriority and categories', () => {
  it('ranks table/building, sorting, others', () => {
    expect([setPriority({ status: 'Building', location: 'Storage' }), setPriority({ status: 'Not started', location: 'In progress (table)' }), setPriority({ status: 'Sorting', location: 'Storage' }), setPriority({ status: 'Complete', location: 'Display' })]).toEqual([0, 0, 1, 2])
  })
  it('lists categories in use, most needed first', () => {
    expect(categoriesInUse(pieces.values()).map((c) => c.categoryId)).toEqual([11, 19])
  })
})
