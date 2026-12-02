/*
 * Made-up sample data that imitates Rebrickable's API, so the app can be
 * tried (and tested) before an API key is set up. Set numbers 90001–90006
 * and their names are invented. Part numbers are common generic brick
 * numbers and colour ids follow Rebrickable's scheme, but quantities and
 * BrickLink ids here are illustrative only.
 */
import type { Transport } from './client'
import type { Paged, RbColor, RbInventoryPart, RbPart, RbPartCategory, RbSet, RbSetMinifig, RbTheme } from './types'

const color = (id: number, name: string, rgb: string, bl: number | null): RbColor => ({
  id, name, rgb, is_trans: false,
  external_ids: bl === null ? {} : { BrickLink: { ext_ids: [bl], ext_descrs: [[name]] } },
})

export const SAMPLE_COLORS: RbColor[] = [
  color(0, 'Black', '05131D', 11),
  color(1, 'Blue', '0055BF', 7),
  color(2, 'Green', '237841', 6),
  color(4, 'Red', 'C91A09', 5),
  color(14, 'Yellow', 'F2CD37', 3),
  color(15, 'White', 'FFFFFF', 1),
  color(19, 'Tan', 'E4CD9E', 2),
  color(71, 'Light Bluish Gray', 'A0A5A9', 86),
  color(72, 'Dark Bluish Gray', '6C6E68', 85),
  color(78, 'Light Nougat', 'F6D7B3', 90),
  color(9999, 'Sample Glitter Teal', '3FB6A8', null), // no BrickLink match, on purpose
]

export const SAMPLE_CATEGORIES: RbPartCategory[] = [
  { id: 11, name: 'Bricks', part_count: 0 },
  { id: 14, name: 'Plates', part_count: 0 },
  { id: 3, name: 'Bricks Sloped', part_count: 0 },
  { id: 19, name: 'Tiles', part_count: 0 },
  { id: 58, name: 'Stickers', part_count: 0 },
  { id: 59, name: 'Minifig Heads', part_count: 0 },
  { id: 60, name: 'Minifig Upper Body', part_count: 0 },
  { id: 61, name: 'Minifig Lower Body', part_count: 0 },
]

const P = (part_num: string, name: string, cat: number, extra: Partial<RbPart> = {}): RbPart => ({
  part_num, name, part_cat_id: cat, part_img_url: null, print_of: null,
  external_ids: { BrickLink: [part_num.replace(/b$/, '')] }, ...extra,
})

export const SAMPLE_PARTS: Record<string, RbPart> = {
  '3001': P('3001', 'Brick 2 x 4', 11),
  '3003': P('3003', 'Brick 2 x 2', 11),
  '3004': P('3004', 'Brick 1 x 2', 11),
  '3010': P('3010', 'Brick 1 x 4', 11),
  '3020': P('3020', 'Plate 2 x 4', 14),
  '3023': P('3023', 'Plate 1 x 2', 14),
  '3039': P('3039', 'Slope 45° 2 x 2', 3),
  '3040': P('3040', 'Slope 45° 2 x 1', 3),
  // Two moulds of the same tile, plus a printed version of the newer one.
  '3069': P('3069', 'Tile 1 x 2 (old mould)', 19, { molds: ['3069b'] }),
  '3069b': P('3069b', 'Tile 1 x 2', 19, { molds: ['3069'], external_ids: { BrickLink: ['3069b'] } }),
  '3069bpr0001': P('3069bpr0001', 'Tile 1 x 2 with Sample Print', 19, { print_of: '3069b', external_ids: {} }),
  '3068b': P('3068b', 'Tile 2 x 2', 19, { external_ids: { BrickLink: ['3068b'] } }),
  'sample-stk01': P('sample-stk01', 'Sticker Sheet for Set 90001', 58, { external_ids: {} }),
  '3626c': P('3626c', 'Minifig Head', 59),
  '973': P('973', 'Torso Plain', 60),
  '970c00': P('970c00', 'Hips and Legs', 61),
}

const line = (partNum: string, colorId: number, quantity: number, is_spare = false): RbInventoryPart => ({
  part: SAMPLE_PARTS[partNum],
  color: SAMPLE_COLORS.find((c) => c.id === colorId)!,
  quantity,
  is_spare,
})

interface SampleSet {
  set: RbSet
  parts: RbInventoryPart[]
  minifigs: RbSetMinifig[]
}

const set = (set_num: string, name: string, year: number, theme_id: number, parts: RbInventoryPart[], minifigs: RbSetMinifig[] = []): SampleSet => ({
  set: {
    set_num, name, year, theme_id, set_img_url: null,
    num_parts: parts.filter((p) => !p.is_spare).reduce((n, p) => n + p.quantity, 0),
  },
  parts,
  minifigs,
})

export const SAMPLE_THEMES: RbTheme[] = [
  { id: 9001, parent_id: null, name: 'Sample Town' },
  { id: 9002, parent_id: null, name: 'Sample Castle' },
]

