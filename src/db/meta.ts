import { db } from './schema'

export interface Settings {
  rebrickableApiKey: string
  ownerTags: string[]
  lastBackupAt: number | null
  persistGranted: boolean | null
}

export const DEFAULT_SETTINGS: Settings = {
  rebrickableApiKey: '',
  ownerTags: ['Mom', 'Son', 'Shared'],
  lastBackupAt: null,
  persistGranted: null,
}

export async function getSetting<K extends keyof Settings>(key: K): Promise<Settings[K]> {
  const row = await db.meta.get(key)
  return (row?.value ?? DEFAULT_SETTINGS[key]) as Settings[K]
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
  await db.meta.put({ key, value })
}

export async function getAllSettings(): Promise<Settings> {
  const rows = await db.meta.toArray()
  const out: Settings = { ...DEFAULT_SETTINGS }
  for (const r of rows) if (r.key in out) (out as unknown as Record<string, unknown>)[r.key] = r.value
  return out
}
