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

| Area              | Files                                                                                                                                                                                                                                                                                                                                                                                                       | Responsibility                                                                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Storage           | [`src/lib/characters/store/`](../../src/lib/characters/store) — `read.ts` (276), `write.ts` (365), `archive.ts` (160), `trash.ts` (272), `internal.ts` (66)                                                                                                                                                                                                                                                 | Read, write, create, delete, list active/archived/trashed sheets, revision guard, per-request payload shaping, quarantine of unreadable files.                     |
| Shape and rules   | `src/lib/character-*.ts` — `schema`, `version`, `derive`, `revision`, `conflict`, `payload`, `order`, `portable`, `freshness`, `save-events`, `delete-error`, `quarantine`, `id`                                                                                                                                                                                                                            | Schema version and baseline, server-side derived values (ADR 0003), revision bookkeeping, section ordering, portable shape, freshness channel, delete error codes. |
| History           | [`src/lib/character-history.ts`](../../src/lib/character-history.ts) (388), `history-diff.ts` (543), `history-labels.ts` (268), `history-session.ts` (270), `history-types.ts` (165)                                                                                                                                                                                                                        | Diff model, keyed-array matching, truncation, session grouping, owner API and screen data.                                                                         |
| Shares            | [`src/lib/shares.ts`](../../src/lib/shares.ts) (486), [`src/lib/shared-character.ts`](../../src/lib/shared-character.ts) (369)                                                                                                                                                                                                                                                                              | Guest links: token issue/revoke, permissions, 7/30/90-day lifetime, server-side filtering of hidden sections; `shares.json` is written with one `.bak`.            |
| Transfer boundary | [`src/lib/transfer/import-service.ts`](../../src/lib/transfer/import-service.ts) (559), [`src/lib/character-portable.ts`](../../src/lib/character-portable.ts) (47)                                                                                                                                                                                                                                         | Import orchestration (owned by `transfer`, which calls the characters entry) and the portable character shape that export/import call.                             |
| UI                | [`src/components/sheets/`](../../src/components/sheets) (sheet shell, compact sidebar, notes, conditions, quest journal, narrative and shared views, state banners, sortable rows), `archive/` (page sections and the archive hook), [`src/context/character-context.tsx`](../../src/context/character-context.tsx) (652) + `src/context/characters/` (provider split: bootstrap, freshness, save pipeline) | Sheet and archive screens, one edit mode and autosave (`useSectionDraft`/registry), and the client context that owns the unsaved draft and the save queue.         |
| Routes            | `src/app/api/characters/**` (11 handlers), `/share/<token>`                                                                                                                                                                                                                                                                                                                                                 | List/create, read/save/delete, archive and restore, history, parties of a sheet, share link, order, trash.                                                         |

## Public entry

[`src/lib/characters/index.ts`](../../src/lib/characters/index.ts) is the server
entry: storage (`store/`), history, guest shares, the pure sheet helpers and
`withOwnedCharacter` (session + safe id + the sheet exists). Every consumer —
routes, `parties`, `identity`, `transfer`, `admin` — imports it instead of a
file path, and `npm run systems:check` fails a deep import.

[`src/lib/characters/shared.ts`](../../src/lib/characters/shared.ts) is the
client-safe entry: summary types, history format and labels, revision/conflict
helpers and the save-event emitter. Client components import only this entry,
so `fs` never reaches the browser bundle.

The kernel no longer imports the domain: `src/lib/api/respond.ts` keeps the
HTTP helpers without the sheet lookup, and the expired-trash sweep in
`src/lib/trash.ts` removes the journal file by the path helper the kernel
already owns (`data-dir.getHistoryFile`) instead of calling characters code.
Both `kernel → characters` imports are gone from the allowlist.

## Invariants

- The uid comes from the session, never from the body or a query string; the
  character id is validated as an entity id before any path is built.
- A sheet lives at `<data-dir>/users/<uid>/characters/<id>.json`; every write
  goes through `writeJsonAtomic` and `withSheetLock('sheet:<uid>/<id>')`.
- `rev` is the content revision: a save must match it (`If-Match`), otherwise
  `409`, and the client keeps the unsaved draft. The revision is not portable.
- An unsaved patch is stored with the server values it was based on (`base`)
  and its base `rev` (D93). Restoring it over a newer sheet is a three-way
  merge per field: fields changed on the server keep the server value and are
  reported (`common.unsavedPartialApply`), independent local edits are applied;
  entries without `base` are dropped rather than applied blindly. D&D sections
  send only changed fields (progression, spells/slots, combat) so a save never
  carries stale sibling fields.
