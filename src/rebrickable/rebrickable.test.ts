import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db, DATA_TABLES } from '../db/schema'
import { addSet } from '../db/sets'
import { sampleSet } from '../db/fixtures'
import { RebrickableClient, RebrickableError, buildUrl, throttleWaitSeconds, type Transport } from './client'
import { sampleTransport } from './sample'
import { fetchSetForImport, importSet, resolveSetNumber, familyKeys, looksLikeSetNumber } from './importer'
import { confirmItem, enqueue, getQueue, parseSetList, runQueue, THROTTLE_PAUSE_MS } from './bulk'
import type { RbPart } from './types'

const noSleep = () => Promise.resolve()
const sampleClient = () => new RebrickableClient({ transport: sampleTransport, apiKey: 'k', minIntervalMs: 0, sleep: noSleep })
const defaults = { location: 'Storage' as const }

beforeEach(async () => {
  await Promise.all([...DATA_TABLES, 'apiCache'].map((t) => db.table(t).clear()))
})

describe('RebrickableClient', () => {
  it('sends the key in the Authorization header, and only to rebrickable.com', async () => {
    const seen: { url: string; auth: string | null }[] = []
    const t: Transport = async (url, init) => {
      seen.push({ url, auth: new Headers(init.headers).get('Authorization') })
      return sampleTransport(url, init)
    }
    await new RebrickableClient({ transport: t, apiKey: 'abc', minIntervalMs: 0, sleep: noSleep }).get('/lego/sets/90001-1/')
    expect(seen).toEqual([{ url: 'https://rebrickable.com/api/v3/lego/sets/90001-1/', auth: 'key abc' }])
  })

  it('caches responses, so a set is only downloaded once', async () => {
    const t = vi.fn(sampleTransport)
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 0, sleep: noSleep })
    await c.get('/lego/sets/90001-1/')
    await c.get('/lego/sets/90001-1/')
    expect(t).toHaveBeenCalledTimes(1)
  })

  it('never stores the API key in the response cache', async () => {
    await new RebrickableClient({ transport: sampleTransport, apiKey: 'secret-key-123', minIntervalMs: 0, sleep: noSleep }).get('/lego/colors/')
    expect(JSON.stringify(await db.apiCache.toArray())).not.toContain('secret-key-123')
  })

  it('waits at least the minimum interval between requests', async () => {
    let clock = 0
    const waits: number[] = []
    const c = new RebrickableClient({
      transport: sampleTransport, apiKey: 'k', minIntervalMs: 1100,
      now: () => clock, sleep: async (ms) => { waits.push(ms); clock += ms },
    })
    await Promise.all([c.get('/lego/sets/90001-1/'), c.get('/lego/sets/90002-1/'), c.get('/lego/sets/90003-1/')])
    expect(waits).toEqual([1100, 1100])
  })

  it('backs off and retries on 429 Too Many Requests, honouring Retry-After', async () => {
    let calls = 0
    const waits: number[] = []
    const t: Transport = async (url, init) => {
      calls++
      if (calls === 1) return new Response('{}', { status: 429, headers: { 'Retry-After': '3' } })
      if (calls === 2) return new Response('{}', { status: 429 })
      return sampleTransport(url, init)
    }
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 0, sleep: async (ms) => { waits.push(ms) } })
    const s = await c.get<{ name: string }>('/lego/sets/90001-1/')
    expect(s.name).toBe('Harbour Lighthouse')
    expect(waits).toEqual([3000, 4000])
  })

  it('slows down for the rest of the session after being throttled', async () => {
    let throttled = true
    const waits: number[] = []
    let clock = 0
    const t: Transport = async (url, init) => {
      if (throttled) { throttled = false; return new Response('{}', { status: 429 }) }
      return sampleTransport(url, init)
    }
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 1100, now: () => clock, sleep: async (ms) => { waits.push(ms); clock += ms } })
    await c.get('/lego/sets/90001-1/')
    expect(c.currentIntervalMs).toBe(2200)
    waits.length = 0
    await c.get('/lego/sets/90002-1/')
    expect(waits).toEqual([2200])
  })

  it('never waits longer than 10 seconds between requests', async () => {
    const t: Transport = async () => new Response('{}', { status: 429, headers: { 'Retry-After': '1' } })
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 1100, maxRetries: 6, sleep: noSleep })
    await expect(c.get('/lego/colors/')).rejects.toThrow(/limiting requests/)
    expect(c.currentIntervalMs).toBe(10_000)
  })

  it("reads the wait time from Rebrickable's throttle message", async () => {
    const res = new Response(JSON.stringify({ detail: 'Request was throttled. Expected available in 2 seconds.' }), { status: 429 })
    expect(await throttleWaitSeconds(res)).toBe(3)
    expect(await throttleWaitSeconds(new Response('{}', { status: 429, headers: { 'Retry-After': '5' } }))).toBe(5)
    expect(await throttleWaitSeconds(new Response('not json', { status: 429 }))).toBe(0)
  })

  it('explains a rejected key', async () => {
    const t: Transport = async () => new Response('{}', { status: 401 })
    const c = new RebrickableClient({ transport: t, apiKey: 'bad', minIntervalMs: 0, sleep: noSleep })
    await expect(c.get('/lego/colors/')).rejects.toThrow(/rejected the API key/)
  })

  it('follows pagination', async () => {
    const t: Transport = async (url) => {
      const page = new URL(url).searchParams.get('page') ?? '1'
      const body = page === '1'
        ? { count: 3, next: 'https://rebrickable.com/api/v3/lego/colors/?page=2&page_size=1000', previous: null, results: [1, 2] }
        : { count: 3, next: null, previous: null, results: [3] }
      return new Response(JSON.stringify(body), { status: 200 })
    }
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 0, sleep: noSleep })
    expect(await c.getAll('/lego/colors/')).toEqual([1, 2, 3])
  })

  it('builds stable URLs (sorted params) so the cache hits', () => {
    expect(buildUrl('/lego/sets/', { search: 'x', page_size: 1000 })).toBe(buildUrl('/lego/sets/', { page_size: 1000, search: 'x' }))
  })
})

