---
title: "ADR 0009: the scene engine as a system with one render model and two renderers"
description: "ADR: the scene engine with pure layers, one render model and two renderers; persistence stays with the table"
---

# ADR 0009: the scene engine as a system with one render model and two renderers

- **Status:** accepted, amended 2026-12-17/19 (DIORAMA D61; TV views and GM push D62; hardening D64; role style, preview parity and import snap D65; location canvas and assembly D66; all-shape walls, camera memory and fixtures D67; Fallout-style visibility D68; editor Stage 1 and focus aura D69; scene v6 path/groups, knife and curve D70; custom location canvas and location viewer D71; resize auto-fit, cropped boolean previews, draggable portals, viewer pan and URL memory D72; wall-aware knife modes, hand zoom presets and scene-viewer pan D73; scene v7 arcs/cubic paths, the L/A/C core, exact knife/Window, portable 5.5 and API 1.12.0 D74a; exact Boolean CSG over the L/A/C core D74b; scene v8 affine matrix, world geometry and editor transforms, CSG/knife in world, portable 5.6, API 1.13.0 and data target 8 D74c/D75; scene v9 surface textures, portable 5.7, API 1.14.0 and data target 9 D76; soft draft upgrade and resize/knife scenarios D77; adjacent door links D78; Scenes-tab history, scroll and `sceneView` D79; audit debts E-14/E-15/E-16/R-17/C-13/C-14, live sheet HP and wall width/dash D80; auto-fit frame for viewing surfaces and unified Live status D81; toast close-button a11y, test-side flake fix, door-link reverse-side completion, texture budgets and Edge instrumentation D82; adaptive LOD and shared label layout R-14, vertex editing, layers, current-view SVG/PNG export, built-in and device-local templates, scene duplication and cross-table copy/paste D83; scene v10 flat homogeneous token groups, portable 5.8, API 1.15.0 and data target 10 D84; R-11 `width` 0.1–2 on every shape including rect/ellipse/polygon/closed arc, scene v11, portable 5.9, API 1.16.0 and data target 11 D85)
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
   lines; `ops/edit.ts` (1 153, ratchet 1 176) and `scene-canvas.tsx` (857,
   ratchet 911) keep ceilings that may only shrink; `validation/index.ts` sits
   at the 800-line default, with grid arithmetic in `validation/snap.ts` and
   movement helpers in `ops/grid.ts`. The render boundary is pinned by
   `tests/unit/scene/render-model.test.ts` plus the renderer/viewer tests,
   schema and limits by `tests/unit/parties-scenes*`, and the editor and scene
   UI by the visual specs (`scene-editor`, `scene-editor.tablet`,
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
   for the editor, gallery and players' viewer, so their flat geometry does not
   change; the player's presentation is aligned with the TV in item 7. The TV
   at ≥1300 px defaults to the diorama,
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
7. **Hardening without schema change (amendment, D64).** `showHp` gates the HP
   ring in both adapters and renderers; zero/NaN ratios draw only the track.
   The players' viewer receives the allowlist render model, so PC colour and HP
   match the TV while `toPlayerSceneRecord` carries only scene fields. Both
   renderers fit labels into their frame (flat clamps anchors and flips
   bottom-row token labels; the diorama widens `viewBox` by estimated text
   width); `SceneSvg` is memoized like `DioramaSvg` and uses `useId` for its
   grid pattern. The scene parser validates new geometry on the 0.5 grid
   (ellipses by bounding-box corners) while reads stay lenient and PATCH may
   preserve unchanged legacy values; boolean operations keep input `holes` and
   the top shape's dash. The schema, display payload and render-model shape are
   unchanged.
8. **One role style, preview parity and import snap (amendment, D65).**
   `surfaceStyle` is shared by both renderers (`door`/`hazard` dashed everywhere
   including `polyline`, `wall` solid unless `dash`, `decor` dash colour), and
   the TV legend lists all six roles. `toRenderModelFromRecord` computes the HP
   ring for unlinked `manualVitals` tokens; the flat renderer marks
   `visible:false` tokens; the GM preview renders the record with roster
   `memberColors` via a context while the player preview keeps the allowlist
   model and refreshes on `updatedAt`. Portable imports snap old off-grid
   geometry before PATCH; normal PATCH stays strict. A permanent 24×24 arena
   fixture and visual spec cover all roles, primitive kinds and token sizes.
   Schema, API and export format are unchanged.

9. **Location canvas and composite assembly (amendment, D66).**
   A location owns a fixed `cols`×`rows` canvas (48×32 default, 72×48,
   8–480; the editor offers custom 8–150 per side, legacy sides above 150 stay
   editable/reducible, D71); every placed scene must fit it. A location image
   opens a full-screen read-only location viewer (D71) while "Open location"
   still opens the overview. `party.json` is v4, portable is
   5.3 and API 1.10.0; `data:upgrade` 3→4 and import 5.0–5.2 derive the
   legacy `max(48,bbox)×max(32,bbox)` canvas. Scene creation offers grid
   presets 24×16/24×24/16×12. The location overview is one read-only GM map
   with tokens/HP/hidden markers; clicking selects a scene and an explicit
   Show action puts it on TV (TV still shows one scene). Assembly is a 2D
   canvas with zoom/pan, grid, magnetic edge snapping, collision preview,
   guides and automatic grid/row/column packing. Portals remain explicit
   scene objects (non-adjacent allowed); the overview draws arrows and a
   transitions list and edits them through the scene PATCH. Door-to-door
   automatic linking is not implemented yet.

10. **All-shape walls, camera memory and richer fixtures (amendment, D67).**
    Every `wall` primitive (polyline/rect/ellipse/polygon) is extruded one
    cell high in the diorama; polygon holes are walls, ellipse uses 48
    segments, `width` applies to polylines (0.24 otherwise), and `dash` is
    ignored on extruded walls. `door`/`water`/`hazard`/`decor` stay flat.
    The editor stores each scene's pan/zoom in `localStorage`
    (`dcs:scene-view:<partyId>:<sceneId>`) and restores/clamps it after
    returning, reloading or switching tabs; the viewer keeps its own camera.
    The display, GM-run, player, editor and locations fixtures are enriched
    (rooms, walls, doors, water, hazards, decor, labels, tokens, HP, hidden
    and initiative), with a 48×32 Flooded crypt in 2D.

11. **Fallout-style token visibility (amendment, D68).**
    Diorama visibility is presentation, not schema: later walls whose projected
    faces cover ≥0.12 of a token card are cut away (×0.3) and the token gets a
    ghost (×0.38) above geometry in the default `tactical` mode; a focused
    token (selected/hovered) is raised once on top, its walls cut to ×0.12 and
    overlapping front tokens dim to ×0.55. `cinematic` keeps only focus
    behaviour, so a TV with no focus stays solid. Flat/skew sort tokens by
    footprint base, raise the focus, dim overlapping front tokens and ghost
    overlapped back tokens in tactical. Labels always remain visible; colliding
    labels shift vertically with leader lines. The device-local mode
    `dcs-diorama-occlusion` is toggled on the TV and in GM-RUN, read by the
    editor and player viewer, never sent to the API. Clicking a stack cycles
    overlapping tokens; `Alt`+click selects the next. Ghosts never duplicate
    `data-token-id`, so allowlist/HP/turn/hidden/selection contracts stay
    intact. Thresholds live in `OCCLUSION`.

12. **Editor Stage 1 and focus aura (amendment, D69).**
    The marquee starts at the raw pointer (no grid snap) and a separate
    Marquee tool drags over objects (Shift adds, Alt subtracts). The toolbar is
    split into interaction/shapes/token/history/zoom sections with distinct
    icons and a contextual second row (selection actions, fit/100%, surface
    roles, label size/opacity, token kind/size). A linked PC token is unique
    per sheet on writes; disk reads stay lenient, editor may create unlinked
    PCs, duplicates drop the link, and the link picker hides occupied sheets.
    Boolean operations show Merge/Subtract previews and an explicit Subtract
    base (`subtractFromPrimitives`); the old scene-order helper stays. Diorama
    visibility becomes a hybrid: auto cutaway+ghost for non-focused tokens,
    radial aura mask around the focused token instead of cutting its walls to
    ×0.12; the TV focuses the current-turn token only in tactical (cinematic
    stays solid). No schema/API change.

13. **Scene v6: Bezier paths, flat groups and the knife (amendment, D70).**
    `kind:'path'` stores anchors and a `closed` flag; geometry is a Catmull-Rom
    interpolation converted to cubic Bezier segments, shared by SVG rendering,
    bounds, hit-test, boolean and knife sampling. Closed paths are filled
    surfaces (boolean operands), open paths are curved lines/walls. `groupId`
    is an optional flat marker on shape/label primitives (tokens excluded);
    ops group/ungroup/expand selections, and the UI treats a group as one
    click/drag target with double-click or Ctrl/Cmd-click selecting a member.
    Knife splits selected closed shapes (or crossed ones when nothing is
    selected) by an infinite line into polygons; both parts stay. Strict
    writes and PATCH require v6; v5 scenes are upgraded on read
    (`upgradeSceneV5`) and by `data:upgrade`; portable format 5.4, API 1.11.0.
    Resize/rotate of groups and paths is intentionally out of scope.

14. **Scene v7: arcs, cubic path contours and the L/A/C core (amendment,
    D74a).** `path` becomes `{ fillRule: 'evenodd', contours: [{ closed,
    start, segments: L|C|A[] }], width? }` and a parametric `arc` (`cx`, `cy`,
    `rx`, `ry`, `start`/`end` in degrees, `closed`, optional open `width`) is
    added. `arc` and v7 `path` are exact off-grid geometry: endpoints inside
    the grid, `C` control points within ±2·max(cols, rows), and the full
    ellipse of every `arc`/`A` segment inside the grid; the 0.5 grid stays for
    the other primitives, tokens, portals and labels. Limits: 256 segments /
    32 contours per path and a 600-point scene budget of anchors + 2×A (C
    controls are not counted; a closing endpoint equal to `start` is not
    counted twice), `arc` = 1. A reusable L/A/C core (`src/lib/scene/ops/
    curve/`) provides analytic L×L/L×A/L×C and numeric A×A/A×C/C×C
    intersections, type-preserving splits, flattening/length inverse, analytic
    point-in-region/areas, boundary classification, loop assembly/nesting,
    `booleanCurved` and `splitRegionByLine`. The knife harnesses it: Split
    turns filled circles/ellipses into closed arcs, round walls into open arcs
    and `arc`/`path` cuts keep `A`/`C` with holes/parts; Window cuts exact wall
    openings and subtracts a strip along the drag on fills (strict arcs for
    L/A, temporary flattened `path` L for cubic fills), with whole-operation
    cancellation and a toast on geometric failure. Old rect/polygon/polyline
    knife behaviour are unchanged otherwise; the temporary flattening Boolean
    for `arc`/v7 path operands is replaced in D74b (see 15). `data:upgrade`
    target 7 (v1–v6→7; v6 paths become C contours with Catmull-Rom 1/6; v7
    no-op; v8+ refused), lazy v6/v5 reads, strict v7 PATCH, portable 5.5
    (imports 5.0–5.5; arc/v7 path never snapped), API 1.12.0 and OpenAPI v7.
    Affine `matrix` of groups/paths/arcs is D74c (v8); vertex editing and
    nested groups remain out of scope.


15. **Exact CSG for Boolean (amendment, D74b).** Merge/Subtract no longer use
    `polygon-clipping` or flattening: `ops/csg` builds N closed operands as
    even-odd regions (`ops/curve`), splits boundaries at all mutual and
    self-intersections (`splitOperandSet`), classifies pieces by an N-operand
    union/difference predicate (`classifyBoundary`), assembles and nests loops
    (`assembleLoops`/`nestLoops`) and validates the result (closed, oriented
    loops; no crossing outside shared endpoints). A tangential "pinch" contact
    (an endpoint touching the interior of another edge with parallel tangents,
    `CSG_EPS.tangent = 1e-4` rad) is accepted as a valid even-odd region; a
    non-tangential T-junction and an edge overlap are `degenerate`. The
    mapping is strict: `polygon` (all L on 0.5, ≤64 points), `ellipse` (full
    axis-aligned, frame on 0.5, `rx,ry ≥ 0.5`), `arc` (one arc + chord,
    axis-aligned, `sweep < 2π`), otherwise `path` with L/A/C contours and
    even-odd holes; loops start at their lexicographically smallest vertex,
    parts are sorted by area, the label goes to the largest part, adjacent de
    Casteljau halves of one cubic are merged back exactly, and nothing is
    snapped or simplified. Cubic operands are exact like every other closed
    operand; the D74a temporary path is removed, and `polygon-clipping` stays
    only in the knife (`polygon-geometry`). Rich `booleanOperation` returns
    `invalid_operands | degenerate | numeric | limit`; wrappers keep
    `scene | null`. The editor applies and previews through the rich API: a
    failure maps to a reason-specific destructive toast
    (`booleanFailed`, `booleanFailedGeometry`, `booleanFailedLimit`) without
    touching the scene or selection, and the panel computes merge/subtract
    once per change of scene, selection or base and passes the results into
    both previews. Tests cross-check non-degenerate L/A/C results against
    Paper.js 0.17.0 as an independent oracle — a devDependency imported only
    by `tests/support/csg-oracle.ts`, absent from `src/`, the bundle and the
    release; degenerate contacts/overlaps are excluded there and covered by a
    separate matrix, and `numeric` remains a guarded branch. Schema/API/
    portable/`data:upgrade` are unchanged (v7/1.12.0/5.5/7). Window on cubic
    fills still temporarily flattens them (D13) until an exact replacement.



16. **Scene v8: affine `matrix`, world geometry and editor transforms, CSG/knife in world
    (amendment, D74c/D75).** A shape or `label` may carry an optional `matrix`
    `[a, b, c, d, e, f]` (SVG `matrix`, local geometry → world cells). The
    authored local geometry and `kind` do not change; an absent matrix is
    identity and an explicit identity is normalized away; stored values are
    rounded to `1e-6`. Strict validation: 6 finite numbers, `|det| ≥ 1e-6`,
    singular values `0.01–100`, `|e|,|f| ≤ 10000`, `det < 0` allowed; tokens,
    portals and the scene never carry a matrix, groups stay flat `groupId` with
    no group object, and `lenientGeometry` does not relax the matrix. The world
    layer (`transform.ts`: closed-form 2×2 SVD, `R(θ)·S(sx,sy)·K(α)`
    decomposition; `world-geometry.ts`: `toWorldContours`/`toWorldSegments`/
    `toWorldRegion`, world bounds/move/hit, matrix translate/clamp) is the one
    source for rendering, bounds, hit-test, knife and CSG. `arc`/`A` segments
    map by SVD to exact ellipses (parametric angles, `sweep`/`largeArc`,
    reversal under `det < 0`); `C` control points map affinely; a reflected
    closed `arc` keeps its chord connected through the shared contour
    transform; mixed sweep directions keep their signed traversal. World
    bounds: the world AABB of a shape (for a `label`, only its anchor) must
    stay in `[0, cols] × [0, rows]` with tolerance `1e-4`, enforced by strict
    PATCH and by `data:upgrade` for v8 scenes; the local 0.5 grid and v7 exact
    rules are unchanged. Why a matrix rather than `rotation`/`scale`/`skew`
    fields, baked coordinates, a separate `groups` entity or an SVG
    `transform` on the element: only a full affine matrix covers rotate,
    non-uniform scale, skew and reflection without losing `kind`, exact arcs or
    the author's local geometry, and drawing from world geometry keeps stroke
    width, dash, wall height and hit-test in one coordinate system. Editor:
    oriented frame + four corner handles + rotate handle for a single shape or
    a full group (a single member, multiple or mixed selection keeps move
    only); rotate around the world-AABB centre with Shift 15°; single-shape
    resize in local axes (`M' = M ∘ S_local`; identity rect/ellipse/label keep
    the old path); group resize in world axes around the opposite corner
    (`M_i' = D ∘ M_i`; Shift uniform, otherwise a rotated participant may get
    shear); the Properties **Transform** section (angle/scale/skew; absolute
    for a single shape, relative neutral for a group) and a context-menu reset
    for a single shape; one gesture/Apply = one undo, Escape/`pointercancel`
    cancel without writing, invalid or out-of-canvas candidates change
    nothing; skew stays numeric (no skew handles), reflection comes only from
    the API/matrix, and the phone editor stays read-only. CSG and knife take
    world regions/contours and write a world primitive with no matrix; strict
    mapping keeps `A` in canonical form (`rx ≥ ry`, rotation `[0,180)`), `C`
    and D74b's reason codes; `knife-world` converts a matrix operand to a world
    identity `path`, Split/Window preserve arcs/cubics and exact endpoints, and
    Window on a matrix fill (including `C`) uses exact `booleanCurved` while
    identity cubic fills still flatten and identity straight fills still use
    `polygon-clipping`; a geometric failure cancels the whole operation
    (`failure: 'geometry'`) without partial edits and world results are
    strict-validated. Versions: scene **8**, API **1.13.0** (`SceneMatrix`,
    `matrix?` on every shape and label, `v: 8`), portable **5.6** and
    `data:upgrade` target **8**; v7→v8 adds no fields, v8 is a no-op that
    validates the matrix and world bounds, v9+ is refused; lazy reads (v7 via
    `upgradeSceneV7`, v6→v8, v5→v6→v8), strict PATCH v8 only (explicit `v: 7`
    is `400`), portable import 5.0–5.6 (5.5→v8 without matrix, 5.4/v6 and
    5.0–5.3/v5 chained, an active matrix never snapped or clamped, invalid
    matrix/off-grid local geometry/world bounds → `scene_restore_failed`).
    Verified by the affine geometry, render, diorama and CSG/knife suites, the
    independent affine oracle and corpus, editor transform tests, data-upgrade,
    portable and OpenAPI suites and the `scene-transform` visual spec; the
    affine corpus/measurements are in the SCENE_TRANSFORM tracker journal. Risks
    and known limits: no skew handles, no nested/token groups or vertex editing,
    heuristic marquee/hit for rotated labels, the rotate handle can clip near
    the top edge, the overlay sits under tokens/labels, identity
    `rect`/`ellipse`/`label` resize ignores Shift-uniform, CSG off-canvas
    operands fail at the mapping (`degenerate`), the strict arc-touch gate is
    `1e-9`, an arc whose full world ellipse leaves the canvas cancels the knife
    (`failure: 'geometry'`), the Window edge-contact fallback is by area, and
    `ops/edit.ts` (1 176) / `knife-curves` (797) / `knife-fills` (796) are at
    their ceilings. `polygon-clipping` remains only for the knife.


17. **Surface textures in scene v9: procedural SVG patterns over the world grid
    (amendment, D76).** A scene carries the required `texture: 'off' | 'soft' |
    'strong'`; new, migrated and imported old scenes get `off`, and the author
    enables Soft or Strong in the Scene properties panel. Why a scene field with
    procedural patterns rather than raster tiles/biomes, SVG filters, a
    per-device switch or auto-texturing from the background: rasters bring
    assets, licences, weight, DPR/zoom drift and a new schema;
    `feTurbulence`/`feDiffuseLighting` rasterise differently across browsers and
    destabilise baselines; a local toggle would make the TV, GM-RUN and editor
    disagree and break the author's intent; auto-texturing would change old maps
    without consent. Procedural patterns keep one deterministic vector look on
    every screen at any zoom, with no assets and no allowlist change (D1–D3,
    D10). The engine (`surface-texture.ts`) is pure pattern data (no React,
    filters, rasters, randomness or time); tiles are `userSpaceOnUse` at 40
    px/cell (base grain 1×1, floor 2×2, water 3.5×1.8, hazard 0.8×0.8, decor
    1×1.1, flat wall hatch 0.8×0.8, diorama top 1×1 with
    `matrix(0.866 0.5 -0.866 0.5 0 0)` and sides 0.8×0.4 with ±30° skew), all
    colours are derived from `SCENE_PALETTE`, and Soft/Strong only change
    density and opacity. `scene-texture-defs.tsx` emits the `<pattern>`s with
    per-instance ids (`useId`/`svgIdPart`); `paintFor` (`surface-paint.ts`)
    swaps only the `fill` of closed textured surfaces. `off` adds no pattern or
    `url(#…)`: it is the v8 markup plus `data-texture="off"`, so existing `off`
    baselines stay identical (6/6 rich/arena flat/skew/diorama HTML baselines
    matched after stripping the attribute). The scope is closed shapes of the
    six roles except `door`, closed wall shapes (hatch), open path layers
    (stroke only), the diorama base/floor/water/hazard/decor and the extruded
    wall faces; labels, tokens, HP/turn rings, portals, ghost/cutaway,
    selection and the D69 aura are never textured, and D68/D69 keep their
    behaviour. For a primitive with a `matrix` the pattern fills the world path
    in world coordinates and does not rotate or skew with the figure (D13): the
    map's surface belongs to the grid, while the figure's geometry belongs to
    the world layer. Flat/skew draw patterns in the map (under `SKEW_MATRIX`);
    the diorama draws them on the ground and the wall faces. `scene-panel.tsx`
    gains a `Select` (Off/Soft/Strong) that is a scene property — disabled only
    by `readOnly`, not by `locationLocked`; the save body carries `texture` so a
    Save cannot revert it. The TV, GM-RUN, player viewer and previews follow the
    scene; `texture` travels in summaries, the player allowlist and the display
    payload/`ETag` and never widens the allowlist; there is no local toggle and
    the location overview is untextured. Versions: scene **v9**, portable
    **5.7** (required `texture`; 5.0–5.6 → `off`; 5.7 without it →
    `invalid_table`), API **1.14.0**, `data:upgrade` target **9** (v8→v9 adds
    `texture: 'off'`; v9 no-op; v10+ untouched); strict PATCH v9 only (v8 →
    `400`), lazy v8→v9. Verified by the engine/renderer/UI/fixture unit suites,
    data-upgrade/portable/OpenAPI suites, the `scene-texture` visual scenario
    on desktop/mobile/tablet and the re-shot `soft` fixtures (arena, occlusion,
    the five visual-seed scenes, Bridge island). Known limits: patterns repeat
    on large maps; no raster/biome/battlemap, per-primitive
    `texture`/`textureScale`, physical scale, local override, contour-hole
    helper or overview textures; `surface-texture.ts` 687/800 and
    `scene-svg-texture.test.ts` 398/400; a flat map declares a `-tex-wall` hatch
    even with no closed walls.


18. **Soft upgrade of scene drafts and end-to-end resize/knife scenarios
    (amendment, D77).** An unsaved scene draft lives in `sessionStorage`
    under `dcs:scene-draft:{partyId}:{sceneId}` and may have been written
    under any schema the browser has seen (v5–v8). Why upgrade instead of
    dropping or merging blindly: the upgrade chain v5→v9 already exists in
    `@/lib/scene`, and dropping a draft loses the author's unsaved edits,
    while merging across a changed server revision would silently overwrite
    someone else's save. The store now returns the raw parsed JSON (a corrupt
    record is a status, not an exception); `scene-draft-upgrade.ts` classifies
    the version and restores v5–v8 through `upgradeSceneV5..V8` plus a strict
    v9 parse with `lenientGeometry` (legacy off-grid geometry is preserved
    without a snap, `matrix`/world/limits stay strict, `memberId` PC links
    are kept), while a v9 draft is parsed strictly and v<5 or v>9 is not
    applied. A draft is merged only when its id matches the server scene and
    its `rev` equals the server `rev`: `applyScene` takes the draft's edits
    with the server `id/rev/updatedAt`, raises `dirty` and shows
    `draftRestored`. A different rev resets the draft with `draftOutdated`,
    a future draft with `draftUnsupported`, an unsupported or corrupt one
    with `draftInvalid`; the server scene is unchanged, no PATCH is sent and
    the draft is dropped. Restoring never sends a PATCH by itself: the
    ordinary autosave/Save contract (and its 409 dialog) follows. Deleting a
    scene clears its draft; the key and sessionStorage lifetime do not
    change. End to end, the desktop and tablet Playwright scenarios cover the
    location-scene resize (130×130 canvas, A 4×4 at (126,0), B 4×4 at
    (126,4); A resized to 24×8; Save fits the canvas to 150×130 and shifts B
    to (122,4); list/overview refresh without F5; F5 keeps it) and the knife
    on a round wall and a filled circle
    (Split → four smooth arcs; Window 2 cells → a C-arc and two open
    polyline parts; Save/F5 strict; no-op toast on a miss), each with
    matching fixtures and three new desktop baselines; the mobile editor
    stays read-only. Known limits: a draft is a browser-local safety net, not
    a server document; a draft from another revision is dropped rather than
    merged, and a strict PATCH may still reject a legacy-geometry draft with
    the ordinary save error while the draft stays in sessionStorage.

