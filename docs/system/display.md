---
title: "Display system"
description: "The public TV screen: bearer link policy, payload allowlist, flat/skew/diorama rendering of transformed scenes, rate limits and the display route"
---

# Display system

The display system is the table's public read-only screen for a TV or a tablet: the page `/display/<token>` and the endpoint `GET /api/display/<token>`. This page covers the link policy, the payload allowlist, the delivery invariants of the route and the module entry.

## Overview

The screen needs no account and no site shell. It is not wrapped in `AppFrame`, so there is no global header or footer; the screen renders its own TV header, its own footer and its own device controls. It shows the active scene through the scene renderer, the party cards built from `partySummary`, the visible tokens of that scene and the turn order.

The URL is the credential: a bearer link can be typed on a TV remote or opened on a tablet. Every refusal — unknown, revoked or expired token, archived table, blocked owner — looks the same `404`, so the screen never confirms that a token existed. The screen is read-only: no mutation endpoint accepts a display token, and the page itself sends no credentials.

Theme, language, fullscreen and the map view are device-local choices, not table state. Polling keeps the TV awake and current: the client re-requests the payload every 2.5 s with `If-None-Match` and re-acquires the screen wake lock.

## View modes (DIORAMA D61, GM push D62)

On a TV width (`>= 1300 px`) the screen offers **three** presentations of the active scene:

| View | Renderer | What it shows |
| --- | --- | --- |
| `diorama` (default) | `DioramaSvg` | Isometric floor, grid, water/hazard/decor, extruded walls of every shape including `arc` and `path` contours (constant one-cell height, no schema field; polygon holes and closed path contours included) and of world contours when a primitive carries `matrix`, token standees with HP/turn rings and top-layer labels; walls cut away and covered tokens ghosted in the default tactical mode (D68) |
| `skew` | `SceneSvg` with `view="skew"` | The whole flat map under one 30° matrix (`SKEW_MATRIX`), with a skewed `viewBox`; a primitive's own `matrix` is already applied in world path coordinates before the map-wide skew — no extruded walls or standees |
| `flat` | `SceneSvg` | The flat map as in the editor/gallery (identity primitives draw their own elements, transformed ones draw world paths); always the fallback and the tablet/phone view (D12) |

All three use the same `SceneRenderModel` (ADR 0009: one render model, two renderers plus the skew projection of the flat renderer); the allowlist, scene schema (v8, including `arc`/`path` primitives, `groupId` metadata that renderers ignore and the optional affine `matrix` on shapes/labels) and hidden-token filtering are unchanged. `SKEW_MATRIX`/`skewViewBox` live in `src/lib/scene/skew.ts`; the editor and gallery keep the default flat `SceneSvg`, and the players' viewer uses the flat renderer with the allowlist render model so PC colour and HP rings match the TV. `SceneSvg` and `DioramaSvg` are memoized with `React.memo` and the display model is memoized by scene reference, so a `304` poll or the live pulse does not rebuild the flat, skew or diorama SVG; visibility geometry is pure and memoized with them; a dense limit scene is benchmarked in `tests/bench/diorama.bench.ts`.

**Transformed scenes.** The display payload spreads scene primitives as they are, so a primitive's `matrix` reaches `toRenderModelFromDisplayScene()` and both renderers without a new allowlist field; the `ETag` covers the matrix automatically, and a matrix change is delivered on the next poll like any other scene edit. In flat and skew a matrix shape is drawn from its world contours (`toWorldContours`) as an SVG path of `M`/`L`/`C`/`A` segments with even-odd fill — no SVG `transform` on the element, so stroke width, dash, opacity and wall height keep their cell units and an arc under skew stays an `A` segment; an identity shape keeps its previous element, so old scenes are pixel-identical. A matrix `label` gets its world anchor, a rotation for the matrix angle and a font size/letter spacing scaled by the vertical scale, plus a horizontal scale ratio; shear and reflection are not applied to glyphs. Zone labels stay horizontal at the centre of the world AABB. In the diorama the walls are extruded from world contours at the constant one-cell height with unscaled `width`, so the transformed wall faces feed the D68/D69 occlusion unchanged; a matrix `label` is a billboard at the world anchor scaled by `scaleX` without rotation or skew. Tokens, standees, HP/turn rings, initiative and portals are never transformed; the allowlist and its hidden-token filtering are not extended, and the TV stays read-only (no handles or editing on the public screen).

