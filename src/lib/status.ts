/*
 * One colour per set status, used for the dot in the Sets list, the label on
 * a set's page and the Overview legend. Each step is lighter or darker than
 * its neighbours too, so they can be told apart without seeing colour.
 */
export interface StatusLook {
  /** Short label for tight spaces. */
  short: string
  /** Dot and progress-bar colour. */
  dot: string
  /** Text colour that reads on the page background. */
  text: string
  /** Soft background for a label. */
  chip: string
}

const LOOKS: Record<string, StatusLook> = {
  'Not started': { short: 'Not started', dot: 'bg-zinc-400 dark:bg-zinc-500', text: 'text-zinc-600 dark:text-zinc-400', chip: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  Sorting: { short: 'Sorting', dot: 'bg-amber-500', text: 'text-amber-800 dark:text-amber-300', chip: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  Building: { short: 'Building', dot: 'bg-blue-600 dark:bg-blue-500', text: 'text-blue-800 dark:text-blue-300', chip: 'bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200' },
  'Complete (missing pieces)': { short: 'Missing pieces', dot: 'bg-orange-600 dark:bg-orange-500', text: 'text-orange-800 dark:text-orange-300', chip: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
  Complete: { short: 'Complete', dot: 'bg-green-700 dark:bg-green-500', text: 'text-green-800 dark:text-green-300', chip: 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200' },
}

export function statusLook(status: string): StatusLook {
  return LOOKS[status] ?? LOOKS['Not started']
}

/** "In progress (table)" is long for a phone: say "On the table". */
export function locationLabel(location: string): string {
  return location === 'In progress (table)' ? 'On the table' : location
}
