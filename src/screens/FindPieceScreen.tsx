import { ViewablePartImage } from '../components/PartViewer'
import { ScreenHeader } from '../components/ScreenHeader'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type LegoSet, type SetPart } from '../db/schema'
import { adjustFound, progressOf } from '../db/sets'
import { adjustExtra, extraCount } from '../db/extras'
import { buildPieces, categoriesInUse, countableLines, findMatches, searchPieces, type Match, type Piece } from '../lib/findPiece'
import { useCatalog } from '../components/useCatalog'
import { useToast } from '../components/Toast'
import { PartImage, Swatch } from '../components/PartImage'
import { identifyPhoto, matchToCollection, PhotoIdError, shrinkPhoto, type PhotoMatch } from '../lib/photoId'

type View =
  | { kind: 'home' }
  | { kind: 'category'; categoryId: number | null }
  | { kind: 'piece'; family: string; colorId: number | null; otherColours?: boolean }
  | { kind: 'photo' }

type PhotoState =
  | { status: 'loading'; previewUrl: string }
  | { status: 'done'; previewUrl: string; matches: PhotoMatch[] }
  | { status: 'error'; previewUrl: string; message: string }

const RECENT_KEY = 'recentPieces'
interface Recent { family: string; colorId: number }

/** Everything the lookup needs, read once per change. Works offline: no network involved. */
function useCollection() {
  return useLiveQuery(async () => {
    const sets = (await db.sets.toArray()).filter((s) => s.deletedAt === null)
    const parts = await db.parts.toArray()
    const lines = countableLines(parts, sets)
    const bySet = new Map<string, SetPart[]>()
    for (const p of parts) (bySet.get(p.setId) ?? bySet.set(p.setId, []).get(p.setId)!).push(p)
    const progress = new Map(sets.map((s) => [s.id, progressOf(bySet.get(s.id) ?? []).pct]))
    const recent = ((await db.meta.get(RECENT_KEY))?.value as Recent[] | undefined) ?? []
    return { sets, lines, progress, recent }
  })
}