Diorama visibility (D68/D69) is tactical by default: a wall covering enough of a non-focused token card is cut away and the token shows as a ghost above the geometry, while overlapping tokens are depth-sorted (front solid, back ghost). A focused token rises above everything, overlapping front tokens dim and walls in front of it are not cut globally: a radial-gradient SVG mask fades them around the focused token only (radius 2.4 cells). On the TV the current-turn token is the focus in tactical; cinematic passes no focus, so its walls stay solid. `cinematic` turns the automatic cutaway/ghost/dim off and keeps only focus behaviour, so a TV without focus stays solid. The TV controls expose the device-local toggle (`display-occlusion-toggle`, `dcs-diorama-occlusion`); GM-RUN has its own (`gm-run-occlusion-toggle`); the player viewer reads the same local mode. No visibility state enters the API, payload, ETag or allowlist. Labels always stay visible: colliding token/zone labels shift with leader lines.

Surface roles follow one style module (`src/lib/scene/surface-style.ts`) in both renderers: `door` and `hazard` are dashed everywhere (including `polyline`), `wall` is solid unless the user set `dash`, and `decor` dashes use the `decor` colour. In the diorama every `wall` primitive — polyline, rect, ellipse, polygon, `arc` or `path` — is extruded (D67/D74a; polygon holes and closed path contours become walls, ellipse uses 48 segments, cubic path contours are sampled adaptively, arc/path walls keep their `width`), so `dash` is ignored on the extrusion; `door`/`water`/`hazard`/`decor` stay flat. The TV legend (`SceneLegend`) lists all six roles: floor, stone, water, hazard, door and decor, with swatches from the same style module.

The TV controls (`DisplayControls`) show a three-button view group (flat/skew/diorama) and the X-ray/cinematic toggle; both choices are stored only in the device's `localStorage` (`dcs-display-view`, `dcs-diorama-occlusion`) and never go to the API, the table or the allowlist. Tablet and phone widths are always flat and do not show the group (D12). The first server/client paint is flat (the fallback); after hydration the TV applies the GM override, else the device preference, else diorama. On the TV the token label is at least 12 px in the 1920 layout (D18). `DioramaSvg` additionally skips `visible: false` tokens, so they appear neither in its DOM nor in its viewBox.

### GM push override (D62)

The GM can override the TV view from the run screen at any time during the session: the `Display View` selector offers **As on TV**, **Flat map**, **Skew** and **Diorama**. It calls `GET`/`PUT /api/parties/{id}/display-view` (GM only; archived tables read-only; API 1.9.0). The override is **in-memory only** (`src/lib/display/view-override.ts`): keyed by party id on `globalThis` so route and page bundles share one map, TTL 12 h without refresh, capped at 500 entries; it is never written to `party.json`, scenes or portable tables and disappears on a server restart. `view` is added to the public payload (`view: 'flat' | 'skew' | 'diorama' | null`) and therefore into the ETag, so the TV learns about the push on its next 2.5 s poll; `null` (`As on TV`) returns control to the TV.

Precedence: while the override is active, the TV shows the GM's view and its three view buttons are disabled with a **Chosen by the GM** badge; the device-local preference is preserved. When the override is cleared, the TV returns to its local preference (or diorama by default). On tablet/phone the view stays flat regardless of the override (D12). The override does not change the active scene, tokens, initiative, allowlist or 304 handling; portals remain GM-only and never enter the payload.

## Current files

The system is `src/lib/display/` with a single public entry:

| File | Lines | Responsibility |
| --- | --- | --- |
| [`link.ts`](../../src/lib/display/link.ts) | 405 | Token derivation, hash lookup, resolve, issue/reissue/revoke, GM and member status |
| [`payload.ts`](../../src/lib/display/payload.ts) | 214 | Allowlist payload and `buildPublicSceneView()` (primitives copied with `matrix`) |
| [`policy.ts`](../../src/lib/display/policy.ts) | 23 | Token format (`16` Crockford chars, 4-char groups) and expiry bounds |
| [`view.ts`](../../src/lib/display/view.ts) | 32 | Shared helpers: `Retry-After`; HP/initials re-exported from the kernel `vitals` |
| [`view-override.ts`](../../src/lib/display/view-override.ts) | 84 | GM TV-view override: validation, in-memory `globalThis` map, TTL/cap |
| [`index.ts`](../../src/lib/display/index.ts) | 12 | The only public entry of the system |