19. **Adjacent door links in a location overview (amendment, D78).** The GM
    gets an explicit **Link doors** action in the location overview that
    creates one mutual pair of portals for each neighbouring pair of scenes
    that have doors on their shared side. Why an explicit one-shot action
    instead of linking on save: automatic writes on every save would surprise
    the author, race with editing and risk overwriting or duplicating manual
    portals; the overview is the one screen that sees neighbouring scenes and
    their shared border at once. Neighbours are placement rectangles of one
    location that touch or are at most one cell apart on one axis and overlap
    on the other; a door is any `role: 'door'` primitive (matrix-aware
    bounds) within one cell of the shared side and inside the overlap. The
    nearest pair within one cell along the side wins (each door once, ties by
    the smaller coordinate); portals sit at the door points (`clampScenePoint`,
    snapped to 0.5, no label, fresh `po_` ids). A pair is skipped when any
    portal already connects the scenes in either direction (`already-linked`),
    when a scene has no room under `portalsPerScene = 20` (`limit`), or when
    doors are missing or do not line up (`no-door`/`no-match`); only adjacent
    pairs are reported. Manual and existing portals are never overwritten,
    duplicated or removed, non-adjacent pairs are not candidates, and a
    repeat creates nothing. The dialog lists pairs and skips; applying goes
    sequentially through `saveScenePortals` (queue, fresh `If-Match`,
    refreshed list, current portals tracked in a map) with immediate arrows,
    a `doorLinksDone` toast or `doorLinksNothing` notice, and a `layout-error`
    with `doorLinksFailed`/`doorLinksPartial` on failure: applied PATCHes are
    atomic and stay, a retry recomputes the plan and finishes the rest. The
    helper is not a subscription: moving, resizing or deleting a door does not
    update or remove existing portals — they remain explicit objects, and the
    user deletes stale ones. A failure of the second PATCH can leave a
    one-way portal; the repeat skipped that pair as `already-linked` — D82
    (amendment 23) changes that to completing only the missing reverse side
    when the saved forward portal matches the planned door point. Portals
    remain GM-only (never in the display/player payload, TV or player viewer).
    Scene schema, API and portable do not change; 17 i18n keys were added in
    both locales.

