---
title: "Transfer"
description: "Portable export and import as a system: the 5.11 envelope, wall-mode-, width-, texture-, matrix- and token-group-aware scene import, layout, location canvas and visibility, portals, the parity manifest, tables, Excel and limits"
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
current version is **5.11**: it writes the baseline sheet, scene (v12: the required `texture` `off | soft | strong`, `arc`, `path` contours L/C/A, `fillRule`, `width` 0.1–2 on every shape, explicit `wallMode: 'line' | 'area'` on a closed wall, `groupId` on primitives and tokens, and the optional affine `matrix` on shapes and labels) and party versions and none of the removed legacy fields; a table carries `scenes`, `activeSceneIndex`, `chapters`, `locations` with scene placements and each location's fixed `cols`×`rows` canvas (5.3+, D66), `settings` carries the four visibility flags, a scene may carry `portals` (target scene as an index in `scenes`), and a backup carries `archivedCharacters`. Import accepts major 5 — 5.11, 5.10, 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3, 5.2, 5.1 and legacy 5.0, whose scene `folder` becomes a chapter (a 5.0–5.2 location without a canvas gets the legacy `max(48,bbox)×max(32,bbox)` canvas); 5.11/5.10 locations carry `visibleToPlayers` (required; 5.9 and older import locations hidden); 5.11 scenes are validated strictly as v12 and keep `wallMode`, `width`, `texture`, token `groupId` and the local geometry under an active `matrix` (never snapped); 5.10/5.9 scenes are validated strictly as v11 and upgraded to v12 by the v11 → v12 line/area heuristic, 5.8 (v10) scenes keep `matrix`, `texture` and token groups and are upgraded through v11 to v12 by `upgradeSceneV10` and the heuristic, 5.7 (v9) scenes keep `matrix` and `texture` and are upgraded to v12 by the identity chain (no token groups appear), 5.6 (v8) scenes keep their `matrix` and are upgraded to v12 with `texture: 'off'`, 5.5 (v7) scenes are upgraded to v12 without a matrix, 5.4 (v6) scenes are upgraded to v12 and 5.0–5.3 (v5) scenes go v5→v6→v7→v8→v9→v10→v11→v12. A 5.7–5.10 scene without `texture` (or with an unknown value) or a 5.9/5.10 scene with an invalid `width` is `invalid_table`, a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file is `invalid_table`, and a token `groupId` in a 5.0–5.7 file is `invalid_table` (flat token groups exist only since 5.8); old files without the field get `off`. It rejects 2.0–4.1, a minor newer than the current format (`5.12+`) and the old application name.

On the way out, the owner is the exporter: a sheet loses its owner id, legacy
provenance and the server `rev`; a table loses member ids, other
members' grants, the invite hash and display tokens, and member-scoped values
keep only their meaning. On the way in, the importer validates the app name,
format, version, kind, payload and counts, reports unknown fields as warnings
instead of dropping them silently, restores the owner from the session and
assigns fresh revisions.

## Current files

