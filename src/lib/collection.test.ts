import { describe, expect, it } from 'vitest'
import { countBy, EMPTY_FILTER, filterSets, type SetRow } from './collection'
import { sampleSet } from '../db/fixtures'

const row = (name: string, setNum: string, extra: Partial<SetRow>, pct: number, updatedAt: number): SetRow => ({
  ...sampleSet, id: setNum, name, setNum, createdAt: 0, updatedAt, deletedAt: null,
  progress: { needed: 100, found: pct * 100, pct }, ...extra,
})
const rows = [
  row('Fire Station', '60320-1', { status: 'Building', location: 'In progress (table)', theme: 'City' }, 0.5, 3),
  row('Titanic', '10294-1', { status: 'Complete', location: 'Display', theme: 'Icons' }, 1, 1),
  row('Treehouse', '21318-1', { status: 'Sorting', location: 'Storage', theme: 'Ideas' }, 0.1, 2),
]

describe('filterSets', () => {
  it('searches names and numbers with all words', () => {
    expect(filterSets(rows, { ...EMPTY_FILTER, query: 'fire' }).map((r) => r.name)).toEqual(['Fire Station'])
    expect(filterSets(rows, { ...EMPTY_FILTER, query: '10294' }).map((r) => r.name)).toEqual(['Titanic'])
    expect(filterSets(rows, { ...EMPTY_FILTER, query: 'fire titanic' })).toHaveLength(0)
    expect(filterSets(rows, { ...EMPTY_FILTER, query: 'bin 3' }).map((r) => r.name).sort()).toEqual(['Fire Station', 'Titanic', 'Treehouse']) // fixture sub-location is "Bin 3"
  })
  it('filters by status, location and theme', () => {
    expect(filterSets(rows, { ...EMPTY_FILTER, location: 'Display' }).map((r) => r.name)).toEqual(['Titanic'])
    expect(filterSets(rows, { ...EMPTY_FILTER, status: 'Sorting', theme: 'Ideas' }).map((r) => r.name)).toEqual(['Treehouse'])
  })
  it('sorts by recent, name and progress', () => {
    expect(filterSets(rows, EMPTY_FILTER).map((r) => r.name)).toEqual(['Fire Station', 'Treehouse', 'Titanic'])
    expect(filterSets(rows, { ...EMPTY_FILTER, sort: 'name' }).map((r) => r.name)).toEqual(['Fire Station', 'Titanic', 'Treehouse'])
    expect(filterSets(rows, { ...EMPTY_FILTER, sort: 'progress' }).map((r) => r.name)).toEqual(['Titanic', 'Fire Station', 'Treehouse'])
  })
  it('counts values for chips', () => {
    expect(countBy(rows, 'location')).toEqual([['Display', 1], ['In progress (table)', 1], ['Storage', 1]])
  })
})
