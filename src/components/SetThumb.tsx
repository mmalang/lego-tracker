/** Set picture, or a neutral brick placeholder when there is none (sample data, offline). */
export function SetThumb({ url, size = 64 }: { url: string | null; size?: number }) {
  return (
    <div className="grid shrink-0 place-items-center overflow-hidden rounded-[10px] bg-zinc-100 dark:bg-zinc-800" style={{ width: size, height: size }}>
      {url ? (
        // Fixed pixel size: Safari mis-sizes a percentage height inside a grid cell.
        <img src={url} alt="" loading="lazy" className="block object-contain" style={{ width: size, height: size }} />
      ) : (
        <svg viewBox="0 0 40 30" width={size * 0.6} aria-hidden="true">
          <rect x="2" y="10" width="36" height="18" rx="2" className="fill-zinc-300 dark:fill-zinc-600" />
          <rect x="7" y="4" width="9" height="7" rx="1.5" className="fill-zinc-300 dark:fill-zinc-600" />
          <rect x="24" y="4" width="9" height="7" rx="1.5" className="fill-zinc-300 dark:fill-zinc-600" />
        </svg>
      )}
    </div>
  )
}
