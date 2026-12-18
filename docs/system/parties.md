---
title: "Parties system"
description: "Tables as a system: records, access matrix, grants, invites, documents, journal and scene persistence"
---

# Parties system

The parties system is the server-side table layer: the campaign record, the
membership model and access matrix, sheet grants, invite codes, the GM notes
and shared handouts, the session journal, the scene files, the TV-link record
and the archive/trash lifecycle. The user-facing side — dashboard, table
screen, gallery, invites — is described in [parties.md](../parties.md); the
on-disk formats in [data-storage.md](../data-storage.md).

## Overview

A party (a "table" in the UI) is one campaign with one fixed game edition. A
member is an account plus a role; the owner is the only GM, there is no co-GM.
A grant is the sheet owner's permission for a table to see a sheet — the GM
cannot grant access to someone else's sheet. An invite is a short bearer code,
a document is a GM note, handout or journal session, a scene is a vector map in
its own file, and the display link is the TV-screen token whose policy belongs
to the display system. Archived tables stay readable in `data/parties`; deleted
ones move to the trash for 14 days.

`src/lib/parties` is 45 files / 11 080 lines, `src/components/parties` 81
files / 21 971 lines, and `src/app/api/parties` 40 route files / 62 handlers.

## Current files

| Domain | Files | Responsibility |
| --- | --- | --- |
| Record and store | [`store.ts`](../../src/lib/parties/store.ts), [`record.ts`](../../src/lib/parties/record.ts), [`types.ts`](../../src/lib/parties/types.ts), `limits.ts` | `party.json` read, normalise and write under locks; server record with uids; public types with member ids; limits and ids. |
| Access | [`access.ts`](../../src/lib/parties/access.ts), [`http.ts`](../../src/lib/parties/http.ts), [`if-match.ts`](../../src/lib/parties/if-match.ts), [`views.ts`](../../src/lib/parties/views.ts), `membership.ts` | Access matrix, the shared route wrapper, the shared `If-Match` expectation (`ExpectedRev` = one revision, `*` or a list; `revMatches`/`collapseExpectedRev`), allowlisted views, leave/remove member. |
| Grants | `grants.ts`, `grant-revoke.ts`, `grant-presets.ts`, `grant-selection.ts`, `character-parties.ts`, `party-character.ts` | Owner grant list, revocation and presets, the sheet → tables list, sheet reads through a grant. |
| Invites | `invites.ts`, `invite-code.ts`, `invite-crypto.ts`, `invite-fields.ts`, `named-invites.ts`, `crockford.ts` | Code format and HMAC, common and named invites, joining. |
| Documents and journal | [`docs.ts`](../../src/lib/parties/docs.ts), `doc-http.ts` | `notes.json`, `shared.json` and `journal.json` plus their HTTP envelope. |
| Scenes | `scenes.ts` (persistence/service), `scene-http.ts` (route wrapper), `scene-view.ts` (SVG view adapter), [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts) (pure adjacent-door plan) | Scene file persistence, save body, active-scene service and the adapters to the scene engine in `src/lib/scene/`; `layout-door-links.ts` plans one mutual portal pair per adjacent scene pair (D78). |
| Lifecycle | `manage.ts`, `sweep.ts`, `cascade.ts`, `trash.ts` | Details, archive/unarchive, startup sweep, account-deletion cascade, trash list/restore. |
| Views | `roster.ts`, `table-tab.ts` | Roster cards and `?tab=` parsing; the portable owner-table export lives in the transfer system. |
| Table client | [`src/components/tables/data/`](../../src/components/tables/data) — `use-table-resource.ts` (27), `use-table-data.ts` (84) | The one client data layer of the table screen: a typed resource over `usePartyResource` (the internal primitive) and the page-level aggregate (detail, roster, journal). |
| Table screen | `src/app/tables/[id]/page.tsx` (328), [`src/components/tables/`](../../src/components/tables) — `use-table-page.ts` (184) + section components (29–173) | Tabs, access derivation and URL state in the hook; overview, roster, notes, journal, scenes, members, settings and dialogs in sections. |

## Storage

