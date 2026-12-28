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

`src/lib/parties` is 53 files / 12 582 lines, `src/components/parties` 90
files / 24 843 lines, and `src/app/api/parties` 42 route files / 64 handlers.
Scene templates saved by the GM with **Save as template** live only in the
browser's `localStorage` per table (`dcs:scene-templates:<partyId>`, at most 20)
and are not party data; copy/paste memory also stays in the browser (D83).

## Current files

| Domain                | Files                                                                                                                                                                                                                                                             | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Record and store      | [`store.ts`](../../src/lib/parties/store.ts), [`record.ts`](../../src/lib/parties/record.ts), [`types.ts`](../../src/lib/parties/types.ts), `limits.ts`                                                                                                           | `party.json` read, normalise and write under locks; server record with uids; public types with member ids; limits and ids.                                                                                                                                                                                                                                                                                                                                                        |
| Access                | [`access.ts`](../../src/lib/parties/access.ts), [`http.ts`](../../src/lib/parties/http.ts), [`if-match.ts`](../../src/lib/parties/if-match.ts), [`views.ts`](../../src/lib/parties/views.ts), `membership.ts`                                                     | Access matrix, the shared route wrapper, the shared `If-Match` expectation (`ExpectedRev` = one revision, `*` or a list; `revMatches`/`collapseExpectedRev`), allowlisted views, leave/remove member.                                                                                                                                                                                                                                                                             |
| Event stream          | [`live.ts`](../../src/lib/parties/live.ts), [`topics.ts`](../../src/lib/parties/topics.ts), `scene-topic.ts`, `/api/parties/{id}/events`                                                                                                                          | Authenticated table SSE adapter: per-connection rights, topic catalog and coalescing, viewer-visible meta/roster signatures, scene and hidden-NPC filtering, `gone` on access loss.                                                                                                                                                                                                                                                                                               |
| Grants                | `grants.ts`, `grant-revoke.ts`, `grant-presets.ts`, `grant-selection.ts`, `character-parties.ts`, `party-character.ts`                                                                                                                                            | Owner grant list, revocation and presets, the sheet → tables list, sheet reads through a grant.                                                                                                                                                                                                                                                                                                                                                                                   |
| Invites               | `invites.ts`, `invite-code.ts`, `invite-crypto.ts`, `invite-fields.ts`, `named-invites.ts`, `crockford.ts`                                                                                                                                                        | Code format and HMAC, common and named invites, joining.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Documents and journal | [`docs.ts`](../../src/lib/parties/docs.ts), `doc-http.ts`                                                                                                                                                                                                         | `notes.json`, `shared.json` and `journal.json` plus their HTTP envelope.                                                                                                                                                                                                                                                                                                                                                                                                          |
| Scenes                | `scenes.ts` (persistence/service), `scene-http.ts` (route wrapper), `scene-view.ts` (SVG view adapter), [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts) (pure adjacent-door plan)                                                            | Scene file persistence, save body, active-scene service and the adapters to the scene engine in `src/lib/scene/`; `layout-door-links.ts` plans one mutual portal pair per adjacent scene pair (D78) and completes a missing reverse side when a matching forward portal is already saved (D82).                                                                                                                                                                                   |
| Scene editor actions  | [`use-scene-scene-actions.ts`](../../src/components/parties/use-scene-scene-actions.ts) (495), [`scene-create-dialog.tsx`](../../src/components/parties/scene-create-dialog.tsx) (305), [`layout-client.ts`](../../src/components/parties/layout-client.ts) (767) | Create a scene from a built-in or device-local template and duplicate a scene through the ordinary `POST /scenes` + `PATCH` pair (rollback of the empty scene on a failed PATCH; location grid/background rules; duplicate without portals); `layout-client.ts` carries `SceneCreateInput.texture` and `patchSceneContentRequest`. The pure template/clipboard/duplicate/export logic lives in the `scene` system (`src/lib/scene/`) and its UI in `src/components/scene/` (D83). |
| Lifecycle             | `manage.ts`, `sweep.ts`, `cascade.ts`, `trash.ts`                                                                                                                                                                                                                 | Details, archive/unarchive, startup sweep, account-deletion cascade, trash list/restore.                                                                                                                                                                                                                                                                                                                                                                                          |
| Views                 | `roster.ts`, `table-tab.ts`                                                                                                                                                                                                                                       | Roster cards and `?tab=` parsing; the portable owner-table export lives in the transfer system.                                                                                                                                                                                                                                                                                                                                                                                   |
| Table client          | [`src/components/tables/data/`](../../src/components/tables/data) — `use-table-resource.ts` (30), `use-table-data.ts` (98)                                                                                                                                        | The one client data layer of the table screen: a typed resource over `usePartyResource` (the internal primitive) and the page-level aggregate (detail, roster, journal).                                                                                                                                                                                                                                                                                                          |
| Table screen          | `src/app/tables/[id]/page.tsx`, [`src/components/tables/`](../../src/components/tables) — `use-table-page.ts` + section components                                                                                                                                | Tabs, access derivation and URL state in the hook; overview, roster, notes, journal, scenes, members, settings and dialogs in sections; `DisplayLinkBox` is rendered once under the tabs on every tab (D92).                                                                                                                                                                                                                                                                      |

