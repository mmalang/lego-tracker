import Dexie, { type EntityTable } from 'dexie'
import { newId } from './id'

export const SET_STATUSES = [
  'Not started',
  'Sorting',
  'Building',
  'Complete (missing pieces)',
  'Complete',
] as const
export type SetStatus = (typeof SET_STATUSES)[number]

export const SET_LOCATIONS = ['Storage', 'Display', 'In progress (table)'] as const
export type SetLocation = (typeof SET_LOCATIONS)[number]

export const MISSING_STATUSES = ['Needed', 'Ordered', 'Received', 'Installed'] as const
export type MissingStatus = (typeof MISSING_STATUSES)[number]

export const VENDORS = ['BrickLink', 'LEGO Pick a Brick', 'Other'] as const
export type Vendor = (typeof VENDORS)[number]

/*
 * All synced tables use string (uuid) primary keys so that cloud sync can be
 * added later without changing ids. Auto-incremented numbers would collide
 * between devices.
 */

export interface LegoSet {
  id: string // a collection can hold two copies of the same set number
  setNum: string // e.g. "10294-1"
  name: string
  theme: string
  year: number | null
  imageUrl: string | null
  numParts: number
  owner: string
  status: SetStatus
  location: SetLocation
  subLocation: string
  notes: string
  source: 'rebrickable' | 'manual' | 'sample'
  createdAt: number
  updatedAt: number
  deletedAt: number | null // soft delete; purged after 30 days
}

/** One inventory line: a part in a colour, needed by a set. */
export interface SetPart {
  id: string
  setId: string
  partNum: string
  colorId: number
  colorName: string
  colorRgb: string // hex without '#'
  partName: string
  partCategoryId: number | null
  imageUrl: string | null
  qtyNeeded: number
  qtyFound: number
  /**
   * Pieces she knows won't turn up (broken, lost): stop looking for them in the
   * pile. They still count as missing, to replace. found + missing ≤ needed.
   * Absent on lines saved before this existed, which means 0.
   */
  qtyMissing?: number
  isSpare: boolean
  isSticker: boolean
  /** 'set' for the main build, or the minifig's name for minifigure parts. */
  group: string
  /** Shared by moulds, alternates and prints of the same piece (filled in by step 2). */
  family: string
  blPartId: string | null // BrickLink part number
  blColorId: number | null // BrickLink colour id
}

/**
 * One replacement order line for (part of) a shortfall. The shortfall itself
 * (needed - found) is always computed from SetPart; a shortfall of 3 can be
 * split across several lines (2 from BrickLink, 1 from Pick a Brick).
 */
export interface MissingPiece {
  id: string
  setPartId: string
  setId: string
  qty: number
  status: MissingStatus
  orderId: string | null
  notes: string
  updatedAt: number
  receivedAt?: number | null
  installedAt?: number | null
}

export interface Order {
  id: string
  vendor: Vendor
  orderRef: string
  datePlaced: number
  status: 'Placed' | 'Received'
  cost: number | null
}

/** Loose pieces that belong to none of the owner's sets. id = `${partNum}:${colorId}`. */
export interface Extra {
  id: string
  partNum: string
  colorId: number
  partName: string
  colorName: string
  imageUrl: string | null
  qty: number
  updatedAt: number
}

export type EntityType = 'set' | 'setPart' | 'missingPiece' | 'order' | 'extra' | 'settings' | 'backup'

export interface ActivityLog {
  id: string
  timestamp: number
  entityType: EntityType
  entityId: string
  setId: string | null // denormalised so the per-set timeline is one index lookup
  action: string
  before: string | null
  after: string | null
  /** Rapid repeated changes with the same key are merged into one entry. */
  mergeKey: string | null
  delta: number | null
}

export interface MetaRow {
  key: string
  value: unknown
}

/** Device-only secrets. Never exported, never synced, never logged. */
export interface SecretRow {
  key: string
  value: string
}

/** Cached Rebrickable responses (sets, inventories, colours, parts). */
export interface ApiCacheRow {
  url: string
  fetchedAt: number
  data: unknown
}

export class RebuildDB extends Dexie {
  sets!: EntityTable<LegoSet, 'id'>
  parts!: EntityTable<SetPart, 'id'>
  missing!: EntityTable<MissingPiece, 'id'>
  orders!: EntityTable<Order, 'id'>
  extras!: EntityTable<Extra, 'id'>
  history!: EntityTable<ActivityLog, 'id'>
  meta!: EntityTable<MetaRow, 'key'>
  secrets!: EntityTable<SecretRow, 'key'>
  apiCache!: EntityTable<ApiCacheRow, 'url'>

  constructor(name = 'rebuild-tracker') {
    super(name)
    // Bump the version and add an .upgrade() when the shape changes.
    // Keep BACKUP_SCHEMA_VERSION in backup.ts in step with this.
    this.version(1).stores({
      sets: 'id, setNum, status, location, owner, theme, updatedAt',
      setParts: '++id, setId, partNum, [partNum+colorId], colorId, [setId+partNum+colorId]',
      missingPieces: '++id, &setPartId, setId, status, orderId',
      orders: '++id, status, datePlaced',
      activity: '++id, timestamp, setId, [entityType+entityId]',
      meta: 'key',
      apiCache: 'url, fetchedAt',
    })

    // v2: string ids everywhere (sync-ready), Extras, device-only secrets.
    // Primary keys can't change in place, so tables are renamed and copied.
    this.version(2)
      .stores({
        setParts: null,
        missingPieces: null,
        activity: null,
        orders: null,
        // parts: [partNum+colorId] and partNum / family power the Find Piece lookup.
        parts: 'id, setId, partNum, [partNum+colorId], family, [family+colorId], [setId+partNum+colorId]',
        missing: 'id, setPartId, setId, status, orderId',
        orders2: 'id, status, datePlaced',
        extras: 'id, partNum, updatedAt',
        history: 'id, timestamp, setId, mergeKey, [entityType+entityId]',
        secrets: 'key',
      })
      .upgrade(async (tx) => {
        // Step 1 could only create sets by hand (no parts, orders or missing
        // rows), so only sets, history and the API key need carrying over.
        await tx.table('sets').toCollection().modify((s) => {
          if (s.deletedAt === undefined) s.deletedAt = null
        })
        const old = await tx.table('activity').toArray()
        await tx.table('history').bulkAdd(
          old.map((a) => ({ ...a, id: newId(), mergeKey: null, delta: null })),
        )
        const key = await tx.table('meta').get('rebrickableApiKey')
        if (key?.value) await tx.table('secrets').put({ key: 'rebrickableApiKey', value: String(key.value) })
        await tx.table('meta').delete('rebrickableApiKey')
      })

    // v3: give orders back their plain name.
    this.version(3)
      .stores({ orders2: null, orders: 'id, status, datePlaced' })
      .upgrade(async (tx) => {
        await tx.table('orders').bulkAdd(await tx.table('orders2').toArray())
      })
  }
}

/** Tables that hold the owner's data: exported in backups and (later) synced. */
export const DATA_TABLES = ['sets', 'parts', 'missing', 'orders', 'extras', 'history', 'meta'] as const
export type DataTable = (typeof DATA_TABLES)[number]

export const db = new RebuildDB()