20. **Scenes-tab history, scroll memory and `sceneView` (amendment, D79).**
    The URL remains the single source of the Scenes tab state, now including
    `sceneView=sc_…` for the read-only scene viewer (the one-shot `scene=`
    editor deep link keeps its meaning; `tab`, `scene`, foreign parameters
    and hash are preserved). Why browser history and `history.state` instead
    of an in-memory router: Back/Forward should walk the layers the GM
    actually opened (chapter → overview → location view → scene view), F5
    should restore the layer from the URL, and a new transition should start
    at the top. User transitions push a record whose `history.state` carries
    a `dcsScenes` marker (`v: 1`, role, `depth`, `base`, `scrollTop`) spread
    over the existing state so Next.js and foreign fields survive;
    normalization and overlay replacement use `replaceState` without a new
    step or depth change. `popstate` restores the layer and the scroll;
    closing an overlay from the UI calls `history.back()` when the previous
    record is ours and `replaceState` on a deep link; going from a scene view
    to the editor returns to the page under the overlays. The scroll
    container is `main#main-content` (not `window`), remembered in memory by
    canonical URL plus depth and in `history.state`, resolved memory → marker
    of the same depth → 0; a new transition resets to the top after two frames
    so lazy previews mount first. `repairSceneLibraryHistory` restores the
    marker and canonical URL when Next's RSC patch replaces `history.state`.
    The editor stays out of history; a deep link with
    `locationView`/`sceneView` is one record. Known limits: F5 scroll
    restoration is best-effort (from `history.state`; memory belongs to the
    tab), other tabs and the editor are not part of this history, and the
    existing `use-table-page` popstate handling for `tab` is untouched.

21. **Audit debts, live sheet HP and wall width/dash (amendment, D80).** This
    amendment closes E-14/E-15/E-16/R-17/C-13/C-14 and implements R-10/R-11
    without a schema, API or portable bump. **E-14:** active-scene switching
    is desired-state (`use-scene-active-scene.ts`): one `PUT /active-scene`
    in flight, later clicks only move the desired target (intermediate
    targets are not sent), the last choice wins, the optimistic highlight
    follows it, `activeSceneId`/`scenesRev` come from the current response, a
    stale error is ignored, the current target's error rolls back to the last
    confirmed scene, and unmount ignores late replies. Why: without
    serialization an older response or error could revert the highlight to a
    scene the GM had already left. **E-15:** `SCENE_SAVE_WAIT_TIMEOUT_MS =
    12_000` caps `waitForSaveToSettle` on both Done paths; on timeout the
    editor stays open, `scenes.saveTimeout` is toasted, the draft is written
    to sessionStorage, the PATCH is neither cancelled nor duplicated, and a
    late result is handled normally. Why: a stuck request must not hold
    Done/Esc forever, but cancelling the write or losing the draft would be
    worse. **E-16:** Space pan works only with focus on `body` (no open
    menu/dialog) or the canvas and its non-interactive descendants, so fields,
    buttons, links, menus, listboxes, the context menu and dialogs keep Space;
    keyup clears the state even when disabled. On a tablet Escape closes the
    properties panel first, then drops the hand, then leaves the editor
    (menus/alertdialog/inline editors first). The old “graph context menu”
    question was re-checked: the menu model is already `'empty' | 'selection'`,
    so no code change was needed. **R-17:** `SceneViewer` keeps `onClose` in a
    ref and its focus/overflow/trap/Escape effect runs once per mount, so a
    new parent callback reference does not restart focus handling; Escape
    calls the latest callback; `scene-editor.tsx` stabilizes `closeViewer`
    with `useCallback`. **C-13:** the frozen v5 `data:upgrade` converter's
    snap check is true for every finite value (rounded `Number.isInteger`), so
    fractional legacy coordinates are copied to v9 unchanged; the runtime
    reads such files leniently (`normalizeSceneRecord` with
    `lenientGeometry`), strict PATCH rejects off-grid values and keeps
    unchanged legacy values through the allowance. The converter is frozen for
    compatibility and unchanged; a characterization test pins this. **C-14a:**
    OpenAPI and `docs/api.md`/`data-storage.md` describe the fields as they
    are: `manualVitals` integers (`current` 0–9999, `max` 1–9999,
    `current <= max`; unlinked token with `showHp`; a sheet wins); polygon
    `holes` (up to 64 rings of 3–64 snapped points, evenodd, `polygon` only);
    `width` 0.1–2 (default 0.24) on `polyline`, open `arc` and any `path`
    only (`rect`/`ellipse`/`polygon`/closed `arc` reject it). API 1.14.0 is
    unchanged; only the OpenAPI equivalence hash moves. **C-14b:**
    `If-Match` accepts a comma-separated list of quoted revisions for
    documents (`notes`/`shared`/`journal`), scenes and the layout `scenesRev`
    as it already did for sheets and grants: the write proceeds when the
    current revision is in the list, otherwise `409 rev_mismatch`; an
    unquoted list (`"1, 2"`) is `400`, `*` must stand alone, a missing header
    stays `428`, and comparison happens under the same lock. The shared
    `ExpectedRev`/`revMatches`/`collapseExpectedRev` live in `if-match.ts`;
    the layout wrapper collapses a list to the current `scenesRev` before the
    lock. **C-14c:** `getPartyLayoutSnapshot()` returns `{party, layout}` from
    one `readPartyRecord`; `listPartyScenes` takes `activeSceneId`/`scenesRev`
    from it and no longer reads the party twice, so the list can never
    disagree with the layout after a race. **C-14d:** `ops/hit-test.ts` takes
    polygon hit-testing out of `ops/edit.ts` (1 176 → 1 156) and tests
    tolerance against the outer ring and every hole ring: a click on a hole
    edge or vertex selects the polygon, a click deep inside a hole passes
    through to the figure below, outer edges and polylines behave as before;
    `path`/CSG hits already used evenodd. **R-10:** GM previews (`ScenePreview`
    in the gallery, location map, overview rows and location viewer composite)
    and GM-RUN show live HP of a linked sheet. The existing roster summary
    vitals (health vital by `healthVitalId`) become a `SceneMemberVitals` map;
    the provider sits beside `SceneMemberColorsProvider` and in GM-RUN, and
    `toRenderModelFromRecord(scene, memberColors?, memberVitals?)` uses it for
    a `showHp` token with `characterId`, falling back to `manualVitals` when
    the sheet or value is unavailable; unlinked tokens keep manual HP, hidden
    tokens are unchanged, no provider means the old behaviour, and the editor
    canvas, TV and player allowlist adapter are untouched. GM-RUN's run
    canvas, read-only list and token panel use `runTokenHp` (sheet HP for a
    linked `showHp` token, manual fallback); there are no new requests (the
    roster already exists) and no snapshot in the scene or payload. Known
    caveat: two tokens linked to one sheet (`characterId` is the key) show
    the same HP, which in the GM preview can be a linked NPC next to its PC.
    **R-11:** `wallWidthCells` gives `width` 0.1–2 (default 0.24) to wall
    thickness in both flat and diorama for the shapes whose v9 schema allows
    `width` — `polyline`, open `arc`, any `path` including closed and CSG
    paths; `rect`/`ellipse`/`polygon`/closed `arc` stay at 0.24 (the schema
    rejects `width` there), and a `matrix` never scales it. The default
    keeps the previous look. `dash: true` on a wall draws dashed visible edges
    in the diorama (top and front faces from `wallFaces`, shared edges
    deduplicated, canonical direction) as one `<path data-wall-dash>` inside
    the wall group, coloured from `wallEdge` and using the same
    `wallDashArray` rhythm as flat (`dashSpacing` × stroke width, default 2;
    `dashSpacing` only with `dash: true`); without `dash` the markup is
    byte-identical. D67–D69 cutaway/ghost/aura, v9 textures, CSG/knife and
    wall stacking are preserved. A dense 240-shape/40-wall scene measured
    plain ≈97–205 ms → dashed ≈111–270 ms with 539→823 KB markup. Verified by
    the R-10/R-11 unit suites, the `scene-walls` visual scenario (two tests,
    four new baselines) and the 19 re-shot GM-preview/GM-RUN baselines. Known
    limits: `width` on closed non-path walls is impossible without a schema
    change; the dashed edges add markup and cost on dense scenes; a linked
    NPC shares its sheet's HP; the 12-second deadline, frozen v5 converter
    and the R-11 width scope stay documented. R-14/R-16 remain in
    `SCENE_ADVANCED` (R-16 is closed for the viewing surfaces by amendment
    22, D81).

