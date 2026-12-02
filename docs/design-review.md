# Design review — Rebuild Tracker spec

Review of `SPEC.md` after build step 1. Gaps are ranked by how badly they would hurt the core use (sorting at the table) or break an acceptance criterion.

## A. Proposed change: cloud database + sign-in instead of manual backups

**Recommendation: keep the local database on the phone and add Dexie Cloud sync.**

| Option | Offline at the table | Code change | Free tier fit | Main risk |
|---|---|---|---|---|
| **Dexie Cloud** (sync add-on for the database already in use) | Yes, unchanged | Small: same tables and queries | 3 users, 100 MB, forever-free edition | Small vendor; keep a JSON export as a safety net |
| Firebase / Firestore | Yes (built-in offline cache) | Large rewrite of the data layer | Generous, no pausing | Google lock-in; the part lookup query is harder |
| Supabase (Postgres) | No; would need hand-written sync | Large | Free projects **pause after ~1 week of low activity** | Bad fit for an app used now and then over months |

Why local-first still matters: the phone is used at a table, often with poor signal. A cloud-only app would stall on every tap. With sync, every change is saved on the phone instantly and uploaded in the background.

What you get:
- Sign in once with your email and a one-time code; the session stays signed in.
- Data lives in the cloud as well as on the phone. A lost phone or cleared browser no longer loses anything: sign in on the new device and it downloads.
- Works with phone + tablet + computer.

Rough size check: 100 sets × ~400 inventory lines ≈ 40,000 rows ≈ 10–15 MB, well inside 100 MB if history entries are merged (see B6).

Spec changes this implies:
- "Multiple users, accounts" stays out of scope, but **one sign-in** comes in.
- F8: the 14-day backup nag goes. Keep "Export JSON" in More as an occasional extra copy.
- Acceptance criterion 8 becomes: *sign in on a fresh browser and everything appears, including history.*
- Schema: synced tables need globally unique string ids instead of auto-numbered ones (`++id`). Small change to the step 1 code.
- Sync conflict rule: if two devices change the same count while both are offline, the last one wins and one tap can be lost. Fine for one person on mostly one phone; worth knowing.
- Setup needs you: creating the cloud database registers it to your email (`npx dexie-cloud create`).

## B. What the spec misses

### High — would break the core feature or an acceptance criterion

1. **BrickLink uses different part and colour numbers from Rebrickable.** (Blue is colour 1 on Rebrickable and 7 on BrickLink.) The wanted-list XML (criterion 5) will be rejected or order wrong pieces unless the app maps them. Rebrickable supplies BrickLink ids for parts and colours; store them, and flag parts with no BrickLink match.
2. **Minifigure parts are left out of set inventories by default.** Rebrickable lists minifigs separately; the app must ask for minifig parts to be included, or minifig heads, torsos and accessories won't be on any checklist.
3. **The same piece has several part numbers.** Mould changes and prints (e.g. `3069` vs `3069b` tile) mean a lookup by exact number misses sets. Group alternates/moulds together in Find Piece.
4. **You rarely know a part number at the table.** Visual browse (shape category → part picture → colour) should be the main path, with typing second. The spec's API list is missing the **part categories** endpoint this needs.
5. **No rule for which set gets a piece when several need it.** Suggest: sets that are *on the table / Building* first, then *Sorting*, then the rest; let the user pick.
6. **History will explode.** Logging every +1 tap means tens of thousands of entries (and, with cloud sync, slow syncing). Merge rapid taps on the same part into one entry ("+5 Brick 2 × 4 Red").
7. **Missing ↔ found isn't reconciled.**
   - When an ordered piece is *Installed*, does it count as found? (Should: yes, automatically.)
   - If you find the piece in the pile after ordering it, the order line should be flagged as no longer needed.
   - One shortfall can be split across orders (2 from BrickLink, 1 from Pick a Brick).

### Medium

8. **Pieces that belong to none of your sets.** Find Piece needs a clear "Not in your sets" result, and maybe an *extras* bin so those pieces aren't searched for again.
9. **Set number ambiguity.** `10294` → `10294-1` is usually right, but some sets have `-2` versions, sub-sets or bonus packs. Show a pick list when there's more than one match.
10. **Status drifts out of date.** Suggest *Complete* when progress hits 100%, and *Complete (missing pieces)* when the only gaps are ordered pieces.
11. **Stickers and printed parts.** Sticker sheets are inventory lines; they're usually applied or lost. Hide them like spares, or count them separately.
12. **Adding many sets at once.** At 1 request/second, 50 sets take a few minutes. Needs a queue with progress, and how many sets you have (open question) decides whether bulk add moves into the MVP.
13. **Deleting a set is permanent.** Add a *recently deleted* bin or undo.

### Low / to check during build

14. **Rebrickable from the browser (CORS).** Not yet verified that a phone browser may call the API directly. If not, a tiny proxy is needed.
15. **Undo with sync.** Undo must apply the opposite change (−1), not restore an old snapshot, so it syncs correctly.
16. **Part images offline.** Cached after first view; a "download all images" button before going offline would help.
17. **API key.** With sign-in it can be stored in your account, so you enter it once for all devices.

## C. Suggested order change

1. Agree A, then switch storage to Dexie Cloud (before more data code is written on top).
2. Step 2 (Rebrickable) includes B1, B2, B3, B9 data from the start: BrickLink ids, minifig parts, alternate parts, part categories.
3. Steps 3–6 as planned, folding in B4–B8, B10–B13.

## D. How each gap is closed

