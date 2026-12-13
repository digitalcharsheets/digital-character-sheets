---
title: "Transfer"
description: "Portable export and import as a system: the 4.1 envelope, the parity manifest, tables, Excel and limits"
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
current version is **4.1**, additive over 4.0 and 3.0: a table gained `scenes`
and `activeSceneIndex`, `settings` gained the four visibility flags, and a
backup gained `archivedCharacters`.

On the way out, the owner is the exporter: a sheet loses its owner id,
migration provenance and the server `rev`; a table loses member ids, other
members' grants, the invite hash and display tokens, and member-scoped values
keep only their meaning. On the way in, the importer validates the app name,
format, version, kind, payload and counts, reports unknown fields as warnings
instead of dropping them silently, restores the owner from the session and
assigns fresh revisions.

## Current files

| Area | Files | Responsibility |
| --- | --- | --- |
| Envelope | [`src/lib/export-shared.ts`](../../src/lib/export-shared.ts) (139), [`src/lib/export-request.ts`](../../src/lib/export-request.ts) (30), [`src/lib/export-limits.ts`](../../src/lib/export-limits.ts) (19) | Envelope constants and builders shared by the client and the server, the export request helper and the import size limits. |
| Envelope assembly | [`src/lib/export-utils.ts`](../../src/lib/export-utils.ts) (519) | Client export assembly, import parsing and validation, file names and the Excel workbook writer. |
| Import | [`src/lib/import-service.ts`](../../src/lib/import-service.ts) (555), [`src/lib/export-parse.ts`](../../src/lib/export-parse.ts) (447) | Import orchestration (create characters/tables, warnings) and the strict envelope parser. Owned by transfer; the file moves to `src/lib/transfer/` in wave 3. |
| Portable table | [`src/lib/portable-table.ts`](../../src/lib/portable-table.ts) (880), [`src/lib/transfer/party-export.ts`](../../src/lib/transfer/party-export.ts) (105) | The portable table shape, the owner-only sanitizer, import validation and the owner-table export. |
| Manifest | [`src/lib/transfer/export-manifest.ts`](../../src/lib/transfer/export-manifest.ts) (233) | Parity manifest of 4.1: entities and fields that must be present (`backup`, `table`, `settings`, `grant`, `doc`, `session`, `scene`, `sceneToken`, `character`) and the explicit exclusions with reasons and policy references. |
| UI | [`src/components/transfer/table-export-dialog.tsx`](../../src/components/transfer/table-export-dialog.tsx) (110), [`src/components/import-character-dialog.tsx`](../../src/components/import-character-dialog.tsx) (391) | Table export dialog and the import dialog. |
| Routes | `src/app/api/export/route.ts`, `src/app/api/import/route.ts`, `src/app/api/auth/pre-consent/route.ts` | Export (sheets, archived sheets, owner tables), import, and the right-of-access backup. |

## Public entry

There is no transfer entry yet: routes and components import
`@/lib/portable-table`, `@/lib/export-*`, `@/lib/import-service` and
`@/lib/transfer/*` by path. The target is `src/lib/transfer/index.ts` with
`portable-table`, `export`, `import`, `manifest` and `party-export` behind it,
and `import-service.ts` grouped into `src/lib/transfer/`.

## Invariants

- One envelope for every JSON export. Exports always write format **4.1**;
  import accepts 4.1, 4.0, 3.0 and 2.x (with the v2 sheet migration) and
  rejects an older, foreign or newer-major file with a machine `reason`.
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
  section definitions the JSON export uses; it is not an HTTP format.

## Consumers and dependencies

The allowed dependencies are `kernel`, `characters`, `parties` and `scene`.
Transfer reads sheets through the characters storage, tables through the
parties service and validates scenes through the scene entry; `identity` calls
the right-of-access backup from the pre-consent route. Two imports sit outside
the list: `src/app/api/import/route.ts` reads the stored profile (a
`transfer → identity` edge) and `import-service.ts` still contributes the
`characters → transfer` edge until it moves into `src/lib/transfer/`.

## Gates and tests

- `npm run systems:check` lists transfer in `scripts/systems/systems.json`
  (`documented` today, `enforced` after wave 3); `portable-table.ts` (880) keeps
  a ratchet budget until it is split.
- Unit tests: `tests/unit/export/` (`excel`, `format`, `import`, `merge`,
  `portable-table`, `portable-table-scenes`, `sanitize-filter`) and
  `tests/unit/export-completeness.test.ts`, which enforces the manifest, plus
  `tests/unit/docs-manifest-examples.test.ts` for the documented examples.
- Visual specs cover the export and import dialogs.
- The smoke suite checks `/api/export` and `/api/import` guards and the
  OpenAPI document that describes them.

## Known debt

- No public entry; the export/import modules are spread over `src/lib` and
  `src/lib/transfer`.
- `portable-table.ts` (880) keeps a budget exception that may only shrink.
- `import-service.ts` is still a file in `src/lib`, and its path entry created
  the `characters → transfer` edge.
- `docs/export-format.md` still names a component
  (`src/components/export-import-dialog.tsx`) that no longer exists.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [export-format.md](../export-format.md) — the envelope, tables and import
  rules in detail.
- [data-storage.md](../data-storage.md) — the on-disk shapes behind the
  portable ones.
- [parties.md](../parties.md) — tables, grants and documents.
- [api.md](../api.md) — `GET /api/export` and `POST /api/import`.
