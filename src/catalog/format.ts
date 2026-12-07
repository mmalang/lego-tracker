/*
 * The static catalogue: a copy of Rebrickable's public data, published with
 * the app as plain JSON files so adding a set needs no API key and no API calls.
 *
 * Built by scripts/build-catalog.ts from Rebrickable's CSV downloads and read
 * by src/catalog/transport.ts. Both import this file, so the layout is
 * defined once. Keep it free of imports: the build script runs it directly in Node.
 *
 * Layout under catalog/:
 *   meta.json              CatalogMeta
 *   colors.json            ColorRow[]
 *   themes.json            ThemeRow[]
 *   part_categories.json   CategoryRow[]
 *   sets-index.json        SetRow[]            (every set; used for searching)
 *   sets/<set_num>.json    SetFile             (file name in lower case)
 *   minifigs/<fig_num>.json MinifigFile        (file name in lower case)
 *   parts/<shard>.json     Record<part_num, PartRow>
 */

export const CATALOG_FORMAT = 'rebuild-catalog'
export const CATALOG_VERSION = 1

export interface CatalogMeta {
  format: typeof CATALOG_FORMAT
  version: typeof CATALOG_VERSION
  /** ISO date the CSV files were downloaded. */
  builtAt: string
  sets: number
  parts: number
  /** Whether BrickLink ids were included (needs an API key at build time). */
  brickLinkIds: boolean
}

/** [set_num, name, year, theme_id, num_parts, img] */
export type SetRow = [string, string, number, number, number, string | null]
/** [part_num, color_id, quantity, is_spare (0/1), img] */
export type PartLine = [string, number, number, 0 | 1, string | null]
/** [fig_num, name, quantity, img] */
export type MinifigRow = [string, string, number, string | null]
/** [id, name, rgb, is_trans (0/1), brickLinkIds] */
export type ColorRow = [number, string, string, 0 | 1, number[]]
/** [id, name, parent_id] */
export type ThemeRow = [number, string, number | null]
/** [id, name, part_count] */
export type CategoryRow = [number, string, number]
/** [name, part_cat_id, print_of ('' if none), molds, alternates, brickLinkIds] */
export type PartRow = [string, number, string, string[], string[], string[]]

export interface SetFile {
  set: SetRow
  parts: PartLine[]
  minifigs: MinifigRow[]
}

export interface MinifigFile {
  parts: PartLine[]
}

/** Number of part-detail files. Each holds the parts whose number hashes to it. */
export const PART_SHARDS = 256

/** Which parts/<shard>.json holds a part (FNV-1a hash, two hex digits). */
export function partShard(partNum: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < partNum.length; i++) {
    h ^= partNum.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % PART_SHARDS).toString(16).padStart(2, '0')
}

/** File name for a set or minifig number. */
export const fileKey = (num: string) => encodeURIComponent(num.toLowerCase())

/** Images are stored without this prefix to keep the files small. */
export const IMG_PREFIX = 'https://cdn.rebrickable.com/media/'

export const shrinkImg = (url: string | null | undefined): string | null =>
  !url ? null : url.startsWith(IMG_PREFIX) ? url.slice(IMG_PREFIX.length) : url

export const growImg = (img: string | null | undefined): string | null =>
  !img ? null : /^https?:\/\//.test(img) ? img : IMG_PREFIX + img
