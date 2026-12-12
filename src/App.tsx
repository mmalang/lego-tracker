import { useEffect, useState } from 'react'
import { TabBar, type Tab } from './components/TabBar'
import { ToastProvider } from './components/Toast'
import { PartViewerProvider } from './components/PartViewer'
import { requestPersistentStorage } from './db/backup'
import { setSetting } from './db/meta'
import { purgeDeletedSets } from './db/sets'
import { db } from './db/schema'
import { getQueue, runQueue } from './rebrickable/bulk'
import { getClient } from './rebrickable'
import { SetsScreen } from './screens/SetsScreen'
import { FindPieceScreen } from './screens/FindPieceScreen'
import { MissingScreen } from './screens/MissingScreen'
import { MoreScreen, SettingsScreen } from './screens/MoreScreen'

export default function App() {
  const [tab, setTab] = useState<Tab>('sets')
  const [settings, setSettings] = useState(false)

  // Settings opens over the current tab; the phone's back gesture closes it.
  useEffect(() => {
    const onPop = () => setSettings(!!history.state?.settings)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const openSettings = () => { history.pushState({ settings: true }, ''); setSettings(true); window.scrollTo(0, 0) }
  const closeSettings = () => { if (history.state?.settings) history.back(); else setSettings(false) }
  const changeTab = (t: Tab) => { if (settings) closeSettings(); setTab(t); window.scrollTo(0, 0) }

  useEffect(() => {
    requestPersistentStorage().then((granted) => setSetting('persistGranted', granted))
    purgeDeletedSets()
    // Carry on with a pasted list that was interrupted when the app closed.
    getQueue().then(async (q) => { if (q) runQueue((await getClient()).client) })
  }, [])

  return (
    <ToastProvider>
    <PartViewerProvider>
    <div className="mx-auto flex min-h-full max-w-xl flex-col">
      <main className="flex-1 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-28">
        {settings ? (
          <SettingsScreen onBack={closeSettings} />
        ) : (
          <>
            {tab === 'sets' && <SetsScreen onOpenBackup={openSettings} />}
            {tab === 'find' && <FindPieceScreen onOpenBackup={openSettings} />}
            {tab === 'missing' && <MissingScreen onOpenBackup={openSettings} />}
            {tab === 'more' && (
              <MoreScreen
                onOpenSettings={openSettings}
                onShowLocation={async (location) => {
                  const cur = (await db.meta.get('collectionFilter'))?.value as Record<string, unknown> | undefined
                  await db.meta.put({ key: 'collectionFilter', value: { ...cur, location, status: null, theme: null, query: '' } })
                  setTab('sets')
                }}
                onShowMissing={() => setTab('missing')}
              />
            )}
          </>
        )}
      </main>
      <TabBar active={tab} onChange={changeTab} />
    </div>
    </PartViewerProvider>
    </ToastProvider>
  )
}
