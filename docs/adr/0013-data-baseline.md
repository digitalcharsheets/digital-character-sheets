---
title: "ADR 0013: data baseline and offline data:upgrade"
description: "ADR: the data baseline versions, export 5.11, location canvas, the offline data:upgrade and preflight, and the removal of legacy tooling"
---

# ADR 0013: data baseline and offline data:upgrade

- **Status:** accepted, amended 2026-12-17/19 (D66: party 4; D70: scene 6, export 5.4; D74a: scene 7, export 5.5; D74c/D75: scene 8, export 5.6, API 1.13.0, target 8; D76: scene 9, export 5.7, API 1.14.0, target 9; D77–D83: baseline unchanged; D84: scene 10, export 5.8, API 1.15.0, target 10; D85: scene 11, export 5.9, API 1.16.0, target 11; D86: launch-time automatic invocation of the same offline upgrade; D88: party 5, export 5.10, API 1.17.0; D103: scene 12, export 5.11, API 1.20.0, target 12)
- **Date:** 2026-12-14
- **Deciders:** project owner, implementation
- **Supersedes:** ADR 0002 (legacy migration tooling) and ADR 0004 (legacy aliases), both removed; extends [ADR 0009](0009-scene-system.md), [ADR 0010](0010-wave-3-boundaries.md) and [ADR 0011](0011-storage.md)

## Context

The data layer carried its own compatibility stack on top of the current
schemas:

- 21 sheet migration steps (five shared, plus DH and D&D steps) and read-time
  normalization for older versions, run on startup and on lazy read/save;
- aliases in `plugin.json` and a `gameSystem`/`edition` resolver that guessed a
  plugin for a sheet without `systemId`, with `gameSystem` kept in every sheet
  as a legacy mirror;
- `legacy-import` converters and `LegacyImportContext` in the plugin contract
  for a Firestore import that was no longer reachable from the runtime;
- `migratedFrom*`, `originalFirebaseId` and a separate `email` login alias in
  the profile, a scene v1 reader with a frozen geometry converter, `party.json`
  v1 with a legacy `initiative` block, old random-common invite codes and
  43-character display links accepted by hash;
- export format 4.1 with hand-written import branches for 2.0, 2.1, 3.0 and
  4.0, and an old application name accepted for pre-rename backups;
- an offline Python migration tool set in `scripts/legacy-migration/` and a
  `legal:backfill` script with its own test, both outside the normal gates and
  describing schemas that no longer existed;
- old versions could be normalized silently on startup, so the effective data
  format depended on which binary had last touched a file.

There are no external installations with old plugin versions, and the only
pre-baseline data to convert is a data directory written by 0.48. The
compatibility code was therefore a large, largely untested surface that kept
old fields, personal data and guessing rules alive.

## Decision

1. **Raise the minimum versions to a new baseline.** The runtime reads and
   writes only these versions; a file below the minimum is rejected or
   quarantined and the offline upgrade must run first.

   | Object               | Version                                   |
   | -------------------- | ----------------------------------------- |
   | `user.json`          | 9                                         |
   | D&D 5e sheet         | 4                                         |
   | Dark Heresy 1e sheet | 11                                        |
   | Dark Heresy 2e sheet | 9                                         |
   | sandbox sheet        | 5                                         |
   | scene                | 12                                        |
   | `party.json`         | 5                                         |
   | export               | 5.11                                      |
   | manifest             | `manifestVersion: 3`, `pluginApi: ^2.0.0` |

   Party documents, named invites and `shares.json` stay at version 1; the
   scene v1 reader is not part of the runtime. The 0.49–0.51 baseline was
   scene 3 / party 2 / export 5.0; the LOCATIONS update below explains the
   move to scene 4 / party 3 / export 5.1, the GM-RUN update moves it to
   scene 5 / party 3 / export 5.2, and the location-canvas update (D66) moves
   it to scene 5 / party 4 / export 5.3; the scene-v6 update (D70) moves it to
   scene 6 / party 4 / export 5.4; the scene-v7 update (D74a) moves it to
   scene 7 / party 4 / export 5.5; the scene-v8 update (D74c, see below) moves
   it to scene 8 / party 4 / export 5.6; the scene-v9 update (D76, see
   below) moves it to scene 9 / party 4 / export 5.7; the scene-v10
   update (D84, see below) moves it to scene 10 / party 4 / export 5.8; and the
   scene-v11 update (D85, see below) moves it to **scene 11 / party 4 / export
   5.9**.

2. **Empty migration chains are the baseline.** A manifest declares
   `migrations: []` for a baseline version; a non-empty chain starts at
   `schemaVersion` minus its step count, steps are consecutive and the chain
   ends at `schemaVersion`. The validator and the generator enforce this rule
   instead of requiring a chain from 1. Future sheet migrations are written
   against the new baseline. Profile, scene and party minimums live in code.
3. **Remove old compatibility from the runtime.** The following are deleted:
   sheet migration chains and steps, startup and lazy migration of old sheet
   versions, old profile normalizations, aliases and the
   `gameSystem`/`edition` resolver, `legacy-import` and its SDK methods and
   context type, legacy fields in types/schemas/defaults/demo/UI/export
   (`gameSystem`, DH1 `advancedPath`/`alternatePath` after moving into
   `rankChoices`, `migratedFrom*`, `originalFirebaseId`, the old `email`),
   scenes v1–v5 in the runtime, `party.initiative`, legacy invite and display
   checks, and import of exports 2.0–4.1 and of the old application name.
   `normalizeAllCharacters` keeps a startup pass only for current versions
   (validation, repair, derived values) and never rewrites an older version
   silently. The offline upgrade deletes the profile legacy fields
   (`migratedFromUid`, `migratedFromAt`, `migratedFromEmail`, `email`,
   `originalFirebaseId`) and moves DH1 path choices into `rankChoices`.
4. **Keep only what is a deliberate compatibility promise.** Password
   verification keeps the one-time SHA-256 check with transparent rehashing on
   sign-in, and plaintext recovery phrases are still accepted and hashed.
   Optional current fields keep their defaults (`scenesRev`, `settings`,
   `permissions`, optional profile fields); `contactEmailSource: 'login-migration'`
   is no longer produced but stays in the type union because a profile 8 could
   carry it. Normal share links, named invites and the `shares.json` format
   stay as they are; `shares.json` is read only with `version: 1`.
5. **Old links are not accepted.** The common invite code is accepted only
   when re-deriving it from the party id and creation time matches the stored
   hash; an old random code stops joining. The display link is accepted only in
   the 16-character derived format; old 43-character links stop resolving. The
   upgrade removes non-derived invite and display records from `party.json`, so
   the owner reissues them; named invites and share links are untouched.
