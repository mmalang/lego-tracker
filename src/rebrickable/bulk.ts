import { db } from '../db/schema'
import { newId } from '../db/id'
import { activeSets } from '../db/sets'
import { importSet, resolveSetNumber, type SetDefaults } from './importer'
import { RebrickableError, type RebrickableClient } from './client'
import type { RbSet } from './types'
import type { NewSet } from '../db/sets'

export type QueueStatus = 'pending' | 'working' | 'added' | 'choose' | 'not-found' | 'already-have' | 'error'

export interface QueueItem {
  id: string
  input: string
  status: QueueStatus
  message?: string
  options?: Pick<RbSet, 'set_num' | 'name' | 'year' | 'num_parts' | 'set_img_url' | 'theme_id'>[]
  setId?: string
}

export interface ImportQueue {
  defaults: SetDefaults
  source: NewSet['source']
  items: QueueItem[]
  /**
   * Set when Rebrickable keeps throttling. Nothing is sent before this time:
   * Rebrickable bans IP addresses that keep calling after 429 responses.
   */
  pausedUntil?: number
}

/** How long the list waits after Rebrickable refuses repeatedly. */
export const THROTTLE_PAUSE_MS = 15 * 60 * 1000

const KEY = 'importQueue'

/** Splits a pasted list ("10294, 31120\n21318-1") into set numbers. */
export function parseSetList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-z]+(-\d+)?$/i.test(s))
}

export async function getQueue(): Promise<ImportQueue | null> {
  return ((await db.meta.get(KEY))?.value as ImportQueue | undefined) ?? null
}

async function saveQueue(q: ImportQueue | null): Promise<void> {
  if (q) await db.meta.put({ key: KEY, value: q })
  else await db.meta.delete(KEY)
}

async function updateItem(id: string, changes: Partial<QueueItem>): Promise<void> {
  const q = await getQueue()
  if (!q) return
  q.items = q.items.map((i) => (i.id === id ? { ...i, ...changes } : i))
  await saveQueue(q)
}

/** Starts (or extends) the queue. Numbers already in the collection are held for confirmation. */
export async function enqueue(numbers: string[], defaults: SetDefaults, source: NewSet['source']): Promise<ImportQueue> {
  const owned = new Set((await activeSets()).map((s) => s.setNum.toLowerCase()))
  const ownedBase = new Set([...owned].map((n) => n.replace(/-\d+$/, '')))
  const existing = await getQueue()
  const items: QueueItem[] = numbers.map((input) => {
    const n = input.toLowerCase()
    const have = owned.has(n) || (!/-\d+$/.test(n) && ownedBase.has(n))
    return { id: newId(), input, status: have ? 'already-have' : 'pending' }
  })
  const q: ImportQueue = existing
    ? { ...existing, items: [...existing.items, ...items] }
    : { defaults, source, items }
  await saveQueue(q)
  return q
}

/** Re-queue an item the user confirmed (another copy) or chose a version for. */
export async function confirmItem(id: string, chosenSetNum?: string): Promise<void> {
  await updateItem(id, { status: 'pending', input: chosenSetNum ?? (await getQueue())?.items.find((i) => i.id === id)?.input, message: undefined, options: undefined })
}

/** Removes an item from the queue (e.g. a set you already have). */
export async function skipItem(id: string): Promise<void> {
  const q = await getQueue()
  if (!q) return
  q.items = q.items.filter((i) => i.id !== id)
  await saveQueue(q.items.length ? q : null)
}

/** Clears a throttle pause once its time has passed (or when the user insists after it). */
export async function clearPause(): Promise<void> {
  const q = await getQueue()
  if (q?.pausedUntil) await saveQueue({ ...q, pausedUntil: undefined })
}

export async function clearFinished(): Promise<void> {
  const q = await getQueue()
  if (!q) return
  q.items = q.items.filter((i) => i.status !== 'added')
  await saveQueue(q.items.length ? q : null)
}

let running: Promise<void> | null = null

/**
 * Works through pending items one at a time. Safe to call repeatedly (only
 * one runner at a time) and on app start: an item left "working" because the
 * app was closed mid-import is simply retried.
 */
export function runQueue(client: RebrickableClient): Promise<void> {
  if (running) return running
  running = (async () => {
    try {
      for (;;) {
        const q = await getQueue()
        const item = q?.items.find((i) => i.status === 'pending' || i.status === 'working')
        if (!q || !item) return
        if (q.pausedUntil && Date.now() < q.pausedUntil) return
        await updateItem(item.id, { status: 'working' })
        try {
          const r = await resolveSetNumber(client, item.input)
          if (r.kind === 'not-found') {
            await updateItem(item.id, { status: 'not-found', message: 'No set with this number on Rebrickable.' })
          } else if (r.kind === 'choose') {
            await updateItem(item.id, {
              status: 'choose',
              message: `${r.options.length} versions — pick one`,
              options: r.options.map(({ set_num, name, year, num_parts, set_img_url, theme_id }) => ({ set_num, name, year, num_parts, set_img_url, theme_id })),
            })
          } else {
            const setId = await importSet(client, r.set, q.defaults, q.source)
            await updateItem(item.id, { status: 'added', setId, message: `${r.set.set_num} ${r.set.name}` })
          }
        } catch (e) {
          if (e instanceof RebrickableError && e.status === 429) {
            // Stop the whole list, not just this set: carrying on would keep
            // calling a server that has asked us to stop.
            await updateItem(item.id, { status: 'pending' })
            const cur = await getQueue()
            if (cur) await saveQueue({ ...cur, pausedUntil: Date.now() + THROTTLE_PAUSE_MS })
            return
          }
          await updateItem(item.id, { status: 'error', message: e instanceof Error ? e.message : String(e) })
        }
      }
    } finally {
      running = null
    }
  })()
  return running
}
