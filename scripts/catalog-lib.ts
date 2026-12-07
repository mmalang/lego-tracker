/*
 * Turns Rebrickable's CSV downloads into the static catalogue the app reads
 * (layout in src/catalog/format.ts). No network here: see build-catalog.ts.
 */
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  CATALOG_FORMAT, CATALOG_VERSION, fileKey, partShard, shrinkImg,
  type CatalogMeta, type CategoryRow, type ColorRow, type MinifigFile, type MinifigRow,
  type PartLine, type PartRow, type SetFile, type SetRow, type ThemeRow,
} from '../src/catalog/format.ts'

/** The Rebrickable download files used, without the .csv.gz ending. */
export const CSV_TABLES = [
  'themes', 'colors', 'part_categories', 'parts', 'part_relationships',
  'sets', 'minifigs', 'inventories', 'inventory_parts', 'inventory_minifigs',
] as const
export type CsvTable = (typeof CSV_TABLES)[number]

/** BrickLink ids, which the CSV files don't have. Fetched from the API when a key is available. */
export interface BrickLinkIds {
  colors: Record<string, number[]>
  parts: Record<string, string[]>
}

/** Splits CSV text into rows. Handles quoted fields, doubled quotes and CRLF. */
export function* parseCsv(text: string): Generator<string[]> {
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.length > 1 || row[0] !== '') yield row
      row = []
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); yield row }
}

/** Rows as objects keyed by the header line, so column order changes don't matter. */
export function* readTable(text: string): Generator<Record<string, string>> {
  const rows = parseCsv(text)
  const head = rows.next()
  if (head.done) return
  const cols = head.value.map((c) => c.trim())
  for (const r of rows) {
    const o: Record<string, string> = {}
    cols.forEach((c, i) => (o[c] = r[i] ?? ''))
    yield o
  }
}

/** Rebrickable has written booleans as t/f, True/False and 1/0 over the years. */
export const truthy = (v: string) => /^(t|true|1)$/i.test(v.trim())
const num = (v: string) => Number(v) || 0
const optNum = (v: string) => (v.trim() === '' ? null : Number(v))

export interface BuildResult {
  meta: CatalogMeta
  files: number
}

/**
 * Builds the catalogue into outDir (emptied first).
 * `read(table)` returns the CSV text of one download.
 */