The screen UI is under `src/components/display/`: `display-screen.tsx` (437) with polling, the TV layout and the three-view switch, `display-panels.tsx` (301) for party, stage and initiative, `display-controls.tsx` (245) for language, themes, fullscreen and the three-button view group, `display-view.ts` (111) for the device-local view mode and override precedence, and `display-unavailable.tsx` (43) for the single unavailable view. The run-screen selector is `use-tv-view.ts` + the header of `gm-run-screen.tsx`. The scene adapter moved into the scene engine: `toRenderModelFromDisplayScene()` in `src/lib/scene/render-model.ts` turns the server allowlist view (primitives with `matrix` included) into the `SceneRenderModel` for both `SceneSvg` and `DioramaSvg`; the projection, world contours, standee geometry and explicit HP arc live in `src/lib/scene/diorama.ts`/`diorama-world.ts`, the world geometry in `src/lib/scene/world-geometry.ts`, the skew matrix in `src/lib/scene/skew.ts`, and `DioramaSvg` in `src/components/scene/diorama-svg.tsx`, so neither the screen nor the gallery imports the other system's UI. `SummarySubtitle` lives in the UI kit (it only joins translated facts), and `DisplayLinkBox` stays in `src/components/parties/`, because managing the link is part of the table screen rather than the public screen.

The routes are thin: `src/app/display/[token]/page.tsx` (53) and `not-found.tsx` (10) serve the page; `src/app/api/display/[token]/route.ts` (93) serves the payload; `src/app/api/parties/[id]/display/route.ts` (96) and `.../display/visible/route.ts` (21) manage and expose the link; `.../display-view/route.ts` (~80) stores the GM override.

## Public entry

The page resolves the token on every request, renders the first frame on the server from the same allowlist payload, and lets the client poll afterwards. Metadata carries the party name, `robots: noindex` and `referrer: no-referrer`; an invalid token calls `notFound()`, which yields HTTP `404` and the shared unavailable screen.

The API is `GET` only. The bearer token is checked on each request, so revoke, expiry, archiving the table and blocking the owner take effect immediately. A success is `{ success: true, display: payload }` under the security headers; every failure is the same `404` with `reason: not_found`, which does not identify the table.

`src/lib/display/index.ts` is the only public entry: it re-exports the link service, the allowlist payload, the token policy and the view helpers. It depends on storage and kernel primitives, the scene render model, read-only parties data, the plugin contract and the UI kit; `src/components/display/` is the UI entry for the screen ([systems.md](../systems.md)).

## Link policy

The token is 16 Crockford base32 characters in four groups (`ABCD-EFGH-JKMN-PQRS`, 80 bits), an HMAC-SHA256 over `display:token:<partyId>:<createdAt>`, keyed by the instance secret through a domain-separated derivation (see below). `party.json` stores only the token's SHA-256, so a data-directory copy without the secret cannot open the screen, and the owner-GM can show the same address again after a reload by re-deriving it. Only this format is accepted: old 43-character base64url links are rejected, and the offline upgrade clears their records (D52).

There is one link per table. Reissuing replaces the stored hash, so the previous address stops working in the same moment; revoking deletes the record. Both operations are owner-GM only, and an archived table is read-only for them. The link expiry is either absent (valid until revoked) or a whole number of days from 1 to 365.

The derivation secret is `DCS_INVITE_KEY` when configured, otherwise a domain-separated derivation of the session secret. If the secret changes, existing links keep working by their stored hash but cannot be reproduced: the panel reports the link as stale and asks for a reissue. The status also distinguishes archived, expired and blocked-owner states, which all close the screen.

Any member of the table may read the derived path through `GET /api/parties/{id}/display/visible` while the link is active — not revoked, not expired, the table not archived and the owner not blocked — and the current secret still derives the stored hash. Issue, reissue and revoke remain GM-only; sharing the link with the table is deliberate (D44 in [decisions.md](../decisions.md)).

## Payload allowlist

