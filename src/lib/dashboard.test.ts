import { beforeEach, describe, expect, it } from 'vitest'
import { db, DATA_TABLES } from '../db/schema'
import { addSet, adjustFound, updateSet, deleteSet } from '../db/sets'
import { markOrdered } from '../db/missing'
import { adjustExtra } from '../db/extras'
import { buildDashboard } from './dashboard'
import { part, sampleSet } from '../db/fixtures'

beforeEach(async () => {
  await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
})

const load = async (now?: Date) =>
  buildDashboard(await db.sets.toArray(), await db.parts.toArray(), await db.missing.toArray(), await db.orders.toArray(), await db.history.toArray(),
    (await db.extras.toArray()).reduce((n, e) => n + e.qty, 0), now)

describe('buildDashboard', () => {
  it('summarises progress, completions this month, missing pieces, open orders, Extras and locations', async () => {
    const a = await addSet({ ...sampleSet, name: 'A', location: 'Display', subLocation: 'Living room shelf' }, [part('3001', 4, 4, 0)])
    const b = await addSet({ ...sampleSet, name: 'B', location: 'Storage', subLocation: 'Bin 3' }, [part('3001', 4, 6, 3)])
    await addSet({ ...sampleSet, name: 'C', location: 'Storage', subLocation: 'Bin 3' }, [part('3003', 4, 10, 1)])
    const gone = await addSet({ ...sampleSet, name: 'Deleted' }, [part('3001', 4, 99, 0)])
    await deleteSet(gone)

    const aLine = (await db.parts.where('setId').equals(a).toArray())[0]
    await adjustFound(aLine.id, 4)
    await updateSet(a, { status: 'Complete' })
    const bLine = (await db.parts.where('setId').equals(b).toArray())[0]
    await markOrdered([{ setPartId: bLine.id, qty: 2 }], { vendor: 'BrickLink', orderRef: '', datePlaced: 1, cost: null })
    await adjustExtra({ partNum: '3005', colorId: 1, partName: 'Brick 1 x 1', colorName: 'Blue', imageUrl: null }, 3)

    const d = await load()
    expect(d.sets).toBe(3)
    expect([d.piecesFound, d.piecesNeeded]).toEqual([8, 20])
    expect(d.pctRebuilt).toBeCloseTo(0.4)
    expect([d.completeSets, d.completeThisMonth]).toEqual([1, 1])
    expect(d.missing).toEqual({ needed: 10, ordered: 2, received: 0, total: 12 })
    expect(d.openOrders).toEqual({ count: 1, pieces: 2 })
    expect(d.extras).toBe(3)
    expect(d.byLocation.find((l) => l.location === 'Storage')).toEqual({ location: 'Storage', count: 2, subLocations: [{ name: 'Bin 3', count: 2 }] })

    // Next month, the completion no longer counts as "this month".
    const next = new Date(); next.setMonth(next.getMonth() + 1)
    expect((await load(next)).completeThisMonth).toBe(0)
  })

  it('is all zeros for an empty collection', async () => {
    const d = await load()
    expect([d.sets, d.piecesNeeded, d.pctRebuilt, d.missing.total, d.openOrders.count]).toEqual([0, 0, 0, 0, 0])
  })
})