22. **Auto-fit frame for viewing surfaces and a unified Live status (amendment,
    D81).** Viewing surfaces no longer draw a sparse scene into a corner of the
    full grid: the TV, the read-only scene viewer and every `ScenePreview` frame
    the map by its visible content, while the editor and GM-RUN keep the full
    grid because they author and run coordinates. Why content rather than the
    grid, and why a hybrid: the owner's decisions of 2026-12-18 chose all
    viewing surfaces plus GM previews except the editor (Q1), the visible
    content plus a one-cell margin with a 4:3 fit on the TV and a 6×6-cell
    minimum frame (Q2), and static geometry as the base frame with tokens only
    expanding it (Q3): a frame that shrank whenever a token moved back inside
    would breathe during combat, and an empty full grid wastes most of the
    screen. The engine is pure and lives in `src/lib/scene/fit-view.ts` (468):
    `flatContentBounds` returns `static` (shapes through `primitiveBounds`,
    matrices and half a `width` stroke included, plus area/zone labels) and
    `dynamic` (visible tokens with their square, HP/turn/hidden ring and
    label); `skewContentBounds` projects the flat AABB through the 30° skew
    matrix; `dioramaContentBounds` in `diorama.ts` measures the **actual
    projection** of the drawn geometry (variant A — floor, curves, walls,
    labels and token standees, not the projected flat AABB, which would
    overstate a diagonal ring), with static geometry and token standees apart;
    `fitViewBox` adds the 1-cell (40 px) margin plus a 6 px safety pad, enforces
    the 6×6-cell (240 px) minimum frame centred on the content, expands the
    shorter side from the content centre for `fitAspect` (the TV's 4/3,
    including tall scenes, where side margins are accepted), rounds to
    hundredths and returns `null` for empty content; `fitFrameAspect` returns
    the frame aspect from the same calculation; `fitFrameKey` is `scene.id` plus
    the static-bounds signature, not `rev`, so a token drag never resets the
    frame; `unionFitBounds` returns the previous object while everything fits.
    The hybrid hook `useSceneFitFrame` (79) renders the base frame on the first
    paint (SSR included), lets tokens expand it and never shrink it until the
    scene or static geometry changes or the content becomes empty. `SceneSvg`
    and `DioramaSvg` take optional `fit?: 'grid' | 'content'` and `fitAspect`
    (the default `grid` is byte-identical to the previous full-grid viewBox;
    `cropViewBox` still wins over auto-fit; `data-fit="content"` appears only
    in content mode), and `SceneCanvas` takes `fit` (default `grid`) and passes
    it to `SceneSvg`, while GM-RUN (`SceneRunCanvas`) renders `SceneSvg` without
    `fit`; flat labels, the skew label frame and the diorama label
    layout use the new frame so labels are fitted and decluttered inside it,
    and hidden tokens are absent from the TV/player allowlist and skipped by
    the diorama, while the GM flat preview draws them with a marker (and their
    wider hidden ring) like any token. Surfaces: the TV `/display`
    (`display-screen.tsx`: flat, skew and diorama with `fit="content"` and
    `fitAspect={4/3}` in the existing `aspect-[4/3]` frame), `SceneViewer`
    (read-only `fit="content"`; its frame `aspectRatio` follows the frame and
    falls back to `cols/rows`; pan/zoom/readOnly are preserved),
    `ScenePreview` everywhere (gallery cards, overview rows, location map tiles
    with `hideTokens`, location viewer composite; GM record and player
    allowlist), while the editor (`SceneCanvas` without `fit`), GM-RUN
    (`SceneRunCanvas`) and the boolean preview keep their existing behaviour.
    Empty content falls back to the full grid. R-16 (`dioramaViewBox` full-grid
    frame) is closed for the viewing surfaces; R-14 (LOD/labels) remains in
    `SCENE_ADVANCED` G3. No schema, API or portable change (scene v9, API
    1.14.0, portable 5.7, `data:upgrade` target 9). **UI:** the TV header
    controls follow one standard row — an h-8 `rounded-md` «В эфире»/Live
    status pill (`LiveBadge`), `outline icon-md` 32×32 buttons and h-8
    `rounded-md border p-0.5` theme/view groups with `icon-sm` buttons and
    16 px icons. The visible «Выбрано мастером»/Chosen-by-the-GM badge is
    removed; the view buttons stay `disabled` under a GM override and the lock
    is explained only in `title`/`aria-label` (`display.viewByGm` and
    `display.viewByGmHint`), with `data-testid="display-view-by-gm"` and
    `data-overridden="true"` on the wrapper. Both meanings of «В эфире» stay:
    the TV's `display.live` is the link/connection status, while
    `scenes.onAir*` is the scene on the table display. The deprecated
    «На ТВ»/«На экране» wording is replaced: the library shows one indicator in
    the counter row (`● В эфире: km2 · 14 / 200` or `● Не в эфире · …`) and
    scene/location cards lose their badges (the active card keeps its ring and
    the activation button its `aria-pressed`/title); the location overview has
    one pill in the «Сцены в локации» section header, the active tile a green
    ring and `aria-current`, the active row and selected-scene panel
    highlight/ring and `aria-current` with «Показать» hidden, and the read-only
    `LocationViewer` one indicator in its header; the scene editor's Scene
    panel shows «В эфире»/Live, its back button is `ChevronLeft` (16 px,
    `aria-hidden`) plus «К сценам»/Back to scenes (`scene-editor-back` kept, no
    raw `←`), and GM-RUN keeps one header badge (`● В эфире: name` / `○ Не в
    эфире`) while both scene lists show a green dot for the live scene and a
    highlight + `aria-current` for the currently opened one, with no text
    badge. i18n: new `scenes.onAir`, `onAirNamed`, `onAirScene`,
    `notOnAir`, `showOnAir`, `showOnAirNamed`, `activeOnAirNamed`,
    `mapTileOnAir`, `display.viewByGmHint`; removed `scenes.onTv`, `onTvNamed`,
    `onTvScene`, `notOnTv`, `onScreen`, `showOnScreen`, `activateNamed`,
    `activeNamed`, `showNamed`, `mapTileOnTv`; 2 108 keys per dictionary (EN
    `f88a0f70…`, RU `ea4829e8…`, 559 `scenes.*`). Verified by `fit-view`
    (18), `fit-view-examples` (11; flat sparse 2.89× / Arena 0.95× /
    Occlusion 0.84× / Texture 0.86×; diorama variant A sparse 3.33× /
    Arena 1.41× / Occlusion 0.94× / Texture 1.07×), `diorama-fit-view` (12),
    `use-fit-view` (6), `scene-svg-fit` (12), `scenes-on-air` (5),
    `location-on-air` (5), `gm-run-scenes-on-air` (2) and the updated
    display/location/GM-RUN/panel/preview/viewer suites; the visual specs
    assert the new frame, controls and statuses and their PNG baselines are
    re-shot in the SCENE_TV stage (the exact re-shot list and final counts are
    in the SCENE_TV tracker journal §11). Known limits: the editor and GM-RUN
    intentionally stay on the full grid; an expanded hybrid frame does not
    shrink back until the scene/static geometry changes or the content becomes
    empty; the 6×6 minimum frame can leave an empty margin around tiny content;
    the skew frame projects the flat content AABB (conservative, may include
    empty corners); the diorama frame excludes grid corners and hidden tokens
    (the GM flat preview counts the hidden tokens it draws, with the wider
    hidden ring);
    the full-grid `dioramaViewBox(scene)` remains the default for callers that
    do not pass `fit`; the target-TV manual check (3 m, 30 poll cycles) and the
    final full visual run stay with the owner, as does R-14.

