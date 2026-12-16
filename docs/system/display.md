---
title: "Display system"
description: "The public TV screen: bearer link policy, payload allowlist, rate limits and the display route"
---

# Display system

The display system is the table's public read-only screen for a TV or a tablet: the page `/display/<token>` and the endpoint `GET /api/display/<token>`. This page covers the link policy, the payload allowlist, the delivery invariants of the route and the module entry.

## Overview

The screen needs no account and no site shell. It is not wrapped in `AppFrame`, so there is no global header or footer; the screen renders its own TV header, its own footer and its own device controls. It shows the active scene through the scene renderer, the party cards built from `partySummary`, the visible tokens of that scene and the turn order.

The URL is the credential: a bearer link can be typed on a TV remote or opened on a tablet. Every refusal — unknown, revoked or expired token, archived table, blocked owner — looks the same `404`, so the screen never confirms that a token existed. The screen is read-only: no mutation endpoint accepts a display token, and the page itself sends no credentials.

Theme, language, fullscreen and the map view are device-local choices, not table state. Polling keeps the TV awake and current: the client re-requests the payload every 2.5 s with `If-None-Match` and re-acquires the screen wake lock.

## View modes (DIORAMA, D61)

On a TV width (`>= 1300 px`) the screen shows the active scene as an isometric **diorama** by default: `DioramaSvg` draws the floor, grid, water/hazard/decor, extruded walls (constant one-cell height, no schema field), token standees with HP/turn rings and top-layer labels from the same `SceneRenderModel` as `SceneSvg`. The flat map remains available through the view toggle in `DisplayControls`; the choice is stored only in the device's `localStorage` (`dcs-display-view`) and never goes to the API, the table or the allowlist. Tablet and phone widths are always flat and do not show the toggle (D12); the first server/client paint is flat (the fallback), and the TV switches to the diorama after hydration unless the device previously chose flat. On the TV the token label is at least 12 px in the 1920 layout (D18).

`DioramaSvg` is a second renderer over one render model (ADR 0009 amendment): the editor, gallery and players' viewer keep `SceneSvg` and stay flat. The allowlist is unchanged — the server filters hidden tokens before the payload, and the diorama additionally skips `visible: false` tokens, so they appear neither in its DOM nor in its viewBox. The scene schema (v5) and payload shape are untouched. The display model is memoized by scene reference and `DioramaSvg` is memoized with `React.memo`, so a `304` poll or the live pulse does not rebuild the projection; a dense limit scene is benchmarked in `tests/bench/diorama.bench.ts`.

## Current files

The system is `src/lib/display/` with a single public entry:

| File | Lines | Responsibility |
| --- | --- | --- |
| [`link.ts`](../../src/lib/display/link.ts) | 405 | Token derivation, hash lookup, resolve, issue/reissue/revoke, GM and member status |
| [`payload.ts`](../../src/lib/display/payload.ts) | 211 | Allowlist payload and `buildPublicSceneView()` |
| [`policy.ts`](../../src/lib/display/policy.ts) | 23 | Token format (`16` Crockford chars, 4-char groups) and expiry bounds |
| [`view.ts`](../../src/lib/display/view.ts) | 32 | Shared helpers: `Retry-After`; HP/initials re-exported from the kernel `vitals` |
| [`index.ts`](../../src/lib/display/index.ts) | 11 | The only public entry of the system |

The screen UI is under `src/components/display/`: `display-screen.tsx` with polling, the TV layout and the diorama/flat switch, `display-panels.tsx` for party, stage and initiative, `display-controls.tsx` for language, themes, fullscreen and the TV view toggle, `display-view.ts` for the device-local view mode, and `display-unavailable.tsx` for the single unavailable view. The scene adapter moved into the scene engine: `toRenderModelFromDisplayScene()` in `src/lib/scene/render-model.ts` turns the server allowlist view into the `SceneRenderModel` for both `SceneSvg` and `DioramaSvg`; the projection and standee geometry live in `src/lib/scene/diorama.ts` and `DioramaSvg` in `src/components/scene/diorama-svg.tsx`, so neither the screen nor the gallery imports the other system's UI. `SummarySubtitle` lives in the UI kit (it only joins translated facts), and `DisplayLinkBox` stays in `src/components/parties/`, because managing the link is part of the table screen rather than the public screen.

The routes are thin: `src/app/display/[token]/page.tsx` (53) and `not-found.tsx` (10) serve the page; `src/app/api/display/[token]/route.ts` (93) serves the payload; `src/app/api/parties/[id]/display/route.ts` (96) and `.../display/visible/route.ts` (21) manage and expose the link.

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

The payload is built from an allowlist, not by copying a party record and deleting fields. The top level has only `party` (`name`, `systemId`, `lastSessionAt`), `scene` (the active scene or `null`), `partyCards` and `initiative` (or `null`).

It never carries participant `uid` or email, `ownerUid`, GM notes, `gmNotes`, handouts, journal, documents, full character sheets or the display token hash. The unit test asserts that the serialized body contains none of them, including every seeded uid and the stored hash.

Scene tokens are filtered by `visible`, and `showHp` gates their vitals. HP for an NPC or enemy additionally requires a players-visible grant; a visible token linked to a hidden sheet shows a label without HP. PC cards come from `pc` grants through `partySummary`; the full sheet answers `403 summary_only`. A sheet that fails to load is skipped rather than failing the whole screen.

