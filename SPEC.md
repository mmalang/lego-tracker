# LEGO Rebuild Tracker — Product & Technical Spec

## 1. Summary
A mobile-first web app for tracking the rebuilding of a home LEGO collection whose pieces are all mixed together. It helps one user (the owner) to:

1. Log every set in the collection and track how far along each rebuild is.
2. Record missing pieces per set and whether replacements have been ordered or received.
3. **Find out which set(s) a loose piece belongs to**, so the user doesn't have to remember. This is the core feature.
4. Track where each finished set lives: storage or on display.

The sorting and rebuilding project is expected to take **6–8 months**, so the data has to last at least that long, keep a history, and survive lost phones or cleared browsers.

## 2. Users & context
- **One user** (the parent). The child who co-owns the sets doesn't have a phone. No accounts, sharing or multi-user features are needed.
- Used mainly **on a phone, at the sorting table**, often with one hand and LEGO pieces nearby. Buttons should be large and flows short.
- Used now and then over many months, so it has to be easy to pick up again after weeks away.

## 3. Core concepts (domain model)

| Entity | Key fields |
|---|---|
| **Set** | id, set number (e.g. `10294-1`), name, theme, year, image URL, total part count, status, location, notes, created/updated timestamps |
| **SetPart** (inventory line) | set id, part number, color id, part name, image URL, quantity needed, quantity found, is spare (bool) |
| **MissingPiece** | derived from SetPart where found < needed, plus: order status, order source, order date, received date, notes |
| **Order** | id, vendor (BrickLink / LEGO Pick a Brick / other), order ref, date placed, status, cost (optional), linked missing-piece ids |
| **ActivityLog** | timestamp, entity type, entity id, action, before/after summary (this is the history) |

**Set status:** `Not started → Sorting → Building → Complete (missing pieces) → Complete`

**Set location:** `Storage | Display | In progress (table)` plus an optional free-text sub-location such as "Bin 3" or "Living room shelf".

**Missing piece order status:** `Needed → Ordered → Received → Installed`

## 4. Features

### 4.1 Must have (MVP)
**F1. Add a set by set number**
- User types a set number **or keywords** (e.g. "fire station"). Numbers resolve directly (with a version pick list); keywords use Rebrickable's search on set names and numbers and show the newest 25 matches to pick from. The app then fetches the set details and full parts inventory from the **Rebrickable API** and stores them locally.
- Manual entry is available if the set isn't found or the user is offline.
- The set number entry should be forgiving: `10294` should resolve to `10294-1`.

**F2. Collection view**
- A list or grid of sets with image, name, status chip, location chip and a progress bar (parts found ÷ parts needed).
- Filter by status, location and theme. Search by name or number.
- Sort by recently updated, name or % complete.

**F3. Set detail & part checklist**
- Inventory grouped by part category (Bricks, Plates, Slopes, Tiles…), then by part shape, then color, with part images. *(Changed from color-first: the owner sorts loose pieces by shape. A toggle can switch to color-first.)*
- Tap a part to mark +1 found. Long-press or use a stepper to set the exact count.
- "Mark all found" for when a set turns out to be complete.
- Spare parts are hidden by default.

**F4. "Where does this piece go?" lookup (core feature)**
- Search by part number, by part name keyword ("2x4 brick"), or browse visually by category (shape), then color.
- Results list **only sets in the user's collection** that use that part/color, showing for each: set name, quantity needed, quantity already found, and whether it's still needed.
- Sort so sets that **still need** the piece come first.
- From a result, one tap marks the piece as found in that set.
- Must work offline once set inventories are cached.

**F5. Missing pieces list**
- A list across all sets of parts still not found, grouped by set or by part.
- Mark individual pieces or a selection as Ordered, attaching vendor, order ref and date. Then mark them Received, then Installed. **Installing asks which sets the pieces go into** (suggesting the set they were ordered for first, then other sets needing the same piece and colour); anything not placed goes to Extras.
- Export the missing list as CSV and as a **BrickLink wanted-list XML** so it can be uploaded to order pieces.

**F6. Location tracking**
- Set location and sub-location on each set.
- Summary view showing counts on display, in storage and in progress, with a tap-through to each list.

**F7. History**
- Every change is written to ActivityLog.
- Per-set timeline on the set detail screen.
- ~~Global "Recent activity" feed.~~ Moved to `BACKLOG.md`.

**F8. Data safety**
- All data is stored locally (IndexedDB) so the app works offline.
- **Export / Import full backup** as one JSON file, versioned for schema migrations. Backups never contain the API key.
- Show a reminder banner if no backup has been made in 14 days.
- Ask for persistent storage (`navigator.storage.persist()`) so the browser is less likely to clear the data.

**F9. Settings**
- Field for the Rebrickable API key, stored locally. The key is never in the code or the repository, never in backup files, and never in the history log (see §10).
- Backup/restore and "clear all data" (with confirmation).

### 4.2 Should have (after MVP)
- **Dashboard (moved into this release, step 6):** overall % rebuilt, sets complete this month, pieces still missing, open orders.
- Photo per set (taken with the phone camera) showing the actual build or storage bin.
- Bulk add sets by pasting a list of set numbers.
- Sync with the user's Rebrickable collection (import their set list).