6. **Old data is converted offline by `data:upgrade`.** A standalone Node ESM
   script (`npm run data:upgrade -- [flags]`, `scripts/data-upgrade.mjs`, only
   `node:*` imports) converts a 0.48 data directory. Flags: `--dry-run`
   (default, mutually exclusive with `--apply`), `--apply`, `--auto` (the
   launch-time mode below), `--data-dir DIR` (default `DCS_DATA_DIR` or
   `./data`), `--invite-key VALUE`, `--backup-dir DIR` (default
   `DCS_BACKUP_DIR` or the parent of the data directory) and `--json` (machine
   report); `--help` lists them. Dry-run prints the plan and writes nothing;
   `--apply` takes a full tar backup of the data directory **outside** it first
   (parent directory by default, `--backup-dir`/`DCS_BACKUP_DIR` otherwise;
   directory `0700`, archive `<data-dir-name>.upgrade-backup-<UTC>.tar.gz`
   mode `0600`, `.partial` while written, `tar -tzf` integrity and non-empty
   check; any failure stops before writing). `--auto` scans once: current data
   is a quiet no-op with exit 0, old data follows exactly the `--apply` path
   (full backup first), and errors, a live `.instance.lock` or newer/unknown
   data refuse without writing. It is invoked by the launch points, not by the
   Next.js runtime: `predev` for the development server, `scripts/start.mjs`
   before `next start`, the generated archive `start.js` before `server.js`,
   and the launcher before spawning a server so progress stays visible and the
   readiness timeout does not include conversion. `DCS_AUTO_UPGRADE=0` disables
   the mode (the command-line flags `--dry-run`/`--apply` still work); a missing
   data directory is a no-op for `--auto`. A **live** `.instance.lock` makes
   `--apply` refuse and is left untouched; dry-run warns and continues read-only;
   a dead or broken lock does not block. The runtime still never migrates data
   on read or at startup. It walks profiles, sheets in
   active/archive/trash and `.trash` shadows, tables (record, documents,
   scenes, invites) and `shares.json`; it skips `.bak`, history, quarantine,
   mail, tokens, sessions, secrets, indexes, settings, state, `*.meta.json`,
   `*.tmp` and docs/named invites/shares (checked only). Input accepts the 0.48
   versions, the 0.51 versions (scene 3, party 2), the 0.52 versions (scene 4,
   party 3), the 0.53 versions (scene 5, party 4), the 0.54 versions (scene 6,
   party 4), v7 scenes (scene 7, party 4), v8 scenes (scene 8, party 4), v9
   scenes (scene 9, party 4), v10 scenes (scene 10, party 4) and v11 scenes
   (scene 11, party 4) and chains them to the current target (scene 11, party
   4); v3 parties get
   `cols`/`rows` added to every location (`max(48,bbox)×max(32,bbox)`), v4
   parties are a no-op; v4 scenes get `rev+1` with their parent kept and no
   portals, v5 scenes move v5→v6→v7→v8→v9→v10→v11, v6 scenes are converted to v7
   and then v8/v9/v10/v11 (each `path` anchors → one C-contour), v7 scenes are
   validated strictly as v7 and converted to v11 with no new geometry fields
   and `texture: 'off'`, v8 scenes are validated strictly as v8 (the matrix
   rules and the world canvas bounds) and written as v11 with `texture: 'off'`
   and the matrix as is, v9 scenes are validated strictly as v9 (`texture`
   required, matrix/world bounds, primitive groups; `token.groupId` is
   forbidden) and written as v11 by the identity chain (`v: 11`, `rev+1`, fresh
   `updatedAt`, `.bak`, no new fields), and v10 scenes are validated strictly as
   v10 (`texture`, the matrix, world bounds, portals and homogeneous flat
   groups; `width` on `rect`/`ellipse`/`polygon`/closed `arc` is forbidden) and
   written as v11 by the identity step; v11 scenes are a no-op validated as v11
   including `width` 0.1–2 on any shape, `texture` (`off | soft | strong`), the
   matrix, the world bounds, portals and homogeneous flat groups (`groupId` on
   primitives or tokens, never both). A v8 record carrying any `texture`, a v9
   record with `token.groupId` or `texture` on a primitive/token/portal, a v10
   record with an invalid or mixed `groupId` or with `width` on a new shape, or
   a v11 record with an invalid `width` or mixed `groupId` is an error, and
   v12+ is refused.
   Portals of every
   migrated or target scene are checked against the table; tables and scenes
   are planned together, the party is written first with chapters built from
   the scenes' trimmed `folder` names, then the scenes. A retry after a partial write matches
   folders to existing chapters; a missing/ambiguous chapter or an inconsistent
   mix stops the run fail-closed. A sheet without `systemId`, a file below or
   above the supported version, an unreadable file or a malformed record stops
   the run instead of being guessed or overwritten. The only exception is the
   frozen scene v1 converter that lives in the script. A changed profile updates
   `updatedAt`; a changed sheet keeps a `.bak`, bumps `rev` and appends a
   history `migration` marker; a changed scene or party keeps a `.bak`, bumps
   `rev` and `updatedAt`; a file already on the baseline is a no-op. Invite and
   display records are classified by re-deriving them: the key is `--invite-key`,
   `DCS_INVITE_KEY`, `DCS_SESSION_SECRET` or the read-only
   `<data-dir>/.session-secret`; a derived record is kept, an old random invite
   or 43-character display link is cleared (with a warning when none of the
   records matches the key). Without a key and with invite/display records
   present, the run fails with exit 1 in both modes, before any write. The run
   is idempotent (a second run reports no changes, takes no backup, exits 0);
   exit codes are 0 (success or nothing to do), 2 (dry-run found changes) and 1
   (error or refusal).
7. **Startup preflight stops on old data.** After taking the instance lock and
   before any maintenance, quarantine or read, the server checks the minimum
   versions of profiles, sheets, scenes and parties in the live tree and in
   `.trash/users`/`.trash/parties`. Any file below or above the baseline, a
   missing or invalid version, a sheet without `systemId` or with an unknown
   one, or an unreadable JSON file is a violation: the start is refused with a
   message that lists the affected files, kinds, versions and expected versions
   and prints both commands (`npm run data:upgrade -- --dry-run` and `--apply`).
   Launch points call the same offline script with `--auto` before the server
   process starts, so a normal dev/prod/archive start converts old data before
   this in-process check; the preflight remains the guard for direct server
   starts, `DCS_AUTO_UPGRADE=0` and any failed or skipped automatic run.
   The instance lock is released before the failure is reported and
   `src/instrumentation.ts` exits with status 1, so old scenes/parties never
   reach the quarantine. `.bak`, history, quarantine, mail, `shares.json`,
   indexes, settings, secrets, state, `*.meta.json`, `*.tmp`, documents and
   named invites are not checked. An empty/new data directory passes. There is
   no root marker file; `data:upgrade --dry-run` itself is the read-only check
   and the preflight only detects and reports.
