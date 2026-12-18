---
title: "Scene system"
description: "Vector scenes: document model, validation, operations, one render model with flat/skew and diorama renderers, and their consumers"
---

# Scene system

The scene system owns a table's vector map: one JSON document per location, rendered on the GM's canvas, in the gallery preview, in the players' read-only viewer and on the public display. This page describes the current implementation and the public entry of the engine.

## Overview

A scene is a vector JSON document, not an image: there is no media pipeline, backups stay predictable and the same tokens work across the three UI themes. A table holds a set of scenes; exactly one of them is active, and that active scene is what the public display shows.

A scene contains a `grid` (columns, rows, `ft` or `m` unit, cell size), primitives, tokens, a `visibleToPlayers` flag, an optional parent (`chapterId` or `locationId`, never both), optional `portals` (manual transitions to other scenes of the same location, only on a location scene; D60) and an optional initiative tracker. Chapters and locations are party storage: a scene placed inside a location is shown on that location's mosaic but still renders as its own document. A primitive is either a shape — `rect`, `ellipse`, `polygon`, `polyline`, a parametric elliptical `arc` or a `path` built from L/C/A contours — with a surface `role` (`floor`, `wall`, `door`, `water`, `hazard`, `decor`) and `opacity`, or a `label` with text. Shape and label primitives may carry an optional `groupId` (`grp_…`) linking them into a flat group; tokens never belong to a group (D70). A token is `pc`, `npc` or `enemy`, occupies 1×1, 2×2 or 3×3 cells and carries `visible`, `showHp`, optional manual vitals and an optional link to a character sheet. The scene-level initiative block holds `enabled`, `round`, `turnTokenId` and `entries` of `{ tokenId, value }`.

Schema v7 keeps the separation of geometry (`kind`) from surface meaning (`role`), the parent instead of the old `folder` string, `portals?: ScenePortal[]` (D60), optional `groupId` on shapes/labels (D70), and adds the `arc` kind (`cx`, `cy`, `rx`, `ry`, `start`/`end` in degrees, `closed`, optional open `width`) and the v7 `path`: `{ fillRule: 'evenodd', contours: [{ closed, start, segments: L|C|A[] }], width? }`. A closed contour fills (and acts as a hole/part by evenodd), an open contour is stroked; `C` segments are cubic Béziers, `A` segments are SVG-like elliptical arcs (the segment `rotation` is the ellipse axis angle, not a primitive rotation). `arc` and v7 `path` geometry is exact (off-grid) and stays inside the grid at its endpoints (plus the full ellipse of an `arc`/`A` segment); the other shapes, labels, tokens and portals keep the 0.5 grid. A portal is a separate GM-only object, not a surface: it is rendered in the editor and the GM run screen and never enters the display payload or the player allowlist (D60). Strict writes and PATCH require v7 (the v6 `path` form `points`/`closed` and an explicit `v: 6` are rejected); reading with `normalizeSceneRecord` upgrades v6 through `upgradeSceneV6` (`path` anchors become one C-contour) and v5 through `upgradeSceneV5` (v5→v6→v7), and the offline `data:upgrade` converts v1–v6 (frozen v1 converter, `folder` → chapter, v4 → v5 without portals, v5 → v6→v7, v6 → v7 with `path` anchors → C-contours; D52/D53/D59/D60/D70/D74a).

## Document model

A scene lives in its own file, `parties/<id>/scenes/<sceneId>.json`; the scene index fields `sceneOrder`, `scenesRev` and `activeSceneId` live in `party.json` ([data-storage.md](../data-storage.md)). Each scene carries `v`, `id` (`sc_…`), `rev`, `createdAt` and `updatedAt`.

