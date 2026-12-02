export type Tab = 'sets' | 'find' | 'missing' | 'more'

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'sets', label: 'Sets', icon: 'M4 7h16v12H4zM7 4h3v3H7zm7 0h3v3h-3z' },
  { id: 'find', label: 'Find Piece', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4.35-4.35' },
  { id: 'missing', label: 'Missing', icon: 'M12 8v5m0 3h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' },
  { id: 'more', label: 'Overview', icon: 'M4 20V10m6 10V4m6 16v-7m4 7H2' },
]

export function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
      <ul className="mx-auto grid max-w-xl grid-cols-4">
        {TABS.map((t) => (
          <li key={t.id}>
            <button
              onClick={() => onChange(t.id)}
              aria-current={active === t.id ? 'page' : undefined}
              className={`flex min-h-16 w-full flex-col items-center justify-center gap-1 text-xs font-medium ${
                active === t.id ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'
              }`}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d={t.icon} />
              </svg>
              {t.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