8. **Export format 5.9 is the only exchange format.** Exports write 5.9 with
   the current schema versions (scene v11: the required `texture` `off | soft |
strong`, `arc`, `path` contours L/C/A, `fillRule`, `width` 0.1–2 on every
   shape, `groupId` on primitives and tokens, and the optional affine `matrix`
   on shapes and labels),
   chapters/locations/placements, scene portals (`portals` with
   `targetSceneIndex`, 5.2), location `cols`/`rows` (5.3) and without legacy
   fields, legacy provenance or the old application name. Import accepts major
   5: 5.9, 5.8, 5.7, 5.6, 5.5, 5.4, 5.3, 5.2, 5.1 and legacy 5.0; a 5.9 table
   keeps `texture`, `arc`/`path` geometry, `width` on every shape, the local
   geometry under an active `matrix`, the matrix and token groups as written
   (never snapped or clamped) and is validated strictly as v11, while a 5.9
   scene without `texture` (or with an unknown value) is `invalid_table`; a
   `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file is
   `invalid_table` (it did not exist before 5.9); a token `groupId` in a
   5.0–5.7 file is `invalid_table` (groups did not exist before 5.8); a 5.8
   table (scenes v10) keeps its matrix and `texture` and is upgraded to v11 by
   the identity `upgradeSceneV10` (no width on a new shape is accepted, groups
   are preserved); a 5.7 table (scenes v9) keeps its matrix and `texture` and is
   upgraded to v11 (no token groups appear); a 5.6 table (scenes v8) keeps the
   matrix and is upgraded to v11 with `texture: 'off'`; a 5.5 table (scenes
   v7) is upgraded to v11 without a matrix (`arc`/v7 `path` never snapped); a
   5.4 table (scenes v6) is upgraded to v11 (`path` anchors become one
   C-contour, old shapes snapped to 0.5), and older 5.x scenes are upgraded
   from v5 on import (v5→v6→v7→v8→v9→v10→v11). Old 5.0–5.6 files get `off`
   even if they happen to carry a stray `texture` field. In a 5.6/5.7/5.8/5.9
   scene an invalid matrix, off-grid local geometry or world bounds outside the
   canvas (or a `texture` on a primitive/token/portal, or an invalid or mixed
   token `groupId`, or an invalid `width` in 5.9) are rejected by the strict
   scene PATCH and reported as `scene_restore_failed` (the rest of the table is
   imported; explicit identity keeps the old snap).
   5.3 restores the location canvas and validates every placed scene against
   it, 5.2 restores portals after the scenes are created (new `po_`/`sc_` ids;
   a conflict becomes a `portal_restore_failed` warning without losing
   scenes), 5.1 has no portals; 2.0–4.1 files, a minor newer than the current
   format (`5.10+`) and any other major are rejected
   with a clear "re-export" message and `reason: unsupported_version`, the old
   application name with `legacy_app`, another application with `foreign_app`,
   and a 5.x envelope carrying a non-baseline sheet with `invalid_character`.
   There is no converter for pre-5.0 exports: they must be re-exported before
   the baseline is applied. A 5.0 table is still accepted: its `folder` values
   become chapters and a 5.0 envelope without hierarchy yields empty
   `chapters`/`locations` and 5.0–5.2 locations without a canvas get the legacy
   `max(48,bbox)×max(32,bbox)` canvas. A pre-D85 importer (accepting up to 5.8
   and scene v10) rejects a 5.9 file as a newer minor (`unsupported_version`),
   and its strict PATCH refuses a v11 scene (`scene_restore_failed`); a
   pre-D84 importer (accepting up to 5.7 and scene v9) rejects a 5.8 file as a
   newer minor (`unsupported_version`), and its strict PATCH refuses a v10
   scene (`scene_restore_failed`); a build
   that knows scene v8 but not v9 cannot restore a 5.7 scene (the newer minor
   is `unsupported_version`; a v9 record is strict-PATCH-refused and reported
   as `scene_restore_failed`); a build that accepts major 5 but predates scene
   v8 cannot restore a v8 record (`matrix` is unknown to it). An older 0.54
   importer accepts a 5.5 file as major 5 but cannot read scene v7
   (`arc`/v7 `path`), an older 0.53 importer accepts a 5.4 file as major 5
   but ignores scene v6 path/groupId, an older 0.52/0.53 importer accepts a
   5.3 file as major 5 but ignores the location canvas, an older 0.52 importer
   accepts a 5.2 file as major 5 but ignores the portals, and an older 0.51
   importer accepts a 5.1/5.2 file but ignores the hierarchy with an
   `unknown_field` warning. The export parity manifest and the Excel workbook
   follow 5.9 and forbid the removed fields. Right-of-access and pre-consent
   exports write 5.9.
9. **Old offline tooling and its ADRs are removed.** `scripts/legacy-migration/`
   (scripts, fixtures, README), `scripts/legal/backfill-divinations.mjs` with
   `scripts/legal/lib/divination-texts.mjs` and the `legal:backfill` npm
   script, the related tests and fixtures, and ADR 0002/0004 are deleted. The
   `divinationText`/`divinationEffectText` fields themselves are current and
   stay. The history is recorded here and in the `D50+` entries of
   [decisions.md](../decisions.md).
10. **Version policy for the baseline.** The high minimums are the new starting
    point; future changes bump from there, never by resetting to 1. Profile,
    scene and party minimums are constants in their systems; the sheet baseline
    is the plugin's `schemaVersion` with `migrations: []`; the manifest format
    is 3. A data version is not tied to the application version.

### Update 0.52: LOCATIONS

- **Schema v4 / party v3 / export 5.1.** Chapters (50) and locations (30,
  at most 20 scenes each) live in `party.json`; a scene has `chapterId` XOR
  `locationId` and no `folder`. A location owns shared `grid.unit`/`grid.size`
  and `background`; positions are integer cells and rectangles do not overlap.
  Export 5.1 carries chapters, locations and placements; legacy 5.0 `folder`
  is converted on import.
- **Upgrade input widens, target rises.** `data:upgrade` accepts 0.48 and 0.51
  data and converts to the 0.52 baseline; the party is written before its
  scenes, chapter ids are deterministic, and a retry after a partial write
  matches existing chapters. `preflight` automatically demands scene 4 /
  party 3 from the constants, so old data never reaches the quarantine.
- **Durable data is not rewritten on read.** The runtime still reads only
  current versions; the offline script is the only place that knows v1–v3
  scenes, v1/v2 parties and `folder`.
- **Backup compatibility.** A 5.1 backup restores chapters/locations; a 5.0
  backup loses no scenes and regains chapters from `folder`. A backup with a
  broken layout reference fails closed instead of silently dropping a scene.

### Update after 0.52: GM-RUN scene v5 and portals

- **Schema v5 / party v3 / export 5.2.** A location scene may carry `portals`:
  `{ id: 'po_…', targetSceneId: 'sc_…', x, y, label? }`, at most 20 per scene,
  snapped to 0.5 inside the scene grid, target another scene of the same
  location and not the scene itself. Portals are a separate GM-only object, not
  a surface: they never enter the display payload, the player allowlist or the
  scene summary (D60). A v4 file cannot carry them, so the version is raised
  rather than letting a 0.52 runtime drop them silently.
- **Cross-file checks and cleanup.** The scene parser validates local
  invariants; the layout model/service checks target existence and location,
  answering `409 layout_conflict` with `code` (`portal_on_non_location`,
  `portal_target_self`, `portal_target_unknown`, `portal_target_mismatch`) on a
  bad PATCH and `409 broken_reference` when stored data is already corrupted.
  `placeScene` leaving a location, `deletePartyScene` and `deleteLocation`
  remove the affected portals in the same compensated transaction;
  `updateLocation applyToScenes` keeps them.
- **Upgrade input widens, target rises.** `data:upgrade` accepts 0.48, 0.51 and
  0.52 data; v4 scenes migrate 4 → 5 (`rev+1`, fresh `updatedAt`, parent kept,
  no portals), v5 scenes are a no-op, v6 stops the run. A v3 party with
  locations plus v4/v5 scenes is a valid 0.52 state (v4 migrates, v5 is a
  no-op); v1–v3 scenes in a location party stay fail-closed. `preflight`
  automatically demanded scene 5 from the constants at that release.
- **Location canvas (D66).** `data:upgrade` accepts 0.48/0.51/0.52/0.53 data and
  writes party 4: v3→v4 adds `cols`/`rows` to every location from the placed
  scenes' bbox (`max(48,bbox)×max(32,bbox)`; empty = 48×32; bbox > 480 fails
  closed), bumps `rev`/`updatedAt` and keeps a `.bak`; v4 was a no-op and v5
  stopped the run at that release. Export 5.3 writes the canvas; import 5.0–5.2
  derives the same legacy canvas. Preflight automatically demands party 4 from
  the constants.
- **Backup compatibility.** A 5.3 backup restores the location canvas; a 5.2 backup restores portals; a 5.1 backup restores
  chapters/locations with no portals; a 5.0 backup regains chapters from
  `folder`. A broken portal fails the export closed (`broken_portal`).
- **Scene v6 (D70).** `data:upgrade` accepts 0.48–0.53 data and now targets
  scene 6 / party 4 / export 5.4: v5→v6 adds `v: 6`, bumps `rev`, sets a fresh
  `updatedAt` and keeps fields/portals/initiative/parent (no `path`/`groupId`
  added); v4→v6 goes through the same geometry checks; v1–v3→v6 keep their
  frozen converters; v6 is a no-op (validated, including `path`/`groupId`),
  and v7+ is a newer-version error. Export 5.4 writes scene v6 and keeps
  `path`/`groupId`; import 5.4/5.3 accepts them and upgrades older v5 scenes on
  import. API contract 1.11.0; preflight demands scene 6. Rollback from a v6
  data directory needs the pre-upgrade backup: pre-0.53 binaries refuse v6
  scenes.

### Update after 0.54: scene v7 (D74a)

- **Schema v7 / portable 5.5 / API 1.12.0.** A scene may carry `arc` (a
  parametric elliptical arc: `cx`, `cy`, `rx`, `ry`, `start`/`end` degrees,
  `closed`, optional open `width`) and a v7 `path` (one or more contours of
  L/C/A segments with `fillRule: 'evenodd'` and optional `width`), and a
  shape/label may carry `groupId` as before. The v6 `path` form
  (`points`/`closed`) is rejected by strict v7 writes and PATCH; the v7
  geometry is exact (off-grid) and meets the grid only at its endpoints (plus
  the full ellipse of an `arc`/`A` segment). The 600-point budget counts `arc`
  as 1 and a v7 `path` as anchors + 2×A segments (C control points are not
  counted). API contract 1.12.0 exposes `SceneArc`/`ScenePath*` and `v: 7`.
- **Upgrade input widens, target rises.** `data:upgrade` accepts 0.48–0.54 data
  and now targets scene 7 / party 4: a v6 scene is converted to v7 (each v6
  `path` becomes one C-contour with the runtime's Catmull-Rom formula, other
  primitives copied; `rev+1`, fresh `updatedAt`, `.bak`); a v5 scene goes
  v5→v6→v7; v1–v4 scenes keep their frozen converters and chain to v7; a v7
  scene is a no-op (validated, including `arc`/`path`/`groupId`); a v8+ scene
  is a newer-version error. Portals are checked against the table for every
  input and target, and the run stays fail-closed and idempotent. Preflight
  automatically demands scene 7 from the constants.
- **Export 5.5 / import 5.0–5.5.** Export 5.5 writes scene v7 as is. Import
  keeps a 5.5 file's `arc`/v7 `path` geometry exact, upgrades 5.4 (v6) scenes
  to v7 and chains 5.0–5.3 (v5) scenes to v7; old shapes and v5/v6 `path`
  anchors are snapped to 0.5 before the upgrade, `arc`/v7 `path` never are.
  A 5.0–5.5 envelope keeps the layout/canvas/portal rules above.
- **Rollback.** A pre-0.55 binary refuses scene v7 files (as a pre-0.53 binary
  refuses v6), so rollback from a v7 data directory needs the pre-upgrade
  backup; a 0.54 importer cannot restore a 5.5 file's v7 scenes, so
  re-export with the newer build instead of downgrading.

### Update after 0.55: scene v8 (D74c/D75)

- **Schema v8 / portable 5.6 / API 1.13.0.** A shape or label may carry an
  optional affine `matrix` (`[a, b, c, d, e, f]`, local → world cells; see
  [ADR 0009](0009-scene-system.md) amendment 16). The strict matrix rules are 6
  finite numbers, `|det| ≥ 1e-6`, singular values 0.01–100, `|e|,|f| ≤ 10000`,
  `det < 0` allowed, rounded to 1e-6, with an explicit identity normalized
  away; tokens, portals and the scene never carry one. The world image of a
  shape (a label's anchor only) must stay in `[0, cols] × [0, rows]` with a
  `1e-4` tolerance — checked by strict PATCH and by `data:upgrade` for v8
  scenes; `lenientGeometry` does not relax the matrix or the world bounds. The
  local 0.5 grid and the v7 exact `arc`/`path` rules are unchanged. API contract
  1.13.0 exposes `SceneMatrix`, `matrix?` on every shape and label, and
  `v: 8` in `SceneView`/`PATCH`; `matrix` on a token, portal or the scene is
  `400 invalid_payload`. `data:upgrade` and preflight expect scene 8; strict
  PATCH accepts v8 only (an explicit `v: 7` is `400`).
- **Upgrade target rises to 8; v8 no-op validates the matrix and world bounds.**
  `data:upgrade` accepts 0.48–0.54 data plus v6 and v7 scenes and now targets
  scene 8 / party 4. A v7 scene is validated strictly as v7 (including `arc`,
  `path`, `groupId`; any `matrix` in a v7 record is an error), then written as
  v8 with no new fields, `rev+1`, a fresh `updatedAt` and a `.bak`; a v6 scene
  is converted to v7 and then v8; a v5 scene goes v5→v6→v7→v8; v1–v4 keep
  their frozen converters and chain to v8. A v8 scene is a no-op validated as
  v8, including the matrix rules and the world bounds (the script carries its
  own autonomous copy of the SVD/world-bounds formulas and imports only
  `node:*`); it does not strip an explicit identity from the file. A v9+ scene
  is a newer-version error. Portals are checked against the table for every
  input and target, and the run stays fail-closed and idempotent. Preflight
  automatically demands scene 8 from the constants.
- **Export 5.6 / import 5.0–5.6.** Export 5.6 writes scene v8 as is, including
  the optional `matrix` (the manifest's `table.scene` field entry covers it).
  Import keeps a 5.6 file's `arc`/`path` geometry and the local geometry of a
  primitive with an active matrix exact (no snap or clamp), upgrades 5.5 (v7)
  scenes to v8 without a matrix, upgrades 5.4 (v6) scenes to v8 and chains
  5.0–5.3 (v5) scenes to v8; old shapes and v5/v6 `path` anchors are snapped to
  0.5 before the upgrade, while `arc`/v7 `path` and matrix-bearing local
  geometry never are. An invalid matrix, off-grid local geometry under an
  active matrix or world bounds outside the canvas are refused by the strict
  scene PATCH and reported as `scene_restore_failed`; an explicit identity
  matrix keeps the old snap. `import-layout` reads 5.5 scenes strictly
  (`upgradeSceneV7` without `lenientGeometry`; old 5.5 forms were already
  snapped by `import-geometry`). The 5.0–5.6 envelope keeps the
  layout/canvas/portal rules above.
- **Rollback.** A pre-0.56 build (0.55.1-rc.2 and earlier) refuses scene v7
  and v8 files: it only knows up to scene v6; a build that knows v7 but not v8
  refuses v8 files. Rollback from a v8 data directory therefore needs the
  pre-upgrade backup; an older importer also cannot restore a 5.6 file's v8
  scenes (a newer minor is `unsupported_version`, and `matrix` is unknown to
  it), so re-export with the newer build instead of downgrading.

### Update after 0.56: scene v9 (D76)

- **Schema v9 / portable 5.7 / API 1.14.0.** A scene carries the required
  `texture: 'off' | 'soft' | 'strong'` (D76; see
  [ADR 0009](0009-scene-system.md) amendment 17). New scenes and migrated or
  imported old scenes get `off` (`DEFAULT_TEXTURE`/`MIGRATED_TEXTURE`), so old
  maps do not change appearance. Strict PATCH accepts v9 only (an explicit
  `v: 8` or `v: 7` is `400`); a v9 record without `texture` or with an unknown
  value is invalid, and `texture` on a primitive, token or portal is an error.
  The reader upgrades v8 through `upgradeSceneV8` (v8 → v9 with
  `texture: 'off'`, matrix/world rules as v8; a v8 record carrying `texture`
  anywhere is rejected rather than losing the choice silently), v7 through
  `upgradeSceneV7` (v7 → v8 → v9, no matrix), v6 and v5 chained; v1–v4 and
  v10+ are refused on read. API contract 1.14.0 exposes `SceneTexture` and the
  required `texture` in `SceneView`, scene summaries, create/PATCH, the player
  summary and the display view; `ETag` covers `texture` because it hashes the
  payload.
- **Upgrade target rises to 9; v8→v9 adds `texture: 'off'`; v9 is a no-op.**
  `data:upgrade` accepts 0.48–0.54 data plus v6, v7 and v8 scenes and now
  targets scene 9 / party 4. A v8 scene is validated strictly as v8 (matrix
  rules and world canvas bounds, with the script's own autonomous formulas) and
  written as v9 with `texture: 'off'`, the matrix as is, `rev + 1`, a fresh
  `updatedAt` and a `.bak`; a v8 record carrying any `texture` (scene,
  primitive, token or portal) is rejected. A v7 scene is validated strictly as
  v7 (any `matrix` or `texture` there is an error) and written as v9 with no
  new geometry fields and `texture: 'off'`; v6/v5/v1–v4 chain through the v8
  step to v9. A v9 scene is a no-op validated as v9, including `texture`
  (`off | soft | strong`), the matrix and world bounds; `texture` on a
  primitive/token/portal is an error. A v10+ scene is a newer-version error.
  Portals are checked against the table for every input and target; the run
  stays fail-closed and idempotent. Preflight automatically demands scene 9
  from the constants.
- **Export 5.7 / import 5.0–5.7.** Export 5.7 writes scene v9 as is, including
  the required `texture` and the optional affine `matrix` (the manifest's
  `table.scene` entry covers both). A 5.7 scene without `texture` (or with an
  unknown value) is rejected as `invalid_table` naming the field; import keeps
  `texture`/`matrix` and the local geometry of a primitive with an active matrix
  exact (no snap or clamp). A 5.6 (v8) scene keeps its matrix and is upgraded
  to v9 with `texture: 'off'`; 5.5 (v7) scenes are upgraded to v9 without a
  matrix; 5.4 (v6) and 5.0–5.3 (v5) scenes are chained to v9; old files get
  `off` even with a stray `texture`. Old shapes and v5/v6 `path` anchors are
  snapped to 0.5 before the upgrade, while `arc`/v7 `path` and matrix-bearing
  local geometry never are. An invalid matrix, off-grid local geometry under an
  active matrix, world bounds outside the canvas or a `texture` on a
  primitive/token/portal are refused by the strict scene PATCH and reported as
  `scene_restore_failed`; an explicit identity matrix keeps the old snap.
  `import-layout` reads 5.5 scenes strictly (`upgradeSceneV7` without
  `lenientGeometry`; old 5.5 forms were already snapped by `import-geometry`).
  The 5.0–5.7 envelope keeps the layout/canvas/portal rules above.
- **Rollback.** A pre-0.56 build (0.55.1-rc.2 and earlier) refuses scene v7,
  v8 and v9 files: it only knows up to scene v6; a build that knows v7 but not
  v8 refuses v8 and v9 files; a build that knows scene v8 but not v9 refuses
  v9 files. Rollback from a v9 data directory therefore needs the pre-upgrade
  backup; an older importer also cannot restore a 5.7 file (a 5.7 envelope is
  a newer minor → `unsupported_version`; a v9 scene is refused by its strict
  PATCH), so re-export with the newer build instead of downgrading.

### Update after 0.56: SCENE_WORKFLOW (D77–D80) — no baseline change

- **Versions stay: scene 9, API 1.14.0, portable 5.7, `data:upgrade` target 9.**
  SCENE_WORKFLOW adds no file field, envelope version, API minor or migration
  step, so the startup preflight, the offline upgrade and the export/import
  rules above apply unchanged; no operator action beyond the existing 0.56
  upgrade is required.
- **Drafts (D77) are browser-local.** The soft upgrade of a scene draft from
  v5–v8 to v9 runs on the client through the existing lazy upgrade chain
  (`upgradeSceneV5..V8`) plus a strict v9 parse; it never rewrites a file and
  never sends a PATCH. Server data still requires the baseline v9.
- **C-13 leaves the frozen v5 converter as it is.** The offline converter's
  snap check accepts every finite value, so fractional legacy coordinates of
  a v5 scene are copied into the v9 file as they are; the runtime reads such
  files leniently (`normalizeSceneRecord` with `lenientGeometry`), strict
  PATCH rejects off-grid values and keeps unchanged legacy values through the
  allowance. `data:upgrade` still targets 9, and the characterization test
  (`data-upgrade-scenes-v5-rounding`) pins the behaviour rather than changing
  the migration.
- **C-14a/C-14b change documentation and request acceptance, not the format.**
  OpenAPI and the docs now describe `manualVitals`, `holes` and `width` as the
  v9 parser has always accepted them; `If-Match` lists for documents, scenes
  and the layout `scenesRev` follow the same “current revision is in the
  list” rule as sheets and grants, without new headers, error codes or an API
  bump. C-14c (one party read in `listPartyScenes`) and C-14d (hole-edge
  hit-testing) are service/UI behaviour only.
- **R-10 adds no stored or payload data.** Live sheet HP is read on the client
  from the existing roster/sheet summary (`/characters`) and shown in GM
  previews and GM-RUN; the scene keeps only `manualVitals` for unlinked
  tokens, the display/player allowlist and their `ETag` are unchanged, and
  exports never gain an HP snapshot.
- **R-11 renders existing fields.** `width`, `dash` and `dashSpacing` already
  round-trip as scene fields in v9 and portable 5.7; the change is in flat/
  diorama rendering only. `rect`, `ellipse`, `polygon` and closed `arc` still
  cannot carry `width` under the v9 schema, so their wall thickness stays
  0.24.
- **D78/D79 touch no files.** Door links create ordinary v5 portals through
  the existing PATCH path (`portals`), and the Scenes-tab history/scroll lives
  in the browser's `history.state`; neither changes the data baseline. Rollback
  advice is therefore unchanged from the scene v9 section above.

### Update after 0.56: SCENE_TV (D81) — no baseline change

- **Versions stay: scene 9, API 1.14.0, portable 5.7, `data:upgrade` target 9.**
  SCENE_TV adds no file field, envelope version, API minor or migration step:
  the auto-fit frame is a render-time calculation over the existing scene
  record and render model (`matrix`, `texture` and the allowlist are unchanged),
  and the unified «В эфире»/Live status and TV-corner changes are UI and
  dictionaries only. The startup preflight, the offline upgrade and the
  export/import rules above apply unchanged; no operator action beyond the
  existing 0.56 upgrade is required.
- **No new stored or payload data.** The frame is computed on the client from
  the visible content (`src/lib/scene/fit-view.ts`, `diorama.ts` and
  `use-fit-view.ts`) and never written back: scene schema v9, the display/
  player allowlists, their `ETag`, the scene summaries and the portable 5.7
  envelope are untouched. A camera/frame choice is not table state; the hybrid
  reset key (`scene.id` plus static bounds) is local to the component and is
  not persisted.
- **i18n keys are UI-only.** `scenes.onAir`, `onAirNamed`, `onAirScene`,
  `notOnAir`, `showOnAir`, `showOnAirNamed`, `activeOnAirNamed`,
  `mapTileOnAir` and `display.viewByGmHint` replace the old «На ТВ»/«На экране»
  keys; both dictionaries stay at 2 108 keys and the hashes are pinned by
  `i18n-split-equivalence`. No API error text, schema field or export field is
  affected.
- **R-16 is closed for viewing surfaces; R-14 stays.** The full-grid
  `dioramaViewBox(scene)` remains the default and the fallback for empty
  content; R-14 (LOD/labels) and the rest of `SCENE_ADVANCED` are unchanged.
  Rollback advice is therefore unchanged from the scene v9 section above.

### Update after 0.56: SCENE_TAILS (D82) — no baseline change

- **Versions stay: scene 9, API 1.14.0, portable 5.7, `data:upgrade` target 9.**
  SCENE_TAILS adds no file field, envelope version, API minor or migration
  step: the toast close label and the door-link dialog texts are dictionaries
  only, the door-link completion writes the same ordinary `portals` through the
  existing scene PATCH, the `locations-overview` flake fix is test-only, the
  texture cleanup removes a dead build-time option and the instrumentation
  split only moves Node-only startup code between two `src/` modules. The
  startup preflight, the offline upgrade and the export/import rules above
  apply unchanged; no operator action beyond the existing 0.56 upgrade is
  required.
- **No new stored or payload data.** Door-link completion adds the missing
  reverse portal (`ScenePortal`) to the target scene and leaves the existing
  forward portal untouched; the scene schema, the display/player allowlists,
  their `ETag`, the summaries and the portable 5.7 envelope are unchanged.
  `ToastClose` adds only an `aria-label` and `aria-hidden` to the DOM, and the
  `locations-overview` fix changes only the visual test's waits.
- **i18n keys are UI-only.** `scenes.doorLinkComplete` and
  `scenes.doorLinksDoneComplete` are added and `scenes.doorLinksDesc` is
  reworded; both dictionaries are at 2 110 keys and the hashes are pinned by
  `i18n-split-equivalence`. `common.close` is reused for the toast close
  button, so there is no new key there. No API error text, schema field or
  export field is affected.
- **Edge instrumentation is a runtime split, not a data change.**
  `src/instrumentation.ts` only routes the runtime and
  `src/instrumentation-node.ts` keeps the Node-only startup/maintenance; the
  `data` directory, preflight and `data:upgrade` are untouched. Rollback
  advice is therefore unchanged from the scene v9 section above.

### Update after 0.56: SCENE_ADVANCED (D83) — no baseline change

- **Versions stay: scene 9, API 1.14.0, portable 5.7, `data:upgrade` target 9.**
  SCENE_ADVANCED adds no file field, envelope version, API minor or migration
  step: adaptive LOD and the shared label layout are render-time sampling and
  placement, vertex editing and the layers panel change existing scene fields
  only, and export, templates, duplication and copy/paste are client-side
  operations over the ordinary scene API (`POST /scenes` + `PATCH`, and the
  existing `POST /scenes` for a duplicate). The startup preflight, the offline
  upgrade and the export/import rules above apply unchanged; no operator
  action beyond the existing 0.56 upgrade is required.
- **No new stored or payload data.** Scene schema v9, the display/player
  allowlists, their `ETag`, the scene summaries and the portable 5.7 envelope
  are untouched. LOD samples (`curve-sampling.ts`/`scene-lod.ts`), label
  placement (`label-layout.ts`), vertex handles (`ops/vertex-*`), layer blocks
  (`scene-layer-model.ts`) and export plans/SVG (`export-plan.ts`,
  `export-svg.ts`) are local values that are never written back; `arc`/`path`/
  `matrix` keep their exact data. A template is validated client-side against
  the same strict v9 parser, and a duplicate is an ordinary new scene with new
  `sp_`/`tk_`/`grp_` ids, remapped initiative and no portals.
- **User templates are browser-local, not table data.** They live in
  `localStorage` under `dcs:scene-templates:<partyId>` (envelope v1, at most
  20 per table) on one device/browser only: nothing is written to
  `party.json`, the scene folder, backups, portable export or the API, and
  clearing site data removes them. Copy/paste uses a JSON clipboard
  (`dcs-scene-clipboard`, v1) in the system clipboard and an in-memory
  fallback; it strips `memberId`/`characterId` when the source table is
  unknown or foreign and never carries portals, initiative or parent links.
- **i18n keys are UI-only.** `scenes.*` has 662 keys (579 in `scenes.*` plus
  83 in the new `scenes-g5.{en,ru}.ts` split); both dictionaries are at
  **2 211** keys (EN `7b01233e…`, RU `5e82be63…`), pinned by
  `i18n-split-equivalence`. No API error text, schema field or export field is
  affected. R-14 is closed and R-16 stays closed for viewing surfaces; R-11
  `width` for rect/ellipse/polygon/closed arc remains a later `v11` bump, and
  G2 token groups were still a future scene v10 bump at D83 (realised by D84
  below). Rollback advice at D83 was therefore unchanged from the scene v9
  section above.

### Update after 0.56: SCENE_ADVANCED (D84) — scene v10, portable 5.8, target 10

- **Baseline moves: scene 10, API 1.15.0, portable 5.8, `data:upgrade` target 10.** D84 is the first SCENE_ADVANCED change that moves the baseline (D77–D83
  kept scene 9 / export 5.7; D85 moves it again to scene 11 / export 5.9). A scene may now carry flat, homogeneous token
  groups: an optional `token.groupId` (`grp_` + 10 Crockford, the same
  `SceneGroupId` as a primitive group) in schema **v10**, with no `groups[]`
  registry or nesting. Strict PATCH accepts v10 only (an explicit `v: 9` is
  `400`); `texture` is still required; a `groupId` shared by primitives and
  tokens answers `400 invalid_payload` (`groupId cannot be shared by