| Area              | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry             | [`src/lib/transfer/index.ts`](../../src/lib/transfer/index.ts) (36) and the client-safe [`src/lib/transfer/shared.ts`](../../src/lib/transfer/shared.ts) (13)                                                                                                                                                                                                                                                                                          | Two entries: the server entry adds the import service, the manifest and the owner-table export; `shared.ts` is the envelope, portable shapes and the client-side assembly.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Envelope          | [`src/lib/export-shared.ts`](../../src/lib/export-shared.ts), [`src/lib/export-request.ts`](../../src/lib/export-request.ts), [`src/lib/export-limits.ts`](../../src/lib/export-limits.ts)                                                                                                                                                                                                                                                             | Envelope constants and builders shared by the client and the server (format 5.11), the export request helper and the import size limits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Envelope assembly | [`src/lib/export-utils.ts`](../../src/lib/export-utils.ts) (548), [`src/lib/export-legacy.ts`](../../src/lib/export-legacy.ts) (39)                                                                                                                                                                                                                                                                                                                    | Client export assembly, file names, the Excel workbook writer and the legacy-field filter applied at every boundary.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Import            | [`src/lib/transfer/import-service.ts`](../../src/lib/transfer/import-service.ts) (498), [`src/lib/transfer/import-layout.ts`](../../src/lib/transfer/import-layout.ts) (542), [`src/lib/transfer/import-geometry.ts`](../../src/lib/transfer/import-geometry.ts) (221), [`src/lib/export-parse.ts`](../../src/lib/export-parse.ts) (503)                                                                                                               | Import orchestration (create characters/tables, warnings), fail-soft restoration of chapters/locations/scenes/placements/portals (5.11→v12 strict, 5.10/5.9→v11 strict then v12 heuristic, 5.8→v12 via `upgradeSceneV10`, 5.7→v12 identity, 5.6→v12 with `texture: 'off'`, 5.5/5.4/5.0–5.3 chained), the matrix-aware geometry normalizer (an active `matrix` is never snapped or clamped; v7 `arc`/`path` and 5.6–5.9 local geometry stay exact), and the strict envelope parser with machine `reason` codes.                                                                                                                    |
| Portable table    | [`src/lib/portable-table.ts`](../../src/lib/portable-table.ts), [`src/lib/transfer/portable-parse.ts`](../../src/lib/transfer/portable-parse.ts) (740), [`src/lib/transfer/portable-parse-fields.ts`](../../src/lib/transfer/portable-parse-fields.ts) (402), [`src/lib/transfer/portable-layout-parse.ts`](../../src/lib/transfer/portable-layout-parse.ts) (412), [`src/lib/transfer/party-export.ts`](../../src/lib/transfer/party-export.ts) (105) | The portable table shape (including `PortablePortal`, the required `texture` since 5.7, `width` since 5.9, location `visibleToPlayers` since 5.10, the optional `matrix` on scene primitives and the optional token `groupId` since 5.8), the owner-only sanitizer and fail-closed layout/portal export; field readers, layout/portal validation, the 5.7 `texture`, 5.8 token-group and 5.9 `width` rules and legacy `folder` conversion in the parser; the owner-table export.                                                                                                                                                  |
| Manifest          | [`src/lib/transfer/export-manifest.ts`](../../src/lib/transfer/export-manifest.ts)                                                                                                                                                                                                                                                                                                                                                                     | Parity manifest of 5.10: entities and fields that must be present (`backup`, `table`, `settings`, `grant`, `doc`, `session`, `chapter`, `location` (with `visibleToPlayers`), `locationGrid`, `locationCanvas`, `locationScene`, `scene` — whose `table.scene` entry covers `arc`, `path` L/C/A, `width` on every shape, primitive and token `groupId`, `texture` and the `matrix` carried as written — `portal`, `sceneToken` with optional `groupId`, `character`) and the explicit exclusions (private ids, invites, display token, credentials, removed legacy fields including `folder`) with reasons and policy references. |
| UI                | [`src/components/transfer/table-export-dialog.tsx`](../../src/components/transfer/table-export-dialog.tsx) (113), [`src/components/import-character-dialog.tsx`](../../src/components/import-character-dialog.tsx) (392)                                                                                                                                                                                                                               | Table export dialog and the import dialog.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Routes            | `src/app/api/export/route.ts`, `src/app/api/import/route.ts`, `src/app/api/auth/pre-consent/route.ts`                                                                                                                                                                                                                                                                                                                                                  | Export (sheets, archived sheets, owner tables), import, and the right-of-access backup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Public entry

[`src/lib/transfer/index.ts`](../../src/lib/transfer/index.ts) is the server
entry and [`shared.ts`](../../src/lib/transfer/shared.ts) the client-safe one;
routes import the entry and the dialogs import `shared`, so `fs` never reaches
the browser bundle. A deep import into `src/lib/transfer/**` or into
`portable-table`/`export-*` fails `npm run systems:check`. The import service
now lives inside `src/lib/transfer/`.

## Invariants

- One envelope for every JSON export. Exports always write format **5.11**;
  import accepts major 5 — 5.11, 5.10, 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3, 5.2, 5.1 and
  legacy 5.0 — and rejects 2.0–4.1, a minor newer than the current format
  (`5.12+`), the old application name, a foreign envelope or a newer-major file
  with a machine `reason`. Old exports are re-exported before the baseline;
  there is no converter.
