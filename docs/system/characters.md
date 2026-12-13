---
title: "Characters"
description: "Character sheets as a system: storage, revisions, change history, guest shares, archive and trash"
---

# Characters

The characters system owns a sheet from creation to deletion: the JSON file in
the data directory, the revision and conflict protocol, the change history, the
read-only guest links, the archive and the trash. It stores sheets for every
edition; the edition itself supplies validation, derivation and the JSON/Excel
shapes through the plugin contract, so the system never names a game.

## Overview

A sheet is one JSON file per character, written atomically under a per-sheet
lock and versioned with `rev`. The owner reads and saves it through
`/api/characters/{id}`; a save with a stale revision (or a stale page/sequence
marker on a section write) is rejected with `409`, so two tabs cannot silently
overwrite each other. Every accepted save can leave a compact change record in
a JSONL history file, which the owner reads as a timeline.

Three sibling concerns live in the same system: the **archive** (sheets kept
out of the active list), the **trash** (deleted sheets and accounts, restored
within 14 days) and **guest shares** (one hashed bearer token per sheet, with
server-side section filtering). Export and import are the transfer system;
characters provides the portable character shape they call.

## Current files

| Area | Files | Responsibility |
| --- | --- | --- |
| Storage | [`src/lib/server-storage.ts`](../../src/lib/server-storage.ts) (1 076 lines) | Read, write, create, delete, list active/archived/trashed sheets, revision guard, per-request payload shaping, quarantine of unreadable files. |
| Shape and rules | `src/lib/character-*.ts` — `schema`, `version`, `derive`, `revision`, `conflict`, `payload`, `order`, `portable`, `freshness`, `save-events`, `delete-error`, `quarantine`, `id` | Schema version and migrations, server-side derived values (ADR 0003), revision bookkeeping, section ordering, portable shape, freshness channel, delete error codes. |
| History | [`src/lib/character-history.ts`](../../src/lib/character-history.ts) (402), `history-diff.ts` (544), `history-labels.ts` (268), `history-session.ts` (270), `history-types.ts` (165) | Diff model, keyed-array matching, truncation, session grouping, owner API and screen data. |
| Shares | [`src/lib/shares.ts`](../../src/lib/shares.ts) (472), [`src/lib/shared-character.ts`](../../src/lib/shared-character.ts) | Guest links: token issue/revoke, permissions, 7/30/90-day lifetime, server-side filtering of hidden sections. |
| Transfer boundary | [`src/lib/import-service.ts`](../../src/lib/import-service.ts) (555), [`src/lib/character-portable.ts`](../../src/lib/character-portable.ts) (55) | Import orchestration (owned by `transfer`, the file moves to `src/lib/transfer/` in wave 3) and the portable character shape that export/import call. |
| UI | [`src/components/sheets/`](../../src/components/sheets) (14 files, 3 656 lines) | Sheet shell, compact sidebar, notes, conditions, quest journal, narrative and shared views, state banners, sortable rows. |
| Routes | `src/app/api/characters/**` (11 handlers), `/share/<token>` | List/create, read/save/delete, archive and restore, history, parties of a sheet, share link, order, trash. |

## Public entry

There is no characters entry yet: consumers import `@/lib/server-storage`,
`@/lib/shares`, `@/lib/character-history` and the helper modules directly. That
is why the kernel still reaches into the domain: `src/lib/api/respond.ts` calls
the storage read and `src/lib/trash.ts` calls history cleanup.

The target is one server entry `src/lib/characters/index.ts` and one
client-safe entry `src/lib/characters/shared.ts` (types and pure helpers),
with `store/`, `history/`, `shares/`, `versions/` and `context/` behind them.
`kernel → characters` then drops to zero and the two HTTP helpers take the
sheet lookup from the caller instead of importing the storage.

## Invariants

- The uid comes from the session, never from the body or a query string; the
  character id is validated as an entity id before any path is built.
