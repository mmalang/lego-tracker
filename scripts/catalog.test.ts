import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCatalog, parseCsv, type BrickLinkIds, type CsvTable } from './catalog-lib.ts'
import { catalogTransport, readCatalogMeta } from '../src/catalog/transport'
import { partShard, type SetFile } from '../src/catalog/format'
import { RebrickableClient, type Transport } from '../src/rebrickable/client'
import { fetchSetForImport, resolveSetNumber } from '../src/rebrickable/importer'
import { db } from '../src/db/schema'

/* Small CSVs in Rebrickable's current download format. */
const CSV: Record<CsvTable, string> = {
  themes: 'id,name,parent_id\n1,Creator Expert,\n2,"Icons, Modular",1\n',
  colors: 'id,name,rgb,is_trans,num_parts,num_sets,y1,y2\n0,Black,05131D,False,1,1,1950,2026\n4,Red,C91A09,False,1,1,1950,2026\n47,Trans-Clear,FCFCFC,True,1,1,1950,2026\n',
  part_categories: 'id,name\n11,Bricks\n58,Stickers\n',
  parts: [
    'part_num,name,part_cat_id,part_material',
    '3001,Brick 2 x 4,11,Plastic',
    '3001pr0001,"Brick 2 x 4 with ""Ocean Liner"" Print",11,Plastic',
    '3001old,Brick 2 x 4 (old mould),11,Plastic',
    '3003,Brick 2 x 2,11,Plastic',
    '10294stk01,Sticker Sheet for Set 10294-1,58,Plastic',
    '973pr0001,Torso with Captain Print,11,Plastic',
  ].join('\n'),
  part_relationships: 'rel_type,child_part_num,parent_part_num\nP,3001pr0001,3001\nM,3001old,3001\nA,3003,3001\n',
  sets: [
    'set_num,name,year,theme_id,num_parts,img_url',
    '10294-1,Titanic,2021,2,9090,https://cdn.rebrickable.com/media/sets/10294-1.jpg',
    '10294-2,"Titanic, Tall Box",2022,2,9090,',
    '75192-1,Millennium Falcon,2017,1,7541,https://cdn.rebrickable.com/media/sets/75192-1.jpg',
  ].join('\n'),
  minifigs: 'fig_num,name,num_parts,img_url\nfig-000001,Ship Captain,4,https://cdn.rebrickable.com/media/sets/fig-000001.jpg\n',
  inventories: 'id,version,set_num\n100,2,10294-1\n101,1,10294-1\n200,1,fig-000001\n300,1,10294-2\n',
  inventory_parts: [
    'inventory_id,part_num,color_id,quantity,is_spare,img_url',
    '100,3003,0,99,False,', // version 2: ignored
    '101,3001,4,12,False,https://cdn.rebrickable.com/media/parts/elements/300121.jpg',
    '101,3001pr0001,0,1,False,',
    '101,3001old,4,2,True,',
    '101,10294stk01,47,1,False,',
    '200,973pr0001,0,1,False,',
    '300,3003,4,5,f,',
  ].join('\n'),
  inventory_minifigs: 'inventory_id,fig_num,quantity\n101,fig-000001,2\n',
}

const BL: BrickLinkIds = { colors: { 4: [5], 0: [11] }, parts: { '3001': ['3001'], '3001old': ['3001'] } }

let dir: string
const fetcher = (async (url: string) => {
  const path = join(dir, decodeURIComponent(url.replace('https://app.test/catalog/', '')))
  return existsSync(path) ? new Response(readFileSync(path, 'utf8')) : new Response('<html>not found</html>', { status: 404 })
}) as typeof fetch
const base = 'https://app.test/catalog/'
const client = (live?: Transport) =>
  new RebrickableClient({ transport: catalogTransport({ base, fetcher, live, liveIntervalMs: 0 }), apiKey: 'k', minIntervalMs: 0, sleep: () => Promise.resolve() })

beforeAll(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'catalog-')), 'catalog')
  buildCatalog((t) => CSV[t], dir, BL, new Date('2026-12-06T00:00:00Z'))
})
beforeEach(async () => {
  await db.apiCache.clear()
})

