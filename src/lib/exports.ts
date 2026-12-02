import type { MissingLine } from '../db/missing'

export interface WantedItem {
  blPartId: string
  blColorId: number
  qty: number
  partName: string
  colorName: string
}

export interface WantedList {
  items: WantedItem[]
  /** Lines with no BrickLink part or colour number: listed for adding by hand. */
  unmapped: { partNum: string; partName: string; colorName: string; qty: number; setName: string }[]
}

/**
 * What to put on a BrickLink wanted list: pieces still Needed (not already on
 * order), merged across sets by BrickLink part + colour.
 */
export function buildWantedList(lines: MissingLine[], include: 'needed' | 'needed+ordered' = 'needed'): WantedList {
  const merged = new Map<string, WantedItem>()
  const unmapped: WantedList['unmapped'] = []
  for (const l of lines) {
    const qty = include === 'needed' ? l.needed : l.needed + l.ordered
    if (qty <= 0) continue
    const { blPartId, blColorId } = l.line
    if (!blPartId || blColorId === null || blColorId === undefined) {
      unmapped.push({ partNum: l.line.partNum, partName: l.line.partName, colorName: l.line.colorName, qty, setName: l.set.name })
      continue
    }
    const key = `${blPartId}|${blColorId}`
    const cur = merged.get(key)
    if (cur) cur.qty += qty
    else merged.set(key, { blPartId, blColorId, qty, partName: l.line.partName, colorName: l.line.colorName })
  }
  const items = [...merged.values()].sort((a, b) => a.blPartId.localeCompare(b.blPartId, undefined, { numeric: true }) || a.blColorId - b.blColorId)
  return { items, unmapped }
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/**
 * BrickLink wanted-list upload format (Want → Upload on bricklink.com):
 * one ITEM per part+colour, ITEMTYPE P (part), MINQTY = how many wanted.
 */
export function toBrickLinkXml(list: WantedList): string {
  const items = list.items
    .map((i) => `  <ITEM>\n    <ITEMTYPE>P</ITEMTYPE>\n    <ITEMID>${xml(i.blPartId)}</ITEMID>\n    <COLOR>${i.blColorId}</COLOR>\n    <MINQTY>${i.qty}</MINQTY>\n  </ITEM>`)
    .join('\n')
  return `<INVENTORY>\n${items}\n</INVENTORY>\n`
}

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s
}

/** One row per set + part + colour, with where each shortfall stands. */
export function toCsv(lines: MissingLine[]): string {
  const header = ['Set number', 'Set name', 'Part number', 'Part name', 'Colour', 'BrickLink part', 'BrickLink colour', 'Missing', 'Needed', 'Ordered', 'Received']
  const rows = [...lines]
    .sort((a, b) => a.set.name.localeCompare(b.set.name) || a.line.partName.localeCompare(b.line.partName))
    .map((l) => [l.set.setNum, l.set.name, l.line.partNum, l.line.partName, l.line.colorName, l.line.blPartId ?? '', l.line.blColorId ?? '', l.shortfall, l.needed, l.ordered, l.received])
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