Initiative is `null` when the tracker is disabled, the table has no active scene or no entry survives the visibility filter. Entries are filtered to the visible tokens of the active scene and sorted by value; `turnTokenId` is kept only when that token is visible. A hidden enemy never leaks even as a bare initiative number. All filtering happens on the server before the response is built, never through CSS.

## Invariants

- The public surface is uncacheable and unindexable: `/display/*` gets `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive` and `Referrer-Policy: no-referrer` from `next.config.ts`, the API sets `Cache-Control: no-store, max-age=0` itself, and `304` responses keep the headers.
- The API is limited to 120 requests per minute per IP; the page is limited to 30 loads per minute per IP in the proxy, because a page load walks the table directory. Both answer `429` with `Retry-After`.
- The `ETag` is a hash of the response body. Polling with `If-None-Match` receives `304` without a body while the data is unchanged; the screen polls every 2.5 s, pauses in a hidden tab, stops on `404` and pauses on `429`.
- The screen is read-only in both directions: no mutation endpoint accepts the display token, and the page needs no session and writes no table data.
- The TV view toggle is device-local (`localStorage`) and appears only at `>= 1300 px`; the flat map is always the fallback and the tablet/phone view (D12). The diorama never changes the payload, active-scene flow or 304 handling.
- An archived table, a blocked owner, an expired link and a revoked link are indistinguishable from an unknown token: all `404`, both for the page and for the API.

## Consumers

- A TV browser opens `/display/<token>` without signing in and shows the active scene as a diorama with a flat-map toggle; a tablet or phone opens the same link and gets the flat map. For a table this is the only surface that needs no account.
- The GM's Scenes tab on the table screen uses `DisplayLinkBox` to issue, reissue, revoke and inspect the link and its state.
- The players' Scenes tab uses the same `DisplayLinkBox` in its open-and-copy mode, fed by the `visible` endpoint, and `PlayerSceneView` for read-only scenes.
- The scene system supplies `SceneSvg`, `DioramaSvg` and a server-filtered scene view; `display-panels.tsx`, `SceneSvg` and `DioramaSvg` share the HP helpers from the kernel `vitals` and the display `view.ts` helpers.

## Gates

- Unit files: `tests/unit/api/display-payload.test.ts`, `api/display-screen.test.ts`, `api/display-visible.test.ts`, `api/parties-display.test.ts`, `tests/unit/display-page.test.ts`, `display-view.test.ts`, `tests/unit/display/{display-view,diorama-memo,display-controls-view}.test.ts`, and the diorama scene tests (`tests/unit/scene/diorama-{projection,objects,svg}.test.ts`). They cover the allowlist, `ETag`/`304`, revoke/archive/`404`, the 120-request limit, issue/rotate/revoke with only the hash on disk, the member-visible path, page metadata, the TV/tablet view mode and its local persistence, `DioramaSvg` memoization under unchanged props, the view toggle and the diorama geometry/allowlist/snapshot.
- `tests/visual/display.spec.ts` covers the TV diorama in three themes and RU, the flat fallback toggle, the 304-poll stability, ≥12 px token labels, the 32×32 controls, and the flat tablet/phone screens.
- `tests/bench/diorama.bench.ts` measures the dense limit scene (projection and static SVG build).
- `npm run systems:check` marks `src/lib/display/` + `src/components/display/` as the `display` system: it may depend on kernel, scene, parties (read-only), the plugin contract and the UI kit, and its public entries are `src/lib/display/index.ts` and the component folder. The screen reads parties only through `@/lib/parties` (or `@/lib/parties/shared` in client code), so the display system has no deep imports and no allowlist entries; the former `parties → display` edge and the display/parties cycle are gone.
- `tests/unit/proxy-maintenance.test.ts` covers the 30-loads-per-minute page limit in the proxy; `tests/unit/openapi.test.ts` keeps the documented route in sync with `src/app/api/**/route.ts`.
- `tests/visual/display.spec.ts` is the browser gate and a smoke of the real route: it opens a seeded `/display/<token>`, asserts the first frame (scene, stage cards, party card, initiative), runs axe, checks no raw i18n keys and no horizontal overflow, and screenshots TV 1920×1080 in three themes plus RU, the 810×1080 tablet and the phone layout, with baselines under `tests/visual/__screenshots__`.

## Known debt

- The screen polls `GET /api/display/<token>` every few seconds; SSE was shelved in TABLES2 and is still the next transport step.
- `DisplayLinkBox` remains in `src/components/parties/`: issuing and rotating the link is table settings, not part of the public screen.
- HP/initials helpers now live in the kernel `vitals.ts`; `src/lib/display/view.ts` keeps only the `Retry-After` parser and re-exports them for the screen.
- The target-TV (stick) performance/readability measurement and the 30-poll-cycle run are owned by the owner and recorded in the DIORAMA plan journal; the local benchmark covers the pure projection/SVG-build cost.

## Related

- [security.md](../security.md), [systems.md](../systems.md), [data-storage.md](../data-storage.md), [parties.md](../parties.md), [api.md](../api.md), [testing.md](../testing.md), [decisions.md](../decisions.md), [architecture.md](../architecture.md)
- [`link.ts`](../../src/lib/display/link.ts), [`payload.ts`](../../src/lib/display/payload.ts), [`policy.ts`](../../src/lib/display/policy.ts), [`view.ts`](../../src/lib/display/view.ts)
- [`src/app/display/[token]/page.tsx`](../../src/app/display/[token]/page.tsx), [`src/app/api/display/[token]/route.ts`](../../src/app/api/display/[token]/route.ts), [`display-screen.tsx`](../../src/components/display/display-screen.tsx)