describe('CSV parsing', () => {
  it('handles quoted commas, doubled quotes and CRLF', () => {
    expect([...parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')]).toEqual([['a', 'b, c', 'say "hi"'], ['1', '2', '3']])
  })
})

describe('buildCatalog', () => {
  it('writes the catalogue details', async () => {
    const meta = await readCatalogMeta(base, fetcher)
    expect(meta).toMatchObject({ format: 'rebuild-catalog', sets: 3, parts: 6, brickLinkIds: true, builtAt: '2026-12-06T00:00:00.000Z' })
  })

  it('uses the lowest inventory version and shrinks image addresses', () => {
    const f = JSON.parse(readFileSync(join(dir, 'sets/10294-1.json'), 'utf8')) as SetFile
    expect(f.parts.map((p) => p[0])).toEqual(['3001', '3001pr0001', '3001old', '10294stk01'])
    expect(f.parts[0]).toEqual(['3001', 4, 12, 0, 'parts/elements/300121.jpg'])
    expect(f.minifigs).toEqual([['fig-000001', 'Ship Captain', 2, 'sets/fig-000001.jpg']])
  })

  it('puts each part in its shard with moulds, prints and alternates', () => {
    const shard = JSON.parse(readFileSync(join(dir, `parts/${partShard('3001')}.json`), 'utf8'))
    expect(shard['3001']).toEqual(['Brick 2 x 4', 11, '', ['3001old'], ['3003'], ['3001']])
  })

  it('is not mistaken for a catalogue when the address serves something else', async () => {
    const html = (async () => new Response('<!doctype html>')) as unknown as typeof fetch
    expect(await readCatalogMeta(base, html)).toBeNull()
  })
})

describe('the app reading the catalogue', () => {
  it('finds a set by number, offering each version', async () => {
    const r = await resolveSetNumber(client(), '10294')
    expect(r.kind).toBe('choose')
    if (r.kind === 'choose') expect(r.options.map((s) => s.set_num)).toEqual(['10294-1', '10294-2'])
    const one = await resolveSetNumber(client(), '75192')
    expect(one).toMatchObject({ kind: 'found', set: { name: 'Millennium Falcon', set_img_url: 'https://cdn.rebrickable.com/media/sets/75192-1.jpg' } })
  })

  it('finds sets by name, newest first', async () => {
    const r = await resolveSetNumber(client(), 'titanic')
    expect(r.kind === 'choose' && r.options.map((s) => s.set_num)).toEqual(['10294-2', '10294-1'])
  })

  it('imports a full inventory with minifig parts, families, stickers and BrickLink ids', async () => {
    const r = await resolveSetNumber(client(), '10294-1')
    if (r.kind !== 'found') throw new Error('not found')
    const { set, parts, unmappedForBrickLink } = await fetchSetForImport(client(), r.set, { location: 'Storage' })
    expect(set).toMatchObject({ setNum: '10294-1', name: 'Titanic', theme: 'Icons, Modular', year: 2021 })

    const by = (n: string) => parts.find((p) => p.partNum === n)!
    expect(by('3001')).toMatchObject({ colorName: 'Red', qtyNeeded: 12, blPartId: '3001', blColorId: 5, family: '3001', imageUrl: 'https://cdn.rebrickable.com/media/parts/elements/300121.jpg' })
    expect(by('3001pr0001')).toMatchObject({ partName: 'Brick 2 x 4 with "Ocean Liner" Print', family: '3001' })
    expect(by('3001old')).toMatchObject({ isSpare: true, family: '3001' })
    expect(by('10294stk01')).toMatchObject({ isSticker: true, colorName: 'Trans-Clear' })
    expect(by('973pr0001')).toMatchObject({ group: 'Minifig: Ship Captain', qtyNeeded: 2 })
    // No BrickLink part id: the printed brick, the sticker and the torso.
    expect(unmappedForBrickLink).toBe(3)
  })

  it('says not found for a set the catalogue lacks, without a key', async () => {
    expect(await resolveSetNumber(client(), '99999-1')).toEqual({ kind: 'not-found' })
  })

  it('asks live Rebrickable only for what the catalogue lacks, when a key is saved', async () => {
    const live = vi.fn<Transport>(async (url) => {
      if (url.includes('/lego/sets/99999-1/')) return new Response(JSON.stringify({ set_num: '99999-1', name: 'Brand New', year: 2027, theme_id: 1, num_parts: 1, set_img_url: null }))
      return new Response('{"detail":"Not found."}', { status: 404 })
    })
    const r = await resolveSetNumber(client(live), '99999-1')
    expect(r).toMatchObject({ kind: 'found', set: { name: 'Brand New' } })
    await resolveSetNumber(client(live), '75192-1')
    expect(live.mock.calls.map(([u]) => new URL(u).pathname)).toEqual(['/api/v3/lego/sets/99999-1/'])
  })
})