| # | Gap | Fix | Build step |
|---|---|---|---|
| A | Manual backups | Dexie Cloud sync + email sign-in; string ids on all tables; JSON export kept in More | 1b (new) |
| 1 | BrickLink numbers differ | Cache Rebrickable's colour list (~270 colours, with BrickLink colour ids) once. Store BrickLink part id + colour id on every inventory line when a set is added. Export flags lines with no BrickLink match instead of guessing. Final check: one real upload to BrickLink by the owner | 2, 5 |
| 2 | Minifig parts missing | Fetch each set's minifigs and their parts; show them as a **Minifigures** group on the checklist | 2 |
| 3 | Several numbers for one piece | Fetch part details in bulk (moulds, alternates, prints) in the background after adding a set; give each part a "family" key; Find Piece matches the whole family and says "also matches 3069 (older mould)" | 2, 4 |
| 4 | Part numbers unknown at the table | Find Piece opens on a **shape grid** (only categories that appear in your sets) → part pictures → colour. Search box stays on top. "Recently used" row. Photo identification stays a later add-on | 4 |
| 5 | Which set gets the piece | Order results: Building / on the table → Sorting → others; ties go to the set closest to done. "+1" on the top result; any other set is one tap away. Optional "focus set" pin | 4 |
| 6 | History floods | Taps on the same part in the same set within 2 minutes update one entry ("+5 Brick 2 × 4 Red"); bulk actions write one entry | 1b |
| 7 | Missing ↔ found not linked | Shortfall is always computed (needed − found). Order lines carry a quantity, so one shortfall can be split across orders. **Installed** adds to found automatically. Finding a piece that's on order shows "1 already on order — cancel that line?" | 5 |
| 8 | Pieces in none of your sets | "Not in any of your sets" result with a one-tap **Extras** count; next lookup says "you have 3 in Extras" | 4 |
| 9 | Set number ambiguity | Look up all versions of the number; show a pick list with pictures when there's more than one | 2 |
| 10 | Status drifts | Suggest, don't force: "All pieces found — mark Complete?" toast; never change status silently | 3 |
| 11 | Stickers | Hidden by default like spares, with an "Include stickers" toggle | 3 |
| 12 | Adding many sets | Paste a list of set numbers; requests queued at 1/second with back-off; progress bar; resumes if the app is closed | 2 |
| 13 | Permanent delete | Soft delete; **Recently deleted** in More for 30 days | 1b |
| 14 | Browser access to Rebrickable | First task of step 2. If blocked, a tiny free Netlify Function forwards the request | 2 |
| 15 | Undo with sync | Undo applies the opposite change (−1) | 1b |
| 16 | Images offline | Images cached as viewed; "Download images for offline" per set | 3 |
| 17 | API key on every device | Stored in your synced settings: enter once | 1b |

### Revised build order
1. ~~Scaffold, schema, backup~~ (done)
1b. Dexie Cloud + sign-in, string ids, soft delete, merged history, undo
2. Rebrickable: access check, colours + categories, set lookup with pick list, parts + minifigs, BrickLink ids, part families, request queue, bulk add
3. Collection + shape-grouped checklist, sticker toggle, status suggestions, offline images
4. Find Piece: shape grid, part families, allocation order, Extras
5. Missing + orders: split quantities, reconciliation, CSV + BrickLink XML
6. Locations, history views, settings
7. Tests, polish, deploy

Review pauses: after 1b, 4 and 7.

## E. Rebrickable API terms (read 2 Dec 2026 from rebrickable.com/api/v3/docs/)
- Average of **one request per second**, small bursts allowed. Over that: HTTP 429 with a body like "Request was throttled. Expected available in 2 seconds."
- Ignoring 429s can get the **IP address banned for 1–2 days, or permanently**.
- Bulk lists of all sets/parts must come from the CSV **Downloads**, not the API.
- Notice on the page: the API is **"currently severely overloaded"**, new apps may be prevented, and CSV files are preferred where possible.
- Batch part lookups (`/lego/parts/?part_nums=…&inc_part_details=1`) instead of one call per part. `print_of` only appears with `inc_part_details=1`.
- Key goes in the `Authorization: key …` header (what the app does). CORS headers are sent, so a browser app can call it directly.
- The Terms and Downloads pages could not be read from the build environment (behind a browser check). Owner to review the Terms page.

How the app complies:
- One request at a time, ≥ 1.1 s apart; after any 429 the gap doubles for the rest of the session (max 10 s).
- Waits as long as the 429 message says before retrying (max 4 retries).
- If throttling continues, the **whole bulk list pauses for 15 minutes** instead of moving on to the next set, and resumes by itself.
- Every response is cached; part details are cached per part, so most sets need only 3–5 requests. A collection of ~60 sets is roughly 300 requests, once.
- Only the owner's own sets are fetched; no bulk catalogue download through the API.

Fallback if Rebrickable blocks new API apps: a one-time script run on a computer that reads the CSV downloads and writes a file in the app's backup format, which the app imports.

### Live check (2 Dec 2026, with the owner's key)
- `10294` resolves to `10294-1`; colours carry BrickLink ids as `external_ids.BrickLink.ext_ids` (Red → 5).
- `inc_part_details=1` returns `print_of`, `molds` and `alternates` as the app expects. Printed parts have their own BrickLink numbers (e.g. `3069bpr0001` → `3069pb0534`), which the app stores.
- Set 60320-1: 292 inventory lines incl. 15 spares and 1 sticker sheet, 4 minifigs in their own groups, **277/277 non-spare lines mapped to BrickLink**. 539 countable pieces vs Rebrickable's 540 (the sticker sheet is not counted).
- CORS: `Access-Control-Allow-Origin: *` and `authorization` allowed in preflight, so the phone app can call the API directly; no proxy needed.
