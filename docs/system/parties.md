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

`src/lib/parties` is 45 files / 11 178 lines, `src/components/parties` 82
files / 22 637 lines, and `src/app/api/parties` 40 route files / 62 handlers.
Scene templates saved by the GM with **Save as template** live only in the
browser's `localStorage` per table (`dcs:scene-templates:<partyId>`, at most 20)
and are not party data; copy/paste memory also stays in the browser (D83).

## Current files

| Domain | Files | Responsibility |
| --- | --- | --- |
| Record and store | [`store.ts`](../../src/lib/parties/store.ts), [`record.ts`](../../src/lib/parties/record.ts), [`types.ts`](../../src/lib/parties/types.ts), `limits.ts` | `party.json` read, normalise and write under locks; server record with uids; public types with member ids; limits and ids. |
| Access | [`access.ts`](../../src/lib/parties/access.ts), [`http.ts`](../../src/lib/parties/http.ts), [`if-match.ts`](../../src/lib/parties/if-match.ts), [`views.ts`](../../src/lib/parties/views.ts), `membership.ts` | Access matrix, the shared route wrapper, the shared `If-Match` expectation (`ExpectedRev` = one revision, `*` or a list; `revMatches`/`collapseExpectedRev`), allowlisted views, leave/remove member. |
| Grants | `grants.ts`, `grant-revoke.ts`, `grant-presets.ts`, `grant-selection.ts`, `character-parties.ts`, `party-character.ts` | Owner grant list, revocation and presets, the sheet → tables list, sheet reads through a grant. |
| Invites | `invites.ts`, `invite-code.ts`, `invite-crypto.ts`, `invite-fields.ts`, `named-invites.ts`, `crockford.ts` | Code format and HMAC, common and named invites, joining. |
| Documents and journal | [`docs.ts`](../../src/lib/parties/docs.ts), `doc-http.ts` | `notes.json`, `shared.json` and `journal.json` plus their HTTP envelope. |
| Scenes | `scenes.ts` (persistence/service), `scene-http.ts` (route wrapper), `scene-view.ts` (SVG view adapter), [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts) (pure adjacent-door plan) | Scene file persistence, save body, active-scene service and the adapters to the scene engine in `src/lib/scene/`; `layout-door-links.ts` plans one mutual portal pair per adjacent scene pair (D78) and completes a missing reverse side when a matching forward portal is already saved (D82). |
| Scene editor actions | [`use-scene-scene-actions.ts`](../../src/components/parties/use-scene-scene-actions.ts) (495), [`scene-create-dialog.tsx`](../../src/components/parties/scene-create-dialog.tsx) (305), [`layout-client.ts`](../../src/components/parties/layout-client.ts) (767) | Create a scene from a built-in or device-local template and duplicate a scene through the ordinary `POST /scenes` + `PATCH` pair (rollback of the empty scene on a failed PATCH; location grid/background rules; duplicate without portals); `layout-client.ts` carries `SceneCreateInput.texture` and `patchSceneContentRequest`. The pure template/clipboard/duplicate/export logic lives in the `scene` system (`src/lib/scene/`) and its UI in `src/components/scene/` (D83). |
| Lifecycle | `manage.ts`, `sweep.ts`, `cascade.ts`, `trash.ts` | Details, archive/unarchive, startup sweep, account-deletion cascade, trash list/restore. |
| Views | `roster.ts`, `table-tab.ts` | Roster cards and `?tab=` parsing; the portable owner-table export lives in the transfer system. |
| Table client | [`src/components/tables/data/`](../../src/components/tables/data) — `use-table-resource.ts` (27), `use-table-data.ts` (84) | The one client data layer of the table screen: a typed resource over `usePartyResource` (the internal primitive) and the page-level aggregate (detail, roster, journal). |
| Table screen | `src/app/tables/[id]/page.tsx`, [`src/components/tables/`](../../src/components/tables) — `use-table-page.ts` + section components | Tabs, access derivation and URL state in the hook; overview, roster, notes, journal, scenes, members, settings and dialogs in sections; `DisplayLinkBox` is rendered once under the tabs on every tab (D92). |

