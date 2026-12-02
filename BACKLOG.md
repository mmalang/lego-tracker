# Product backlog

Work deliberately left out of the current release. Ordered by priority.

## Next release

### Cloud sync and sign-in
**Why:** today all data lives on one phone. A lost phone or a cleared browser loses everything not in a backup file, and the collection can't be used on a second device.

**What:**
- Sign in with an email one-time code; stay signed in.
- Sync all collection data (sets, parts, orders, Extras, history, settings) between devices through **Dexie Cloud**, keeping the app local-first so it still works offline at the sorting table.
- Drop the 14-day backup reminder once sync is on; keep "Export backup" as an occasional extra copy.

**Already prepared in this release:** all records use string ids, so no data migration is needed. The Rebrickable API key is in a device-only table and stays out of sync unless decided otherwise.

**Decisions needed:**
- Should the API key sync to all devices or stay per device?
- Dexie Cloud free tier (3 users, 100 MB) is enough for ~60 sets; confirm current pricing at dexie.org before starting.
- Conflict rule: two devices changing the same count while both offline → last change wins. Acceptable for one person?

**Setup the owner must do:** create the Dexie Cloud database (`npx dexie-cloud create`), which registers it to their email.

**Acceptance:** sign in on a fresh browser → all sets, progress, orders and history appear; a change on one device shows on the other within a minute when both are online; everything still works with no connection.

## Later (low priority)
- **Recent activity feed** across all sets (each set already has its own History tab).
- **Photo per set**: the finished build or its storage bin, taken with the phone camera.
- **Import the set list from a Rebrickable account** instead of pasting numbers.
- **Identify a piece from a photo** (e.g. Brickognize API).
- **Kid-friendly view-only mode** for showing completed sets.
