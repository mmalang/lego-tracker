/*
 * Downloads Rebrickable's public CSV files and builds the static catalogue.
 *
 *   node scripts/build-catalog.ts --out dist/catalog
 *
 * Options:
 *   --out <dir>    where to write the catalogue (default dist/catalog)
 *   --cache <dir>  where downloads are kept between runs (default .catalog-cache)
 *
 * If REBRICKABLE_API_KEY is set, BrickLink ids for colours and parts are
 * fetched from the API (about 70 requests, kept for 7 days in the cache
 * folder) so the BrickLink wanted-list export works. Without it the
 * catalogue still works; pieces just aren't matched to BrickLink numbers.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { parseArgs } from 'node:util'
import { buildCatalog, CSV_TABLES, fileReader, type BrickLinkIds } from './catalog-lib.ts'

const DOWNLOADS = 'https://cdn.rebrickable.com/media/downloads/'
const API = 'https://rebrickable.com/api/v3'
const DAY = 86_400_000

const { values } = parseArgs({
  options: { out: { type: 'string', default: 'dist/catalog' }, cache: { type: 'string', default: '.catalog-cache' } },
})
const outDir = values.out!
const cacheDir = values.cache!
const csvDir = join(cacheDir, 'csv')
mkdirSync(csvDir, { recursive: true })

const fresh = (path: string, maxAgeMs: number) => existsSync(path) && Date.now() - statSync(path).mtimeMs < maxAgeMs
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function downloadCsvs() {
  for (const t of CSV_TABLES) {
    const path = join(csvDir, `${t}.csv`)
    if (fresh(path, DAY / 2)) continue
    const res = await fetch(`${DOWNLOADS}${t}.csv.gz`)
    if (!res.ok) throw new Error(`Download of ${t}.csv.gz failed: HTTP ${res.status}`)
    const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8')
    writeFileSync(path, text)
    console.log(`downloaded ${t}.csv (${(text.length / 1e6).toFixed(1)} MB)`)
  }
}

/** Every page of an API list, about one request a second, backing off when throttled. */
async function apiAll<T>(key: string, path: string): Promise<T[]> {
  const out: T[] = []
  let url: string | null = `${API}${path}?page_size=1000`
  let wait = 1100
  while (url) {
    await sleep(wait)
    const res: Response = await fetch(url, { headers: { Authorization: `key ${key}`, Accept: 'application/json' } })
    if (res.status === 429) { wait = Math.min(wait * 2, 30_000); continue }
    if (!res.ok) throw new Error(`Rebrickable API ${path}: HTTP ${res.status}`)
    const page = (await res.json()) as { next: string | null; results: T[] }
    out.push(...page.results)
    url = page.next
  }
  return out
}

async function brickLinkIds(): Promise<BrickLinkIds | null> {
  const path = join(cacheDir, 'bricklink.json')
  if (fresh(path, 7 * DAY)) return JSON.parse(readFileSync(path, 'utf8')) as BrickLinkIds
  const key = process.env.REBRICKABLE_API_KEY?.trim()
  if (!key) {
    console.warn('REBRICKABLE_API_KEY not set: building without BrickLink ids.')
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as BrickLinkIds) : null
  }
  type C = { id: number; external_ids?: { BrickLink?: { ext_ids?: (number | null)[] } } }
  type P = { part_num: string; external_ids?: { BrickLink?: string[] } }
  const colors = await apiAll<C>(key, '/lego/colors/')
  const parts = await apiAll<P>(key, '/lego/parts/')
  const ids: BrickLinkIds = { colors: {}, parts: {} }
  for (const c of colors) {
    const bl = (c.external_ids?.BrickLink?.ext_ids ?? []).filter((x): x is number => typeof x === 'number')
    if (bl.length) ids.colors[c.id] = bl
  }
  for (const p of parts) {
    const bl = p.external_ids?.BrickLink ?? []
    if (bl.length) ids.parts[p.part_num] = bl.map(String)
  }
  writeFileSync(path, JSON.stringify(ids))
  console.log(`fetched BrickLink ids: ${Object.keys(ids.colors).length} colours, ${Object.keys(ids.parts).length} parts`)
  return ids
}

await downloadCsvs()
const bl = await brickLinkIds()
const { meta, files } = buildCatalog(fileReader(csvDir), outDir, bl)
console.log(`catalogue built in ${outDir}: ${meta.sets} sets, ${meta.parts} parts, ${files} files, BrickLink ids: ${meta.brickLinkIds}`)
