import { beforeEach, describe, expect, it } from 'vitest'
import { db, DATA_TABLES } from '../db/schema'
import { addSet } from '../db/sets'
import { extraCount } from '../db/extras'
import { installInto, markOrdered, markReceived, undoInstall } from '../db/missing'
import { planInstall, setTargetQty } from './install'
import { part, sampleSet } from '../db/fixtures'

beforeEach(async () => {
  await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
})

async function setup() {
  const castle = await addSet({ ...sampleSet, name: 'Castle', status: 'Sorting', location: 'Storage' }, [part('3001', 4, 4, 2)])
  const ship = await addSet({ ...sampleSet, name: 'Ship', setNum: '2-1', status: 'Building', location: 'Storage' }, [part('3001', 4, 3, 0)])
  const done = await addSet({ ...sampleSet, name: 'Done', setNum: '3-1' }, [part('3001', 4, 1, 1)])
  const castleLine = (await db.parts.where('setId').equals(castle).toArray())[0]
  await markOrdered([{ setPartId: castleLine.id, qty: 2 }], { vendor: 'BrickLink', orderRef: '', datePlaced: 1, cost: null })
  const rows = await db.missing.toArray()
  await markReceived(rows.map((r) => r.id))
  return { castle, ship, done, castleLine, rows: await db.missing.toArray() }
}
const plan = async (rows: Awaited<ReturnType<typeof setup>>['rows']) =>
  planInstall(rows, await db.parts.toArray(), await db.sets.toArray(), new Map())

describe('planInstall', () => {
  it('suggests the set it was ordered for first, then other sets needing it; skips complete sets', async () => {
    const { rows } = await setup()
    const [g] = await plan(rows)
    expect(g.received).toBe(2)
    expect(g.targets.map((t) => [t.set.name, t.room, t.qty, t.orderedFor])).toEqual([
      ['Castle', 2, 2, true],
      ['Ship', 3, 0, false],
    ])
    expect(g.leftover).toBe(0)
  })

  it('lets the user move pieces between sets; anything unassigned is leftover for Extras', async () => {
    const { rows } = await setup()
    let [g] = await plan(rows)
    const castle = g.targets[0].line.id
    const ship = g.targets[1].line.id
    g = setTargetQty(g, castle, 0)
    expect(g.leftover).toBe(2)
    g = setTargetQty(g, ship, 5) // capped by what was received
    expect(g.targets.map((t) => t.qty)).toEqual([0, 2])
    g = setTargetQty(g, ship, 1)
    expect(g.leftover).toBe(1)
  })
})

describe('installInto', () => {
  it('adds pieces to the chosen sets, leftovers to Extras, and marks the order lines Installed; undo reverses all', async () => {
    const { rows } = await setup()
    let [g] = await plan(rows)
    g = setTargetQty(g, g.targets[0].line.id, 0)
    g = setTargetQty(g, g.targets[1].line.id, 1)
    const res = await installInto({
      rowIds: g.rows.map((r) => r.id),
      allocations: g.targets.map((t) => ({ setPartId: t.line.id, qty: t.qty })),
      extras: { qty: g.leftover, family: g.family, colorId: g.colorId, partName: g.partName, colorName: g.colorName, imageUrl: null },
    })
    const found = async (name: string) => {
      const s = (await db.sets.toArray()).find((x) => x.name === name)!
      return (await db.parts.where('setId').equals(s.id).toArray())[0].qtyFound
    }
    expect([await found('Castle'), await found('Ship')]).toEqual([2, 1])
    expect(await extraCount('3001', 4)).toBe(1)
    expect((await db.missing.toArray()).every((r) => r.status === 'Installed')).toBe(true)
    expect(res.found.map((f) => [f.setName, f.applied])).toEqual([['Ship', 1]])

    await undoInstall(res)
    expect([await found('Castle'), await found('Ship')]).toEqual([2, 0])
    expect(await extraCount('3001', 4)).toBe(0)
    expect((await db.missing.toArray()).every((r) => r.status === 'Received')).toBe(true)
  })
})
