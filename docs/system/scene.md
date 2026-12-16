---
title: "Scene system"
description: "Vector scenes: document model, validation, operations, the single renderer and its consumers"
---

# Scene system

The scene system owns a table's vector map: one JSON document per location, rendered on the GM's canvas, in the gallery preview, in the players' read-only viewer and on the public display. This page describes the current implementation and the public entry of the engine.

## Overview

A scene is a vector JSON document, not an image: there is no media pipeline, backups stay predictable and the same tokens work across the three UI themes. A table holds a set of scenes; exactly one of them is active, and that active scene is what the public display shows.

A scene contains a `grid` (columns, rows, `ft` or `m` unit, cell size), primitives, tokens, a `visibleToPlayers` flag, an optional parent (`chapterId` or `locationId`, never both), optional `portals` (manual transitions to other scenes of the same location, only on a location scene; D60) and an optional initiative tracker. Chapters and locations are party storage: a scene placed inside a location is shown on that location's mosaic but still renders as its own document. A primitive is either a shape — `rect`, `ellipse`, `polygon` or `polyline` — with a surface `role` (`floor`, `wall`, `door`, `water`, `hazard`, `decor`) and `opacity`, or a `label` with text. A token is `pc`, `npc` or `enemy`, occupies 1×1, 2×2 or 3×3 cells and carries `visible`, `showHp`, optional manual vitals and an optional link to a character sheet. The scene-level initiative block holds `enabled`, `round`, `turnTokenId` and `entries` of `{ tokenId, value }`.

Schema v5 keeps the separation of geometry (`kind`) from surface meaning (`role`), the parent instead of the old `folder` string and adds `portals?: ScenePortal[]`: `{ id: 'po_…', targetSceneId: 'sc_…', x, y, label? }`, at most 20 per scene, snapped to 0.5 inside the scene grid, target another scene of the same location and never the scene itself. A portal is a separate GM-only object, not a surface: it is rendered in the editor and the GM run screen and never enters the display payload or the player allowlist (D60). The runtime reads and writes v5 only; files of older versions are not migrated on read (the offline `data:upgrade` converts v1–v4, with a frozen v1 converter in the script, `folder` → chapter and v4 → v5 `rev+1` without portals, D52/D53/D59/D60 in [decisions.md](../decisions.md)).

## Document model

A scene lives in its own file, `parties/<id>/scenes/<sceneId>.json`; the scene index fields `sceneOrder`, `scenesRev` and `activeSceneId` live in `party.json` ([data-storage.md](../data-storage.md)). Each scene carries `v`, `id` (`sc_…`), `rev`, `createdAt` and `updatedAt`.