## Storage

- `data/parties/<id>/party.json` — server record (schema 5): `id`, `name`,
  `description`, fixed `systemId`, `ownerUid`, `rev`, `grantsRev`, `scenesRev`,
  optional `activeSceneId`/`sceneOrder`/`display`/`archivedAt`; locations
  carry `visibleToPlayers` (party v5, default `false`),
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

Chapters, locations and scene placement live in `party.json` (schema 5); each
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
Location visibility (party v5, D88): `createLocation`/`updateLocation` accept
`visibleToPlayers` and store it on the location; a non-boolean value is `400`.
The player API (`listPlayerVisibleScenes`, `listPlayerVisibleLocations`,
`readPlayerVisibleLocation`) returns only locations with the flag, builds the
composite map from all placed scenes (primitives and placements only — no
tokens, HP, portals, initiative or uids) and lets `/scenes/visible/{sceneId}`
read a scene of an open location even when its own `visibleToPlayers` is false.
The GM layout list still returns every location with its flag. The offline
upgrade adds `visibleToPlayers: false` to every location when moving party
v4 → v5.

The `If-Match` helper accepts a comma-separated list of quoted revisions for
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

**Token groups (v10, D84)** are stored only as the optional `token.groupId`
(`grp_` + 10 Crockford, the primitive-group id space) in the scene document v10:
there is no `groups[]` registry in `party.json` and no party-layout change. The
scene parser enforces the format and homogeneity (the same `groupId` may not be
shared by primitives and tokens; `400 invalid_payload`), while the service
stores the scene as any other PATCH; a PATCH that adds, changes or removes a
group is one ordinary scene write under the party lock. HP, initiative,
`visible`/`showHp`, `manualVitals`, sheet links and PC-sheet uniqueness stay
per-token and are still validated by the scene parser and the service. A token
`groupId` never enters the display/player payload or the allowlist (the token
mapping is field-by-field; a primitive `groupId` is forwarded as before), so
the TV/player and the summaries are unchanged; the payload includes the scene
`rev`, so a group edit changes `rev`/`ETag` like any other scene write, but no
token `groupId` is sent. Templates strip token groups, while a scene
duplicate and a clipboard paste remap them with new ids. The editor UI for
grouping (stack click/Alt/Ctrl rules, Shift, marquee, Ctrl+G/Ctrl+Shift+G,
menu/toolbar/inspector, shared clamp, mixed-selection refusal) lives in
`src/components/scene/`; GM-RUN shows the group label but is read-only for
grouping. The offline
`data:upgrade` reaches v10 by the identity 9→10 step (the current target is 11 —
see the next paragraph); the exact UI keys and visual baselines are in the
SCENE_ADVANCED tracker journal §11.

