import type { SetPart } from '../db/schema'
import type { RbColor } from '../rebrickable/types'
import { brickLinkColorId } from '../rebrickable/importer'
import type { Piece } from './findPiece'

/*
 * "What is this piece?" from a photo. Brickognize (a free recognition
 * service) compares the photo with every LEGO part it knows and returns its
 * best guesses as BrickLink part and colour ids. We then look each guess up in
 * the collection, so the owner sees straight away which of her sets use it.
 *
 * This is the only part of Find Piece that needs the internet.
 */

export const BRICKOGNIZE_URL = 'https://api.brickognize.com/predict/parts/?predict_color=true'

export interface Guess {
  /** BrickLink part number, e.g. "3001". */
  id: string
  name: string
  imageUrl: string | null
  /** 0 to 1. */
  score: number
  bricklinkUrl: string | null
}

export interface ColourGuess {
  /** BrickLink colour id. */
  blColorId: number
  name: string
  score: number
}

export interface PhotoResult {
  guesses: Guess[]
  colours: ColourGuess[]
}

export class PhotoIdError extends Error {
  constructor(public kind: 'offline' | 'busy' | 'failed', message: string) {
    super(message)
  }
}

interface RawItem { id?: unknown; name?: unknown; img_url?: unknown; score?: unknown; type?: unknown; external_sites?: { name?: string; url?: string }[] }
interface RawColour { id?: unknown; name?: unknown; score?: unknown }

/** Turns Brickognize's answer into our shape, skipping anything malformed. */
export function parseResponse(raw: unknown): PhotoResult {
  const r = (raw ?? {}) as { items?: RawItem[]; colors?: RawColour[] }
  const guesses: Guess[] = (Array.isArray(r.items) ? r.items : [])
    .filter((i) => i && typeof i.id === 'string' && typeof i.score === 'number' && (i.type === undefined || i.type === 'part'))
    .map((i) => ({
      id: i.id as string,
      name: typeof i.name === 'string' ? i.name : (i.id as string),
      imageUrl: typeof i.img_url === 'string' ? i.img_url : null,
      score: i.score as number,
      bricklinkUrl: i.external_sites?.find((s) => s?.name?.toLowerCase() === 'bricklink')?.url ?? null,
    }))
    .sort((a, b) => b.score - a.score)
  const colours: ColourGuess[] = (Array.isArray(r.colors) ? r.colors : [])
    .filter((c) => c && Number.isFinite(Number(c.id)) && typeof c.score === 'number')
    .map((c) => ({ blColorId: Number(c.id), name: typeof c.name === 'string' ? c.name : '', score: c.score as number }))
    .sort((a, b) => b.score - a.score)
  return { guesses, colours }
}

/** Sends the photo to Brickognize. Fails with a plain-language PhotoIdError. */
export async function identifyPhoto(photo: Blob, fetchImpl: typeof fetch = fetch): Promise<PhotoResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new PhotoIdError('offline', 'Photo lookup needs the internet. You can still search by number or browse by shape.')
  const form = new FormData()
  form.append('query_image', photo, 'piece.jpg')
  let res: Response
  try {
    res = await fetchImpl(BRICKOGNIZE_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(45_000) })
  } catch {
    throw new PhotoIdError('failed', "Couldn't reach the photo service. Check your connection and try again.")
  }
  if (res.status === 429 || res.status === 503)
    throw new PhotoIdError('busy', 'The photo service is busy. Wait a few seconds and try again.')
  if (!res.ok) throw new PhotoIdError('failed', `The photo service couldn't read that picture (error ${res.status}). Try another photo.`)
  try {
    return parseResponse(await res.json())
  } catch {
    throw new PhotoIdError('failed', 'The photo service sent back something unexpected. Try again.')
  }
}

/**
 * Phone photos are often 4–12 MB. A 1024 px JPEG is plenty for recognition,
 * uploads in a second on mobile data, and the browser converts iPhone HEIC
 * photos on the way.
 */
export async function shrinkPhoto(file: Blob, maxSide = 1024): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', 0.85),
  )
}

export interface PhotoMatch {
  guess: Guess
  /** The piece in the owner's collection, or null if none of her sets uses it. */
  piece: Piece | null
  /** Our (Rebrickable) colour id for the best colour guess, if we can work it out. */
  colorId: number | null
  colourName: string | null
  colourRgb: string | null
  /** Still to find across her sets, in the guessed colour (or all colours if unknown). */
  remaining: number
}

/**
 * A piece from one of her own sets is much more likely than one she never
 * owned, so it gets a boost. A 40% guess that's in her sets beats a 55% one
 * that isn't; a 90% guess still beats a 40% one.
 */
export const IN_COLLECTION_BOOST = 1.5

/** How many guesses to show. */
export const MAX_MATCHES = 3

/**
 * Looks each guess up in the collection. Brickognize uses BrickLink ids;
 * our parts are stored with Rebrickable numbers and their BrickLink
 * equivalents, so a guess matches a piece if either number fits.
 */
export function matchToCollection(result: PhotoResult, pieces: Map<string, Piece>, lines: SetPart[], colours: RbColor[]): PhotoMatch[] {
  // BrickLink part id → piece family, from what's already in her sets.
  const familyOf = new Map<string, string>()
  for (const l of lines) {
    for (const id of [l.partNum, l.blPartId, l.family]) if (id && !familyOf.has(id.toLowerCase())) familyOf.set(id.toLowerCase(), l.family)
  }
  // BrickLink colour id → our colour, from her sets first, then the full colour list.
  const colourOf = new Map<number, { id: number; name: string; rgb: string }>()
  for (const l of lines) if (l.blColorId !== null && !colourOf.has(l.blColorId)) colourOf.set(l.blColorId, { id: l.colorId, name: l.colorName, rgb: l.colorRgb })
  for (const c of colours) {
    const bl = brickLinkColorId(c)
    if (bl !== null && !colourOf.has(bl)) colourOf.set(bl, { id: c.id, name: c.name, rgb: c.rgb })
  }

  const seen = new Set<string>()
  const out: (PhotoMatch & { rank: number })[] = []
  for (const guess of result.guesses) {
    const family = familyOf.get(guess.id.toLowerCase()) ?? null
    const piece = family ? pieces.get(family) ?? null : null
    // Two guesses can be moulds of the same piece: show it once.
    const key = piece ? `piece:${piece.family}` : `bl:${guess.id}`
    if (seen.has(key)) continue
    seen.add(key)

    // Best colour guess. For a piece in her sets, prefer a guessed colour the piece actually comes in.
    let colour: { id: number; name: string; rgb: string } | null = null
    const known = result.colours.map((c) => colourOf.get(c.blColorId)).filter((c): c is NonNullable<typeof c> => !!c)
    if (piece) colour = known.find((c) => piece.colours.some((pc) => pc.colorId === c.id)) ?? known[0] ?? null
    else colour = known[0] ?? null

    const remaining = !piece ? 0 : colour ? piece.colours.find((c) => c.colorId === colour!.id)?.remaining ?? 0 : piece.remaining
    out.push({
      guess,
      piece,
      colorId: colour?.id ?? null,
      colourName: colour?.name ?? result.colours[0]?.name ?? null,
      colourRgb: colour?.rgb ?? null,
      remaining,
      rank: guess.score * (piece ? IN_COLLECTION_BOOST : 1),
    })
  }
  return out
    .sort((a, b) => b.rank - a.rank)
    .slice(0, MAX_MATCHES)
    .map(({ rank: _rank, ...m }) => m)
}
