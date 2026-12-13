---
title: "Scene system"
description: "Vector scenes: document model, validation, operations, the single renderer and its consumers"
---

# Scene system

The scene system owns a table's vector map: one JSON document per location, rendered on the GM's canvas, in the gallery preview, in the players' read-only viewer and on the public display. This page describes the current implementation and the intended public entry of the engine.

## Overview

A scene is a vector JSON document, not an image: there is no media pipeline, backups stay predictable and the same tokens work across the three UI themes. A table holds a set of scenes; exactly one of them is active, and that active scene is what the public display shows.

A scene contains a `grid` (columns, rows, `ft` or `m` unit, cell size), primitives, tokens, a `visibleToPlayers` flag, an optional folder and an optional initiative tracker. A primitive is either a shape — `rect`, `ellipse`, `polygon` or `polyline` — with a surface `role` (`floor`, `wall`, `door`, `water`, `hazard`, `decor`) and `opacity`, or a `label` with text. A token is `pc`, `npc` or `enemy`, occupies 1×1, 2×2 or 3×3 cells and carries `visible`, `showHp`, optional manual vitals and an optional link to a character sheet. The scene-level initiative block holds `enabled`, `round`, `turnTokenId` and `entries` of `{ tokenId, value }`.

Schema v2 separates geometry (`kind`) from surface meaning (`role`), so a boolean operation can change a contour without losing what it depicts and a new drawing tool does not require a new role. Schema v1 files are migrated on read.

## Document model

A scene lives in its own file, `parties/<id>/scenes/<sceneId>.json`; the scene index fields `sceneOrder`, `scenesRev` and `activeSceneId` live in `party.json` ([data-storage.md](../data-storage.md)). Each scene carries `v`, `id` (`sc_…`), `rev`, `createdAt` and `updatedAt`.

`SCENE_SCHEMA_VERSION = 2` lives in [`scene-types.ts`](../../src/lib/parties/scene-types.ts); the reader accepts v1 and writes back v2. A file with a newer schema version is left untouched — neither rewritten nor quarantined — while an unparsable file is copied to quarantine and skipped in the list.

`SCENE_LIMITS` ([`scene-limits.ts`](../../src/lib/parties/scene-limits.ts)) bounds the document: 50 scenes per table, 300 primitives, 64 tokens, 64 points per contour and 600 points across the scene, a 4..24 column and row grid (default 24×16 with 1 m cells), 80-character names and labels, opacity 0.05..1, a cell size of 1..100 in the chosen unit and a 1 MiB scene file.

## Current files

The scene engine is 11 modules under `src/lib/parties/` (3 233 lines) plus persistence in [`scenes.ts`](../../src/lib/parties/scenes.ts) (707 lines):

| File | Lines | Responsibility |
| --- | --- | --- |
| `scene-types.ts` | 236 | Document types, tokens, initiative and `SCENE_SCHEMA_VERSION` |
| `scene-limits.ts` | 46 | `SCENE_LIMITS` shared by the server and the editor |
| `scene-validation.ts` | 835 | Parse/normalize, v1 migration, patch, membership and limits |
| `scene-edit.ts` | 1 175 | Pure editor operations on the document |
| `scene-boolean.ts` | 273 | One-shot merge/subtract through `polygon-clipping` |
| `scene-selection.ts` | 208 | Editor selection model and group move |
| `scene-save-body.ts` | 70 | PATCH body and `If-Match` helpers |
| `scene-http.ts` | 269 | Route wrapper: body parsing, `If-Match`, error envelope |
| `scene-groups.ts` | 18 | Folder grouping that keeps one order |
| `scene-errors.ts` | 32 | HTTP status and machine-readable `reason` |
| `scene-view.ts` | 71 | Record to SVG view model for `SceneSvg` |

Persistence writes atomically with a `.bak` copy under the `party:<id>` lock and bumps `scenesRev`. UI orchestration lives in `src/components/parties/`: [`scene-svg.tsx`](../../src/components/parties/scene-svg.tsx) is the only SVG renderer, [`scene-canvas.tsx`](../../src/components/parties/scene-canvas.tsx) the interactive wrapper, [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) (1 275) and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx) (1 283) the editor and its properties panel. Around them sit `scene-toolbar.tsx`, `scene-initiative-panel.tsx`, `scene-create-dialog.tsx`, `scene-conflict-dialog.tsx`, `scene-draft-storage.ts`, `use-scene-save.ts`, `scene-editor-types.ts` and the `scenes-gallery.tsx` / `scene-card.tsx` / `scene-viewer.tsx` / `player-scene-view.tsx` set; palette constants are in [`scene-palette.ts`](../../src/components/parties/scene-palette.ts).

## Public entry

Today the scene API is table-scoped under `/api/parties/{id}/`: `GET`/`POST /scenes`, `GET`/`PATCH`/`DELETE /scenes/{sceneId}`, `PUT /scenes/order`, `PUT /active-scene` and the member-only `GET /scenes/visible` plus `GET /scenes/visible/{sceneId}` ([api.md](../api.md)). The GM routes require the owner-GM; the `visible` pair serves any member and returns only scenes flagged `visibleToPlayers`, with hidden tokens already removed. There is no single module entry yet: consumers import the `scene-*` modules and `scenes.ts` directly.

