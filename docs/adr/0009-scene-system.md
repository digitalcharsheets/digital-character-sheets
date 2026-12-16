---
title: "ADR 0009: the scene engine as a system with one render model and two renderers"
description: "ADR: the scene engine with pure layers, one render model and two renderers; persistence stays with the table"
---

# ADR 0009: the scene engine as a system with one render model and two renderers

- **Status:** accepted, amended 2026-12-16 (DIORAMA D61; TV views and GM push D62)
- **Date:** 2026-12-13
- **Deciders:** project owner, implementation
- **Supersedes:** none (implements [ADR 0008](0008-systems-boundaries.md) for the scene)

## Context

Vector scenes started as a feature inside the table: the document, validation,
edit operations, the SVG renderer, the editor UI and the public screen were one
pile of files in `src/lib/parties` and `src/components/parties`. That made the
renderer know about the table, the display view and the avatar; the editor
(`scene-editor.tsx`) grew to 1 275 lines; and a change to a scene shape or to
the display allowlist crossed every layer at once.

Two consumers already needed the same drawing but saw different data: the
table editor/gallery has a stored `SceneRecord` plus member colours, while the
public screen and the player's read-only viewer have a server-filled allowlist
view with colours and vitals already computed. The renderer must not know
either source, or the display contract leaks back into the table.

## Decision

1. **The engine has one public entry and four pure layers.** `src/lib/scene/` is
   the system (`index.ts` is the only entry): document model and limits
   (`model/`, `limits.ts`), validation (`validation/`), edit operations
   (`ops/`), and the single render model (`render-model.ts`, `palette.ts`).
   The engine imports only the kernel (`@/lib/ids`, `@/lib/vitals`,
   `@/lib/avatar`); it never imports `parties`, `display` or `@/games`, and it
   never touches `node:*` or the DOM. `SceneSvg` draws the render model and
   nothing else.
2. **Presentation is an adapter input, not knowledge of the table.** Both
   adapters live in the engine:
   `toRenderModelFromRecord(record, memberColors)` for the editor/gallery and
   `toRenderModelFromDisplayScene(view)` for the public screen and the player,
   where the view is a structural type (id, grid, background, primitives,
   tokens with colour/vitals). The display system does not import the party UI
   and parties do not import the display system: the former
   `parties → display` adapter edge and the display/parties cycle are gone.
3. **The editor UI is its own components folder.** `src/components/scene/` owns
   the canvas, toolbar, viewer, controller, panels, client layer and the
   preview adapter; the table keeps a thin `scene-editor.tsx` (view +
   `scene-inspector.tsx` panel switcher) and no direct `fetch`. The client
   layer is one module (`scene-client.ts`) for list, one scene, preview, roster,
   create, folder `PATCH` with `If-Match`, order, delete and active scene.
4. **Budgets and tests travel with the engine.** New files default to 800
   lines; `ops/edit.ts` (1 176), `validation/index.ts` (835) and
   `scene-canvas.tsx` (915) keep ratchet ceilings that may only shrink. The
   render boundary is pinned by `tests/unit/scene/render-model.test.ts`, schema
   v1→v2 migration and limits by `tests/unit/parties-scenes*`, the editor and
   scene UI by the visual specs (`scene-editor`, `scene-editor.tablet`,
   `player-scenes`).
5. **Scene persistence stays with the table.** The data owner keeps files,
   locks and GM/archived policy: `src/lib/parties/scenes.ts` (service),
   `scenes-store.ts` (file layer) and `scenes-policy.ts`; the engine is pure
   and shared with the display view. This keeps one writer for `party.json` and
   no `node:fs` in the engine.
6. **One render model, two renderers (amendment, D61).** The TV screen may draw
   the active scene isometrically through `DioramaSvg` (`src/lib/scene/diorama.ts`
   + `src/components/scene/diorama-svg.tsx`). It consumes the *same*
   `SceneRenderModel` from the allowlist adapter; there is no third input
   adapter and no `SceneRecord` access on the TV. `SceneSvg` remains the renderer
   for the editor, gallery and players' viewer, so their flat geometry and
   visual baselines do not change. The TV at ≥1300 px defaults to the diorama,
   offers a 30° skew through the optional `SceneSvg view="skew"` (the same flat
   renderer under `SKEW_MATRIX`, no extruded walls) and a flat map as fallback
   (D62); the GM can push any of the three from the run screen for the run
   session (`view` in the payload/ETag, in-memory override); tablet/phone stay
   flat (D12). The
   render model, display payload and scene schema v5 are unchanged; walls get a
   constant one-cell height (no `height` field). Hidden tokens are filtered by
   the allowlist server-side and the diorama also skips `visible:false` tokens,
   so they cannot appear in its DOM or frame. Projection is memoized with the
   scene reference and `DioramaSvg` is `React.memo`, so a 304 poll pulse does
   not rebuild it.

## Consequences

- The display screen, the gallery and the player's viewer share one render
  model; the gallery/editor/player share `SceneSvg`, while the TV has the
  additional `DioramaSvg` (D61) and the skew projection of `SceneSvg` (D62). A new token field is added in the model, the
  render model and the adapters, and both renderers/visual specs catch a
  regression once.
- The table and the public screen can change independently as long as the
  render model and the structural adapter inputs stay compatible.
- The engine's pure layers are unit-testable without the table; the scene
  service remains coupled to the table by design (files, locks, policy).
- The next step is not more engine code: the table page and the remaining
  panels still poll per panel (`usePartyResource`) and are wave 3.

## Alternatives considered

- **Keep the renderer in `src/components/parties/scene-svg.tsx` and special-case
  the display view.** Rejected: the renderer would keep knowing both sources,
  and the display contract would keep leaking into the table.
- **Move scene persistence into the engine.** Rejected: persistence needs
  `fs`, locks, `requireGm` and `party.json` revisions — the table owns those;
  a pure engine with an adapter keeps the boundary honest.
- **Auto-derive presentation from the record for the screen too.** Rejected:
  the screen receives an allowlist payload where hidden tokens and vitals are
  already filtered/derived; recomputing from the record would duplicate the
  server-side policy in the browser.