## Event stream

`GET /api/parties/<id>/events` is the authenticated table adapter described in
[api.md](../api.md) and [live.md](live.md). Opening checks the session and
account, the open-rate window (30/minute per IP+user) and membership; the
`401/404` answers match the ordinary routes. `parties/live.ts` keeps the
connection's member identity and signatures of the viewer-visible meta and
roster, derives the allowed topics on every event and checks scene access with
the same player-visible rule as the scene GET (a scene inside a visible
location is accessible even when its own flag is off). `party.notes` is GM-only;
handouts and journal follow the table settings; scene content is delivered only
to viewers who can read that scene. A `party.meta` or `party.roster` event is
forwarded only when the viewer-visible signature changes, so an invisible NPC
grant does not wake players. Character and profile events are mapped to
roster/meta only through a visible grant or member; blocking or deleting an
account closes that account's streams with `gone`, and membership loss or table
deletion closes them too. `changed` carries only `topics` and optional
`revisions`; data is fetched through the existing GETs. One hub per table owns
one change-bus listener and heartbeat; the adapter coalesces events in a short
window. Writes publish topics through the neutral change bus (documents, scene
content and the party diff); there is no second read path. The browser opens one
`EventSource` per tab through `src/lib/live/client/`, passes the resource topics
from `topics.ts`, and falls back to the former 4 s/10 s polling if the stream is
unavailable.

## Read caches and conditional responses

The table resources keep only derived values; files and grants remain the
source of truth. The read cache (`src/lib/storage/read-cache.ts`) merges
concurrent reads of one file into a single flight, limits itself by entries and
source bytes (512 / 16 MiB, 5-minute TTL) and never stores a missing or broken
file as a successful value. An external edit changes `(ino, mtimeMs, size)` and
is visible on the next read; a write in this process invalidates the key and
detaches an in-flight read. The same bounded primitive
(`src/lib/storage/derived-cache.ts`) backs the character caches and the table
caches below; `/api/health` reports their entry and byte sizes only.

- Scene lists: `scene-summaries.ts` caches each scene's compact summary (name,
  grid, background, texture, counts, visibility and layout references) by the
  scene-file signature. `listPartyScenes` and `listPlayerVisibleScenes` check
  the signatures but do not read or normalise unchanged scenes; a changed file
  is picked up on the next list. The player list keeps only `primitiveCount`;
  hidden scenes and tokens never appear in its counters.
- Rosters and TV cards: `partySummary` is cached per sheet-file signature and
  game system, shared across tables that grant the same sheet. Roster/TV cards
  are cached by the owner profile and sheet signatures; availability re-reads
  the profile when its signature changes, and a negative/unavailable result is
  not stored. Viewer, role, grant mode and table settings are applied per
  request (`visibleMembers`/`visibleGrants`), never read from the summary.
- Conditional responses: the party card, party list, roster, GM notes,
  handouts and journal compare a cheap input signature (party record, visible
  profiles, journals, viewer/role, settings, document file) with the stored
  `input-signature -> ETag` mapping. A matching `If-None-Match` answers `304`
  before the response is assembled; a changed input has no entry and rebuilds
  the body. Permissions and membership are still checked first, so a removed
  member gets `404`, a player asking for GM notes gets `403`, and a viewer
  never receives another viewer's `304`. Those list responses carry a strong
  `ETag` and `Cache-Control: private, no-cache`; the same headers are documented
  in [api.md](../api.md) and OpenAPI. `handleDocList` has the validator for all
  three document collections.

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
with the scene write (D72); inability to fit answers `resize_no_space`. Structural layout mutations run under
`withSheetLock('party:<id>')`, require `If-Match: <scenesRev>` and bump
`scenesRev`; two-sided links are compensated on failure (D24/D59/D60). The scenes
list route returns `chapters`/`locations` together with the summaries and takes
`activeSceneId`/`scenesRev` from the same `getPartySceneSummarySnapshot()` read
as the summary layout, so `listPartyScenes` never reads the party twice (C-14c)
and does not load full scenes. The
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
(`grp_` + 10 Crockford, the primitive-group id space) in the scene document (v10+):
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
`data:upgrade` reaches v11 through the 9→10 and 10→11 identity steps; token
groups are validated on every write and preserved by the upgrade.

