import { addSet, type NewPart, type NewSet } from '../db/sets'
import { db } from '../db/schema'
import { RebrickableError, type RebrickableClient } from './client'
import type { Paged, RbColor, RbInventoryPart, RbPart, RbPartCategory, RbSet, RbSetMinifig, RbTheme } from './types'

export interface SetDefaults {
  owner?: string
  location: NewSet['location']
  subLocation?: string
  status?: NewSet['status']
}

/** Result of resolving what the user typed ("10294", "10294-1", "ocean liner"). */
export type Resolution =
  | { kind: 'found'; set: RbSet }
  /** `total` can exceed options.length for keyword searches (only the first page is fetched). */
  | { kind: 'choose'; options: RbSet[]; total: number; byKeyword: boolean }
  | { kind: 'not-found' }

/** Number of keyword results fetched: one request, newest first. */
export const KEYWORD_PAGE_SIZE = 25

/** "10294", "10294-1", "6020a", "75192-2": anything without spaces that contains a digit. */
export function looksLikeSetNumber(input: string): boolean {
  const q = input.trim()
  return /^[0-9a-z]+(-\d+)?$/i.test(q) && /\d/.test(q)
}

/**
 * Finds what the user typed:
 * - "10294-1" is fetched directly.
 * - "10294" lists every version (10294-1, 10294-2…). One → use it; several → let the user pick.
 * - Words ("fire station", "titanic") use Rebrickable's search, which matches set names
 *   and numbers; the newest 25 matches are offered to pick from.
 * - A number that matches no set falls back to a keyword search.
 */
export async function resolveSetNumber(client: RebrickableClient, input: string): Promise<Resolution> {
  const raw = input.trim().replace(/\s+/g, ' ')
  if (!raw) return { kind: 'not-found' }
  if (!looksLikeSetNumber(raw)) return keywordSearch(client, raw)

  const q = raw.toLowerCase()
  if (/-\d+$/.test(q)) {
    try {
      return { kind: 'found', set: await client.get<RbSet>(`/lego/sets/${encodeURIComponent(q)}/`) }
    } catch (e) {
      if (e instanceof RebrickableError && e.status === 404) return { kind: 'not-found' }
      throw e
    }
  }
  const results = await client.getAll<RbSet>('/lego/sets/', { search: q })
  const versions = results.filter((s) => s.set_num.toLowerCase().startsWith(`${q}-`))
  if (versions.length === 1) return { kind: 'found', set: versions[0] }
  if (versions.length > 1)
    return {
      kind: 'choose', byKeyword: false, total: versions.length,
      options: versions.sort((a, b) => a.set_num.localeCompare(b.set_num, undefined, { numeric: true })),
    }
  // Search can miss; try the common "-1" form directly before giving up.
  const direct = await resolveSetNumber(client, `${q}-1`)
  if (direct.kind !== 'not-found') return direct
  // Maybe it's part of a name or a number written differently.
  return results.length ? { kind: 'choose', byKeyword: true, total: results.length, options: results.slice(0, KEYWORD_PAGE_SIZE) } : direct
}

async function keywordSearch(client: RebrickableClient, words: string): Promise<Resolution> {
  const page = await client.get<Paged<RbSet>>('/lego/sets/', { search: words, page_size: KEYWORD_PAGE_SIZE, ordering: '-year' })
  if (page.count === 0) return { kind: 'not-found' }
  if (page.count === 1) return { kind: 'found', set: page.results[0] }
  return { kind: 'choose', byKeyword: true, total: page.count, options: page.results }
}

/** Colours and part categories: fetched once, then served from the cache. */
export async function loadCatalog(client: RebrickableClient) {
  const [colors, categories] = await Promise.all([
    client.getAll<RbColor>('/lego/colors/'),
    client.getAll<RbPartCategory>('/lego/part_categories/'),
  ])
  return { colors: new Map(colors.map((c) => [c.id, c])), categories: new Map(categories.map((c) => [c.id, c])) }
}

export function brickLinkColorId(c: RbColor | undefined): number | null {
  const ids = c?.external_ids?.BrickLink?.ext_ids
  const first = Array.isArray(ids) ? ids.find((x) => typeof x === 'number') : undefined
  return first ?? null
}

export function brickLinkPartId(p: RbPart): string | null {
  const ids = p.external_ids?.BrickLink
  return Array.isArray(ids) && ids.length ? String(ids[0]) : null
}

/**
 * Groups moulds, alternates and prints of the same piece under one key, so
 * Find Piece matches all of them. Prints belong to the part they're printed on;
 * moulds of one part share the alphabetically-first number.
 */
export function familyKeys(details: Map<string, RbPart>, partNums: string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of partNums) {
    const base = details.get(n)?.print_of || n
    const molds = details.get(base)?.molds ?? []
    out.set(n, [base, ...molds].sort()[0])
  }
  return out
}

const partCacheKey = (n: string) => `rb-part:${n}`