export function buildCatalog(read: (t: CsvTable) => string, outDir: string, bl: BrickLinkIds | null, builtAt = new Date()): BuildResult {
  rmSync(outDir, { recursive: true, force: true })
  let files = 0
  const write = (rel: string, data: unknown) => {
    const path = join(outDir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, JSON.stringify(data))
    files++
  }

  // Small lookup tables.
  const themes: ThemeRow[] = [...readTable(read('themes'))].map((r) => [num(r.id), r.name, optNum(r.parent_id)])
  write('themes.json', themes)

  const colors: ColorRow[] = [...readTable(read('colors'))].map((r) => [
    num(r.id), r.name, r.rgb, truthy(r.is_trans) ? 1 : 0, bl?.colors[r.id] ?? [],
  ])
  write('colors.json', colors)

  // Part details, with moulds/prints/alternates from the relationships table.
  const parts = new Map<string, { name: string; cat: number }>()
  for (const r of readTable(read('parts'))) parts.set(r.part_num, { name: r.name, cat: num(r.part_cat_id) })

  const printOf = new Map<string, string>()
  const alternates = new Map<string, Set<string>>()
  const moldParent = new Map<string, string>() // union-find over mould links
  const root = (p: string): string => {
    let r = p
    while (moldParent.has(r) && moldParent.get(r) !== r) r = moldParent.get(r)!
    return r
  }
  const link = (m: Map<string, Set<string>>, a: string, b: string) => {
    if (!m.has(a)) m.set(a, new Set())
    m.get(a)!.add(b)
  }
  for (const r of readTable(read('part_relationships'))) {
    const child = r.child_part_num, parent = r.parent_part_num
    if (r.rel_type === 'P') printOf.set(child, parent)
    else if (r.rel_type === 'A') { link(alternates, child, parent); link(alternates, parent, child) }
    else if (r.rel_type === 'M') {
      const a = root(child), b = root(parent)
      if (a !== b) moldParent.set(a, b)
      if (!moldParent.has(b)) moldParent.set(b, b)
    }
  }
  const moldGroups = new Map<string, string[]>()
  for (const p of moldParent.keys()) {
    const r = root(p)
    if (!moldGroups.has(r)) moldGroups.set(r, [])
    moldGroups.get(r)!.push(p)
  }

  const catCounts = new Map<number, number>()
  const shards = new Map<string, Record<string, PartRow>>()
  for (const [pn, p] of parts) {
    catCounts.set(p.cat, (catCounts.get(p.cat) ?? 0) + 1)
    const molds = moldParent.has(pn) ? moldGroups.get(root(pn))!.filter((x) => x !== pn).sort() : []
    const row: PartRow = [p.name, p.cat, printOf.get(pn) ?? '', molds, [...(alternates.get(pn) ?? [])].sort(), bl?.parts[pn] ?? []]
    const s = partShard(pn)
    if (!shards.has(s)) shards.set(s, {})
    shards.get(s)![pn] = row
  }
  for (const [s, rows] of shards) write(`parts/${s}.json`, rows)

  const categories: CategoryRow[] = [...readTable(read('part_categories'))].map((r) => [num(r.id), r.name, catCounts.get(num(r.id)) ?? 0])
  write('part_categories.json', categories)

  // Inventories: the lowest version of each set or minifig, like Rebrickable's API.
  const invOf = new Map<string, { id: string; version: number }>()
  for (const r of readTable(read('inventories'))) {
    const v = num(r.version), cur = invOf.get(r.set_num)
    if (!cur || v < cur.version) invOf.set(r.set_num, { id: r.id, version: v })
  }
  const wanted = new Set([...invOf.values()].map((v) => v.id))

  const lines = new Map<string, PartLine[]>()
  for (const r of readTable(read('inventory_parts'))) {
    if (!wanted.has(r.inventory_id)) continue
    if (!lines.has(r.inventory_id)) lines.set(r.inventory_id, [])
    lines.get(r.inventory_id)!.push([r.part_num, num(r.color_id), num(r.quantity), truthy(r.is_spare) ? 1 : 0, shrinkImg(r.img_url)])
  }

  const figInfo = new Map<string, { name: string; img: string | null }>()
  for (const r of readTable(read('minifigs'))) figInfo.set(r.fig_num, { name: r.name, img: shrinkImg(r.img_url) })

  const figsIn = new Map<string, MinifigRow[]>()
  const usedFigs = new Set<string>()
  for (const r of readTable(read('inventory_minifigs'))) {
    if (!wanted.has(r.inventory_id)) continue
    const f = figInfo.get(r.fig_num)
    if (!figsIn.has(r.inventory_id)) figsIn.set(r.inventory_id, [])
    figsIn.get(r.inventory_id)!.push([r.fig_num, f?.name ?? r.fig_num, num(r.quantity), f?.img ?? null])
    usedFigs.add(r.fig_num)
  }

  for (const fig of usedFigs) {
    const inv = invOf.get(fig)
    const file: MinifigFile = { parts: inv ? lines.get(inv.id) ?? [] : [] }
    write(`minifigs/${fileKey(fig)}.json`, file)
  }

  const index: SetRow[] = []
  for (const r of readTable(read('sets'))) {
    const row: SetRow = [r.set_num, r.name, num(r.year), num(r.theme_id), num(r.num_parts), shrinkImg(r.img_url)]
    index.push(row)
    const inv = invOf.get(r.set_num)
    const file: SetFile = {
      set: row,
      parts: inv ? lines.get(inv.id) ?? [] : [],
      minifigs: inv ? figsIn.get(inv.id) ?? [] : [],
    }
    write(`sets/${fileKey(r.set_num)}.json`, file)
  }
  write('sets-index.json', index)

  const meta: CatalogMeta = {
    format: CATALOG_FORMAT,
    version: CATALOG_VERSION,
    builtAt: builtAt.toISOString(),
    sets: index.length,
    parts: parts.size,
    brickLinkIds: bl !== null,
  }
  write('meta.json', meta)
  return { meta, files }
}

/** Reads a CSV saved by the downloader (plain text, already unzipped). */
export const fileReader = (dir: string) => (t: CsvTable) => readFileSync(join(dir, `${t}.csv`), 'utf8')