- Scene content follows the envelope version: a 5.11 scene is written and read
  as v12 with `wallMode`; a 5.10 (or 5.9) scene is written and read as v11 and
  upgraded to v12 by the heuristic and keep the required `texture` (`off | soft | strong`), `width`
  0.1–2 on every shape, the matrix as written, flat homogeneous groups (`arc`,
  `path` contours L/C/A, `fillRule`, primitive and token `groupId`, portals and
  the optional affine `matrix`) and is validated strictly as v11; a 5.10
  location must carry boolean `visibleToPlayers` and 5.9 and older locations
  import hidden. A 5.7–5.10 scene without `texture` (or with an unknown value)
  or a 5.9/5.10 scene with an invalid `width` is rejected as `invalid_table`
  with the scene field named. A `width` on `rect`/`ellipse`/`polygon`/closed
  `arc` in a 5.0–5.8 file is `invalid_table` (`width` on those shapes exists
  only since 5.9 / v11), and a token `groupId` in a 5.0–5.7 file is
  `invalid_table` (flat token groups exist only since 5.8). A 5.8 scene is v10:
  it keeps its matrix, `texture` and token groups and
  is upgraded through v11 to v12 (`upgradeSceneV10`, `width` on a new
  shape is refused at parse time). A 5.7 scene is v9: it keeps its matrix and
  `texture` and is upgraded to v12 by the identity chain (`upgradeSceneV9`, no
  token groups appear). A 5.6 scene is v8: it keeps its matrix and is upgraded
  to v12 with `texture: 'off'` (`upgradeSceneV8`); a 5.5 scene is v7 and is
  upgraded to v12 without a matrix (`upgradeSceneV7`, v7 → v8 → v9 → v10 →
  v11 → v12); a 5.4 scene is v6 and is upgraded to v12 (`path` anchors become one
  C-contour, `upgradeSceneV6`); a 5.0–5.3 scene is v5 and goes
  v5→v6→v7→v8→v9→v10→v11→v12. Old files get `off` even if they happen to carry a
  stray `texture` field; the old formats never knew the field. The old shapes
  (rect/ellipse/polygon/polyline/label/tokens and v5/v6 `path` anchors) are
  snapped to the 0.5 grid before the upgrade; `arc` and v7 `path` geometry is
  exact and never snapped, and in a 5.6–5.10 scene the local geometry of a
  primitive with an active (non-identity) matrix is never snapped or clamped
  either: a snap would move the figure in the world. Invalid matrix rules,
  off-grid local geometry under an active matrix, a world image outside the
  canvas, a `texture` on a primitive/token/portal, (5.8–5.10) an invalid token
  `groupId` / a `groupId` shared by primitives and tokens, or (5.9/5.10) an
  invalid `width` make the strict scene PATCH refuse the scene, and the import reports
  `scene_restore_failed` instead of silently normalizing it. An explicit
  identity matrix keeps the old snap. 5.5 scenes are read strictly by
  `import-layout` (no `lenientGeometry`; old 5.5 forms were already snapped by
  `import-geometry`); `import-geometry` still snaps old shapes in a 5.10 file,
  while `width`/`texture`/`matrix`/token `groupId` are passed through.
- A table carries its layout: `chapters` (`ref`, `name`, `order`), `locations`
  (`ref`, `chapterRef`, `name`, `order`, `cols`, `rows`, `grid`, `background`,
  `scenes` with `sceneIndex`/`x`/`y`; every scene fits `cols`×`rows`) and scene parents (`chapterRef`, or membership in
  `locations[].scenes`; never both). `ref` values are short, unique, file-local
  identifiers; import assigns new `ch_…`/`loc_…` ids and dense `order` values in
  the file's order. The export is fail-closed: a broken stored layout refuses
  the export with `broken_layout` instead of writing an inconsistent hierarchy;
  a broken portal target refuses it with `broken_portal`.