`SCENE_SCHEMA_VERSION = 5` lives in [`model/index.ts`](../../src/lib/scene/model/index.ts); the reader accepts only v5. A file with an older version (v1–v4), or a file that cannot be parsed, is copied to quarantine and skipped in the list; a file with a newer schema version is left untouched — neither rewritten nor quarantined. Startup preflight checks scenes before any read and stops the server on a below-baseline scene, so an old file is normally reported rather than quarantined; only the offline `data:upgrade` converts v1–v4, and `folder` becomes a chapter ([data-storage.md](../data-storage.md#data-baseline-and-the-offline-upgrade)).

`SCENE_LIMITS` ([`limits.ts`](../../src/lib/scene/limits.ts)) bounds the document: 200 scenes per table, 300 primitives, 64 tokens, 20 portals per scene, 64 points per contour and 600 points across the scene, a 4..24 column and row grid (default 24×16 with 1 m cells), 80-character names and labels, opacity 0.05..1, a cell size of 1..100 in the chosen unit and a 1 MiB scene file. The same table carries the layout limits: 50 chapters, 30 locations and 20 scenes per location; the location model and validation live in `src/lib/parties/layout.ts` (D59).

## Current files

The scene engine is a system under `src/lib/scene/` (3 360 lines) with a single public entry, plus persistence in [`scenes.ts`](../../src/lib/parties/scenes.ts) (661 lines):

| File | Lines | Responsibility |
| --- | --- | --- |
| [`model/index.ts`](../../src/lib/scene/model/index.ts) | 266 | Document types, tokens, portals, initiative, parent and `SCENE_SCHEMA_VERSION` |
| [`limits.ts`](../../src/lib/scene/limits.ts) | 57 | `SCENE_LIMITS` shared by the server and the editor |
| [`validation/index.ts`](../../src/lib/scene/validation/index.ts) | 778 | Parse/normalize of the current schema, parent XOR, patch, membership and limits |
| [`validation/fields.ts`](../../src/lib/scene/validation/fields.ts) | 32 | Shared payload error, `isRecord` and trimmed text field |
| [`validation/portals.ts`](../../src/lib/scene/validation/portals.ts) | 104 | Local portal shape, coordinates, labels and the 20-portal limit |
| [`ops/edit.ts`](../../src/lib/scene/ops/edit.ts) | 1 146 | Pure editor operations on the document |
| [`ops/duplicate.ts`](../../src/lib/scene/ops/duplicate.ts) | 108 | Duplicate/paste copies kept inside the grid |
| [`ops/boolean.ts`](../../src/lib/scene/ops/boolean.ts) | 274 | One-shot merge/subtract through `polygon-clipping` |
| [`ops/selection.ts`](../../src/lib/scene/ops/selection.ts) | 208 | Editor selection model and group move |
| [`save-body.ts`](../../src/lib/scene/save-body.ts) | 78 | PATCH body (including `portals`) and `If-Match` helpers |
| [`errors.ts`](../../src/lib/scene/errors.ts) | 35 | HTTP status and machine-readable `reason` |
| [`render-model.ts`](../../src/lib/scene/render-model.ts) | 200 | `SceneRenderModel`, `toRenderModel(doc, presentation)` — the render boundary |
| [`palette.ts`](../../src/lib/scene/palette.ts) | 39 | Scene colours shared by the renderer and the editor |
| [`index.ts`](../../src/lib/scene/index.ts) | 26 | The only public entry of the system |

Persistence and HTTP stay with the data owner: [`scenes.ts`](../../src/lib/parties/scenes.ts)
(661) writes files under the `party:<id>` lock, and
[`scene-http.ts`](../../src/lib/parties/scene-http.ts) (332) is the route wrapper
that parses the body and the `If-Match` header. The SVG view adapter
[`scene-view.ts`](../../src/lib/parties/scene-view.ts) also lives in parties, next
to the `DisplaySceneView` it builds from a record.

The renderer, the editor panels and the editor controller are the `scene`
system's UI in `src/components/scene/`: `scene-svg`, `scene-canvas` (909), the
extracted `scene-canvas-overlays` (inline label/shape editors and the
polygon/line hint with Done), `scene-context-menu` plus its model and
`use-scene-context-menu` hook (pointer, long-press and keyboard triggers),
`scene-viewer`, `scene-toolbar`, `scene-editor-types`,
`scene-draft-storage`, `use-scene-save`, `use-scene-data` (list, roster), `use-scene-shortcuts` (hotkeys) and `properties/` (`fields`,
`properties-panel`, `token-panel`, `scene-panel`, `turns-panel`). The table
keeps only thin adapters: the
[`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view (617
lines — library, location overview, overlay and dialogs over
`use-scene-editor`), the library/overview components and `scene-card` in
`components/parties` (D59), `DisplayLinkBox` and the
[`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
panel switcher (102 lines). The controller is
[`use-scene-editor.ts`](../../src/components/scene/use-scene-editor.ts) (696)
and every panel is below the 800-line default budget.

Persistence writes atomically with a `.bak` copy under the `party:<id>` lock and bumps `scenesRev`. Portals are cross-file links, so the service checks them beyond the scene parser: a PATCH with `portals` verifies that the source is in a location, the target exists, is not the scene and is in the same location, answering `409 layout_conflict` with `code` (`portal_on_non_location`, `portal_target_self`, `portal_target_unknown`, `portal_target_mismatch`); a corrupted stored layout fails closed with `409 broken_reference` in `getPartyLayout`/`listPartyScenes`. `placeScene` leaving a location removes the moved scene's portals and incoming portals from its old neighbours, `deletePartyScene` removes incoming portals, `deleteLocation` removes portals from all detached scenes, and every such multi-file change is compensated on failure; `updateLocation applyToScenes` preserves portals. `POST /scenes` never creates portals. The renderer lives in `src/components/scene/`: [`scene-svg.tsx`](../../src/components/scene/scene-svg.tsx) is the only SVG renderer, [`scene-canvas.tsx`](../../src/components/scene/scene-canvas.tsx) the interactive wrapper, palette constants are in [`src/lib/scene/palette.ts`](../../src/lib/scene/palette.ts). The table keeps the panel switcher, the gallery (`scenes-gallery.tsx` / `scene-card.tsx`), the dialogs and `player-scene-view.tsx`.

## Public entry

`src/lib/scene/index.ts` is the only public entry: it re-exports the document
types, `SCENE_LIMITS`, validation, the pure `ops` and the error class. Inside
`src/lib/scene/` the layout is `model/` (document and schema), `ops/` (edit,
boolean, selection, groups), `validation/` (parse and limits), plus
`limits.ts`, `save-body.ts`, `errors.ts`. Importers (`scenes.ts`, the route
wrapper, components, fixtures) use `@/lib/scene`, not the internal files.

The API is table-scoped under `/api/parties/{id}/`: `GET`/`POST /scenes`,
`GET`/`PATCH`/`DELETE /scenes/{sceneId}`, `PUT /scenes/order`,
`PUT /active-scene` and the member-only `GET /scenes/visible` plus
`GET /scenes/visible/{sceneId}` ([api.md](../api.md)). The GM routes require the
owner-GM; the `visible` pair serves any member and returns only scenes flagged
`visibleToPlayers`, with hidden tokens already removed.

The render boundary is `toRenderModel(doc, presentation)` in
[`render-model.ts`](../../src/lib/scene/render-model.ts): a missing
presentation is an adapter error, not a silent guess. The engine must not learn about
parties, grants or display tokens: authorized data and presentation arrive
through parties/display adapters, persistence stays in `parties/scenes.ts` and UI
orchestration stays in the thin `parties/scene-editor.tsx` view and its controller in `src/components/scene/use-scene-editor.ts` ([systems.md](../systems.md)).

## Render flow

`SceneSvg` is the only renderer. It is a pure component without state or requests, so the editor canvas, the gallery preview, the player tab and the public display share one drawing path instead of four. Geometry is drawn by `kind`, fill and stroke by `role`; colours come from `SCENE_PALETTE` and are absolute values, because the map is content and must not follow the light or warm UI themes.

The renderer consumes `SceneRenderModel` from [`render-model.ts`](../../src/lib/scene/render-model.ts): geometry plus a per-token `presentation` (colour, initials, prepared HP ring). It does not know `DisplaySceneView`, `memberId`, vitals or the avatar. Both adapters live in the engine: `toRenderModelFromRecord()` takes a stored record and the member-colour map (HP stays absent, as before), and `toRenderModelFromDisplayScene()` takes the structurally typed server allowlist view (colour and vitals included) and computes the HP ring through the kernel `vitals.ts` helpers. `toPlayerSceneRecord()` rebuilds a record from that view so the player's read-only viewer reuses the same canvas, and the gallery card imports `toRenderModelFromDisplayScene` from `@/lib/scene` instead of the display system.

## Editor interactions

The full-screen editor keeps geometry authoring on the canvas and exposes
quick object actions through a context menu. Right-click, a long press (500 ms;
cancelled after more than 8 px of movement), the `⋯` button near the selection
and `ContextMenu`/`Shift+F10` open the same menu. It is a local `role="menu"`
implementation without a new dependency; it stays inside the editor overlay,
handles arrows/Home/End/Tab/Escape and returns focus, and closes or navigates
even when a touch gesture moved focus out of it. Empty canvas: clear selection,
fit to view, scene properties. Shapes: duplicate/delete/layer, edit geometry
(rect/ellipse), surface, opacity and dash; tokens: visibility, `showHp`, manual
HP actions, initiative and token layer; labels: edit text, opacity; groups:
the applicable subset. Decisions use existing scene operations and the
controller's undo stack.

A polygon or line is finished with the explicit **Done** button at the bottom of
the canvas or with Enter, double-click, or clicking the first point of a polygon.
The client enforces the same minimums as the server (3 points for a polygon, 2
for a line), caps a contour at 64 points and clears an unfinished contour when
the tool changes. The panel is 360 px wide on desktop and a 340 px overlay on
tablet; tabs carry `aria-controls`/`tabpanel`, roving `tabIndex` and arrow keys,
the tablet toggle exposes `aria-expanded`/`aria-controls`, and Escape closes the
tablet panel before leaving the editor. Duplicate/paste and label/token
creation do not create documents over the limits; an ellipse is at least 1×1
cell, a duplicate stays inside the grid, and token opacity is clamped to
0.05…1.

## Invariants

- Every scene write validates the whole merged document before serialising: a patch is applied to the stored record and the result goes through `parseSceneValue()`. Invalid input is `400 invalid_payload`; exceeding a quota is `409 quota_exceeded`.
- Editing is optimistic per scene. The client sends `If-Match` from the last server `rev`; a stale `rev` is `409 rev_mismatch` and the editor asks the person whether to take the server version or keep their own.
- A scene write bumps `scenesRev` but keeps the party `rev` (`keepRevision`, D40 in [decisions.md](../decisions.md)): dragging a token must not break an `If-Match` on renaming the table.
- All scene mutations are owner-GM only. An archived table stays readable but read-only for scene writes (`403 party_archived`).
- Limits are enforced by the same parser on the server and by the editor on the client; the server remains the authority because the editor is not a trust boundary.
- Exactly one scene per table is active. The first scene becomes active, deleting the active scene switches to the first remaining scene, and a dangling `activeSceneId` resolves to an empty display.
- `visibleToPlayers` defaults to `false`. Hidden tokens and vitals behind `showHp: false` are removed by the server for players and the TV, never by CSS.
- A scene file with an older version or a broken one is quarantined and skipped; a file with a newer schema version is never overwritten.
- Portals are GM-only and never reach the display payload, the player allowlist or scene summaries; the target of a portal is always a scene of the same location and never the scene itself.

## Consumers

- The GM's Scenes tab on the table screen ([`src/app/tables/[id]/page.tsx`](../../src/app/tables/[id]/page.tsx)) mounts the editor, inspector and gallery.
- The player's Scenes tab mounts `PlayerSceneView` and reads the allowlist routes, not the GM scene API.
- The gallery card preview and the full-screen viewer use the same canvas and SVG renderer; the viewer has no editing tools.
- The public display builds its scene view through `buildPublicSceneView()` and renders it with `SceneSvg`, so the TV never sees a GM scene record.
- Table export and backup carry scenes as data; the portable-table tests check the scene shape and warnings.

## Gates

- 18 unit files: fourteen `tests/unit/scene/*.test.ts` files (booleans, context menu and its element actions, draft storage, edit and transforms, initiative, lines and tokens, save body, selection, view, render model, audit fixes, v5 portals) and four `tests/unit/parties-scenes*.test.ts` files (schema, runtime version refusal and quarantine, lifecycle and locks, order and active scene) plus `tests/unit/parties-scenes-portals.test.ts` (portal PATCH, cross-file checks, cleanup and compensation).
- `tests/unit/scene/render-model.test.ts` proves the render boundary: geometry and presentation are copied, a missing presentation throws, and the two adapters (record and display view) produce the colour/initials/HP the renderer draws.
- Three visual specs — `tests/visual/scene-editor.spec.ts`, `scene-editor.tablet.spec.ts`, `player-scenes.spec.ts` — with PNG baselines in `tests/visual/__screenshots__` and axe checks on the editor and viewer. The editor scenarios also cover the context menu, long-press touch gestures, polygon/line completion, panel widths at 768/1024/1300/1440 and the Russian menu.
- `npm run systems:check` marks `src/lib/scene/` and `src/components/scene/` as the `scene` system: the engine may depend on the kernel (and storage), the UI may also use the UI kit, and the public entries are `src/lib/scene/index.ts` plus the component folder. The allowlist is empty; the editor view, inspector wrapper, all panels, the menu model/hook and the client layer are inside the default 800-line budget, and the scene service is split into `scenes.ts` (661), `scenes-store.ts` (178) and `scenes-policy.ts` (32). Only the engine's `ops/edit.ts` (1 146) and `scene-canvas.tsx` (909) keep a ratchet ceiling.
- `tests/unit/openapi.test.ts` compares the documented paths and methods with every `src/app/api/**/route.ts`, so a new scene endpoint without a spec fails the unit suite.
- The page is registered in the docs map: `npm run docs:check` gates the map and meta sync, and `tests/unit/docs-integrity.test.ts` gates frontmatter, title parity and internal links.

## Known debt

- The canvas (`scene-canvas.tsx`, 909) and the engine's `ops/edit.ts` (1 146) are above the 800-line default budget and keep a ratchet ceiling; they may only shrink.
- Surface roles remain visual. `polyline` with `door`/`hazard` is solid while other shapes are dashed, `dashSpacing` applies only to the custom `dash` flag, `decor` dash uses the floor colour and boolean operations drop `dash`/`dashSpacing`/`width`; a single role-style decision is still open.
- The player viewer rebuilds a record from the allowlist view and therefore does not draw HP rings or the same PC colour as the TV; the master preview and the player preview also differ in presentation.
- Hidden tokens have no marker on the editor canvas, and `showHp`/`manualVitals`/turn rings are drawn only on the TV. Empty required text fields are rejected by the server rather than before Save; the server's 0.5-step check for primitives/tokens (`Math.round(value * 2)`) is effectively always true, while portal coordinates use an exact `x * 2` integer check.
- Hotkeys are suspended while an inline shape/label editor is open; `overLimits` disables the Save button but not Ctrl+S or autosave. The total-points (600) guard on the client is left to the over-limit warning, while the per-contour limit (64) is enforced.
- Vertex editing for polygon/polyline and group resize are not implemented; chapters, locations and their overview live in the `parties` system (D59).
- Scene client data lives in `scene-client.ts` plus `use-scene-data`/`use-scene-save`/controller, while table panels use the shared `components/tables/data/` layer; the remaining panel hooks still name their own URLs.
- The player's read-only viewer rebuilds a scene record from the allowlist view (`toPlayerSceneRecord`); a viewer that renders the view directly would drop that step.

## Related

- [architecture.md](../architecture.md), [data-storage.md](../data-storage.md), [security.md](../security.md), [parties.md](../parties.md), [api.md](../api.md), [testing.md](../testing.md), [decisions.md](../decisions.md), [systems.md](../systems.md)
- [`scenes.ts`](../../src/lib/parties/scenes.ts), [`scenes-store.ts`](../../src/lib/parties/scenes-store.ts), [`model/index.ts`](../../src/lib/scene/model/index.ts)
- [`scene-svg.tsx`](../../src/components/scene/scene-svg.tsx), [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx), [`palette.ts`](../../src/lib/scene/palette.ts)
