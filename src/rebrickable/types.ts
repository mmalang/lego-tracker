/*
 * Shapes of the Rebrickable API v3 responses this app reads.
 * Only the fields we use are listed; everything is parsed defensively
 * because external_ids and part details vary between parts.
 */

export interface Paged<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface RbSet {
  set_num: string
  name: string
  year: number
  theme_id: number
  num_parts: number
  set_img_url: string | null
}

export interface RbTheme {
  id: number
  parent_id: number | null
  name: string
}

export interface RbExternalColorIds {
  BrickLink?: { ext_ids: (number | null)[]; ext_descrs?: string[][] }
  [source: string]: unknown
}

export interface RbColor {
  id: number
  name: string
  rgb: string
  is_trans: boolean
  external_ids?: RbExternalColorIds
}

export interface RbPart {
  part_num: string
  name: string
  part_cat_id: number
  part_img_url: string | null
  print_of?: string | null
  external_ids?: { BrickLink?: string[]; [source: string]: unknown }
  // Present when fetched with inc_part_details=1
  molds?: string[]
  alternates?: string[]
}

export interface RbInventoryPart {
  part: RbPart
  color: RbColor
  quantity: number
  is_spare: boolean
}

export interface RbSetMinifig {
  set_num: string // e.g. "fig-000123"
  set_name: string
  quantity: number
  set_img_url: string | null
}

export interface RbPartCategory {
  id: number
  name: string
  part_count: number
}