primitives and tokens`), an invalid token group id `400` `token.groupId is
invalid`; a singleton token group is syntactically valid (ops prune it) and
  the 300/64/600 limits are unchanged. API contract **1.15.0** exposes
  `SceneGroupId` and the optional `SceneToken.groupId` in `SceneView`, create
  and PATCH (`v` enum `[10]`), and 5.8/v10 in the transfer descriptions; the
  `ETag` is a hash of the body, so a group edit changes it through `rev` like
  any other scene write, while the display/player payload and allowlist
  deliberately omit token `groupId` (structural token mapping; primitive
  `groupId` is forwarded as before). The
  reader upgrades v9 through `upgradeSceneV9` (identity v9→v10; a v9 record
  with `token.groupId` is rejected), v8→v10, v7→v10, v6→v10 and v5→v10 through
  the existing steps; v11+ is refused on read.
- **Upgrade target rises to 10; 9→10 is identity; v10 is a no-op.**
  `data:upgrade` accepts 0.48–0.54 data plus v6, v7, v8, v9 and v10 scenes and
  now targets **scene 10 / party 4**. A v9 scene is validated strictly as v9
  (texture, matrix/world bounds, primitive groups; `token.groupId` is
  forbidden) and written as v10 with `rev + 1`, a fresh `updatedAt` and a
  `.bak`, changing only `v` (no new fields; an explicit identity matrix stays
  in the file). A v8 scene is validated as v8 and written as v10 with
  `texture: 'off'` and the matrix as is; v7→v10 adds no matrix; v6→v10 turns
  `path` anchors into one C-contour; v5/v4/v1–v3 chain through the same steps.
  A v10 scene is a no-op validated as v10 — `texture` (`off | soft | strong`),
  the matrix rules and world bounds, portals, and homogeneous flat groups
  (`groupId` on primitives or tokens, valid `grp_` ids, never mixed) — and is
  not rewritten (a singleton token group is accepted and left as is). A v10
  record with a mixed or invalid `groupId` is an error; a v11+ scene is a
  newer-version error. The report's scene details gain `tokenGroups` (the
  number of distinct token groups in the final scene). Preflight demands
  scene 10 from the constants; `data-baseline` is scene 10.
- **Export 5.8 / import 5.0–5.8.** Export 5.8 writes v10 as is, including
  token `groupId` (the parity manifest lists it as an optional 5.8
  `table.sceneToken` field) and the primitive `groupId` as before. A 5.8
  scene without `texture` (or with an unknown value) is `invalid_table`. A
  token `groupId` in a 5.0–5.7 file is `invalid_table` (it did not exist
  before 5.8); that includes 5.7, so a 5.7 file never grows token groups. A
  5.7 (v9) scene keeps `matrix` and `texture` and is upgraded to v10 by
  `upgradeSceneV9`; a 5.6 (v8) scene is upgraded to v10 with `texture: 'off'`;
  5.5/5.4/5.0–5.3 scenes are chained to v10 (see decision 8). A 5.8 file with
  an invalid token group id or a `groupId` shared by primitives and tokens is
  refused by the strict scene PATCH as `scene_restore_failed` (the rest of the
  table is imported); `5.9+`/`6.0` and `4.1` are `unsupported_version`.
- **Operator action and rollback.** A data directory at scene 9 needs one
  offline upgrade before the new build starts: `npm run data:upgrade --
