import type { RbColor } from '../rebrickable/types'

/*
 * 3D models come from the LDraw parts library (ldraw.org), the open library of
 * LEGO part shapes. We read a public mirror on GitHub that allows apps to load
 * from it. Newer parts may not be in it yet; the viewer then says so.
 */
export const LDRAW_BASE = 'https://raw.githubusercontent.com/gkjohnson/ldraw-parts-library/master/complete/ldraw/'

/** LDraw file names to try for a part, best first. LDraw names are lower case. */
export function ldrawCandidates(part: { partNum: string; blPartId?: string | null; family?: string | null }): string[] {
  const out: string[] = []
  for (const id of [part.partNum, part.blPartId, part.family]) {
    const name = id?.trim().toLowerCase()
    if (name && /^[a-z0-9._-]+$/.test(name) && !out.includes(`${name}.dat`)) out.push(`${name}.dat`)
  }
  return out
}

/**
 * The LDraw colour code for one of our (Rebrickable) colours. Rebrickable
 * lists it; for the classic colours the numbers are the same anyway.
 */
export function ldrawColourCode(colorId: number, colours: RbColor[]): number {
  const c = colours.find((x) => x.id === colorId)
  const ids = (c?.external_ids?.LDraw as { ext_ids?: unknown[] } | undefined)?.ext_ids
  const first = Array.isArray(ids) ? ids.find((x): x is number => typeof x === 'number') : undefined
  if (first !== undefined) return first
  return colorId >= 0 && colorId < 512 ? colorId : 16
}

/** A one-line LDraw model that places the part in the given colour. */
export function ldrawWrapper(fileName: string, colourCode: number): string {
  return `0 Piece\n1 ${colourCode} 0 0 0 1 0 0 0 1 0 0 0 1 ${fileName}\n`
}