23. **SCENE_TAILS: toast close name, test-side flake fix, door-link
    completion, texture budgets and Edge instrumentation (amendment, D82).**
    This amendment closes the small SCENE_WORKFLOW tails and the Edge
    dev-mode warning without a schema, API, portable or data-baseline change.
    **Toast close button.** `ToastClose` in `src/components/ui/toast.tsx` is
    an icon-only button, so a visible toast had no accessible name and axe
    reported `button-name`. Why an existing key and a default in the kit: the
    toast is rendered by the shared UI kit in both locales, and `common.close`
    already carries «Закрыть»/“Close”; `ToastClose` now sets
    `aria-label={t('common.close')}` before `{...props}` so a caller can
    override it, and the `X` icon is `aria-hidden="true"` so the name is not
    read twice. `toaster.tsx` is unchanged (`Toaster` already sits inside
    `LanguageProvider`); `ToastClose` now requires `LanguageProvider`, like
    `DialogContent`/`SheetContent`, and the look is unchanged. The rule is
    pinned by `tests/unit/toast-a11y.test.ts` (2): jsdom, the real `Toaster`
    in EN and RU, a visible toast, the `aria-label`/`aria-hidden` check and
    the real axe `button-name` rule (core resolved through the declared
    `@axe-core/playwright`; no new dependency, `knip --include unlisted` exits
    0); removing the `aria-label` makes the test fail.
    **`locations-overview` flake.** The application was not changed: both
    races were in `tests/visual/locations-overview.spec.ts`. Auto-layout is
    optimistic (`commitList` and a PATCH) while the test's `GET /scenes` could
    finish first (trace `eff8d`: GET 2 ms before the PATCH for Delta
    `48,16` → `24,16`), so the saved placements are polled with `expect.poll`
    before the snapshot; after typing X/Y the fields hold the draft while the
    tile is still in the old cell (trace: mouse down before the 147 ms
    `PUT (16,1)` finished), so `expectEastAt(x,y)` waits for the tile
    `aria-label` (built from the real `placement.x/y`) before each drag.
    Assertions, timeouts and retries did not change; 20/20 under 20 CPU hogs,
    25/25 `--repeat-each=5`, a 500 ms PATCH delay 2/2 (2 failed before).
    **Door-link completion.** When the second PATCH of a pair fails, the first
    portal stays; a repeat used to skip the pair as `already-linked`, leaving
    a one-way portal forever. Now a neighbouring pair with exactly one
    unlabelled forward portal whose target is the neighbour and whose anchor
    equals the planned door point (`EPSILON`), with no reverse portal, is
    planned as `mode: 'complete'`: only `reversePortal` is added to the target
    scene, the existing portal is never PATCHed, rewritten, duplicated or
    removed. A labelled manual portal (even at the door point), a different
    anchor, edge or target, a reverse portal or two or more portals between
    the scenes stays `already-linked`; the 20-portal limit gives a new pair a
    slot in both scenes and a completion only in the target; after a
    completion a repeat is `already-linked`/“0 new”. The confirmation dialog
    marks completion rows with `data-mode="complete"` and the
    `door-link-complete` badge; the done toast uses `doorLinksDoneComplete` as
    its description, `doorLinksPartial` appears as soon as at least one PATCH
    was saved, and the `scenes.doorLinksDesc` text explains the completion.
    i18n adds `scenes.doorLinkComplete` and `scenes.doorLinksDoneComplete`;
    both dictionaries are **2 110** keys (EN `4a576808…`, RU `a2ac0b18…`, 561
    `scenes.*`). Known limit: an unlabelled manual portal placed exactly at
    the planned door point is indistinguishable from an automatic one and is
    completed with a reverse portal; labelled or otherwise placed manual
    portals are untouched. The `pair` flow, manual-portal protection, limit
    and idempotency of D78 are unchanged.
    **Budgets.** `texturePatterns.prefix` was a dead option (the defs
    component builds the ids), so it is removed: `texturePatterns(texture,
    options)`, `surface-texture.ts` 688 → 687/800, `scene-texture-defs.tsx`
    passes no `prefix`, `surface-texture.test.ts` is updated. `-tex-wall`
    does not exist in `tests/support/scene-arena.ts` (the arena walls are open
    polylines); `wallHatchPattern` is not dead code — closed flat walls are
    filled with it — only its pattern def is declared on every flat map, a
    harmless def. `scene-svg-texture.test.ts` stays 398/400; the support
    fixture `tests/support/scene-texture.ts` (804) is outside the app budget
    because `systems:check` covers `src/` only; `knip --include unlisted`
    exits 0.
    **Edge instrumentation.** `next dev --turbopack` compiled `instrumentation.ts`
    for Edge too and pulled the Node-only graph (`node:fs`/`node:path` through
    `trash.ts`, `BroadcastChannel`, `process.*`) into the Edge build through
    the top-level dynamic imports and `process` references, even though
    `register()` returned early on `NEXT_RUNTIME !== 'nodejs'`: on a clean
    `DCS_DATA_DIR` it printed 70 unique Edge warnings (140 with repeat) while
    the server still started. Why splitting the module: Turbopack folds the
    runtime condition in `src/instrumentation.ts` and does not descend into a
    module imported only inside the Node branch, so `instrumentation.ts` is
    now a 23-line router (`NEXT_RUNTIME !== 'nodejs'` → return; dynamic import
    of `./instrumentation-node`; `await registerNode()`) and
    `src/instrumentation-node.ts` (152) holds the unchanged Node-only work
    (env validation, LAN warning, TOTP key check, startup maintenance, mail
    worker, memory watchdog, daily sweep). After the split the same dev run
    prints 0 Edge warnings, the startup logs are intact and `/api/health` and
    `/` answer 200; a clean production build after the split succeeds
    (`next build` exit 0 after removing the stale `.next`), and the final
    verify, smoke and full visual run are in the SCENE_TAILS journal. `tests/unit/instrumentation-runtime.test.ts` (4) pins the
    runtime choice (edge/no env → no Node load; Node → awaited startup) and
    `tests/unit/instrumentation-node.test.ts` (2) pins the startup order and
    that the daily tick runs every cleanup. Known limits: the toast close
    button cannot be used outside `LanguageProvider`; the `locations-overview`
    fix is in the test, so a future UI change that delays PATCH completion
    further must keep the tile-based waits; the door-link completion relies on
    an unlabelled portal at the exact door point; the Edge fix removes the
    warnings but does not add an Edge runtime path (there is still no Edge
    route that needs Node-only startup).

