import type { NewPart, NewSet } from './sets'

export const sampleSet: NewSet = {
  setNum: '10294-1',
  name: 'Sample Ship',
  theme: 'Icons',
  year: 2021,
  imageUrl: null,
  numParts: 3,
  owner: 'Shared',
  status: 'Sorting',
  location: 'In progress (table)',
  subLocation: 'Bin 3',
  notes: '',
  source: 'manual',
}

export const part = (partNum: string, colorId: number, qtyNeeded: number, qtyFound = 0, extra: Partial<NewPart> = {}): NewPart => ({
  partNum,
  colorId,
  colorName: 'Red',
  colorRgb: 'C91A09',
  partName: `Part ${partNum}`,
  partCategoryId: 11,
  imageUrl: null,
  qtyNeeded,
  qtyFound,
  isSpare: false,
  isSticker: false,
  group: 'set',
  family: partNum,
  blPartId: partNum,
  blColorId: 5,
  ...extra,
})
