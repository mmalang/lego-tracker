import { useEffect, useState } from 'react'
import { BackupBanner } from './components/BackupBanner'
import { TabBar, type Tab } from './components/TabBar'
import { ToastProvider } from './components/Toast'
import { requestPersistentStorage } from './db/backup'
import { setSetting } from './db/meta'
import { purgeDeletedSets } from './db/sets'
import { db } from './db/schema'
import { getQueue, runQueue } from './rebrickable/bulk'
import { getClient } from './rebrickable'
import { SetsScreen } from './screens/SetsScreen'
import { FindPieceScreen } from './screens/FindPieceScreen'
import { MissingScreen } from './screens/MissingScreen'
import { MoreScreen } from './screens/MoreScreen'

export default function App() {
  const [tab, setTab] = useState<Tab>('sets')

  useEffect(() => {
    requestPersistentStorage().then((granted) => setSetting('persistGranted', granted))
    purgeDeletedSets()
    // Carry on with a pasted list that was interrupted when the app closed.
    getQueue().then(async (q) => { if (q) runQueue((await getClient()).client) })
  }, [])

  return (
    <ToastProvider>
    <div className="mx-auto flex h-full max-w-xl flex-col">
      <main className="flex-1 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-24">
        <BackupBanner onOpenBackup={() => setTab('more')} />
        {tab === 'sets' && <SetsScreen />}
        {tab === 'find' && <FindPieceScreen />}
        {tab === 'missing' && <MissingScreen />}
        {tab === 'more' && (
          <MoreScreen
            onShowLocation={async (location) => {
              const cur = (await db.meta.get('collectionFilter'))?.value as Record<string, unknown> | undefined
              await db.meta.put({ key: 'collectionFilter', value: { ...cur, location, status: null, theme: null, query: '' } })
              setTab('sets')
            }}
            onShowMissing={() => setTab('missing')}
          />
        )}
      </main>
      <TabBar active={tab} onChange={setTab} />
    </div>
    </ToastProvider>
  )
}