The target public entry is `src/lib/scene/index.ts`: its intended exports are the document types `SceneDocument` and `SceneRenderModel`, `SCENE_LIMITS`, `normalizeScene()`, `ops` and `toRenderModel(doc)`, with the engine directories `src/lib/scene/{model/,ops/,render-model.ts,limits.ts,validation/}` and the UI in `src/components/scene/`. The engine must not learn about parties, grants or display tokens: authorized data and presentation arrive through parties/display adapters, persistence stays in `parties/scenes.ts` and UI orchestration stays in `parties/scene-editor.tsx` ([systems.md](../systems.md)).

## Render flow

`SceneSvg` is the only renderer. It is a pure component without state or requests, so the editor canvas, the gallery preview and the public display share one drawing path instead of three. Geometry is drawn by `kind`, fill and stroke by `role`; colours come from `SCENE_PALETTE` and are absolute values, because the map is content and must not follow the light or warm UI themes.

`scene-view.ts` converts a stored record into the SVG view model for GM previews and keeps hidden tokens, because the GM sees the scene whole. `toPlayerSceneRecord()` rebuilds a record from the server-filtered allowlist view so the player's read-only viewer can reuse the same canvas. HP parsing, HP tone and token initials are shared helpers from [`display-view.ts`](../../src/lib/display-view.ts), not scene-specific code.

## Invariants

- Every scene write validates the whole merged document before serialising: a patch is applied to the stored record and the result goes through `parseSceneValue()`. Invalid input is `400 invalid_payload`; exceeding a quota is `409 quota_exceeded`.
- Editing is optimistic per scene. The client sends `If-Match` from the last server `rev`; a stale `rev` is `409 rev_mismatch` and the editor asks the person whether to take the server version or keep their own.
- A scene write bumps `scenesRev` but keeps the party `rev` (`keepRevision`, D40 in [decisions.md](../decisions.md)): dragging a token must not break an `If-Match` on renaming the table.
- All scene mutations are owner-GM only. An archived table stays readable but read-only for scene writes (`403 party_archived`).
- Limits are enforced by the same parser on the server and by the editor on the client; the server remains the authority because the editor is not a trust boundary.
- Exactly one scene per table is active. The first scene becomes active, deleting the active scene switches to the first remaining scene, and a dangling `activeSceneId` resolves to an empty display.
- `visibleToPlayers` defaults to `false`. Hidden tokens and vitals behind `showHp: false` are removed by the server for players and the TV, never by CSS.
- A broken scene file is quarantined and skipped; a file with a newer schema version is never overwritten.

## Consumers

- The GM's Scenes tab on the table screen ([`src/app/tables/[id]/page.tsx`](../../src/app/tables/[id]/page.tsx)) mounts the editor, inspector and gallery.
- The player's Scenes tab mounts `PlayerSceneView` and reads the allowlist routes, not the GM scene API.
- The gallery card preview and the full-screen viewer use the same canvas and SVG renderer; the viewer has no editing tools.
- The public display builds its scene view through `buildPublicSceneView()` and renders it with `SceneSvg`, so the TV never sees a GM scene record.
- Table export and backup carry scenes as data; the portable-table tests check the scene shape and warnings.

## Gates

- 13 unit files / 2 073 lines: nine `tests/unit/scene-*` files (booleans, draft storage, edit and transforms, initiative, lines and tokens, save body, selection, view) and four `tests/unit/parties-scenes*` files (schema v2, migration, lifecycle and locks, order and active scene).
- Three visual specs — `tests/visual/scene-editor.spec.ts`, `scene-editor.tablet.spec.ts`, `player-scenes.spec.ts` — with PNG baselines in `tests/visual/__screenshots__` and axe checks on the editor and viewer.
- `npm run systems:check` marks the scene as `enforced` in `scripts/systems/systems.json`: it may depend on kernel and the UI kit only. The legacy `scene → parties`, `scene → characters` and `scene → display-view` imports are recorded in `scripts/systems/allowlist.json` with ceilings and removal deadlines for the render-model refactor.
- `tests/unit/openapi.test.ts` compares the documented paths and methods with every `src/app/api/**/route.ts`, so a new scene endpoint without a spec fails the unit suite.
- The page is registered in the docs map: `npm run docs:check` gates the map and meta sync, and `tests/unit/docs-integrity.test.ts` gates frontmatter, title parity and internal links.

## Known debt

- Two monoliths carry most of the UI: `scene-editor.tsx` (1 275) and `scene-inspector.tsx` (1 283).
- There is no `SceneRenderModel` contract. `SceneSvg` consumes `DisplaySceneView` and pulls HP and colours from the shared `display-view.ts` helpers, so the presentation boundary is implicit.
- Client scene data is spread across the editor: nine direct `fetch` calls in `scene-editor.tsx` rather than one resource hook. The target engine entry needs an adapter before this can shrink.

## Related

- [architecture.md](../architecture.md), [data-storage.md](../data-storage.md), [security.md](../security.md), [parties.md](../parties.md), [api.md](../api.md), [testing.md](../testing.md), [decisions.md](../decisions.md), [systems.md](../systems.md)
- [`scenes.ts`](../../src/lib/parties/scenes.ts), [`scene-types.ts`](../../src/lib/parties/scene-types.ts), [`scene-validation.ts`](../../src/lib/parties/scene-validation.ts), [`scene-edit.ts`](../../src/lib/parties/scene-edit.ts)
- [`scene-svg.tsx`](../../src/components/parties/scene-svg.tsx), [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx), [`scene-palette.ts`](../../src/components/parties/scene-palette.ts)