24. **SCENE_ADVANCED: adaptive LOD, shared label layout (R-14), vertex
    editing, layers, export, templates, duplicate and clipboard (amendment,
    D83).** This amendment implements the selected no-bump track: G3 (LOD +
    R-14 labels), G4 (full vertex editing) and the full G5 (layers; current
    view SVG/PNG export; built-in and user templates; duplication without
    portals; cross-table copy/paste with link stripping). Scene schema stays
    v9, API 1.14.0, portable 5.7 and `data:upgrade` target 9; the display and
    player allowlists, their `ETag` and the scene summaries do not gain a
    field. R-16 was already closed for viewing surfaces by D81; R-14 is closed
    here; R-11 `width` for rect/ellipse/polygon/closed arc remains a later
    `v11` bump and G2 token groups are a future scene v10 bump, while G1
    (nested groups) and G6 (conditions/auras/token shapes/backgrounds/roles)
    are removed from the track.
    **Adaptive LOD.** `curve-sampling.ts` (216) and `scene-lod.ts` (166)
    choose the sample count of ellipses, arcs and cubics so the chord sagitta
    stays within **0.35 px** of the silhouette; the profiles are `FLAT` and
    `HIT` (scale 1), `DIORAMA` (scale √1.5 for the isometric stretch) and
    `KNIFE_TARGET` (0.5 px, 8–32 steps, only for targeting old ellipses). Caps
    are 8–128 (ellipse), 8–96 (wall ellipse), 2–512 (arc), 1–256 (cubic);
    ellipse steps are rounded up to multiples of 4 so the cardinal points and
    AABB extrema stay exact. A scene-wide budget of 4096 wall-ellipse steps
    (`wallEllipseStepCap`) caps extrusion — 40 steps per wall at 100 walls, 13
    at 300 — and hit flattening uses 0.00875 cells. The profile is a pure
    function of geometry and fixed px/cell (no DPR, time or randomness), so
    snapshots stay deterministic; `arc`/`path`/CSG data and strict validation
    do not change. Against baseline `e1592014` on the same stress fixture:
    arena 356 nodes / 57 657 B / 11.6 ms (base 58 102 B / 12.2 ms), stress 240
    shapes 73 625 → 36 373 nodes (−50.6%), walls 18 394 → 9 096 (−50.5%),
    markup 8 596 174 → 4 246 797 B (−50.6%), render 1309.8 → 816.5 ms in a
    noisy run (−37.7%; 595.9 ms quiet, −54.5%); flat did not change and the
    silhouette deviation is ≤0.35 px (before: a 7.5-step ellipse 0.780 px,
    arcs 0.41–0.45 px). The 48/32/8 fixed sampling survives only where it is a
    fallback (`primitivePolygon`'s 32-gon default for the legacy
    polygon-clipping knife path), not in diorama rendering, hit-testing or
    knife targeting.
    **Shared label layout (R-14 closed).** `label-layout.ts` (790) is a pure
    layout shared by flat and diorama: wrap by words and hyphens to 2 lines
    (tokens, zones, walls, doors; 3 for labels), shrink the diorama font by
    0.85 steps to the floor `max(9 px, 0.6 × fontSize)` inside a 9-cell
    (360 px) width limit, never shrink flat text, then truncate with «…» and
    keep the full text in `aria-label`, SVG `<title>` (only when wrapped or
    truncated) and the inspector. Priorities are focused → tokens →
    zones/labels → walls/doors; placement tries vertical shifts first (as
    before), then horizontal shifts (up to 8 steps each way) and four diagonal rings
    (up to 8), with leaders within the frame; vertical shifts keep the
    previous `OCCLUSION.labelSearchSteps` cap. Labels are never hidden: a placement that does not fit stays at its
    anchor without a leader and is counted as `unplaced`; wrapped/truncated/
    moved/unplaced states are exposed as `data-label-*` attributes. A label
    with a matrix keeps its drawn box and is not wrapped or shrunk; zone
    labels stay horizontal. Flat rendering moved to `scene-flat-labels.tsx`
    (182) and `scene-label-text.tsx` (59), so `scene-svg.tsx` shrank 727 → 663;
    `occlusion-labels.ts` is now a wrapper (198) over the shared layout and
    `diorama-svg.tsx` is 743; `fit-view.ts` reuses `LABEL_EDGE_PAD`.
    **Vertex editing.** `ops/vertex-edit.ts` (736), `vertex-arc.ts` (300),
    `vertex-path.ts` (538) and `vertex-path-add.ts` (403) expose a pure API
    (`describeVertexHandles`, `hitTestVertexHandle`, `hitTestVertexTarget`,
    `moveVertexHandle`, `nudgeVertexHandle`, `addVertexAt`,
    `deleteVertexHandle`, `setPathArcFlags`) for polygon/polyline, v7 `path`
    (L/C/A) and `arc`; rect/ellipse/label keep resize/inline editors. Handles
    are computed in world coordinates under the v8 `matrix` and the pointer is
    mapped back through the inverse matrix, so rotation/scale/skew do not
    flatten handles and never rewrite local geometry. Polygon/polyline
    vertices snap to 0.5 and clamp to the grid (a legacy off-grid neighbour
    stays untouched; clamped world-bounds candidates are rejected); `path` and
    `arc` stay off-grid and clamp to the grid. Add/delete work on an edge with
    the existing minimums (polygon ≥3, polyline ≥2); `path` adds anchors by L
    projection, C de Casteljau split or A by angle, and deletes an anchor by
    joining neighbours with an L (C/A deliberately degrade) or a control pair
    by turning the segment into L (open ≥1 segment, closed ≥2 segments and ≥2
    anchors, pure-L closed ≥3 anchors). `arc` edits centre, `rx`/`ry` and the
    two end angles; angles normalize to `0 ≤ start < 360` and a positive sweep
    of 0.5…359.5°, the minimum radius is 0.5 and `closed`/`width` are kept. A
    `path` `A` segment exposes `largeArc`/`sweep` flags (no second full-ellipse
    editor). The strict parser validates every candidate, the 600-point scene
    budget and 32-contour/256-segment path limits are enforced, and a rejected
    or no-op call returns the same `scene` reference so the controller adds no
    undo step; CSG results (`path`/`arc`) are edited as ordinary geometry
    (undo is snapshot-based, there is no operation tree). `arc` has no
    add/delete and a matrix candidate at the canvas edge is a no-op. The UI
    lives in `scene-vertex-edit.ts` (427), `scene-vertex-overlay.tsx` (207),
    `scene-vertex-menu.ts` (129) and `use-scene-vertex-edit.ts` (419): vertex
    handles replace the transform frame for a single vertex kind, while a full
    group or multiple selection keeps the transform frame; a drag is computed
    from the record at pointerdown and commits one `onChange`/undo on release,
    Escape/`pointercancel` discard the preview; hit radius is 12 px desktop /
    24 touch, double-click edge tolerance 16/28 px, arrows nudge 0.5 (Shift
    2.5), and menu/keyboard actions cover add, delete and A flags with
    localized labels and hints.
    **Layers.** `scene-layer-model.ts` (465), `use-scene-layers.ts` (535)
    and `scene-layers-panel.tsx` (582) add the fourth inspector tab **Layers**
    beside properties, scene and initiative. The model is the array order
    (top row drawn above): a flat `groupId` group of ≥2 members is one
    collapsible block at its topmost member, and moving it assembles its
    members as a block while keeping their internal order; tokens form a
    separate section whose order is data order (their depth on the map remains
    position/occlusion). Selection is synchronized with the canvas; Ctrl/Cmd
    toggles one item, Shift selects a range, Space toggles, Enter collapses a
    group, `+`/`−` and Alt+arrows move, Alt+Shift+arrows move to front/back,
    buttons cover ±/front/back and copy/paste; roving tabindex, `aria`
    labels, scroll-into-view and the 300 primitive + 64 token limits are
    supported. One call is one mutation/undo. There is no hide, lock, rename
    or effect: layers are z-order and selection only, with no schema change.
    **Export.** `export-plan.ts` (371), `export-svg.ts` (579) and
    `components/scene/scene-export.ts` (406) export the **current view**
    (flat, skew or diorama) from the rendered `SceneSvg`/`DioramaSvg` as a
    standalone SVG or PNG; the dialog renders the chosen view in a hidden
    container and serializes that DOM, so background, grid, textures, labels,
    HP and token stacking match the screen. File names are
    `{name}-{view}.{ext}` after sanitization (64-char base, Windows reserved
    names, 80-char title). PNG defaults to 2×, the dialog offers 1×/2× and the
    plan accepts 0.25–8×, capped at 4096 px per side and 16 Mp
    (`pngRasterSize` may reduce the scale); the background is the scene
    colour, `transparent`, or a validated CSS colour. Hidden GM tokens
    (`visible:false`) and their labels/leaders are removed, HP is drawn only
    with `showHp`, editor artifacts (selection, transform frame, ghosts,
    hidden markers, aura mask), transient state (`data-focused`, `data-dimmed`,
    …) and focus opacity are cleaned; `buildStandaloneSvg` adds `<?xml…?>`,
    `xmlns`, `width`/`height`/`viewBox`, `role="img"`, `aria-label`,
    `<title>` and the system font stack (`Inter`/`Manrope` if installed, else
    sans-serif). Forbidden tags (`script`, `foreignObject`, `iframe`,
    `object`, `embed`, `image`, `use`, `a`, `style`, form/media tags, …),
    link/action attributes (`href`, `src`, `xlink:href`, `action`, …), `on*`
    handlers, external `url()`, `javascript:`/`vbscript:`/`data:` URIs and
    `expression()` are removed and the result is re-checked (`unsafe-svg`).
    PNG rasterization is Blob URL → `Image` → `<canvas>` → `toBlob('image/png')`;
    `SceneExportError` codes drive localized toasts, `AbortSignal` cancels and
    a `<a download>` saves the file. Everything is client-side: no server
    round-trip, no new dependency, no external fonts or resources; only the
    current view is exported (no portals, initiative, other scenes or whole-map
    composition).
    **Templates, duplicate and clipboard.** `templates.ts` (767) ships five
    built-in v9 presets — Empty (24×16, off), Room (24×16, soft), Corridor
    (24×8, off), Arena (24×24, strong), Camp/tavern (24×16, soft) — validated
    through a strict trial scene parse and within all limits; IDs are stable
    and UI labels are localized by ID. `user-templates.ts` (388) stores up to
    20 user templates per table in `localStorage` under
    `dcs:scene-templates:<partyId>` (envelope v1, `tpl_` + 10 Crockford, name
    ≤80, description ≤160); reads never throw (broken JSON, a future/foreign
    version, blocked storage and invalid records give an empty list or skip
    the record), token links are stripped and portals/initiative are never
    stored. Both materialize fresh `sp_`/`tk_`/`grp_` ids and drop singleton
    groups. A scene is created from a template in two ordinary calls —
    `POST /scenes` (name/grid/background/texture) and `PATCH` content with
    `If-Match` — and a failed PATCH deletes the empty scene; in a location the
    template's grid must fit the canvas while cell unit/size and background
    follow the location. `duplicate-scene.ts` (245) builds `{name} (copy)` with
    new primitive/token/group ids, remapped initiative rows and `turnTokenId`,
    keeps `memberId`/`characterId` (a PC sheet conflict drops the copy's
    link), copies **no portals**, starts with `visibleToPlayers: false` and is
    placed into the same location/chapter by the UI. `clipboard.ts` (394)
    copies the selection to JSON `{kind:"dcs-scene-clipboard",version:1,
    primitives,tokens}` in z-order (system clipboard plus an in-memory
    fallback; Ctrl/Cmd+C/V), pastes at the z-end with new ids and remapped
    flat groups, strips `memberId`/`characterId` when `sameTable` is
    false/unknown or on a PC sheet conflict, shifts then clamps into the
    grid, enforces 300/64/600 atomically, strict-parses the result, and never
    copies portals, initiative or parent links. `use-scene-clipboard.ts` (236)
    remembers the source table and toasts how many links were stripped;
    `use-scene-scene-actions.ts` (495) and the create/save-template/export
    dialogs wire the UI.
    **i18n, tests and budgets.** The scene domain has 662 keys: 579 stay in
    `scenes.{en,ru}.ts` and 83 moved to the new `scenes-g5.{en,ru}.ts` so the
    domain file stays under 800 lines; both dictionaries are **2 211** keys
    (EN `7b01233e…`, RU `5e82be63…`), pinned by `i18n-split-equivalence`.
    New unit files: 44 in `tests/unit/scene/` (LOD/curve sampling, label
    layout/dense fixtures, 8 vertex-edit suites, 13 G5 core suites and the
    G4/G5 UI suites), fixtures under `tests/support/` (`scene-lod-*`,
    `scene-label-*`, `vertex-edit-shapes`, `scene-*-fixtures`, harnesses) and
    8 visual specs (`scene-vertex-edit`, `scene-layers`, `scene-export`,
    `scene-templates`, each desktop + tablet; 13 tests) with 16 new PNG
    baselines (7 vertex + 9 G5) and 45 re-shot existing frames (editor four
    tabs/Scene panel, LOD/labels in diorama/TV/previews, vertex handles
    instead of transform frames, plus the `/docs` map and CSG result frames after
    the D83 docs/UI updates), bringing the tracked set to 304 host + 196
    plugin PNGs. `test:layout` adds a ratchet exception for the parked
    `visual-ai-review.test.ts` (542 lines, may only shrink; the Image AI
    review is disabled by owner decision). New modules stay under 800 lines
    (`label-layout` 790/800, `templates` 767/800); the only scene ratchets
    remain `ops/edit.ts` 1156/1176 and `scene-canvas.tsx` 839/911;
    `scene-editor.tsx` is 716 and `use-scene-editor.ts` 736. The dead-code
    gate is green at 3 906 exports (used 2 973, dead 4 — allowlisted
    `plugin-api`, export-only 704, test-only 225/225): the three dead D83
    exports were removed, `arcStepsForSweep` became test-only, and
    `TEST_ONLY_MAX` was raised 178→225 for 48 public-API test sims (lowering
    the cap is debt). The exact verify/visual/eol counts are in the
    SCENE_ADVANCED tracker journal §11.
    **Known limits.** Export uses system fonts only (web fonts are not
    embedded, so another machine may substitute glyphs), PNG needs a browser
    canvas and is visually verified rather than pixel-pinned, hidden GM tokens
    are excluded by design, and only the current view is exported. User
    templates live only in this browser on this device (per table, at most 20,
    cleared with site data; no sharing, backup or transfer to another device).
    A duplicate keeps sheet/member links, drops portals and starts hidden; a
    duplicated linked PC drops its link if the sheet already has a linked PC.
    Copy/paste strips links whenever the source table cannot be confirmed
    (foreign or unknown system clipboard) and on a PC conflict, cannot copy
    portals/initiative, rejects a snapshot larger than the target grid and
    enforces limits atomically. LOD changes only render/hit samples:
    silhouette deviation is bounded by 0.35 px, a dense wall-ellipse scene is
    capped by the 4096-step budget (so the smallest ellipses lose a little
    detail), and CSG/knife fallbacks keep their fixed sampling. Labels use
    conservative estimated widths without DOM metrics, 2D placement stops
    after 8 horizontal/diagonal steps and may leave a label `unplaced` at its
    anchor; flat text is never shrunk (truncated instead), matrix labels are
    not wrapped/shrunk, and labels remain limited to 2 lines (3 for labels). Vertex editing has no
    add/delete for `arc`, `path` `A` only toggles `largeArc`/`sweep` (no
    full-ellipse editor), deleting a `path` anchor degrades C/A to L, a matrix
    candidate at the canvas edge is a no-op, and only the moved polygon vertex
    is snapped (legacy off-grid neighbours stay). Layers are z-order and
    selection only: no hide/lock/rename, and token order is data order, not
    manual z. R-11 `width` for rect/ellipse/polygon/closed arc remains a v11
    item; G2 token groups are a future scene v10 bump; G1/G6 are removed from `SCENE_ADVANCED`.