describe('resolveSetNumber', () => {
  const c = sampleClient()
  it('turns "90001" into 90001-1', async () => {
    const r = await resolveSetNumber(c, ' 90001 ')
    expect(r.kind === 'found' && r.set.set_num).toBe('90001-1')
  })
  it('offers a pick list when there are several versions', async () => {
    const r = await resolveSetNumber(c, '90006')
    expect(r.kind === 'choose' && r.options.map((o) => o.set_num)).toEqual(['90006-1', '90006-2'])
  })
  it('fetches an exact version directly', async () => {
    const r = await resolveSetNumber(c, '90006-2')
    expect(r.kind === 'found' && r.set.name).toMatch(/re-release/)
  })
  it('searches by keywords and offers the matches, newest first', async () => {
    const r = await resolveSetNumber(c, 'garden shed')
    expect(r.kind).toBe('choose')
    if (r.kind === 'choose') {
      expect(r.byKeyword).toBe(true)
      expect(r.options.map((o) => o.set_num)).toEqual(['90006-2', '90006-1'])
    }
  })
  it('goes straight to the set when only one name matches', async () => {
    const r = await resolveSetNumber(c, 'lighthouse')
    expect(r.kind === 'found' && r.set.set_num).toBe('90001-1')
  })
  it('tells numbers from words', () => {
    expect(['10294', '10294-1', '6020a', '75192-2'].every(looksLikeSetNumber)).toBe(true)
    expect(['fire station', 'titanic', 'x-wing', ''].some(looksLikeSetNumber)).toBe(false)
  })
  it('reports a set that does not exist', async () => {
    expect((await resolveSetNumber(c, '12345')).kind).toBe('not-found')
  })
})

describe('fetchSetForImport', () => {
  it('includes minifig parts as their own group', async () => {
    const c = sampleClient()
    const r = await resolveSetNumber(c, '90001')
    if (r.kind !== 'found') throw new Error()
    const { parts } = await fetchSetForImport(c, r.set, defaults)
    const fig = parts.filter((p) => p.group === 'Minifig: Lighthouse Keeper')
    expect(fig.map((p) => p.partNum).sort()).toEqual(['3626c', '970c00', '973'])
  })

  it('stores BrickLink part and colour ids, and counts lines with no BrickLink match', async () => {
    const c = sampleClient()
    const r = await resolveSetNumber(c, '90001')
    if (r.kind !== 'found') throw new Error()
    const { parts, unmappedForBrickLink } = await fetchSetForImport(c, r.set, defaults)
    const red2x4 = parts.find((p) => p.partNum === '3001' && p.colorId === 4)!
    expect([red2x4.blPartId, red2x4.blColorId]).toEqual(['3001', 5])
    // The printed tile, the sticker sheet and the made-up glitter colour have no BrickLink match.
    expect(unmappedForBrickLink).toBe(3)
  })

  it('flags stickers and spares, and puts moulds and prints in one family', async () => {
    const c = sampleClient()
    const r = await resolveSetNumber(c, '90001')
    if (r.kind !== 'found') throw new Error()
    const { parts } = await fetchSetForImport(c, r.set, defaults)
    expect(parts.find((p) => p.partNum === 'sample-stk01')?.isSticker).toBe(true)
    expect(parts.filter((p) => p.isSpare)).toHaveLength(2)
    expect(parts.find((p) => p.partNum === '3069bpr0001')?.family).toBe('3069')
    expect(parts.find((p) => p.partNum === '3069b')?.family).toBe('3069')
  })

  it('saves the set and its inventory', async () => {
    const c = sampleClient()
    const r = await resolveSetNumber(c, '90002')
    if (r.kind !== 'found') throw new Error()
    const id = await importSet(c, r.set, { location: 'Display', subLocation: 'Shelf' })
    const s = await db.sets.get(id)
    expect(s).toMatchObject({ setNum: '90002-1', theme: 'Sample Castle', location: 'Display', subLocation: 'Shelf', status: 'Not started' })
    expect(await db.parts.where('setId').equals(id).count()).toBe(6)
    expect(await db.parts.where('family').equals('3069').count()).toBe(1)
  })
})

