import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { backupIsOverdue } from '../db/backup'
import { getSetting } from '../db/meta'

export function BackupBanner({ onOpenBackup }: { onOpenBackup: () => void }) {
  const state = useLiveQuery(async () => ({
    hasData: (await db.sets.count()) > 0 || (await db.extras.count()) > 0,
    last: await getSetting('lastBackupAt'),
  }))
  if (!state || !backupIsOverdue(state.last, state.hasData)) return null
  return (
    <div role="alert" className="mb-4 flex items-center gap-3 rounded-2xl bg-amber-100 p-3 text-amber-950 dark:bg-amber-900/40 dark:text-amber-100">
      <p className="flex-1 text-sm">
        {state.last === null
          ? 'You haven’t backed up yet.'
          : `Last backup was ${Math.floor((Date.now() - state.last) / 86_400_000)} days ago.`}{' '}
        A backup keeps your progress safe if this phone or browser is lost.
      </p>
      <button className="btn-primary shrink-0" onClick={onOpenBackup}>Back up</button>
    </div>
  )
}
