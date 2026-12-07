import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { backupIsOverdue } from '../db/backup'
import { getSetting } from '../db/meta'

/** A small reminder that only shows when a backup is overdue. Tapping it opens Backup. */
export function BackupPill({ onOpenBackup }: { onOpenBackup: () => void }) {
  const state = useLiveQuery(async () => ({
    hasData: (await db.sets.count()) > 0 || (await db.extras.count()) > 0,
    last: await getSetting('lastBackupAt'),
  }))
  if (!state || !backupIsOverdue(state.last, state.hasData)) return null
  const days = state.last === null ? null : Math.floor((Date.now() - state.last) / 86_400_000)
  return (
    <button
      onClick={onOpenBackup}
      aria-label={days === null ? 'No backup yet. Back up now' : `Last backup was ${days} days ago. Back up now`}
      className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-100 px-3 text-[13px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
      {days === null ? 'No backup' : `Backup ${days}d`}
    </button>
  )
}