/**
 * Part details (moulds, prints, BrickLink ids), cached per part number. Sets
 * share most of their parts, so after the first few sets almost nothing new
 * has to be downloaded.
 */
async function partDetails(client: RebrickableClient, partNums: string[]): Promise<Map<string, RbPart>> {
  const out = new Map<string, RbPart>()
  const unique = [...new Set(partNums)]
  const cached = await db.apiCache.bulkGet(unique.map(partCacheKey))
  cached.forEach((row, i) => row && out.set(unique[i], row.data as RbPart))
  const missing = unique.filter((n) => !out.has(n))
  for (let i = 0; i < missing.length; i += 100) {
    const batch = missing.slice(i, i + 100)
    const parts = await client.getAll<RbPart>('/lego/parts/', { part_nums: batch.join(','), inc_part_details: 1 })
    const now = Date.now()
    await db.apiCache.bulkPut(parts.map((p) => ({ url: partCacheKey(p.part_num), fetchedAt: now, data: p })))
    for (const p of parts) out.set(p.part_num, p)
  }
  // Printed parts point at a base part we may not have fetched yet.
  const bases = [...out.values()].map((p) => p.print_of).filter((b): b is string => !!b && !out.has(b))
  if (bases.length) for (const [k, v] of await partDetails(client, bases)) out.set(k, v)
  return out
}

export interface ImportPreview {
  set: NewSet
  parts: NewPart[]
  /** Lines that have no BrickLink equivalent: flagged in the wanted-list export. */
  unmappedForBrickLink: number
}

/** Downloads a set's details and full inventory (including minifig parts) and shapes it for the database. */
export async function fetchSetForImport(
  client: RebrickableClient,
  rbSet: RbSet,
  defaults: SetDefaults,
  source: NewSet['source'] = 'rebrickable',
): Promise<ImportPreview> {
  const { colors, categories } = await loadCatalog(client)
  const stickerCats = new Set([...categories.values()].filter((c) => /sticker/i.test(c.name)).map((c) => c.id))

  const [theme, mainParts, minifigs] = await Promise.all([
    client.get<RbTheme>(`/lego/themes/${rbSet.theme_id}/`).catch(() => null),
    client.getAll<RbInventoryPart>(`/lego/sets/${encodeURIComponent(rbSet.set_num)}/parts/`, { inc_minifig_parts: 0 }),
    client.getAll<RbSetMinifig>(`/lego/sets/${encodeURIComponent(rbSet.set_num)}/minifigs/`),
  ])

  const lines: { inv: RbInventoryPart; group: string; multiplier: number }[] = mainParts.map((inv) => ({ inv, group: 'set', multiplier: 1 }))
  for (const fig of minifigs) {
    const figParts = await client.getAll<RbInventoryPart>(`/lego/minifigs/${encodeURIComponent(fig.set_num)}/parts/`)
    const label = `Minifig: ${fig.set_name}`
    for (const inv of figParts) lines.push({ inv, group: label, multiplier: fig.quantity })
  }

  const details = await partDetails(client, lines.map((l) => l.inv.part.part_num))
  const families = familyKeys(details, lines.map((l) => l.inv.part.part_num))

  let unmapped = 0
  const parts: NewPart[] = lines.map(({ inv, group, multiplier }) => {
    const color = colors.get(inv.color.id) ?? inv.color
    const blPartId = brickLinkPartId(details.get(inv.part.part_num) ?? inv.part)
    const blColorId = brickLinkColorId(color)
    if (!inv.is_spare && (blPartId === null || blColorId === null)) unmapped++
    return {
      partNum: inv.part.part_num,
      colorId: inv.color.id,
      colorName: color.name,
      colorRgb: color.rgb,
      partName: inv.part.name,
      partCategoryId: inv.part.part_cat_id,
      imageUrl: inv.part.part_img_url,
      qtyNeeded: inv.quantity * multiplier,
      qtyFound: 0,
      isSpare: inv.is_spare,
      isSticker: stickerCats.has(inv.part.part_cat_id),
      group,
      family: families.get(inv.part.part_num) ?? inv.part.part_num,
      blPartId,
      blColorId,
    }
  })

  return {
    set: {
      setNum: rbSet.set_num,
      name: rbSet.name,
      theme: theme?.name ?? '',
      year: rbSet.year,
      imageUrl: rbSet.set_img_url,
      numParts: rbSet.num_parts,
      owner: defaults.owner ?? '',
      status: defaults.status ?? 'Not started',
      location: defaults.location,
      subLocation: defaults.subLocation ?? '',
      notes: '',
      source,
    },
    parts,
    unmappedForBrickLink: unmapped,
  }
}

export async function importSet(
  client: RebrickableClient,
  rbSet: RbSet,
  defaults: SetDefaults,
  source: NewSet['source'] = 'rebrickable',
): Promise<string> {
  const preview = await fetchSetForImport(client, rbSet, defaults, source)
  return addSet(preview.set, preview.parts)
}