25. **Token groups in scene v10 (amendment, D84).** This amendment implements
    the selected G2 direction only: tokens can be grouped into **flat,
    homogeneous** token groups, and no nested groups (G1, removed from
    `SCENE_ADVANCED`) or R-11 `width` for rect/ellipse/polygon/closed arc
    (still a later v11 item) are added. A token gets an optional `groupId`
    (`grp_` + 10 Crockford characters, the same `SceneGroupId` as a primitive
    group), and `SCENE_SCHEMA_VERSION` becomes **10**. There is no `groups[]`
    registry, nesting or group object: membership is the field on each
    participant. The same `groupId` may not be shared by primitives and
    tokens — the strict scene parse and the merged PATCH scene answer `400
    invalid_payload` with `groupId cannot be shared by primitives and tokens`;
    an invalid token group id is `400` `token.groupId is invalid`. A singleton
    token group is syntactically valid (ops clean it); the 300/64/600 limits
    are unchanged, and `matrix`/`texture` stay forbidden on tokens. The
    reader upgrades v9 through `upgradeSceneV9` (identity v9→v10; a v9 record
    carrying `token.groupId` is rejected, because the field did not exist in
    v9), v8→v10, v7→v10, v6→v10 and v5→v10 chain through the existing
    texture/matrix/path steps and reject `token.groupId` in old records.
    **Versions and offline data:** API **1.15.0**, portable **5.8**,
    `data:upgrade` target **10** and OpenAPI **1.15.0** (v10); `data:upgrade`
    treats 9→10 as identity (`rev+1`, fresh `updatedAt`, `.bak`), 8→10 adds
    `texture: 'off'` and keeps the matrix, 7→10 adds no matrix, 6→10 converts
    the v6 path and 5/4/1–3 chain to 10; v10 is a no-op validated for
    `texture`, matrix/world bounds, portals and homogeneous groups, v11+ is a
    newer-version error, and the report's scene details gain `tokenGroups`
    (the number of distinct token groups in the final scene). `data-baseline`
    is scene 10, and the preflight takes the expected version from the
    constant.
    **Operations.** `ops/token-group.ts` (145) adds `groupTokens` (≥2 tokens;
    a mixed selection returns `null`; a full existing group is a no-op;
    members move out of old groups and singleton leftovers are pruned),
    `ungroupTokens` (removes `groupId` from every member of the touched
    groups; mixed selection returns `null`; a no-op returns the same scene),
    `resolveTokenGroupSelection` (a grouped token selects its members unless
    `single`), `expandSelectionToTokenGroups` (adds missing members while
    keeping primitives and the selection kind), `tokenGroupMembers` and
    `pruneSingletonTokenGroups`. `ops/group-membership.ts` (125) generalizes
    `remapCopiedGroupIds`: a copied group gets a new `grp_` only when at
    least two of its members were copied, and a copied singleton loses the
    group. `ops/selection.ts` (379) replaces per-object clamping with
    `allowedShift`, the intersection of every selected participant's allowed
    dx/dy (primitives through `primitiveMoveBounds`, tokens by their cells):
    `translateSelectionInGrid` applies one 0.5-grid step to all, so a
    formation never squashes at an edge, and an impossible shift returns the
    same scene. `removeTokens` prunes token singletons and clears initiative,
    `updateToken` drops an undefined `groupId`, `duplicateTokens` remaps token
    groups (a copied linked PC loses its sheet link but keeps the group),
    `clipboard.ts` (368) remaps primitives and tokens separately so a mixed
    group cannot form, `duplicate-scene.ts` (227) remaps token groups, and
    `templates.ts` (763)/`user-templates.ts` (380) strip token groups via
    `templateToken` while keeping primitive groups. HP, initiative,
    `visible`/`showHp`, `manualVitals`, `memberId`/`characterId` and PC-sheet
    uniqueness remain per-token; `transformTarget` for tokens is still `null`,
    so token groups have no resize/rotate handles and are moved only.
    **Editor and delivery.** In a stack, a plain click cycles single tokens,
    Alt+click steps to the next single token alone (from the second when none
    of the stack is selected), Ctrl/Cmd+click picks the top token without
    cycling, and Shift+click toggles the top group (Ctrl/Cmd+Shift — only the
    token); a single token under the cursor selects its group on a plain click
    (Ctrl/Cmd or Alt picks only it; Shift toggles the group, Ctrl/Cmd+Shift —
    that token); a selected group or multi-selection is not narrowed by a
    click; a marquee expands touched tokens to full groups; a group in a stack
    or a partial group is reachable by marquee, Shift+click or “Select group”
    in the context menu (right-click/`⋯`) or the inspector/token-panel group
    actions. Group/Ungroup and Ctrl+G / Ctrl+Shift+G work for tokens; dragging
    a group or pressing the arrow keys moves all members with the shared clamp
    (0.5 cells), one gesture/step is one undo; the second toolbar row shows the
    group size or the mixed-selection hint, and the inspector shows “Group (N)”
    and the group actions; a mixed primitive+token selection disables
    Group/Ungroup and shows the hint row (Ctrl+G / Ctrl+Shift+G show the toast
    without changes); GM-RUN shows the group label but stays read-only for
    grouping. Draft restore follows the bump: v5–v9 drafts are upgraded to
    v10 (`upgradeSceneV9` for v9, strict v10, v11+ future; `token.groupId` in
    a v9 draft is corrupt), with the draft tests split for the 400-line layout
    and passing 98 tests. Renderers,
    occlusion, `toDisplaySceneView`, `toPlayerSceneRecord`, the render model
    and the display/player payload never receive a token `groupId` (the token
    mapping is field-by-field; a primitive `groupId` is forwarded as before),
    hidden tokens are filtered individually and hidden-token initiative stays
    server-side, so the TV/player output and its visual expectations do not
    change. Portable 5.8 writes v10 and keeps token `groupId` as written;
    import accepts 5.0–5.8 (5.8 as v10, 5.7 through `upgradeSceneV9`, 5.6
    through `upgradeSceneV8` with `texture: 'off'`, older versions chained);
    a token `groupId` in a 5.0–5.7 file is `invalid_table`, a 5.8 file
    without `texture` is `invalid_table`, and a 5.8 file with an invalid or
    mixed group is refused by the strict scene PATCH as
    `scene_restore_failed`. New unit suites cover strict v10 and the mixed
    error, the upgrade chain, `data:upgrade` 9→10 and v10 no-op, the token
    group ops and common-clamp move, duplicate/clipboard/templates,
    portable 5.8 and 5.7→v10 import, OpenAPI 1.15.0 and the display/player
    payload boundary. The UI stage adds nine host unit files and two visual
    specs (`scene-token-groups.spec.ts` desktop 4, `.tablet.spec.ts` 1) with
    five new PNGs and 8 re-shot existing frames (GM-RUN desktop 3 + tablet 2,
    occlusion GM-RUN, editor multiselect, `/docs` map); the dictionaries are
    2 217 keys per locale (`scenes.*` 585 = 579 + 6, `scenes-g5` 83; EN
    `4a8926a1…`, RU `70b357be…`). Final gates: verify exit 0
    (`verify-20261219T040508.log`, build `4e0839e-mxtwbu2b`, smoke 100/100;
    unit 830 passed / 2 skipped of 832, 7 210 tests; eslint 0/217); deadcode
    3 923 (used 2 990, dead 4, export-only 704, test-only 225/225); dedupe
    117/2 137; eol 2 538; full visual 760 → 756 passed / 4 skipped (8.8m);
    309 host + 196 plugin = 505 PNGs.
    **Known limits.** Token groups are flat and homogeneous only: no nested
    groups (G1 removed), no mixed primitive+token group, no separate group
    object or group matrix. Token groups have no resize, rotate or skew
    handles — only a common move; rotating a formation by 90° is backlog, and
    R-11 `width` for rect/ellipse/polygon/closed arc remains a v11 item. HP,
    initiative, visibility, `showHp`, `manualVitals`, PC links and the token
    stack stay per-token, so grouping changes only selection and translation.
    The strict parser accepts a singleton token group (ops prune it; a
    hand-edited file may contain one and is not rewritten by `data:upgrade`).
    Only scene v10 is writable (an explicit `v: 9` in PATCH is `400`); older
    files need the offline upgrade. The display/player payload and allowlist
    are not extended — token `groupId` is deliberately dropped there — and the
    TV/player visuals are unchanged. Final counts: 5 new + 8 re-shot PNGs, 309 host / 505 total;
    deadcode 3 923 (test-only 225/225), eol 2 538, visual 760 → 756/4.

