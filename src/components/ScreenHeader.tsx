import type { ReactNode } from 'react'
import { BackupPill } from './BackupPill'

/** Big title, a one-line summary under it, and the backup reminder (plus any extra buttons) on the right. */
export function ScreenHeader({ title, subtitle, onOpenBackup, children }: { title: string; subtitle?: ReactNode; onOpenBackup: () => void; children?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="title">{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <BackupPill onOpenBackup={onOpenBackup} />
        {children}
      </div>
    </div>
  )
}