--dry-run`, then `--apply` (archive: `node ops/data-upgrade.mjs`). The
  9→10 step is identity plus `rev+1`, a fresh `updatedAt` and a `.bak`; party
  4 and the sheet versions do not move, and the operator backup advice is
  unchanged from the scene v9 section. A pre-D84 build (scene v9, export 5.7)
  refuses v10 files (preflight) and cannot restore a 5.8 export (newer minor
  `unsupported_version`; a v10 record is strict-PATCH-refused), so rollback
  needs the pre-upgrade backup. A 5.7 importer cannot restore a 5.8 file;
  re-export with the newer build instead of downgrading.
- **i18n and UI are UI-only.** Token-group controls, hints and messages add
  six `scenes.*` keys (`selectGroup`, `groupActions`, `tokenGroupLabel`,
  `tokenGroupHint`, `tokenGroupAria`, `groupMixedHint`) and reword
  `scenes.runCanvasHint`; both dictionaries are pinned by
  `i18n-split-equivalence`. The UI stage adds the token-group unit files and
  two visual specs (`scene-token-groups.spec.ts`, `.tablet.spec.ts`); the
  TV/player baselines stay unchanged. Drafts restore v5–v9 to v10
  (`upgradeSceneV9` for v9, strict v10, v11+ future). No API error text, schema
  field or export field beyond `token.groupId` is affected. G1 (nested groups)
  stays removed and R-11 `width` for rect/ellipse/polygon/closed arc remains
  v11.

### Update after 0.56: SCENE_ADVANCED (D85) — scene v11, portable 5.9, target 11

- **Baseline moves: scene 11, API 1.16.0, portable 5.9, `data:upgrade` target 11.** D85 is the second and last SCENE_ADVANCED change that moves the baseline
  (D77–D83 kept scene 9 / export 5.7; D84 moved to scene 10 / export 5.8), and
  it closes R-11 and the track (G7). `width` (0.1–2 cells, default 0.24; a door
  without `width` draws 0.2) is now accepted on every shape — `rect`,
  `ellipse`, `polygon` and closed `arc` join `polyline`, open `arc` and any
  `path` — in schema **v11**; a `label` never stores it, and a plain closed fill
  stores the value without a visual effect (it shows on `wall`/`door`, on
  `hazard`/`dash` contours and on open contours; `surfaceStyle(primitive).strokeWidth