- `data/parties/<id>/party.json` — server record (schema 4): `id`, `name`,
  `description`, fixed `systemId`, `ownerUid`, `rev`, `grantsRev`, `scenesRev`,
  optional `activeSceneId`/`sceneOrder`/`display`/`archivedAt`,
  members/grants/invite; there is no `initiative` field. Settings and uids stay
  server-side.
- `notes.json` (GM only), `shared.json` (handouts), `journal.json` (sessions),
  `invites.json` (named invites, v1), `scenes/<sceneId>.json` (one per scene,
  schema 9).
- Separate files keep one document autosave from rewriting members and grants;
  every file and document has its own revision. Deleted tables live in
  `data/.trash/parties/<id>-<timestamp>/` with a `meta.json`.

Full schemas and trash lifecycle: [data-storage.md](../data-storage.md).

## Public entry

[`index.ts`](../../src/lib/parties/index.ts) is the server public entry and
[`shared.ts`](../../src/lib/parties/shared.ts) is the client-safe one (view
types, grant presets, invite-code format, table tab, scene view adapters);
every server consumer imports `@/lib/parties`, client components import
`@/lib/parties/shared`, and the module files behind them are internal (`store`, `access`, grants, invites, docs, journal,
scene persistence, layout, archive/trash). The HTTP wrapper and the types module are
re-exported from the entry, so route handlers stay thin adapters without naming
internal files.

Scene persistence is split: `scenes.ts` keeps the public service (list, read,
create, update, delete, reorder, active scene), `scenes-store.ts`
owns the file layer (read/write/quarantine) and `scenes-policy.ts` owns
GM/archived/member checks; the engine itself is `src/lib/scene`.

Chapters, locations and scene placement live in `party.json` (schema 4); each
location stores its fixed `cols`×`rows` canvas (technical 8–480, presets 48×32/72×48; the editor offers custom 8–150 per side, legacy sides above 150 stay editable/reducible, D71)
and every placed scene must fit it (D66). They are
changed by `layout-service.ts` (a thin façade over `layout-service-ops.ts` and
`layout-service-core.ts`): `createChapter`/`updateChapter`/`reorderChapters`/
`deleteChapter`, `createLocation`/`updateLocation`/`reorderLocations`/
`deleteLocation`, `placeScene` and the fail-closed `getPartyLayout`. The pure
model is `layout.ts` (types, allowlist normalizers, `validateSceneLayout`,
sorting and free-placement helpers); portal checks live in `layout-portals.ts`.
A scene-grid PATCH inside a location runs the pure `layout-resize-fit.ts`
auto-fit (grow the canvas to the per-side 150 limit, relocate overlapping
neighbours / the resized scene at the limit) and applies the layout together
with the scene write (D72); inability to fit answers `resize_no_space`. All mutations run under
`withSheetLock('party:<id>')`, require `If-Match: <scenesRev>` and bump
`scenesRev`; two-sided links are compensated on failure (D24/D59/D60). The scenes
list route returns `chapters`/`locations` together with the summaries and takes
`activeSceneId`/`scenesRev` from the same `getPartyLayoutSnapshot()` read as the
layout, so `listPartyScenes` never reads the party twice (C-14c). The
`If-Match` helper accepts a comma-separated list of quoted revisions for
documents, scenes and the layout `scenesRev` exactly as for sheets and grants:
the current revision must be in the list, an unquoted list is `400`, `*` must
stand alone, a missing header is `428` and a mismatch is `409 rev_mismatch`
(C-14b).

Scene portals (v5+) are cross-file links inside one location: the scene parser
checks their local shape, while the layout model/service verifies that the
target exists, is not the scene itself and is in the same location. A PATCH
with invalid portals answers `409 layout_conflict` with `code`
(`portal_on_non_location`, `portal_target_self`, `portal_target_unknown`,
`portal_target_mismatch`); a corrupted stored layout fails closed with
`409 broken_reference`. Leaving a location (`placeScene`), `deletePartyScene`
and `deleteLocation` clean up the moved scene's portals and incoming portals in
the same compensated transaction, and `updateLocation applyToScenes` preserves
them (D60).

