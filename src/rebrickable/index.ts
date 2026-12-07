import { getApiKey } from '../db/secrets'
import { db } from '../db/schema'
import { catalogTransport, readCatalogMeta } from '../catalog/transport'
import type { CatalogMeta } from '../catalog/format'
import { RebrickableClient, type Transport } from './client'
import { sampleTransport } from './sample'

export interface ClientChoice {
  client: RebrickableClient
  /**
   * catalog: the copy of Rebrickable's data published with the app (no key needed).
   * live:    Rebrickable's API with the user's key (no catalogue at this address).
   * sample:  made-up sets, for development and the automated tests.
   */
  mode: 'catalog' | 'live' | 'sample'
  /** When the catalogue was built, in catalog mode. */
  catalogBuiltAt?: string
}

const liveTransport: Transport = (url, init) => fetch(url, init)

const CATALOG_META_KEY = 'catalogMeta'

export function catalogBase(): string {
  return new URL('catalog/', new URL(import.meta.env.BASE_URL, location.href)).href
}

let metaPromise: Promise<CatalogMeta | null> | null = null

/**
 * The published catalogue's details, or null if this copy of the app has none.
 * Remembered on the device so the app still knows it has one when offline.
 */
export function catalogMeta(): Promise<CatalogMeta | null> {
  metaPromise ??= readCatalogMeta(catalogBase())
    .then(async (meta) => {
      if (meta) await db.meta.put({ key: CATALOG_META_KEY, value: meta })
      else await db.meta.delete(CATALOG_META_KEY)
      return meta
    })
    .catch(async () => {
      metaPromise = null // offline: check again next time
      return ((await db.meta.get(CATALOG_META_KEY))?.value as CatalogMeta | undefined) ?? null
    })
  return metaPromise
}

/**
 * The published catalogue when there is one. A saved Rebrickable key then only
 * fills gaps (sets newer than the catalogue). Without a catalogue: live
 * Rebrickable with a key, otherwise made-up sample sets.
 */
export async function getClient(): Promise<ClientChoice> {
  const [key, meta] = await Promise.all([getApiKey(), catalogMeta()])
  if (meta)
    return {
      client: new RebrickableClient({
        transport: catalogTransport({ base: catalogBase(), live: key ? liveTransport : undefined }),
        apiKey: key ?? 'catalog',
        minIntervalMs: 0,
      }),
      mode: 'catalog',
      catalogBuiltAt: meta.builtAt,
    }
  if (key) return { client: new RebrickableClient({ transport: liveTransport, apiKey: key }), mode: 'live' }
  return {
    client: new RebrickableClient({ transport: sampleTransport, apiKey: 'sample', minIntervalMs: 150 }),
    mode: 'sample',
  }
}
