/** Part picture from Rebrickable's CDN, or a small brick outline in the part's colour. */
export function PartImage({ url, rgb, size = 48 }: { url: string | null; rgb?: string; size?: number }) {
  return (
    <div className="grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200 dark:ring-zinc-700" style={{ width: size, height: size }}>
      {url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
      ) : (
        <svg viewBox="0 0 40 30" width={size * 0.65} aria-hidden="true">
          <rect x="2" y="10" width="36" height="18" rx="2" fill={rgb ? `#${rgb}` : '#d4d4d8'} stroke="#0003" />
          <rect x="7" y="4" width="9" height="7" rx="1.5" fill={rgb ? `#${rgb}` : '#d4d4d8'} stroke="#0003" />
          <rect x="24" y="4" width="9" height="7" rx="1.5" fill={rgb ? `#${rgb}` : '#d4d4d8'} stroke="#0003" />
        </svg>
      )}
    </div>
  )
}

export const Swatch = ({ rgb, size = 22 }: { rgb: string; size?: number }) => (
  <span className="inline-block shrink-0 rounded-md ring-1 ring-black/20" style={{ width: size, height: size, background: `#${rgb}` }} />
)
