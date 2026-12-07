import type { Transport } from '../rebrickable/client'
import type { Paged, RbColor, RbInventoryPart, RbPart, RbPartCategory, RbSet, RbSetMinifig, RbTheme } from '../rebrickable/types'
import {
  CATALOG_FORMAT, fileKey, growImg, partShard,
  type CatalogMeta, type CategoryRow, type ColorRow, type MinifigFile, type PartLine, type PartRow,
  type SetFile, type SetRow, type ThemeRow,
} from './format'

export interface CatalogTransportOptions {
  /** URL of the catalogue folder, ending in a slash. */
  base: string
  fetcher?: typeof fetch
  /**
   * Live Rebrickable, used only for what the catalogue doesn't have
   * (sets released since it was built). Present when the user saved a key.
   */
  live?: Transport
  /** Gap between live requests. Rebrickable allows about one a second. */
  liveIntervalMs?: number
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const paged = <T,>(results: T[], count = results.length): Paged<T> => ({ count, next: null, previous: null, results })
const notFound = () => json({ detail: 'Not found.' }, 404)

/**
 * A Transport that answers the Rebrickable API calls this app makes from the
 * static catalogue (see format.ts). The rest of the app can't tell the difference.
 */
export function catalogTransport(opts: CatalogTransportOptions): Transport {
  const get = opts.fetcher ?? ((u: string, i?: RequestInit) => fetch(u, i))
  const memo = new Map<string, Promise<unknown>>()

  /** A catalogue file, or null if it doesn't exist. Network failures are thrown. */
  const file = <T,>(rel: string): Promise<T | null> => {
    if (!memo.has(rel)) {
      const p = get(opts.base + rel).then(async (res) => {
        if (!res.ok) return null
        try { return (await res.json()) as T } catch { return null } // e.g. an HTML fallback page
      })
      p.catch(() => memo.delete(rel)) // try again next time after a network error
      memo.set(rel, p)
    }
    return memo.get(rel) as Promise<T | null>
  }

  let lastLive = Number.NEGATIVE_INFINITY
  let liveQueue: Promise<unknown> = Promise.resolve()
  const live = (url: string, init: RequestInit): Promise<Response> => {
    if (!opts.live) return Promise.resolve(notFound())
    const run = liveQueue.then(async () => {
      const wait = lastLive + (opts.liveIntervalMs ?? 1100) - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      try { return await opts.live!(url, init) } finally { lastLive = Date.now() }
    })
    liveQueue = run.catch(() => undefined)
    return run
  }

  const colors = async () => new Map(((await file<ColorRow[]>('colors.json')) ?? []).map((r) => [r[0], toColor(r)]))
  const setFile = (n: string) => file<SetFile>(`sets/${encodeURIComponent(fileKey(n))}.json`)

  async function partRows(nums: string[]): Promise<Map<string, PartRow>> {
    const shards = [...new Set(nums.map(partShard))]
    const loaded = await Promise.all(shards.map((s) => file<Record<string, PartRow>>(`parts/${s}.json`)))
    const out = new Map<string, PartRow>()
    for (const n of nums) {
      const row = loaded[shards.indexOf(partShard(n))]?.[n]
      if (row) out.set(n, row)
    }
    return out
  }

  async function inventory(lines: PartLine[]): Promise<RbInventoryPart[]> {
    const [cols, rows] = await Promise.all([colors(), partRows(lines.map((l) => l[0]))])
    return lines.map(([pn, colorId, qty, spare, img]) => {
      const row = rows.get(pn)
      return {
        part: { part_num: pn, name: row?.[0] ?? pn, part_cat_id: row?.[1] ?? 0, part_img_url: growImg(img), print_of: row?.[2] || null },
        color: cols.get(colorId) ?? { id: colorId, name: `Colour ${colorId}`, rgb: '999999', is_trans: false },
        quantity: qty,
        is_spare: spare === 1,
      }
    })
  }

  return async (url, init) => {
    const u = new URL(url)
    const path = u.pathname.replace(/^\/api\/v3/, '')
    let m: RegExpMatchArray | null

    if (path === '/lego/colors/') return json(paged([...(await colors()).values()]))

    if (path === '/lego/part_categories/') {
      const rows = (await file<CategoryRow[]>('part_categories.json')) ?? []
      return json(paged(rows.map(([id, name, part_count]): RbPartCategory => ({ id, name, part_count }))))
    }

    if ((m = path.match(/^\/lego\/themes\/(\d+)\/$/))) {
      const t = ((await file<ThemeRow[]>('themes.json')) ?? []).find((r) => r[0] === Number(m![1]))
      return t ? json({ id: t[0], name: t[1], parent_id: t[2] } satisfies RbTheme) : live(url, init)
    }

    if (path === '/lego/sets/') {
      const words = (u.searchParams.get('search') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const index = (await file<SetRow[]>('sets-index.json')) ?? []
      let hits = index.filter((r) => {
        const text = `${r[0]} ${r[1]}`.toLowerCase()
        return words.every((w) => text.includes(w))
      })
      if (!hits.length && opts.live) return live(url, init)
      if (u.searchParams.get('ordering') === '-year') hits = [...hits].sort((a, b) => b[2] - a[2])
      const size = Number(u.searchParams.get('page_size') ?? 100)
      return json(paged(hits.slice(0, size).map(toSet), hits.length))
    }

    if ((m = path.match(/^\/lego\/sets\/([^/]+)\/$/))) {
      const f = await setFile(decodeURIComponent(m[1]))
      return f ? json(toSet(f.set)) : live(url, init)
    }

    if ((m = path.match(/^\/lego\/sets\/([^/]+)\/parts\/$/))) {
      const f = await setFile(decodeURIComponent(m[1]))
      return f ? json(paged(await inventory(f.parts))) : live(url, init)
    }

    if ((m = path.match(/^\/lego\/sets\/([^/]+)\/minifigs\/$/))) {
      const f = await setFile(decodeURIComponent(m[1]))
      if (!f) return live(url, init)
      return json(paged(f.minifigs.map(([fig, name, quantity, img]): RbSetMinifig => ({ set_num: fig, set_name: name, quantity, set_img_url: growImg(img) }))))
    }

    if ((m = path.match(/^\/lego\/minifigs\/([^/]+)\/parts\/$/))) {
      const f = await file<MinifigFile>(`minifigs/${encodeURIComponent(fileKey(decodeURIComponent(m[1])))}.json`)
      return f ? json(paged(await inventory(f.parts))) : live(url, init)
    }

    if (path === '/lego/parts/') {
      const nums = (u.searchParams.get('part_nums') ?? '').split(',').filter(Boolean)
      const rows = await partRows(nums)
      const found = nums.filter((n) => rows.has(n)).map((n) => toPart(n, rows.get(n)!))
      const missing = nums.filter((n) => !rows.has(n))
      if (missing.length && opts.live) {
        const lu = new URL(url)
        lu.searchParams.set('part_nums', missing.join(','))
        const res = await live(lu.toString(), init)
        if (res.ok) found.push(...((await res.json()) as Paged<RbPart>).results)
      }
      return json(paged(found))
    }

    return live(url, init)
  }
}

function toSet([set_num, name, year, theme_id, num_parts, img]: SetRow): RbSet {
  return { set_num, name, year, theme_id, num_parts, set_img_url: growImg(img) }
}

function toColor([id, name, rgb, trans, bl]: ColorRow): RbColor {
  return { id, name, rgb, is_trans: trans === 1, external_ids: bl.length ? { BrickLink: { ext_ids: bl } } : {} }
}

function toPart(part_num: string, [name, cat, printOf, molds, alternates, bl]: PartRow): RbPart {
  return {
    part_num, name, part_cat_id: cat, part_img_url: null, print_of: printOf || null,
    molds, alternates, external_ids: bl.length ? { BrickLink: bl } : {},
  }
}

/** Reads catalogue/meta.json; null if there is no catalogue at that address. */
export async function readCatalogMeta(base: string, fetcher: typeof fetch = fetch): Promise<CatalogMeta | null> {
  const res = await fetcher(base + 'meta.json', { cache: 'no-cache' })
  if (!res.ok) return null
  try {
    const meta = (await res.json()) as CatalogMeta
    return meta?.format === CATALOG_FORMAT ? meta : null
  } catch {
    return null
  }
}
