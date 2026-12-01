# Rebuild Tracker

A mobile-first PWA for rebuilding a mixed-up brick collection. Spec: see `SPEC.md`.

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest (data + backup logic)
npm run build    # typecheck + production build with service worker
```

## Status (spec §8 build order)

- [x] **Step 1** — PWA scaffold, Dexie schema, backup export/import, backup reminder, persistent storage request
- [ ] Step 2 — Rebrickable client + Add Set (F1)
- [ ] Step 3 — Collection view + set checklist (F2, F3)
- [ ] Step 4 — Find Piece lookup (F4)
- [ ] Step 5 — Missing pieces, orders, CSV / BrickLink XML (F5)
- [ ] Step 6 — Location, history, settings (F6, F7, F9)
- [ ] Step 7 — Tests, polish, deploy

## Layout

- `src/db/schema.ts` — Dexie tables and indexes (`setParts` has `[partNum+colorId]` and `partNum` for F4)
- `src/db/backup.ts` — versioned JSON backup; restore is a single transaction (all-or-nothing)
- `src/db/activity.ts` — ActivityLog writer; every mutation goes through a repo function that logs
- `src/db/sets.ts` — set create/update/delete + progress calculation
