import { getApiKey } from '../db/secrets'
import { RebrickableClient, type Transport } from './client'
import { sampleTransport } from './sample'

export interface ClientChoice {
  client: RebrickableClient
  mode: 'live' | 'sample'
}

const liveTransport: Transport = (url, init) => fetch(url, init)

/** Live Rebrickable when a key is saved; otherwise the made-up sample catalogue. */
export async function getClient(): Promise<ClientChoice> {
  const key = await getApiKey()
  if (key) return { client: new RebrickableClient({ transport: liveTransport, apiKey: key }), mode: 'live' }
  return {
    client: new RebrickableClient({ transport: sampleTransport, apiKey: 'sample', minIntervalMs: 150 }),
    mode: 'sample',
  }
}
