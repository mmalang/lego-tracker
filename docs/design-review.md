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