**Wall thickness (v11, D85)** is stored only as the optional primitive `width`
(`0.1–2` cells, default `0.24`; a door without `width` draws `0.2`) in the
scene document v11: no field is added to `party.json`, the layout, the
display/player payload or the render model. `rect`, `ellipse`, `polygon` and
closed `arc` now join `polyline`, open `arc` and any `path`; a `label` never
stores it. The parser accepts `width` on every shape in strict v11
(`400 invalid_payload` outside 0.1–2 or on a wrong type) and rejects it on the
new shapes in older records; the service stores it through the ordinary PATCH
under the party lock, and a width edit changes `rev`/`ETag` like any other
scene write. `wallWidthCells`/`surfaceStyle` give the flat stroke and the
diorama prism the same thickness; it is visible on `wall`/`door`,
`hazard`/`dash` and open contours, while a plain closed fill stores it without
a visual effect (the inspector hides the field there, the stored value
survives a role/`dash` change) and a `matrix` never scales it. Default widths
keep the TV/player output unchanged. The offline `data:upgrade` reaches v11 by
the identity 10→11 step (9→11 and 8→11 chain; `width` on a new shape in a v10
record is refused; `details.strokeWidths`); `data-baseline` is scene 11, export
5.9 and API 1.16.0. The inspector field, its i18n (no new keys — 2 217
dictionaries) and the `scene-stroke-width` visual scenario are described in
[scene.md](scene.md#wall-thickness-r-11-v11-d85); exact counts are in the
SCENE_ADVANCED tracker journal §11.

Client data for the scenes tab lives in one layer:
[`scene-client.ts`](../../src/components/scene/scene-client.ts) (list, one
scene, preview, roster, create, order, delete, active scene, plus chapter,
location and placement calls) and the hooks/controllers under
`src/components/scene/`; `scene-editor.tsx`, the library and the location
overview contain no direct `fetch`.

Two Scenes-tab helper groups live in `components/parties/` next to the screen
that uses them. [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts)
(519) is the pure adjacent-door plan (D78, D82): one mutual portal pair per
neighbouring scene pair with doors on the shared side, `pair` for a new pair
and `complete` for a pair whose forward portal is already saved at the planned
door point and whose reverse side is missing, `already-linked`/`limit`/`no-door`/
`no-match` skips, limit 20, idempotent; `door-links-control.tsx` (231) and
`door-links-dialog.tsx` (166) read fresh GM records, show pairs and skips
(completion rows carry the `door-link-complete` badge and `data-mode="complete"`)
and apply pairs sequentially through the existing `saveScenePortals` queue
(fresh `If-Match`, list refresh, partial-failure retry).
[`scene-library-history.ts`](../../src/components/parties/scene-library-history.ts)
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

**Door links: completing the reverse side (D82).** If the second PATCH of a
D78 pair fails, the first portal stays in the source scene and the pair used
to be skipped as `already-linked` on the next run, leaving it one-way. The
plan now has `DoorLinkMode = 'pair' | 'complete'`: when the scenes have exactly
one forward portal whose target is the neighbour and whose anchor equals the
planned door point (within `EPSILON`), it carries no `label` and there is no
reverse portal, the pair is planned as `complete`. Applying a `complete` pair
does not PATCH the existing forward portal at all — it only appends the
`reversePortal` to the target scene (`saveScenePortals` with a fresh
`If-Match`); a repeat after completion is `already-linked`/“0 new”. A labelled
manual portal (even at the door point), a different anchor, edge or target, a
reverse portal, two or more portals between the scenes, or a pair without a
matching door point stays `already-linked` and is never changed. The 20-portal
limit gives a new pair a slot in both scenes and a completion only in the
target scene, where the reverse portal is added. The dialog marks completion
rows with `data-mode="complete"` and the `scenes.doorLinkComplete` badge
(«доделать обратную сторону»/“finish the reverse side”) and the control
ignores the forward PATCH for them. On success the `doorLinksDone` toast uses
`scenes.doorLinksDoneComplete` as its description when at least one reverse
side was finished; `scenes.doorLinksPartial` appears as soon as at least one
PATCH was saved (its count is the number of saved portals). `scenes.doorLinksDesc`
was reworded; `scenes.doorLinkComplete` and `scenes.doorLinksDoneComplete`
are new — the dictionaries were 2 110 keys per locale at D82, and after D83
they are **2 211** keys (EN `7b01233e…`, RU `5e82be63…`, 662 `scenes.*`: 579
plus 83 in the `scenes-g5` split), pinned by `i18n-split-equivalence`. D84
brings the dictionaries to **2 217** keys (EN
`4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`, RU
`70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`; `scenes.*`
= 585 = 579 + 6 new keys `selectGroup`, `groupActions`, `tokenGroupLabel`,
`tokenGroupHint`, `tokenGroupAria`, `groupMixedHint`; `scenes-g5` = 83) and
rewords `scenes.runCanvasHint`. Known limit: an unlabelled manual portal
placed exactly at the planned door point is indistinguishable from an automatic
one and is completed with a reverse portal; labelled or otherwise placed
manual portals are untouched.

**Scenes-tab air status (D81).** The Scenes tab and the run/edit screens call
the scene on the table display **В эфире / Live** (`scenes.onAir`, `onAirNamed`,
`onAirScene`, `notOnAir`, `showOnAir`, `showOnAirNamed`, `activeOnAirNamed`,
`mapTileOnAir`), while the TV header keeps `display.live` for the link/
connection state. The library shows one indicator in the counter row
(`● Live: name · 14 / 200` or `● Not live · …`) and removes the badges from
scene and location cards; the location overview shows one pill in the «Scenes
in location» section header (the old header pill is removed); GM-RUN's header
carries no `Live: name` / `Not live` scene badge: it shows the current scene
name and its location/chapter context (full text in `title`, readable at
1024 px) and one air toggle (`gm-run-tv-status`) for the current scene: green
«Live»/«В эфире» when it is active, grey «Not live»/«Не в эфире» otherwise;
clicking activates or deactivates the scene (`activeSceneId: null` leaves the
TV with the placeholder), and an inactive TV link reason stays in `title`.
Opening a scene in the GM-RUN list does not change the broadcast (`openScene`
only flushes pending saves and switches the GM's current scene); portal
transitions and “Run game” still activate the target scene. Its scene lists
show a green dot for the live scene and a highlight + `aria-current` for the
open one with no text. The separate «Show live» button is removed from the
GM-RUN Initiative panel, from the editor's Scene and Initiative tabs, and the
library activation circle is a two-way toggle; the editor's Scene tab shows
the same «Live»/«Not live» badge button (read-only screens show it disabled).
The TV empty state is a placeholder with a message (`display.emptyScene`/
`display.emptySceneHint`); and the
read-only location viewer shows one indicator in its header. Map tiles, rows
and the selected-scene panel no longer carry text: the active scene is marked
by a ring/highlight and `aria-current`, its «Show» action is hidden, and the
active scene card keeps its ring and the activation button its `aria-pressed`/title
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
  existing portal. A pair with a complete set, a labelled/mismatched/reverse
  portal or more than one portal is skipped as `already-linked`; a pair with
  exactly one unlabelled forward portal at the planned door point is completed
  by adding only the reverse side (the limit applies to the target scene for a
  completion and to both scenes for a new pair), and the action is
  deterministic and idempotent (D78/D82). The Scenes tab keeps the URL as the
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
  and layout. The door-links additions are covered by
  `tests/unit/parties/layout-door-links.test.ts` (13), `layout-door-links-shapes.test.ts` (6),
  `layout-door-links-complete.test.ts` (6), `location-door-links-ui.test.ts` (5)
  and `location-door-links-complete-ui.test.ts` (2), with the shared
  `tests/support/door-links-fixtures.ts` (97) and `door-links-ui-harness.ts`
  (210); the other SCENE_WORKFLOW additions are `scene-library-url.test.ts` (24),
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
- The SCENE_TAILS changes (D82): the door-link completion is covered by
  `layout-door-links-complete.test.ts` (6) and
  `location-door-links-complete-ui.test.ts` (2) plus the extended
  `layout-door-links.test.ts` (13), `layout-door-links-shapes.test.ts` (6) and
  `location-door-links-ui.test.ts` (5); `tests/support/door-links-fixtures.ts`
  (97) and `door-links-ui-harness.ts` (210) hold the shared fixtures, and
  `dedupe:check` reported 116/2 162. The `locations-overview.spec.ts` flake is
  fixed test-side (`expect.poll` on saved placements, `expectEastAt` by the
  tile `aria-label`; evidence `.temp/flake-evidence-tail-flake.md` in the
  workspace) and the same spec re-shoots the existing door-links dialog
  baseline because `scenes.doorLinksDesc` changed (the tracked set stays 288
  host + 196 plugin PNGs; the final visual counts are in the SCENE_TAILS
  tracker journal §11). `ToastClose` a11y and the Edge instrumentation split
  are app-level: `tests/unit/toast-a11y.test.ts` (2),
  `tests/unit/instrumentation-runtime.test.ts` (4) and
  `tests/unit/instrumentation-node.test.ts` (2) are listed in
  [testing.md](../testing.md).
- The SCENE_ADVANCED additions (D83) stay in the scene system's UI and pure
  modules except the two create/duplicate flows in `components/parties/`
  (`use-scene-scene-actions.ts`, 495; `scene-create-dialog.tsx`, 305):
  `tests/unit/scene/scene-create-dialog.test.ts`, `scene-create-flow.test.ts`,
  `scene-duplicate-flow.test.ts` and `scene-panel-actions.test.ts` cover template
  creation, location canvas rules, PATCH-failure rollback and duplication in a
  chapter/location without portals; `scene-export-dialog`, `scene-layers-*`,
  `scene-clipboard-*`, `scene-template*` and `scene-save-template-dialog` cover
  the editor parts and are listed in [testing.md](../testing.md). The browser
  scenarios `tests/visual/scene-templates.spec.ts` + `.tablet.spec.ts` (desktop
  3 + tablet 1) and `scene-layers` / `scene-export` / `scene-vertex-edit` specs
  cover the user paths; 16 new host baselines and 45 re-shot existing frames are
  counted in the SCENE_ADVANCED tracker journal (§11). User templates live in
  `localStorage` per table (at most 20) and never enter `party.json`, the scene
  files, backups, portable export or the API.
- Token groups (D84) are a scene-system feature: the model/ops live in
  `src/lib/scene/` (`ops/token-group.ts`, `ops/group-membership.ts`,
  `ops/selection.ts`), the server contract in the scene parser and OpenAPI, and
  the click/stack/menu policy in `src/components/scene/`. Core tests are
  `tests/unit/scene/scene-v10-token-groups`, `scene-token-groups*` (5 files),
  `scene-v10-migration`, `tests/unit/api/parties-scenes-token-groups`,
  `tests/unit/api/import-scenes-v58` and `tests/unit/data-upgrade-scenes-v10`.
  The UI stage adds nine host unit files (`scene-token-group-selection`,
  `-press`, `-panel`, `scene-editor-canvas-token-groups`, `-menu`,
  `scene-editor-controller-token-groups`, `scene-toolbar-token-groups`,
  `scene-token-groups-gm-run`, `scene-draft-restore`), six support files and
  the desktop/tablet visual specs `scene-token-groups.spec.ts` /
  `scene-token-groups.tablet.spec.ts` with five new baselines; the
  draft tests were split for the 400-line limit and pass 98 tests. See
  [testing.md](../testing.md) and the SCENE_ADVANCED tracker journal §11.
  Nothing in `party.json`, the layout or the room rules changes: a token group
  is one optional scene field, validated like a primitive group, and it never
  reaches the TV/player payload.
- Wall thickness (D85) is likewise a scene-system feature: `width` lives on the
  primitive (`ops/stroke-width.ts` 55, `surface-style.ts` 327,
  `diorama-world.ts` 566; strict v11 in `validation/parse.ts` 781,
  `upgradeSceneV10` in `validation/upgrade.ts` 347), and the inspector field is
  `editableStrokeWidth`/`visibleStrokeWidth`/`StrokeWidthField` in
  `properties/fields.tsx` 286 and `properties-panel.tsx` 781. Core tests are
  `tests/unit/scene/scene-v11-width`, `scene-v11-width-ops`,
  `scene-v11-migration`, `tests/unit/data-upgrade-scenes-v11`,
  `tests/unit/api/import-scenes-v59`, `tests/unit/transfer-portable-v59` and
  `tests/unit/openapi-scene-v11{,-matrix}`; the UI tests are
  `scene-stroke-width-panel` (13 tests) and `scene-stroke-width-fixture`
  (4 tests), and the visual spec is `tests/visual/scene-stroke-width.spec.ts`
  (desktop 1, three new baselines; two `scene-vertex-polygon*` frames re-shot).
  Nothing in `party.json`, the layout or the room rules changes, and the
  display/player payload is not extended; see [testing.md](../testing.md) and
  the SCENE_ADVANCED tracker journal §11.

## Known debt

- Scene persistence and the SVG view adapter live in `src/lib/parties` by design
  (the data owner keeps files, locks and `requireGm`), while the engine itself is
  the `src/lib/scene` system. The boundary is enforced by `systems:check`.
- Scene UI moved out: the table keeps only the thin
  [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view
  (718/800) and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
  panel switcher (152, four tabs); panels, the vertex overlay, layers, export,
  templates, clipboard, token-group selection (`scene-token-group-selection.ts`,
  140) and the controller live in `src/components/scene/`.
  The door-links control/dialog and the Scenes history/URL helpers stay in
  `components/parties/` because they belong to the location overview and the
  tab shell; the create/duplicate flows (`use-scene-scene-actions.ts` 493,
  `scene-create-dialog.tsx` 305) stay there because they belong to the library
  create dialog; `layout-door-links.ts` is a pure helper in
  `src/lib/parties/`. User templates are browser-local per table
  (`dcs:scene-templates:<partyId>`, at most 20, D83): not in the data
  directory, backups, portable export or API, so they do not sync across
  devices and disappear with site data.
- Door links are a one-shot helper, not a subscription: moving, resizing or
  deleting a door leaves existing portals alone (the user removes stale ones).
  If the second PATCH of a pair fails, the first portal stays; the next run
  completes only the missing reverse side when the saved forward portal
  matches the planned door point (D82), so a partial failure no longer leaves
  a permanent one-way portal. Known limit: an unlabelled manual portal placed
  exactly at the planned door point is indistinguishable from an automatic
  one and is completed with a reverse portal; a labelled manual portal, or one
  at another point/edge/target, is never touched. `ToastClose` has a
  localized accessible name (`common.close`, RU «Закрыть»/EN “Close”) and a
  hidden `X` icon; axe `button-name` is covered by
  `tests/unit/toast-a11y.test.ts`, and `ToastClose` now requires
  `LanguageProvider`, like `DialogContent`/`SheetContent` (D82). The
  `locations-overview` auto-layout/drag flake was a test-side timing race
  fixed in `tests/visual/locations-overview.spec.ts` (`expect.poll` +
  `expectEastAt`) without weakening assertions, timeouts or retries; the
  evidence is in `.temp/flake-evidence-tail-flake.md` in the workspace (D82).
- Budgets: `layout-door-links.ts` 519/800, `door-links-control.tsx` 231/800,
  `door-links-dialog.tsx` 166/800; `surface-texture.ts` 687/800 (the dead
  `texturePatterns.prefix` was removed), `scene-svg-texture.test.ts` 398/400,
  and the support fixture `tests/support/scene-texture.ts` (804) is outside
  the app budget (`systems:check` covers `src/` only). The D83 additions added
  `use-scene-scene-actions.ts` 493/800, `scene-create-dialog.tsx` 305/800,
  `layout-client.ts` 767/800 and `scene-inspector.tsx` 152/800, and moved
  `scene-editor.tsx` to 718; `scene-canvas.tsx` is 843/911 and `ops/edit.ts`
  1 166/1 176 (the only scene ratchets). D84 adds
  `scene-token-group-selection.ts` 140/800 (UI) and `scene-draft-upgrade.ts`
  193/800, and grows `properties-panel.tsx` to 793/800,
  `scene-toolbar.tsx` to 779/800 and `scene-context-menu-model.ts` to
  751/800. D85 adds
  `ops/stroke-width.ts` 55/800 and `fields.tsx` 286/800, shrinks `ops/edit.ts`
  1 166→1 145 (ceiling 1 176) and `properties-panel.tsx` 793→781, grows
  `scene-draft-upgrade.ts` to 200/800, moves
  `knife-curves.ts` to 800/800 (at ceiling) and keeps `model/index.ts` 427,
  `validation/parse.ts` 781, `validation/upgrade.ts` 347, `openapi/scene.ts`
  776 and `surface-style.ts` 327 under budget; `data-upgrade.mjs` is 5 877
  lines outside the app budget. The D85 close passes `test:layout` 731,
  `deadcode` **3 926** exports (used 2 993, dead 4, export-only 704, test-only
  **225/225**; `TEST_ONLY_MAX` stays 225), `dedupe` 117/2 135 (threshold
  118/2 259), `eol` 2 552 tracked files (PNG are not counted), `knip` exit 0,
  `systems:check` 0, `tsc` 0 and eslint 0 errors; final gates: `verify` exit 0
  (`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke 100/100; unit
  837 passed / 2 skipped of 839, 7 303 tests; eslint 0/217); full visual
  761 → 757 passed / 4 skipped (8.9m); 3 new + 4 re-shot host PNGs → 312 host
  / 508 total.
  At the D83 close `deadcode:check` was
  green at 3 906 exports (used 2 973, dead 4 — allowlisted `plugin-api`,
  export-only 704, test-only 225/225): the three dead D83 exports
  (`SceneSceneActions`, `SceneLayersController`, `arcStepsForProfile`) were
  removed and `TEST_ONLY_MAX` was raised 178→225 for 48 public-API test sims
  (225 used); lowering the cap as the sims are wired or removed is debt. D84
  adds token-group ops (`ops/token-group.ts` 145, `group-membership.ts` 125,
  `selection.ts` 379, `model/index.ts` 418, `validation/parse.ts` 761,
  `upgrade.ts` 283, `openapi/scene.ts` 774) and the UI stage adds the
  token-group client modules and wires the four new ops exports; the D84 core
  pass reported test-only 229/225; the UI stage wired the four token-group ops
  exports, so at the D84 close the gate is green at **3 923** exports (used
  2 990, dead 4 — allowlisted `plugin-api`, export-only 704, test-only
  **225/225**; `TEST_ONLY_MAX` stays 225). `dedupe:check` is 117/2 137
  (threshold 118/2 259), `knip --include unlisted` exits 0, `test:layout`
  passes 724 files and `eol:check` passes on 2 538 tracked files. Final
  release figures: `npm run verify` exit 0 (`verify-20261219T040508.log`, build
  `4e0839e-mxtwbu2b`, smoke 100/100; unit 830 passed / 2 skipped of 832, 7 210
  tests passed / 2 skipped; eslint 0 errors / 217 warnings); full visual 760 →
  756 passed / 4 skipped (8.8m); 309 host / 505 total PNGs (5 new + 8 re-shot).
- The table screen has one data layer now: panels use `useTableResource` and
  the page uses `useTableData`; `usePartyResource` stays the internal polling
  primitive. The page is 328 lines and its sections live in
  `src/components/tables/`.
- The panel hooks still name their URLs themselves (`journal`, `docs`,
  `invites`); a later change can move the URL map into `use-table-data` when a
  second screen needs the same resources.
- `DisplayLinkBox` stays in `src/components/parties/` by design: issuing and
  rotating the link is table settings, not part of the public screen. Since
  D92 the table page renders it once under the tabs, so it is visible on every
  tab: the GM manages the link anywhere, the player sees it only while the link
  is active (open/copy only), and a player without an active link gets no
  block. The GM block is `readOnly` on an archived table and on a phone
  (`!canEdit || isSmallScreen`); the scene editor/player Scenes view no longer
  render it, so there is no duplicate.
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