!== undefined` is the one visibility rule). Strict PATCH accepts v11 only (an
  explicit `v: 10` or `v: 9` is `400`); an out-of-range `width` answers `400
invalid_payload` with `…width must be 0.1…2`; `texture` is still required and
  the group rules are unchanged. API contract **1.16.0** exposes `width` on
  `SceneView`/create/PATCH for every shape (including `rect`/`ellipse`/`polygon`
  and closed `arc`), `v` enum `[11]` in `SceneView`/PATCH and 5.9/v11 in the
  transfer descriptions; the `ETag` is a hash of the body, so a width edit
  changes it through `rev` like any other scene write, while the display/player
  payload and the render model are not extended (default widths keep the
  TV/player output unchanged). The reader upgrades v10 through `upgradeSceneV10`
  (identity v10→v11; a v10 record with `width` on a new shape is rejected),
  v9→v11, v8→v11, v7→v11, v6→v11 and v5→v11 through the existing steps; v12+ is
  refused on read.
- **Upgrade target rises to 11; 10→11 is identity; v11 is a no-op.**
  `data:upgrade` accepts 0.48–0.54 data plus v6–v11 scenes and now targets
  **scene 11 / party 4**. A v10 scene is validated strictly as v10 (texture,
  matrix/world bounds, portals, homogeneous groups; `width` on
  `rect`/`ellipse`/`polygon`/closed `arc` is forbidden) and written as v11 with
  `rev + 1`, a fresh `updatedAt` and a `.bak`, changing only `v` (no new fields;
  an explicit identity matrix stays in the file). A v9 scene is validated as v9
  and written as v11 by the identity chain; v8→v11 adds `texture: 'off'`;
  v7→v11 adds no matrix; v6→v11 converts the v6 path; v5/v4/v1–v3 chain through
  the same steps. A v11 scene is a no-op validated as v11 — `texture` (`off |