- Derived values are recomputed on the server (ADR 0003); the plugin returns
  the same values for the sheet and for export, so a stale client cannot
  persist a different total.
- Current-version normalization is idempotent, writes only when it changed
  something and never rewrites a sheet of an older or newer `schemaVersion`;
  old sheets are converted offline by `data:upgrade` (ADR 0013). The runtime
  reads and repairs only the baseline version (4 for `dnd5e`, 11 for `dh1`, 9
  for `dh2`, 5 for `sandbox`); the startup preflight stops the server before
  any read if a sheet below or above the baseline is present, and a broken
  sheet is quarantined instead of being overwritten.
- History is best-effort: a failed append never fails the save. The log is
  capped at 2 MiB per sheet (default, `DCS_HISTORY_MAX_BYTES`), drops the
  oldest revisions and records a `truncated` marker. Deleting a sheet or an
  account removes the log. `create` markers are written on creation and
  `migration` markers only by the offline `data:upgrade`; a startup repair or
  derived-value recalculation bumps `rev` and keeps a `.bak` without adding a
  history row.
- A share token is 32 random bytes; only its SHA-256 is stored in
  `<data-dir>/shares.json` (schema v1, and the reader requires `version: 1`),
  one active link per sheet, and a denied section is removed from the server
  payload before rendering. The registry is written with one `shares.json.bak`
  (hashes only, never bearer tokens); the app never reads the backup.
- Trash retention is 14 days; restore brings the sheet back as active, and the
  trash metadata lives in a side file so the trashed object keeps its schema.
- An unreadable or invalid sheet file is quarantined instead of being silently
  overwritten.

## Consumers and dependencies

`parties` reads sheets through the entry (roster and grants), `display`
receives a filtered projection through the scene/party payload, `transfer`
builds portable characters and imports them, `admin` lists a user's sheets,
and `identity` revokes shares and normalises sheet order during account
deletion. The allowed dependencies are `storage`, `kernel`, `ui-kit` and
`games` (plugin contract) — and the system imports nothing else:
`systems:check` reports no outgoing edges outside that list.

Two cascades deliberately live in the HTTP adapter, not in the storage: the
trash-purge routes revoke the table grants of the purged sheet through the
`parties` entry, and the unknown-sheet view receives its JSON export through an
`onExport` prop built by the page from the transfer entry. That keeps
`characters → parties` and `characters → transfer` at zero without giving up the
behaviour.

## Gates and tests

- `npm run systems:check` lists characters in `scripts/systems/systems.json` as
  `enforced`: no outgoing import outside `kernel`, `ui-kit` and the plugin
  contract, no deep import into its files, new files at most 800 lines.
- Unit tests cover storage, revisions, baseline versions, archive, trash, shares and
  history: `tests/unit/character-*.test.ts`, `tests/unit/server-storage.test.ts`,
  `tests/unit/local-storage.test.ts`, `tests/unit/exdev-storage.test.ts`,
  `tests/unit/history-*.test.ts`, `tests/unit/share-*.test.ts`,
  `tests/unit/shares.test.ts`, `tests/unit/shares-backup.test.ts`,
  `tests/unit/shared-character*.test.ts`, `tests/unit/storage-durability.test.ts`,
  `tests/unit/characters/`. The offline upgrade and startup check are covered by
  `tests/unit/data-upgrade-*.test.ts`, `tests/unit/data-baseline.test.ts` and
  `tests/unit/preflight.test.ts` (temporary data directories, including
  `.trash` shadows and sheet history markers).
- Visual specs cover the sheet, archive, guest share link and history screens in
  the host and plugin projects.
- `tests/unit/export-completeness.test.ts` guards the portable shape together
  with the transfer manifest.

## Known debt

- `character-context.tsx` keeps the provider, the draft and the save queue in
  one file (652 lines); the heavy effects already live in
  `src/context/characters/`, and the next split would be the draft state.
- The `__page`/`__seq` stale-write guard is in-memory, so a restart forgets the
  sequence of in-flight writes (the guard protects seconds, not durability).
- `history/` and `shares/` are behind the entry but their files still live in
  `src/lib` (`character-history.ts`, `history-*.ts`, `shares.ts`); moving them
  into the folder changes no consumer and is left for the next change there.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [character-history.md](../character-history.md) — the change log in detail.
- [sharing.md](../sharing.md) — the guest link model and permissions.
- [data-storage.md](../data-storage.md) — the on-disk layout.
- [export-format.md](../export-format.md) — the portable shape and import rules.
- [api.md](../api.md) — the character endpoints and status codes.
