---
title: "Transfer"
description: "Portable export and import as a system: the 5.0 envelope, the parity manifest, tables, Excel and limits"
---

# Transfer

The transfer system owns the portable boundary: the JSON envelope that carries
a sheet, a table or a full backup out of the instance, the Excel workbook, and
the importer that accepts only that envelope back. It is the one place that
decides what may leave the data directory, so its rules are also privacy
rules: an account uid, a party member id, an invite hash or a display token
must never appear in an export.

## Overview

Every JSON export shares one envelope: `metadata` (`appName`, `format`
`dcs-export`, `version`, `kind`, `exportDate`, counts and the exported section
config) plus the payload — `character`, `table`, or `characters` /
`archivedCharacters` / `tables` and an optional `account` for a backup. The
current version is **5.0**: it writes the baseline sheet, scene and party
versions and none of the removed legacy fields; a table carries `scenes` and
`activeSceneIndex`, `settings` carries the four visibility flags, and a backup
carries `archivedCharacters`.

On the way out, the owner is the exporter: a sheet loses its owner id, legacy
provenance and the server `rev`; a table loses member ids, other
members' grants, the invite hash and display tokens, and member-scoped values
keep only their meaning. On the way in, the importer validates the app name,
format, version, kind, payload and counts, reports unknown fields as warnings
instead of dropping them silently, restores the owner from the session and
assigns fresh revisions.

## Current files

| Area | Files | Responsibility |
| --- | --- | --- |
| Entry | [`src/lib/transfer/index.ts`](../../src/lib/transfer/index.ts) (29) and the client-safe [`src/lib/transfer/shared.ts`](../../src/lib/transfer/shared.ts) | Two entries: the server entry adds the import service, the manifest and the owner-table export; `shared.ts` is the envelope, portable shapes and the client-side assembly. |
| Envelope | [`src/lib/export-shared.ts`](../../src/lib/export-shared.ts) (133), [`src/lib/export-request.ts`](../../src/lib/export-request.ts) (30), [`src/lib/export-limits.ts`](../../src/lib/export-limits.ts) (19) | Envelope constants and builders shared by the client and the server, the export request helper and the import size limits. |
| Envelope assembly | [`src/lib/export-utils.ts`](../../src/lib/export-utils.ts) (536), [`src/lib/export-legacy.ts`](../../src/lib/export-legacy.ts) | Client export assembly, file names, the Excel workbook writer and the legacy-field filter applied at every boundary. |
| Import | [`src/lib/transfer/import-service.ts`](../../src/lib/transfer/import-service.ts) (559), [`src/lib/export-parse.ts`](../../src/lib/export-parse.ts) (467) | Import orchestration (create characters/tables, warnings) and the strict envelope parser with machine `reason` codes. |
| Portable table | [`src/lib/portable-table.ts`](../../src/lib/portable-table.ts) (880), [`src/lib/transfer/party-export.ts`](../../src/lib/transfer/party-export.ts) (105) | The portable table shape, the owner-only sanitizer, import validation and the owner-table export. |
| Manifest | [`src/lib/transfer/export-manifest.ts`](../../src/lib/transfer/export-manifest.ts) (253) | Parity manifest of 5.0: entities and fields that must be present (`backup`, `table`, `settings`, `grant`, `doc`, `session`, `scene`, `sceneToken`, `character`) and the explicit exclusions (private ids, invites, display token, credentials, removed legacy fields) with reasons and policy references. |
| UI | [`src/components/transfer/table-export-dialog.tsx`](../../src/components/transfer/table-export-dialog.tsx) (110), [`src/components/import-character-dialog.tsx`](../../src/components/import-character-dialog.tsx) (391) | Table export dialog and the import dialog. |
| Routes | `src/app/api/export/route.ts`, `src/app/api/import/route.ts`, `src/app/api/auth/pre-consent/route.ts` | Export (sheets, archived sheets, owner tables), import, and the right-of-access backup. |

