import { describe, expect, it } from 'vitest'
import { ldrawCandidates, ldrawColourCode, ldrawWrapper } from './ldraw'
import type { RbColor } from '../rebrickable/types'

describe('ldraw', () => {
  it('tries the part number, then BrickLink number, then the family', () => {
    expect(ldrawCandidates({ partNum: '3069bpr0001', blPartId: '3069bpr0001', family: '3069b' })).toEqual(['3069bpr0001.dat', '3069b.dat'])
    expect(ldrawCandidates({ partNum: 'X123', blPartId: null })).toEqual(['x123.dat'])
  })

  it('skips anything that is not a plain file name', () => {
    expect(ldrawCandidates({ partNum: '../secret', blPartId: 'a/b' })).toEqual([])
  })

  it('uses the colour code Rebrickable lists, else the same number', () => {
    const colours: RbColor[] = [{ id: 1050, name: 'Coral', rgb: 'FF698F', is_trans: false, external_ids: { LDraw: { ext_ids: [353] } } }]
    expect(ldrawColourCode(1050, colours)).toBe(353)
    expect(ldrawColourCode(4, colours)).toBe(4)
    expect(ldrawColourCode(-1, colours)).toBe(16)
  })

  it('wraps a part in a one-line model', () => {
    expect(ldrawWrapper('3001.dat', 4)).toBe('0 Piece\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat\n')
  })
})
