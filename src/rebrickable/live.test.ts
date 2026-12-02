/**
 * Optional check against the real Rebrickable API. Skipped unless LIVE=1.
 * Run with: LIVE=1 RB_KEY=... NODE_USE_ENV_PROXY=1 npx vitest run src/rebrickable/live.test.ts
 * Requests are paced at about 1/second, as Rebrickable requires.
 */
import { describe, expect, it } from 'vitest'
import { RebrickableClient } from './client'
import { fetchSetForImport, resolveSetNumber } from './importer'
import type { RbColor, RbPart } from './types'

// Vitest runs in Node; the app's type settings are for the browser, so declare just what's used.
declare const process: { env: Record<string, string | undefined> }

const live = process.env.LIVE === '1'
const client = () => new RebrickableClient({ transport: (u, i) => fetch(u, i), apiKey: process.env.RB_KEY ?? '' })
const defaults = { location: 'Storage' as const }

describe.skipIf(!live)('live Rebrickable', () => {
  const c = client()

  it('resolves a bare set number to its -1 version', async () => {
    const r = await resolveSetNumber(c, '10294')
    expect(r.kind).toBe('found')
    if (r.kind === 'found') expect(r.set.set_num).toBe('10294-1')
  }, 60_000)

  it('finds sets by keywords', async () => {
    const r = await resolveSetNumber(c, 'fire station')
    expect(r.kind).toBe('choose')
    if (r.kind === 'choose') console.log(`fire station: ${r.total} matches, first: ${r.options.slice(0, 3).map((o) => `${o.set_num} ${o.name} ${o.year}`).join(' | ')}`)
  }, 60_000)

  it('colours carry BrickLink colour ids in the shape the app expects', async () => {
    const colors = await c.getAll<RbColor>('/lego/colors/')
    const red = colors.find((x) => x.id === 4)!
    console.log('red external_ids.BrickLink =', JSON.stringify(red.external_ids?.BrickLink))
    expect(red.external_ids?.BrickLink?.ext_ids).toContain(5)
  }, 60_000)

  it('part details include print_of / moulds / BrickLink ids', async () => {
    const parts = await c.getAll<RbPart>('/lego/parts/', { part_nums: '3001,3069b,3069bpr0001', inc_part_details: 1 })
    for (const p of parts) console.log(p.part_num, JSON.stringify({ print_of: p.print_of, molds: p.molds, alternates: p.alternates, bl: p.external_ids?.BrickLink }))
    expect(parts.find((p) => p.part_num === '3001')?.external_ids?.BrickLink).toContain('3001')
  }, 60_000)

  it('imports a real set with minifigs, BrickLink ids and part families', async () => {
    const r = await resolveSetNumber(c, '60320')
    if (r.kind !== 'found') throw new Error(`resolve gave ${r.kind}`)
    const p = await fetchSetForImport(c, r.set, defaults)
    const groups = [...new Set(p.parts.map((x) => x.group))]
    const mapped = p.parts.filter((x) => !x.isSpare && x.blPartId && x.blColorId !== null).length
    const nonSpare = p.parts.filter((x) => !x.isSpare)
    console.log(JSON.stringify({
      set: `${p.set.setNum} ${p.set.name} (${p.set.theme}, ${p.set.year})`,
      lines: p.parts.length, spares: p.parts.filter((x) => x.isSpare).length, stickers: p.parts.filter((x) => x.isSticker).length,
      groups, brickLinkMapped: `${mapped}/${nonSpare.length}`, unmapped: p.unmappedForBrickLink,
      familiesDifferentFromPartNum: p.parts.filter((x) => x.family !== x.partNum).map((x) => `${x.partNum}->${x.family}`).slice(0, 8),
      piecesNeeded: nonSpare.filter((x) => !x.isSticker).reduce((n, x) => n + x.qtyNeeded, 0), rebrickableNumParts: p.set.numParts,
    }, null, 1))
    expect(groups.some((g) => g.startsWith('Minifig:'))).toBe(true)
    expect(mapped / nonSpare.length).toBeGreaterThan(0.9)
  }, 180_000)
})
