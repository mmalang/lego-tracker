import { beforeEach, describe, expect, it } from 'vitest'
import { db, DATA_TABLES } from './schema'
import { addSet, adjustFound } from './sets'
import { sampleSet, part } from './fixtures'
import { cancelLine, cancelOrder, computeMissing, groupByPart, markInstalled, markOrdered, markReceived, totals, unmarkInstalled, unmarkReceived } from './missing'
import { buildWantedList, toBrickLinkXml, toCsv } from '../lib/exports'

beforeEach(async () => {
  await Promise.all(DATA_TABLES.map((t) => db.table(t).clear()))
})

async function setup() {
  const a = await addSet({ ...sampleSet, name: 'Castle' }, [
    part('3001', 4, 5, 2, { blPartId: '3001', blColorId: 5, partName: 'Brick 2 x 4', colorName: 'Red' }),
    part('3069b', 15, 2, 2, { blPartId: '3069', blColorId: 1 }), // complete
    part('3004', 4, 1, 0, { isSpare: true }),
    part('stk', 15, 1, 0, { isSticker: true }),
    part('3023', 9999, 2, 0, { blPartId: '3023', blColorId: null, colorName: 'Glitter Teal' }),
  ])
  const b = await addSet({ ...sampleSet, name: 'Ship', setNum: '2-1' }, [
    part('3001', 4, 2, 0, { blPartId: '3001', blColorId: 5, partName: 'Brick 2 x 4', colorName: 'Red' }),
  ])
  return { a, b }
}
const load = async () => computeMissing(await db.parts.toArray(), await db.sets.toArray(), await db.missing.toArray())
const lineOf = async (setId: string, partNum: string) => (await db.parts.where('setId').equals(setId).toArray()).find((p) => p.partNum === partNum)!

describe('computeMissing', () => {
  it('lists shortfalls, skipping complete lines, spares, stickers and deleted sets', async () => {
    const { a } = await setup()
    const m = await load()
    expect(m.map((x) => [x.set.name, x.line.partNum, x.needed]).sort()).toEqual([['Castle', '3001', 3], ['Castle', '3023', 2], ['Ship', '3001', 2]])
    await db.sets.update(a, { deletedAt: Date.now() })
    expect((await load()).map((x) => x.set.name)).toEqual(['Ship'])
  })
})

describe('Needed → Ordered → Received → Installed', () => {
  it('splits a shortfall across orders and installs into the set', async () => {
    const { a } = await setup()
    const brick = await lineOf(a, '3001')
    const o1 = await markOrdered([{ setPartId: brick.id, qty: 2 }], { vendor: 'BrickLink', orderRef: 'BL-1', datePlaced: 1, cost: 3.5 })
    await markOrdered([{ setPartId: brick.id, qty: 1 }], { vendor: 'LEGO Pick a Brick', orderRef: '', datePlaced: 2, cost: null })
    let l = (await load()).find((x) => x.line.id === brick.id)!
    expect([l.needed, l.ordered, l.received]).toEqual([0, 3, 0])

    const rows1 = await db.missing.where('orderId').equals(o1).toArray()
    await markReceived(rows1.map((r) => r.id))
    expect((await db.orders.get(o1))?.status).toBe('Received')
    l = (await load()).find((x) => x.line.id === brick.id)!
    expect([l.needed, l.ordered, l.received]).toEqual([0, 1, 2])

    const done = await markInstalled(rows1.map((r) => r.id))
    expect((await db.parts.get(brick.id))?.qtyFound).toBe(4)
    l = (await load()).find((x) => x.line.id === brick.id)!
    expect([l.shortfall, l.needed, l.ordered, l.received]).toEqual([1, 0, 1, 0])

    await unmarkInstalled(done)
    expect((await db.parts.get(brick.id))?.qtyFound).toBe(2)
    await unmarkReceived(rows1.map((r) => r.id))
    expect((await db.orders.get(o1))?.status).toBe('Placed')
  })

  it('flags pieces on order that are no longer needed, and cancelling a line clears it', async () => {
    const { b } = await setup()
    const brick = await lineOf(b, '3001')
    await markOrdered([{ setPartId: brick.id, qty: 2 }], { vendor: 'BrickLink', orderRef: '', datePlaced: 1, cost: null })
    await adjustFound(brick.id, 1) // one turned up in the pile after ordering
    let l = (await load()).find((x) => x.line.id === brick.id)!
    expect([l.shortfall, l.needed, l.overOrdered]).toEqual([1, 0, 1])
    const [row] = await db.missing.toArray()
    await cancelLine(row.id)
    l = (await load()).find((x) => x.line.id === brick.id)!
    expect([l.needed, l.ordered, l.overOrdered]).toEqual([1, 0, 0])
  })

  it('cancelling a whole order removes its lines', async () => {
    const { a } = await setup()
    const o = await markOrdered([{ setPartId: (await lineOf(a, '3001')).id, qty: 3 }], { vendor: 'Other', orderRef: '', datePlaced: 1, cost: null })
    await cancelOrder(o)
    expect(await db.missing.count()).toBe(0)
    expect(totals(await load())).toEqual({ needed: 7, ordered: 0, received: 0 })
  })
})

describe('groupByPart', () => {
  it('merges the same part and colour across sets', async () => {
    await setup()
    const g = groupByPart(await load())
    const red = g.find((x) => x.partNum === '3001')!
    expect([red.needed, red.lines.length]).toEqual([5, 2])
  })
})

describe('exports', () => {
  it('builds a BrickLink wanted list of Needed pieces, merged by BrickLink ids, with unmapped lines listed', async () => {
    const { a } = await setup()
    await markOrdered([{ setPartId: (await lineOf(a, '3001')).id, qty: 1 }], { vendor: 'BrickLink', orderRef: '', datePlaced: 1, cost: null })
    const list = buildWantedList(await load())
    expect(list.items).toEqual([{ blPartId: '3001', blColorId: 5, qty: 4, partName: 'Brick 2 x 4', colorName: 'Red' }])
    expect(list.unmapped.map((u) => [u.partNum, u.qty])).toEqual([['3023', 2]])
    expect(buildWantedList(await load(), 'needed+ordered').items[0].qty).toBe(5)
    expect(toBrickLinkXml(list)).toBe(
      '<INVENTORY>\n  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>3001</ITEMID>\n    <COLOR>5</COLOR>\n    <MINQTY>4</MINQTY>\n  </ITEM>\n</INVENTORY>\n',
    )
  })

  it('escapes XML and CSV special characters', async () => {
    await addSet({ ...sampleSet, name: 'Tom, "Jerry" & Co' }, [part('a&b<1>', 4, 1, 0, { blPartId: 'a&b<1>', blColorId: 5, partName: '=SUM(A1)' })])
    const lines = await load()
    expect(toBrickLinkXml(buildWantedList(lines))).toContain('<ITEMID>a&amp;b&lt;1&gt;</ITEMID>')
    const csv = toCsv(lines)
    expect(csv).toContain('"Tom, ""Jerry"" & Co"')
    expect(csv).toContain(`"'=SUM(A1)"`) // spreadsheet formula injection neutralised
  })
})
