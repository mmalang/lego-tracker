import { db } from './schema'

/*
 * The Rebrickable API key lives only in this device's `secrets` table.
 * That table is deliberately excluded from DATA_TABLES, so it is never
 * exported in backups, never restored over, never synced, and never logged.
 */
const KEY = 'rebrickableApiKey'

export async function getApiKey(): Promise<string> {
  return (await db.secrets.get(KEY))?.value ?? ''
}

export async function setApiKey(value: string): Promise<void> {
  const v = value.trim()
  if (v) await db.secrets.put({ key: KEY, value: v })
  else await db.secrets.delete(KEY)
}

export async function removeApiKey(): Promise<void> {
  await db.secrets.delete(KEY)
}

export async function hasApiKey(): Promise<boolean> {
  return (await getApiKey()) !== ''
}

/** For display only: "••••••••3f9a". */
export function maskKey(key: string): string {
  return key ? `${'•'.repeat(8)}${key.slice(-4)}` : ''
}