export function FindPieceScreen({ onOpenBackup }: { onOpenBackup: () => void }) {
  const data = useCollection()
  const { categoryNames, colors } = useCatalog()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<View>({ kind: 'home' })
  const pieces = useMemo(() => (data ? buildPieces(data.lines) : new Map<string, Piece>()), [data])
  const [photo, setPhoto] = useState<PhotoState | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  // Forward steps go into browser history so the phone's back gesture steps back.
  const go = (v: View) => { history.pushState({ find: v }, ''); setView(v); window.scrollTo(0, 0) }
  // Picking a colour refines the same step, so one back gesture still leaves the piece.
  const replace = (v: View) => { history.replaceState({ find: v }, ''); setView(v) }
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setView((e.state?.find as View | undefined) ?? { kind: 'home' })
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const back = () => history.back()

  if (!data) return null
  if (data.sets.length === 0) {
    return (
      <section>
        <h1 className="title mb-4">Find Piece</h1>
        <p className="card text-zinc-500">Add your sets first (Sets → Add set). Find Piece then shows which of your sets each loose piece belongs to.</p>
      </section>
    )
  }

  async function onPhoto(file: File | undefined) {
    if (!file || !data) return
    if (photo) URL.revokeObjectURL(photo.previewUrl)
    const previewUrl = URL.createObjectURL(file)
    setPhoto({ status: 'loading', previewUrl })
    if (view.kind !== 'photo') go({ kind: 'photo' })
    try {
      const small = await shrinkPhoto(file).catch(() => file) // if the browser can't shrink it, send it as it is
      const result = await identifyPhoto(small)
      setPhoto({ status: 'done', previewUrl, matches: matchToCollection(result, pieces, data.lines, colors) })
    } catch (e) {
      setPhoto({ status: 'error', previewUrl, message: e instanceof PhotoIdError ? e.message : 'Something went wrong reading that photo. Try again.' })
    }
  }
  const takePhoto = () => cameraRef.current?.click()
  const cameraInput = (
    <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-hidden="true" tabIndex={-1}
      onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
  )

  if (view.kind === 'photo') {
    return (
      <>
        {cameraInput}
        <PhotoView
          state={photo}
          onBack={back}
          onRetake={takePhoto}
          onPick={(m) => m.piece && go({ kind: 'piece', family: m.piece.family, colorId: m.colorId ?? (m.piece.colours.length === 1 ? m.piece.colours[0].colorId : null) })}
        />
      </>
    )
  }

  if (view.kind === 'piece') {
    const piece = pieces.get(view.family)
    if (!piece) return <BackOnly onBack={back} text="That piece is no longer in any of your sets." />
    return (
      <PieceView
        piece={piece}
        colorId={view.colorId}
        showOtherColours={!!view.otherColours}
        colors={colors}
        data={data}
        onBack={back}
        onColour={(colorId) => replace({ kind: 'piece', family: piece.family, colorId })}
        onOtherColours={() => replace({ kind: 'piece', family: piece.family, colorId: null, otherColours: true })}
      />
    )
  }

  const results = searchPieces(pieces.values(), query)
  const inCategory = view.kind === 'category' ? [...pieces.values()].filter((p) => p.categoryId === view.categoryId) : []

  return (
    <section className="space-y-4">
      <ScreenHeader title="Find Piece" onOpenBackup={onOpenBackup} />
      {cameraInput}
      <div className="flex gap-2">
        <div className="min-w-0 flex-1"><SearchBox value={query} onChange={setQuery} /></div>
        <button className="btn-secondary min-h-11 shrink-0 px-3" onClick={takePhoto} aria-label="Identify a piece from a photo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg> Photo
        </button>
      </div>

      {query.trim() ? (
        results.length ? (
          <PieceGrid pieces={results} onPick={(p) => go({ kind: 'piece', family: p.family, colorId: p.colours.length === 1 ? p.colours[0].colorId : null })} />
        ) : (
          <p className="card text-sm text-zinc-500">
            No piece matching <b>{query}</b> is in any of your sets. Try fewer words, the number printed inside the piece, or browse by shape below.
          </p>
        )
      ) : view.kind === 'category' ? (
        <>
          <button className="btn-secondary min-h-11 px-3" onClick={back}>‹ All shapes</button>
          <h2 className="text-lg font-bold">{categoryNames.get(view.categoryId ?? -1) ?? 'Other parts'}</h2>
          <PieceGrid pieces={inCategory.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name))}
            onPick={(p) => go({ kind: 'piece', family: p.family, colorId: p.colours.length === 1 ? p.colours[0].colorId : null })} />
        </>
      ) : (
        <>
          <RecentRow recent={data.recent} pieces={pieces} onPick={(r) => go({ kind: 'piece', family: r.family, colorId: r.colorId })} />
          <div>
            <h2 className="mb-2 font-display text-lg font-semibold">Browse by shape</h2>
            <div className="grid grid-cols-2 gap-2">
              {categoriesInUse(pieces.values()).map((c) => (
                <button key={String(c.categoryId)} className="card flex items-center gap-3 p-3 text-left" onClick={() => go({ kind: 'category', categoryId: c.categoryId })}>
                  <PartImage url={c.imageUrl} size={44} />
                  <span className="min-w-0">
                    <span className="line-clamp-2 block text-sm leading-snug font-semibold break-words">{categoryNames.get(c.categoryId ?? -1) ?? 'Other parts'}</span>
                    <span className="block text-xs text-zinc-600 dark:text-zinc-400">{c.pieces} {c.pieces === 1 ? 'shape' : 'shapes'} · {c.remaining.toLocaleString()} to find</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function PhotoView({ state, onBack, onRetake, onPick }: { state: PhotoState | null; onBack: () => void; onRetake: () => void; onPick: (m: PhotoMatch) => void }) {
  const toast = useToast()
  if (!state) return <BackOnly onBack={onBack} text="Take a photo of the piece to identify it." />

  async function toExtras(m: PhotoMatch) {
    if (m.colorId === null) return
    const piece = { partNum: m.guess.id, colorId: m.colorId, partName: m.guess.name, colorName: m.colourName ?? '', imageUrl: m.guess.imageUrl }
    if (!(await adjustExtra(piece, 1))) return
    toast({ text: `+1 ${m.guess.name}, ${m.colourName} → Extras`, onAction: () => adjustExtra(piece, -1).then(() => undefined) })
  }

  return (
    <section className="space-y-4">
      <div className="flex gap-2">
        <button className="btn-secondary min-h-11 px-3" onClick={onBack}>‹ Back</button>
        <button className="btn-secondary min-h-11 px-3" onClick={onRetake}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg> New photo</button>
      </div>
      <div className="flex items-center gap-3">
        <img src={state.previewUrl} alt="Your photo" className="h-32 w-32 shrink-0 rounded-xl bg-zinc-100 object-contain ring-1 ring-zinc-200 dark:bg-zinc-800 dark:ring-zinc-700" />
        <div>
          <h1 className="text-xl font-bold leading-tight">{state.status === 'loading' ? 'Looking at your piece…' : state.status === 'error' ? "Couldn't identify it" : 'Best matches'}</h1>
          {state.status === 'done' && <p className="text-sm text-zinc-500">Pieces from your sets are listed first. Tap one to see where it goes.</p>}
        </div>
      </div>

      {state.status === 'loading' && <p className="card animate-pulse text-sm text-zinc-500">Comparing with every LEGO part. This takes a few seconds.</p>}
      {state.status === 'error' && <p className="card text-sm">{state.message}</p>}

      {state.status === 'done' && (state.matches.length === 0 ? (
        <p className="card text-sm text-zinc-500">No match found. Try again with the piece on its own on a plain, light background, filling most of the photo.</p>
      ) : (
        <ul className="space-y-2">
          {state.matches.map((m, i) => (
            <li key={m.guess.id}>
              <div className={`card flex gap-3 ${i === 0 && m.piece ? 'ring-2 ring-red-600' : ''}`}>
                <ViewablePartImage size={64}
                  part={{ partNum: m.guess.id, blPartId: m.guess.id, family: m.piece?.family, partName: m.guess.name, imageUrl: m.guess.imageUrl ?? m.piece?.imageUrl ?? null, colorId: m.colorId, colorName: m.colourName, colorRgb: m.colourRgb }} />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold leading-tight">{m.guess.name}</div>
                  <div className="text-xs text-zinc-500">
                    {m.guess.id} · {Math.round(m.guess.score * 100)}% match
                    {m.colourName && <> · <span className="inline-flex items-center gap-1 align-middle">{m.colourRgb && <Swatch rgb={m.colourRgb} size={10} />}{m.colourName}?</span></>}
                  </div>
                  {m.piece ? (
                    <>
                      <div className="text-sm">
                        In {m.piece.setCount} of your sets · {m.remaining > 0 ? <b className="text-red-600">{m.remaining} still needed</b> : <span className="text-zinc-500">none needed{m.colourName ? ` in ${m.colourName}` : ''}</span>}
                      </div>
                      <button className={i === 0 ? 'btn-primary min-h-11 w-full' : 'btn-secondary min-h-11 w-full'} onClick={() => onPick(m)}>Where does it go?</button>
                    </>
                  ) : (
                    <>
                      <div className="text-sm text-zinc-500">Not in any of your sets.</div>
                      <div className="flex gap-2">
                        {m.colorId !== null && <button className="btn-secondary min-h-11 flex-1 px-2" onClick={() => toExtras(m)}>+1 to Extras</button>}
                        {m.guess.bricklinkUrl && <a className="btn-secondary min-h-11 flex-1 px-2 text-center" href={m.guess.bricklinkUrl} target="_blank" rel="noreferrer">BrickLink ↗</a>}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ))}

      <p className="text-xs text-zinc-500">
        Photos are sent to Brickognize, a free LEGO recognition service, and aren't kept in this app. Best results: one piece, plain light background, good light.
      </p>
    </section>
  )
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), []) // spec: opens ready to type
  return (
    <input ref={ref} className="input text-lg" type="search" inputMode="search" enterKeyHint="search"
      placeholder="Part number or name, e.g. 3001" aria-label="Find a piece"
      value={value} onChange={(e) => onChange(e.target.value)} />
  )
}

function PieceGrid({ pieces, onPick }: { pieces: Piece[]; onPick: (p: Piece) => void }) {
  return (
    <ul className="grid grid-cols-2 gap-2">
      {pieces.map((p) => (
        <li key={p.family}>
          <button className="card flex h-full w-full flex-col items-center gap-2 p-3 text-center" onClick={() => onPick(p)}>
            <PartImage url={p.imageUrl} size={72} />
            <span className="text-sm font-semibold leading-tight">{p.name}</span>
            <span className="text-xs text-zinc-500">
              {p.partNums.slice(0, 2).join(', ')}{p.partNums.length > 2 ? '…' : ''}
              <br />
              {p.remaining > 0 ? `${p.remaining} to find · ` : '✓ all found · '}{p.colours.length} colour{p.colours.length === 1 ? '' : 's'}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function RecentRow({ recent, pieces, onPick }: { recent: Recent[]; pieces: Map<string, Piece>; onPick: (r: Recent) => void }) {
  const items = recent.map((r) => ({ r, p: pieces.get(r.family), c: pieces.get(r.family)?.colours.find((c) => c.colorId === r.colorId) })).filter((x) => x.p && x.c)
  if (!items.length) return null
  return (
    <div>
      <h2 className="mb-2 font-display text-lg font-semibold">Recently found</h2>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map(({ r, p, c }) => (
          <button key={`${r.family}:${r.colorId}`} className="card flex w-24 shrink-0 flex-col items-center gap-1 p-2 text-center" onClick={() => onPick(r)}>
            <PartImage url={c!.imageUrl ?? p!.imageUrl} rgb={c!.rgb} size={52} />
            <span className="line-clamp-2 text-xs font-medium leading-tight">{p!.name}</span>
            <span className="flex items-center gap-1 text-[11px] text-zinc-500"><Swatch rgb={c!.rgb} size={10} />{c!.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function BackOnly({ onBack, text }: { onBack: () => void; text: string }) {
  return (
    <section className="space-y-4">
      <button className="btn-secondary min-h-11 px-3" onClick={onBack}>‹ Back</button>
      <p className="card text-zinc-500">{text}</p>
    </section>
  )
}

interface PieceViewProps {
  piece: Piece
  colorId: number | null
  showOtherColours: boolean
  colors: { id: number; name: string; rgb: string }[]
  data: { sets: LegoSet[]; lines: SetPart[]; progress: Map<string, number> }
  onBack: () => void
  onColour: (colorId: number) => void
  onOtherColours: () => void
}

function PieceView({ piece, colorId, showOtherColours, colors, data, onBack, onColour, onOtherColours }: PieceViewProps) {
  const toast = useToast()
  const colour = piece.colours.find((c) => c.colorId === colorId)
  const catalogColour = colors.find((c) => c.id === colorId)
  const matches = colorId === null ? [] : findMatches(data.lines, data.sets, piece.family, colorId, data.progress)
  const needed = matches.filter((m) => m.remaining > 0)
  const complete = matches.filter((m) => m.remaining === 0)
  const colourName = colour?.name ?? catalogColour?.name ?? ''
  const colourRgb = colour?.rgb ?? catalogColour?.rgb ?? 'cccccc'
  const extras = useLiveQuery(() => (colorId === null ? 0 : extraCount(piece.family, colorId)), [piece.family, colorId])

  async function remember() {
    if (colorId === null) return
    const cur = ((await db.meta.get(RECENT_KEY))?.value as Recent[] | undefined) ?? []
    const next = [{ family: piece.family, colorId }, ...cur.filter((r) => !(r.family === piece.family && r.colorId === colorId))].slice(0, 12)
    await db.meta.put({ key: RECENT_KEY, value: next })
  }

  async function found(m: Match) {
    const applied = await adjustFound(m.line.id, 1)
    if (!applied) return
    await remember()
    toast({
      text: `+1 ${piece.name}, ${colourName} → ${m.set.name} (${m.line.qtyFound + 1}/${m.line.qtyNeeded})`,
      onAction: () => adjustFound(m.line.id, -1).then(() => undefined),
    })
  }

  async function toExtras(delta: number) {
    if (colorId === null) return
    const applied = await adjustExtra({ partNum: piece.family, colorId, partName: piece.name, colorName: colourName, imageUrl: colour?.imageUrl ?? piece.imageUrl }, delta)
    if (!applied) return
    await remember()
    if (applied > 0)
      toast({
        text: `+1 ${piece.name}, ${colourName} → Extras`,
        onAction: () => adjustExtra({ partNum: piece.family, colorId, partName: piece.name, colorName: colourName, imageUrl: null }, -1).then(() => undefined),
      })
  }

  return (
    <section className="space-y-4">
      <button className="btn-secondary min-h-11 px-3" onClick={onBack}>‹ Back</button>

      <div className="flex items-center gap-3">
        <ViewablePartImage size={88} showColour={colorId !== null}
          part={{ partNum: piece.partNums[0] ?? piece.family, family: piece.family, partName: piece.name, imageUrl: colour?.imageUrl ?? piece.imageUrl, colorId, colorName: colorId === null ? null : colourName, colorRgb: colorId === null ? null : colourRgb }} />
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-tight">{piece.name}</h1>
          <p className="text-sm text-zinc-500">{piece.partNums.join(', ')}</p>
          <p className="text-sm text-zinc-500">In {piece.setCount} of your sets</p>
        </div>
      </div>

      <div>
        <h2 className="mb-2 font-bold">{colorId === null ? 'Which colour is it?' : 'Colour'}</h2>
        <div className="flex flex-wrap gap-2">
          {piece.colours.map((c) => (
            <button key={c.colorId} onClick={() => onColour(c.colorId)} aria-pressed={c.colorId === colorId}
              className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium ring-1 ${c.colorId === colorId ? 'bg-zinc-900 text-white ring-zinc-900 dark:bg-zinc-100 dark:text-zinc-900' : 'bg-white ring-zinc-300 dark:bg-zinc-900 dark:ring-zinc-700'}`}>
              <Swatch rgb={c.rgb} />
              {c.name}
              {c.remaining > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{c.remaining}</span>}
            </button>
          ))}
          <button onClick={onOtherColours} className="min-h-11 rounded-xl px-3 text-sm font-medium text-zinc-500 ring-1 ring-dashed ring-zinc-300 dark:ring-zinc-700">
            Other colour…
          </button>
        </div>
      </div>

      {showOtherColours && (
        <div className="card">
          <p className="mb-2 text-sm text-zinc-500">Colours this piece isn't used in by any of your sets. Pick one to put it in Extras.</p>
          <div className="flex max-h-72 flex-wrap gap-2 overflow-y-auto">
            {colors.filter((c) => !piece.colours.some((x) => x.colorId === c.id)).map((c) => (
              <button key={c.id} onClick={() => onColour(c.id)} className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm ring-1 ring-zinc-300 dark:ring-zinc-700">
                <Swatch rgb={c.rgb} size={18} />{c.name}
              </button>
            ))}
            {!colors.length && <p className="text-sm text-zinc-500">The colour list isn't available offline yet.</p>}
          </div>
        </div>
      )}

      {colorId !== null && (
        <>
          {needed.length > 0 ? (
            <div className="space-y-2">
              <h2 className="font-bold">Still needed · {needed.length} {needed.length === 1 ? 'set' : 'sets'}</h2>
              {needed.map((m, i) => <MatchCard key={m.line.id} m={m} primary={i === 0} onFound={() => found(m)} />)}
            </div>
          ) : (
            <p className="card font-semibold">
              {matches.length ? `Every set with ${colourName} ${piece.name} already has all it needs.` : `None of your sets uses ${piece.name} in ${colourName}.`}
              <span className="mt-1 block text-sm font-normal text-zinc-500">You can put it in Extras below.</span>
            </p>
          )}

          {complete.length > 0 && (
            <div className="space-y-2">
              <h2 className="font-bold text-zinc-500">Already complete · {complete.length}</h2>
              {complete.map((m) => (
                <div key={m.line.id} className="card flex items-center gap-3 opacity-60">
                  <span className="flex-1 text-sm"><b>{m.set.name}</b> · {m.line.qtyNeeded} of {m.line.qtyNeeded}{groupLabel(m)}</span>
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-green-600 text-sm font-bold text-white">✓</span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2" aria-label="Extras">
            <h2 className="font-bold">Extras</h2>
            <div className="card space-y-3">
              <p className="text-sm text-zinc-500">
                Pieces that don't belong in any of your sets. Counting them here means you won't need to look them up again.
              </p>
              <div className="flex items-center gap-3">
                <span className="flex-1 text-sm">
                  {extras ? <>You have <b>{extras}</b> {piece.name}, {colourName} in Extras.</> : <>None in Extras yet.</>}
                </span>
                {!!extras && <button className="btn-secondary min-h-11 px-3" onClick={() => toExtras(-1)} aria-label="One less in Extras">−</button>}
              </div>
              <button className={needed.length ? 'btn-secondary w-full' : 'btn-primary w-full'} onClick={() => toExtras(1)}>+1 to Extras</button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function groupLabel(m: Match): string {
  return m.line.group !== 'set' ? ` · ${m.line.group}` : m.line.partNum !== m.line.family ? ` · ${m.line.partNum}` : ''
}

function MatchCard({ m, primary, onFound }: { m: Match; primary: boolean; onFound: () => void }) {
  const where = m.set.location === 'In progress (table)' ? 'On the table' : m.set.location
  return (
    <div className={`card ${primary ? 'ring-2 ring-red-600' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{m.set.name}</div>
          <div className="text-xs text-zinc-500">{m.set.setNum} · {m.set.status} · {where}{m.set.subLocation ? ` · ${m.set.subLocation}` : ''}{groupLabel(m)}</div>
        </div>
        {primary && <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950 dark:text-red-200">Best match</span>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-sm">Found <b>{m.line.qtyFound}</b> of {m.line.qtyNeeded} · <b className="text-red-600">{m.remaining} needed</b></span>
        <button className={primary ? 'btn-primary min-w-28' : 'btn-secondary min-w-28'} onClick={onFound}>+1 Found</button>
      </div>
    </div>
  )
}