The payload is built from an allowlist, not by copying a party record and deleting fields. The top level has only `party` (`name`, `systemId`, `lastSessionAt`), `scene` (the active scene or `null`), `partyCards`, `initiative` (or `null`) and `view` (the GM override or `null`).

It never carries participant `uid` or email, `ownerUid`, GM notes, `gmNotes`, handouts, journal, documents, full character sheets or the display token hash. The unit test asserts that the serialized body contains none of them, including every seeded uid and the stored hash.

Scene tokens are filtered by `visible`, and `showHp` gates their vitals. HP for an NPC or enemy additionally requires a players-visible grant; a visible token linked to a hidden sheet shows a label without HP. PC cards come from `pc` grants through `partySummary`; the full sheet answers `403 summary_only`. A sheet that fails to load is skipped rather than failing the whole screen.

Initiative is `null` when the tracker is disabled, the table has no active scene or no entry survives the visibility filter. Entries are filtered to the visible tokens of the active scene and sorted by value; `turnTokenId` is kept only when that token is visible. A hidden enemy never leaks even as a bare initiative number. All filtering happens on the server before the response is built, never through CSS.

## Invariants

- The public surface is uncacheable and unindexable: `/display/*` gets `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive` and `Referrer-Policy: no-referrer` from `next.config.ts`, the API sets `Cache-Control: no-store, max-age=0` itself, and `304` responses keep the headers.
- The API is limited to 120 requests per minute per IP; the page is limited to 30 loads per minute per IP in the proxy, because a page load walks the table directory. Both answer `429` with `Retry-After`.
- The `ETag` is a hash of the response body. Polling with `If-None-Match` receives `304` without a body while the data is unchanged; the screen polls every 2.5 s, pauses in a hidden tab, stops on `404` and pauses on `429`.
- The screen is read-only in both directions: no mutation endpoint accepts the display token, and the page needs no session and writes no table data.
- The TV view group is device-local (`localStorage`) and appears only at `>= 1300 px`; the flat map is always the fallback and the tablet/phone view (D12). The GM override is in-memory, never table data; it enters the payload only as `view` (and the ETag), and never changes the active-scene flow or 304 handling.
- An archived table, a blocked owner, an expired link and a revoked link are indistinguishable from an unknown token: all `404`, both for the page and for the API.

## Consumers