`SCENE_SCHEMA_VERSION = 7` lives in [`model/index.ts`](../../src/lib/scene/model/index.ts); strict parsing and PATCH require v7, while the disk/import reader upgrades v6 via `upgradeSceneV6` and v5 via `upgradeSceneV5` (v5→v6→v7). A file with an older version that cannot be upgraded (v1–v4), or a file that cannot be parsed, is copied to quarantine and skipped in the list; a file with a newer schema version (v8+) is left untouched — neither rewritten nor quarantined. Startup preflight checks scenes before any read and stops the server on a below-baseline scene, so an old file is normally reported rather than quarantined; only the offline `data:upgrade` converts v1–v6, and `folder` becomes a chapter ([data-storage.md](../data-storage.md#data-baseline-and-the-offline-upgrade)).

`SCENE_LIMITS` ([`limits.ts`](../../src/lib/scene/limits.ts)) bounds the document: 200 scenes per table, 300 primitives, 64 tokens, 20 portals per scene, 64 points per polygon/polyline, 256 segments and 32 contours per `path`, and 600 points across the scene (`arc` = 1; v7 `path` = anchors + 2×A segments, `C` control points are not counted), a 4..24 column and row grid (default 24×16 with 1 m cells), 80-character names and labels, opacity 0.05..1, a cell size of 1..100 in the chosen unit and a 1 MiB scene file; group ids are `grp_` + 10 Crockford characters. The same table carries the layout limits: 50 chapters, 30 locations and 20 scenes per location; the location model and validation live in `src/lib/parties/layout.ts` (D59).

## Current files

The scene engine is a system under `src/lib/scene/` (about 19 300 lines) with a single public entry, plus persistence in [`scenes.ts`](../../src/lib/parties/scenes.ts) (755 lines):

| File | Lines | Responsibility |
| --- | --- | --- |
| [`model/index.ts`](../../src/lib/scene/model/index.ts) | 360 | Document types, tokens, portals, initiative, parent, `arc`, v7 `path` contours L/C/A/`fillRule`, `groupId` and `SCENE_SCHEMA_VERSION` |
| [`limits.ts`](../../src/lib/scene/limits.ts) | 141 | `SCENE_LIMITS` and the point-budget helpers shared by the server, the editor and `data:upgrade` |
| [`validation/index.ts`](../../src/lib/scene/validation/index.ts) | 800 | Parse/normalize of the current schema, parent XOR, patch, membership and limits |
| [`validation/curves.ts`](../../src/lib/scene/validation/curves.ts), [`path.ts`](../../src/lib/scene/validation/path.ts), [`points.ts`](../../src/lib/scene/validation/points.ts), [`tokens.ts`](../../src/lib/scene/validation/tokens.ts) | 284/149/56/135 | `arc`/v7 `path` segment rules, contour points and groupId, token vitals and linked-PC uniqueness |
| [`validation/snap.ts`](../../src/lib/scene/validation/snap.ts) | 205 | 0.5-grid checks, ellipse bounding-box rule and legacy-value allowance |
| [`validation/fields.ts`](../../src/lib/scene/validation/fields.ts) | 45 | Shared payload error, `isRecord`, trimmed text and date helpers |
| [`validation/portals.ts`](../../src/lib/scene/validation/portals.ts) | 104 | Local portal shape, coordinates, labels and the 20-portal limit |
| [`ops/edit.ts`](../../src/lib/scene/ops/edit.ts) | 1 156 | Pure editor operations on the document (`tokensAtPoint` top-first; arc/`path` bounds/hit/translate via `ops/curve-edit.ts`) |
| [`ops/curve-edit.ts`](../../src/lib/scene/ops/curve-edit.ts) | 476 | Exact bounds (arc extrema, path via curve core), hit-test, translate, clamp/fit for `arc` and v7 `path` |
| [`path-geometry.ts`](../../src/lib/scene/path-geometry.ts) | 246 | v7 `path` contours: sampling, SVG `d` and hit-test through the curve core; `catmullRomBeziers` stays as the v6→v7 migration formula |
| [`ops/group.ts`](../../src/lib/scene/ops/group.ts), [`ops/group-membership.ts`](../../src/lib/scene/ops/group-membership.ts) | 139/49 | Group/ungroup, group-aware selection expansion/resolution and singleton cleanup |
| [`ops/curve/`](../../src/lib/scene/ops/curve/) | 5 644 (16 files) | Reusable L/A/C core: world segments, analytic L×L/L×A/L×C and numeric A×A/A×C/C×C intersections, type-preserving splits, adaptive flatten and length inverse, analytic point-in-region and Green areas, boundary classification (`splitOperandSet` for N operands), loop assembly/nesting, `booleanCurved`, `splitRegionByLine`, adapters, SVG `d`, tolerances and migration helpers |
| [`ops/knife.ts`](../../src/lib/scene/ops/knife.ts), [`knife-curves.ts`](../../src/lib/scene/ops/knife-curves.ts), [`knife-fills.ts`](../../src/lib/scene/ops/knife-fills.ts), [`knife-walls.ts`](../../src/lib/scene/ops/knife-walls.ts), [`knife-ellipse.ts`](../../src/lib/scene/ops/knife-ellipse.ts), [`knife-contours.ts`](../../src/lib/scene/ops/knife-contours.ts) | 596/766/767/772/173/509 | Split and Window on the curve core: exact arcs/contours for ellipse/arc/path walls, open-wall cuts, fill splitting and Window strip subtraction, targeting and failure cancellation |
| [`ops/polygon-geometry.ts`](../../src/lib/scene/ops/polygon-geometry.ts) | 144 | Flattening/clipping/normalisation helpers for the old knife (rect/ellipse 32-gon/polygon, `snap`, `simplify`) and `isClosedPrimitive`; `polygon-clipping` is used only by the knife now |
| [`ops/grid.ts`](../../src/lib/scene/ops/grid.ts) | 51 | Grid arithmetic: snapped shifts and duplicate clamping |
| [`ops/duplicate.ts`](../../src/lib/scene/ops/duplicate.ts) | 147 | Duplicate/paste copies kept inside the grid |
| [`ops/boolean.ts`](../../src/lib/scene/ops/boolean.ts) | 272 | One-shot merge/subtract over the scene: rich `booleanOperation` (`invalid_operands`/`degenerate`/`numeric`/`limit`) + `mergePrimitives`/`subtractPrimitives`/`subtractFromPrimitives` wrappers; style/z-order/groups/budget/candidate validation; every operand goes through the exact CSG |
| [`ops/csg/`](../../src/lib/scene/ops/csg/) | 1 907 (6 files) | Exact CSG over the curve core: N-operand `booleanComponents` (evenodd operands, predicate, split at all nodes, boundary classification, loops/nesting, result validation, pinch-tangent rule), strict mapping to `polygon`/`arc`/`ellipse`/`path` (exact cubic merge by inverse de Casteljau, canonical loop start, limits, label on the largest, no snap/simplify), shared types and tolerances |
| [`ops/selection.ts`](../../src/lib/scene/ops/selection.ts) | 348 | Selection model, marquee helpers, group-aware union/subtract and move |
| [`save-body.ts`](../../src/lib/scene/save-body.ts) | 76 | PATCH body (including `portals`) and `If-Match` helpers |
| [`errors.ts`](../../src/lib/scene/errors.ts) | 35 | HTTP status and machine-readable `reason` |
| [`render-model.ts`](../../src/lib/scene/render-model.ts) | 281 | `SceneRenderModel`, `toRenderModel(doc, presentation)` and the adapters — the render boundary |
| [`surface-style.ts`](../../src/lib/scene/surface-style.ts) | 284 | One role style for flat and diorama: fill/stroke/width/dash and legend swatches, `pathSurfaceLayers` for mixed open/closed contours |
| [`diorama.ts`](../../src/lib/scene/diorama.ts), [`diorama-curves.ts`](../../src/lib/scene/diorama-curves.ts) | 800/42 | Isometric projection, wall extrusion of every wall shape (polyline/rect/ellipse/polygon/arc/path), standees, label layout/leaders and viewBox bounds for the TV |
| [`occlusion.ts`](../../src/lib/scene/occlusion.ts) | 720 | Screen-space overlap ratios, auto cutaway/ghost/focus/dim sets, aura targets, flat token order and label declarations (D68/D69) |
| [`occlusion-labels.ts`](../../src/lib/scene/occlusion-labels.ts) | 220 | Collision-aware label placement with vertical shifts and leader lines |
| [`skew.ts`](../../src/lib/scene/skew.ts) | 35 | The 30° skew matrix and its viewBox for the flat TV view |
| [`defaults.ts`](../../src/lib/scene/defaults.ts) | 24 | Default grid and background |
| [`palette.ts`](../../src/lib/scene/palette.ts) | 47 | Scene colours shared by the renderers and the editor |
| [`index.ts`](../../src/lib/scene/index.ts) | 37 | The only public entry of the system (model, validation, ops, curve core, render-model, surface-style) |

Persistence and HTTP stay with the data owner: [`scenes.ts`](../../src/lib/parties/scenes.ts)
(694) writes files under the `party:<id>` lock, and
[`scene-http.ts`](../../src/lib/parties/scene-http.ts) (332) is the route wrapper
that parses the body and the `If-Match` header. The SVG view adapter
[`scene-view.ts`](../../src/lib/parties/scene-view.ts) also lives in parties, next
to the `DisplaySceneView` it builds from a record.

The renderers, the editor panels and the editor controller are the `scene`
system's UI in `src/components/scene/`: `scene-svg` (693, flat/skew renderer with `arc`/`path` L/C/A), `diorama-svg` (790, TV isometric renderer with aura mask and arc/path walls), `scene-token-layer` (295,
token glyph/ghost shared by flat), `scene-toolbar` (727, sections + contextual row with Curve/Knife/Group, hand zoom presets, knife modes), `scene-canvas` (911), `scene-viewer` (235, pan after zoom), `use-scene-contour-tool` (185, polygon/line/curve anchors) and `scene-context-menu` (group/ungroup actions),
the extracted `scene-canvas-overlays` (inline label/shape editors and the
polygon/line hint with Done), `scene-context-menu` plus its model and
`use-scene-context-menu` hook (pointer, long-press and keyboard triggers),
`scene-viewer`, `scene-toolbar`, `scene-editor-types`,
`scene-draft-storage`, `use-scene-save`, `use-scene-data` (list, roster), `use-scene-shortcuts` (hotkeys) and `properties/` (`fields`,
`properties-panel`, `token-panel`, `scene-panel`, `turns-panel`). The table
keeps only thin adapters: the
[`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view (740
lines — library, location overview, overlay and dialogs over
`use-scene-editor`), the library/overview components and `scene-card` in
`components/parties` (D59), `DisplayLinkBox` and the
[`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
panel switcher (111 lines). The controller is
[`use-scene-editor.ts`](../../src/components/scene/use-scene-editor.ts) (796)
and every panel is below the 800-line default budget.

Persistence writes atomically with a `.bak` copy under the `party:<id>` lock and bumps `scenesRev`. Portals are cross-file links, so the service checks them beyond the scene parser: a PATCH with `portals` verifies that the source is in a location, the target exists, is not the scene and is in the same location, answering `409 layout_conflict` with `code` (`portal_on_non_location`, `portal_target_self`, `portal_target_unknown`, `portal_target_mismatch`); a corrupted stored layout fails closed with `409 broken_reference` in `getPartyLayout`/`listPartyScenes`. `placeScene` leaving a location removes the moved scene's portals and incoming portals from its old neighbours, `deletePartyScene` removes incoming portals, `deleteLocation` removes portals from all detached scenes, and every such multi-file change is compensated on failure; `updateLocation applyToScenes` preserves portals. `POST /scenes` never creates portals. The renderers live in `src/components/scene/`: [`scene-svg.tsx`](../../src/components/scene/scene-svg.tsx) draws the flat map (and the TV's skew view under `SKEW_MATRIX`), [`diorama-svg.tsx`](../../src/components/scene/diorama-svg.tsx) draws the TV isometric view, and both consume the same `SceneRenderModel`; [`scene-canvas.tsx`](../../src/components/scene/scene-canvas.tsx) is the interactive wrapper, palette constants are in [`src/lib/scene/palette.ts`](../../src/lib/scene/palette.ts). The table keeps the panel switcher, the gallery (`scenes-gallery.tsx` / `scene-card.tsx`), the dialogs and `player-scene-view.tsx`.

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

There is one render model and two renderers. `SceneSvg` draws the flat map (and the TV's skew view) for the editor canvas, gallery preview, player viewer, GM run screen and the flat/skew TV modes; `DioramaSvg` draws the TV isometric view. Both are pure, memoized components without state or requests, and both consume `SceneRenderModel` from [`render-model.ts`](../../src/lib/scene/render-model.ts): geometry plus a per-token `presentation` (colour, initials, prepared HP ring). They do not know `DisplaySceneView`, `memberId`, vitals or the avatar. Geometry is drawn by `kind`, fill and stroke by `role`; colours come from `SCENE_PALETTE` and are absolute values, because the map is content and must not follow the light or warm UI themes.

The engine owns both adapters: `toRenderModelFromRecord()` takes a stored record and the member-colour map, and `toRenderModelFromDisplayScene()` takes the structurally typed server allowlist view (colour, vitals and `showHp`) and computes the HP ring through the kernel `vitals.ts` helpers. HP is prepared and drawn only when the token's `showHp` is true; a zero or invalid ratio renders the track without an arc. The record adapter computes HP for unlinked tokens with `manualVitals` (the same data the display payload uses); a token linked to a sheet (`characterId`) gets HP only from the TV/player allowlist, not from the record. The player's read-only viewer passes the allowlist render model to the same canvas, so PC colour and HP rings match the TV; `toPlayerSceneRecord()` carries only the scene fields. The GM preview uses the record adapter with roster `memberColors` from a context (`scene-member-colors.tsx`) and therefore shows the same PC colours, manual HP and hidden-token markers as the editor; the player preview keeps the allowlist adapter and refreshes when the summary `updatedAt` changes. Flat and diorama fit labels into their frame with the shared conservative `estimateLabelWidth()`; flat clamps token/zone label anchors and flips bottom-row token labels above the token, while the diorama widens its `viewBox` only when a label would overflow. Labels are HTML-escaped by React, and each `SceneSvg` derives its grid-pattern id with `useId`.

Surface style (`surfaceStyle`) is shared by both renderers: `door`/`hazard` are dashed everywhere, including `polyline`; `wall` is solid unless the user set `dash`; `decor` dashes use the `decor` colour. In the diorama every `wall` primitive — `polyline`, `rect`, `ellipse`, `polygon`, `arc` or `path` — is an extruded wall one cell high: polylines and open arc/path contours follow the open path, closed shapes follow closed contours, polygon `holes` and closed path contours are walls too, an ellipse uses 48 segments, cubic contours are sampled adaptively (0.01 cell), thickness is `width` where the shape has it (polylines, open arcs, paths) and 0.24 otherwise, and `dash` is ignored on the extruded wall (D67/D74a). `door`/`water`/`hazard`/`decor` stay flat with their role dash. Flat and diorama labels for walls/doors are both rendered. The TV legend shows all six roles.

Token visibility follows the Fallout-style rules of D68. The model (`src/lib/scene/occlusion.ts`) measures, in screen space, how much of a token card is covered by objects drawn later (diorama wall faces/token cards via polygon clipping; flat footprint squares). Diorama `tactical` (default) cuts away walls covering ≥0.12 of a card (opacity ×0.3), ghosts the covered token above the geometry (opacity ×0.38, base/card/initials/HP/turn, never a second `data-token-id`), and ghosts a token covered ≥0.12 by another token. A focused token (selected or hovered) is drawn once on top, overlapping front tokens dim to ×0.55, and instead of cutting its walls to ×0.12 a radial-gradient SVG mask (D69) fades the walls in front of it around the token (radius 2.4 cells; centre hidden, edge solid). On the TV the current-turn token is the focus only in tactical, so cinematic stays solid. `cinematic` disables the automatic cutaway/ghost/dim and keeps only focus behaviour, so a TV with no focus stays solid. Flat/skew sort tokens by footprint base, raise focused tokens, dim overlapping front tokens and ghost overlapped back tokens in tactical. Labels always stay visible: flat token labels live in a top layer, and colliding labels (diorama and flat) shift vertically with leader lines (`data-label-moved`, `*-label-leader`). Ghosts use `data-ghost-token-id`/`*-ghost*` test ids; hidden markers, HP/turn rings and selection remain on the real token. The device-local mode `dcs-diorama-occlusion` (default `tactical`) is toggled on the TV (`display-occlusion-toggle`) and in GM-RUN (`gm-run-occlusion-toggle`), read by the editor and the player viewer, and never sent to the API. The threshold/coefficient table is `OCCLUSION` in `occlusion.ts`; the presentation is pure and memoized with the renderers.

Callers should not rely on a renderer to hide `visible:false` tokens: the display and player payloads are filtered server-side, the diorama additionally skips hidden tokens in both its DOM and its `viewBox`, and the flat renderer intentionally draws them for the GM's editor, GM preview and run screen — with a dashed ring and slash (`token-hidden-marker`) so the GM can tell them apart.

## Editor interactions

The full-screen editor keeps geometry authoring on the canvas and exposes
quick object actions through a context menu. The toolbar is split into
interaction / shapes / token / history / zoom sections, and the second row is
contextual: selection actions (select all, invert, clear, delete, group/ungroup
later) for Select/Marquee, fit/100% for Hand, surface roles for shapes, text
size/opacity for labels, kind (player/NPC/enemy) and size for tokens. A
separate **Marquee** tool drags a frame over objects (Shift adds, Alt subtracts);
the marquee starts at the raw pointer (no grid snap), in Select it still works
on empty canvas. A linked PC token is unique per character sheet on writes
(disk reads stay lenient for legacy duplicates); the editor may create
unlinked PC tokens and the link picker hides occupied sheets. Boolean actions in
the properties panel show Merge/Subtract previews and an explicit Subtract base
(`subtractFromPrimitives`); the old scene-order helper keeps its behaviour.
Merge/Subtract are one-shot (D42) and exact (D74b): `ops/boolean` runs every
closed operand (rect, ellipse, `arc`, polygon with holes, closed `path` with
L/A/C, closed wall) as N operands through the L/A/C core (`ops/csg`). Arcs,
ellipses and cubics keep their type instead of the old 32-gon or flattened
polyline; the result is one primitive per component (`polygon` on the 0.5 grid,
`ellipse`, `arc`, or a `path` with L/A/C contours and even-odd holes), with the
label on the largest part, parts sorted by area, cubic pieces of one source
merged back exactly when possible (inverse de Casteljau, no refit), and a result
that exceeds the v7 limits or fails strict validation is refused and leaves the
scene unchanged (`booleanOperation` reasons; wrappers return `null`). Neither
snapping nor simplification is used for the exact result. The editor applies
and previews Merge/Subtract through the rich API: a failure shows a
reason-specific destructive toast (invalid operands, geometric failure, or the
scene limits) and leaves the scene and selection untouched, while a successful
result is saved and selected through `createdIds`. Previews use the same API
and crop to the exact result bounds; the panel computes merge and subtract once
per change of scene, closed selection or base and passes both results to the
previews (an empty Subtract keeps its button disabled). Hovering a token focuses it (it rises above overlapping tokens, walls cut away and overlapping front tokens dim); clicking a stack of overlapping tokens cycles through them (`tokensAtPoint`, Alt+click selects the next); the selected token is the persistent focus. The same focus/cycle behaviour is used by the GM run canvas; the TV has no hover, so it relies on the tactical auto-cutaway/ghost only. Right-click, a long press (500 ms;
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
- Geometry is validated on the 0.5 grid: rect/token/label/point coordinates and sizes must snap, and an ellipse is checked by its bounding-box corners (`cx ± rx`, `cy ± ry`) so the quarter `cx`/`cy`/`rx`/`ry` of a half-cell drag stay valid. A file with legacy off-grid coordinates is still read and preserved, and a PATCH may keep unchanged legacy values (`tokens`-only saves work); any new off-grid value is `400 invalid_payload`. The conflict rules for portals and layout stay exact.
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
- The gallery card preview and the full-screen viewer use the same canvas and flat renderer; the viewer has no editing tools. The GM preview and the player's viewer use the same render model but different adapters: the GM preview renders the scene record with roster colours (hidden markers and manual HP included), the player preview/viewer render the allowlist model (PC colour and HP; the player preview refreshes on `updatedAt`).
- The public display builds its scene view through `buildPublicSceneView()` and renders it with `SceneSvg` (flat or skew) or `DioramaSvg` (isometric), so the TV never sees a GM scene record.
- Table export and backup carry scenes as data; the portable-table tests check the scene shape and warnings.

## Gates

- The scene kernel unit files under `tests/unit/scene/` (158 files) cover the L/A/C curve core and its corpus, strict v7 validation and v6/v5 migration, booleans (holes, dash and exact L/A/C results), the context menu and its element actions, draft storage, edit and transforms, initiative, lines and tokens, save body, selection, view, render model, audit fixes, v5 portals, the 0.5 grid and legacy read/PATCH tolerance, label/grid clamping, op robustness, the flat and diorama renderers, the shared surface style, the hidden-token marker, the viewer/player presentation, the editor controller (undo, save, drafts, load races, shortcuts, validation), the GM/player preview adapters, all-shape diorama walls, per-scene camera storage, the Fallout-style visibility model/renderers and aura (`occlusion-*`), the marquee tool/selection helpers, the contextual toolbar, PC-link uniqueness and boolean base/previews (`scene-marquee`, `scene-toolbar`, `scene-pc-link-rule`, `scene-boolean-base`), v7 suites (`scene-v7-*`, `scene-v6-validation`, `scene-v5-validation`, `curve-*`, `scene-path-*`, `scene-curve-*`, `scene-group`, `scene-knife*`, `scene-boolean-*`, `diorama-path`, `diorama-curves`, `surface-style-curves`, `scene-editor-canvas-{curve,knife,groups}`), exact CSG suites (`scene-csg-core*`, `scene-csg-mapping*`, `scene-csg-corpus*`, `scene-csg-cubic*`, `scene-csg-oracle*`, `scene-csg-degenerate`, `scene-csg-fuzz-extended`, `scene-csg-perf`, `scene-csg-loop-start`, `scene-boolean-cubic`, `scene-boolean-feedback` — analytic areas, strict arcs and cubics, N operands, mapping, canonical starts, cubic merge, limits, Paper.js oracle cross-checks, the degeneration matrix, deterministic fuzz, 2/5/10-figure measurements, reason-toast mapping and preview memoization), the permanent Sunken arena and Twilight wharf fixtures (`scene-arena-fixture`, `scene-occlusion-fixture`). `tests/unit/parties/*` (23 files, including `location-canvas`, `location-map-*`, `layout-canvas`, `location-viewer`, `party-v4-record`) and `tests/unit/parties-scenes*.test.ts` cover schema and limits, party v4 and the location canvas, runtime version refusal and quarantine, lifecycle and locks, order and active scene, portals (PATCH, cross-file checks, cleanup and compensation), legacy geometry in the service and rollback of scene writes on a party write failure.
- `tests/unit/scene/render-model.test.ts` proves the render boundary: geometry and presentation are copied, a missing presentation throws, and the two adapters (record and display view) produce the colour/initials/HP the renderer draws.
- Scene visual specs — `tests/visual/scene-editor.spec.ts`, `scene-editor.tablet.spec.ts`, `scene-curves.spec.ts`, `scene-curves.tablet.spec.ts`, `scene-csg.spec.ts`, `scene-csg.tablet.spec.ts`, `player-scenes.spec.ts`, `scene-save.spec.ts`, `scene-arena.spec.ts` and the scene parts of `locations*.spec.ts` — with PNG baselines in `tests/visual/__screenshots__` and axe checks on the editor and viewer. The editor scenarios also cover the context menu, long-press touch gestures, polygon/line completion, panel widths at 768/1024/1300/1440 and the Russian menu; `scene-curves` shows v7 arcs, Window walls and cubic paths, while `scene-csg` runs the exact Boolean scenario: select a rectangle, an ellipse and a circle, check both previews, apply Subtract and see one `path` with an arc cut and a round hole; the tablet frame checks the 340 px panel, and the phone opens the same result in the read-only viewer without Boolean controls; `scene-arena` covers a permanent dense 24×24 arena (all roles, primitive kinds and token sizes, hidden/showHp:false tokens, manual HP, initiative) in the TV diorama/flat/skew, GM gallery and editor.
- `npm run systems:check` marks `src/lib/scene/` and `src/components/scene/` as the `scene` system: the engine may depend on the kernel (and storage), the UI may also use the UI kit, and the public entries are `src/lib/scene/index.ts` plus the component folder. The allowlist is empty; the editor view, inspector wrapper, all panels, the menu model/hook and the client layer are inside the default 800-line budget, and the scene service is split into `scenes.ts` (694), `scenes-store.ts` (178) and `scenes-policy.ts` (32). Only the engine's `ops/edit.ts` (1 148, ceiling 1 176) and `scene-canvas.tsx` (911, ceiling 911) keep a ratchet ceiling.
- `tests/unit/openapi.test.ts` compares the documented paths and methods with every `src/app/api/**/route.ts`, so a new scene endpoint without a spec fails the unit suite.
- The page is registered in the docs map: `npm run docs:check` gates the map and meta sync, and `tests/unit/docs-integrity.test.ts` gates frontmatter, title parity and internal links.

## Known debt

- The canvas (`scene-canvas.tsx`, 911 at its 911 ceiling) and the engine's `ops/edit.ts` (1 156) are above the 800-line default budget and keep a ratchet ceiling; they may only shrink (further canvas work must move to a new module).
- Surface roles remain visual. `surfaceStyle` defines `door`/`hazard` dash, wall dash and the `decor` colour for both renderers; all `wall` forms are extruded in the diorama (D67), where `dash` is ignored and non-polyline walls use a fixed 0.24 thickness, and `SCENE_PALETTE.wall`/`door` remain unused. `dashSpacing` still applies only to the custom `dash` flag. Boolean operations keep `holes`, `dash` and `dashSpacing`. A wall ellipse costs 48 prisms plus 48 cubes and semi-transparent walls stack alpha at joints; long polygon/rect sides are single prisms whose depth is the midpoint, so a token near a long side can sort on the wrong side.
- The GM preview now uses the record adapter with roster colours and matches the editor for PC colour, manual HP and hidden markers; linked-sheet HP is still absent there (vitals live only in the TV/player allowlist payload, not in the scene record). The player preview uses the allowlist model and refreshes on `updatedAt`; the player viewer still materializes a minimal `SceneRecord` for canvas metrics and passes the allowlist render model separately.
- The flat renderer marks hidden tokens (dashed ring + slash) and draws manual HP for unlinked tokens in the editor, GM preview and GM run screen; linked-sheet HP and turn rings remain TV/player-only. Empty required text, over-limit scenes and structurally invalid drafts are blocked before PATCH with a localized error; the fields themselves are not marked until Save is attempted. Legacy scenes with off-grid coordinates stay readable, and PATCH may preserve unchanged legacy values, but any new off-grid value is rejected; portable import snaps old off-grid geometry before PATCH, while `data:upgrade` still uses a frozen lenient check and does not guarantee a 0.5-grid result.
- Knife (D74a) works on the L/A/C core: Split cuts a filled circle/ellipse into two closed `arc` halves (a round wall into two open `arc` pieces), `arc`/`path` walls into open `arc`/`path` pieces and path fills into `path` parts/holes with `A`/`C` preserved (cubics via de Casteljau, arcs by angle); old rect/polygon/polyline still split as in D73. Window cuts an opening of 1–3 cells on walls (exact arc angle or arc length along cubics) and subtracts a strip of the opening width along the drag on fills (straight fills via `polygon-clipping`, ellipse/closed arc/L-A paths with strict arcs, cubic fills temporarily as a flattened `path` L — D13); a non-wall arc/door fill is not a Window target (`wall`/`door` rules), an untouched contour stays closed, and a geometric failure cancels the whole operation with a toast and no partial write.
- The Hand tool offers 25/50/100/150/200% scale presets (`zoomTo`; `SCENE_ZOOM_MIN` is 0.25), Fit stays in the zoom section; the read-only `SceneViewer` pans by dragging after zoom (`SceneCanvas.panOnDrag`, `data-pan`/`data-zoom`). The scene editor’s Scene tab no longer carries the duplicate `DisplayLinkBox` (it stays in the Scenes library).
- Groups are flat (no nesting) and resize/rotate of groups, paths and arcs is not implemented (an affine `matrix` is D74c/v8); tokens cannot join groups. A legacy v5 draft in `sessionStorage` is not auto-upgraded (D70); `groupId` may be present in the display payload spread but is ignored by renderers. Arc anchors no longer snap to 0.5; Boolean is exact for straight, arc and cubic operands (D74b). `polygon-clipping` remains in `polygon-geometry` only for the knife (straight Window fills and old rect/polygon cuts); Window on cubic fills still temporarily flattens them into a `path` L (D13). The result has no snapping or simplification; `polygon`/`ellipse` are only produced on the 0.5 grid (off-grid straight shapes and rotated/off-grid ellipses stay `path`), exact cubic merge only joins adjacent de Casteljau halves of one source (pieces separated by other segments stay split, so dense cubic scenes can hit the 256-segment limit), and boundary touches are accepted as `pinch` within `CSG_EPS.tangent = 1e-4` rad. `primitiveMoveBounds` for `arc`/`A` covers the full ellipse so strict validation stays satisfied. Diorama cubic walls are sampled adaptively (0.01 cell), which yields more wall faces than the old 8-per-segment sampling.
- Boolean tests cross-check non-degenerate L/A/C results against Paper.js 0.17.0 (MIT) as an independent oracle: it is a devDependency imported only by `tests/support/csg-oracle.ts` (an SVG-`d` reconstruction at `1e6` scale, then Paper `unite`/`subtract`), never by `src/`, the bundle or the release; `THIRD-PARTY-NOTICES.md` lists it as development. The oracle is auxiliary: analytic and S0 expectations stay primary, tangencies/coincidences/self-intersections are excluded from the cross-check and covered by the degeneration matrix instead, and tolerances (`1e-2 + 1e-3·S` area for L/A, `5e-3 + 3e-4·S` for C, `2e-3` bbox) absorb Paper's cubic arc approximation. The `numeric` failure has no strict-valid reproduction; it is a guarded branch covered by injections (`booleanComponents('bogus')`, NaN loops, malformed raw operands). The canonical loop start is part of the contract even for a single closed cubic loop split in mapping.
- Linked-PC uniqueness is enforced on writes (PATCH/import); a legacy scene with two linked PC tokens of one sheet stays readable but any PATCH is blocked until the duplicate is fixed or unlinked; `duplicateTokens` drops the link on the copy. Boolean previews show only the newly produced result polygons, cropped to their bounding box with a 0.6-cell margin (no tokens or untouched shapes; operands are not drawn); an empty result (no new polygons) disables Subtract. Legacy-value allowance is collected per field value, not per primitive id: a new value that happens to equal an existing legacy value anywhere in the scene passes. Bounds and finiteness are still enforced; this is a contract edge rather than a security gap.
- Visibility (D68/D69) is a heuristic presentation, not a z-buffer: overlap uses screen-space polygons in painter order with thresholds (`OCCLUSION`), long wall prisms sort by their midpoint, and a wall/token pair whose centres are close can be classified conservatively. Ghosts duplicate the standee (with separate test ids), cutaway lowers opacity, the focus aura is an SVG mask tied to the scene id (one DioramaSvg per scene per frame; two copies of the same scene would share mask ids), and labels declutter only vertically (a very dense map can still exhaust the 64 search steps); long labels on tiny grids may still overflow in the flat renderer. `dioramaViewBox` re-projects objects and labels that the component already builds. The target-TV manual check (3 m, 30 poll cycles) remains with the owner.
- The canvas keeps vertex editing for polygon/polyline and group resize/rotate unimplemented; chapters, locations and their overview live in the `parties` system (D59).
- Scene client data lives in `scene-client.ts` plus `use-scene-data`/`use-scene-save`/controller, while table panels use the shared `components/tables/data/` layer. The editor persists each scene's pan/zoom in `localStorage` (`dcs:scene-view:<partyId>:<sceneId>`; validated on read and clamped after the canvas measures, D67); there is no live cross-tab sync (another tab picks the camera up on load/switch), and the read-only viewer keeps its own camera. The player viewer still materializes a minimal `SceneRecord` for canvas metrics and passes the allowlist render model separately.
- `showActive` writes the active scene optimistically without serializing concurrent requests; `waitForSaveToSettle` waits for a PATCH without a timeout. Both are low-probability UI edges, not data-integrity paths.
- `docs/system/scene.md` and the ADR should stay in sync with new roles/primitives; a `data:upgrade` pass still uses a frozen lenient geometry check, so it does not guarantee a 0.5-grid result.

## Related

- [architecture.md](../architecture.md), [data-storage.md](../data-storage.md), [security.md](../security.md), [parties.md](../parties.md), [api.md](../api.md), [testing.md](../testing.md), [decisions.md](../decisions.md), [systems.md](../systems.md)
- [`scenes.ts`](../../src/lib/parties/scenes.ts), [`scenes-store.ts`](../../src/lib/parties/scenes-store.ts), [`model/index.ts`](../../src/lib/scene/model/index.ts)
- [`scene-svg.tsx`](../../src/components/scene/scene-svg.tsx), [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx), [`palette.ts`](../../src/lib/scene/palette.ts)
