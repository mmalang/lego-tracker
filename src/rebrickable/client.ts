import { db } from '../db/schema'
import type { Paged } from './types'

export const API_BASE = 'https://rebrickable.com/api/v3'

/** Anything that behaves like fetch. The sample-data transport implements this too. */
export type Transport = (url: string, init: RequestInit) => Promise<Response>

export class RebrickableError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message)
  }
}

export interface ClientOptions {
  transport: Transport
  apiKey: string
  /** Minimum gap between requests. Rebrickable allows about 1 per second. */
  minIntervalMs?: number
  maxRetries?: number
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

const DAY = 86_400_000
/** How long cached responses are trusted. Inventories rarely change. */
export const CACHE_TTL_MS = 90 * DAY

/**
 * Rebrickable API client: one request at a time, at most ~1/second,
 * with back-off on 429 (too many requests), pagination and an
 * IndexedDB cache so a set is only ever downloaded once.
 */
export class RebrickableClient {
  private queue: Promise<unknown> = Promise.resolve()
  private lastRequestAt = Number.NEGATIVE_INFINITY
  private readonly opts: Required<ClientOptions>
  /** Current gap between requests. Grows when Rebrickable throttles us, and stays slower for the session. */
  private intervalMs: number

  constructor(opts: ClientOptions) {
    this.opts = {
      minIntervalMs: 1100,
      maxRetries: 4,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: () => Date.now(),
      ...opts,
    }
    this.intervalMs = this.opts.minIntervalMs
  }

  /** The gap currently used between requests (for display and tests). */
  get currentIntervalMs(): number {
    return this.intervalMs
  }

  /** Maximum gap after repeated throttling. */
  static readonly MAX_INTERVAL_MS = 10_000

  /** GET a path like `/lego/sets/10294-1/`, using the cache when fresh. */
  async get<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const url = buildUrl(path, params)
    const cached = await db.apiCache.get(url)
    if (cached && this.opts.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.data as T
    const data = await this.enqueue(() => this.fetchWithRetry<T>(url))
    await db.apiCache.put({ url, fetchedAt: this.opts.now(), data })
    return data
  }

  /** GET every page of a paged list endpoint. */
  async getAll<T>(path: string, params: Record<string, string | number> = {}): Promise<T[]> {
    const first = await this.get<Paged<T>>(path, { page_size: 1000, ...params })
    const out = [...first.results]
    let next = first.next
    while (next) {
      const u = new URL(next)
      const page = await this.get<Paged<T>>(u.pathname.replace(/^\/api\/v3/, ''), Object.fromEntries(u.searchParams))
      out.push(...page.results)
      next = page.next
    }
    return out
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastRequestAt + this.intervalMs - this.opts.now()
      if (wait > 0) await this.opts.sleep(wait)
      try {
        return await task()
      } finally {
        this.lastRequestAt = this.opts.now()
      }
    })
    this.queue = run.catch(() => undefined)
    return run
  }

  private async fetchWithRetry<T>(url: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await this.opts.transport(url, {
          headers: { Authorization: `key ${this.opts.apiKey}`, Accept: 'application/json' },
        })
      } catch {
        throw new RebrickableError('Could not reach Rebrickable. Check your internet connection.')
      }
      if (res.ok) return (await res.json()) as T
      if (res.status === 429) {
        // Throttled: slow down for the rest of the session, not just this request.
        this.intervalMs = Math.min(RebrickableClient.MAX_INTERVAL_MS, Math.max(2000, this.intervalMs * 2))
      }
      if (res.status === 429 && attempt < this.opts.maxRetries) {
        await this.opts.sleep((await throttleWaitSeconds(res)) * 1000 || 2000 * 2 ** attempt)
        continue
      }
      if (res.status === 401 || res.status === 403)
        throw new RebrickableError('Rebrickable rejected the API key. Check it under Overview → Settings → Rebrickable API key.', res.status)
      if (res.status === 404) throw new RebrickableError('Not found on Rebrickable.', 404)
      if (res.status === 429) throw new RebrickableError('Rebrickable is limiting requests right now. Tap Try again in a few minutes.', 429)
      throw new RebrickableError(`Rebrickable error (${res.status}).`, res.status)
    }
  }
}

/**
 * How long Rebrickable asked us to wait. It says so in the body
 * ("Request was throttled. Expected available in 2 seconds.") and may
 * also send a Retry-After header. Returns 0 if neither is present.
 */
export async function throttleWaitSeconds(res: Response): Promise<number> {
  const header = Number(res.headers.get('Retry-After'))
  if (header > 0) return header
  try {
    const body = (await res.clone().json()) as { detail?: string }
    const m = body.detail?.match(/available in (\d+) second/i)
    return m ? Number(m[1]) + 1 : 0
  } catch {
    return 0
  }
}

export function buildUrl(path: string, params: Record<string, string | number>): string {
  const u = new URL(API_BASE + path)
  for (const [k, v] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) u.searchParams.set(k, String(v))
  return u.toString()
}
