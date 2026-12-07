import { describe, expect, it, vi } from 'vitest'
import { buildPieces, countableLines } from './findPiece'
import { BRICKOGNIZE_URL, identifyPhoto, matchToCollection, parseResponse, PhotoIdError, type PhotoResult } from './photoId'
import type { LegoSet, SetPart } from '../db/schema'
import type { RbColor } from '../rebrickable/types'
import { part, sampleSet } from '../db/fixtures'

const set = (id: string): LegoSet => ({ ...sampleSet, id, setNum: `${id}-1`, createdAt: 0, updatedAt: 0, deletedAt: null })
let n = 0
const line = (partNum: string, colorId: number, needed: number, found: number, extra: Partial<SetPart> = {}): SetPart => ({
  ...part(partNum, colorId, needed, found), id: `l${n++}`, setId: 'a', partName: 'Brick 2 x 4', ...extra,
})

const lines = countableLines(
  [
    line('3001', 4, 4, 1, { blColorId: 5, colorName: 'Red', colorRgb: 'C91A09' }),
    line('3001', 15, 2, 2, { blColorId: 1, colorName: 'White', colorRgb: 'FFFFFF' }),
    // Rebrickable number differs from BrickLink's.
    line('3069b', 4, 3, 0, { partName: 'Tile 1 x 2', family: '3069', blPartId: '3069', blColorId: 5, colorName: 'Red' }),
  ],
  [set('a')],
)
const pieces = buildPieces(lines)
const catalog: RbColor[] = [
  { id: 1, name: 'Blue', rgb: '0055BF', is_trans: false, external_ids: { BrickLink: { ext_ids: [7] } } },
]
const guess = (id: string, score: number) => ({ id, name: `Part ${id}`, imageUrl: null, score, bricklinkUrl: null })

describe('parseResponse', () => {
  it('keeps parts, sorts by score and reads colours', () => {
    const r = parseResponse({
      listing_id: 'x',
      items: [
        { id: '3001', name: 'Brick 2 x 4', img_url: 'u', score: 0.4, type: 'part', external_sites: [{ name: 'bricklink', url: 'https://bl/3001' }] },
        { id: '3003', name: 'Brick 2 x 2', score: 0.8, type: 'part' },
        { id: '75192', name: 'A set', score: 0.9, type: 'set' },
        null,
        { name: 'no id', score: 1 },
      ],
      colors: [{ id: '5', name: 'Red', score: 0.9 }, { id: 'nope', score: 1 }],
    })
    expect(r.guesses.map((g) => g.id)).toEqual(['3003', '3001'])
    expect(r.guesses[1].bricklinkUrl).toBe('https://bl/3001')
    expect(r.colours).toEqual([{ blColorId: 5, name: 'Red', score: 0.9 }])
  })

  it('copes with an empty or odd answer', () => {
    expect(parseResponse(null)).toEqual({ guesses: [], colours: [] })
    expect(parseResponse({ items: 'x' })).toEqual({ guesses: [], colours: [] })
  })
})

describe('matchToCollection', () => {
  it('finds pieces by BrickLink number and maps the colour to ours', () => {
    const r: PhotoResult = { guesses: [guess('3069', 0.7)], colours: [{ blColorId: 5, name: 'Red', score: 0.9 }] }
    const [m] = matchToCollection(r, pieces, lines, catalog)
    expect(m.piece?.family).toBe('3069')
    expect(m.colorId).toBe(4)
    expect(m.remaining).toBe(3)
  })

  it('puts pieces from her sets ahead of close guesses she never owned', () => {
    const r: PhotoResult = { guesses: [guess('9999', 0.55), guess('3001', 0.4)], colours: [] }
    expect(matchToCollection(r, pieces, lines, catalog).map((m) => m.guess.id)).toEqual(['3001', '9999'])
  })

  it('still trusts a much stronger guess', () => {
    const r: PhotoResult = { guesses: [guess('9999', 0.9), guess('3001', 0.4)], colours: [] }
    const ms = matchToCollection(r, pieces, lines, catalog)
    expect(ms.map((m) => m.guess.id)).toEqual(['9999', '3001'])
    expect(ms[0].piece).toBeNull()
    expect(ms[1].remaining).toBe(3) // no colour guess: all colours
  })

  it("prefers a guessed colour the piece really comes in", () => {
    const r: PhotoResult = { guesses: [guess('3001', 0.6)], colours: [{ blColorId: 7, name: 'Blue', score: 0.6 }, { blColorId: 1, name: 'White', score: 0.3 }] }
    const [m] = matchToCollection(r, pieces, lines, catalog)
    expect(m.colorId).toBe(15)
    expect(m.remaining).toBe(0) // all whites found
  })

  it('uses the full colour list for pieces not in her sets', () => {
    const r: PhotoResult = { guesses: [guess('9999', 0.6)], colours: [{ blColorId: 7, name: 'Blue', score: 0.6 }] }
    const [m] = matchToCollection(r, pieces, lines, catalog)
    expect(m).toMatchObject({ piece: null, colorId: 1, colourName: 'Blue' })
  })

  it('shows a piece once even when several moulds are guessed', () => {
    const r: PhotoResult = { guesses: [guess('3069', 0.5), guess('3069b', 0.4)], colours: [] }
    expect(matchToCollection(r, pieces, lines, catalog)).toHaveLength(1)
  })

  it('shows at most three', () => {
    const r: PhotoResult = { guesses: Array.from({ length: 9 }, (_, i) => guess(`x${i}`, 0.1)), colours: [] }
    expect(matchToCollection(r, pieces, lines, catalog)).toHaveLength(3)
  })
})

describe('identifyPhoto', () => {
  const photo = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })

  it('posts the photo and parses the answer', async () => {
    const f = vi.fn(async () => Response.json({ items: [{ id: '3001', name: 'Brick', score: 0.9 }] }))
    const r = await identifyPhoto(photo, f as unknown as typeof fetch)
    expect(r.guesses[0].id).toBe('3001')
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(BRICKOGNIZE_URL)
    expect((init.body as FormData).get('query_image')).toBeInstanceOf(Blob)
  })

  it('explains a busy service', async () => {
    const f = vi.fn(async () => new Response('busy', { status: 429 }))
    await expect(identifyPhoto(photo, f as unknown as typeof fetch)).rejects.toMatchObject({ kind: 'busy' })
  })

  it('explains a network failure', async () => {
    const f = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const err = await identifyPhoto(photo, f as unknown as typeof fetch).catch((e) => e)
    expect(err).toBeInstanceOf(PhotoIdError)
    expect(err.kind).toBe('failed')
  })
})
