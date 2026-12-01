import Dexie, { type EntityTable } from 'dexie'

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

export interface LegoSet {
  id: string // uuid; a collection can hold two copies of the same set number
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
  source: 'rebrickable' | 'manual'
  createdAt: number
  updatedAt: number
}

export interface SetPart {
  id?: number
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
  isSpare: boolean
}

/**
 * Order tracking for a shortfall on one SetPart. The shortfall itself
 * (needed - found) is always derived from SetPart; this row only carries
 * the replacement workflow. Created lazily when the user first acts on it.
 */
export interface MissingPiece {
  id?: number
  setPartId: number
  setId: string
  status: MissingStatus
  orderId: number | null
  orderSource: string
  orderDate: number | null
  receivedDate: number | null
  notes: string
}

export interface Order {
  id?: number
  vendor: Vendor
  orderRef: string
  datePlaced: number
  status: 'Placed' | 'Received'
  cost: number | null
  missingPieceIds: number[]
}

export type EntityType = 'set' | 'setPart' | 'missingPiece' | 'order' | 'settings' | 'backup'

export interface ActivityLog {
  id?: number
  timestamp: number
  entityType: EntityType
  entityId: string
  setId: string | null // denormalised so the per-set timeline is one index lookup
  action: string
  before: string | null
  after: string | null
}

export interface MetaRow {
  key: string
  value: unknown
}

/** Cached Rebrickable responses (sets, inventories, colors, parts). */
export interface ApiCacheRow {
  url: string
  fetchedAt: number
  data: unknown
}

export class RebuildDB extends Dexie {
  sets!: EntityTable<LegoSet, 'id'>
  setParts!: EntityTable<SetPart, 'id'>
  missingPieces!: EntityTable<MissingPiece, 'id'>
  orders!: EntityTable<Order, 'id'>
  activity!: EntityTable<ActivityLog, 'id'>
  meta!: EntityTable<MetaRow, 'key'>
  apiCache!: EntityTable<ApiCacheRow, 'url'>

  constructor(name = 'rebuild-tracker') {
    super(name)
    // Bump the version and add an .upgrade() when the shape changes.
    // Keep BACKUP_SCHEMA_VERSION in backup.ts in step with this.
    this.version(1).stores({
      sets: 'id, setNum, status, location, owner, theme, updatedAt',
      // [partNum+colorId] and partNum power the "Where does this piece go?" lookup.
      setParts: '++id, setId, partNum, [partNum+colorId], colorId, [setId+partNum+colorId]',
      missingPieces: '++id, &setPartId, setId, status, orderId',
      orders: '++id, status, datePlaced',
      activity: '++id, timestamp, setId, [entityType+entityId]',
      meta: 'key',
      apiCache: 'url, fetchedAt',
    })
  }
}

export const DATA_TABLES = ['sets', 'setParts', 'missingPieces', 'orders', 'activity', 'meta'] as const
export type DataTable = (typeof DATA_TABLES)[number]

export const db = new RebuildDB()
