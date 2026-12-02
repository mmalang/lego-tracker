import type { LegoSet } from '../db/schema'
import type { SetProgress } from '../db/sets'

export type SortKey = 'recent' | 'name' | 'progress'

export interface CollectionFilter {
  query: string
  status: string | null
  location: string | null
  theme: string | null
  sort: SortKey
}

export const EMPTY_FILTER: CollectionFilter = { query: '', status: null, location: null, theme: null, sort: 'recent' }

export type SetRow = LegoSet & { progress: SetProgress }

/** Search (name or number), filters and sort for the Sets list. Pure, so it's easy to test. */
export function filterSets(rows: SetRow[], f: CollectionFilter): SetRow[] {
  const words = f.query.toLowerCase().split(/\s+/).filter(Boolean)
  const out = rows.filter(
    (s) =>
      words.every((w) => s.name.toLowerCase().includes(w) || s.setNum.toLowerCase().includes(w) || s.subLocation.toLowerCase().includes(w)) &&
      (!f.status || s.status === f.status) &&
      (!f.location || s.location === f.location) &&
      (!f.theme || s.theme === f.theme),
  )
  const byName = (a: SetRow, b: SetRow) => a.name.localeCompare(b.name)
  switch (f.sort) {
    case 'name': return out.sort(byName)
    case 'progress': return out.sort((a, b) => b.progress.pct - a.progress.pct || byName(a, b))
    default: return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }
}

/** Counts per value, for filter chips ("Building 4"). */
export function countBy<K extends keyof LegoSet>(rows: LegoSet[], key: K): [string, number][] {
  const m = new Map<string, number>()
  for (const r of rows) {
    const v = String(r[key] ?? '')
    if (v) m.set(v, (m.get(v) ?? 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