**Wall thickness (v11, D85)** is stored only as the optional primitive `width`
(`0.1–2` cells, default `0.24`; a door without `width` draws `0.2`) in the
scene document v11: no field is added to `party.json`, the layout, the
display/player payload or the render model. `rect`, `ellipse`, `polygon` and
closed `arc` join `polyline`, open `arc` and any `path`; a `label` never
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
record is refused; `details.strokeWidths`); the current baseline is scene 12,
party 5, export 5.11 and API 1.23.0; the scene v12 wall mode is described in
[scene.md](scene.md#wall-modes-v12-d103). The inspector field, its i18n (no new keys)
and the `scene-stroke-width` visual scenario are described in
[scene.md](scene.md#wall-thickness-r-11-v11-d85).

Client data for the scenes surfaces lives in one layer:
[`scene-client.ts`](../../src/components/scene/scene-client.ts) (list, one
scene, preview, roster, create, order, delete, active scene, plus chapter,
location and placement calls) and the hooks/controllers under
`src/components/scene/`; `gm-workspace-edit.tsx`, the launcher and the location
overview contain no direct `fetch`.

Scene surface helpers live in `components/parties/` next to the screen that
uses them. [`layout-door-links.ts`](../../src/lib/parties/layout-door-links.ts)
(519) is the pure adjacent-door plan (D78, D82): one mutual portal pair per
neighbouring scene pair with doors on the shared side, `pair` for a new pair
and `complete` for a pair whose forward portal is already saved at the planned
door point and whose reverse side is missing, `already-linked`/`limit`/`no-door`/
`no-match` skips, limit 20, idempotent; `door-links-control.tsx` (231) and
`door-links-dialog.tsx` (166) read fresh GM records, show pairs and skips
(completion rows carry the `door-link-complete` badge and `data-mode="complete"`)
and apply pairs sequentially through the existing `saveScenePortals` queue
(fresh `If-Match`, list refresh, partial-failure retry).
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
PATCH was saved (its count is the number of saved portals). `scenes.doorLinksDesc`,
`scenes.runCanvasHint`, `scenes.doorLinkComplete` and
`scenes.doorLinksDoneComplete` are the current keys; the split and the EN/RU
parity are pinned by `i18n-split-equivalence`. Known limit: an unlabelled manual portal
placed exactly at the planned door point is indistinguishable from an automatic
one and is completed with a reverse portal; labelled or otherwise placed
manual portals are untouched.

**Scenes air status (D81).** The Scenes launcher, the workspace and the run/edit
screens call the scene on the table display **В эфире / Live** (`scenes.onAir`, `onAirNamed`,
`onAirScene`, `notOnAir`, `showOnAir`, `showOnAirNamed`, `activeOnAirNamed`,
`mapTileOnAir`), while the TV header keeps `display.live` for the link/
connection state. The launcher shows the active scene in its header as `Live: name` / `Not live`
and the read-only library keeps one counter indicator, with no activation
controls; editable activation stays in the workspace tree/header and location
overview; the location overview shows one pill in the «Scenes
in location» section header (the old header pill is removed); GM-RUN's header
carries no `Live: name` / `Not live` scene badge: it shows the current scene
name and its location/chapter context (full text in `title`, readable at
1024 px) and one air toggle (`gm-run-tv-status`) for the current scene: green
«Live»/«В эфире» when it is active, grey «Not live»/«Не в эфире» otherwise;
clicking activates or deactivates the scene (`activeSceneId: null` leaves the
TV with the placeholder), and an inactive TV link reason stays in `title`.
Opening a scene in the GM-RUN list does not change the broadcast (`openScene`
only flushes pending saves and switches the GM's current scene); “Run game” and
a persistent `?scene=` likewise only open the scene. Portal transitions are the
explicit exception and still activate the target scene.

The `/gm` workspace uses one `useSceneSession` for both modes. The header
switch waits for pending PATCH and then changes mode without reload; `mode`,
`scene` and edit `location`/`chapter` live in the URL. The chapter/location/scene
tree is shared and becomes the library in edit mode (chapters, locations and
scenes via context actions); edit mode opens `LocationOverview` and embeds the
editor inline (no portal), while the phone stays on the run-only read-only
screen. In the workspace the location overview hides its own back button,
title and Done; the header Done opens the overview or clears an unparented
selection, and editing the live scene warns that changes arrive on TV after
saving. `/run`
redirects to `/gm` preserving the query. Its scene lists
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
id. `tests/support/layout-fixtures.ts` provides the shared `sceneSummary`
factory.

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
- `listPartyScenes` reads the party once: summary layout and the fresh
  `activeSceneId`/`scenesRev` come from one `getPartySceneSummarySnapshot()`, so
  the list cannot disagree with the layout after a concurrent write (C-14c) and
  it reuses the scene-summary cache instead of full scene records.
- Responses carry member ids, never uid: views and the display payload are
  allowlists over the server record, which keeps `ownerUid` and member uids.
- A content scene edit writes only the scene file, advances `scene.rev`, and
  publishes `scene:<id>` (plus `party.scenes` only when the list summary
  changed; the display adapter refreshes the TV from the same `party` event);
  it leaves `party.json` and `scenesRev` untouched. Structural operations and
  auto-fit move `scenesRev`, not the party `rev` (`keepRevision`), and write
  `party.json`; `scenesRev`, `activeSceneId`, `sceneOrder`, `chapters` and
  `locations` live there. Scene writes use `withSheetLock('party:<id>')` and a
  per-scene `If-Match` (D40); layout writes use the same lock and
  `If-Match: <scenesRev>` (D24/D59). A PATCH without layout-affecting fields
  (`grid`, `background`, `portals`) skips the layout read; a runtime save from
  the GM run screen sends `X-DCS-Scene-Save: runtime` and does not refresh
  `<scene>.json.bak`, while the scene file itself stays atomic and durable and
  the header changes neither rights nor validation.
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
  deterministic and idempotent (D78/D82). The workspace keeps `mode`, `scene`,
  `location`, `chapter` and viewer parameters on `/gm` as URL state; old
  Scenes-tab layer links redirect there. The old library history stack and the
  `SceneEditor` portal were removed with SCENEWORKSPACE (see D79 and
  [parties.md](../parties.md)).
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
  together. The party-directory byte limit uses an in-memory per-party counter
  adjusted by writes and removals, initialized by the first check and
  reconciled with the disk periodically (60 s) and near the limit (90%); a hot
  write does not walk the directory, and external files are seen by the next
  reconciliation.
- A broken `party.json` is quarantined and the table skipped; records are
  rebuilt through an allowlist, so hand-added fields never reach a response.

## Consumers

- Pages: `src/app/tables/**` (list, wizard, table screen, sheet through a
  grant), `/archive` and the home dashboard.
- API: `src/app/api/parties/**` — 42 route files, 64 thin handlers around
  `store`, `grants`, `docs`, `scenes` and `live`.
- Components: `src/components/parties/*` — dashboard, table sections, panels,
  scenes gallery/editor/viewer and display UI.
- Other systems: display reads party data read-only and owns the screen policy,
  transfer exports owner tables, characters exposes the reverse grant list, and
  account deletion runs the party cascade.

## Gates

- `npm run systems:check` (`scripts/systems/`) enforces the parties boundary:
  the system is `enforced` in `systems.json` with `mayDependOn` equal to
  storage, kernel, scene, characters, the plugin contract and the UI kit;
  `index.ts` and `shared.ts` are the only public entries and the system has no
  allowlist entries. `parties` has no `parties → display`, `parties → transfer`
  or deep-import edges, and the display payload builder is composed by the
  display system through the parties entry.
- Unit tests (`tests/unit/api/parties-*.test.ts`, the party support builders)
  and visual regression cover behaviour; `plugins:imports` and `plugins:purity`
  keep the kernel free of game knowledge; `npm run verify` runs lint, typecheck,
  unit and layout.
- Door links (D78/D82) are covered by
  `tests/unit/parties/layout-door-links.test.ts`,
  `layout-door-links-shapes.test.ts`, `layout-door-links-complete.test.ts`,
  `location-door-links-ui.test.ts` and
  `location-door-links-complete-ui.test.ts`, with
  `tests/support/door-links-fixtures.ts` and `door-links-ui-harness.ts`.
  `tests/unit/api/party-if-match-lists.test.ts`,
  `tests/unit/parties-scenes-single-read.test.ts` and
  `tests/unit/parties/location-map-overview.test.ts` cover list consistency and
  overview controls. Browser scenarios:
  `tests/visual/scene-door-links.spec.ts` + `.tablet.spec.ts` with
  `scene-door-links-helpers.ts`; workspace URL/redirect scenarios live in
  `gm-workspace.spec.ts` and `gm-scenes-launcher.spec.ts`.
- The Scenes-tab air-status rules (D81) are covered by
  `tests/unit/parties/scenes-on-air.test.ts`, `location-on-air.test.ts`,
  `tests/unit/scene/gm-run-scenes-on-air.test.ts`, the updated
  `location-card`, `location-map-overview`, `location-viewer`,
  `gm-run-header-occlusion` and `scene-panel-texture` tests, and the
  `locations*`, `location-viewer`, `gm-run`, `player-scenes` and
  `scene-editor` visual specs. `tests/support/layout-fixtures.ts` provides the
  shared `sceneSummary` factory.
- Door-link completion (D82) is covered by
  `layout-door-links-complete.test.ts` and
  `location-door-links-complete-ui.test.ts` plus the extended
  `layout-door-links.test.ts`, `layout-door-links-shapes.test.ts` and
  `location-door-links-ui.test.ts`. `locations-overview.spec.ts` handles its
  auto-layout/drag races test-side (`expect.poll` on saved placements,
  `expectEastAt` by the tile `aria-label`). `ToastClose` a11y and the Edge
  instrumentation split are app-level: `tests/unit/toast-a11y.test.ts`,
  `tests/unit/instrumentation-runtime.test.ts` and
  `tests/unit/instrumentation-node.test.ts` are listed in
  [testing.md](../testing.md).
- The D83 create/duplicate flows in `components/parties/`
  (`use-scene-scene-actions.ts`, `scene-create-dialog.tsx`) are covered by
  `tests/unit/scene/scene-create-dialog.test.ts`,
  `scene-create-flow.test.ts`, `scene-duplicate-flow.test.ts` and
  `scene-panel-actions.test.ts`; the editor parts are `scene-export-dialog`,
  `scene-layers-*`, `scene-clipboard-*`, `scene-template*` and
  `scene-save-template-dialog`, and the browser scenarios are
  `tests/visual/scene-templates.spec.ts` + `.tablet.spec.ts` and
  `scene-layers` / `scene-export` / `scene-vertex-edit`. User templates live in
  `localStorage` per table (at most 20) and never enter `party.json`, the scene
  files, backups, portable export or the API.
- Token groups (D84) are a scene-system feature: the model/ops live in
  `src/lib/scene/` (`ops/token-group.ts`, `ops/group-membership.ts`,
  `ops/selection.ts`), the server contract in the scene parser and OpenAPI, and
  the click/stack/menu policy in `src/components/scene/`. Core tests are
  `tests/unit/scene/scene-v10-token-groups`, `scene-token-groups*`,
  `scene-v10-migration`, `tests/unit/api/parties-scenes-token-groups`,
  `tests/unit/api/import-scenes-v59` and
  `tests/unit/data-upgrade-scenes-v10`; the UI tests are
  `scene-token-group-selection`, `-press`, `-panel`,
  `scene-editor-canvas-token-groups`, `-menu`,
  `scene-editor-controller-token-groups`, `scene-toolbar-token-groups`,
  `scene-token-groups-gm-run` and the draft suites, with the desktop/tablet
  specs `scene-token-groups.spec.ts` / `scene-token-groups.tablet.spec.ts`.
  Nothing in `party.json`, the layout or the room rules changes: a token group
  is one optional scene field, validated like a primitive group, and it never
  reaches the TV/player payload.
- Wall thickness (D85) is likewise a scene-system feature: `width` lives on the
  primitive (`ops/stroke-width.ts`, `surface-style.ts`, `diorama-world.ts`;
  strict v11 in `validation/parse.ts`, `upgradeSceneV10` in
  `validation/upgrade.ts`), and the inspector field is
  `editableStrokeWidth`/`visibleStrokeWidth`/`StrokeWidthField` in
  `properties/fields.tsx` and `properties-panel.tsx`. Core tests are
  `tests/unit/scene/scene-v11-width`, `scene-v11-width-ops`,
  `scene-v11-migration`, `tests/unit/data-upgrade-scenes-v11`,
  `tests/unit/api/import-scenes-v59`, `tests/unit/transfer-portable-v59` and
  `tests/unit/openapi-scene-v11{,-matrix}`; UI tests are
  `scene-stroke-width-panel` and `scene-stroke-width-fixture`, and the visual
  spec is `tests/visual/scene-stroke-width.spec.ts`. Nothing in `party.json`,
  the layout or the room rules changes, and the display/player payload is not
  extended.

## Known debt

- Scene persistence and the SVG view adapter live in `src/lib/parties` by design
  (the data owner keeps files, locks and `requireGm`), while the engine itself is
  the `src/lib/scene` system. The boundary is enforced by `systems:check`.
- Scene UI lives in the workspace: [`gm-workspace-edit.tsx`](../../src/components/parties/gm-workspace-edit.tsx)
  composes the shared [`scene-editor-pane.tsx`](../../src/components/parties/scene-editor-pane.tsx)
  and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
  panel switcher (four tabs); panels, the vertex overlay, layers, export,
  templates, clipboard, token-group selection (`scene-token-group-selection.ts`)
  and the controller live in `src/components/scene/`. The old `SceneEditor`
  portal and its URL/history helpers were removed with SCENEWORKSPACE.
  The door-links control/dialog stay in `components/parties/` because they
  belong to the location overview; the create/duplicate flows
  (`use-scene-scene-actions.ts`, `scene-create-dialog.tsx`) stay there too
  create dialog; `layout-door-links.ts` is a pure helper in
  `src/lib/parties/`. User templates are browser-local per table
  (`dcs:scene-templates:<partyId>`, at most 20, D83): not in the data directory,
  backups, portable export or API, so they do not sync across devices and
  disappear with site data.
- Door links are a one-shot helper, not a subscription: moving, resizing or
  deleting a door leaves existing portals alone (the user removes stale ones).
  If the second PATCH of a pair fails, the first portal stays; the next run
  completes only the missing reverse side when the saved forward portal matches
  the planned door point (D82). Known limit: an unlabelled manual portal placed
  exactly at the planned door point is indistinguishable from an automatic one
  and is completed with a reverse portal; a labelled manual portal, or one at
  another point/edge/target, is never touched. `ToastClose` has a localized
  accessible name (`common.close`, RU «Закрыть»/EN “Close”) and a hidden `X`
  icon; axe `button-name` is covered by `tests/unit/toast-a11y.test.ts`, and
  `ToastClose` requires `LanguageProvider`, like
  `DialogContent`/`SheetContent` (D82).
- Budgets live in `scripts/systems/budgets.json` and are enforced by
  `npm run systems:check`: new files stay under the 800-line default and the
  listed ratchets may only shrink. `data-upgrade.mjs` runs outside the app
  budget; the support fixture `tests/support/scene-texture.ts` is outside it too
  (`systems:check` covers `src/` only). The test-layout, dead-code and visual
  gates are described in [testing.md](../testing.md).
- The table screen has one data layer: panels use `useTableResource` and
  the page uses `useTableData`; `usePartyResource` stays the internal polling
  primitive. The page's sections live in `src/components/tables/`.
- The panel hooks still name their URLs themselves (`journal`, `docs`,
  `invites`); a later change can move the URL map into `use-table-data` when a
  second screen needs the same resources.
- `DisplayLinkBox` stays in `src/components/parties/` by design: issuing and
  rotating the link is table settings, not part of the public screen. The table
  page renders it once under the tabs, so it is visible on every tab: the GM
  manages the link anywhere, the player sees it only while the link is active
  (open/copy only), and a player without an active link gets no block. The GM
  block is `readOnly` on an archived table and on a phone
  (`!canEdit || isSmallScreen`); the scene editor and player Scenes view do not
  render it, so there is no duplicate.
- Export code belongs to the transfer system: the owner-table builder
  (`src/lib/transfer/party-export.ts`) and the export dialog
  (`src/components/transfer/table-export-dialog.tsx`) live there, and the
  transfer system may depend on parties.

## Related

- [parties.md](../parties.md) — user-facing tables, dashboard, invites, screen.
- [data-storage.md](../data-storage.md) — party files, schemas, trash.
- [security.md](../security.md) · [api.md](../api.md) — threats and endpoints.
- [decisions.md](../decisions.md) — D37–D44 explain the invariants above.
- [systems.md](../systems.md) · [architecture.md](../architecture.md) ·
  [testing.md](../testing.md) — map, stack and gates.