soft | strong`), the matrix rules and world bounds, portals, homogeneous flat
  groups (`groupId` on primitives or tokens, valid `grp_` ids, never mixed) and
  `width` 0.1–2 on every shape — and is not rewritten. A v10 record with
  `width` on a new shape is an error (`width у rect допустим только с v11`), a
  v11 record with an invalid `width` or a mixed/invalid `groupId` is an error,
  and a v12+ scene is a newer-version error. The report's scene details gain
  `strokeWidths` (the number of primitives with an explicit `width` in the
  final scene). Preflight demands scene 11 from the constants; `data-baseline`
  is scene 11.
- **Export 5.9 / import 5.0–5.9.** Export 5.9 writes v11 as is, including
  `width` on every shape, `texture`, `matrix`, portals and primitive/token
  `groupId` (the parity manifest lists `width` on scene shapes; `texture`,
  `matrix` and token `groupId` stay optional as in 5.7/5.6/5.8). A 5.9 scene
  without `texture` (or with an unknown value) or with an invalid `width` is
  `invalid_table`. A `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a
  5.0–5.8 file is `invalid_table` (it did not exist before 5.9). A token
  `groupId` in a 5.0–5.7 file stays `invalid_table`. A 5.8 (v10) scene keeps
  `matrix`, `texture` and token groups and is upgraded to v11 by
  `upgradeSceneV10`; a 5.7 (v9) scene keeps `matrix` and `texture` and is
  upgraded to v11; 5.6/5.5/5.4/5.0–5.3 scenes are chained to v11 (see decision
  8). A 5.8/5.9 file with an invalid token `groupId` or a `groupId` shared by
  primitives and tokens is refused by the strict scene PATCH as
  `scene_restore_failed` (the rest of the table is imported); the D84 debt on
  that path is closed by `api/import-scenes-v59.test.ts`; `5.10+`/`6.0` and
  `4.1` are `unsupported_version`.
- **Operator action and rollback.** A data directory at scene 10 needs one
  offline upgrade before the new build starts: `npm run data:upgrade --
--dry-run`, then `--apply` (archive: `node ops/data-upgrade.mjs`). The 10→11
  step is identity plus `rev+1`, a fresh `updatedAt` and a `.bak`; party 4 and
  the sheet versions do not move, and the operator backup advice is unchanged
  from the scene v9 section. A pre-D85 build (scene v10, export 5.8) refuses v11
  files (preflight) and cannot restore a 5.9 export (newer minor
  `unsupported_version`; a v11 record is strict-PATCH-refused), so rollback
  needs the pre-upgrade backup. A 5.8 importer cannot restore a 5.9 file;
  re-export with the newer build instead of downgrading.