export const SAMPLE_MINIFIG_PARTS: Record<string, RbInventoryPart[]> = {
  'fig-sample-1': [line('3626c', 14, 1), line('973', 4, 1), line('970c00', 1, 1)],
}

export const SAMPLE_SETS: SampleSet[] = [
  set('90001-1', 'Harbour Lighthouse', 2023, 9001, [
    line('3001', 4, 4), line('3001', 15, 8), line('3001', 14, 2),
    line('3004', 15, 5), line('3004', 4, 6), line('3039', 4, 4),
    line('3069b', 4, 2), line('3069bpr0001', 15, 1), line('3020', 72, 2),
    line('3023', 9999, 2), line('sample-stk01', 15, 1),
    line('3004', 4, 1, true), line('3023', 15, 2, true),
  ], [{ set_num: 'fig-sample-1', set_name: 'Lighthouse Keeper', quantity: 1, set_img_url: null }]),
  set('90002-1', 'Castle Gatehouse', 2022, 9002, [
    line('3001', 71, 10), line('3010', 71, 8), line('3003', 72, 6),
    line('3040', 72, 4), line('3069', 4, 2), line('3068b', 19, 4),
  ]),
  set('90003-1', 'Treehouse', 2021, 9001, [
    line('3001', 19, 6), line('3003', 2, 4), line('3023', 2, 8), line('3069b', 19, 4),
  ]),
  set('90004-1', 'Fire Station', 2020, 9001, [
    line('3001', 4, 6), line('3004', 0, 6), line('3020', 15, 4), line('3039', 0, 4),
  ]),
  set('90005-1', 'Market Stall', 2024, 9001, [line('3001', 1, 2), line('3069b', 14, 3)]),
  // Two versions of the same number, to exercise the version pick list.
  set('90006-1', 'Garden Shed', 2019, 9001, [line('3001', 2, 4), line('3004', 19, 6)]),
  set('90006-2', 'Garden Shed (re-release)', 2023, 9001, [line('3001', 2, 4), line('3004', 19, 8)]),
]

const paged = <T,>(results: T[]): Paged<T> => ({ count: results.length, next: null, previous: null, results })
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** A Transport that answers like Rebrickable, from the sample data above. */
export const sampleTransport: Transport = async (url) => {
  const u = new URL(url)
  const path = u.pathname.replace(/^\/api\/v3/, '')
  let m: RegExpMatchArray | null

  if (path === '/lego/colors/') return json(paged(SAMPLE_COLORS))
  if (path === '/lego/part_categories/') return json(paged(SAMPLE_CATEGORIES))
  if ((m = path.match(/^\/lego\/themes\/(\d+)\/$/))) {
    const t = SAMPLE_THEMES.find((x) => x.id === Number(m![1]))
    return t ? json(t) : json({ detail: 'Not found.' }, 404)
  }
  if (path === '/lego/sets/') {
    const q = (u.searchParams.get('search') ?? '').toLowerCase()
    const words = q.split(/\s+/).filter(Boolean)
    let hits = SAMPLE_SETS.map((s) => s.set).filter((s) => words.every((w) => s.set_num.includes(w) || s.name.toLowerCase().includes(w)))
    if (u.searchParams.get('ordering') === '-year') hits = [...hits].sort((a, b) => b.year - a.year)
    const size = Number(u.searchParams.get('page_size') ?? 100)
    return json({ count: hits.length, next: null, previous: null, results: hits.slice(0, size) })
  }
  if ((m = path.match(/^\/lego\/sets\/([^/]+)\/$/))) {
    const s = SAMPLE_SETS.find((x) => x.set.set_num === m![1])
    return s ? json(s.set) : json({ detail: 'Not found.' }, 404)
  }
  if ((m = path.match(/^\/lego\/sets\/([^/]+)\/parts\/$/))) {
    const s = SAMPLE_SETS.find((x) => x.set.set_num === m![1])
    return s ? json(paged(s.parts)) : json({ detail: 'Not found.' }, 404)
  }
  if ((m = path.match(/^\/lego\/sets\/([^/]+)\/minifigs\/$/))) {
    const s = SAMPLE_SETS.find((x) => x.set.set_num === m![1])
    return s ? json(paged(s.minifigs)) : json({ detail: 'Not found.' }, 404)
  }
  if ((m = path.match(/^\/lego\/minifigs\/([^/]+)\/parts\/$/))) {
    const parts = SAMPLE_MINIFIG_PARTS[m[1]]
    return parts ? json(paged(parts)) : json({ detail: 'Not found.' }, 404)
  }
  if (path === '/lego/parts/') {
    const nums = (u.searchParams.get('part_nums') ?? '').split(',').filter(Boolean)
    return json(paged(nums.map((n) => SAMPLE_PARTS[n]).filter(Boolean)))
  }
  return json({ detail: 'Not found.' }, 404)
}