## Public entry

[`src/lib/transfer/index.ts`](../../src/lib/transfer/index.ts) is the server
entry and [`shared.ts`](../../src/lib/transfer/shared.ts) the client-safe one;
routes import the entry and the dialogs import `shared`, so `fs` never reaches
the browser bundle. A deep import into `src/lib/transfer/**` or into
`portable-table`/`export-*` fails `npm run systems:check`. The import service
now lives inside `src/lib/transfer/`.

## Invariants

- One envelope for every JSON export. Exports always write format **5.0**;
  import accepts only 5.x and rejects 2.0–4.1, the old application name, a
  foreign envelope or a newer-major file with a machine `reason`. Old exports
  are re-exported before the baseline; there is no converter.
- The portable shape never carries an account uid (`uid`, `ownerUid`,
  `archivedBy`), party member ids (`m_…`), other members' grants, the invite
  hash, display tokens or credentials. Member-scoped values keep their meaning:
  a restricted handout is written as `visibility: "restricted"`, a journal
  session records whether the owner attended.
- Server-owned values are not portable: sheet and document `rev`, document ids
  and timestamps are regenerated on import; the owner is taken from the
  session.
- A table export contains only tables the user owns; tables where the user is
  a player are never exported.
- Import validates the app name, format, version, kind, fields and counts.
  Unknown fields become warnings, a scene is validated by the scene service,
  and an archived sheet is restored as active with a warning.
- Size limits belong to import only: 8 MiB for a table file, 20 MiB for a full
  backup; a larger file is rejected with `payload_too_large`, not truncated.
  Export is never size-capped, because it serves the right of access.
- The manifest is a ratchet: a new envelope, table or scene key without a
  manifest entry fails, and a forbidden key anywhere in an export fails.
  The format itself does not change in that test.
- Excel is built in the browser through the lazy SheetJS worker, from the same
  section definitions the JSON export uses; it is not an HTTP format. It
  carries no removed legacy fields either.

## Consumers and dependencies

The allowed dependencies are `storage`, `kernel`, `characters`, `parties`,
`scene`, the games contract and `ui-kit` (the export dialog). Transfer reads sheets through
the characters entry, tables through the parties entry (the import service
creates parties, notes, sessions and scenes through it) and the portable
tables. The import route checks the blocked flag through the kernel profile
reader, so `transfer → identity` is zero; the portable-table module reads the
party types through the client-safe `@/lib/parties/shared` entry.

## Gates and tests

- `npm run systems:check` lists transfer as `enforced`: imports only within the
  allowed list, no deep imports into its folder, new files at most 800 lines;
  `portable-table.ts` (880) keeps a ratchet budget until it is split.
- Unit tests: `tests/unit/export/` (`excel`, `format`, `import`, `merge`,
  `portable-table`, `portable-table-scenes`, `sanitize-filter`) and
  `tests/unit/export-completeness.test.ts`, which enforces the manifest, plus
  `tests/unit/docs-manifest-examples.test.ts` for the documented examples.
- Visual specs cover the export and import dialogs.
- The smoke suite checks `/api/export` and `/api/import` guards and the
  OpenAPI document that describes them.

## Known debt

- `portable-table.ts` (880) keeps a budget exception that may only shrink: the
  portable table, the owner-only sanitizer and the import validation are one
  document shape and are not split yet.
- `export-utils.ts` (536) assembles the client envelope and builds the Excel
  workbook; the worker split is the next step if the file grows.
- The client dialogs still import `@/lib/transfer/shared` rather than a hook
  layer; moving them to a transfer hook is a UI job, not a contract change.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [export-format.md](../export-format.md) — the envelope, tables and import
  rules in detail.
- [data-storage.md](../data-storage.md) — the on-disk shapes behind the
  portable ones.
- [parties.md](../parties.md) — tables, grants and documents.
- [api.md](../api.md) — `GET /api/export` and `POST /api/import`.
