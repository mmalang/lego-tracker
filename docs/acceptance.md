# Acceptance check (spec §7)

Checked 2 Dec 2026 at the end of step 7. "Automated" means it runs on every push, in
`e2e/happy-path.spec.ts` (phone-sized browser, sample data) and the unit tests (`npm test`).

| # | Criterion | Status | How it was checked |
|---|---|---|---|
| 1 | Add a real set (e.g. `75192-1`) by number and see its full inventory with images | **Pass, owner to confirm on phone** | Live Rebrickable check with the owner's key: `10294` → `10294-1`; set 60320-1 imported with 292 lines, 4 minifigs, every line with a part picture URL and a BrickLink id (`src/rebrickable/live.test.ts`). Pictures are served by Rebrickable's image server, which the build environment can't reach, so seeing them in the app needs the owner's phone. |
| 2 | Search a part number and see every set I own that uses it, still-needed first | **Pass (automated)** | Journey test: `3001` → Red → only owned sets listed, the Building set first as Best match, a set not using it absent. Order rules unit-tested (`src/lib/findPiece.test.ts`). |
| 3 | Marking a piece found from the lookup updates that set's progress immediately | **Pass (automated)** | Journey test: +1 Found → toast shows 2/4 → Sets list shows "2 of 39 pieces". |
| 4 | Missing list is correct across all sets; Needed → Ordered → Received → Installed | **Pass (automated)** | Journey test checks the total (115 − 2 found) and the full flow, including choosing which set installed pieces go into. Split orders, over-ordering and undo unit-tested (`src/db/missing.test.ts`, `src/lib/install.test.ts`). |
| 5 | BrickLink accepts the exported wanted-list XML | **Owner to confirm** | File format checked (journey test + unit tests: `INVENTORY/ITEM/ITEMTYPE/ITEMID/COLOR/MINQTY`, BrickLink colour ids, XML escaping, unmapped parts listed separately). Needs one real upload on bricklink.com (Want → Upload), which requires the owner's login. |
| 6 | Each set shows its location; filter by Storage / Display | **Pass (automated)** | Journey test: location + "where exactly" on the card; Display and Storage chips filter the list. Overview → Where things are → tap a location also filters. |
| 7 | Close the browser, go offline, reopen: all data there and lookup works | **Pass (automated)** | Journey test: offline cache takes control, network cut, app reopened in a new tab: sets shown and Find Piece search works. Survival after quitting the browser checked separately with a persistent browser profile. |
| 8 | A backup from one phone restores into a fresh browser, history included | **Pass (automated)** | Journey test: export → brand-new browser → restore → 4 sets, progress (2 of 20) and History present; the file contains no API key. |

## Other release checks (step 7)
- **Tap targets:** every button, chip, toggle and field on every screen measured ≥ 44 px (several were 36–40 px and were enlarged).
- **Dark mode:** all five main screens reviewed (`docs/dark-mode.png`).
- **Speed** with 61 sets / 25,570 inventory lines incl. a 1,500-line set, CPU slowed 4× to approximate a mid-range phone:
  restore 3.3 s · Overview 1.6 s · Sets list 0.3 s · open the 1,500-line set 1.0 s · Find Piece search 0.05 s · +1 0.1 s ·
  Missing tab 1.6 s (was 14 s before folding sets and paging long lists) · Missing by part 0.2 s (was 5.4 s).
- **Undo bar** no longer covers the Missing selection bar (its buttons were untappable for 6 s after an action).
- **Home-screen icon:** PNG icons for Android and iPhone added (iPhones ignore SVG icons).