### 4.3 Could have / later
- Identify a part from a photo (e.g. the Brickognize API).
- Cloud sync between devices.
- A kid-friendly "view only" mode for showing completed sets.

### 4.4 Out of scope
- Multiple users, accounts, social features.
- Price tracking or set valuation.
- Native iOS/Android apps.

## 5. Technical approach (recommended — Claude Code may propose alternatives)
- **Type:** Progressive Web App (installable to the home screen, works offline).
- **Stack:** Vite + React + TypeScript; Tailwind for styling.
- **Storage:** IndexedDB via **Dexie.js**. Local-first, no backend in the MVP.
- **External data:** Rebrickable API v3 (`/lego/sets/{set_num}/`, `/lego/sets/{set_num}/parts/`, `/lego/parts/`, `/lego/colors/`).
  - Cache all responses locally. Handle pagination and rate limits (about 1 request/sec, with backoff).
  - The API key is entered by the user and kept on the device. That's acceptable for a single-user personal app.
- **Hosting:** GitHub Pages from the public repo `mmalang/lego-tracker`, published automatically on every push to `main`.
- **Testing:** Vitest for data and logic; Playwright for one happy-path test (add set → mark parts → lookup → missing list → export).

### Indexing for the lookup (F4)
Keep a compound index on SetPart `[partNum+colorId]` and on `partNum` so the lookup returns quickly, even with tens of thousands of inventory lines.

## 6. UX notes
- Mobile-first layout at 375px width; tap targets at least 44px.
- Bottom tab bar with four tabs: **Sets · Find Piece · Missing · More**.
- Find Piece should open with the search field already focused.
- Use part images and LEGO color swatches throughout, because recognizing a piece by sight is faster than reading its number.
- Undo toast for every count change, since mis-taps are likely.
- Light and dark mode.

## 7. Acceptance criteria (MVP)
1. I can add a real set (e.g. `75192-1`) by number and see its full inventory with images.
2. I can search a part number and see every set **I own** that uses it, with still-needed ones first.
3. Marking a piece found from the lookup updates that set's progress immediately.
4. The missing pieces list is correct across all sets, and pieces can move through Needed → Ordered → Received → Installed.
5. I can export the missing list as a BrickLink XML that BrickLink's wanted-list upload accepts.
6. Each set shows its location, and I can filter by Storage/Display.
7. After closing the browser, going offline and reopening, all data is still there and lookup still works.
8. A backup exported on one phone can be imported into a fresh browser and everything is restored, including history.

## 8. Build order for Claude Code
*(Revised after the design review — see `docs/design-review.md`.)*
1. ✅ Scaffold the PWA, data schema (Dexie) and backup export/import.
1b. Data foundations: string ids (ready for sync later), soft delete + Recently deleted, merged history entries, undo, Extras table, API key kept out of backups.
2. Rebrickable client + Add Set (F1): access check, colours + categories, set lookup with version pick list, parts + minifigs, BrickLink ids, part families, request queue, **bulk add**.
3. Collection view + shape-grouped checklist (F2, F3), sticker toggle, status suggestions, offline images.
4. Find Piece (F4): shape grid, part families, allocation order, Extras.
5. Missing pieces + orders + exports (F5): split quantities, reconciliation, CSV + BrickLink XML.
6. Location summary, **dashboard**, settings tidy-up (F6, F9). The global "Recent activity" feed is moved to the backlog; per-set history stays.
7. Tests, polish and deploy.

Cloud sync (Dexie Cloud) + email sign-in is **out of this release**: see `BACKLOG.md`.

Pause for review after steps 1b, 4 and 7.

## 9. Open questions (answered)
- ~~Should the son's and the parent's sets be tracked separately (owner tag), or as one shared collection?~~ One shared collection, no owner field.
- Roughly how many sets? (This affects whether a first-time bulk import is worth adding to the MVP.)
- Preferred host: ~~GitHub Pages, Netlify or Vercel?~~ GitHub Pages.
- Is it okay to sign up for a free Rebrickable account for the API key?

## 10. Decisions (after design review)
- **Storage:** local-first with JSON export/import in this release. Cloud sync (Dexie Cloud + email sign-in) is in `BACKLOG.md` for the next release; the schema is already sync-ready so no data migration is needed.
- **API key protection:** the Rebrickable key is entered in the app and stored only on the device, in a local-only record. It is never written to the source code, the repository, `.env` files that get bundled, backup files or the history log. The settings field is masked and has a "Remove key" button. Automated tests check backups and history never contain it. (When cloud sync arrives, decide whether the key syncs or stays per device.)
- **Owner:** removed. One shared collection with no owner field in the app (the stored field is left empty).
- **Collection size:** about 50–60 sets → bulk add by pasting set numbers moves into the MVP.
- **Piece allocation order (F4):** Building / on the table → Sorting → others; ties go to the set closest to complete. The user can always pick a different set.
- **Status:** the app only *suggests* status changes ("All pieces found — mark Complete?"); it never changes status on its own.
- **Extras:** pieces that belong to none of the owner's sets can be counted into an Extras bin; Find Piece reports Extras counts.
- **Checklist grouping:** by shape (part category → part → colour), with a toggle to colour-first.
- **BrickLink:** no BrickLink API; the wanted list is exported as XML and uploaded on BrickLink's website.