- Portals (5.2) are portable transitions: `portals: [{ targetSceneIndex, x, y, label? }]`
  with the target as an index in `scenes` (a scene of the same location, never the
  scene itself). Export translates `sc_…` to the index and never writes `po_…`;
  import maps the index to the newly created scene id and generates a new `po_…`
  after the scenes are placed. A conflict at restore time (missing or unplaced
  target, source outside a location, service rejection) keeps the scenes and
  drops the portal with a `portal_restore_failed` warning. Legacy 5.0/5.1 files
  have no portals, and an older 0.52 importer accepts a 5.2 file as major 5 but
  ignores the portals.
- `folder` is legacy 5.0 only: export 5.10 never writes it. Import converts a
  5.0 scene's `folder` into a chapter (unique trimmed names in first-appearance
  order); a 5.0 table without folders yields empty `chapters`/`locations`; a
  `folder` in a file that already has `chapters`/`locations` is ignored with a
  `folder_ignored` warning.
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
- Import validates the app name, format, version, kind, fields, layout
  references (`chapterRef`, `sceneIndex` bounds/uniqueness, grid, background,
  positions, `activeSceneIndex` bounds) and counts. Portal references are checked
  at parse time too: `targetSceneIndex` in bounds, not the scene itself, the
  source and the target in the same location, at most 20 portals per scene. Unknown fields become
  warnings, a scene is validated by the scene service, and an archived sheet is
  restored as active with a warning. Layout restoration is fail-soft: a failed
  chapter/location gives `chapter_restore_failed`/`location_restore_failed`; a
  scene that does not fit its location (grid/background mismatch, overlap or
  service rejection) is still created and restored outside the location (in its
  chapter when possible) with `location_scene_skipped`; a failed scene gives
  `scene_restore_failed`; a failed parent assignment gives `scene_place_failed`;
  a portal that cannot be restored gives `portal_restore_failed`.
  `activeSceneIndex` maps by the original file index, not by the count of
  successfully created scenes.
- Size limits belong to import only: 8 MiB for a table file, 20 MiB for a full
  backup; a larger file is rejected with `payload_too_large`, not truncated.
  Export is never size-capped, because it serves the right of access.
- The manifest is a ratchet: a new envelope, table, scene or layout key without
  a manifest entry fails, and a forbidden key anywhere in an export fails
  (including the legacy `folder`). The format itself does not change in that
  test.
- Excel is built in the browser through the lazy SheetJS worker, from the same
  section definitions the JSON export uses; it is not an HTTP format. It
  carries no removed legacy fields either.

## Consumers and dependencies

The allowed dependencies are `storage`, `kernel`, `characters`, `parties`,
`scene`, the games contract and `ui-kit` (the export dialog). Transfer reads
sheets through the characters entry, tables through the parties entry (the
import service creates parties, notes, sessions and scenes, and the layout
restore creates chapters, locations and placements, through it) and the
portable tables. The import route checks the blocked flag through the kernel profile
reader, so `transfer → identity` is zero; the portable-table module reads the
party types through the client-safe `@/lib/parties/shared` entry.

## Gates and tests

- `npm run systems:check` lists transfer as `enforced`: imports only within the
  allowed list, no deep imports into its folder, new files at most 800 lines.
  `portable-table.ts` (525) and `portable-parse.ts` (740) are below the default
  budget and have no exception; the parser lives in `src/lib/transfer/`.