- **UI is additive and i18n is unchanged.** The inspector gets a thickness
  field (`scenes.strokeWidth`, the existing key; no new i18n, dictionaries stay
  **2 217** keys per locale, EN `4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`,
  RU `70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`,
  `scenes.*` 585, `scenes-g5` 83) shown only where a stroke is visible:
  `rect`/`ellipse`/`polygon`/closed `arc` at `wall`/`door`/`hazard`/`dash`,
  `polyline`/open `arc` always, a `path` with an open contour or
  `wall`/`door`/`hazard`/`dash`, never a label; a hidden field keeps the stored
  value, `readOnly` disables it, min/max/step are 0.1/2/0.05. Drafts restore
  v5–v10 to v11 (`upgradeSceneV10` for v10, strict v11, v12+ future; a v10
  draft with `width` on new shapes is corrupt). The new visual spec
  `scene-stroke-width.spec.ts` checks TV diorama prism thickness for
  the four forms at 1.2 vs 0.24, TV flat `stroke-width` 48 vs 9.6, and the
  editor field/PATCH; the polygon editor frames and the CSG result frame show
  the thickness field on a hazard shape. TV/player/GM-RUN and other baselines
  are unchanged. R-11 is closed and D85 closes `SCENE_ADVANCED` (G7).

## Consequences

- A 0.49 binary cannot read a 0.48 data directory directly. The launch wrapper
  of the new build runs `data:upgrade --auto` before the server starts (with a
  full tar backup first); the operator can still stop the old server, back up
  the data directory, run `--dry-run`, then `--apply` manually, and start the
  build. The preflight refuses the start until the conversion is done.
- Rollback after the upgrade is a binary rollback plus restoring the data
  backup, not an in-place downgrade; the old binary does not understand the
  new versions. In particular a pre-0.56 binary refuses scene v7, v8 and v9
  files (the current 0.55.1-rc.2 release knows up to scene v6), a build that
  knows v7 but not v8 refuses v8 and v9 files, a build that knows v8 but not
  v9 refuses v9 files, a build that knows v9 but not v10 (pre-D84) refuses v10
  files, a build that knows v10 but not v11 (pre-D85) refuses v11 files, and a
  pre-0.53 binary refuses scene v6 files (a 0.52 binary refuses v5 files), so
  rollback from a v6/v7/v8/v9/v10/v11 data directory also needs the pre-upgrade
  backup. An older importer cannot restore a 5.9 file (newer minor
  `unsupported_version`; a v11 record fails its strict PATCH), nor a 5.8 file
  with a pre-D85 build, nor a 5.7 file with a pre-D84 build, so re-export with
  the newer build instead of downgrading.
- No file is migrated silently on read or at startup: what is on disk is what
  the current version wrote, and an unexpected old file fails loudly.
- The runtime, tests and docs lose the migration tables, alias resolver,
  legacy converters and old-field plumbing; the remaining compatibility is the
  explicit short list in decision 4.
- Exports 2.0–4.1 cannot be imported by the new version. Their owners must
  re-export before the baseline; the error message says so. 5.0 backups are
  still accepted and converted (`folder` → chapters).
- Old common invite codes and 43-character display links stop working; the
  upgrade clears their records and the owner reissues a link or an invite.
  Named invites and normal share links are unaffected.
- The offline script is the only place that knows pre-baseline shapes, so the
  runtime and the upgrade can be tested separately; the script is idempotent
  and dry-runs by default.
- `data:upgrade` and the preflight live outside the application bundle. The
  self-hosted archive ships the script as `ops/data-upgrade.mjs` with
  `RUNNING.md`, so an archive operator runs `node ops/data-upgrade.mjs
--dry-run` / `--apply`; the `npm run data:upgrade` form and
  `scripts/data-upgrade.mjs` belong to a repository checkout. `--apply` needs
  `tar` on `PATH` in both forms.
- `consents.jsonl` is not required by the baseline: a private LAN instance that
  disables the legal documents (the private preset) creates no such file, and
  the preflight and the upgrade ignore it when present. See
  [data-storage.md](../data-storage.md) and [lan.md](../lan.md).
- The operator backup taken before `--apply` (the script's own tar backup, the
  archive's `ops/dcs-backup.mjs` or the repository's `scripts/dcs-backup.sh`)
  contains personal data and instance secrets — profiles, sheets, tables,
  history, `.session-secret`, `.totp-key` and the mail queue. Keep it outside
  the data directory, restrict access and encrypt offsite copies; a leaked
  backup can be used to forge sessions or decrypt TOTP secrets.

### Update after 0.62: WALLMODE (D103) — scene v12, portable 5.11, target 12

- **Baseline moves to scene 12 / party 5 / export 5.11** (API 1.20.0). Every closed wall carries an explicit `wallMode: 'line' | 'area'`; absent on a closed wall means `area`, and open/non-wall shapes never store it. The runtime reads strict v12, lazily upgrades v11 through `upgradeSceneV11`, and the offline `data:upgrade` targets 12 with the v11 line/area heuristic (`rect` with `min(w,h) ≤ 1.5` or `ellipse` with `rx,ry ≤ 1.5` → area; other closed shapes → line), `rev+1`, fresh `updatedAt`, `.bak` and `wallAreas`/`wallLines` in the report; v12 is a no-op and v13+ is refused.
- **Export 5.11 / import 5.0–5.11.** 5.11 writes v12 and strict `wallMode`; 5.10 and older are validated as their historical versions and upgraded to v12 by the same heuristic. Locations in 5.11/5.10 carry `visibleToPlayers`; older locations remain hidden. The JSON/Excel envelope and parity manifest move to 5.11; plugin API/sheet schemas do not change.
- **Tests and data baseline.** `data-upgrade-scenes-v12` covers the v11→v12 heuristic, report, `.bak`, idempotence and `v13+` refusal; `scene-v12-wall-mode`, flat/diorama/area, inspector, knife/Boolean and template tests cover the contract. The visual set adds area/line fixtures and template/`wall-modes` views without changing unrelated line baselines.

## Alternatives considered

- **Reset the version numbers to 1.** Rejected: a new v1 next to old v1 files
  is indistinguishable without a marker; high minimums make old and new files
  distinct at a glance.
- **Keep read-time migration and aliases, only remove them gradually.**
  Rejected: it hides drift, keeps legacy fields and personal data in every
  read path and makes the test matrix grow with every release.
- **Keep the old converters in the plugin runtime.** Rejected: the export/import
  path would keep legacy field branches and a second data model; one offline
  script is easier to audit and to delete after the transition.
- **Accept old exports with a warning.** Rejected: a 2.0–4.1 file carries the
  removed fields and old sheet versions; importing it would reintroduce the
  migration chain through the back door.
- **Auto-upgrade on startup.** Rejected: it would mutate a live data directory
  under the server, without a backup step and without an operator decision.
- **A root marker file for the baseline.** Rejected: it can drift from the
  actual files and does not tell which file is old; checking the files
  themselves in the preflight is exact.
- **Keep the legacy migration tooling and `legal:backfill`.** Rejected: both
  described schemas that no longer exist and were outside the gates; the
  backfill's own test was the only thing keeping the script alive, and the
  migration scripts were superseded by `data:upgrade`.
- **Reuse old ADR 0002/0004 and rewrite them.** Rejected: an ADR is a record;
  removing the tooling and aliases they described is a new decision, recorded
  here.
