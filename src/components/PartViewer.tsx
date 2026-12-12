import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PartImage, Swatch } from './PartImage'
import { useCatalog } from './useCatalog'
import { ldrawCandidates, ldrawColourCode } from '../lib/ldraw'

// three.js is big: load it only when someone opens the 3D tab.
const Part3D = lazy(() => import('./Part3D'))

export interface ViewablePart {
  partNum: string
  blPartId?: string | null
  family?: string | null
  partName: string
  imageUrl: string | null
  colorId?: number | null
  colorName?: string | null
  colorRgb?: string | null
}

const Ctx = createContext<(p: ViewablePart) => void>(() => undefined)
export const useOpenPart = () => useContext(Ctx)

/** Wrap the app once; then any picture can open the big view with useOpenPart() or <ViewablePartImage>. */
export function PartViewerProvider({ children }: { children: ReactNode }) {
  const [part, setPart] = useState<ViewablePart | null>(null)
  const open = useCallback((p: ViewablePart) => {
    history.pushState({ ...history.state, partViewer: true }, '') // the phone's back gesture closes it
    setPart(p)
  }, [])
  useEffect(() => {
    const onPop = () => { if (!history.state?.partViewer) setPart(null) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const close = useCallback(() => { if (history.state?.partViewer) history.back(); else setPart(null) }, [])
  return (
    <Ctx.Provider value={open}>
      {children}
      {part && <PartViewer part={part} onClose={close} />}
    </Ctx.Provider>
  )
}

/** A part picture you can tap to see it big, or in 3D. */
export function ViewablePartImage({ part, size, showColour = true }: { part: ViewablePart; size?: number; showColour?: boolean }) {
  const open = useOpenPart()
  return (
    <button type="button" className="shrink-0 rounded-xl" onClick={(e) => { e.stopPropagation(); open(part) }}
      aria-label={`View ${part.partName}${part.colorName ? `, ${part.colorName}` : ''} larger`}>
      <PartImage url={part.imageUrl} rgb={showColour ? part.colorRgb ?? undefined : undefined} size={size} />
    </button>
  )
}

function PartViewer({ part, onClose }: { part: ViewablePart; onClose: () => void }) {
  const [view, setView] = useState<'picture' | '3d'>(part.imageUrl ? 'picture' : '3d')
  const { colors } = useCatalog()
  const candidates = useMemo(() => ldrawCandidates(part), [part])
  const colourCode = useMemo(() => (part.colorId != null ? ldrawColourCode(part.colorId, colors) : 71), [part.colorId, colors])
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden' // the page behind doesn't scroll while the viewer is open
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/60 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={part.partName}
        className="mx-auto flex w-full max-w-xl flex-1 flex-col overflow-hidden rounded-3xl bg-white dark:bg-zinc-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 p-4 pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl leading-tight font-bold">{part.partName}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-zinc-600 dark:text-zinc-400">
              <span>{part.partNum}</span>
              {part.colorName && <span className="inline-flex items-center gap-1.5">{part.colorRgb && <Swatch rgb={part.colorRgb} size={12} />}{part.colorName}</span>}
            </p>
          </div>
          <button ref={closeRef} className="btn-secondary h-11 w-11 shrink-0 px-0" onClick={onClose} aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <div className="relative mx-4 min-h-0 flex-1 overflow-hidden rounded-2xl bg-zinc-50 dark:bg-zinc-950">
          {view === 'picture' ? (
            part.imageUrl ? <ZoomImage url={part.imageUrl} alt={part.partName} /> : <p className="p-6 text-center text-sm text-zinc-500">No picture for this piece.</p>
          ) : (
            <Suspense fallback={<p className="grid h-full place-items-center text-sm text-zinc-500">Loading 3D viewer…</p>}>
              <Part3D candidates={candidates} colourCode={colourCode} />
            </Suspense>
          )}
        </div>

        <div className="space-y-2 p-4 pt-3">
          <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist" aria-label="View">
            {(['picture', '3d'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                className={`min-h-11 rounded-lg text-sm font-semibold ${view === v ? 'bg-white shadow-sm dark:bg-zinc-700' : 'text-zinc-600 dark:text-zinc-400'}`}>
                {v === 'picture' ? 'Picture' : '3D'}
              </button>
            ))}
          </div>
          <p className="text-center text-xs text-zinc-500">
            {view === 'picture' ? 'Pinch or double-tap to zoom.' : <>Drag to turn, pinch to zoom. 3D model from the <a className="underline" href="https://www.ldraw.org" target="_blank" rel="noreferrer">LDraw</a> parts library.</>}
          </p>
        </div>
      </div>
    </div>
  )
}

/** A picture that fills the box; pinch or double-tap to zoom, drag to move around when zoomed. */
function ZoomImage({ url, alt }: { url: string; alt: string }) {
  const [t, setT] = useState({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; scale: number } | null>(null)
  const lastTap = useRef(0)

  const clamp = (s: number) => Math.min(5, Math.max(1, s))
  function onDown(e: React.PointerEvent) {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: t.scale }
    } else if (pointers.current.size === 1) {
      const now = Date.now()
      if (now - lastTap.current < 300) setT((v) => (v.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }))
      lastTap.current = now
    }
  }
  function onMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const scale = clamp((pinch.current.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist)
      setT((v) => ({ ...v, scale, ...(scale === 1 ? { x: 0, y: 0 } : {}) }))
    } else if (pointers.current.size === 1) {
      setT((v) => (v.scale > 1 ? { ...v, x: v.x + e.clientX - prev.x, y: v.y + e.clientY - prev.y } : v))
    }
  }
  function onUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
  }

  return (
    <div className="absolute inset-0 touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <img src={url} alt={alt} draggable={false} className="h-full w-full object-contain p-4"
        style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.scale})`, transition: pinch.current ? 'none' : 'transform 150ms ease-out', imageRendering: t.scale > 2 ? 'auto' : undefined }} />
    </div>
  )
}