Client data for the scenes tab lives in one layer:
[`scene-client.ts`](../../src/components/scene/scene-client.ts) (list, one
scene, preview, roster, create, order, delete, active scene, plus chapter,
location and placement calls) and the hooks/controllers under
`src/components/scene/`; `scene-editor.tsx`, the library and the location
overview contain no direct `fetch`.

Two Scenes-tab helper groups live in `components/parties/` next to the screen
that uses them. [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts)
is the pure adjacent-door plan (D78): one mutual portal pair per neighbouring
scene pair with doors on the shared side, manual/existing portals untouched,
`already-linked`/`limit`/`no-door`/`no-match` skips, limit 20, idempotent;
`door-links-control.tsx` and `door-links-dialog.tsx` read fresh GM records,
show pairs and skips and apply pairs sequentially through the existing
`saveScenePortals` queue (fresh `If-Match`, list refresh, partial-failure
retry). [`scene-library-history.ts`](../../src/components/parties/scene-library-history.ts)
owns the browser history/scroll rules of the tab (D79): the `dcsScenes` marker
in `history.state` (role, depth, base, `scrollTop`) with Next.js/foreign
fields preserved, push/replace decisions, overlay close (`history.back()` or
`replaceState`), `main#main-content` scroll memory keyed by canonical URL and
depth, `sceneView` resolution and `repairSceneLibraryHistory` after an RSC
patch; [`scene-library-url.ts`](../../src/components/parties/scene-library-url.ts)
reads/writes the URL (`chapter`, `location`, `locationView`, `sceneView`, with
`tab`/`scene`/hash preserved) and
[`use-scene-library-url.ts`](../../src/components/parties/use-scene-library-url.ts)
orchestrates `pushState`/`popstate` without touching the editor, which stays
outside history.