- A sheet lives at `<data-dir>/users/<uid>/characters/<id>.json`; every write
  goes through `writeJsonAtomic` and `withSheetLock('sheet:<uid>/<id>')`.
- `rev` is the content revision: a save must match it (`If-Match`), otherwise
  `409`, and the client keeps the unsaved draft. The revision is not portable.
- Derived values are recomputed on the server (ADR 0003); the plugin returns
  the same values for the sheet and for export, so a stale client cannot
  persist a different total.
- Schema migrations are idempotent, write only when they changed something and
  never downgrade a newer `schemaVersion`.
- History is best-effort: a failed append never fails the save. The log is
  capped at 2 MiB per sheet (default, `DCS_HISTORY_MAX_BYTES`), drops the
  oldest revisions and records a `truncated` marker. Deleting a sheet or an
  account removes the log.
- A share token is 32 random bytes; only its SHA-256 is stored in
  `<data-dir>/shares.json`, one active link per sheet, and a denied section is
  removed from the server payload before rendering.
- Trash retention is 14 days; restore brings the sheet back as active, and the
  trash metadata lives in a side file so the trashed object keeps its schema.
- An unreadable or invalid sheet file is quarantined instead of being silently
  overwritten.

## Consumers and dependencies

`parties` reads sheets through the storage (roster and grants), `display`
receives a filtered projection through the scene/party payload, `transfer`
builds portable characters and imports them, `admin` lists a user's sheets,
and `identity` revokes shares and normalises sheet order during account
deletion. The allowed dependencies are `kernel`, `ui-kit` and `games` (plugin
contract). Two imports sit outside that list: `server-storage.ts` calls
`parties/grant-revoke` when a sheet is deleted, and
`components/sheets/unknown-sheet-view.tsx` uses `lib/export-utils` for the JSON
download of an unreadable sheet. `import-service.ts` is mapped to `transfer` in
`scripts/systems/systems.json` from wave 3, which removes the other
`characters → parties` and `characters → scene` imports it carried.

## Gates and tests

- `npm run systems:check` lists characters in `scripts/systems/systems.json`
  (`documented` today, `enforced` after wave 3) with a file budget of 800 lines.
- Unit tests cover storage, revisions, migrations, archive, trash, shares and
  history: `tests/unit/character-*.test.ts`, `tests/unit/server-storage.test.ts`,
  `tests/unit/local-storage.test.ts`, `tests/unit/exdev-storage.test.ts`,
  `tests/unit/history-*.test.ts`, `tests/unit/share-*.test.ts`,
  `tests/unit/shares.test.ts`, `tests/unit/shared-character*.test.ts`,
  `tests/unit/storage-durability.test.ts`, `tests/unit/characters/`.
- Visual specs cover the sheet, archive, guest share link and history screens in
  the host and plugin projects.
- `tests/unit/export-completeness.test.ts` guards the portable shape together
  with the transfer manifest.

## Known debt

- `server-storage.ts` (1 076) mixes reading, writing, archive, trash and
  payload shaping; `character-context.tsx` (1 686) and `archive/page.tsx` (865)
  are above the 800-line budget.
- No public entry, so every consumer depends on a file path and the kernel
  imports the domain directly.
- `import-service.ts` belongs to transfer and is mapped there, but the file
  still sits in `src/lib` next to the storage code and moves into
  `src/lib/transfer/` later.
- `server-storage.ts → parties/grant-revoke` and
  `unknown-sheet-view → export-utils` are cross-system imports that the entry
  work has to route through a public entry or an adapter.
- `shares.ts` is listed in the paths of both characters and identity in
  `systems.json`; the owner is characters, and the identity entry is removed in
  wave 3.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [character-history.md](../character-history.md) — the change log in detail.
- [sharing.md](../sharing.md) — the guest link model and permissions.
- [data-storage.md](../data-storage.md) — the on-disk layout.
- [export-format.md](../export-format.md) — the portable shape and import rules.
- [api.md](../api.md) — the character endpoints and status codes.