- A TV browser opens `/display/<token>` without signing in and shows the active scene as a diorama, skew or flat map (manual choice, or the GM's push); a tablet or phone opens the same link and gets the flat map. For a table this is the only surface that needs no account.
- The GM's Scenes tab on the table screen uses `DisplayLinkBox` to issue, reissue, revoke and inspect the link and its state.
- The players' Scenes tab uses the same `DisplayLinkBox` in its open-and-copy mode, fed by the `visible` endpoint, and `PlayerSceneView` for read-only scenes.
- The scene system supplies `SceneSvg`, `DioramaSvg` and a server-filtered scene view; `display-panels.tsx`, `SceneSvg` and `DioramaSvg` share the HP helpers from the kernel `vitals` and the display `view.ts` helpers.

## Gates

- Unit files: `tests/unit/api/display-payload.test.ts`, `api/display-screen.test.ts`, `api/display-visible.test.ts`, `api/parties-display.test.ts`, `api/display-view.test.ts`, `tests/unit/display-page.test.ts`, `tests/unit/display/{display-view,diorama-memo,display-controls-view,scene-legend,display-screen-occlusion}.test.ts`, and the scene tests (`tests/unit/scene/diorama-{projection,objects,svg,walls,labels}.test.ts`, `occlusion-*`, `skew-view.test.ts`). They cover the allowlist, `ETag`/`304`, revoke/archive/`404`, the 120-request limit, issue/rotate/revoke with only the hash on disk, the member-visible path, page metadata, the TV/tablet view modes and local persistence, the GM override API/ETag/TTL, `DioramaSvg` memoization under unchanged props, the three-view controls, skew projection and the diorama geometry/allowlist/snapshot. The transformed-scene renderers are covered by `tests/unit/scene/scene-affine-render*`, `scene-affine-diorama*`, `scene-affine-diorama-labels`, `scene-affine-diorama-occlusion` and `scene-affine-render-labels`: world paths (arcs stay `A`, cubics `C`), unscaled stroke width/dash, rotated/scaled labels, billboards and transformed wall faces for occlusion. The display payload and render model copy primitives with `matrix`; the allowlist is not extended (no uid, member id, portal or hidden token appears), and the ETag covers the matrix because it hashes the body.
- `tests/visual/display.spec.ts` covers the TV diorama in three themes and RU, flat and skew views, the 304-poll stability, ≥12 px token labels, the 32×32 controls, and the flat tablet/phone screens; `tests/visual/gm-run.spec.ts` covers the GM push, TV manual choice, override precedence and clearing; `tests/visual/scene-transform.spec.ts` shows the transformed scene on the TV in flat, skew and diorama (desktop, and the viewer/TV on a phone) with baselines under `tests/visual/__screenshots__/{desktop,mobile}/scene-transform*/`; the full visual run and its final counts are in the SCENE_TRANSFORM tracker journal. `tests/visual/scene-arena.spec.ts` adds a permanent dense 24×24 arena fixture (all roles, primitive kinds and token sizes, a hidden enemy, `showHp:false`, manual HP and initiative) and captures its diorama, flat and skew views plus the GM gallery/editor. `tests/visual/scene-occlusion.spec.ts` adds the D68/D69 fixture (a token behind a wall, two overlapping tokens; the hidden token is the current turn) and covers the TV tactical aura/cutaway/ghost, the cinematic solid mode, the flat overlap ghost and the GM-RUN hover/click cycle.
- `tests/bench/diorama.bench.ts` measures the dense limit scene (projection and static SVG build).
- `npm run systems:check` marks `src/lib/display/` + `src/components/display/` as the `display` system: it may depend on kernel, scene, parties (read-only), the plugin contract and the UI kit, and its public entries are `src/lib/display/index.ts` and the component folder. The screen reads parties only through `@/lib/parties` (or `@/lib/parties/shared` in client code), so the display system has no deep imports and no allowlist entries; the former `parties → display` edge and the display/parties cycle are gone.
- `tests/unit/proxy-maintenance.test.ts` covers the 30-loads-per-minute page limit in the proxy; `tests/unit/openapi.test.ts` keeps the documented route in sync with `src/app/api/**/route.ts`.
- `tests/visual/display.spec.ts` is the browser gate and a smoke of the real route: it opens a seeded `/display/<token>`, asserts the first frame (scene, stage cards, party card, initiative), runs axe, checks no raw i18n keys and no horizontal overflow, and screenshots TV 1920×1080 in three themes plus RU, flat and skew views, the 810×1080 tablet and the phone layout, with baselines under `tests/visual/__screenshots__`.

## Known debt

- The screen polls `GET /api/display/<token>` every few seconds; SSE was shelved in TABLES2 and is still the next transport step.
- `DisplayLinkBox` remains in `src/components/parties/`: issuing and rotating the link is table settings, not part of the public screen.
- HP/initials helpers now live in the kernel `vitals.ts`; `src/lib/display/view.ts` keeps only the `Retry-After` parser and re-exports them for the screen.
- Transformed-scene presentation is deliberately lossy for text: flat/skew labels carry rotation and scale but not shear or reflection, and the diorama label is a billboard scaled by `scaleX` only (a rotated label does not follow the wall in isometry). Tokens, HP/turn rings, initiative and portals are never transformed; the TV shows them as before. The same isometric heuristics as D68/D69 apply to transformed walls (long prisms sort by midpoint).
- The target-TV (stick) performance/readability measurement and the 30-poll-cycle run are owned by the owner and recorded in the DIORAMA plan journal; the local benchmark covers the pure projection/SVG-build cost.

## Related

- [security.md](../security.md), [systems.md](../systems.md), [data-storage.md](../data-storage.md), [parties.md](../parties.md), [api.md](../api.md), [testing.md](../testing.md), [decisions.md](../decisions.md), [architecture.md](../architecture.md)
- [`link.ts`](../../src/lib/display/link.ts), [`payload.ts`](../../src/lib/display/payload.ts), [`policy.ts`](../../src/lib/display/policy.ts), [`view.ts`](../../src/lib/display/view.ts)
- [`src/app/display/[token]/page.tsx`](../../src/app/display/[token]/page.tsx), [`src/app/api/display/[token]/route.ts`](../../src/app/api/display/[token]/route.ts), [`display-screen.tsx`](../../src/components/display/display-screen.tsx)