describe('request count', () => {
  it('does not download details again for parts already seen in another set', async () => {
    const t = vi.fn(sampleTransport)
    const c = new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 0, sleep: noSleep })
    const partsCalls = () => t.mock.calls.filter(([u]) => new URL(u).pathname.endsWith('/lego/parts/')).length
    for (const n of ['90001', '90004']) {
      const r = await resolveSetNumber(c, n)
      if (r.kind !== 'found') throw new Error()
      await importSet(c, r.set, defaults, 'sample')
    }
    // 90004 only uses parts that 90001 already had, so no second details download.
    expect(partsCalls()).toBe(1)
  })
})

describe('familyKeys', () => {
  it('maps prints to their base and moulds to one shared key', () => {
    const d = new Map<string, RbPart>([
      ['3069b', { part_num: '3069b', name: '', part_cat_id: 19, part_img_url: null, molds: ['3069'] }],
      ['3069bpr1', { part_num: '3069bpr1', name: '', part_cat_id: 19, part_img_url: null, print_of: '3069b' }],
      ['3001', { part_num: '3001', name: '', part_cat_id: 11, part_img_url: null }],
    ])
    expect(Object.fromEntries(familyKeys(d, ['3069b', '3069bpr1', '3001']))).toEqual({ '3069b': '3069', '3069bpr1': '3069', '3001': '3001' })
  })
})

describe('bulk add', () => {
  it('parses a pasted list in any common format', () => {
    expect(parseSetList('90001, 90002\n90003-1;  90004\t\n')).toEqual(['90001', '90002', '90003-1', '90004'])
  })

  it('adds every set, asks about versions, reports unknown numbers, holds duplicates', async () => {
    await addSet({ ...sampleSet, setNum: '90005-1' })
    await enqueue(parseSetList('90001 90002 90006 12345 90005'), defaults, 'sample')
    await runQueue(sampleClient())
    const q = await getQueue()
    expect(q!.items.map((i) => [i.input, i.status])).toEqual([
      ['90001', 'added'], ['90002', 'added'], ['90006', 'choose'], ['12345', 'not-found'], ['90005', 'already-have'],
    ])
    expect((await db.sets.toArray()).filter((s) => s.source === 'sample')).toHaveLength(2)

    // Pick a version, and confirm a second copy.
    const choose = q!.items.find((i) => i.status === 'choose')!
    await confirmItem(choose.id, '90006-2')
    await confirmItem(q!.items.find((i) => i.status === 'already-have')!.id)
    await runQueue(sampleClient())
    const setNums = (await db.sets.toArray()).map((s) => s.setNum).sort()
    expect(setNums).toEqual(['90001-1', '90002-1', '90005-1', '90005-1', '90006-2'])
  })

  it('resumes after the app is closed mid-import', async () => {
    await enqueue(['90003', '90004'], defaults, 'sample')
    const q = (await getQueue())!
    q.items[0].status = 'working' // as if the app closed while this one was downloading
    await db.meta.put({ key: 'importQueue', value: q })
    await runQueue(sampleClient())
    expect((await getQueue())!.items.every((i) => i.status === 'added')).toBe(true)
  })

  it('pauses the whole list when Rebrickable keeps throttling, instead of moving on', async () => {
    const calls: string[] = []
    const t: Transport = async (url) => { calls.push(url); return new Response(JSON.stringify({ detail: 'Request was throttled. Expected available in 1 seconds.' }), { status: 429 }) }
    await enqueue(['90003', '90004'], defaults, 'sample')
    await runQueue(new RebrickableClient({ transport: t, apiKey: 'k', minIntervalMs: 0, maxRetries: 2, sleep: noSleep }))
    const q = (await getQueue())!
    expect(q.items.map((i) => i.status)).toEqual(['pending', 'pending'])
    expect(q.pausedUntil! - Date.now()).toBeGreaterThan(THROTTLE_PAUSE_MS - 5000)
    expect(calls).toHaveLength(3) // one request plus two retries, then stop: nothing for the second set

    // Still paused: running again sends nothing.
    await runQueue(sampleClient())
    expect(calls).toHaveLength(3)
    expect((await getQueue())!.items.every((i) => i.status === 'pending')).toBe(true)
  })

  it('records an error and carries on with the rest', async () => {
    let n = 0
    const flaky: Transport = async (url, init) => (++n === 1 ? Promise.reject(new Error('offline')) : sampleTransport(url, init))
    await enqueue(['90003', '90004'], defaults, 'sample')
    await runQueue(new RebrickableClient({ transport: flaky, apiKey: 'k', minIntervalMs: 0, sleep: noSleep }))
    const items = (await getQueue())!.items
    expect(items[0]).toMatchObject({ status: 'error' })
    expect(items[0].message).toMatch(/internet/)
    expect(items[1].status).toBe('added')
    expect(RebrickableError).toBeDefined()
  })
})
