---
title: "Architecture"
description: "Stack, application layout, auth/session flow, startup checks, client state"
---

# Architecture

A high-level look at how Digital Character Sheets is put together: the stack,
the layout, the auth/session model and what happens at server start.

## Overview

The app is a **self-hosted Next.js application** intended to run on
infrastructure you control. It has no database and no
external backend: user profiles, character sheets, tables (parties) and their
scenes are JSON files in a data directory, and the same Node process serves both
the UI and the API. Cross-account data lives in `data/parties/` — the one entity
read by several accounts; sheets stay under `users/<uid>/characters/`.

The same process can serve a **trusted local network over plain HTTP** when LAN
mode is explicitly enabled (`DCS_LAN=1`); the public HTTPS deployment remains
the default contract, and LAN mode changes only the cookie flags, the client-IP
edge and the bind address. See [LAN mode and the edge](#lan-mode-and-the-edge)
and [lan.md](lan.md).

Games and editions are **modules**: every sheet type, form, validator, demo,
translations and export adapter lives under `src/games/<systemId>/`, and the
core works through a single registry. Adding a game does not touch the core.
See [game-modules.md](game-modules.md).

"A game-agnostic core" is enforced, not just intended. Four gates run inside
`npm run verify`:

- `npm run plugins:purity` scans `src/lib`, `src/components`, `src/app`,
  `src/context`, `src/hooks` and the SDK layer `src/games/shared` for game
  names and game field names (`proficiencyBonus`, `rank`, `wounds`, …), for
  **exact game ids inside string literals** (`if (systemId === 'dh1')` used to
  be invisible) and for **game selectors in core CSS** (`.dnd-sheet`,
  `.dh-sheet`). Comments are not code and do not count; exceptions carry a
  reason and a removal deadline, and the CSS debt ratchet can only go down.
- `npm run plugins:imports` checks the reverse direction: the core never
  imports a plugin folder, only its contract (`registry*`, `types`,
  `plugin-api*`, `plugin-host`, `character-system`, `games*`, `i18n*`,
  `shared/*`).
- `npm run plugins:boundaries` checks that a plugin imports the core only
  through the allowlist in `scripts/plugins/boundaries.json`.
- `npm run test:layout` checks that a test of one edition lives in
  `src/games/<id>/tests/`, and keeps a ratchet on host tests that still
  mention game ids.

The same rule covers admin summaries (the sheet label comes from the plugin's
`CardSummary` slot), conditions (the plugin passes its `kinds`/`sources`/
`positiveKinds`) and Excel labels (they live in plugin dictionaries under
`<plugin>.excel.*`). Row reordering is the same story: `@dnd-kit` sensors,
keyboard support, announcements and the grip handle live once in
`src/components/sheets/sortable-rows.tsx`, and plugins receive
`SortableRows`/`SortableRow`/`SortableItem` through `@/games/plugin-host`; the
plugin owns only the markup of a row and the array it reorders. The grip is
rendered only in the sheet edit mode (never in view or a guest share), so a
stray touch on a phone cannot reorder rows; modal editors that stay editable
outside the sheet switch (the quest journal) wrap their list in the
host-internal `SortableDragScope`.
`SortableDropZone` covers the remaining case: an empty group has no row to drop
onto, so the group itself becomes a droppable placeholder and the plugin maps
its id to the group flag; a plugin renders it only in edit mode.

### Who owns what

Folder ownership and the system boundaries are in [systems.md](systems.md):
a "thing" below names the code that owns a mechanic, not a system.

| Thing                                                                                     | Owner                                 | Where                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sheet layout and responsive rules                                                         | the edition                           | `src/games/<id>/sheet.module.css`                                                                                                                                                              |
| Palette and accents of the sheet page                                                     | the edition, as data                  | `plugin.json#ui.theme` (host renders scoped CSS variables)                                                                                                                                     |
| Plugin font                                                                               | the edition, lazily                   | `plugin.json#ui.theme.font` → `generatedFontLoaders`                                                                                                                                           |
| Mechanics that look alike (DH stats, skill training)                                      | each edition separately               | `src/games/dh1/…`, `src/games/dh2/…` (parity test)                                                                                                                                             |
| Data pack generation (dh2 reference)                                                      | the edition                           | `src/games/dh2/scripts/generate.mjs`                                                                                                                                                           |
| Game-agnostic kernel (base fields, quests, Excel writer, import review store, array move) | the core                              | `src/games/shared/`                                                                                                                                                                            |
| Drag-and-drop row wrapper (sensors, keyboard, announcements, handle)                      | the core, exposed via the plugin host | `src/components/sheets/sortable-rows.tsx`                                                                                                                                                      |
| Sheet edit mode, section drafts and the save registry                                     | the core, exposed via the plugin host | `src/context/characters/context.ts` (`editMode`/`setEditMode`), `src/hooks/use-section-draft.ts`, `src/components/sheets/sheet-save-registry.tsx`, `src/components/sheets/sheet-edit-mode.tsx` |
| Theme rendering, gates, registry                                                          | the core                              | `src/lib/game-theme.ts`, `scripts/plugins/*`                                                                                                                                                   |

The original prototype was scaffolded in Firebase Studio; the current version is
a Next.js App Router rewrite finished with Qwen assistance. The old Firebase
migration tooling and legacy-import converters were removed, and the data
formats have a new baseline ([data-storage.md](data-storage.md#data-baseline),
[ADR 0013](adr/0013-data-baseline.md)).

## Stack

| Layer     | Choice                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------- |
| Framework | Next.js 16 (App Router, route handlers, Turbopack in dev)                                                             |
| UI        | React 19, TypeScript, Tailwind CSS 4, Radix/shadcn components                                                         |
| State     | React contexts (`LocalAuthProvider`, `CharacterProvider`) + a small save queue                                        |
| Storage   | Node `fs` + JSON files under a data directory; no DB                                                                  |
| Auth      | Signed HttpOnly session cookie (`Secure` + `__Host-` in public production, dropped in LAN mode); per-user `user.json` |
| API docs  | OpenAPI 3.1 + Scalar at `/api/docs`; engineering docs at `/docs`                                                      |
| Tests     | Vitest, HTTP smoke script, Playwright visual regression                                                               |

## Application layout

```
src/
  app/                 Next.js App Router: pages + API route handlers
    api/               HTTP API (auth, characters, admin, docs, parties, display)
    admin/             Admin panel page
    tables/            Tables (parties): list, creation wizard, table screen
    join/              Invite confirmation (`/join/<code>`)
    display/           Public read-only table screen (`/display/<token>`)
    archive/           Characters, tables and trash in one archive page
  components/          Host UI shell (header, sidebar, dialogs) + shadcn
                       primitives; game sheets/sections live in src/games;
                       table UI lives in components/parties
  components/parties/  Dashboard tables, roster, docs, journal, invite, scenes
  context/             LocalAuthProvider, CharacterProvider, language
  games/               Game plugins (contract, generated registry,
                       dnd5e/dh1/dh2/sandbox): a plugin folder owns its plugin.json,
                       sheet, form, sections, ui.ts slots, JSON dictionaries
                       and data; registry.generated.ts + i18n.generated.ts are
                       produced from the manifests
  lib/                 Server auth/session, storage, export, OpenAPI, schema,
                       game catalog and module access
  lib/live/            Shared SSE transport: server hubs, client EventSource manager,
                       heartbeat and active-connection limits
  lib/parties/         Party records, access/grants, invites, documents, scenes,
                       display links and export
  instrumentation.ts   Runs startup maintenance when the server starts
  hooks/               UI helpers (toasts, mobile, display settings, table live subscriptions)
tests/
  unit/                Vitest: lib/API/storage/OpenAPI
  integration/         Vitest: mail flows through a loopback SMTP server
  visual/              Playwright host screens + their baselines
src/games/<id>/tests/  Plugin tests, screens and their own baselines
scripts/               smoke / visual / predeploy / dev helpers; start.mjs,
                       graceful-shim.cjs and lan-edge-shim.cjs
scripts/plugins/       plugin manifest validation, registry/i18n generation and
                       import-boundary check (`npm run plugins:*`)
docs/                  This documentation
```

Folders describe the layout, not the boundaries: [systems.md](systems.md) is
the map of systems — responsibilities, public entries, allowed dependencies and
owners.

### Pages

| Path                                              | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                               | Dashboard for a signed-in user; public presentation for a guest when `showcase.presentation=true`, otherwise `/login`                                                                                                                                                                                                                                                                                                                                                                         |
| `/character/<id>`                                 | One character sheet (id is the file name, `[A-Za-z0-9_-]{1,64}`)                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/share/<token>`                                  | Public read-only sheet from a bearer share link; no session, `noindex`/`no-store`                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/character/<id>/history`                         | Owner-only change history for one sheet                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/new`, `/new/manual`                             | Creation wizard (game → edition → plugin form); `/new/manual` is an alias that renders `/new`; a guest needs `showcase.demo=true`, otherwise `/login`                                                                                                                                                                                                                                                                                                                                         |
| `/tables`                                         | Table list (active by default, `?archived=1` is the read-only archive view)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/tables/new`                                     | Game → edition → details; the edition is fixed on creation                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `/tables/[id]`                                    | Table screen, role-aware (overview, roster, docs, journal, scenes, members, settings)                                                                                                                                                                                                                                                                                                                                                                                                         |
| `/tables/[id]/character/[memberId]/[characterId]` | Read-only sheet through a grant                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/join/<code>`                                    | Invite confirmation; membership is created only by `POST`, `GET` is a read-only preview                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/archive`                                        | Archive page: Characters → Tables → Trash (`?tab=`)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `/display/<token>`                                | Public read-only table screen for a TV/tablet (bearer token, no sign-in); an unavailable link shows the kiosk screen with a Home link                                                                                                                                                                                                                                                                                                                                                         |
| `/settings`                                       | Profile, sessions («sign out everywhere»), account deletion                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/login`                                          | Sign in, registration and the two-step recovery                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `/connect`                                        | LAN/private connection page: RFC1918/link-local addresses, QR on the LAN URL, text link and steps. Available only with `DCS_LAN=1` or the private preset; public HTTPS returns 404. No auth, `noindex`/`no-store`; core-only dictionary, stays reachable during maintenance (`MAINTENANCE_OPEN_PATHS`). Optional `DCS_CONNECT_URL` overrides the computed addresses and is the LAN link origin; `PublicInstanceConfig.links.origin` carries the server origin for invite/display/share links. |
| `/admin`                                          | Administrator panel (HTML shell; data via `/api/admin/*`)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `/maintenance`                                    | Maintenance screen: probes `/api/health` on load, every 10 s and on return, and goes back to `/` when the site answers `200`; a `503` without `reason: maintenance` keeps the screen.                                                                                                                                                                                                                                                                                                         |
| `/showcase`                                       | Public presentation for any visitor when `showcase.presentation=true`, otherwise `/`                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/demo`                                           | Interactive demo with a live sheet; available when `showcase.demo=true`, otherwise `/`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/stats-editor`                                   | Bulk stats editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/docs`, `/docs/<slug>`                           | Engineering documentation rendered from `docs/*.md` (public), with a **Back to Dashboard** link to `/` in the Fumadocs shell                                                                                                                                                                                                                                                                                                                                                                  |
| `/error/<code>`                                   | Informational page for a supported HTTP status (`400`, `401`, `403`, `409`, `413`, `429`, `500`, `503`); an unknown code is a real 404. Error screens are never a Back target                                                                                                                                                                                                                                                                                                                 |

Sheet URLs are built by `characterPath()` in
[`src/lib/routes.ts`](../src/lib/routes.ts); share URLs use `sharePath()`, table
routes use `tablesPath()`/`tablePath()`. There is deliberately no redirect from
the old root `/<id>` route, so bookmarks of that form now answer `404`.

`/display/<token>` (the public TV screen) and `/share/<token>` (the guest sheet
link) are the core pages outside `AppFrame`: they are full-bleed, without the
header, footer or width tokens, because the TV fills a screen and the guest link
is opened for one sheet (see [parties.md](parties.md)).

## Request flow

```
Browser
  │  cookie: __Host-dcs_session=<uid>.<exp>.<jti>.<hmac>
  ▼
Next.js route handler
  │  getSessionUid(request)  → verifies HMAC + expiry, reads user.json
  │  requireAdmin(request)   → additionally checks role === "admin"
  │  requireModuleAccess()   → role × game catalog visibility
  ▼
src/lib/* (server-only)
  │  storage/ (data-dir, locks, atomic write, read cache),
  │  characters/ (store, history, shares), identity/ (login, account),
  │  game-catalog.ts, module-access.ts
  ▼
<data-dir>/users/<uid>/…   (JSON files)
<data-dir>/settings/game-catalog.json
```

- UI pages are mostly client components; they fetch the API with the cookie.
- Each card carries its edition accent: `gameAccentCss` turns
  `plugin.json#ui.theme` into `--card-accent`/`--card-accent-strong` (the
  stronger tone keeps the small badge text at AA), and the card uses them only
  for the badge and the left strip — buttons and borders keep host colours. The
  admin "core styles" flag (`edition.useHostTheme`) turns the accent off, the
  same way it turns off the edition theme on sheets. The player can opt out of
  game themes globally in **Settings → Interface** (`ui-game-theme` in
  localStorage, off by default): the sheet theme and the card accent appear
  only when the admin allows the game theme and the player enables it. Dialogs,
  sheets, popovers, selects and tooltips opened from the sheet receive the same
  `data-system` scope through a host context, so they use the edition palette
  and headline font too; overlays opened from the dashboard (import, share,
  admin) stay on host tokens.
- The dashboard orders cards by the user's saved order (`user.json#characterOrder`,
  `PUT /api/characters/order`); without it the most recently modified sheet comes
  first. Dragging a card's handle rewrites the order in the profile only — sheet
  files, exports and the DATA `rev` contract are untouched. The drag layer is
  `@dnd-kit` (pointer + keyboard sensors); the pointer activator is the handle,
  so clicking a card still opens the sheet.

### LAN mode and the edge

LAN mode is the explicit opt-in (`DCS_LAN=1`) for serving the same pages over
plain HTTP in a trusted local network. All pages, routes and role checks are the
same as in public mode; the public HTTPS contract is unchanged. Three
boundaries differ:

- **Cookies.** Public production sets `__Host-dcs_session` with `Secure`; LAN
  mode sets `dcs_session` without `Secure` or `__Host-`, because a browser does
  not send a `Secure` cookie over HTTP. The `dcs_2fa` and `dcs_sudo` cookies
  follow the same rule and `dcs_language` loses `Secure`.
  [`src/lib/security/cookie-flags.ts`](../src/lib/security/cookie-flags.ts) is
  the single source for flags and names; `DCS_LAN=1` with
  `DCS_COOKIE_SECURE=1` stops the boot, while `DCS_COOKIE_INSECURE=1` stays a
  development flag.
- **Client IP and edge.** With `DCS_EDGE=proxy` (the default public mode), the
  limiter trusts the last `X-Forwarded-For` hop and `X-Real-IP` written by the
  reverse proxy. With `DCS_EDGE=local` (the default when `DCS_LAN=1`; an
  explicit `DCS_EDGE=proxy` overrides it), [`scripts/lan-edge-shim.cjs`](../scripts/lan-edge-shim.cjs)
  is preloaded with `node --require` by [`scripts/start.mjs`](../scripts/start.mjs)
  in a checkout and by `start.js` in the archive: it overwrites `x-real-ip` with
  the socket address, deletes `X-Forwarded-For`, and
  [`src/lib/security/rate-limit.ts`](../src/lib/security/rate-limit.ts) reads
  only `x-real-ip`. A client cannot choose its rate-limit bucket in LAN mode.
  `next dev` loads no shim, so limits fall back to `unknown` there.
- **Bind address.** The standalone `server.js` behind the archive's
  `node start.js` binds to `HOSTNAME` (`0.0.0.0` by default; set
  `HOSTNAME=0.0.0.0` for LAN and `127.0.0.1` for the public loopback).
  `next start` ignores `HOSTNAME`, so `scripts/start.mjs` in a checkout turns a
  bindable `HOSTNAME` (an IP or `localhost`) into `-H` and, under `DCS_LAN=1`,
  falls back to `-H 0.0.0.0`; an explicit `-H` wins. Public deployments keep
  `-H 127.0.0.1` behind the proxy.

The startup warning is described under [Startup](#startup). The operator guide
is [lan.md](lan.md); the security trade-offs are in
[security.md](security.md#lan-mode-and-residual-risks).

### Page shell and widths

Every core page renders through `AppFrame`
(`src/components/layout/app-frame.tsx`). It owns the skip-link, the scrollable
`main`, `Header` and `SiteFooter`; the root layout keeps the document at
`100dvh`. The shell is capped by `--shell-max` (1152px), and the header,
content and footer share that container, so on 1440 they start at x=144, on
1024 at x=32 and on 390 at x=16.

Content widths are tokens, not page-local `max-w-*` values:

| Token                | Width | Pages                                                                             |
| -------------------- | ----- | --------------------------------------------------------------------------------- |
| `--content-auth`     | 448   | `/login`, `/reset-password`, `/verify-email`, `/join/<code>`                      |
| `--content-compact`  | 512   | `/error/[code]`, 404                                                              |
| `--content-narrow`   | 672   | `/settings`                                                                       |
| `--content-reading`  | 768   | `/about`, `/privacy`, `/terms`; the article of the legal pages                    |
| `--content-wide`     | 896   | `/new`, `/tables/new`, `/archive`                                                 |
| `--content-standard` | 1152  | `/`, `/demo`, `/tables`, `/tables/<id>`, `/admin`, `/admin/mail`, `/stats-editor` |

A narrow column is centered inside the shell (D20); `standard` matches the
shell edge. `/privacy` and `/terms` keep a 768px article and put the sticky
ToC in the free 160px gutter on desktop; below 1024 the ToC becomes
`<details>`.

`PageHeader` (`src/components/layout/page-header.tsx`) is the single page
heading: an `h1`, optional eyebrow, description, meta badges and actions. It
lives in the content, stacks on mobile, and is the only `h1` on a core page.
`Header.title` remains for the character sheet and the transition period; the
core no longer passes a title to the header.

### Back navigation

The browser history is the single source of truth. `src/lib/navigation-trail.ts`
keeps a stack of **places** with a cursor, synchronized with the browser's own
entries: `src/lib/navigation-history-sync.ts` wraps
`history.pushState`/`replaceState` (installed after Next's history patch by
`NavigationTrailRecorder`) and listens to `popstate`. Every history entry gets
`dcsIdx` in `history.state`, next to Next's fields and never replacing them;
`pushState` appends a place, `replaceState` updates the current one without
adding a step, and `popstate` moves the cursor. The per-tab stack is mirrored in
`sessionStorage` (`dcs.nav.places.v2`, at most 200 places) only to survive F5;
`readNavigationState` validates it, and when the stored stack or the current
entry's `dcsIdx` is missing or invalid, the stack starts from the current page.
Because the arrow and the browser's Back button walk the same entries, **Back
means "where I came from"** — the previous place in browser history, not a
fixed parent — and the arrow after a "back" never points forward.

A place is `pathname` + `search` (the hash is not part of it). Route policy is
centralized in `navigation-trail.ts`:

- **Non-places** keep their history entry (so browser Back/Forward stays
  aligned) but are never a Back target: `/login`, `/reset-password`,
  `/verify-email`, `/maintenance`, `/error/*` and `/display/*`; an arbitrary 404
  or a page that renders `ErrorScreen`/`UnavailableState` is marked as a
  non-place by `useInvalidateCurrentPlace()` (`src/hooks/use-smart-back.ts`).
  The arrow steps over such entries to the previous valid place; browser Back
  can still land on one, where the screen offers its own exits.
- **Places** are everything else, including `/join/<code>` and `/docs/**`. Tabs
  and scene layers are part of the URL, so they are part of the place and come
  back with it: table and archive `?tab=`, `?archived=1`, and the Scenes
  parameters (`chapter`, `location`, `locationView`, `sceneView`). Table and
  archive tab switches rewrite the current entry (`replaceState`), so Back
  returns to the previous page; settings and admin tabs are ordinary links and
  add a history step, so the arrow walks their tab history. Scenes layers push
  entries, so browser Back walks those layers, and closing an overlay does not
  leave a step (see [parties.md](parties.md)).
- **One-shot parameters** (`?panel=notes`, `?setup_phrase`) are
  cleaned with `replaceState` and are never Back targets. Wizard steps are
  addressable in the URL, but step transitions replace the entry and the wizard
  screens hide the header arrow; `/new` removes the wizard from history on
  creation, while `/tables/new` keeps its details URL for the created-table
  screen, which is a place and shows the arrow again.

`resolveBackTarget` (`src/lib/navigation-trail.ts`) decides the arrow target:
`back={false}` hides it; on `/` and on non-places there is no arrow; otherwise
the previous valid place wins, and a warm `override`/`?from=` is ignored so the
arrow cannot be pointed away from history. Only on a cold entry (or after a
reset) does
it fall back to an explicit `back` string or `parentRoute`
(`src/lib/routes.ts`). `?from=` is such a cold fallback on `/settings` (the
in-app Settings link is plain `/settings` and relies on history) and on
`/character/<id>`, where a cold `/new` creation adds `?from=/` so the new sheet
still has a Back to the dashboard. The fallback table is `/new/manual` → `/new`,
`/new/*` → `/new`, `/tables/new` → `/tables`, `/tables/<id>` → `/tables`,
`/tables/<id>/character/...` → `/tables/<id>`, `/character/<id>/history` →
`/character/<id>`, `/tables/<id>/run` and `/tables/<id>/gm` → `/tables/<id>`. Top-level pages have
no parent; admin tabs are peers, because the tabs themselves are the section
navigation. The table is explicit because stripping the last segment would point
`/share/<token>` at a missing `/share` page.

`useSmartBack` only reads the target; the header link calls
`useBackNavigation().navigateBackTo(href)` on a plain left click
(`src/lib/navigation-click.ts`). If the target is among previous entries it runs
`history.go(index - cursor)` — skipping non-places and restoring the original
tab or layer — otherwise it does `router.replace(href)`, so a cold fallback
never leaves a forward arrow behind. Modifier and middle clicks stay ordinary
links (new tab/window).

There is one primary Back per screen. The header arrow is it wherever the header
is shown; content buttons exist only for a different target or where the header
has no arrow: wizard steps (`CreateStepHeader`), `/join`, GM-RUN, and
error/unavailable states. `/new` and `/tables/new` hide the header arrow on
wizard steps; step transitions and step Back use `replace`, so steps add no
history entries, while the first step's Back and the Cancel actions are
back-like to `/` (the table wizard: `/tables`). Browser Back therefore leaves
the wizard to where it was opened. Both wizards canonicalize unknown/hidden/
disabled `game`/`edition` values to the nearest visible step (replace again,
never a new entry). The created-table screen (`/tables/new`) shows the arrow
again and leads to the origin or `/tables`. After character creation `/new`
replaces to the new sheet, so wizard entries drop out of history; on a cold
entry that URL carries `?from=/` as the explicit fallback, while a warm creation
leaves a clean URL and history decides.
`?panel=notes` opens the Notes panel once and is not a Back target.
`/character/<id>/history` keeps only the header arrow (no content "Back to
sheet" duplicate).

`/join/<code>` and `/docs` are places with an explicit link back to the app
(`Back to tables`; Fumadocs **Back to Dashboard**); `/display/<token>` is a
non-place, and its unavailable screen links Home.

Login (including the two-factor step), registration, logout/sign-out-everywhere,
session expiry (`401`) and account deletion call `resetNavigationTrail()`, so
history from another user or a deleted account is not inherited. After sign-in
`?next=` restores the previous `pathname + search` (`currentPathname()`); stale
`/new` and `/demo` targets fall back to the dashboard.

`--content-max` (1760px) is unchanged: character sheets and public share pages
use `AppFrame width="full"`, keep the game theme and the same slots, and are
not part of the core width scale (D3).

The dashboard character grid uses `repeat(auto-fill, minmax(18rem, 1fr))`
(16rem in compact view), so the 1152 shell shows three columns normally and
four in compact mode instead of a breakpoint ladder. On a phone (`< 768`) it
collapses to one column with compact cards. The **My tables** grid has its own
rule: one column and compact action tiles below `md`, then
`md:grid-cols-2 lg:grid-cols-3` with `md:auto-rows-[minmax(234px,auto)]`, so a
table card and an action tile share a 234 px cell and tabs do not change the
section height; see
[ui-contract.md](ui-contract.md#mobile-windows-dashboard-tables-and-characters).
Only the app header and the legal document TOC are sticky; the access panel on
`/settings` and `/admin` is an ordinary in-flow banner.

The core footer (`SiteFooter`: version, commit, branch, repository, license,
`/about`) is rendered at the end of each page's scrollable `main`, not in the
root layout: pages own `h-dvh` shells and scroll their own `main`, so a bar
under `{children}` would sit outside the viewport and never appear. `AppFrame`
keeps that contract and supplies the footer to every core page.

- `GET /admin` is a public HTML shell, but all data comes from `/api/admin/*`,
  which returns 401/403 without an active administrator. Client-side role is
  only used to show/hide the menu item.
- The data directory is selected by `DCS_DATA_DIR`; the default is `./data`.

## Write coordination

Two locks guard the data directory. `withDataLock()` is the global `mkdir`
mutex used by multi-file operations: registration and login rename, account
deletion, the game catalog, sessions/tokens/shares. `withSheetLock(key)` is an
in-process per-sheet queue used by single-sheet saves; different sheets run in
parallel, one sheet is serialized. A global operation waits for every active
key lock and blocks new ones, and a key operation waits while a global lock is
held (global has priority over new keys). The global `mkdir` lock remains
cross-process; the per-key coordination is local, which is safe because one
process per data dir is required (see below).

## Change events

Domain writes publish neutral in-process facts through
[`src/lib/events.ts`](../src/lib/events.ts) (kernel): a table, a character sheet
or a profile changed. An event carries identifiers only — no payload, no names,
no HP and no token — and a party event may add the changed resource topics and,
where one exists, the topic revision. The listener set lives on `globalThis` so
route and page chunks share it. A write inside `withDataLock` queues its
publication with `afterDataLock` and the callback runs after the global mutex is
released, so a subscriber never reads under the lock. The bus is not a durable
queue: a missed event is covered by the subscribed client's safety GET. The
shared `live` transport owns one bus subscription per hub, the connection
registry, SSE framing, heartbeat and active-connection limits; it never reads or
streams data. The display adapter keeps the token, the allowlist relevance and
the revalidation: it matches `party` events by table id, `character` events by
member uid or grant character id, and `profile` events by member uid; the
owner's profile revalidates the link, and each valid change only asks the TV to
re-read its payload through the existing `GET`. The table adapter in
`parties/live.ts` turns topics into per-viewer invalidations: it recomputes
membership, grants and settings, keeps hidden scenes and NPCs out, and closes the
stream with `gone` when access is lost. Unrelated tables receive nothing.

The browser half lives in [`src/lib/live/client/`](../src/lib/live/client/index.ts):
one `EventSource` per stream URL and tab, refcounted subscribers that own topic
sets, `changed` routing, visibility/online close and reopen, 3 s → 30 s backoff,
429 `Retry-After` and a terminal `gone`. It holds no React state and knows no
party, display or resource URL. `usePartyPolling` (and `usePartyResource`/
`useTableResource`) opts a resource into topics: while live, its 4 s/10 s timers
issue no GETs, `changed` triggers at most one conditional GET with in-flight
coalescing, a visible 60 s safety GET covers a missed event, and the normal
intervals remain as fallback. `usePartyLiveTopics` does the same for scene data
outside polling: the list uses `party.scenes`, the selected scene `scene:<id>`
with revision and dirty-editor guards. One table tab shares the stream across
card, roster, documents, journal, scene data and display-link status; the GM
workspace shares it with the scene session.

## Process-local read cache

`sessions.json`, every `user.json`, `index/logins.json`,
`settings/game-catalog.json` and each character sheet are parsed once and kept
in memory. A read is a `stat` plus a signature check on `(ino, mtimeMs, size)`;
`writeJsonAtomic` invalidates the entry after `rename`, so a write by the same
process is visible on the next read. An external edit changes the signature and
is picked up on the next `stat`.

Bounds are explicit: the parsed-JSON cache keeps at most **512** entries and
**16 MiB** of source JSON with a 5-minute TTL; the per-account list cache at
most **64** lists / **4 MiB** with a 60-second TTL. Concurrent misses on one
path share a single flight, and an invalidation detaches it, so a reader after
a write cannot receive or cache the previous version. Missing, broken and
invalid results are never stored as successful values. `/api/health` exposes
only sizes: `cache.read` and `cache.lists` (`entries`, `max`, `bytes`,
`maxBytes`) plus the derived caches below — no paths, keys or uids.

Domain caches use the same bounded primitive (`src/lib/storage/derived-cache.ts`):
the key contains the file signature or sheet revision and profile inputs, every
value has an entry/byte cap and TTL, and the domain rechecks it before use.
`scene-summaries.ts` keeps compact scene summaries (name, grid, background,
texture, counts, visibility and layout references) by scene-file signature, so
the GM and player scene lists validate file signatures without reading and
normalising every scene. `roster.ts`/`views.ts` keep plugin `partySummary`
values by sheet signature and roster/TV cards by profile+sheet signatures;
visibility, role and viewer filtering are applied per request, so identical
sheets granted to several tables reuse the summary without reusing an
authorization decision. `conditional-response.ts` maps a hash of all cheap
inputs (party record, visible profiles, journals, viewer/role, document file and
settings) to the ETag of the body: a matching `If-None-Match` answers `304`
before the card, roster, party list or document list is assembled; a changed
input has no entry and rebuilds the body. The card, party list, roster and
note/handout/journal lists carry `Cache-Control: private, no-cache` and a
strong `ETag`. The character list/summary, history-index and count caches use
the same bounded primitive.

The list cache validates itself with the same cheap signature the list `ETag`
uses: a `readdir` plus `(name, size, mtimeMs)` for every sheet file, not the
directory's inode/mtime. An in-place edit (the `EXDEV` fallback or an external
editor) does not change the directory mtime, but it does change the file's
signature, so the list is re-read on the next request instead of waiting for
the TTL. A request with a matching `If-None-Match` compares the signature and
answers `304` before any sheet is read, parsed or derived.

The cache assumes **one Node process per data directory**. Write-through
invalidation only knows this process's writes; a second process could still
serve its own copy between edits. Session revocation and account blocking stay
immediate because the write happens before the response and invalidates the
sessions/profile entry; a corrupt `sessions.json` still means "no live
sessions" (fail-closed). The cache stores only the value; it never changes what
is written to disk.

## Auth and sessions

- Identity is the immutable `uid` (UUID) stored in `users/<uid>/user.json`.
- The login (`username`) is a mutable attribute; the derived
  `index/logins.json` maps normalized login → uid and can be rebuilt by scanning
  `users/*/user.json`.
- The session cookie contains `<uid>.<exp>.<jti>.<hmac>`; the HMAC key comes
  from `DCS_SESSION_SECRET` or `<data-dir>/.session-secret` (created with mode
  `0600`). The cookie is `HttpOnly; SameSite=Lax`, `Secure` in production, and
  valid for 14 days. In LAN mode (`DCS_LAN=1`) it drops `Secure` and the
  `__Host-` prefix and is named `dcs_session` (as are `dcs_2fa`/`dcs_sudo`;
  `dcs_language` loses `Secure`), because LAN serves plain HTTP.
  [`src/lib/security/cookie-flags.ts`](../src/lib/security/cookie-flags.ts) is
  the single place that decides flags and names; public production keeps
  `Secure` + `__Host-`, and `DCS_LAN=1` with `DCS_COOKIE_SECURE=1` fails
  startup. See [lan.md](lan.md).
- `jti` points at a live record in `<data-dir>/sessions.json`
  ([`src/lib/security/sessions.ts`](../src/lib/security/sessions.ts)). Logout,
  password/phrase changes, recovery and administrator actions delete the record,
  so the cookie stops working at once instead of at its expiry.
- `getSessionUid()` also checks that the profile still exists and is not blocked.
  Blocking a user therefore invalidates their existing sessions on the next
  request.
- Roles live in `user.json` (`role: "admin" | "tester" | "user"`).
  `requireAdmin()` is the only server-side gate for `/api/admin/*`; `tester`
  behaves like `user` plus it may create `test` editions. The edition
  visibility matrix is enforced by `requireModuleAccess()` on creation.
- All API routes that touch user data take the uid from the session, never from
  the query or body. Creating a sheet additionally checks that the role may see
  the requested edition (403 otherwise).
- The public `/share/<token>` page is the one deliberate exception: it derives
  the owner from the hashed bearer token and renders one sheet read-only. The
  uid still never comes from the request; see [sharing.md](sharing.md).

See [admin.md](admin.md) for the admin invariants and
[data-storage.md](data-storage.md) for the file layout.

## Configuration layers

Settings live in three layers, each with one owner and one way to change it.
New settings go into the layer that matches how they are changed; a fourth
"just in case" env variable for a live toggle is not added.

| Layer           | Source                                                                                        | Read by                                                                     | Changes                    | Validation and unknown names                                                                                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Environment     | `DCS_*` in the process environment; [`.env.example`](../.env.example) is the reference        | [`src/lib/env.ts`](../src/lib/env.ts) and the consumer modules              | restart / redeploy         | `runtimeEnvSchema` parsed by `validateRuntimeEnv()` when `next.config.ts` loads and again from `src/instrumentation-node.ts`; a bad form stops the start (`EnvConfigError`); unknown `DCS_*` names log `env.unknown_dcs` |
| Instance config | `dcs.config.json` (or the file from `DCS_CONFIG_PATH`), plus inline `DCS_CONFIG` JSON over it | [`src/lib/config.ts`](../src/lib/config.ts); cached once per process        | restart                    | zod `instanceConfigSchema`; merge order built-in defaults → file → `DCS_CONFIG`; unknown keys on every level log `config.unknown_keys`; an invalid file or value stops the start                                         |
| Site settings   | `<data-dir>/site-settings.json`                                                               | [`src/lib/site-settings.ts`](../src/lib/site-settings.ts), one-second cache | immediately, from `/admin` | zod `siteSettingsSchema`; a missing or corrupt file falls back to defaults                                                                                                                                               |

- **Environment** (`src/lib/env.ts`) holds deployment knobs and secrets that
  belong to the process: paths (`DCS_DATA_DIR`), keys (`DCS_SESSION_SECRET`,
  `DCS_TOTP_KEY`, `DCS_INVITE_KEY`), cookie/LAN/edge modes, limits, build
  metadata, `DCS_CONFIG_PATH`/`DCS_CONFIG` and the boolean operator flags
  `DCS_SERVER_DERIVE`/`DCS_QUIET_ADMIN_CREDS`. Defaults and behaviour stay in
  the consumer modules (data-dir, session, history, mail, startup); the schema
  validates only the form. The deployment table is in
  [deployment.md](deployment.md#environment-variables). The schema is
  deliberately **not `.strict()`**: `process.env` is a shared OS channel that
  also carries variables for the launch wrappers (`DCS_AUTO_UPGRADE`,
  `DCS_BACKUP_DIR`), build/L2/CI, the proxy, stands and tests, so rejecting
  unknown names would break them. Unknown `DCS_*` names outside the schema and
  the script allowlists (`KNOWN_NON_RUNTIME_ENV` and prefixes in `env.ts`) are
  reported as `env.unknown_dcs` at boot instead of being ignored silently.
  Adding a runtime variable means adding it to `runtimeEnvSchema`,
  `.env.example` and the deployment schema table;
  `tests/unit/deploy-env-docs.test.ts` keeps the last two in sync.
- **Instance config** (`src/lib/config.ts`, `dcs.config.json`) holds static
  per-instance values: site name and `instance.publicUrl`, `legal.*` (the
  privacy/terms switches, operator details, `ageMinimum`), `hosting`,
  `dev.allowedOrigins` and the optional `mail` block (the SMTP password lives
  only here, never in env or the data directory). Precedence: built-in
  defaults → the file from `DCS_CONFIG_PATH` (default `./dcs.config.json`) →
  inline `DCS_CONFIG` JSON. The file is read once per process
  (`getInstanceConfig()` caches it), so a change needs a restart. Unknown keys
  on any level warn as `config.unknown_keys`; `$comment` is ignored. A broken
  file or invalid value stops the start instead of silently falling back:
  operator details and legal switches must not be replaced.
- **Site settings** (`src/lib/site-settings.ts`, `<data-dir>/site-settings.json`)
  are the runtime toggles an administrator changes on the live site from
  `/admin`: `registration.open`, `access.loginRestrictedToStaff`,
  `access.maintenance`, `mail.paused`. The whole file is written atomically and
  read with a one-second cache, so a toggle takes effect almost immediately
  without a restart. A missing or corrupt file falls back to defaults
  (registration open, no maintenance, mail not paused).

**Accepted debt (CFG-1).** The schema and config loader are validators, not a
dependency-injection container: `process.env.*` is still read pointwise in
several modules (data directory, session, history, app-info, links, invites,
TOTP, admin bootstrap, startup/instrumentation, layout), and product constants
stay in code — the default `./data`, the 14-day retention/session conventions,
the `dcs_session` cookie name and port `3000`. Moving every read behind one
typed config object is a separate refactor and is intentionally not done in
passing. The rule for new work is to add each setting to its own layer (env for
deployment/secret/bootstrap values, `dcs.config.json` for static instance data,
`site-settings.json` for live toggles) instead of starting a new ad-hoc read.

## Startup

`src/instrumentation.ts` runs once per Node server process (dev and production)
and calls `src/lib/startup.ts`. Before the startup pass it validates the runtime
environment (`validateRuntimeEnv()` in [`src/lib/env.ts`](../src/lib/env.ts))
and, with `DCS_LAN=1`, logs one `severity=warn`, `event=lan_mode` line (`edge`,
`tls: "none"`, `trust: "trusted-network-only"`); the warning is emitted before
the maintenance pass, so it survives a preflight failure. The first startup step
is the instance lock: `<data-dir>/.instance.lock` records the PID, and a second
process on the same directory logs a fatal error and exits before serving or
writing (see [storage.md](storage.md)).

1. **Data baseline preflight** — before any read that could normalize or
   quarantine data, the working and `.trash` trees are checked against the
   baseline versions: profile 9; sheets 4/11/9/5 by `systemId`; scene 12; party 5.
   A file below the minimum, above/unknown to it, unreadable, or a sheet without
   a known `systemId` stops the start, prints the files and the
   `npm run data:upgrade -- --dry-run` command, releases the instance lock and
   exits with code 1. There is no root marker file: versions live inside each
   record. `.bak`, history, quarantine, mail, index, settings, secrets, state,
   shares and v1 documents/invites are not part of the check. The data is
   converted offline before the server starts ([ADR 0013](adr/0013-data-baseline.md));
   the runtime never migrates on read or at startup.
2. **Best-effort maintenance after the preflight** — once every file is on the
   baseline, the remaining steps log failures instead of blocking the start:
   - **Profile check** — `users/<uid>/user.json` on schema 9 gets missing fields
     (`role`, `isBlocked`, `createdAt`/`updatedAt`, …) filled in; existing
     values (including `tester`) are preserved. Older profiles are never
     rewritten here (preflight would have stopped them).
   - **Character sheets** — current-schema sheets are validated, repaired and
     have their derived values recomputed (`normalizeAllCharacters`); an older
     sheet is not migrated.
   - **Party sweep** — expired invites and dangling grants are cleaned up; the
     party schema version is not bumped.
   - **Derived indices** — `index/logins.json`, the email index and account
     reservations are rebuilt from the profiles.
   - **Retention and trash** — expired mail tokens/outbox entries and trash
     entries are pruned.
   - **Recovery phrases** — plaintext recovery phrases left by older versions
     are hashed to scrypt (password hashes are not touched; login keeps working).
   - **Administrator bootstrap** — if no active administrator exists, a service
     account is created with a generated password (console + data-dir file).
3. **After startup** — the mail worker starts, and a daily sweep repeats the
   trash, consent-log and mail retention cleanup.

Preflight errors are not best-effort: they stop the process before maintenance
can touch the data. The offline counterpart is `npm run data:upgrade`: dry-run
by default; `--apply` takes a full tar backup outside the data directory and
refuses to run while `.instance.lock` is live. The launch points — `predev` for
the development server, `scripts/start.mjs` for a checkout production start,
the generated archive `start.js`, and the launcher before it spawns a server —
invoke the same script with `--auto` before the Next.js process starts, so the
runtime still never migrates on read or at startup; `DCS_AUTO_UPGRADE=0`
disables the automatic mode. A data directory that becomes
unwritable after the preflight still starts; its maintenance failures are
logged and reported, while preflight failures always stop the process.

## Client state

- `LocalAuthProvider` keeps a localStorage snapshot of the profile for instant
  rendering, then refreshes it from `GET /api/auth/session`. A 401 clears the
  snapshot (account deleted or blocked).
- `CharacterProvider` loads the user's sheets from `/api/characters`, applies
  pending drafts/edits and saves through the queue policy of the client save
  engine in `@/lib/storage/client` (`createSaveQueue`: one PUT per sheet in
  flight, coalesced batches, retries). The server additionally drops late writes
  using `__page`/`__seq` tokens. The scene editor uses the `autosave` policy of
  the same engine (manual save, 60-second safety save, save on hide, `409`
  dialog) and table documents/journal sessions use the `manual` policy (see
  [storage.md](storage.md)).
- **One edit mode, autosaving sections.** A sheet opens in view
  (`editMode: false`); a single toggle in the header (or the compact rail on a
  phone) switches the whole sheet and the companion, and the mode is not
  remembered between visits. Sections read `editMode`/`setEditMode` from
  `CharacterContext` and keep their editable copy in `useSectionDraft`: the
  draft saves itself after a 700 ms pause and on `focusout`, and
  `SheetHandle.saveAll()` flushes the sheet registry (`SheetSaveRegistryProvider`
  in `CharacterProvider`; `saveAll`/`discardAll`/`hasDirty`). Add buttons stay
  visible in view (except `readOnly`), switch edit mode on and create a draft
  row; an untouched Add row is filtered by `save` and dropped by `discardAll`.
  `hasUnsavedChanges` is derived from the registry, not set by sections, and
  `editMode`/drafts never enter the sheet JSON. The exit dialog
  (`SheetUnsavedDialog`: Save / Discard / Stay) appears when leaving edit mode,
  switching a compact section, or opening Share/History/Notes with dirty
  drafts; while it is open autosave is suspended, so a blur or timer cannot
  write before "Discard". The page flushes the registry before opening modal
  editors and before navigation; a `409`/failed save stays with the save queue
  and `UnsavedIndicator`. Modal editors (`NotesSheet`, `QuestJournalSheet`,
  `HouseRulesDialog`, `NarrativeSheet`) keep their own Save/Cancel controls. A
  guest share runs `SharedCharacterProvider` (`readOnly: true`,
  `editMode: false`, no-op mutations), so the toggle and Add are absent.
- The only sheet data kept in the browser is a patch that could not be sent:
  `localStorage` key `dcs:unsaved:v1:<uid>` holds the changed fields, their
  server values before the edit (`base`), the base `rev` and the time for at
  most 24 hours. It is removed once the save reaches the server, on sign-out or
  on TTL expiry; it is never rendered as the sheet itself and never leaves the
  device. When the sheet moved on meanwhile, «Применить» performs a three-way
  merge per field: fields already changed on the server keep the server value
  (and are reported with `common.unsavedPartialApply`), independent local
  edits are applied (`mergeRestoredPatch`, D93). Entries of the old format
  without `base` are dropped on read, because they cannot be merged safely.
  D&D sheet sections send minimal patches (only changed fields), so a spell
  edit does not carry stale spell-slot levels and an XP/multiclass edit does
  not carry stale levels/classes (D93).
- Windows of one device stay in sync through `BroadcastChannel`
  (`dcs:characters`): a save sends `{ type: "character", id, rev }`, and a
  create/delete/archive/order sends `{ type: "list" }`; the receiving tab
  re-reads through the same unsaved-input gate, and a message for a revision
  the tab already shows is ignored. Across devices the fallback is polling:
  every 20 s with ±20 % jitter while the tab is visible and on `/` or a sheet
  page, `304` keeping it cheap, a backoff up to 300 s after errors, and no
  requests at all from a hidden tab.
- Returning to the app re-reads data: `visibilitychange`, `focus`, `pageshow`
  with `persisted` (bfcache) and `online`. The dashboard refreshes the list, a
  sheet page refreshes only that sheet; both send `If-None-Match` and treat
  `304` as "nothing changed". Unsaved forms and a non-empty save queue defer
  the incoming update instead of overwriting it — it is applied once, after the
  queue drains. A `409 rev_mismatch` from a save is not retried as `5xx`: the
  client takes the current `rev` from the response and repeats its partial
  patch once, leaving the rest of the sheet untouched — D&D sections now send
  minimal patches (only changed fields), so stale sibling fields are not part
  of that retry (D93). Its own `PUT` updates
  only the stored `rev`; the keepalive flush at `pagehide` carries `If-Match`
  for the same reason.
- The UI language is a `dcs_language` cookie (`en`/`ru`, one year,
  `SameSite=Lax`, not `HttpOnly`) mirrored into `user.json#language`; the theme
  stays in localStorage. With no stored theme the app follows the system
  light/dark preference (`prefers-color-scheme`); the header menu's System item
  returns to that after a manual light, dark or warm choice. The root layout
  reads the cookie and `Accept-Language` on the server, so the first document
  already carries the right `<html lang>` and strings — every page is rendered
  per request, which costs no HTTP caching because HTML is `no-store` anyway.
  Switching the
  language updates the attribute, the cookie and, for a signed-in user, the
  profile without a reload. Sheets support a compact view and independent
  text/UI scaling. Which sheet blocks are collapsed is a device preference as
  well (`sheet-collapse:v1:<block-id>` in localStorage): it survives reloads
  but never enters the sheet JSON or the export.
- `GET /api/games` returns the games/editions visible to the current role and
  the optional site-title override; the creation wizard and `/demo` render from
  it. The header caches the title for the session.
- Two client-side watches guard the open tab. `BuildWatcher` polls
  `GET /api/version` (15 s in development, 60 s in production, visible tab only)
  and shows a banner when the server reports another `buildId`; `ClientErrorGuard`
  does the same for chunk-load failures seen on `window`
  `error`/`unhandledrejection`. The banner only informs — nothing reloads on its
  own, because the tab may hold unsaved input.

### Error surfaces

Every status the UI can explain has one screen and one source of truth
(`src/lib/error-pages.ts`: the code list and the actions).

| Surface                                  | Status                          | What it shows                                                                                                                                                                                                                                          |
| ---------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/not-found.tsx`                  | 404                             | unknown route and `notFound()`; branded `not-found-page`, not Next's English default                                                                                                                                                                   |
| `src/app/error.tsx`                      | 500 / 503                       | segment render error; a chunk-load failure becomes 503 (the build changed) and offers reload, not retry                                                                                                                                                |
| `src/app/global-error.tsx`               | 500                             | root layout failed; no providers or Tailwind, inline styles and the same dictionaries                                                                                                                                                                  |
| `src/app/error/<code>/page.tsx`          | 400/401/403/409/413/429/500/503 | linkable informational page; `/error/404` deliberately calls `notFound()`                                                                                                                                                                              |
| `UnavailableState`, `SheetErrorBoundary` | context-specific                | inline cards inside a working page (load failed, plugin render failed); core table and GM-RUN screens use `AppFrame width="standard"` (`layout="shell"`, header/content/footer share the 1152 shell), while sheet and share errors keep `width="full"` |

Titles and hints live under `error.<code>.*` in both site languages; the screen
never renders a raw status or an i18n key. The `Retry` action re-renders the
segment and keeps unsaved input, while `Reload page` is used when the tab state
has already diverged from the server (429, 503, chunk error).

Pages are rendered per request, so a `notFound()` thrown by a page answers the
correct `404` status with a shell that hydrates the branded screen on the client;
an unmatched route still gets the screen server-rendered. The smoke test checks
the status, and `tests/visual/robustness.spec.ts` checks what a browser shows.
The root `loading.tsx` was removed for that reason: with the Suspense boundary in
place the shell was flushed first and the same `notFound()` answered `200`.

## Related

- [lan.md](lan.md) — LAN mode: plain HTTP in a trusted network, cookie flags, edge and limits
- [security.md](security.md) — threat model, trust boundaries and residual risks
- [game-modules.md](game-modules.md) — how a game/edition is added
- [storage.md](storage.md) — write protocol, locks, instance guard, client save engine
- [data-storage.md](data-storage.md) — concrete files and schemas
- [api.md](api.md) — endpoints and OpenAPI docs
- [testing.md](testing.md) — how the behaviour is verified