- Unit tests: `tests/unit/export/` (`excel`, `format`, `import`, `merge`,
  `import-geometry`, `import-geometry-path`, `import-scene-geometry`,
  `portable-table`, `portable-table-scenes`, `portable-table-portals`,
  `portable-table-canvas`, `portable-table-layout`,
  `portable-table-layout-validation`, `portable-table-layout-export`,
  `sanitize-filter`) and
  `tests/unit/export-completeness.test.ts`, which enforces the manifest, plus
  `tests/unit/docs-manifest-examples.test.ts` for the documented examples and
  `tests/unit/transfer-portable-v59.test.ts` for the current 5.11 envelope, the
  `width`, texture, matrix, portal, token-group and location `visibleToPlayers`
  round-trip, `width` on new shapes only since 5.9, `groupId` only since 5.8,
  `visibleToPlayers` only since 5.10, 5.0–5.6 → `off`, 5.8 → v12, and newer
  formats (`5.12+`/`6.0`/`4.1`) rejected. `tests/unit/transfer-portable-v56.test.ts`
  keeps the 5.6 envelope and matrix round-trip, now read as v12 with
  `texture: 'off'`. API
  import is covered by
  `tests/unit/api/import.test.ts`, `import-layout.test.ts`,
  `import-layout-failures.test.ts`, `import-legacy-folder.test.ts`,
  `import-archived.test.ts`, `import-portals.test.ts`, `import-legacy.test.ts`,
  `tests/unit/api/import-scenes-v6.test.ts` (5.6 matrix-aware import, 5.5→v12
  without a matrix, 5.4→v12, off-grid local geometry under an active matrix →
  `scene_restore_failed`), `tests/unit/api/import-scenes-v59.test.ts` (5.9→v12
  with `width`, invalid `width` → `scene_restore_failed`, 5.8→v12 with token
  groups/matrix/texture/portal, 5.0–5.8 with `width` on new shapes →
  `invalid_table`, and the D84 debt: invalid/mixed token `groupId` in 5.8 →
  `scene_restore_failed`),
  `tests/unit/export/import-geometry-path.test.ts`
  (the matrix-aware normalizer) and
  `tests/unit/transfer/import-scenes-legacy.test.ts` (5.0–5.3). Contract tests
  next door: `tests/unit/openapi-scene-v11.test.ts`,
  `openapi-scene-v11-matrix.test.ts`, `data-upgrade-scenes-v11.test.ts`,
  `data-upgrade-scenes-v10.test.ts`, `data-upgrade-scenes-v9.test.ts` and
  `data-upgrade-scenes-v8.test.ts`.
- Visual specs cover the export and import dialogs.
- The smoke suite checks `/api/export` and `/api/import` guards and the
  OpenAPI document that describes them.

## Known debt

- The portable envelope is **5.11** with scene v12, party v5 and API 1.21.0;
  R-11 `width` 0.1–2 on every shape, location `visibleToPlayers` and the
  earlier token `groupId`, `manualVitals` and polygon `holes` travel as ordinary
  scene/party fields (C-14a only documented some of them in OpenAPI and
  `docs/api.md`). R-10's live sheet HP is read from the roster on the client and
  is never stored in a scene or exported; drafts (D77) and Scenes-tab history
  (D79) are browser-local, and door links (D78) write ordinary `portals`. The
  frozen v5 `data:upgrade` converter's off-grid pass-through (C-13) is described
  in [data-storage.md](../data-storage.md); an export written after such an
  upgrade keeps the fractional coordinates until the user edits the scene.
- `import-layout` reads a 5.5 (v7) scene strictly: old 5.5 forms are already
  snapped by `import-geometry`, so a hand-edited 5.5 export with off-grid local
  geometry is not softened; a lenient 5.5 read would be a separate option. A
  `matrix` on a token/portal/scene, an invalid matrix, off-grid local geometry
  under an active matrix, world bounds outside the canvas or a `texture` on a
  primitive/token/portal are rejected by the strict scene PATCH and reported as
  `scene_restore_failed` — the rest of the table is still imported. A
  5.7–5.10 scene without `texture` (or a 5.9/5.10 scene with an invalid `width`)
  is rejected earlier as `invalid_table`, a 5.10 location without boolean
  `visibleToPlayers` is `invalid_table`, a `width` on `rect`/`ellipse`/
  `polygon`/closed `arc` in a 5.0–5.8 file and a token `groupId` in a 5.0–5.7
  file are `invalid_table`, and a stray `texture` in a 5.0–5.6 file is ignored
  (the scene gets `off`), because those formats never knew the field.
  `import-geometry` still snaps old shapes in a 5.10 file; `width`, `matrix`,
  `texture` and token `groupId` pass through.
- `export-utils.ts` (548) assembles the client envelope and builds the Excel
  workbook; the worker split is the next step if the file grows.
- `portable-parse-fields.ts` (402) and `portable-parse.ts` (740) are one parser
  split by responsibility; a further split is only worth it if field readers
  grow beyond the default budget.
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