26. **Wall thickness on every shape in scene v11 (amendment, D85).** This
    amendment closes R-11 and the `SCENE_ADVANCED` track (G7): the optional
    `width` (0.1–2 cells, default 0.24; a door without `width` draws 0.2)
    becomes available on `rect`, `ellipse`, `polygon` and closed `arc` as well
    as on the shapes that already carried it (`polyline`, open `arc`, any
    `path`, closed CSG paths), and `SCENE_SCHEMA_VERSION` becomes **11**.
    G1 (nested groups) and G6 (states/auras, token shapes, backgrounds, roles)
    stay removed; no other schema item is added.
    **Model and validation.** Every width-capable shape accepts a finite
    `width` in `0.1…2`; out-of-range or wrong-type values answer `400
    invalid_payload` with `…width must be 0.1…2`, and the 300/64/600 limits,
    the 0.5 local grid, `matrix`/`texture` rules and the label schema are
    unchanged (a `label` never stores `width`). Strict v11 accepts `width` on
    the new shapes, while strict v10/v9/… and the lazy upgrades v5–v10 reject
    it there (the field did not exist before v11). `upgradeSceneV10` is the
    identity v10→v11 and rejects a v10 record with `width` on a new shape;
    v9/v8/v7/v6/v5 chain to v11 through the existing texture/matrix/path
    steps, and `normalizeSceneRecord` reads v10–v5 lazily (v12+ is refused).
    **Versions and offline data.** API **1.16.0**, portable **5.9**,
    `data:upgrade` target **11** and OpenAPI **1.16.0** (v11). `data:upgrade`
    treats 10→11 as identity (`rev+1`, fresh `updatedAt`, `.bak`), 9→11 and
    8→11 (`texture: 'off'`) accordingly, 7→11 adds no matrix, 6→11 converts
    the v6 path and 5/4/1–3 chain to 11; a v10 scene carrying `width` on
    `rect`/`ellipse`/`polygon`/closed `arc` is an error (`width у rect
    допустим только с v11`), v11 is a no-op validated for `texture`,
    matrix/world bounds, portals, homogeneous flat groups and `width` 0.1–2,
    and v12+ is a newer-version error. The report's scene details gain
    `strokeWidths` (the number of primitives with an explicit `width` in the
    final scene); `data-baseline` is scene 11 and the preflight takes the
    expected version from the constant. Portable 5.9 writes v11 scenes with
    `width` as written; import accepts 5.0–5.9 — 5.9 is strict v11, 5.8 is
    upgraded to v11 by `upgradeSceneV10` with groups, matrix and texture
    preserved, `width` on a new shape in a 5.0–5.8 file is `invalid_table`,
    and `5.10+`/`6.0`/`4.1` are `unsupported_version`. The D84 debt is closed
    by test: an invalid or mixed token `groupId` in a portable 5.8 file is
    refused by the strict PATCH as `scene_restore_failed` (rather than being
    lost silently). Built-in templates materialize strict v11.
    **Operations.** `ops/stroke-width.ts` (55) holds `updatePolylineWidth`
    for every width-capable shape: it rounds to the 0.05 editor step, clamps
    to 0.1…2, maps a non-finite value to the maximum, and is a no-op for a
    label or a foreign id; `ops/edit.ts` (1 145/1 176, −21) and
    `src/lib/scene/index.ts` re-export it. `width` is preserved by transform
    (rotate/resize/skew), vertex editing, duplicate, clipboard, templates and
    scene duplicate; the knife gives cut wall/fill parts the source thickness
    (`knife-curves.ts` 800/800); a Boolean/CSG result does not inherit
    `width` (the v7 policy).
    **Rendering.** `surface-style.ts` (327) stays the single role-style
    source: `wallWidthCells` reads `width` from any shape (default 0.24, not
    scaled by a `matrix`), and `surfaceStyle` gives the flat stroke/dash and
    the diorama wall prisms the same thickness from `width`. The rule for
    whether a thickness is visible is `surfaceStyle(primitive).strokeWidth !==
    undefined`: `width` shows on `wall`/`door`, on `hazard`/`dash` contours and
    on open `polyline`/arc/path, while a plain closed fill stores it without a
    visual effect. A door without `width` keeps 0.2 and every default keeps
    0.24, so the TV, player and the existing baselines do not change at
    default widths. `diorama-world.ts` (566) builds prism/cube thickness from
    `wallWidthCells`; hit-testing and occlusion are unchanged (`width` counts
    in hit-testing only for open curves, as before); the display/player
    payload and the render model are not extended.
    **Inspector and drafts.** `fields.tsx` (286) adds `editableStrokeWidth`
    (the `surfaceStyle` criterion), `visibleStrokeWidth` (explicit `width`,
    else 0.24, else a door's 0.2) and `StrokeWidthField` (the existing key
    `scenes.strokeWidth`, min 0.1 / max 2 / step 0.05, `readOnly` → disabled);
    `properties-panel.tsx` (781/800) renders the field only where the
    thickness is visible — `rect`/`ellipse`/`polygon`/closed `arc` at
    `wall`/`door`/`hazard`/`dash`, `polyline`/open `arc` always, a `path`
    with an open contour or `wall`/`door`/`hazard`/`dash`, never a label, and
    the single field is hidden for a group selection. Hiding the field never
    drops a stored `width`: switching the role or `dash` back shows the value
    again. No i18n key is added or reworded — both dictionaries stay
    **2 217** keys (`scenes.*` 585, `scenes-g5` 83; EN `4a8926a1…`, RU
    `70b357be…`). `scene-draft-upgrade.ts` (200) upgrades a v10 draft with
    `upgradeSceneV10`, parses v11 strictly and treats v12+ as future; a v10
    draft with `width` on new shapes is corrupt; drafts v5–v10 restore to v11.
    **Tests and visual.** New host unit files: `scene-v11-width` (228, 6),
    `scene-v11-width-ops` (201, 8), `scene-v11-migration` (251, 7),
    `data-upgrade-scenes-v11` (392), `api/import-scenes-v59` (218),
    `scene-stroke-width-panel` (343, 13), `scene-stroke-width-fixture` (129,
    4); renamed contract suites `transfer-portable-v59` (376),
    `openapi-scene-v11` (375), `openapi-scene-v11-matrix` (229). The profile
    batches pass 42 files / 452 tests (core), 32 / 335 (data-upgrade), 14 /
    177, 36 / 311 and 12 / 98 (UI); `test:layout` is 731; `deadcode` is
    **3 926** exports (used 2 993, dead 4, export-only 704, test-only
    225/225, `TEST_ONLY_MAX` unchanged); `dedupe` 117/2 135; `knip` exit 0;
    `systems:check` 0; `eol:check` covers 2 552 tracked files (PNG are not
    counted). New `tests/visual/scene-stroke-width.spec.ts`
    (desktop 1) checks TV diorama prism thickness for `rect`/`ellipse`/
    `polygon`/closed `arc` at `width` 1.2 vs 0.24, TV flat `stroke-width` 48 vs
    9.6, and the editor field 1.2 on all four forms, 0.24 on the default and
    an edit 1.2→0.6 with PATCH and save; `scene-scratch-helpers.ts` is shared
    and `scene-walls-helpers.ts` moved to it. New host baselines (3):
    `scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png`;
    4 existing frames are re-shot (`scene-vertex-polygon{,-menu}-desktop-en.png`
    — a polygon wall with `role: hazard` now shows the thickness field;
    `scene-csg-result-desktop-en.png` — the CSG result is `hazard` too; and
    `docs-en.png` — D85 docs map). The visual set is 761 tests / 113 files
    (was 760/112); host PNGs 312 (desktop 184, mobile 80, tablet 48) + 196
    plugin = 508; full visual 761 → 757 passed / 4 skipped (8.9m). Final gates:
    `verify` exit 0 (`verify-20261219T061157.log`, build `1768972-mxu0uraf`,
    smoke 100/100; unit 837 passed / 2 skipped of 839, 7 303 tests; eslint
    0/217); deadcode 3 926 (test-only 225/225); dedupe 117/2 135; eol 2 552.
    **Known limits.** `width` is visible only where a stroke is drawn: a plain
    closed fill ignores it (the inspector hides the field there, the stored
    value survives a role/dash change), a Boolean/CSG result does not inherit
    it, hit-testing of closed shapes does not use it, and a `matrix` never
    scales it. G1/G6 remain removed; remaining backlog items live in
    `_BACKLOG.md`. R-11 is closed and D85 closes `SCENE_ADVANCED`.

## Consequences

- The display screen, the gallery and the player's viewer share one render
  model; the gallery/editor/player share `SceneSvg`, while the TV has the
  additional `DioramaSvg` (D61) and the skew projection of `SceneSvg` (D62).
  The player's viewer and the TV use the display adapter, so PC colour and HP
  are the same on both (D64). A new token field is added in the model, the
  render model and the adapters, and both renderers/visual specs catch a
  regression once.
- Surface textures stay a pure presentation of the render model: the scene
  stores one mode, the display payload and player summary carry it, and the
  renderers own the patterns. A new pattern surface is added in
  `surface-texture.ts` and the defs, not in the persistence, the allowlist or
  the scene parser; `off` remains the v8 look.
- Auto-fit is an opt-in presentation of the same render model: the pure
  bounds/fit functions live in the scene engine, the hybrid frame in
  `use-fit-view.ts`, and a new viewing surface passes `fit="content"` (plus
  `fitAspect` when it fills a fixed container); the default `grid` keeps the
  editor, GM-RUN and existing callers byte-identical.
- Adaptive LOD and the shared label layout are presentation too: the sample
  profiles live in `curve-sampling.ts`/`scene-lod.ts`, the placement in
  `label-layout.ts`; both are pure functions of geometry and fixed px/cell, so
  the same scene renders the same markup and nothing is written back to the
  scene, payload or portable data.
- Token groups are stored as one optional `groupId` on tokens, exactly like
  primitive groups: the membership model and the common-clamp move live in
  `ops/token-group.ts`/`ops/group-membership.ts`/`ops/selection.ts`, the
  display/player adapters drop the field structurally, and a new token group
  feature does not add a `groups[]` registry or a payload field. The one
  shared membership rule — flat and homogeneous — is enforced in the strict
  parser and in `data:upgrade`, so primitives and tokens cannot be mixed by a
  hand-edited file either.
- Wall thickness is a per-shape field on the same `width` the renderers
  already read: `wallWidthCells`/`surfaceStyle` stay the single source for
  flat and diorama, `ops/stroke-width.ts` is the single editor operation, and
  the inspector asks `surfaceStyle` instead of keeping its own rule. A shape
  with a visible stroke renders it; a plain closed fill stores the value
  without changing the picture, so the field is hidden there and `width` can
  never surprise a fill. The baseline, portable format and OpenAPI version
  move once more for v11, and the strict parser plus `data:upgrade` keep
  rejecting `width` on the new shapes in older records so a legacy file cannot
  become valid v11 by accident.
- Editor additions stay in the `scene` system and behind the existing scene
  API: vertex ops in `ops/vertex-*`, layer blocks in `scene-layer-model.ts`,
  export planning/building in `export-plan.ts`/`export-svg.ts`, templates and
  clipboard in `templates.ts`/`user-templates.ts`/`clipboard.ts`, duplicate
  planning in `duplicate-scene.ts`, and the local-only state (user templates
  in `localStorage` per table, paste memory) never enters `party.json`, the
  scene files, backups or portable export.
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
- **Bake transformed coordinates into local fields, or keep
  `rotation`/`scale`/`skew` as separate fields.** Rejected (D74c): baking
  loses the author's local grid and accumulates error on every gesture;
  separate fields make the order of application and reflection ambiguous and
  still need SVD for arcs; a `path`/`polygon` conversion loses `kind` and
  exact curves.
- **Render a transformed shape with an SVG `transform` on the element.**
  Rejected: `stroke-width`, dash and text would scale with the shape, while
  hit-test, bounds and CSG would live in another geometry; the diorama could
  not extrude a skewed projection. Drawing from world geometry keeps all of
  them in one coordinate system.
- **A separate `groups` entity with a group matrix, or CSG inheriting the base
  matrix.** Rejected: flat `groupId` already covers the full-group transform
  and keeps nesting out of v8; an inherited result matrix would need `M⁻¹`
  and make arcs/cubics under skew inexpressible, so CSG/knife write world
  identity primitives.
- **Reject `width` on plain closed fills, or show the field on every shape.**
  Rejected: the schema is uniform and the value survives a role or `dash`
  change, while the inspector uses the renderer's own `surfaceStyle` rule to
  hide a control that would do nothing; rejecting the field would make
  switching a wall to a floor lossy and would add a second validation rule
  that the renderers already express.
