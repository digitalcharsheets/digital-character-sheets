---
title: "Export format"
description: "Portable JSON/Excel export envelope (format 5.11), tables, layout, canvas, location visibility, portals, scene v12 with explicit line/area walls, width, texture, matrix, token groups and import rules"
---

# Export format

Digital Character Sheets uses one portable envelope for single-character,
single-table and full-backup JSON exports. The user-facing import accepts only
this format; the current version is **5.11**, additive to major 5, and the import
also accepts **5.10**, **5.9**, **5.8**, **5.7**, **5.6**, **5.5**, **5.4**, **5.3**, **5.2**, **5.1** and
**5.0** (see [api.md](api.md) and [deployment.md](deployment.md#upgrades)).

## JSON envelope

All JSON exports share the same envelope. Version **5.11** writes the baseline
sheet, scene and party versions and none of the removed fields; a table carries
`scenes`, `activeSceneIndex`, the chapters (`chapters`), the locations with
their scene placements and `cols`/`rows` canvas (`locations`, 5.3), scene
`portals` (5.2), `settings` carries the four visibility flags, and a backup
carries `archivedCharacters`. Version 5.11 files (party v5: every location carries
`visibleToPlayers`; scenes v12 with explicit `wallMode`, `width` on every
shape, required `texture`, optional `matrix`, optional token `groupId`), 5.10
files (scenes v11, same fields without `wallMode`) 5.8
files (scenes v10, required `texture`, optional `matrix`, optional token
`groupId`), 5.7 files (scenes v9, required `texture`, optional `matrix`), 5.6
files (scenes v8, optional `matrix`), 5.5 files (scenes v7), 5.4 files (scenes
v6), 5.3 files (location canvas), 5.2 files (layout without the canvas fields),
5.1 files (layout without portals) and 5.0 files without the layout fields
remain importable; legacy files have no `texture`, so their scenes get `off`.

```json
{
  "metadata": {
    "appName": "Digital Character Sheets",
    "format": "dcs-export",
    "version": "5.11",
    "kind": "character",
    "exportDate": "2026-11-08T21:32:41.717Z",
    "characterCount": 1,
    "config": { "...": "..." }
  },
  "character": {
    "id": "…",
    "systemId": "dnd5e",
    "schemaVersion": 4,
    "name": "…"
  }
}
```

- `kind: "character"` — one `character`, plus the `config` of exported sheet
  sections.
- `kind: "table"` — one `table` (see [Tables](#tables)).
- `kind: "backup"` — `characters`, `archivedCharacters` and `tables` arrays,
  optionally `account`. All arrays may be empty, but not every one at once.
- `characterCount` is always present; `tableCount` is present for `table` and
  `backup` exports; `archivedCharacterCount` is present when a backup carries
  archived sheets.

Exports always write the `Digital Character Sheets` application name and format version **5.11** (party v5: every location carries the boolean `visibleToPlayers`; scene schema v12: the required `texture` `off | soft | strong`, `arc`, `path` contours L/C/A with `fillRule`, `width` 0.1–2 on every shape, explicit `wallMode: 'line' | 'area'` on a closed wall, optional `groupId` on shapes/labels and on tokens, and the optional affine `matrix` on shapes and labels). Import accepts major 5: 5.11, 5.10, 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3, 5.2, 5.1 and legacy 5.0; a 5.11 or 5.10 file must carry `visibleToPlayers` on every location (a missing or non-boolean value is `invalid_table`), while locations from 5.9 and older are imported hidden (`visibleToPlayers: false`) because the field did not exist before 5.10. A 5.11 scene is validated strictly as v12; a 5.10 or 5.9 scene is validated strictly as v11 and then upgraded to v12 by the v11 line/area heuristic (including `matrix`, `texture`, token `groupId` and `width`), while a 5.9 scene without `texture` (or with an unknown value) or with an invalid `width` is `invalid_table`; a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file is `invalid_table` (the field did not exist before 5.9); a token `groupId` in a 5.0–5.7 file is `invalid_table` (flat token groups did not exist before 5.8); 5.8 scenes (v10) are upgraded to v12 by the identity step and the heuristic with `matrix`, `texture` and token groups (no `width` on a new shape is accepted), 5.7 scenes (v9) to v12 by the identity chain with `matrix` and `texture` (no token groups appear), 5.6 scenes (v8) to v12 with `texture: "off"` and keep their `matrix`, and 5.5 scenes (v7), 5.4 scenes (v6) and older 5.x scenes (v5) go through the chain to v12 (`texture: "off"`). A newer minor (`5.12+`), the old pre-rename name
(`DigitalCharsheets-qwen`) and older format versions (2.0–4.1) are rejected on
import with a machine `reason` (see [Import rules](#import-rules)).

## Tables

A portable table carries only the owner's personal data. The owner is the
exporter: tables where the user is a player are never exported.

- identity: `name`, `description`, `systemId`, `archivedAt` and the full
  `settings` (roster, other characters, handouts, journal, default grant);
- `grants` of the owner only: `characterRef` (the source sheet id),
  `mode`, `permissions`, `kind`, `active`, `visibleToPlayers`;
- `notes` (GM notes), `shared` (notes/handouts) and `journal` (sessions with
  GM notes, recap, XP and loot);
- `chapters` in manual order: `ref` (a short stable identifier inside the
  file), `name` and `order`; `locations`: `ref`, `chapterRef`, `name`, `order`,
  `cols`/`rows` (the location canvas, 5.3+; integer cells 8–480), `grid`
  (`unit`, `size`), `background` and, since 5.10, `visibleToPlayers` (boolean;
  required in a 5.11/5.10 file, absent in older files and read as `false`), plus
  `scenes` — placements
  `{ sceneIndex, x, y }` where `sceneIndex` is the index in the table's `scenes`
  array. A solo scene in a chapter carries `chapterRef`; a scene in a location
  has no `chapterRef` and is referenced by `locations[].scenes`; a scene with
  no parent has neither. `ref` values are unique within the file and are not
  server ids: import always assigns new internal ids. `chapters` and
  `locations` are always written (empty arrays when the table has none).
- `scenes` with vector primitives and tokens, `activeSceneIndex` (index in the
  array, validated against the scenes array) and, per scene, the required
  `texture` (`off | soft | strong`), `visibleToPlayers`, `chapterRef`, optional
  `portals` and the initiative tracker. A primitive carries the v12 geometry
  (`arc`, `path` contours L/C/A), `width` (5.9; every shape), `groupId` and, since
  5.6, its optional affine `matrix` as written; the scene `v`/`id`/`rev` are server-owned and not written.
  `texture` is mandatory since 5.7: a 5.7+ file without it (or with a value
  other than `off | soft | strong`) is `invalid_table`; `texture` is a scene
  field only — a `texture` on a primitive, token or portal is rejected by the
  strict scene parse. Tokens keep `characterId` but never `memberId`:
  member ids are not portable, so an import drops the link to a sheet that was
  not exported. Since 5.8 a token may carry an optional `groupId` (`grp_` + 10
  Crockford) for a flat, homogeneous token group: the group is written and
  restored as is, and the same `groupId` may not appear on both primitives and
  tokens; HP, initiative, `visible`/`showHp`, `manualVitals` and sheet links
  stay per-token. A token `groupId` in a 5.0–5.7 file is `invalid_table`; a
  5.8/5.9 file with an invalid group id or a mixed group is rejected by the
  strict scene PATCH on import (`scene_restore_failed`). `width` 0.1–2 is part of
  5.9: it is written on any shape (`rect`, `ellipse`, `polygon`, `polyline`, open
  or closed `arc`, any `path`), a plain closed fill stores it without a visual
  effect (a door without `width` draws 0.2, every default 0.24), and a `width`
  on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file is `invalid_table`.
- `portals` (5.2): `[{ targetSceneIndex, x, y, label? }]`, at most 20 per scene,
  `x`/`y` on the 0.5 grid inside the scene, `label` 1–80 trimmed. The target is
  an index in the table's `scenes` array and must be another scene of the same
  location (the source scene must be placed in a location). The server `po_…`
  ids are not portable: import generates new ones and maps the index to the
  newly created `sc_…`; a legacy 5.1 file has no portals.

A location owns `cols`/`rows` (its fixed canvas), `grid` and `background`;
scenes keep their own `grid.cols`/`grid.rows`, so the sizes of scenes in one
location may differ, but every placement must fit the canvas
(`x + scene.grid.cols <= cols`, `y + scene.grid.rows <= rows`). `folder` is not
written: it is the 5.0 scene folder, converted on import into chapters. The
export is fail-closed: if the stored layout violates the invariants (a dangling
reference, a scene in two places, a grid or background mismatch, a scene
outside the canvas, an overlap, a portal whose target is missing or outside the
location), the table export is refused with `broken_layout` — or `broken_portal`
for an invalid portal — instead of writing a partially consistent hierarchy. A full backup (`?tables=1`, pre-consent) that
includes such a table is refused as a whole rather than silently dropping the
table.

Never exported: `folder` (legacy 5.0 hierarchy), account uids (`uid`,
`ownerUid`, `archivedBy`), party members
and their `m_…` ids, other members' grants, the invite hash and display
tokens. Member-scoped data keeps only its meaning: a restricted handout is
written as `visibility: "restricted"`, and a journal session records whether
the owner attended instead of the attendance list. On import such a handout
becomes visible to all and a warning is reported (no silent loss).

Server-owned values are not portable: sheet and document `rev`, document ids
and document timestamps are regenerated on import; the session `date`, XP and
loot are data and travel with the file.

## File names

- Single character: `dcs_character_<name>_<YYYY-MM-DD>.json`
- Single table: `dcs_table_<name>_<YYYY-MM-DD>.json`
- Full backup: `dcs_backup_<login>_<YYYY-MM-DD>.json`
- Excel: `dcs_character_<name>_<YYYY-MM-DD>.xlsx`

The file name is not part of the format: import validates the content only.

## Excel export

Excel remains character-only; tables are JSON only. The sheet follows the same
base name and starts with the same technical block before the human-readable
sections:

`App`, `Format`, `Format version` (`5.9`), `Kind`, `Export date`,
`Character ID`, `Character`, `Game system`.

The human-readable section titles and row labels live in the module adapter
(`src/games/<id>/excel.ts`) and are resolved through i18n (`io.excel.*`) in the
site language at export time. The core only writes the technical block and
concatenates the module sections, so a new game does not touch
`export-utils.ts`.

The sheet is named after the character.

## Import rules

The user-facing import (`POST /api/import`, and the dialog client-side)
accepts only the `dcs-export` format of major version 5 (5.11, 5.10, 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3,
5.2, 5.1 and 5.0) and validates `appName`, `format`, version, `kind`, the payload
fields, the
layout structure (including the location canvas), portal references and the
counts. Every refusal returns a machine `reason`; the UI
translates it through `io.importError*`. There is no converter for old exports
(2.0–4.1).

| File                                                                                                                                                                                                                                                                                                                                                              | `reason`                                                                                 | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dcs-export` **5.11** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                   | —                                                                                        | Imported: characters first, then owner tables with grants mapped to the new sheet ids; chapters, locations with `visibleToPlayers`, their `cols`/`rows` canvas, placements and scene portals are recreated with new internal ids; scenes are v12 and are validated strictly as v12, keeping `arc`, `path` contours L/C/A, `fillRule`, `width`, `wallMode`, primitive and token `groupId`, the affine `matrix` and `texture` as written (geometry of a matrix primitive is not snapped).                                                                                                                                                                                                                                                                                                                                                                                         |
| `dcs-export` **5.10** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                   | —                                                                                        | Imported the same way; locations must carry boolean `visibleToPlayers`; scenes are v11 and are validated strictly as v11, then upgraded to v12 by the v11 → v12 line/area heuristic; `arc`, `path`, `width`, `groupId`, `matrix` and `texture` are preserved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `dcs-export` **5.9** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported: characters first, then owner tables with grants mapped to the new sheet ids; chapters, locations with their `cols`/`rows` canvas, placements and scene portals are recreated with new internal ids (portal target index → new `sc_…`, new `po_…`); scenes are v11, with `arc`, `path` contours L/C/A, `fillRule`, `width` on every shape, primitive and token `groupId`, the affine `matrix` and `texture` preserved as written (`arc`/`path` geometry and the local geometry of a primitive with a matrix are not snapped), validated strictly as v11 and upgraded to v12 by the v11 → v12 heuristic. A 5.9 scene without `texture` or with an unknown value is `invalid_table`; an invalid `width` (outside 0.1–2 or a wrong type), an invalid token `groupId` or a group shared by primitives and tokens is rejected by the strict PATCH (`scene_restore_failed`). |
| `dcs-export` **5.8** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes are v10 and are upgraded through v11 to v12 by the identity step `upgradeSceneV10`, with `arc`, `path` contours L/C/A, `fillRule`, primitive and token `groupId`, the affine `matrix` and `texture` preserved as written (`arc`/`path` geometry and the local geometry of a primitive with a matrix are not snapped); token groups are kept and `width` on `rect`/`ellipse`/`polygon`/closed `arc` is `invalid_table`. A 5.8 scene without `texture` or with an unknown value is `invalid_table`; an invalid token `groupId` or a group shared by primitives and tokens is rejected by the strict PATCH (`scene_restore_failed`).                                                                                                                                                                                                                 |
| `dcs-export` **5.7** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes are v9 and are upgraded to v12 by the identity chain, with `arc`, `path` contours L/C/A, `fillRule`, primitive `groupId`, the affine `matrix` and `texture` preserved as written; token groups do not appear (a token `groupId` in a 5.7 file is `invalid_table`). A 5.7 scene without `texture` or with an unknown value is `invalid_table`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `dcs-export` **5.6** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes are v8 with `arc`, `path` contours L/C/A, `fillRule`, `groupId` and `matrix` preserved as written; they are upgraded to v12 with `texture: "off"` (`arc`/`path` geometry and the local geometry of a primitive with a matrix are not snapped).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `dcs-export` **5.5** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes are v7 (`arc`, `path` contours L/C/A, `fillRule`, `groupId`) and are upgraded to v12 on import without a matrix (`arc`/v7 `path` geometry is not snapped); `texture` becomes `off`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `dcs-export` **5.4** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes are v6 (`path` anchors, `groupId`) and are upgraded to v12 on import: the path becomes one C-contour, the old forms are snapped to 0.5 before the upgrade; `texture` becomes `off`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `dcs-export` **5.3–5.0**                                                                                                                                                                                                                                                                                                                                          | —                                                                                        | Imported as well: a 5.3 (or older 5.x) table with v5 scenes is upgraded to v12 on import (v5→v6→v8→v9→v10→v11→v12, `texture: "off"`); a 5.0–5.2 location without a canvas gets the legacy bbox canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `dcs-export` **5.2** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; a location without `cols`/`rows` gets the legacy canvas `max(48, bbox)` × `max(32, bbox)` over its placed scenes (empty location → 48×32).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `dcs-export` **5.1** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; 5.1 has no portals and its locations without canvas get the legacy canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `dcs-export` **5.0** with baseline sheets, a table or a backup                                                                                                                                                                                                                                                                                                    | —                                                                                        | Imported the same way; scenes with `folder` get a chapter per unique trimmed folder in first-appearance order, and a 5.0 table without structure yields empty `chapters`/`locations`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `dcs-export` **2.0–4.1** with the current app name                                                                                                                                                                                                                                                                                                                | `unsupported_version`                                                                    | Rejected with a "re-export" message: the owner re-exports from the older build before the baseline.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Any version with the old app name `DigitalCharsheets-qwen`                                                                                                                                                                                                                                                                                                        | `legacy_app`                                                                             | Rejected with a "re-export" message.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Another `appName`                                                                                                                                                                                                                                                                                                                                                 | `foreign_app`                                                                            | Rejected as another application's file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Another `format` value                                                                                                                                                                                                                                                                                                                                            | `foreign_format`                                                                         | Rejected as an unknown format.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Bare arrays, bare characters, v1 envelopes or non-object JSON                                                                                                                                                                                                                                                                                                     | `bad_format` / `no_metadata`                                                             | Rejected with a "re-export" message.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| No `version` / another major / unknown `kind`                                                                                                                                                                                                                                                                                                                     | `no_version` / `unsupported_version` / `no_kind`                                         | Rejected with a machine `reason`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A **5.0–5.11** envelope whose sheet is not on the current `schemaVersion` (or has an unknown `systemId`)                                                                                                                                                                                                                                                          | `invalid_character`                                                                      | Rejected: a baseline envelope must carry baseline sheets; re-export from the current build.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A **5.x** envelope with a minor newer than the current format (`5.12+`) or any other major                                                                                                                                                                                                                                                                        | `unsupported_version`                                                                    | Rejected with a "re-export" message: the file was written by a newer build.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A table whose `chapters`/`locations` break the layout contract (duplicate `ref`, unknown `chapterRef`, `sceneIndex` out of bounds or duplicated, a scene both in a chapter and in a location, bad grid/background/position, invalid or missing 5.3 canvas, a scene outside the canvas, a legacy bbox above 480, limit exceeded, `activeSceneIndex` out of bounds) | `invalid_table`                                                                          | Rejected as a whole; the error names the offending field.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| A **5.7/5.8/5.9/5.10/5.11** table whose scene has no `texture` (or has a value other than `off                                                                                                                                                                                                                                                                    | soft                                                                                     | strong`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `invalid_table` | Rejected as a whole; the error names `texture`. |
| A **5.11/5.10** table whose location has no boolean `visibleToPlayers`                                                                                                                                                                                                                                                                                            | `invalid_table`                                                                          | Rejected as a whole; the error names the location flag.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| A **5.0–5.7** table whose token carries `groupId`                                                                                                                                                                                                                                                                                                                 | `invalid_table`                                                                          | Rejected as a whole: flat token groups exist only since 5.8 (schema v10); the error names the 5.8 format.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| A **5.0–5.8** table whose `rect`/`ellipse`/`polygon`/closed `arc` carries `width`                                                                                                                                                                                                                                                                                 | `invalid_table`                                                                          | Rejected as a whole: `width` on those shapes exists only since 5.9 (schema v11); the error names the 5.9 format.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A table whose `portals` break the contract (not an array, more than 20, bad `targetSceneIndex` — out of bounds, the scene itself or another location, source outside a location, bad `x`/`y`, empty/too long `label`)                                                                                                                                             | `invalid_table`                                                                          | Rejected as a whole; the error names the offending portal field.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A table whose scene has an invalid `matrix` (not 6 finite numbers, `                                                                                                                                                                                                                                                                                              | det                                                                                      | < 1e-6`, σ outside 0.01–100, `                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | e               | ,                                               | f   | > 10000`, or a `matrix`on a token/portal/scene), off-grid local geometry under an active matrix, a world image outside the canvas (the world AABB of a shape, or a`label`'s anchor, beyond `[0, cols] × [0, rows]`±`1e-4`), (5.8/5.9) an invalid token `groupId`or a`groupId`shared by primitives and tokens, or (5.9) an invalid`width` | — (warning `scene_restore_failed`) | The scene is not restored with silently snapped or clamped geometry: the strict scene PATCH rejects it and the import reports a warning; the rest of the table is imported. |
| Empty payload or missing/wrong `character`/`characters`/`table`                                                                                                                                                                                                                                                                                                   | `missing_character` / `missing_characters` / `missing_table` / `invalid_table` / `empty` | Rejected.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

- **5.0–5.11** natively: character, table and backup, including scenes, chapters,
  locations with their canvas, placements, portals and archived sheets. The
  baseline data versions are
  `schemaVersion` 4 for `dnd5e`, 11 for `dh1`, 9 for `dh2` and 5 for `sandbox`;
  the import runs the same current version rules as the runtime and rejects an
  older sheet version.
- **Legacy scene geometry on import.** A 5.x export written by an older build
  may contain coordinates outside the 0.5 grid. Such scenes are imported: the
  old forms (rect/ellipse/polygon/polyline/label/tokens and v5/v6 `path`
  anchors) are snapped to 0.5 before the scene is written; a quarter-grid
  ellipse whose bounding-box corners are already on 0.5 is preserved. The exact
  v7 geometry of a 5.5 scene — `arc` and `path` contours (L/C/A) — is never
  snapped. For a 5.6/5.7/5.8/5.9 scene, the local geometry of a primitive with an active
  (non-identity) matrix is never snapped or clamped either: a snap would move
  the figure in the world. An invalid matrix, off-grid local geometry or a
  world image outside the canvas (the world AABB of a shape, or a `label`'s
  anchor, beyond `[0, cols] × [0, rows]` ± `1e-4`) is rejected by the strict
  scene PATCH and reported as `scene_restore_failed` instead of being
  normalized. An explicit identity matrix keeps the old snap. This applies only
  to the import path — the normal scene PATCH stays strict for new off-grid
  values.
- Older exports keep their removed fields (`gameSystem`, `advancedPath`,
  `alternatePath`, migration provenance, the old `email`), which the baseline
  no longer accepts; re-exporting is the only path. A `5.x` file cannot smuggle
  those fields back: the legacy-field filter removes them on every boundary
  (JSON, backup, Excel, right of access, import and the fallback of a removed
  plugin), and the export manifest treats them as forbidden keys (including
  `folder`, which 5.9 does not write).

A table file is validated by the same parser the import uses. Unknown fields
are reported as warnings instead of being dropped silently; scenes are
validated by the server scene service on import, and an archived sheet is
restored as an active one with a warning. Member-scoped values keep only their
meaning (see [Tables](#tables)).

Layout import is fail-soft. Chapters and locations are created first, in the
file's `order` with dense `0..n-1` numbering (so the manual order survives even
if the file was not sorted); locations need their chapter. Scenes are created
in the exported order; a scene placed in a location inherits the location's
grid unit/size and background. If the file's scene disagrees with its location,
or the placement overlaps another scene or is rejected by the layout service,
the scene is still created and restored outside the location — in its chapter
when possible — with a `location_scene_skipped` warning. A failed chapter or
location reports `chapter_restore_failed` / `location_restore_failed` and its
scenes are restored without that parent; a scene that fails to be created
reports `scene_restore_failed`; a failed parent assignment reports
`scene_place_failed`; a portal that cannot be restored (source or target not
placed in the same location, missing target, service rejection) reports
`portal_restore_failed`, keeps the scenes and leaves the source without that
portal. `activeSceneIndex` selects the scene with the same original index even
when another scene failed. A legacy `folder` on a file that already has
`chapters`/`locations` is ignored with a `folder_ignored` warning.

An older 0.52 importer still accepts a 5.3 file because it only checks the
major version; it ignores `portals` and the location `cols`/`rows` canvas (no
warning is guaranteed), so the transitions and canvas are lost; an older 0.51
importer accepts 5.1–5.3 and drops the unknown `chapters`/`locations` fields
with `unknown_field` warnings, so the scenes are imported without their
hierarchy. Re-import the file with the current build to restore the layout,
canvas and portals.

The import takes at most **8 MiB** for a table file and **20 MiB** for a full
backup; a larger file is rejected with `payload_too_large`, not truncated.
These limits belong to import only — export is never size-capped (see
[Right of access](#right-of-access)).

The import is performed by the authenticated `POST /api/import`; the response
lists created characters and tables plus `warnings` for everything skipped.

The server-owned `rev` counter of a sheet is not exported and is ignored on
import: the revision belongs to one file on one server, and a sheet written
into another account starts its own count.

Exports always use format **5.11**. Each character has a machine `systemId`
(`dnd5e`, `dh1`, `dh2`), the module `schemaVersion` (`4` for `dnd5e`, `11` for
`dh1`, `9` for `dh2`) and no legacy `gameSystem` mirror. Dark Heresy divination
fields are stable IDs (`"divination": "mutationWithout"`,
`"divinationEffect": "minorMutation"`), and the gender is the canonical code
(`male`, `female`, `unspecified` or `""`), not the displayed label. DH1 `rank`
and `characterClass` are computed from the career and spent XP at export time,
so the JSON cannot carry a stale rank snapshot; the chosen career paths travel
in `rankChoices` only (`advancedPath`/`alternatePath` are removed). DH1 and DH2
`movement` is recomputed from the sheet's characteristics at export time for
the same reason, so a creation snapshot cannot survive characteristic advances.
The `carry` limits and total weight are recomputed the same way, from the
sheet's SB+TB and inventory.

Dark Heresy exports also carry `conditions` (the structured disorder/
defilement/mutation/rudiment list) in JSON; the Excel section shows them as a
small `name`/`kind`/`effect`/`source` table. The field is optional, so a 5.x
sheet without it imports with an empty list.

The portable shape drops the owner id, legacy provenance (`migratedFrom*`,
`originalFirebaseId`) and service fields; the owner is taken from the current
session on import, and `rev`/`userId` are not portable. `gameSystem` and the
DH1 `advancedPath`/`alternatePath` fields are not exported either:
`systemId` is the only edition discriminant and `rankChoices` is the only
stored DH1 path choice.

## Right of access

`POST /api/auth/pre-consent` returns a 5.11 backup envelope with the account's
sheets, archived sheets and owner tables before the privacy policy is
accepted. The right of
access does not depend on consent, so the export is available without it. The
same envelope is built by **Backup All** from `GET /api/export` (sheets),
`GET /api/export?archived=1` (archived sheets) and `GET /api/export?tables=1`
(owner tables). Export is never truncated or
size-capped: the 8 MiB table and 20 MiB backup limits belong to import, and a
data-subject export must not be refused for size.

## Lazy SheetJS and the Excel worker

The Excel writer is `xlsx` (SheetJS). It never enters the initial client graph:
`exportCharacterToExcel` validates the sheet and builds the row arrays in the
main thread, then hands them to a classic Web Worker. The worker loads the
generated `public/vendor/xlsx/xlsx.mini.min.js` (from the pinned npm package) with `importScripts`, serializes
the workbook off the main thread and returns an `ArrayBuffer`; the page turns it
into a `Blob` download. On a 1000 × 4 sheet `XLSX.write` takes ~16 ms (bench),
and that work no longer blocks typing or scrolling.

If a Worker cannot be created (old browser, Node tests), the function falls
back to the previous dynamic `import('xlsx')` + `writeFile` path, so the public
behaviour and file format do not change. The vendored bundle is served from our
own origin, so the CSP (`script-src 'self'`) needs no exception. Measured on
`next build`: the initial chunk set for `/` and `/admin` shrank from 2947 KB to
2578 KB; SheetJS is a worker/vendor asset fetched only on export.

## Where the code lives

- [`src/lib/export-shared.ts`](../src/lib/export-shared.ts) — envelope
  constants and builders without browser APIs (also used by the server).
- [`src/lib/export-utils.ts`](../src/lib/export-utils.ts) — envelope assembly
  for the client, file names and the Excel workbook writer.
- [`src/lib/export-parse.ts`](../src/lib/export-parse.ts) — the strict envelope
  parser and the machine `reason` codes; used by the client dialog and by the
  import route.
- [`src/lib/export-legacy.ts`](../src/lib/export-legacy.ts) — the legacy-field
  filter applied at every export/import boundary.
- [`src/lib/transfer/index.ts`](../src/lib/transfer/index.ts) — the system entry
  (server); [`src/lib/transfer/shared.ts`](../src/lib/transfer/shared.ts) — the
  client-safe part.
- [`src/lib/transfer/import-service.ts`](../src/lib/transfer/import-service.ts)
  — the server import: creates characters, then owner tables with mapped
  grants, and reports warnings.
- [`src/lib/portable-table.ts`](../src/lib/portable-table.ts) — portable table
  shape (including chapters, locations, placements and portals), owner-only
  sanitizer and fail-closed layout/portal export; imported through
  `@/lib/transfer/shared`.
- [`src/lib/transfer/portable-parse.ts`](../src/lib/transfer/portable-parse.ts),
  [`portable-parse-fields.ts`](../src/lib/transfer/portable-parse-fields.ts) and
  [`portable-layout-parse.ts`](../src/lib/transfer/portable-layout-parse.ts) —
  the table parser: field readers, layout/portal validation, legacy `folder`
  conversion and `folder_ignored` warning.
- [`src/lib/transfer/import-layout.ts`](../src/lib/transfer/import-layout.ts) —
  fail-soft restoration of chapters, locations, scenes, placements and portals.
- [`src/lib/transfer/export-manifest.ts`](../src/lib/transfer/export-manifest.ts)
  — parity manifest of the current format (5.11; 5.10 and older are compatible subsets): entities and fields that must be in the
  file (`backup`, `table`, `settings`, `grant`, `doc`, `session`, `chapter`,
  `location` (with `cols`/`rows` and, since 5.10, `visibleToPlayers`),
  `locationGrid`, `locationScene`, `scene`
  (with the required `texture` and, since 5.9, `width` on every shape),
  `portal`, `sceneToken` (optional `groupId` since 5.8), `character`) and the explicit exclusions (account uid, member ids, invites,
  display token, credentials, and the `legacy-fields` exclusion for
  `gameSystem`, `advancedPath`, `alternatePath`, migration provenance, the old
  `email` and the scene `folder`) with reasons and policy references.
  `tests/unit/export-completeness.test.ts` enforces it as a ratchet: a new
  envelope/table/scene key without a manifest entry fails, and a forbidden
  (legacy or private) key anywhere in the export fails.
- [`src/games/dnd5e/export.ts`](../src/games/dnd5e/export.ts),
  [`src/games/dh1/export.ts`](../src/games/dh1/export.ts),
  [`src/games/dh2/export.ts`](../src/games/dh2/export.ts) — JSON field
  selection per module.
- [`src/games/dnd5e/excel.ts`](../src/games/dnd5e/excel.ts),
  [`src/games/dh1/excel.ts`](../src/games/dh1/excel.ts),
  [`src/games/dh2/excel.ts`](../src/games/dh2/excel.ts) — Excel sections per
  module; generic section writer in
  [`src/games/shared/excel.ts`](../src/games/shared/excel.ts).
- [`src/lib/character-portable.ts`](../src/lib/character-portable.ts) — drops
  service fields from the portable shape and keeps `rev`/`userId`/`__page`/`__seq`
  as the host knows them.
- [`src/app/api/export/route.ts`](../src/app/api/export/route.ts) — HTTP export.
- [`src/app/api/auth/pre-consent/route.ts`](../src/app/api/auth/pre-consent/route.ts)
  — right-of-access backup.
- [`src/components/transfer/table-export-dialog.tsx`](../src/components/transfer/table-export-dialog.tsx)
  and [`src/components/import-character-dialog.tsx`](../src/components/import-character-dialog.tsx)
  — UI.

## Related

- [api.md](api.md) — `GET /api/export` and `POST /api/import`
- [data-storage.md](data-storage.md) — on-disk character format and the data
  baseline
- [deployment.md](deployment.md#upgrades) — converting a 0.48 data directory
  before the upgrade
- [ADR 0013](adr/0013-data-baseline.md) — export 5.0 baseline and the rejected
  legacy formats; 5.1 adds the layout, 5.2 the scene portals, 5.3 the location
  canvas, 5.4 scene v6 (`path`/`groupId`), 5.5 scene v7 (`arc`, `path`
  contours L/C/A, `fillRule`), 5.6 scene v8 (affine `matrix`), 5.7 scene v9
  (`texture` `off | soft | strong`, required), 5.8 scene v10 (`groupId` on
  tokens as well as primitives, flat homogeneous token groups), 5.10 location
  visibility, 5.11 scene v12 and 5.9/5.10 scene v11 (`width` 0.1–2 on every shape: `rect`/`ellipse`/`polygon`/`polyline`/`arc`/`path`, R-11 closed).
- [parties.md](parties.md) — tables, grants and documents
