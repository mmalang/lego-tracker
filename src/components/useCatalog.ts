import { useEffect, useState } from 'react'
import { getClient } from '../rebrickable'
import { loadCatalog } from '../rebrickable/importer'
import type { RbColor } from '../rebrickable/types'

export interface Catalog {
  categoryNames: Map<number, string>
  colors: RbColor[]
}

/** Category names and the colour list from the cached Rebrickable catalogue (works offline once cached). */
export function useCatalog(): Catalog {
  const [cat, setCat] = useState<Catalog>({ categoryNames: new Map(), colors: [] })
  useEffect(() => {
    getClient()
      .then(({ client }) => loadCatalog(client))
      .then(({ categories, colors }) =>
        setCat({
          categoryNames: new Map([...categories.values()].map((c) => [c.id, c.name])),
          colors: [...colors.values()].filter((c) => c.id >= 0).sort((a, b) => a.name.localeCompare(b.name)),
        }),
      )
      .catch(() => undefined) // offline with nothing cached
  }, [])
  return cat
}
