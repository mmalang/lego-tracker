# Rebuild Tracker

A mobile-first PWA for rebuilding a mixed-up brick collection. Spec: see `SPEC.md`.

## Run

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest (data, lookup, orders, exports, backup)
npm run e2e      # build + Playwright journey test on a phone-sized screen
npm run build    # typecheck + production build with service worker
```

### On your phone (same Wi-Fi as your computer)

```sh
npm run phone    # prints a "Network:" URL such as http://192.168.1.23:5173
```

Open that Network URL in the phone's browser. Over plain http the app works,
but it can't be installed to the home screen or work offline, and the browser
won't promise to keep its storage. Your data lives on the phone, not the computer.
For the full app (installable, offline), use the GitHub Pages address below.

## Hosting (GitHub Pages)

Every push to `main` runs the tests, builds the app and publishes it to
`https://mmalang.github.io/lego-tracker/` (see `.github/workflows/deploy.yml`).

One-time setup: on GitHub, **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Set data (the catalogue)

Sets are looked up in a copy of [Rebrickable](https://rebrickable.com)'s public data that is
published with the app, so nobody needs an API key and nothing is rate-limited.
`scripts/build-catalog.ts` downloads Rebrickable's CSV files and writes small JSON files
(one per set, one per minifig, part details in 256 shards, and a set list for searching;
layout in `src/catalog/format.ts`). The deploy workflow builds it on every push and every
Monday, so new sets appear within a week. `src/catalog/transport.ts` answers the app's
Rebrickable requests from those files, so the rest of the app is unchanged.

- **BrickLink ids** aren't in the CSV files. Add a repository secret `REBRICKABLE_API_KEY`
  (Settings → Secrets and variables → Actions) and the build fetches them once a week
  (about 70 API requests). Without it, the wanted-list export lists every piece as unmapped.
- **A key saved in the app** is optional: it is used only for sets newer than the catalogue.
- **No catalogue** (e.g. `npm run dev`): the app falls back to live Rebrickable with a key,
  or the made-up sample sets. To try the real catalogue locally: `npm run catalog:dev`
  (writes `public/catalog/`, ignored by git), then `npm run dev`.
- GitHub pauses scheduled workflows after 60 days without commits. If new sets stop
  appearing, run the workflow by hand (Actions → Deploy to GitHub Pages → Run workflow).

## Status (spec §8 build order)

- [x] **Step 1** — PWA scaffold, Dexie schema, backup export/import, backup reminder, persistent storage request
- [x] **Step 1b** — sync-ready ids, device-only API key, soft delete + Recently deleted, merged history, undo-ready counts, Extras
- [x] **Step 2** — Rebrickable client (rate limit, retries, cache), forgiving set lookup with version pick list, minifig parts, BrickLink ids, part families, stickers, bulk add with resume. Runs on made-up sample data until an API key is saved
- [x] **Step 3** — Sets list with search, location chips, status/theme filters and sort; set checklist grouped by shape (or colour) with tap-to-add, +/− stepper, exact counts, undo, Mark all found, status suggestion, spares/stickers toggles, history tab, save pictures for offline
- [x] **Step 4** — Find Piece: search by number or name ("2x4 brick"), browse by shape, colour picker, matches across moulds/prints, best-match order (table/building → sorting → rest, then closest to done), +1 with undo, recently found, Extras. Works offline
- [x] **Step 5** — Missing pieces across all sets (by set / by part, Needed · Ordered · Received totals), orders with split quantities, Received → Installed (adds to found), over-ordered warnings, undo, CSV and BrickLink wanted-list XML (unmapped parts listed), "Complete (missing pieces)" suggestion
- [x] **Step 6** — Overview tab: dashboard (% rebuilt, sets by status, complete / completed this month, pieces missing, open orders), where things are (tap a location to see its sets; search also matches bins), settings grouped under "Settings & data"
- [x] **Step 7** — End-to-end journey test (runs on every push), acceptance check (`docs/acceptance.md`), 44 px tap targets, dark mode review, speed with 60+ sets, phone home-screen icons

- [x] **Photo lookup** — Find Piece → 📷 Photo: Brickognize suggests its top 3 parts and colour; pieces from your sets first, with how many are still needed, one tap to "where does it go". Needs internet

Next release: see [`BACKLOG.md`](BACKLOG.md) (cloud sync and sign-in first).

## Layout

- `src/db/schema.ts` — Dexie tables and indexes (`setParts` has `[partNum+colorId]` and `partNum` for F4)
- `src/db/backup.ts` — versioned JSON backup; restore is a single transaction (all-or-nothing)
- `src/db/activity.ts` — ActivityLog writer; every mutation goes through a repo function that logs
- `src/db/sets.ts` — set create/update/soft-delete, found counts (with undo) + progress
- `src/db/secrets.ts` — device-only Rebrickable API key (never in code, backups, history or sync)
- `src/db/extras.ts` — loose pieces that belong to no set

## API key
Optional (see *Set data* above). Enter it in the app under **More → Rebrickable API key**. Never put it in the code or a `.env` file:
anything Vite bundles is readable by anyone who opens the site.
