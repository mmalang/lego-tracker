import { useRef, useState, type ReactNode } from 'react'

/** How far (px) a row must be dragged before letting go asks to delete. */
export const SWIPE_TRIGGER = 90
/** Swipes that start this close to the left edge are left to iPhone's own "go back" gesture. */
const EDGE = 24

/**
 * A row you can swipe to the right to delete. Dragging shows a red Delete
 * area behind it; letting go past SWIPE_TRIGGER calls onDelete (which asks
 * first). Up-and-down scrolling still works, and a short drag snaps back.
 */
export function SwipeToDelete({ children, onDelete, label }: { children: ReactNode; onDelete: () => void; label: string }) {
  const [dx, setDx] = useState(0)
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null)
  const swiped = useRef(false)

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.clientX < EDGE) return
    start.current = { x: e.clientX, y: e.clientY, horizontal: null }
    swiped.current = false
  }
  function onPointerMove(e: React.PointerEvent) {
    const s = start.current
    if (!s) return
    const mx = e.clientX - s.x
    const my = e.clientY - s.y
    // Decide once whether this is a sideways swipe or a scroll.
    if (s.horizontal === null && Math.hypot(mx, my) > 8) {
      s.horizontal = Math.abs(mx) > Math.abs(my) * 1.3 && mx > 0
      if (s.horizontal) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    if (s.horizontal) setDx(Math.max(0, Math.min(mx, 160)))
  }
  function onPointerEnd() {
    const s = start.current
    start.current = null
    if (!s?.horizontal) return
    swiped.current = true
    const go = dx >= SWIPE_TRIGGER
    setDx(0)
    if (go) onDelete()
  }

  return (
    <div className="relative overflow-hidden">
      <div aria-hidden="true" className="absolute inset-0 flex items-center gap-2 bg-red-600 pl-5 font-semibold text-white"
        style={{ opacity: dx > 0 ? 1 : 0 }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        {dx >= SWIPE_TRIGGER ? 'Release to delete' : 'Delete'}
      </div>
      <div
        className="relative bg-white touch-pan-y dark:bg-zinc-950"
        style={{ transform: `translateX(${dx}px)`, transition: start.current?.horizontal ? 'none' : 'transform 180ms ease-out' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
        // A swipe shouldn't also open the set.
        onClickCapture={(e) => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false } }}
        data-swipe-label={label}
      >
        {children}
      </div>
    </div>
  )
}
