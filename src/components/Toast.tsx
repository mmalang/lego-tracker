import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

interface ToastData {
  id: number
  text: string
  actionLabel?: string
  onAction?: () => void | Promise<void>
}

const Ctx = createContext<(t: Omit<ToastData, 'id'>) => void>(() => {})

/** One toast at a time, bottom of the screen above the tab bar. Undo lives here. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastData | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((t: Omit<ToastData, 'id'>) => setToast({ ...t, id: Date.now() }), [])

  useEffect(() => {
    if (!toast) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer.current)
  }, [toast])

  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 z-20 mx-auto max-w-xl px-3 pb-[env(safe-area-inset-bottom)]" style={{ bottom: 'calc(5rem + var(--bottom-bar-h, 0px))' }}>
        {toast && (
          <div key={toast.id} className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-xl dark:bg-zinc-100 dark:text-zinc-900">
            <span className="flex-1">{toast.text}</span>
            {toast.onAction && (
              <button className="min-h-11 px-2 font-bold uppercase text-red-300 dark:text-red-700"
                onClick={async () => { setToast(null); await toast.onAction!() }}>
                {toast.actionLabel ?? 'Undo'}
              </button>
            )}
          </div>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useToast = () => useContext(Ctx)

/**
 * For screens with their own bar above the tab bar (e.g. the Missing selection bar):
 * lifts the toast above it so Undo never covers the bar's buttons.
 */
export function useBottomBarSpace(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const root = document.documentElement
    if (!active || !ref.current) {
      root.style.removeProperty('--bottom-bar-h')
      return
    }
    const el = ref.current
    const set = () => root.style.setProperty('--bottom-bar-h', `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty('--bottom-bar-h') }
  }, [ref, active])
}