**Scenes-tab air status (D81).** The Scenes tab and the run/edit screens call
the scene on the table display **В эфире / Live** (`scenes.onAir`, `onAirNamed`,
`onAirScene`, `notOnAir`, `showOnAir`, `showOnAirNamed`, `activeOnAirNamed`,
`mapTileOnAir`), while the TV header keeps `display.live` for the link/
connection state. The library shows one indicator in the counter row
(`● Live: name · 14 / 200` or `● Not live · …`) and removes the badges from
scene and location cards; the location overview shows one pill in the «Scenes
in location» section header (the old header pill is removed); GM-RUN shows one
badge in its header (`● Live: name` / `○ Not live`), its scene lists show a
green dot for the live scene and a highlight + `aria-current` for the open
one with no text; the scene editor's Scene panel shows `Live`; and the read-only
location viewer shows one indicator in its header. Map tiles, rows and the
selected-scene panel no longer carry text: the active scene is marked by a
ring/highlight and `aria-current`, its «Show» action is hidden, and the active
scene card keeps its ring and the activation button its `aria-pressed`/title
(the player's read-only gallery marks the active card by the same ring). The
scene editor's back action is `ChevronLeft` (16 px, `aria-hidden`) plus «Back
to scenes», like the location overview, and keeps the `scene-editor-back` test
id. Unit suites: `tests/unit/parties/scenes-on-air.test.ts` (5),
`location-on-air.test.ts` (5) and `tests/unit/scene/gm-run-scenes-on-air.test.ts`
(2); `tests/support/layout-fixtures.ts` provides the shared `sceneSummary`
factory. The visual specs and their re-shot baselines are listed in the
SCENE_TV tracker journal (§11).

## Invariants

- Every route starts with the session, then membership, then role or grant.
  Missing membership is `404`, never `403`, so an id cannot confirm a table.
- Grants belong to the sheet owner: the owner replaces their own list with
  `PUT /api/parties/[id]/grants` and `If-Match: <grantsRev>` (`428` without it,
  `409` on conflict); one active grant per member, 10 tables per sheet.
- Every required `If-Match` in the system (documents, scenes, the layout
  `scenesRev`, grants) accepts one quoted revision, `*` or a comma-separated
  list of quoted revisions: the current revision must be in the list, `*` must
  stand alone, an unquoted list is `400 invalid_if_match`, a missing header is
  `428 if_match_required` and a mismatch is `409 rev_mismatch`; the comparison
  runs under the same lock as a single tag (D80).
- `listPartyScenes` reads the party once: layout and the fresh
  `activeSceneId`/`scenesRev` come from one `getPartyLayoutSnapshot()`, so the
  list cannot disagree with the layout after a concurrent write (C-14c).
- Responses carry member ids, never uid: views and the display payload are
  allowlists over the server record, which keeps `ownerUid` and member uids.
- A scene edit moves `scenesRev`, not the party `rev` (`keepRevision`);
  `scenesRev`, `activeSceneId`, `sceneOrder`, `chapters` and `locations` live
  in `party.json`. Scene writes use `withSheetLock('party:<id>')` and a
  per-scene `If-Match` (D40); layout writes use the same lock and
  `If-Match: <scenesRev>` (D24/D59).
- Layout references are validated on read and write: every `chapterId`,
  `locationId` and `sceneId` must exist, `location.scenes` must agree with
  `scene.locationId`, a scene cannot be both in a chapter and a location, a
  portal target must exist, differ from the scene and be in the same location,
  and scene rectangles in a location must not overlap. A broken reference fails
  closed (`409 broken_reference`).
- The adjacent-door action only adds portals for neighbouring scenes with
  doors on the shared side; it never overwrites, duplicates or removes an
  existing portal, skips a pair that already has one in either direction, keeps
  the 20-portal limit and is idempotent. The Scenes tab keeps the URL as the
  single source: user transitions push one history record, normalization and
  overlay replacement do not, `history.state` keeps Next.js and foreign fields,
  and the editor stays out of history (D78/D79).
- An invite is 8 Crockford characters (no I, L, O, U), stored only as
  HMAC-SHA256; the common code is derived from the party id, issue time and
  invite key, and only a code whose re-derivation matches the stored hash is
  accepted (old random codes are rejected and cleared by the offline upgrade,
  D52); wrong, expired and exhausted codes return one `404`; `GET /join/<code>`
  previews, only the POST creates membership (D38).
- Documents and the journal are separate files, not fields of `party.json`;
  player payloads are allowlists and GM notes never leave the server.
- The display link is a 16-character HMAC-derived token stored as a SHA-256
  hash, one per table; old 43-character links are not accepted. Issue, rotate
  and revoke are GM-only, members read the active link through
  `/display/visible`; screen policy belongs to the display system (D39, D44).
- An archived table is read-only for content (`403 party_archived`), membership
  changes still pass; a deleted table is listed and restored by its owner
  through `/api/parties/trash`.
- Limits are checked before writing: 20 owned parties and 50 memberships per
  user, 50 members and 100 grants per party; document quantity and bytes count
  together.
- A broken `party.json` is quarantined and the table skipped; records are
  rebuilt through an allowlist, so hand-added fields never reach a response.

## Consumers

- Pages: `src/app/tables/**` (list, wizard, table screen, sheet through a
  grant), `/archive` and the home dashboard.
- API: `src/app/api/parties/**` — 40 route files, 62 thin handlers around
  `store`, `grants`, `docs` and `scenes`.
- Components: `src/components/parties/*` — dashboard, table sections, panels,
  scenes gallery/editor/viewer and display UI.
- Other systems: display reads party data read-only and owns the screen policy,
  transfer exports owner tables, characters exposes the reverse grant list, and
  account deletion runs the party cascade.

## Gates

- `npm run systems:check` (`scripts/systems/`) enforces the parties boundary:
  the system is `enforced` in `systems.json` with `mayDependOn` equal to
  storage, kernel, scene, characters, the plugin contract and the UI kit; `index.ts` and
  `shared.ts` are the only public entries and the system has **no allowlist
  entries**. The project-wide allowlist is empty: `parties` has no
  `parties → display`, `parties → transfer` or deep-import edges, and the
  display payload builder is composed by the display system through the
  parties entry.
- Unit tests (`tests/unit/api/parties-*.test.ts`, the party support builders)
  and visual regression cover behaviour; `plugins:imports` and `plugins:purity` keep
  the kernel free of game knowledge; `npm run verify` runs lint, typecheck, unit
  and layout. The SCENE_WORKFLOW additions are covered by
  `tests/unit/parties/layout-door-links.test.ts` (13), `layout-door-links-shapes.test.ts` (5),
  `location-door-links-ui.test.ts` (5), `scene-library-url.test.ts` (24),
  `scene-library-history.test.ts` (12), `tests/unit/api/party-if-match-lists.test.ts` (4)
  and `tests/unit/parties-scenes-single-read.test.ts` (2), plus
  `tests/unit/parties/location-map-overview.test.ts` for the button visibility.
  The browser scenarios are `tests/visual/scene-door-links.spec.ts` +
  `.tablet.spec.ts` (desktop 1 + tablet 1) and `tests/visual/scene-history.spec.ts`
  (desktop 2 + phone 1), with `scene-door-links-helpers.ts` (357) and
  `scene-history-helpers.ts` (368); the door-links button also re-shot three
  overview baselines and added one dialog baseline.
- The SCENE_TV status rules are covered by
  `tests/unit/parties/scenes-on-air.test.ts` (5),
  `tests/unit/parties/location-on-air.test.ts` (5),
  `tests/unit/scene/gm-run-scenes-on-air.test.ts` (2), the updated
  `location-card`, `location-map-overview`, `location-viewer`,
  `gm-run-header-occlusion` and `scene-panel-texture` tests, and the updated
  `locations*`, `location-viewer`, `gm-run`, `player-scenes` and
  `scene-editor` visual specs; the PNG baselines are re-shot in the SCENE_TV
  stage (the exact list and final counts are in the SCENE_TV tracker journal
  §11). `tests/support/layout-fixtures.ts` adds the shared `sceneSummary`
  factory for these UI tests.

## Known debt

- Scene persistence and the SVG view adapter live in `src/lib/parties` by design
  (the data owner keeps files, locks and `requireGm`), while the engine itself is
  the `src/lib/scene` system. The boundary is enforced by `systems:check`.
- Scene UI moved out: the table keeps only the thin
  [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view (799/800)
  and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
  panel switcher (111); panels and controller live in `src/components/scene/`.
  The door-links control/dialog and the Scenes history/URL helpers stay in
  `components/parties/` because they belong to the location overview and the
  tab shell; `layout-door-links.ts` is a pure helper in `src/lib/parties/`.
- Door links are a one-shot helper, not a subscription: moving, resizing or
  deleting a door leaves existing portals alone (the user removes stale ones).
  If the second PATCH of a pair fails, the first portal stays (a one-way
  portal); the error toast says that applied transitions remain and the retry
  skips the pair as `already-linked` — the user has to add the reverse side or
  delete the pair manually. `locations-overview` automatic layout drag is a
  known timing flake under full-suite load (a retry passes). The shared
  `ToastClose` button has no accessible name (pre-existing UI-kit a11y debt,
  not introduced by the scene toasts; axe serious/critical checks pass).
- The table screen has one data layer now: panels use `useTableResource` and
  the page uses `useTableData`; `usePartyResource` stays the internal polling
  primitive. The page is 328 lines and its sections live in
  `src/components/tables/`.
- The panel hooks still name their URLs themselves (`journal`, `docs`,
  `invites`); a later change can move the URL map into `use-table-data` when a
  second screen needs the same resources.
- `DisplayLinkBox` stays in `src/components/parties/` by design: issuing and
  rotating the link is table settings, not part of the public screen.
- Export code no longer belongs to parties: the owner-table builder
  (`src/lib/transfer/party-export.ts`) and the export dialog
  (`src/components/transfer/table-export-dialog.tsx`) live in the transfer
  system, which may depend on parties.

## Related

- [parties.md](../parties.md) — user-facing tables, dashboard, invites, screen.
- [data-storage.md](../data-storage.md) — party files, schemas, trash.
- [security.md](../security.md) · [api.md](../api.md) — threats and endpoints.
- [decisions.md](../decisions.md) — D37–D44 explain the invariants above.
- [systems.md](../systems.md) · [architecture.md](../architecture.md) ·
  [testing.md](../testing.md) — map, stack and gates.
