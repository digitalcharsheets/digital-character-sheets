# Changelog

All notable player-facing and operator-facing changes to the Digital Character
Sheets core: the app, HTTP API, storage, security, administration, build,
documentation and the plugin SDK. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0/), versions follow
[Semantic Versioning](https://semver.org/), and the released version is the
`version` field in `package.json`.

Game plugins have their own versions and changelogs:

- [Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md) — `dh1`
- [Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md) — `dh2`
- [Dungeons & Dragons 5th Edition](src/games/dnd5e/CHANGELOG.md) — `dnd5e`
- [Sandbox](src/games/sandbox/CHANGELOG.md) — `sandbox`

This file does not list plugin versions or game-specific changes after 0.7.0.
Before 0.7.0, when plugins had no versions of their own, game changes were part
of the app release and remain in the history below.

**Release history note (2026-12-12).** Versions 0.39.0–0.42.1 were internal
milestones of the table feature: they were verified and released to the stand
but did not receive annotated release tags, so the tag history restarts with
0.42.2/0.42.3. Their entries stay below as history. 0.42.2 is **defective**:
the scene fixes it announced were not actually applied; they are corrected in
0.42.3.

## [Unreleased]

## [0.64.0-rc.1] - 2026-12-29

### Added

- **Nightly 100-table profile gate.** `perf/budgets.json` records the calibrated thresholds for the 100-table `party-idle` and `party-active` scenarios measured on the perf stand at the 0.63.0-rc.5 runtime (three 20 s runs with a 3 s warmup): `party-idle` gates the server event-loop p99, and `party-active` gates RPS, p95, p99 and event-loop p99 with the existing median and 15 %/33 % headroom; errors, non-2xx and dropped SSE streams remain hard failures. `test:load --assert` now enforces p99 as well, and `scripts/perf/stand-nightly.sh` runs both party scenarios three times with `--assert`, 20 s per scenario and a 3 s warmup after the existing small-sheet and share-page runs. The profile holds 300 idle streams (100 TVs + 200 table tabs) and 320 active streams with 20 GMs under the default limits. No plugin SDK/game-module, UI contract, palette, visual-PNG, schema, i18n, dependency or API change; API stays 1.23.0. In the final 3 × 20 s profile the active p95/p99 fell from the stage-1 baseline 239.81/338.718 ms to 99.015/128.201 ms while idle HTTP GETs fell from 2,900 to 0 per 20 s; the 420 active scene-content PATCHes wrote no `party.json` and no `party.json.bak`.
- **Authenticated table SSE and live limits.** `GET /api/parties/{id}/events` streams invalidation topics with optional revisions for a table; connections are filtered by GM/player rights, coalesced, closed with `gone` on access loss, and limited by `DCS_LIVE_MAX_*` (defaults 1000 total, 64/IP, 8/user, 24/party, 4/token). `/api/health` reports active live connections/hubs and effective limits. API contract 1.21.0, OpenAPI and operator docs updated. No schema or data change.
- **Document-list validators and bounded cache diagnostics.** `GET` note, handout and journal lists now send a strong `ETag` with `Cache-Control: private, no-cache` and answer `304` before reading the document file when the viewer, role, table settings and file signature are unchanged. `/api/health` reports cache entry counts and byte usage/caps (`cache.read`, `cache.lists`, `cache.derived`) without keys, paths or uids. API contract 1.22.0; OpenAPI and docs updated. No schema or data change.

### Changed

- **`scenesRev` is a structural revision; content scene PATCHes no longer write the table.** `party.json.scenesRev` now increases only when the scene set, order, active scene, chapters, locations or placements change, or when an operation actually changes `party.json` (auto-fit). A content-only `PATCH /api/parties/{id}/scenes/{sceneId}` (`name`, `texture`, `primitives`, `tokens`, `initiative`, `visibleToPlayers`, or `grid`/`background` that cause no layout change) writes only the scene file and advances `scene.rev`, publishes `scene:<id>` (and `party.scenes` only when the list summary changed), and leaves `party.json`, its `.bak` and `scenesRev` untouched; the TV still re-reads on the same `party` event, and the per-scene `If-Match` and layout `If-Match` keep working as before. Locking, validation and the scene→party→response compensation for auto-fit and structural operations are preserved. No schema, data, export/import, UI, i18n or dependency change; API contract 1.23.0.
- **Scene PATCH writes without a directory walk or a runtime `.bak`.** Party-directory quota now uses an in-memory per-party counter that is initialized on first use, adjusted by each write and removal, and reconciled with the disk every 60 s and within 90% of the limit; external files are counted by the next reconciliation and the 20 MiB limit is unchanged. `updatePartyScene` skips the layout read and other scene files when a PATCH contains none of `grid`/`background`/`portals` (tokens and initiative are the hot case), while layout validation, auto-fit and structural errors are unchanged. An explicit `X-DCS-Scene-Save: runtime` header marks a GM run-screen save: the scene file stays atomic and durable but `<scene>.json.bak` is not refreshed; without the header the `.bak` is updated as before, and the header does not change rights, `If-Match`, validation or quota. No schema, export, UI, i18n, dependency or API-version change.
- **Table reads reuse bounded derived caches and answer `304` before assembly.** The read cache joins concurrent reads of one file into a single flight, caps itself by entries and source bytes (512 / 16 MiB, 5-minute TTL), detaches an invalidated flight and does not store missing/broken values. Scene summaries are cached by scene-file signature for the GM and player lists; `partySummary` and roster/TV cards are cached by sheet, profile and system inputs, so identical sheets across tables share a summary while viewer, role and table rights are applied per request. The party card, party list, roster and note/handout/journal lists check a cheap input signature and return `304` before assembly; external file edits remain visible on the next read and changed inputs rebuild the body/ETag. No UI, i18n, plugin or dependency change.
- **Table screens consume one SSE per tab instead of polling.** The table card, roster, notes/handouts, journal, player scene list, opened scene, display-link status and the GM workspace now share one authenticated table SSE (`GET /api/parties/{id}/events`) per tab. While the stream is live, the 4 s/10 s resource GETs and status polls stop; a matching `changed` topic triggers a conditional GET, with a visible 60 s safety read, snapshot after reconnect/visible return, hidden-tab close, and `401`/`403`/`404`/`429` handling. The former intervals remain as fallback. The browser transport is `src/lib/live/client/` (one EventSource per URL, subscriber refcount, topics, backoff); no API, schema, i18n, visible UI or dependency change.
- **Shared SSE transport for the TV invalidation stream.** The connection registry, SSE framing, heartbeat, active-connection limits and cleanup moved into an enforced `live` system; display remains the adapter for the display token, allowlist relevance and link revalidation. One hub per display token shares one change-bus listener and heartbeat across its connections. The endpoint, headers, limits and UI behavior are unchanged.
- **TV and table SSE share the live cap defaults.** The TV and table streams use the same process/IP caps and the TV keeps 4 per token; the table adds 8 per user and 24 per table. Open-rate limits remain 30/minute per IP for TV and 30/minute per IP+user for tables. All active caps are configurable through `DCS_LIVE_MAX_*`.

## [0.63.0-rc.5] - 2026-12-28

### Fixed

- **Navigation trail no longer schedules React updates from history insertion effects.** Next's router writes `history.pushState`/`replaceState` inside `useInsertionEffect`; the trail store now updates its snapshot synchronously but notifies `useSyncExternalStore` subscribers in a microtask, avoiding React's development error `useInsertionEffect must not schedule updates` during navigation.

## [0.63.0-rc.4] - 2026-12-28

### Fixed

- **Installer integration test is independent of the 7-Zip version.** The L2 `makensis` test no longer requires 7-Zip < 26 to list the NSIS-generated `uninstall.exe`; `WriteUninstaller` is asserted by the installer template tests, and the installed uninstaller remains covered by the Windows installer smoke. This restores CI now that `nsis` is installed for the static NSIS check. The release candidate otherwise matches 0.63.0-rc.3.

## [0.63.0-rc.3] - 2026-12-28

### Changed

- **Scene tree became the library.** In the GM workspace the edit tree now manages chapters, locations and scenes via context actions (mouse/Shift+F10, or ⋯ on touch): create/rename/delete/reorder, move scenes between chapters and locations, create from templates, duplicate, and toggle live; keyboard arrows/Home/End walk the tree. Empty chapters/locations are visible only in edit mode; the old library’s chapter/location dialogs are shared. The embedded location overview no longer repeats its own back button, title or Done in the workspace.
- **The old GM Scenes editor is removed.** The Scenes tab is now a read-only launcher (cards/previews, live status, read-only scene/location viewers, Open workspace and Edit scene); the old SceneEditor portal, card library editor and URL/history stack are gone. Old GM `scene`/`chapter`/`location`/`locationView`/`sceneView` links redirect to the workspace. In editing, Done flushes the save and refreshes the list, and the launcher viewer can start Run game.
- **GM scene workspace edits inline.** `/tables/<id>/gm` now serves both Run game and editing from one `useSceneSession`: the header switch waits for pending PATCH before changing mode, the current scene/camera/active scene survive, and `mode`, `scene` plus edit `location`/`chapter` live in the URL (F5 keeps them). The shared chapter/location/scene tree opens the location overview and returns to the inline editor; the old Scenes-tab editor and legacy fallback were removed; `/run` stays a redirect. The edit header’s **Done** opens the location overview or clears an unparented selection, editing the live scene warns that changes appear on TV after saving, and the no-scene state has a hint. Phone remains run-only; undo and selection are mode-local.
- **GM scene workspace opens at `/tables/<id>/gm`.** The old `/tables/<id>/run` redirects there with the query preserved, `?scene=` is now a persistent deep link (F5 opens the same scene), and the table/editor “Run game” buttons target the new address. Opening a scene and “Run game” no longer switch the broadcast; the header air toggle remains the explicit control, and portal transitions keep their existing activation behavior.
- **The format and static gate covers scripts and service configs.** `npm run format`/`format:check` now run Prettier on Markdown and, via plugins, shell, nginx and INI/systemd files; clang-format on `scripts/wintray/**/*.{cpp,h}`; `@nsis/dent` on NSIS; and `pwsh-formatter` on PowerShell. ShellCheck checks `.sh` warnings/errors; `eslint-plugin-powershell` enforces high-risk PSScriptAnalyzer rules; `makensis -PPO` syntax-checks `.nsi`, `windres` checks `.rc` and `systemd-analyze` verifies unit files when the system tool is present (CI installs ShellCheck, MinGW and NSIS; the step prints an explicit skip otherwise). `.cmd`/`.bat` have no canonical formatter and remain covered by EOL and Windows smoke runs. The generated `THIRD-PARTY-NOTICES.md` stays excluded from Prettier. `npm run verify` runs the formatters and linters.

## [0.63.0-rc.2] - 2026-12-27

### Added

- **Public presentation and opt-in demo access.** `dcs.config.json` gains a top-level `showcase` block with `presentation` and `demo`, both false by default. With `presentation=true`, a guest on `/` sees a product presentation, `/showcase` serves the same presentation to any visitor by direct URL; `/` for a signed-in user remains the dashboard. With `demo=true`, `/demo` and guest character creation (`/new`, `/new/manual`) stay available; with `demo=false` they redirect to `/` and `/login`. The login page links to `/demo` only when demo is on and presentation is off, and the empty dashboard's welcome link is rendered only when demo is on. `/share`, `/display`, `/connect` and the API are unaffected. The presentation uses real stills from the refreshed demo recording, keeps its game-independent copy generic, and does not import the game registry or a character sheet. `/demo` keeps the live character-sheet preview and adds capability cards, the refreshed GIF and a closing CTA. The README demo GIF, poster and `docs/media/demo.json` were re-recorded on 0.63 with the existing demo pipeline. Existing installations without the `showcase` block get both flags off and need to opt in explicitly.

## [0.63.0-rc.1] - 2026-12-27

### Added

- **Explicit wall modes: Line or Area.** Every closed wall now has `wallMode: 'line' | 'area'`; Area fills the footprint (room walls, corridor walls, columns and other solid walls), Line keeps the old contour (the arena ring). Open walls never carry the field and a new closed wall starts as Area. The inspector offers **Line | Area** with a mixed state; `width` is hidden for Area and returns for Line. Area walls are filled in flat/skew, become extruded footprints with even-odd holes in the diorama, keep D94 tokens on/behind/in front correct, and work as areas in knife Split/Window and Boolean (line walls are excluded from Boolean). The built-in Room/Corridor/Arena templates use the modes, and Room's door is a real gap in the wall. `wallMode` survives templates, clipboard, duplication, scene export/import, TV/player payload, `data:upgrade` and portable export.

### Changed

- **Scene schema v12, portable 5.11, API 1.20.0, data target 12.** v11 scenes, drafts, user templates, clipboard and portable files are upgraded to v12 with the line/area heuristic (`rect` with `min(w,h) ≤ 1.5` or `ellipse` with `rx,ry ≤ 1.5` become Area; other closed shapes stay Line); `data:upgrade --dry-run/--apply` reports `wallAreas`/`wallLines`, writes `.bak`, is idempotent and refuses v13+. The new fixture `wall-modes` covers all closed types, open walls and tokens behind/on/before an Area wall.

### Fixed

- **A token in front of a wall stays in front in the cinematic TV diorama.** The wall-token order treated any token whose cell reached the wall strip as "on the wall", so a 3×3 token in front of a curved wall could be painted under it. A token is now covered only when its centre is on or behind the wall line; a token whose centre is in front stays visible even when its cell touches the wall. The `wall-occlusion` tests now cover a 3×3 token adjacent to a wall.

## [0.62.0-rc.1] - 2026-12-26

### Added

- **The TV screen follows table changes over SSE.** `GET /api/display/<token>/events` is an invalidation-only stream (`ready`, `changed`, `ping`, `gone`) that never carries the payload, names, vitals or the token. The screen reads the payload with its existing `If-None-Match`/`ETag` contract after `changed`, so there is no periodic GET while the stream is healthy; a missed event is covered by a 60 s visible safety check. When the stream is unavailable the client falls back to the 2.5 s GET; a hidden tab closes the stream and timers, a visible return and `online` perform an immediate snapshot GET, reconnect is a snapshot, `404`/`gone` stops the screen with the shared unavailable view and `429` waits out `Retry-After`. The footer shows live updates (`display.liveUpdates`) vs `auto-refresh`, and the Live indicator pulses only on a new payload. Revoke, expiry, archive, table deletion and a blocked owner close the stream. The reference nginx configs add `proxy_buffering off` for the stream; LAN mode remains direct and needs no proxy. The HTTP API contract is **1.19.0**.

### Removed

- **Legacy nginx redirect hosts are gone from the reference configs.** `deploy/nginx/dcs.conf` serves only the canonical production `dcsheets.space` (with plain HTTP still redirecting to HTTPS) and `deploy/nginx/dcs-dev.conf` only the dev bench `dev.dcsheets.space`; the old `*.thfree.space` 301 server blocks were removed.

## [0.61.0-rc.1] - 2026-12-26

### Changed

- **TV tokens glide to saved positions.** A moved token on `/display` now travels from its old point to the new one with a 180–320 ms ease-out animation instead of jumping; its label, leader and ghost/focused copy follow the same offset. The first frame, a scene or view change, a return from a hidden tab, `online`/`pageshow`, a reconnect or a rate-limit pause are snapshots and do not animate; `prefers-reduced-motion` disables the motion; hidden tokens disappear immediately. The final position is the server coordinate, motion is presentation-only and the API, payload, schema and other screens are unchanged.

## [0.60.1-rc.1] - 2026-12-25

### Changed

- **Theme follows the system by default.** A visitor without a saved theme now
  gets the system light/dark preference (`prefers-color-scheme`); the header
  theme menu has a **System** item to return to it after choosing light, dark or
  warm. The explicit choice is still stored per device in localStorage, and the
  TV screen highlights the theme the system preference resolved to.
- **Table descriptions replace a lone edition label.** The sheet's table popover
  shows the table description (two-line clamp) when present and no longer
  repeats the edition; the created-table confirmation shows the description,
  falling back to `Game · Edition`; the invite preview shows the description
  and `Game · Edition`. The owner-only sheet-to-tables API now includes
  `description`; the HTTP API contract is **1.18.0**.
- **One header pattern for table and character cards.** Both cards now use the
  same order: optional top badges, title, the two-line game/edition badge,
  primary meta, secondary meta, then the action row. The character card is now a
  full-card link, so its separate “View Sheet” button is gone, and the table
  card no longer prints the redundant “Open table →” hint. Hover border/shadow
  and the focus ring are shared; the 234 px table card and 218 px phone card
  keep their heights.
- **One gallery card for locations and standalone scenes.** `LocationCard` and
  `SceneCard` now share `GalleryCard`: a 16:10 preview with the same hover
  gradient, drag handle, title, two meta lines (counts; grid size, cell step and
  background) and a full-width **Open** button. The GM keeps the edit pencil and
  one overflow menu for order/move and delete; the scene also keeps its
  activation circle. The GM library's two sections use the same 16rem grid and
  the same dashed empty-state placeholder; the player uses the same card and
  track width. Per-locale dictionaries now hold **2212** keys; no API, schema
  or export change.

## [0.60.0] - 2026-12-25

**Stable release.** Consolidates the `0.59.0-rc.1`–`rc.2` and
`0.60.0-rc.1`–`rc.2` lines since `v0.58.0`; detailed per-change notes are in
the sections below. Release assets: **8** — the seven base files (node
`tar.gz`/`zip`, `win-x64` zip, `mac-arm64` zip, `linux-x64` `tar.gz`,
`SHA256SUMS`, `SHA256SUMS.sig`) plus the Windows per-user
`dcs-0.60.0-win-x64-setup.exe`.

Game plugin changes from the `0.59.0` line: see the
[Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md),
[Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md),
[Dungeons & Dragons 5th Edition](src/games/dnd5e/CHANGELOG.md) and
[Sandbox](src/games/sandbox/CHANGELOG.md) changelogs.

### Highlights since 0.58.0

- **Windows: console-free tray product (WINTRAY).** The Windows app now
  starts `dcs-tray.exe`, a native Win32 tray helper that hides the desktop
  agent and server, shows the server state, opens the app and the connect page,
  starts/stops/restarts the server, and handles first-run credentials and
  autostart. Tray settings manage the port, LAN access (UAC helper), data and
  backup folders; backup, restore and moving `data/`/`backups/` go through
  confirmations and a verified transaction (pre-backup, SHA-256 manifest,
  atomic switch, rollback on failure; a crash never leaves two active data
  folders). The installer, updater and uninstaller are rebuilt around the tray
  product: updates over a running tray with rollback, explicit data/backup
  choices on uninstall, silent `/S` keeps data and shows no UI. The installer
  and tray also offer English/Русский (Windows default, immediate switch in
  tray settings, `--lang` for CLI); `desktop.json.language` defaults to
  `auto`, and updates never overwrite an existing setting.
- **History-first Back navigation.** The header Back follows the browser
  history (with cold fallbacks for direct links), table/archive tabs and scene
  layers stay in the URL, creation wizards edit the current history entry, and
  error/404/refused-admin screens are not Back targets. Mobile WebKit and a CI
  engines job cover WebKit and Firefox.
- **Sheet UI standards and mobile polish.** The phone dashboard is one column
  with compact tiles; the access panel no longer sticks on `/settings`; shared
  `Stepper`, `NoteButton` and `AddButton` primitives replace per-edition
  copies; Rule 10 accent contrast is fixed; the UI board and contract are
  brought to fact. The four game plugins adopt the shared sheet-action
  standards.

No app API, storage, schema or export changes; existing data needs no
conversion.

## [0.60.0-rc.2] - 2026-12-25

### Added

- **Language selection in the Windows installer and tray.** The interactive
  installer opens with the standard language dialog (English/Русский) and
  remembers the choice; the uninstaller reuses it, and `/S` never shows the
  dialog. The tray Settings window now offers **System default (Windows
  language) / English / Русский**: the choice is stored as
  `desktop.json.language` and applied immediately to the menu, tooltip,
  dialogs and settings window without restarting the tray or server. A clean
  install seeds the tray language from the installer choice (only when no
  `desktop.json` exists; updates and existing settings are left untouched).
  `dcs-tray.exe` accepts `--lang auto|en|ru` for CLI modes, and the
  uninstaller passes its remembered language to the data-deletion and LAN
  helpers, so the uninstall flow stays in one language.

## [0.60.0-rc.1] - 2026-12-25

First pre-release of the 0.60.0 line: the Windows app becomes a console-free
tray product with a managed server lifecycle, a redesigned installer/updater,
backup/restore, moving the data folder and a data-aware uninstaller. No API,
data schema, export or plugin-contract changes; existing data needs no
conversion. Game plugin versions are unchanged.

### Added

- **Windows tray `dcs-tray.exe`.** A native Win32 helper (C++17, statically
  linked MinGW-w64 runtime, no extra DLLs) shipped only in the win-x64 kit and
  installer. It starts the hidden desktop agent and the server without a
  console, shows the server state in the icon/tooltip/menu (EN/RU, per-monitor
  DPI), handles single-instance launches (the second launch opens the browser
  of the running tray), opens the app and connect page, starts/stops/restarts
  the server and exits gracefully; it also handles Windows session end and
  `explorer.exe` restarts (TaskbarCreated). Menus and dialogs respect the
  Windows UI language with an English fallback.
- **Desktop agent and local protocol.** `launcher.mjs --desktop-agent` owns
  `desktop.json` (port, data/backup folders, first-run flag), effective paths
  and the server child (`Job Object` with `KILL_ON_JOB_CLOSE`), honours a live
  `.instance.lock` (`data_dir_busy`), checks health and exposes NDJSON v1
  commands for state, start/stop/restart, settings, port, first-run,
  credentials, log tail, open, backup/restore/moveData and quit. The server
  stops through an IPC `shutdown` (with a guarded fallback that is logged as
  `shutdown.fallback`), so Windows never needs signals.
- **First-run and autostart.** The first start shows the generated
  administrator login once (copy password to the clipboard, open the browser,
  enable autostart, close → `firstRunSeen`); the password is read from
  `.initial-admin.txt` only on request and is never logged or written to
  `desktop.json`/events. The menu can show the first-run data again while the
  file exists. Autostart is off by default and is represented by the Startup
  shortcut to `dcs-tray.exe --background`; it can be toggled in the installer,
  the first-run dialog or the tray settings.
- **LAN access from the tray.** `dcs-tray.exe --allow-lan` / `--remove-lan`
  self-elevate through UAC and manage the Private-profile firewall rule for
  the bundled `runtime\node.exe`; cancelling UAC is reported and never breaks
  the app or the installer. The installer option calls the same helper; the
  old Start Menu LAN shortcut is removed and `lan-access.cmd` remains a
  console fallback.
- **Tray settings and data operations.** The settings window edits autostart
  and the port (auto 3000–3010 or a fixed 1–65535 value; a busy port is a
  clear error and keeps the old server/port), shows the effective data and
  backup folders, opens them, runs LAN and moves the data folder. Backup and
  restore are available from the menu with confirmations, progress phases and
  the archive/before-restore paths; restore warns about replacing the current
  data, keeps the old directory as `.before-restore-*`, and both operations
  stop and return the server as needed. Moving the data folder is a
  transaction: path/volume/space/symlink preflight, mandatory pre-backup, copy
  of data and backups, SHA-256 manifest verification, atomic `desktop.json`
  switch, health 200 and version check on the new path, and only then deletion
  of the old directories; a failure rolls the settings/server back and keeps
  the new copy for diagnostics. `data-move.json` records the transaction and
  is completed or rolled back on the next start; partial deletion of the old
  copy is reported as `cleanupPending` with the remaining paths. A Windows
  restart or crash during a move never leaves two active data folders.
- **Installer, updater and uninstaller for the tray product.** Start
  Menu/desktop/finish launch `dcs-tray.exe`; Startup runs `--background`;
  `start.cmd` stays as an emergency fallback. Updating over a running app
  stops it with `--shutdown --report-running`, stages the new version and
  swaps the default folder with rollback (portable `app\data` preserved);
  custom folders use the previous manifest and keep foreign files. An old
  console installation is detected and blocks the update before any file is
  removed. Desktop/autostart choices survive updates. `/S` never launches the
  app or a browser. The uninstaller stops the tray, then offers explicit
  choices for data, backups and a final backup to a chosen folder (default
  `Documents\Digital Character Sheets Backups`, rotation off; a failed backup
  cancels data deletion); by default data and backups are kept. `/S` always
  keeps data and backups and shows no UI. `desktop-uninstall.mjs` validates
  every path and deletes only the configured/portable targets; the LAN rule
  is removed best-effort with UAC.
- **Build, delivery and tests.** MinGW-w64 builds the tray on Linux and in CI;
  the PE is checked for x64 GUI subsystem, imports, icons, version resources
  and the PerMonitorV2 manifest. `--kits` builds and ships the helper only in
  the win-x64 kit; the installer requires it together with the desktop
  modules. A Windows `tray-smoke` checks the real kit (process tree, health,
  version, second instance, `--shutdown`, no fallback/orphans); the
  `installer-smoke.ps1` scenario checks `/S`, shortcuts/Startup, old-console
  blocking, update over stopped/running tray, rollback, interrupted-swap
  recovery, data preservation and silent uninstall; the Win11 stand covers
  real first-run, GUI install, update rc→rc, and tray settings (59 checks).
  THIRD-PARTY-NOTICES lists the static MinGW-w64 runtime.

### Changed

- **Windows installer entry points.** The Start Menu/desktop shortcuts and
  the finish-page launch now start the tray, not a console `start.cmd`;
  autostart uses `dcs-tray.exe --background`; LAN is enabled through the
  helper instead of a LAN shortcut. Updates no longer require closing the
  tray manually (except pre-tray console versions, which must be closed once).
- **Data and backup folders.** The tray settings and the move transaction can
  relocate `data/` and its sibling `backups/` to another local fixed disk;
  the effective paths are shown in the settings window and stored in
  `desktop.json`. `.before-restore-*` copies are kept and are not removed by
  the uninstaller automatically.
- **Documentation.** `RUNNING.md`, `docs/lan.md`, `docs/deployment.md`,
  `docs/testing.md`, `docs/data-storage.md`, `docs/security.md`,
  `docs/decisions.md` (D101), `scripts/l2/README.md` and
  `scripts/wintray/README.md` describe the tray workflow, installer/updater,
  data operations and uninstaller; the installer/uninstaller also works for
  L1 kits started through `dcs-tray.exe`.

### Fixed

- Server shutdown on Windows uses the IPC `shutdown` message instead of a
  signal, with a logged fallback and a bounded wait; `.instance.lock` and the
  port are released before the launcher reports success.
- The installer no longer fails to swap the staged app when the NSIS working
  directory is inside the staging folder; `--shutdown` no longer reports the
  calling smoke/CI Node process as an old console server (ancestor exclusion),
  and the elevated LAN helper writes its log to the same explicit path instead
  of the real user profile.
- First-run and autostart edge cases: the dialog is shown once per session
  only when credentials exist and `firstRunSeen` is false, and the Startup
  shortcut is the single source of truth for autostart.

## [0.59.0-rc.2] - 2026-12-25

Second pre-release candidate of the 0.59 line. It brings the owner's mobile UI
polish: compact table and character tiles on the phone, the in-flow access
panel, shared 24 px counters, one note icon and one Add tone for every game,
the core Rule 10 contrast fixes, and the UI board and contract brought to fact
and extended. No API, storage, schema, export or plugin-contract changes;
existing data needs no conversion. Game plugin changes: see the
[Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md),
[Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md),
[Dungeons & Dragons 5th Edition](src/games/dnd5e/CHANGELOG.md) and
[Sandbox](src/games/sandbox/CHANGELOG.md) changelogs.

### Added

- **Shared counter: `Stepper` and `StepButton`.** `src/components/ui/stepper.tsx`
  (kit id `stepper`, generated into `docs/ui-kit.md`) is the single standard for
  numeric «−/+» controls: a 24×24 visible square (`bg-background` with the
  `--input` border, hover/focus `bg-accent`) carrying a 16 px `Minus`/`Plus`
  icon inside a `ghost` button whose hit area is 24×24 on desktop and 40×40
  below `md` (`icon-xs-touch`). `Stepper` composes `− value +` or the vertical
  `+ value −` used by Influence, with optional `readOnly` (value only) and
  `data-testid` hooks `${testId}-decrease`/`-increase`/`-value`; `StepButton` is
  the standalone button around dots/pips (death saves, spell slots). DH1, DH2
  and D&D 5e counters move from 40×40 outline squares, `MicroButton` and
  per-edition `PointsStepper` copies to the shared component; `MicroButton`
  stays for removal and icon actions (notes and Add have their own primitives
  below). Existing aria-labels and test ids, edit-mode inputs and the read-only
  guard are preserved, the game touch-target checks keep the 40 px phone hit
  area and now pin the 24 px visible square and 24 px desktop hit.
  Per-edition notes live in the game changelogs.
- **Sheet actions: `NoteButton` and `AddButton`.** Two kit primitives under
  `src/components/ui/` (ids `note-button`, `add-button`; generated into
  `docs/ui-kit.md`) replace the per-edition note triggers and the mixed Add
  buttons on character sheets. `NoteButton` is a background-free `Info` icon
  (16 px): `hasNote={false}` is `muted-foreground`, `hasNote` is the game's
  `primary`; `size="row"` is 24×24 with a 40×40 phone hit area
  (`icon-xs-touch`), `size="compact"` is 16×16 with a 32×32 phone hit area via
  `::before` (`touch={false}` where the stepper starts right below, DH2
  Influence); `data-note-state="empty|filled"` and a required `aria-label`.
  `AddButton` is the inline «Add»: `editing={false}` is `outline`
  (`bg-background` + border), `editing` is `primary` with
  `primary-foreground`, with `data-add-state="view|edit"`; its size, icon and
  label stay with the caller. `ConditionsList`, `NotesSheet` and
  `QuestJournalDialog` are migrated, and DH1, DH2, D&D 5e and sandbox follow in
  the same change-set; `InfoTip` remains a separate help hint. Exceptions: the
  D&D inspiration «+» (a counter) and the sandbox «Spend XP» (an expense) stay
  ordinary `Button`s. Per-edition notes live in the game changelogs.

### Changed

- **Phone dashboard: compact table action tiles and one column.** Below 768 px
  **My tables** and **My characters** are one column: table action tiles are
  compact (20 px icon + label, no description, 64–72 px), the table card keeps
  its natural 234 px height, the character card uses the compact phone layout
  (about 218 px) and the import tile stays 80 px. `CreateCardTile` and the
  tables grid switch from `sm:` to `md:`
  (`md:auto-rows-[minmax(234px,auto)] md:grid-cols-2 lg:grid-cols-3`), so
  641–767 is still the phone layout and `md+` keeps equal 234 px cells and a
  section height that does not change with the tab; scene and location
  galleries inherit the compact tile below 768. `docs/ui-contract.md` («Mobile
  windows») and `docs/parties.md` state the rule; `tests/visual/pages.spec.ts`
  and `tests/visual/mid-band.spec.ts` pin the phone and `md+` geometry on both
  language builds.
- **Access panel no longer sticks on `/settings`.** `AccessPanel` lost its
  `sticky` prop and the `z-20`/`sticky top-0` classes, so `/settings` behaves
  like `/admin`: the panel is an in-flow banner and scrolling moves it away
  instead of covering form fields and the TOTP QR. The app header and the legal
  document TOC are the only remaining sticky layers; fixed banners stay at
  `z-40` below dialogs. `tests/visual/pages.spec.ts` checks its computed
  position and that it leaves the viewport after scrolling on both pages; the
  TOTP QR shot no longer masks it.

### Fixed

- **Accent text readable in all themes (Rule 10).** Accent links, icons and
  done-step chips that used bare `text-primary` on `--card`/`--background`/
  `bg-primary/10` (2.78–3.12:1 in dark) now use `text-primary-soft-foreground`;
  `button` `variant="link"` and `NarrativeMarkdown` links follow, and the scene
  editor's «Saved» badge keeps its `bg-primary/10` decorative fill with the
  soft foreground token. `tests/unit/ui-rule10.test.ts` rejects bare
  `text-primary` in core production files and kit primitives; its single
  allowance is `src/components/ui/note-button.tsx` — the note icon, not text:
  it uses the game's `primary` accent (verified ≥ 3:1, minimum 4.11:1; in the
  core dark theme 3.12:1 on `--background`, above the 3:1 icon threshold but
  below the 4.5:1 text threshold). Game-sheet **text** accent uses are not part
  of this batch and remain a documented follow-up (about 60 occurrences, mostly
  large values and accents, not yet re-audited for contrast), even though they
  use the same core `--primary` token; game `primary`/`muted-foreground` accents
  on `card`/`background` are verified by
  `tests/unit/games-ui-standards.test.ts` (icon threshold 3:1; min 4.11:1,
  muted ≥ 4.98:1).
  `tests/unit/theme-contrast.test.ts` covers the soft foreground on
  `background`/`card`/`card-raised`/`popover` plus the `bg-primary/5`, `/10`
  and `/15` alpha composites; `tests/visual/a11y.spec.ts` adds dark and warm
  axe runs for `/terms`, `/privacy`, `/login`, `/reset-password` and both
  wizard done-steps (`@fast`, `@desktop`).

### Documentation

- **UI board and contract brought to fact and extended.** The palette board
  (`public/ui/theme-palette.html` and regenerated `public/ui/theme-palette.png`)
  loses the hardcoded `v0.31.0`, links to `docs/ui-kit.md` as the full
  inventory, fixes typography (H1 Manrope 700, 24 → 30 at `sm`; CardTitle Inter
  600, 24; 14 px metadata; 12/600 badges, 22 px), radii and heights (card 8,
  dialog 0 below 640 / 8 from `sm` on `--background`, preview/viewer 12,
  complete Button and icon sizes), and anatomy (Checkbox without a check glyph
  plus `dot` 12/24, Alert with a caller-supplied icon and no built-in
  circle/title, 44×24 Switch, Card/Dialog/Select/InfoTip), and adds the
  mobile-windows, stepper and banners/sticky blocks. `docs/ui-contract.md` gains
  the mobile dashboard, stepper and sticky rules, the unified touch rule
  (ordinary ≥32; close, destructive and stepper hit ≥40; `sm` 640 vs phone
  768, the 641–767 band), corrected contrast prose (dark/warm order, «Saved»
  composite over `--card`, `bg-primary/10` as decoration, dialog on
  `--background`) and the Rule 10 gate; `AGENTS.md §9`, `docs/parties.md`,
  `docs/architecture.md`, `docs/plugin-sdk.md`, `docs/plugin-layout.md` and the
  generated `docs/ui-kit.md` follow. `scripts/ui/kit-doc.mjs` no longer claims
  `verify` skips game sources for the palette and joins its words correctly.
  `tests/unit/ui-contract.test.ts` and `tests/unit/ui-board.test.ts` now check
  all 26 tokens on the board, the eight board contrast numbers and the prose
  tuples, the required standards blocks, no hardcoded version and no
  `max-sm:h-11`; `npm run ui:palette` is documented as a manual step (not part
  of `verify`).
- **Board and contract: `NoteButton` and `AddButton` standard.** The palette
  board gains the «Заметки и „Добавить“» block (empty/filled, row 24/40,
  compact 16/32, view/edit Add, exceptions and contrast) and the generated PNG
  is refreshed. `docs/ui-contract.md` adds the `NoteButton`/`AddButton` rows,
  the "Notes and Add on sheets" section, the touch/size updates, the
  `NoteButton` Rule 10 allowance and the game-accent contrast numbers;
  `AGENTS.md §9`, `docs/testing.md`, `docs/ui-kit.md` and
  `scripts/ui/kit-doc.mjs` follow.

### Tests

- **UI/board coverage.** `tests/unit/ui-contract.test.ts` + `ui-board.test.ts`
  replace the 7-test file with 25 tests split 8 (tokens and prose) + 17 (board
  tokens, contrast numbers and standards blocks) to stay under the 400-line
  test-layout limit; the Rule 10 gate moves out of `tests/unit/ui-kit.test.ts`
  into its own `tests/unit/ui-rule10.test.ts` (6 tests; ui-kit stays 36).
  `tests/unit/theme-contrast.test.ts` grows from 71 to 92 (soft-foreground
  surfaces and alpha composites) and `tests/unit/stepper.test.ts` is new (5
  tests). `tests/visual/a11y.spec.ts` adds 12 dark/warm page runs plus the
  existing dark/warm dashboards; `pages.spec.ts` and `mid-band.spec.ts` gain
  the phone dashboard and in-flow access-panel checks; the DH/D&D visual specs
  pin the stepper geometry. `docs/testing.md` documents the new gates,
  geometry and themed a11y coverage. The affected baselines — 22 PNGs: mobile
  dashboard and mid-band, settings TOTP (desktop + mobile), DH1 and DH2 mobile
  sheets, D&D spells/death-saves on desktop, mobile and tablet — are refreshed
  in a separate `test(visual): обновить эталоны …` commit in the same
  change-set; `public/ui/theme-palette.png` is regenerated with the board.
- **Sheet action standards.** New `tests/unit/sheet-action-buttons.test.ts` (7:
  `NoteButton`/`AddButton` tones, states, sizes and prop pass-through) and
  `tests/unit/games-ui-standards.test.ts` (2: static gate over `src/games/**`
  and `src/components/sheets/**`, and icon contrast ≥ 3:1 across every
  game/theme/surface — min 4.11:1 primary, muted ≥ 4.98:1), plus
  `tests/visual/sheet-ui-standard.ts` (`expectNoteButtonStandard` /
  `expectAddButtonStandard`) wired into the DH1, DH2, D&D 5e and sandbox visual
  specs. `ui-contract` (8) and `ui-board` (17) also assert the notes/Add
  section, block, states and sizes; `ui-rule10` keeps 6 tests with the single
  `note-button.tsx` allowance. The notes/Add migration refreshes the affected
  game-sheet baselines in a separate `test(visual): обновить эталоны …`
  commit.

## [0.59.0-rc.1] - 2026-12-24

First pre-release candidate of the 0.59 line. It brings the history-first Back
navigation and the mobile WebKit / CI engines coverage that landed after
0.58.0. No API, storage, schema, export or plugin manifest changes; existing
data needs no conversion. The navigation stack is browser-session state only
and resets on sign-in, logout, session expiry and account deletion.

### Changed

- **History-first Back navigation.** The header arrow is now derived from the
  browser history instead of a per-tab list of visited pages, so it agrees with
  browser Back for ordinary places (non-place entries such as errors are stepped
  over). `src/lib/navigation-trail.ts` keeps a stack of places with a cursor;
  `src/lib/navigation-history-sync.ts` pairs every entry
  with `dcsIdx` in `history.state` (Next's fields preserved), wraps
  `pushState`/`replaceState` and handles `popstate`, and
  `NavigationTrailRecorder` installs the sync after Next's history patch. The
  stack is mirrored in `sessionStorage` (`dcs.nav.places.v2`) only to survive
  F5. Back means "where I came from": dashboard → table → Back returns to the
  dashboard, archive → table → Back to the archive, and a cold entry falls back
  to `parentRoute` (`/tables` for a table, the sheet for its history, and so
  on); the table screen's fixed `/tables` override is removed. `?from=` (on
  `/settings` and `/character/<id>`) and the `back` prop are cold fallbacks
  only, ignored in a warm scenario; `/`, non-place screens and `back={false}`
  show no arrow. A plain click on the arrow steps through history
  (`history.go`) when the target is in the stack and replaces the current entry
  otherwise, so the arrow after a "back" never points forward; modifier and
  middle clicks stay ordinary links.
- **Tabs and scene layers return with the place.** Table and archive tabs,
  `?archived=1` and the Scenes layer parameters (`chapter`, `location`,
  `locationView`, `sceneView`) stay in the URL, so returning from a read-only or
  own sheet restores the tab or layer that was open. Table and archive tab
  switches replace the current entry; settings and admin tabs add a history
  step, and Scenes layers keep their own history. **Back to active tables** on
  `/tables?archived=1` is back-like and the archived view stays in sync with
  the URL on browser Back/Forward. GM-RUN's **Back to table** returns to the
  previous table place (same tab/layer) and replaces to the table overview on a
  cold entry.
- **Creation edits history in place.** Both wizards replace the current entry on
  step transitions and in-step Back, so they occupy one history entry and
  browser Back leaves the wizard to where it was opened; the header arrow is
  hidden on wizard steps (the step header owns Back), and the first step's Back
  and the Cancel actions are back-like to `/` (the table wizard: `/tables`).
  After creating a character, `/new` replaces to the new sheet: a warm creation
  leaves a clean URL whose Back is the pre-wizard origin, while a cold creation
  adds `?from=/` as the explicit fallback so Back still reaches the dashboard.
  `?panel=notes` opens the Notes panel once and is cleaned by replace; neither
  the wizard nor the notes query becomes a Back target. The created-table
  screen keeps the details URL and shows the header
  arrow to the origin (or `/tables` on a cold entry). `/new` now canonicalizes
  unknown/hidden/disabled `game`/`edition` values like `/tables/new`.
- **One primary Back and clear exits.** `/join/<code>` has no header arrow; its
  **Back to tables** is back-like (a history step when coming from `/tables`,
  otherwise a replace). `/join` and `/docs` are places: the Fumadocs shell
  gained a **Back to Dashboard** link to `/`, and an unavailable
  `/display/<token>` links Home. The duplicate content **Back to sheet** on
  character history is gone; wizard steps, `/join`, GM-RUN and error/unavailable
  screens own their content Back.
- **Plugin creation contract documented.** The host passes `onCancel()` next to
  `onCreated(characterId, completion?)`; the form renders Cancel only when
  `onCancel` is provided, the host owns the Back arrow and navigation, and
  plugins own no routes or pages. `openNotes: true` opens the Notes panel once
  and `?panel=notes` is transient. `docs/plugin-sdk.md`, `docs/game-modules.md`
  and `docs/decisions.md` (D21) describe this; no SDK API, manifest or plugin
  version changes.

### Fixed

- **Errors, 404 and refused admin are not Back targets.** `ErrorScreen` and
  `UnavailableState` mark the current history entry as a non-place
  (`useInvalidateCurrentPlace()`), hide the header arrow and keep their actions
  in the card. The error screen's **Back** appears only when an earlier app
  place exists and steps to it, so a cold `/error/403` or 404 has no dead Back,
  a 404 → About trip does not point the arrow back at the 404, and `/admin` for
  a non-admin now redirects to `/error/403` (documented in `docs/admin.md`).
- **Loops and stale targets removed.** Returning to a target already in history
  steps to that entry, and cold `parentRoute`/`?from=` returns replace the
  current entry: the table ↔ `/tables`, `/tables?archived=1` ↔ `/tables` and
  `/join` ↔ `/tables` loops are gone, as is the self-link after a cold history →
  sheet return. Account deletion now resets the navigation stack
  (`resetNavigationTrail()`), like sign-in, logout and session expiry.
- **Character history Back and guest guard.** `/character/<id>/history` has one
  Back (the header arrow; the content "Back to sheet" button is removed). A
  guest is redirected to `/login?next=…` and returns to the history after
  signing in. Read-only sheet error exits now say **Back to table**
  (`tables.backToTable`) instead of **Back to tables**.

### Tests

- `tests/unit/navigation-trail.test.ts` is rewritten around the place stack and
  warm Back resolution; `tests/unit/navigation-places.test.ts` covers place
  normalization, service screens, cold `parentRoute`/`?from=`, storage
  validation and `parentRoute`; the new
  `tests/unit/navigation-history-sync.test.ts` exercises the real `history`
  wrappers (`dcsIdx`, push/replace/pop, tabs, invalidated error entries, reset
  and reload) and `tests/unit/parties/gm-run-routes.test.ts` updates the GM-RUN
  route contract. Updated visual scenarios: `smart-back.spec.ts` (warm/cold
  Back, history, settings, join, creation, errors), `tables.spec.ts` (table
  origin, tab and scene-layer restore, wizard history, created screen),
  `archive.spec.ts` (archive → table → archive, back-like archived view),
  `gm-run.spec.ts` (Back to previous table place, cold overview),
  `history.spec.ts` (single Back), `session-return.spec.ts` (guest history
  guard) and `docs.spec.ts` (**Back to Dashboard** link).
- Mobile WebKit (the `mobile-webkit` project on the iPhone 16 profile) and a
  dedicated CI engines job cover WebKit and Firefox without expanding the
  Chromium PNG matrix; local entry points are `npm run test:engines` and
  `npm run test:webkit:mobile`.

### Notes

- No API, storage, schema, export, plugin manifest or plugin version changes.
  New i18n key: `tables.backToTable` (en/ru), so the dictionaries hold **2 205**
  keys per locale; `history.backToSheet` remains in the dictionaries but is no
  longer rendered.
- `docs/architecture.md` ("Back navigation" rewritten), `parties.md`,
  `ui-contract.md`, `admin.md`, `character-history.md`, `plugin-sdk.md`,
  `game-modules.md`, `decisions.md` and `testing.md` were updated.
- Visual baselines re-shot for the intentional changes: `docs-en.png` and
  `docs-architecture-en.png` (desktop and mobile; the new app link and
  rewritten architecture article), `history-timeline-en.png`,
  `history-empty-en.png`, `history-mobile-en.png` (the removed duplicate Back
  button) and `tables-new-game-en.png`, `tables-new-edition-en.png`,
  `tables-new-details-en.png` (the header arrow is hidden on wizard steps).

## [0.58.0] - 2026-12-24

**Stable release.** Consolidates the `0.57.1-rc.1`–`rc.12` line and the
plugin-ownership and documentation cleanup described here; detailed per-change
notes are in the sections below. Release assets: **8** — the seven base files
plus the Windows per-user installer (`dcs-0.58.0-win-x64-setup.exe`).

Game plugin changes: see the [Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md),
[Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md) and
[Dungeons & Dragons 5th Edition](src/games/dnd5e/CHANGELOG.md) changelogs.

### Changed

- **Plugin-owned helpers stay in plugins.** The shared kernel no longer contains
  game-only carry, weight, skill-name, point-clamp or inventory-item helpers;
  each edition owns its copies, and the host visual/unit tests, baselines and
  carry CSS moved with them. Host tests now enforce the no-D-comment rule and
  the two-family shared-kernel rule. No API, storage, schema or export changes.
- **Docs and comments describe the current state.** Per-release verification
  journals were removed from `docs/`, code comments no longer carry D-numbers
  or change-history narration, and ADR 0013's title and status now match the
  current data baseline.
- **Game-only changes point to the game changelogs.** Post-0.7.0 game-specific
  change bullets and plugin version lists no longer appear in the root file;
  the sections point to the DH1, DH2, D&D 5e and sandbox changelogs where
  applicable.

## [0.57.1-rc.12] - 2026-12-23

This release changed only game plugins. See the [Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md)
and [Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md) changelogs.

## [0.57.1-rc.11] - 2026-12-23

This release changed only game plugins. See the [Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md)
and [Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md) changelogs.

## [0.57.1-rc.10] - 2026-12-23

This release changed only game plugins. See the [Dark Heresy 1st Edition](src/games/dh1/CHANGELOG.md)
and [Dark Heresy 2nd Edition](src/games/dh2/CHANGELOG.md) changelogs.

## [0.57.1-rc.9] - 2026-12-23

Follow-up to rc.8: the TV display page now fills the phone screen outside
fullscreen when the interface scale is below 100% (Android Chrome no longer
shrinks the page below 1.0x). No API, storage, export, i18n or plugin changes.

### Fixed

- **TV screen on a phone with UI scale below 100% (D97).** With a smaller
  interface scale the scaled shell is laid out wider than the phone viewport;
  Android Chrome shrink-to-fit the page below 1.0x, so outside fullscreen the
  content sat in the top-left ~60% of the screen with empty background to the
  right and below, and landscape looked broken, while fullscreen worked. The
  root viewport meta now includes `minimum-scale=1` (initial 1, maximum 5, pinch
  zoom-in preserved): the page is never scaled below 100%, so UI scale 50–150%
  fills the viewport in portrait and landscape exactly as in fullscreen.

### Notes

- `ROOT_VIEWPORT` lives in `src/lib/viewport.ts`; `display.spec.ts` adds
  phone baselines at 60% UI scale in portrait and landscape.
  `player-scenes-desktop-en.png` stays as in rc.8; no new i18n keys (2 204).

## [0.57.1-rc.8] - 2026-12-23

Follow-up to rc.6/rc.7: players now see scene and location cards in the same
template as the GM, with read-only access and player-only actions. No API,
storage, export, scene schema, i18n or plugin changes.

### Changed

- **One card template for GM and player (D96).** Location cards for the player
  now use the same template as the GM: a 16:10 composite-map preview, the
  location name, scene/size and cell/background counters, and the «Open
  location» button. The player's preview is built from the server allowlist
  without tokens or portals (an empty location shows the same empty state as
  the GM's), and clicking the map or the button opens the read-only location
  viewer. Player scene cards already used the shared scene-card template; they
  keep the same preview, shape counter and «Open» button without GM actions.
  The player never sees GM menus, edit/delete controls, tokens or portals.

### Notes

- No new i18n keys; the dictionaries stay at **2 204** keys per locale.
- Visual: `player-scenes-desktop-en.png` re-shot with the unified location
  card; GM scene/location frames are unchanged.

## [0.57.1-rc.7] - 2026-12-23

Follow-up to rc.6: the location overview sidebar now splits scenes and
transitions into two tabs instead of stacking both lists vertically. No API,
storage, export, scene schema or plugin changes.

### Changed

- **Location overview: «Scenes in this location» and «Transitions» tabs (D95).**
  The scene list and the transition list live in two tabs of the sidebar under
  the selected-scene panel, so a location with many scenes no longer stretches
  the editor down the page. The scenes tab keeps the location meta, the Live
  status pill, «Add scene»/«New scene» and the scene rows; the transitions tab
  keeps the hint, «Add transition» and the transition rows. The map, tile
  selection, transition markers, layout actions, door links and read-only /
  mobile behaviour are unchanged.

### Notes

- i18n: added `scenes.locationPanelTabs` (the tabs' accessible name); contract:
  **2 204** keys per locale (EN `b1aec490a32aa4291f2a2d120da299551992acc1648f0eb5d9504039325f756d`,
  RU `06ac61aba9b8ae12955b8051775a0369ecc8a4c63fb7e3ffca56c1d6b1baf153`).
- Visual: overview frames (desktop dark/light/warm, mobile, tablet and layout
  views) and the add-scene/door-links dialog frames are re-shot with the tabs;
  a new `locations-overview-portals-desktop-en.png` frame shows the transitions
  tab.

## [0.57.1-rc.6] - 2026-12-23

Follow-up to rc.5: walls now block token placement and cover tokens on the TV
with X-ray off, and tokens use a finer 0.25-cell placement grid. No schema, API,
export or plugin changes.

### Fixed

- **Walls cover tokens with X-ray off (D94).** On the TV in flat, skew and
  diorama a wall is now an obstruction: with X-ray off (`cinematic`) a token
  behind or on a wall is drawn before the wall and is covered where they
  overlap, while a token in front of the wall is drawn after it; a tall card
  behind a wall keeps its top visible above the wall and its lower part hidden.
  In flat/skew the wall shapes are drawn in a separate `wall-overlay` layer
  after the regular tokens. With X-ray on (`tactical`) the previous cutaway,
  ghost and aura behaviour is unchanged.
- **Walls block token placement; tokens move on a 0.25 grid (D94).** Tokens
  are placed on a quarter-cell grid while scene geometry stays on half cells.
  Dragging, arrow keys, the GM-RUN X/Y fields, creating, duplicating or
  resizing a token never leave it intersecting a wall: a position on a wall
  snaps to the nearest free quarter cell (for example X=6 next to a wall at
  x=6 becomes 6.25), and a group slides along a wall or stops instead of
  pushing through. There is no modifier-key override. Existing half-cell tokens
  and legacy tokens standing on a wall still load and save; such tokens keep
  their place until moved and are covered by the wall with X-ray off.

### Notes

- Token `x`/`y` on the 0.25 grid are accepted by the API; legacy 0.5 values
  remain valid. Wall clearance is an editor/GM-RUN rule, not a schema error.
- No i18n, storage, export, schema or plugin changes; the dictionaries stay at
  **2 203** keys per locale. The wall occlusion is a render-time presentation.

## [0.57.1-rc.5] - 2026-12-23

Follow-up to rc.4: applying old unsaved edits over a sheet that changed
elsewhere no longer reverts newer changes (such as spell-slot levels or
character levels). No API, storage, sheet schema or export changes.

Game plugin changes: see the [`dnd5e`](src/games/dnd5e/CHANGELOG.md) changelog.

### Fixed

- **«Применить» old unsaved edits respects newer saves (D93).** An unsaved
  patch now stores the server values it was based on (`base`). When the sheet
  changed in another window/device since then, «Применить» merges field by
  field: fields already changed on the server keep the server value (and a
  toast reports that some old edits were not applied); independent old edits
  are applied on top of the current version. An old spell edit no longer
  resets newer spell-slot levels, and an old progression edit no longer rolls
  back newer levels/multiclasses. Entries from the previous format (without
  `base`) are dropped instead of being applied blindly.

### Notes

- i18n: added `common.unsavedPartialApply`; reworded `common.unsavedRestoreDesc`
  to explain that fields changed elsewhere stay as on the server. Contract:
  **2 203** keys per locale (EN `868f65437f2f5b4e71ff3d6207e0df7e232837f53eada6ecf7f98b2da9581099`,
  RU `47fbab95efd988a50ae1f0cd30e9518a26a338452817183d7d3f7fd80d4f6b5e`).
- Existing unsaved edits stored by earlier builds (TTL 24 h) are discarded on
  read because they carry no base snapshot to merge safely.

## [0.57.1-rc.4] - 2026-12-23

Follow-up to rc.3: the “Table screen” link block now belongs to the table page
and stays visible on every tab, not only on Scenes. No API, storage, export,
scene or party schema, i18n or plugin changes.

### Changed

- **«Экран стола» on every table tab (D92).** `DisplayLinkBox` moved out of the
  Scenes tab (the GM library and the player Scenes view) to the table page,
  right under the tab strip, so the link block is visible on overview,
  characters, notes, handouts, journal, scenes, members and settings — and
  inside the location overview — instead of appearing only in Scenes. The
  block is not duplicated in the scene editor overlay.
  - **GM:** the same controls as before on any tab — «Create link» when there
    is no/expired link; «Reissue link», «Revoke» (with confirmation), copy and
    open while the link is active. On an archived table and on a GM phone the
    block is read-only (management buttons disabled; a stored link shows its
    archived status, no stored link shows a disabled «Create link»).
  - **Player:** the same block on every tab, but only while the link is active
    and only with copy/open (no issue/reissue/revoke); without an active link
    the block is absent. Nothing is exposed to players beyond the existing
    member-visible link (D44).
- The player table without an active link still shows no block; the archived
  GM table and the phone GM keep it as a read-only status.

### Notes

- No upgrade action and no new i18n keys (contract stays **2 202** keys);
  plugins are unchanged.
- Visual: new `table-gm-display-link-journal-en.png` and
  `table-player-display-link-overview-en.png` baselines; table tabs, location
  overview and archived-table frames re-shot because the block is now visible
  on non-Scenes tabs.

## [0.57.1-rc.3] - 2026-12-23

Follow-up to the rc.2 GM-RUN review: the air control is now one two-way badge,
and an empty broadcast shows a TV placeholder. No API, storage, export, scene
or party schema, Plugin SDK or plugin changes.

### Changed

- **GM-RUN: preview switching and one air toggle (D91).** Opening another scene
  from the GM-RUN scene list now only opens it for the GM; the TV keeps the
  previously active scene, so the next scene can be prepared without showing
  it to the players. Portal transitions and “Run game” (`?scene=`) still send
  their target live immediately. The header badge is the toggle for the
  current scene — green «В эфире»/“Live” or grey «Не в эфире»/“Not live” —
  clicking it turns the scene on air or takes it off air. The reason of an
  inactive TV link stays in the badge's `title`. The separate “Show live”
  button in the GM-RUN Initiative panel is removed.
- **Editor and library: the same two-way air toggle.** On the editor's Scene
  tab the badge is now the control: «В эфире» takes the scene off air and
  «Не в эфире» sends it live; the separate «Показать в эфире» button is
  removed from the Scene and Initiative tabs (the Initiative hint stays). The
  circular activation button on library cards works both ways as well:
  clicking the active card takes it off air. Read-only surfaces keep the badge
  as a disabled status.
- **TV placeholder for an empty broadcast.** When no scene is active, the TV
  shows a centred placeholder — a monitor-off icon, «Сцена не в эфире»/“No
  scene on air” and the hint “The GM is preparing the next scene — it will
  appear here automatically.” / «Мастер готовит следующую сцену — она
  появится здесь автоматически.» — in place of an empty frame; the header
  scene title and the 2.5 s auto-refresh follow the same state, and the next
  active scene replaces the placeholder. The party panels stay in place.

### Notes

- i18n: added `scenes.hideFromAir`, `scenes.hideFromAirNamed`; removed the
  old TV link-status labels `scenes.runTvLive`, `scenes.runTvOff`,
  `scenes.runTvChecking`; `display.emptyScene`/`display.emptySceneHint` now
  carry the placeholder texts. Contract: **2 202** keys per locale.
- No upgrade action: `/api/parties/{id}/active-scene` already accepted
  `{ sceneId: null }`; existing tables and rc.2 data work as is.

## [0.57.1-rc.2] - 2026-12-23

Owner review batch for 0.57.1-rc.1 (17 remarks: tablet layout, GM-RUN, table
scenes, screen/TV, locations for players, viewer, i18n, GM notes). Storage:
party **v5** and portable **5.10** (offline `data:upgrade` 4→5 adds
`visibleToPlayers: false`); HTTP contract **1.17.0**. Scene schema stays v11,
Plugin SDK and dependencies are unchanged.

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md) and
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) changelogs.

### Added

- **GM-RUN tabs and collapsible scene tree (RC-13, RC-14).** The right panel
  has two tabs — Tokens (list + selected editor + add) and Initiative — and
  the scene tree groups chapters → locations/standalone scenes with
  collapsible nodes; the current chapter/location path is expanded on open.
- **Collapsible GM-RUN panel on tablets (RC-5).** The right panel collapses
  and expands from a labelled button (state kept in `localStorage`, collapsed
  by default); on ≥1300 px it is always open, and phones keep no panel.
- **Scene viewer: TV views, X-ray and “Run game” (RC-10, RC-7).** A GM
  `SceneViewer` switches flat/skew/diorama plus X-ray, remembered separately
  from the TV view; the frame matches the chosen view, and players keep the
  flat view without the switch. “Run game” in the viewer and in the editor
  header opens `/tables/<id>/run?scene=<id>` with that scene current (unsaved
  edits are saved first; conflicts stay in the editor); the button is absent
  for players, read-only screens and phones, and an unknown `?scene=` falls
  back to the current scene.
- **Locations for players without tokens (RC-9).** Locations get a
  `visibleToPlayers` flag (party v5; default false, toggled in the location
  dialog; carried by portable 5.10 and OpenAPI 1.17.0; upgrade 4→5 adds
  `false`). The player Scenes tab shows a “Locations” block; a location opens
  as a composite map of all its scenes on the same `SceneCanvas`/`SceneSvg`
  renderer, and clicking a scene area opens that scene. Player scene and
  location payloads never contain tokens or token counts, HP, portals,
  initiative or uids; a scene of an open location opens even when its own
  flag is false. GM and TV views are unchanged.
- **GM notes and handouts as Markdown (RC-17).** Notes and handouts render
  Markdown in cards (heads, lists, links; raw HTML is shown as text). The
  card gains a “View” action that opens the note in a dialog with the same
  Markdown and an Edit button (no Edit for players); the edit form has a
  Preview toggle. `NarrativeMarkdown` moved to the UI kit and is documented
  in `docs/ui-kit.md`.
- **Shared viewer shell and composite GM location view (RC-12).** The scene
  viewer, GM location viewer and player location viewer share one dark shell,
  header, zoom footer (`− 100% + / Fit`) and dialog lifecycle. The GM location
  view renders all scenes of the location as one map with tokens (including
  hidden markers), HP, portal markers, scene click to open the scene viewer,
  one Live indicator in the header and an “Open overview” action; the location
  overview and editor keep the existing `LocationMap`.

### Changed

- **Tablet table page (RC-1).** On 768–834 px the Scenes tab no longer
  overflows horizontally; the header, eyebrow and meta stay readable and the
  four action buttons wrap under the title. ≥1280 px is unchanged.
- **Core i18n holds no game keys (RC-3).** Inspiration, proficiency and stat
  abbreviations, HP max/current, wounds/fate, creation review, sample badge
  and armor types moved to the plugins (`dnd.*`, `dh1.*`, `dh2.*`); shared
  `HISTORY_SHARED_KEYS` narrowed; the i18n contract is **2 203** keys per
  locale. Token size labels are unified as `1×1` / `2×2` / `3×3` (RC-15).
- **Player handouts label (RC-8).** Players see “You have access” without a
  count or member list; GMs (including archived tables) see “All” /
  “Selected (N)”. The player `/shared` response no longer carries
  `visibility`.
- **TV display name (RC-6).** A renamed member's display name reaches the TV
  on the next poll (≤2.5 s) without rewriting `party.json`; the display ETag
  changes so the screen refreshes.
- **Player scene cards (RC-9).** Cards show shape counts only — no token
  count — because player scene payloads no longer include tokens.

### Fixed

- **Marquee selection offset (RC-16).** The selection rectangle now accounts
  for fit, letterboxing and pan, matching the pointer-to-cell mapping.
- **Touch token drag on tablets (RC-4).** A drag started on a token moves the
  token (x/y saved) instead of panning the map; mouse behaviour is unchanged
  and an empty area still pans.
- **Skew frame (RC-11).** The skew frame on TV and in the viewer follows the
  projected content, so the arena and octagon are substantially larger and
  labels stay inside the frame.

### Upgrade notes

- Run `npm run data:upgrade` (or launch normally with automatic upgrade) on a
  0.57.1-rc.1 data directory: party v4 → v5 adds `visibleToPlayers: false` to
  every location (`.bak`, `rev + 1`), scene v11 is unchanged and `data:upgrade`
  is a no-op for party v5. Export/backup format is **5.10**; a 5.9 file imports
  with all locations hidden.
- Known scope left for later: the GM-RUN `--ui-scale` bug, Markdown for session
  `gmNotes`, and the mini-preview view switch remain in `_BACKLOG.md` (Q6, Q10).

## [0.57.1-rc.1] - 2026-12-22

Visual-audit fix batch for 0.57.0 (`2026-12-21-01`): 49 UI findings and two
baseline defects, plus the two owner-requested additions (O-1, O-2).
Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs. No API, storage, schema,
export-format, Plugin API or dependency changes.

### Added

- **Admin email status (O-1).** The User column of `/admin` shows the account
  email state — no address, unverified, verified or bounced — with an icon, a
  colour token and an accessible name/title (`UserEmailStatus`,
  `resolveAdminEmailStatus`, seven `admin.emailStatus*` keys in EN/RU); a
  pending change names both the new and the current address.
- **Mobile sheet "Tables" button (O-2).** On `<md` the sheet header exposes
  the tables popover as an icon with a count badge and accessible name
  (`Tables (N)`); the popover lists the sheet's active and archived tables and
  the join-by-code entry, and fits 320–412 px. Desktop keeps the labelled
  button.
- **`InfoTip` in the UI kit (UI-33).** A reusable accessible hint: native icon
  button, `role="dialog"` popover opened by click/tap or Enter/Space, closed
  by Esc or an outside click with focus return, content mounted only while
  open; documented in `docs/ui-contract.md` and `docs/ui-kit.md`. The scene
  toolbar vertex/arc hint uses it, so the toolbar no longer grows to several
  lines.
- **Recovery phrase with Copy (UI-28).** The admin create-user dialog shows the
  recovery phrase in a wrapping textarea and copies it with the shared
  clipboard helper; the generated password and phrase are masked in the
  baseline so the screenshot is deterministic.

### Changed

- **TV and player readability (UI-8–UI-12, UI-13).** Paper zone/marker labels
  get a halo and dark leader lines (≥4.5:1 instead of 1.65–1.95:1); TV token
  labels are ≥12 px in the 1920 flat/skew layouts with skew compensation;
  thick curved walls use miter wedges on smooth vertices instead of
  axis-aligned cubes; below `lg` the TV scene name gets its own row and may
  wrap to two lines; below `md` the legend and grid label move under the map
  instead of covering it; the display footer wraps on 412 without horizontal
  overflow.
- **GM-RUN and sheet headers (UI-31, UI-45, UI-52).** GM-RUN keeps one TV
  status chip in the header (the duplicated live/not-live block is gone) and
  moves "Show live" to the initiative panel. When a game renders its own header
  actions, the phone header hides the sheet name and subtitle so the logo and
  actions fit; guest shares keep the name. On `md–lg` a game's action label may
  shorten and the subtitle may wrap to two lines; the full label returns from
  `xl`.
- **Admin and auth on phones (UI-16–UI-19, UI-32).** Admin user actions are
  44×44 on phones, the sheets dialog renders cards below `md` instead of a
  five-column table, its header reserves room for the close button and its
  counters wrap, dialog titles with an icon are centred on phones, and user
  dates are hidden below `xl`; the auth form puts the `@` icon on
  username/email and the user icon on the display name (UI-30).
- **Scene editor, display and locations (UI-14, UI-15, UI-22, UI-25,
  UI-35–UI-38).** Zone, marker and wall labels avoid token boxes and shift
  minimally (up→down→right→left, 4-unit clearance); the turn ring sits inside
  the token base and the HP ring outside it, so the two never cross and a
  mid-HP amber ring stays distinct from the yellow turn ring; portal labels on
  the location map are decluttered; double-click no longer selects text; the
  tablet properties panel stays in the flow instead of covering the toolbar
  and the scrim strip is gone; the token-group menu button avoids neighbouring
  tokens and their labels; tablet canvas hints describe tap/pan/zoom and the
  status bar no longer advertises Ctrl+S.
- **Locations, tables and navigation (UI-24, UI-26, UI-27, UI-29).** One
  primary action per strip; unavailable screens use the 1152 shell; location
  scene names and chapter meta wrap instead of truncating; an empty "Latest
  session" card shows one message instead of two.
- **Theme contrast and texts (UI-56, UI-23).** Links and the "Saved" badge that
  sit on cards use `text-primary-soft-foreground` (≥9.4:1 across
  light/warm/dark) instead of `text-primary` (2.78:1 in dark), pinned in
  `theme-contrast.test.ts`; RU Wi-Fi wording is grammatical («в той же
  Wi-Fi-сети», «в общедоступных Wi-Fi-сетях»).
- **Documentation.** `docs/system/{scene,display,parties}.md`, `docs/parties.md`,
  `docs/testing.md`, `docs/ui-contract.md`, `docs/ui-kit.md`,
  `docs/architecture.md` and `docs/decisions.md` describe the new behaviour,
  the shared `InfoTip` pattern, the label/ring geometry and the updated touch
  and header rules.

### Fixed

- **Ageing visual baselines (TEST-9).** 315 baselines were re-shot
  and one added (`stats-editor-dh-vitals-ru.png`); 69 frames whose only
  difference was sub-pixel text antialiasing were left untouched. TEST-9:
  `tables-en/ru`, `admin-block-en`, `admin-game-settings-en` and mobile
  `admin-block-en` now match the UI.
- **Admin create-user screenshot.** The recovery phrase and password are
  generated by Web Crypto on every run; masking them (as the avatar) removes
  the per-run flake while the textarea/content assertions stay above.

### Tests

- `npm run verify` — exit 0: 883 unit files (881 passed / 2 skipped), 7 666
  tests (7 663 passed / 3 skipped); `test:layout` 770; lint 0 errors /
  218 warnings; deadcode 4 022 exports (test-only 225/225); dedupe 114 clones /
  2 095 lines (budget 118 / 2 259); build ok; smoke 100/100.
- Full `test:visual` — **796 passed / 4 skipped / 0 failed** (8.8m), 515
  baselines (314 host + 201 plugin); `@fast` stays the PR gate in CI.
- Plugins: `plugins:check` confirms the registry and dictionaries are in sync.

## [0.57.0] - 2026-12-21

**Stable release.** Consolidates the `0.57.0-rc.1`–`rc.8` line and the
`0.56.x` pre-releases since `v0.49.0`; detailed per-change notes are in the
sections below. Release assets: **8** — the seven base files (node
`tar.gz`/`zip`, `win-x64` zip, `mac-arm64` zip, `linux-x64` `tar.gz`,
`SHA256SUMS`, `SHA256SUMS.sig`) plus the new Windows per-user
`dcs-0.57.0-win-x64-setup.exe`.

### Highlights since 0.49.0

- **Windows: NSIS per-user installer instead of SFX.** `setup.exe` installs
  without administrator rights or UAC, offers a directory page (default
  `%LOCALAPPDATA%\DigitalCharsheets\app`), keeps user data in
  `%LOCALAPPDATA%\DigitalCharsheets\data` across updates and uninstall,
  creates Start Menu (app + «Allow LAN access» helper) and optional desktop /
  autostart shortcuts, registers an Apps & Features entry (HKCU), supports
  silent `/S` and `uninstall.exe /S`, and updates an existing SFX/custom
  install in place. The LAN helper adds a private-profile firewall rule for
  `runtime\node.exe`; UAC is requested only when the helper is chosen. Code
  signing is deferred (`DCS_SIGN_CMD` hook; SmartScreen may warn once for a
  downloaded unsigned setup). CI got a Windows `smoke-installer` job covering
  silent install, shortcuts, uninstall entry, `kit-smoke`, update and
  uninstall with `data/` preserved.
- **HTTP/LAN copy fix (UI-7).** `src/lib/clipboard.ts` falls back to a
  temporary `textarea` + `execCommand('copy')` when the Clipboard API is
  unavailable outside a secure context; invite, share, display, TOTP, admin
  and unknown-sheet copy actions now work on `http://<LAN-IP>:3000`.
- **Named invites (SEC-29).** The UI lists only active (`pending`) invites;
  revoked/accepted/expired records are hidden immediately and pruned from
  `invites.json` after 7 days (`prunedNamedInvites` in the startup sweep). The
  20-active limit and join semantics are unchanged.
- **Privacy, data durability and operations.** Privacy policy 2026-12-20 and
  re-consent gate, destruction acts/journal, automatic data conversion at
  launch (`data:upgrade --auto`, backup-then-write, opt-out), structured JSON
  logs with redaction, disk-space readiness in `/api/health`, actual HTTP
  status logging, monitoring/health probe docs, backup/restore and Caddy
  rotation runbooks, security hardening and load/soak runs (SEC3), perf gates,
  nightly load and trend (PERF3).
- **Sheet UI and accessibility.** Dashboard summary (`?view=summary` /
  `CardSummary`), lazy history, per-user admin count cache, axe gate for sheet
  view and edit mode (40 tests), phone card layout 641–767,
  `!important` removed from app/game CSS (79 → 0), share read-only rule and
  note-leak fix, I18N-6 dictionary reload, and the 0.56 scene-engine line
  (parametric curves, CSG, affine transforms, surface textures, TV viewer,
  GM run) — see the 0.50–0.56 sections for the full scene/locations history.
- **Audit and tests.** G6 audit: **184 findings** — 1 open (`PROC-9`, closed
  by this stable release), 3 partial (`SEC-18` owner decision; `ARCH-11` →
  `0.58.0-rc.1`; `PROD-2` → `0.58`), 23 accepted, 155 done, 2 wontfix. Unit
  set **874 files / 7 572 tests**, `test:layout` 762, full visual 779/4/0
  (783 tests / 115 files), axe 40, share 11/11, `@perf` 11/11, smoke 100/100;
  manual Windows L2 on rc.4 (SFX) and rc.8 (NSIS installer, copy link on
  HTTP, named-invite revoke/retention).

### Known limitations

- The installer is unsigned: SmartScreen may warn once; UAC is not requested
  for install/uninstall. A code-signing certificate (OV/EV/Azure Trusted
  Signing) remains a separate decision; `DCS_SIGN_CMD` is already wired in.
- The firewall rule added by `lan-access.cmd` can only be removed without
  elevation on a best-effort basis; if it stays, remove it in Windows
  Security → Firewall. The ordinary Windows firewall prompt still works
  without the helper.
- Uninstalling while the app (or a `start.cmd` wrapper window) is running may
  leave the empty `app/` folder locked until those processes close; user data
  is never touched.
- Manual owner checks for phone/LAN/two devices, TV viewing and offline/PWA
  remain in the checklist; the TV DIORAMA measurement remains a follow-up.

## [0.57.0-rc.8] - 2026-12-21

### Fixed

- **Windows installer on a fresh install.** Removed `GetFullPathName` from the
  `$INSTDIR` normalization: NSIS returns an empty string for a folder that does
  not exist yet, so on a first install `$INSTDIR` became empty and the payload
  was written to the drive root (\CHANGELOG.md → «Cannot open file for
  writing»); silent installs copied nothing. Paths are now normalized with pure
  string trimming. The `.onInit` default-folder resolution from rc.7 is kept
  (`InstallDir ""` + `InstallDirRegKey` + `SetShellVarContext current`).
- **Installer/uninstaller cleanup.** The hidden `.dcs-installed-files.txt`
  manifest is deleted explicitly before the default-folder clean loop and in
  the uninstaller (`FindFirst "$INSTDIR\*"` skips hidden files, so the empty
  app folder could not be removed); the uninstaller also switches its working
  directory to `$TEMP` before `RMDir`. Uninstall now removes the app folder,
  shortcuts and HKCU entries and keeps `data/`.
- rc.7 was a pre-release with this installer defect (no release assets); rc.8
  supersedes it. Validated manually on Windows: RU wizard, default folder,
  desktop ON / autostart OFF, Start Menu + LAN helper shortcuts, HKCU Apps &
  Features entry, in-place update with data preserved, silent `/S` install and
  `uninstall.exe /S`, LAN helper UAC only when chosen and firewall rule
  added/removed.

### Tests

- Unit set **874 files** / **7 572 tests** (872 passed / 2 skipped; 7 569
  passed / 3 skipped), `test:layout` 762, smoke 100/100; `smoke-installer` on
  `windows-latest` validates silent install, shortcuts, uninstall entry,
  update and uninstall with `data/` preserved.

## [0.57.0-rc.7] - 2026-12-21

### Fixed

- **Installer default folder in silent/first-run installs.** The per-user
  default `%LOCALAPPDATA%\DigitalCharsheets\app` is now resolved in `.onInit`
  after `SetShellVarContext current` (`InstallDir ""` + `InstallDirRegKey`, as
  in the official NSIS per-user example), so `/S`, first interactive installs
  and `/D=`/saved custom folders all land in the expected directory. Previously
  a silent/admin run could resolve `$LOCALAPPDATA` before the context switch
  and copy files elsewhere; the Windows CI `smoke-installer` caught it.
- **CI smoke-installer script:** escaped `${data}` in a PowerShell message
  (`$data:` was parsed as a scope/drive) so the Windows installer smoke now
  runs its actual install/shortcut/update/uninstall checks instead of failing
  during parsing.

### Tests

- Unit set **874 files** / **7 572 tests** (872 passed / 2 skipped; 7 569
  passed / 3 skipped), `test:layout` 762, smoke 100/100; the NSIS installer is
  rebuilt for `0.57.0-rc.7` and validated by `smoke-installer` on
  `windows-latest` and the manual Windows L2 run.

## [0.57.0-rc.6] - 2026-12-21

### Added

- **Windows installer (NSIS) replaces the 7-Zip SFX.** `dcs-<version>-win-x64-setup.exe`
  installs per-user with **no administrator rights and no UAC prompt**
  (`RequestExecutionLevel user`), with a directory page defaulting to
  `%LOCALAPPDATA%\DigitalCharsheets\app` (the SFX location, so an existing
  install upgrades in place). User data stays in
  `%LOCALAPPDATA%\DigitalCharsheets\data` and is never created, changed or
  removed by the installer, an update or the uninstaller. Start Menu folder
  with the app shortcut and the «Allow LAN access» helper is always created;
  desktop shortcut is selected by default, autostart (`start.cmd --headless`,
  minimized) is off by default. Registers an Apps & Features entry (HKCU) and
  `uninstall.exe` (`/S` supported); the uninstaller removes the app and
  shortcuts, keeps user data, and removes the firewall rule best-effort.
  Updating a custom folder removes only files recorded in the install
  manifest and keeps foreign files.
- **LAN helper:** `lan-access.cmd` (Start Menu shortcut, or the installer's
  off-by-default checkbox) adds a private-profile Windows Firewall rule for
  `runtime\node.exe`; it elevates via UAC only when chosen. The launcher
  already listens on `0.0.0.0` and opens the LAN URL; the ordinary Windows
  firewall prompt still works without the helper.
- **Clipboard fallback for HTTP/LAN:** `src/lib/clipboard.ts` uses the
  Clipboard API when available and falls back to a temporary `textarea` +
  `execCommand('copy')`; invite/share/display/TOTP/admin copy buttons now work
  on `http://<LAN-IP>:3000`, where `navigator.clipboard` is unavailable.
- **Build hook for future signing:** `DCS_SIGN_CMD` runs an external signer
  with the built `setup.exe`; without it the builder logs that the installer
  is unsigned. Stable release assets are now 7 base files + `setup.exe`
  (8 assets); `portable.yml` replaces `smoke-sfx` with `smoke-installer`
  (silent `/S` install, shortcuts, HKCU uninstall entry, `kit-smoke`, update,
  `uninstall.exe /S` with `data/` preserved).

### Changed

- **Named invites:** the UI lists only active (`pending`) invites — a revoked,
  accepted or expired code disappears immediately (joined members remain in
  «Already joined»); terminal records stay in `invites.json` for 7 days
  (`PARTY_LIMITS.namedInviteRetentionDays`) and are then pruned on list/
  create/revoke and by the startup sweep (`prunedNamedInvites` in the sweep
  report). The 20-active limit and the join contract are unchanged.
- **Tooling:** `release.mjs --installer` builds the setup before
  `SHA256SUMS` (so the installer is covered by the checksums and release
  signature); `--sfx`, `DCS_7ZA`, `DCS_SFX_NO_START`, `build-windows-sfx.mjs`,
  `install.cmd` and the vendored 7-Zip SFX/license are removed; `nsis` is
  installed in the portable and release workflows.

### Fixed

- **Copy link on LAN/HTTP** failed with «Could not copy the link» because
  `navigator.clipboard` requires a secure context; all copy actions now use
  the fallback and focus/select the field if copying is still denied.
- **Revoked invites accumulated forever** in the list and on disk; they are
  now hidden immediately and pruned after 7 days.
- **UAC «unknown publisher» prompt** on Windows install is gone with the
  per-user installer. SmartScreen may still warn once for a downloaded
  unsigned setup; code signing is deferred (self-signed certificates are not
  suitable for public distribution).

### Tests

- Unit set **874 files** / **7 572 tests** (872 passed / 2 skipped; 7 569
  passed / 3 skipped), `test:layout` 762, dedupe 114/2 095, smoke 100/100;
  `tables.spec.ts` desktop+mobile 38 passed with no baseline changes.

## [0.57.0-rc.5] - 2026-12-20

### Fixed

- **Plugin dictionaries after core-only routes.** After `/` → `/login` →
  registration → `/new?game=…` (or the dashboard), game names/descriptions and
  plugin labels could stay as raw `games.*` keys until a full page reload.
  `LanguageProvider` now tracks the dictionary scope it actually loaded and
  reloads the plugin slice when returning from core-only pages (`/login`,
  `/reset-password`, `/verify-email`, `/docs`, `/connect`, …); switching the
  language on a core-only page loads only that route's scope. Adds the
  `language-scope` regression test. Found during the manual Windows L2 run of
  `0.57.0-rc.4`; the installer/update/uninstall path itself passed.

### Tests

- Unit set **872 files** / **7 551 tests** (870 passed / 2 skipped; 7 548
  passed / 3 skipped), `test:layout` 760, smoke 100/100.

## [0.57.0-rc.4] - 2026-12-20

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs.

### Added

- **Dashboard summary and lazy history (PERF-8).** The dashboard now loads
  cards via `GET /api/characters?view=summary`: the server builds the plugin
  `CardSummary` from the raw sheet (no normalize/heal), includes the request
  language in the ETag and sends `Vary: Cookie, Accept-Language`. Exporting
  JSON/Excel from a card lazy-loads the full sheet (`GET /api/characters/:id`)
  and shows a toast on failure instead of exporting a fragment. History reads
  the journal tail with a cached metadata index — the first page needs no
  full grouping; `before`/cursor and the 2000-change cap are preserved.
  `/api/admin/users` caches per-user sheet counts for 30 s with invalidation
  on sheet writes and admin delete/restore (200 users: first GET reads
  `characters/` once per profile, repeated GET — none).
- **Axe gate for sheets and edit mode.** All 12 sheet × mode × project
  combinations are checked (**40 axe tests**; 0 serious/critical). Unnamed
  icon buttons and unlabeled fields found by the gate are labelled using
  existing i18n keys.
- **641–767 phone band.** The card layout switches at the same `< 768 px`
  threshold as `isPhoneView` (container query; was `max-width: 640px`).
  `mid-band.spec.ts` covers 641/767 with two new baselines
  (`dashboard-641-en.png`, `dashboard-767-en.png`); 390/768/1024/1440 are
  unchanged. Tailwind `sm:` utilities stay at 640, so "My Tables" still uses
  two columns in 641–767.
- **Share read-only contract.** Reading controls now work in `/share` and
  party read-only views. The rule lives in
  `src/lib/share-readonly.ts` (`data-readonly-block` > `data-readonly-allow` >
  combobox > tab > `aria-expanded`/`aria-haspopup`; default block); selects
  are blocked, locked fields are styled as read-only, and guest writes remain
  impossible (401/no-op). `docs/parties.md` and `docs/sharing.md` describe the
  contract.
- **Configuration documentation (CFG-1).** `docs/architecture.md` documents
  the three layers — runtime `DCS_*` schema (`env.unknown_dcs`), instance
  `dcs.config.json` (`config.unknown_keys`) and `<data-dir>/site-settings.json`
  — why `.strict()` is impossible for `process.env`, and the accepted debt of
  point reads and product constants.
- **RU render check and fonts (I18N-2).** `ru-render.spec.ts` checks the RU
  public pages for untranslated English phrases and verifies the cyrillic
  Inter/Manrope subsets; `docs/i18n.md` records the local-font decision
  (PERF-10) and its residual CLS risk.
- **Env table contract (DOC-9).** `docs/deployment.md` separates the 22-field
  runtime schema (`DCS_CONTENT_DIR`, `DCS_SERVER_DERIVE`,
  `DCS_QUIET_ADMIN_CREDS` added) from launch-wrapper variables, enforced by
  `tests/unit/deploy-env-docs.test.ts`.

### Changed

- **Guest data minimisation:** with `sheetNotes=false`, `statNotes`,
  `hitPointsNotes` and `hpTracking` are stripped from the share payload,
  history and preview at any depth (including companions); quest notes stay
  available when `quests` is allowed. `hpTracking` is treated as inline sheet
  notes, so it is also hidden by the owner's "Hide Notes" toggle.
- **Share tests and UI tests:** `share.spec.ts` steps were factored into
  helpers (dedupe 114 clones / 2 095 lines); axe/visual specs refactored for
  the edit-mode matrix.

### Fixed

- **Share buttons blocked:** reading controls were disabled by the read-only
  DOM guard and now work, while editing controls stay blocked.
- **Share notes leak:** hidden sheet notes were still present in the RSC
  payload and history when `sheetNotes=false`; now removed (history/preview
  filter included).
- **Accessibility/CSS:** phone card layout gap at 641–767; table references
  in player-facing text.

## [0.57.0-rc.3] - 2026-12-20

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs.

### Added

- **Server-side game invariants.** All four game modules now expose a
  `validate` hook. Legacy sheets with a violation remain editable when another
  field changes. EXP/rank/bonus derivations stay server-authoritative through
  `derive`; soft rules stay permissive by design. Adds tests for valid,
  invalid and legacy cases.
- **Accessibility and CSS cleanup.** All `!important` declarations in the
  app and game sheet styles are gone (79 → 0): the cascade now relies on
  Tailwind v4 layers, the obsolete Radix scroll fix is removed, and arbitrary
  `text-[10/11px]` values moved to the existing `text-10px`/`text-11px` scale
  tokens. `aria-current` marks the active navigation item in the header,
  user/tools menus, mobile rail and footer; the sheet axe budget for unnamed
  buttons drops to **0**.
- **Uniform API errors and request log envelope.** The remaining raw
  `{error}` responses in characters/export moved to `jsonError` with machine
  `reason` codes (`not_found`, `invalid_invariant`, `write_failed`); the 2FA
  challenge is a shared helper and `NO_STORE` is declared once. `X-API-Version`
  stays `1.16.0`; the changes are additive.
- **Performance work.** The character list cache is validated by the same
  cheap file signature as the ETag (`readdir` + name/size/mtime), so an
  in-place list edit is noticed without waiting for the TTL; the Scalar vendor
  bundle is served `public, max-age=31536000, immutable`; Excel export uses a
  single 273 KiB SheetJS mini-build in a worker, and the 60-row export
  produces **0 ms** main-thread long task; `@perf` now covers these (11/11 on
  the build stand, `/character` INP 24 ms and 1 commit).
- **Maintainer and release tooling.** `.github/CODEOWNERS`, `docs/maintainers.md`
  (ownership, PR checklist, pre-release/stable release checklist) and
  `scripts/changelog.mjs` (draft the `Unreleased` section from Conventional
  Commits between tags, `--check` in `verify`) are added; `docs/go-live.md`
  gains the public-launch checklist items (SECURITY/takedown, body limits
  21m/8m/1m, self-service account deletion and destruction act, `.trash`
  retention). Legal page/table citations were removed from comments, tests and
  READMEs; local trademark disclaimers and NOTICE/CONTENT-POLICY links are
  added.

### Changed

- **Configuration validation:** the runtime env schema grows to 22 fields
  (`DCS_SERVER_DERIVE`, `DCS_QUIET_ADMIN_CREDS`, `DCS_CONNECT_URL` added);
  boolean env vars accept `0/1/true/false/on/off/yes/no`; unknown `DCS_*`
  names log `env.unknown_dcs` and unknown `dcs.config.json` keys log
  `config.unknown_keys` at startup without refusing to boot (typos like
  `DCS_DATA_DIRR` are now visible). `.env.example` documents the new fields.
- **i18n parameters:** manual `.replace('{…}')`/`.split('{name}')` calls are
  replaced by parameterized `t()` (admin mail flow and the pending-draft
  banner; a guard test scans `src/`), and plugin translators accept `vars` /
  interpolate placeholders for Excel and card summaries.
- **Admin games catalog:** the five independent `if` branches are replaced by
  a `CATALOG_UPDATES` table with the same order and reasons; one PUT applying
  all five settings is covered by a test.
- **Tests:** 862 unit files / 7 511 tests (860 passed / 2 skipped; 7 508
  passed / 3 skipped), `test:layout` 752; full visual **761 passed / 4
  skipped / 0 failed** with no baseline changes; `@perf` 11/11.

### Fixed

- **List cache staleness:** an in-place edit that keeps the file size and
  directory mtime is now detected by the per-file signature.
- **Excel export:** heavy SheetJS work is off the main thread; Scalar assets
  no longer defeat caching; Excel/Scalar budgets are enforced by `@perf`.
- **A11y/CSS:** removed `!important` overrides, restored keyboard focus on
  section triggers, labelled icon buttons and marked active navigation items;
  `SHEET_BUTTON_NAME_BUDGET` is now 0.
- **API/i18n/legal:** raw error envelopes, manual placeholder replacements,
  stale page citations and obsolete Radix scroll CSS are removed.

## [0.57.0-rc.2] - 2026-12-20

### Added

- **Structured JSON logs everywhere.** Runtime `console.*` calls are replaced
  with the helpers in `src/lib/log.ts` (`logInfo`, `logWarn`, `logError`,
  `logFailure`, `logConsole`, `writeHuman`): startup reports are `startup.*`
  events, the daily sweep uses `maintenance.*`, API/auth/security failures use
  `<area>.<action>.failed` (with `reason`/`error`/ids), and browser diagnostics
  use `client.*`. Redaction of `password|secret|token|authorization|cookie|email`
  now covers nested objects/arrays, `Date`/`BigInt`/cycles are serialized
  safely, and metadata (`ts`/`severity`/`event`) cannot be overwritten by
  fields. `console.*` remains only in `src/lib/log.ts`; the one non-JSON output
  is the first-administrator banner (written directly to stdout, so the
  one-time password never enters JSON logs or redaction).
- **Disk-space readiness and monitoring.** `/api/health` now reports
  `checks.disk` (`ok`, `low`, `error`) with `disk.freeBytes`, `totalBytes` and
  `minFreeBytes`; `DCS_MIN_FREE_BYTES` (default 64 MiB) sets the threshold.
  Low space answers `503`/`degraded`; a `statfs` failure is reported as
  `checks.disk: "error"` without failing readiness. `scripts/dcs-health-probe.sh`
  checks `200` + `status: "ok"` every minute, alerts after three consecutive
  failures and optionally posts JSON to `DCS_ALERT_WEBHOOK`; the systemd
  service/timer and a monitoring section are included, and the launcher now
  distinguishes "data-dir unavailable" from "disk low".
- **Versioned nginx configurations.** `deploy/nginx/dcs.conf` (public HTTPS,
  proxy headers, rate limits, timeouts) and `deploy/nginx/dcs-dev.conf` (dev
  HTTP) are now in the repository and referenced from `docs/deployment.md`;
  the inline examples there match the files.
- **Dev-dependency security update.** `cross-spawn` 7.1.1 and `minimatch`
  11.0.19 (dev/ESLint chain) replace the vulnerable 7.1.0/11.0.8 overrides;
  `npm audit` is 0 (production and development), third-party notices are
  regenerated. No production dependency changes.

### Changed

- **Health response and docs:** `checks.disk` and `disk` are additive fields in
  `/api/health`; `docs/api.md`, `docs/data-storage.md`, `docs/deployment.md`,
  `docs/lan.md` and the operator guide describe the disk threshold and the
  `503`/`degraded` reasons. The Node prerequisite message in `predeploy.sh` and
  `visual.sh` now matches `engines.node >=22.12.0`.
- **Test counters** updated for this batch: 858 unit files and 7 466 tests
  (856 passed / 2 skipped; 7 463 passed / 3 skipped), `test:layout` 750,
  smoke 100/100; the suite remains green.
- **Docker/compose and `cross-env` are not added** in this candidate: the
  archive/systemd path stays primary, and the npm scripts contain no POSIX
  environment prefixes, so `cross-env` would be an unused dependency.

### Fixed

- **Logs:** flat `[dcs] startup: …` / `[dcs] memory:` / `[dcs] mail:` text is
  replaced by JSON events; the old `[dcs] memory: …` and `[dcs] mail: …` wording
  is kept in the event `message` field so existing greps and alerts keep
  working. `logEvent` metadata and nested redaction are hardened.
- **Monitoring:** the health probe and alert path now exist instead of being
  only a documentation requirement; `503` docs no longer claim the data
  directory is the only degraded reason.

## [0.57.0-rc.1] - 2026-12-20

### Added

- **Windows single-file installer (L2) is exercised end to end on Windows.**
  `portable.yml` now has a `smoke-sfx` job on `windows-latest`: it installs
  `dcs-<version>-win-x64-sfx.exe` into `%LOCALAPPDATA%\DigitalCharsheets\app`
  with `DCS_SFX_NO_START=1` and the 7zSD `-y` switch, checks the installed
  files, package version and that no `data/` was created, then runs
  `scripts/kit-smoke.mjs` through the installed `runtime\node.exe` with
  `--headless --no-open`. Logs are uploaded on failure and the installed app
  is removed afterwards. The L2 installer becomes part of the stable `0.57.0`
  release assets (including the Windows x64 SFX); pre-releases remain
  source-only. The unsigned SmartScreen prompt is still a manual check.
- **Actual API status in `http.request`.** The request log is now written when
  the HTTP response finishes (`http.server.response.finish`), so it carries
  the real status of the route handler — 401, 403, 413, 429, 5xx — instead of
  the proxy's pass-through 200. Health probes, `/_next/*`, `favicon.ico` and
  `/maintenance` are not logged; paths go through `safeLogPath`, and a broken
  log event never affects the response. `x-request-id` is still issued and
  forwarded by the proxy; the reverse-proxy access log remains the source for
  edge-level failures and aborted connections.
- **Go-live upgrade, backup and log-rotation guidance.** `docs/go-live.md` now
  documents automatic `data:upgrade --auto` at launch (and
  `DCS_AUTO_UPGRADE=0`), the `DCS_BACKUP_DIR` archive path, manual
  `--dry-run`/`--apply`, and updating from a release archive with `tar`,
  `SHA256SUMS` and the rollback path. `docs/deployment.md` and
  `scripts/release/templates/RUNNING.md` describe log rotation: journald for
  systemd, Caddy `roll_size 50mb`/`roll_keep 5`/`roll_keep_for 72h`, nginx
  logrotate, and `copytruncate` for a standalone `server.log`.
- **Windows SFX headless install hook.** `DCS_SFX_NO_START=1` makes
  `install.cmd` copy the app and exit without launching `start.cmd` (no
  launcher console, data directory or browser); this is used by CI and remote
  management. Normal double-click behaviour is unchanged.

### Changed

- **Memory warning threshold calibrated to 640 MiB.** The
  `DCS_MEMORY_WARN_BYTES` default (and both systemd templates,
  `.env.example`, deployment docs) moved from 512 MiB to 640 MiB
  (671088640 bytes), above the measured 549–616 MiB soak working set and
  128 MiB below `MemoryHigh=768M`; the watchdog still only logs, and
  `MemoryHigh`/`MemoryMax`/`--max-old-space-size=640` are unchanged. The
  764 MiB baseline peak remains a signal to size limits; there is no alert
  integration in this release.
- **Test counters** updated for the L2/OPS batch: 853 unit files and 7 414
  tests (851 passed / 2 skipped; 7 411 passed / 3 skipped), smoke 100/100;
  the full visual on the 0.56.2 code was 761 passed / 4 skipped / 0 failed.
- **`0.57.0` is a minor release** because Windows L2 distribution is part of
  the release surface; no data-schema, portable-format or API-contract changes
  are included in this candidate.

## [0.56.2-rc.1] - 2026-12-20

### Added

- **Automatic data conversion at launch.** `data:upgrade --auto` scans once,
  applies old data through the existing backup-then-write path and is a quiet
  no-op on current data; errors, newer/unknown files and a live instance lock
  refuse without writing. The launch points call it before the server owns the
  data directory: `predev` (`npm run dev`), `scripts/start.mjs` (production
  checkout/systemd and `npm start`), the generated archive `start.js` and the
  launcher before spawning (the launcher then sets `DCS_AUTO_UPGRADE=0` for
  the server child). `DCS_AUTO_UPGRADE=0` opts out, `DCS_BACKUP_DIR` selects
  the backup directory, and `--dry-run`/`--apply` remain for manual work. The
  Next.js runtime still never migrates data on read or at startup; the startup
  preflight remains the guard for direct starts and disabled/failed automatic
  runs. Documentation and ADR 0013/D86 updated.
- **Privacy: destruction acts and a destruction journal.** Purging the trash
  (manual purge, expired trash, scheduled cleanup) now records an act and a
  journal entry under `<data-dir>/destruction/` — account or object id, data
  categories, reason, method and operator details, without names, e-mails or
  sheet contents. The policy (revision **2026-12-20**) adds the destruction
  act category and the three-year retention period; existing accounts accept
  the new revision on their next sign-in. Operator commands:
  `npm run trash -- acts [--json]` and `npm run trash -- journal`.
- **Operator kit.** `docs/operator-kit/README.md` describes the responsibility
  boundary for self-hosters, the legal disclaimer and links to LAN, go-live,
  deployment, security and data-storage guides; templates for operator legal
  documents are planned separately.
- **LAN connection page and links.** `/connect` is now available only in LAN
  mode (`DCS_LAN=1` or a private preset): on public HTTPS it answers 404 and
  exposes no LAN addresses. Invite, TV/display and share links use the
  server/LAN origin (`DCS_CONNECT_URL`, `DCS_PUBLIC_URL`) instead of
  `window.location.origin`, so they work from phones and LAN clients. The
  browser-side `test:lan` check covers login, `/join`, `/display`, cookies and
  the public/LAN gate.
- **Windows x64 SFX packaging.** `npm run release -- --kits --sfx` can build a
  self-extracting Windows installer from the win-x64 L1 kit, including an ASCII
  `install.cmd`; release CI adds it for `0.57.0+` stable tags, while `0.56.x`
  stable keeps the seven base assets. The Windows runtime flow still needs a
  manual check on Windows; the existing L1 kits are unchanged.
- **Perf gates and reports.** `perf/budgets.json` is the single source for
  route budgets and load thresholds; `@perf` now covers `/share/<token>` and
  `/character/<id>` JS in addition to `/login`, `/demo` and `/character`.
  `npm run test:perf:pr` is a fast browser subset for pull requests;
  `npm run test:load` and `scripts/perf/run.mjs` collect artifacts and compare
  against the baseline; the nightly load job runs on the perf stand (cron
  `30 4 * * *`, retention 30 days, manual archive). `perf.yml` is the only
  schedule source; the duplicate nightly perf job was removed from `ci.yml`.
- **Security documentation and tests.** `docs/security.md` describes all 28
  rate-limit windows, their reset rules, the X-Forwarded-For boundary and
  slowloris timeouts; `docs/deployment.md` documents slow-client timeouts. The
  HTTP race scenarios now follow the `If-Match` contract, trash/restore/purge
  and the write-order guard; `test:race --assert` passes 4/4.
- **Perf/security docs and test counters** updated: 851 unit files / 7394
  tests, 761 visual tests, full visual green, `test:lan`, `test:race`, `@perf`
  10/10, soak 4×15 PASS.

### Changed

- **Privacy policy revision 2026-12-20** — new "Destruction act" category and
  three-year retention for destruction acts and journal exports; the policy is
  shown in both locales and the data map hash is updated. `/terms` remains
  revision 2026-12-12.
- **`/connect` exposure:** on public HTTPS the page is no longer reachable;
  LAN/private starts keep it. The admin card follows the same rule.
- **Perf load thresholds on 0.56.1** recalibrated from three stand runs:
  `login-storm` p95 2600 ms, `share-page` 42 rps / 2600 ms / 260 ms loop
  (documented fact/date/reason); `@perf` budgets were not raised.
- **Demo and client bundles:** `/login` and `/demo` no longer pull the game
  registry and full locale graph; `/character` input commit count is back to
  one. Full visual after the changes: 761 passed, 0 failed (4 skipped).
- **macOS portable smoke** retries on the macOS runner and reports an alert;
  L2 Windows SFX is built by portable CI on stable/pre-release paths where
  enabled.

### Fixed

- **`/connect` guest hydration in the visual harness:** build and runtime now
  share the same `deploymentId` (`DCS_GIT_COMMIT=0000000` exported before
  `next build` and both `next start`); `--skip-build` refuses a `.next` built
  for another id. Not an app runtime bug — production already aligns build and
  start — but it made all force-dynamic pages (`/connect`, `/share`,
  `/display`) silently not hydrate for guests in local visual runs.
- **`player-scenes` visual expectation** now checks the absolute display link
  from the server origin (matching the LAN-origin link fix).
- **`share-page` threshold duplication** removed; `registerOrLogin` in the
  perf harness creates its own privacy-off server config, so `test:load` no
  longer depends on `DCS_CONFIG_PATH`.
- **L2 `install.cmd`** is ASCII/CRLF-safe for `cmd.exe`; Windows SFX uses the
  win-x64 L1 kit and does not include macOS/Linux runtimes.
- **Docs build:** `docs/deployment.md` Caddy example uses a generic text fence
  so the docs build no longer fails on an unknown `caddyfile` language.

## [0.56.1-rc.1] - 2026-12-19

### Added

- **Reproducible Dark Heresy 2e demo for the README.** `npm run demo` records
  the DH2 flow — table, scene, character sheet, join, GM run and live table TV
  — against a temporary data directory and assembles a silent 1920×1080 promo
  plus the `docs/media` hero GIF and poster; raw clips and the local MP4 stay
  in the ignored `.temp/demo`. The promo starts UI clips at page-ready marks,
  plays interactions at 0.55×, holds key results and ends the scene section
  with the full SceneViewer preview. The GIF is a diorama cause→effect loop
  (TV 9/9 → sheet Wounds 9→2 → TV 2/9) whose final beat switches the TV from
  flat to diorama. The README embeds the GIF and links the poster; the
  developer workflow is in `docs/development.md`. No app, data, API or plugin
  changes are included in this pre-release.

## [0.56.0-rc.1] - 2026-12-19

Scene engine: **scene v7** with parametric arcs and cubic paths over a new
L/A/C curve core, a precise knife and Window over walls and fills, portable
5.5, API 1.12.0 and `data:upgrade` target 7 (D74a), exact Boolean CSG (D74b),
**scene v8** with free affine transformations of shapes and groups, world
geometry and rendering, CSG/knife in world coordinates, portable 5.6, API
1.13.0 and `data:upgrade` target 8 (D74c), and **scene v9** with procedural
surface textures (Off/Soft/Strong) in flat, skew and the diorama, portable 5.7,
API 1.14.0 and `data:upgrade` target 9 (D76). **SCENE_WORKFLOW** (D77–D80)
adds soft upgrade of scene drafts, adjacent door links, Scenes-tab history and
scroll memory, live sheet HP in GM preview and GM run, wall thickness and
dashed walls, and closes the E-14/E-15/E-16/R-17/C-13/C-14 audit debts;
**SCENE_TV** (D81) adds an auto-fit map frame for the TV, the read-only scene
viewer and the GM/player previews (4:3 on the TV, one-cell margin, 6×6-cell
minimum, hybrid static/token frame) and a unified «В эфире»/Live status with a
standardized TV corner, no visible «Chosen by the GM» badge and a
`ChevronLeft` back button; **SCENE_TAILS** (D82) closes the remaining small
tails and the Edge dev warning: a localized accessible name on the toast close
button, a test-side fix for the `locations-overview` auto-layout/drag flake,
completion of a missing reverse door-link side, texture-fixture cleanup and a
Node-only instrumentation module that removes the Edge Runtime warnings from
`next dev --turbopack`; **SCENE_ADVANCED** (D83) adds adaptive LOD sampling,
a shared label layout that closes R-14, vertex editing for polygons, lines,
paths and arcs, a **Layers** tab, current-view SVG/PNG export, built-in and
device-local scene templates, scene duplication without portals and
cross-table copy/paste; scene v9, API 1.14.0, portable 5.7 and `data:upgrade`
target 9 did not change. **SCENE_ADVANCED D84** adds **scene v10** with flat,
homogeneous token groups (select/move a formation, per-token HP/initiative/
visibility, no token `groupId` in the TV/player payload), **API 1.15.0**,
**portable 5.8**, OpenAPI **v10** and **`data:upgrade` target 10** (9→10 is an
identity step). **SCENE_ADVANCED D85** closes R-11 and the track: **scene v11**
makes `width` 0.1–2 (default 0.24) available on every shape — `rect`,
`ellipse`, `polygon` and closed `arc` join `polyline`, open `arc` and `path` —
with **API 1.16.0**, **portable 5.9**, OpenAPI **v11** and **`data:upgrade`
target 11** (10→11 is an identity step); the inspector shows the thickness
field only where a stroke is visible, and default widths keep the TV/player
output unchanged.

### Added (D77)

- **Unsaved scene drafts survive schema upgrades.** A scene draft kept in the
  browser tab is restored even if it was saved under an older scene schema
  (v5–v8): it is upgraded to v9 on restore, keeps its edits and PC links, and
  takes the server scene's id, revision and timestamp. A draft based on a
  different server revision, a broken or unsupported draft, or a draft from a
  newer schema is not merged: the server scene stays untouched and the draft
  is dropped with a clear toast. Restoring never saves by itself; deleting a
  scene clears its draft. Drafts still live only in the browser tab and keep
  their key and lifetime.
- **Resize and knife end-to-end scenarios.** The resize of a scene in a
  location (130×130 canvas → the scene grows to 24×8 → Save fits the canvas to
  150×130 and moves the neighbour; list and overview update without reload;
  F5 keeps it) and the knife on a round wall and a filled circle (Split →
  smooth arcs; Window 2 cells → a C-shaped wall and two straight parts; Save
  and F5 keep strict geometry) are covered on desktop and tablet, with three
  new desktop baselines; the phone editor stays read-only.

### Added (D78)

- **Link doors between adjacent scenes.** The location overview has a **Link
  doors** action: for each pair of neighbouring scenes with doors on their
  shared side it creates one mutual pair of transitions at the door points,
  after showing the pairs to create and the pairs it will skip. Existing and
  manual transitions are never changed, duplicated or removed; non-adjacent
  pairs are not touched; the 20-transition limit is respected; a second run
  creates nothing. If a later save fails, the transitions already created
  stay, the error says so and running the action again finishes the rest.
  Transitions remain GM-only and never reach the TV or players.

### Added (D79)

- **Scenes tab: history, scroll memory and scene view.** Browser Back and
  Forward walk the layers the GM opened (chapter → location overview →
  location viewer → scene viewer); the scroll position of the library and the
  overview comes back after Back, a new transition starts at the top, and F5
  restores the layer from the URL. The scene viewer is addressable as
  `sceneView=sc_…`; `tab`, other parameters and the hash are preserved, and
  the scene editor stays outside browser history (`scene=` still opens it once
  and is removed from the URL). An in-app close does not leave duplicate
  history records.

### Added (D80)

- **Live sheet HP in GM preview and GM run.** In the GM's scene previews
  (gallery cards, location map, overview rows, location viewer composite) and
  on the run screen, a token linked to a character sheet shows the sheet's
  current/max health; if the sheet is unavailable it falls back to manual
  vitals, and unlinked tokens keep their manual HP. The TV and players keep
  their existing HP path, the editor and the full-screen scene viewer keep
  manual HP, nothing is written into the scene or payload, and no new request
  is made (the roster is already loaded).
- **Wall thickness and dashed walls in the diorama and flat map.** A wall's
  stroke width now sets its thickness in the diorama as well as the flat map
  for polylines, open arcs and paths (0.1–2 cells, default 0.24; closed
  rect/ellipse/polygon/closed-arc walls stay at 0.24 because the scene schema
  does not store a width for them). The **Dash** switch on a wall now draws
  dashed visible edges in the diorama, with the same dash rhythm as the flat
  map and respecting cutaway, ghost, focus aura and surface textures; without
  dash the picture is unchanged. A dense scene with dashed walls costs more
  to draw (see the measurements in the docs).

### Fixed (D80)

- **Rapid active-scene switches no longer jump back.** Clicking scenes in
  quick succession keeps the last choice: only one active-scene request runs
  at a time, intermediate choices are skipped, the latest answer updates the
  revision, and an error rolls the highlight back to the last confirmed scene
  rather than to a stale one.
- **A stuck save no longer holds Done/Esc forever.** Waiting for a save is
  limited to 12 seconds; on timeout the editor stays open, the draft is kept,
  a toast says saving is taking longer, and the request is neither cancelled
  nor duplicated — a late success or error is handled normally.
- **Space and Escape no longer fight the editor controls.** Space pans the map
  only when the focus is on the map (or the page body with no open menu or
  dialog); fields, buttons, links and menus keep Space. On a tablet Escape
  closes the properties panel first, then drops the Hand tool, then leaves the
  editor; open menus and inline editors keep priority.
- **The scene viewer keeps focus when its parent re-renders.** A new close
  callback reference no longer restarts the viewer's focus trap, overflow lock
  or Escape handling; Escape always calls the latest callback and focus
  returns to the card.
- **Clicking a hole edge selects the polygon.** The tolerance of polygon
  hit-testing now includes the hole rings: a click on a hole edge or vertex
  selects the polygon, while a click deep inside the hole passes through to
  the figure below; outer edges and polylines behave as before.
- **Documents and scenes accept `If-Match` lists.** `If-Match` with a
  comma-separated list of quoted revisions (`"1", "2"`) now works for
  documents, scenes and the layout revision as it already did for sheets and
  grants: the write proceeds when the current revision is in the list, a
  mismatch answers `409 rev_mismatch`, an unquoted list is `400`, `*` must
  stand alone and a missing header is still `428`.

### Changed (D80)

- **OpenAPI and docs describe the scene fields as they are.** `manualVitals`
  (integers, current 0–9999, max 1–9999, current ≤ max, unlinked token with
  `showHp`), polygon `holes` (up to 64 rings of 3–64 snapped points,
  evenodd) and `width` (0.1–2, default 0.24; polyline, open arc and any path
  only) are documented in the OpenAPI schema and in
  [api.md](docs/api.md) and [data-storage.md](docs/data-storage.md); API 1.14.0
  did not change. The list `If-Match` rule is documented in
  [api.md](docs/api.md) and [data-storage.md](docs/data-storage.md).
- **Frozen v5 converter limitation recorded.** The offline `data:upgrade`
  v5 converter accepts every finite coordinate as “snapped”, so fractional
  legacy coordinates are copied into the v9 file unchanged; the runtime reads
  such files leniently and strict PATCH rejects new off-grid values. The
  converter is unchanged, the limitation is in
  [data-storage.md](docs/data-storage.md), and a characterization test pins
  it.
- **One party read for the scene list.** `listPartyScenes` takes the fresh
  active scene and scene revision from the same party read as the layout, so
  the list cannot disagree with the layout after a concurrent write.
- **Dead code and dictionary cleanup.** The unused `scenes.zoomReset` and
  `scenes.zoomResetTitle` keys were removed (2 109 keys per dictionary, hashes
  updated) and the `test-only` export cap was lowered from 180 to the actual 178.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [parties.md](docs/system/parties.md), [display.md](docs/system/display.md),
  [transfer.md](docs/system/transfer.md), [parties.md](docs/parties.md),
  [testing.md](docs/testing.md), [data-storage.md](docs/data-storage.md),
  [api.md](docs/api.md), [deployment.md](docs/deployment.md),
  [development.md](docs/development.md), [ADR 0009](docs/adr/0009-scene-system.md)
  (amendments 18–21), [ADR 0013](docs/adr/0013-data-baseline.md),
  [decisions.md](docs/decisions.md) (D77–D80) and the README describe the new
  behaviour.

### Added (D81)

- **Maps fill the screen on the TV, in the viewer and in previews.** Instead of
  drawing a sparse scene in a corner of the full grid, the TV (flat, skew and
  diorama), the read-only scene viewer and every GM/player preview now frame
  the map by its visible content: a margin of at least one cell, a 6×6-cell
  minimum, and on the TV a fit into the 4:3 frame. A sparse 24×24 scene with
  6×6 content is about three times larger on the TV (2.89× flat, 3.33×
  diorama); full scenes keep their layout (Arena 0.95× flat, 1.41× diorama).
  The frame is hybrid: static geometry sets the base and tokens only expand
  it, so moving tokens during a fight does not make the map breathe; a change
  of scene or static geometry resets it, an empty scene falls back to the full
  grid, hidden tokens stay filtered from the TV/player payload and skipped by
  the diorama (the GM preview shows them, as before), and labels stay inside
  it. The editor and GM run screen keep the full grid. R-16 (the diorama's full-grid
  frame) is closed for the viewing surfaces; R-14 (LOD/labels) remained
  planned at D81 and is closed by D83 below.
- **One term for the scene on the table display: «В эфире» / “Live”.** The
  Scenes library shows `● Live: name · 14 / 200` next to the counter and no
  longer puts status badges on scene or location cards; the location overview
  keeps one pill in the «Scenes in location» section header, marks the active
  tile with a ring and `aria-current` and hides its «Show» action; GM run
  shows one `● Live: name` / `○ Not live` badge in the header and marks the
  live scene in its lists with a green dot and the open one with a highlight,
  without text badges; the scene editor shows «Live» in its Scene panel; the
  read-only location viewer shows one indicator in its header. The old «На ТВ»/«На экране» wording and the duplicate badges on
  tiles, rows, cards and the selected-scene panel are gone. The TV's own
  «В эфире» pill still reports the connection state, so both meanings are kept.
- **The scene editor's back button matches the rest of the UI.** The raw `←`
  is replaced by the `ChevronLeft` icon plus «К сценам» / “Back to scenes”, as
  in the location overview.
- **A tidier TV corner.** The status pill, the 32×32 buttons and the theme/view
  groups now share one row standard (`h-8` pill and groups, `rounded-md`,
  32×32 single buttons, 16 px icons, equal borders). Under a GM view push the
  view buttons stay disabled, but the visible «Chosen by the GM» badge is gone:
  the lock is explained in the tooltip and accessible name (and on the wrapper)
  instead.

### Changed (D81)

- **Live-status dictionaries.** The scene dictionary now uses `scenes.onAir`,
  `onAirNamed`, `onAirScene`, `notOnAir`, `showOnAir`, `showOnAirNamed`,
  `activeOnAirNamed` and `mapTileOnAir`, and the display dictionary adds
  `display.viewByGmHint`; the old `scenes.onTv*`, `notOnTv`, `onScreen`,
  `showOnScreen`, `activateNamed`, `activeNamed`, `showNamed` and
  `mapTileOnTv` keys are removed. Both locales have 2 108 keys (hashes
  updated).
- **No data or API change.** Scene schema v9, API 1.14.0, portable 5.7 and
  `data:upgrade` target 9 are unchanged: the frame is computed on the client
  and never stored, the allowlist and payload are untouched, and the auto-fit
  is presentation only.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [display.md](docs/system/display.md), [parties.md](docs/system/parties.md),
  [parties.md](docs/parties.md), [testing.md](docs/testing.md),
  [development.md](docs/development.md),
  [ADR 0009](docs/adr/0009-scene-system.md) (amendment 22),
  [ADR 0013](docs/adr/0013-data-baseline.md) (baseline unchanged),
  [decisions.md](docs/decisions.md) (D81) and the README describe the new
  behaviour; the visual baselines are re-shot in the SCENE_TV stage.

### Fixed (D82)

- **The toast close button has an accessible name.** The button that closes a
  toast is icon-only, so a screen reader had no name for it and axe reported
  `button-name` while a toast was visible. It now uses the existing localized
  `common.close` («Закрыть»/“Close”) as its default `aria-label`, the `X` icon
  is hidden from assistive technology, and a caller can override the label.
  The look is unchanged and no new keys were added; `ToastClose` now requires
  `LanguageProvider`, like dialogs and sheets. Both locales are covered by a
  jsdom test that renders the real `Toaster` and runs the real axe
  `button-name` rule.
- **A retry after a partial door-link failure finishes the pair.** When the
  second save of a **Link doors** pair failed, the first transition stayed and
  the next run skipped the pair as already linked, leaving a one-way
  transition. Now, if the saved forward transition is an unlabelled automatic
  one at the planned door point and the reverse side is missing, the next run
  adds only the reverse transition and leaves the saved one untouched. A
  labelled manual transition, or one placed elsewhere or aiming at another
  scene, is still treated as already linked and is never changed; a pair with
  both sides is skipped and a repeat creates nothing. An unlabelled manual
  transition placed exactly at the door point cannot be told apart from an
  automatic one and is completed — the known limitation.
- **The `locations-overview` auto-layout/drag flake is gone.** Both races were
  in the test, not in the app: auto-layout is shown optimistically while the
  save is still in flight, and the X/Y fields show the draft while the tile is
  still in the old cell. The test now waits for the saved placements and for
  the tile's actual position before a drag; assertions, timeouts and retries
  did not change. Under load the scenario passed 20/20 with 20 CPU hogs, 25/25
  with `--repeat-each=5`, and a temporary 500 ms save delay passed 2/2 (it
  failed before the fix).
- **`next dev --turbopack` no longer prints Edge Runtime warnings for
  instrumentation.** Turbopack compiled `src/instrumentation.ts` for Edge as
  well and pulled the Node-only graph (`node:fs`/`node:path`,
  `BroadcastChannel`, `process.*`) into the Edge build even though
  `register()` returned early outside Node.js: a clean dev start printed 70
  unique warnings (140 with repeats). The Node-only startup (preflight,
  maintenance, mail worker, memory watchdog, daily sweep) now lives in
  `src/instrumentation-node.ts`, imported only in the Node branch, so the same
  dev run prints none; the dev server starts, `/api/health` and `/` answer 200,
  the startup logs are unchanged and a clean production build after the split
  succeeds.

### Changed (D82)

- **Door-link dialog and notifications.** A pair that will get only its
  reverse side is marked in the dialog with a **finish the reverse side** badge
  (RU «доделать обратную сторону»); the confirmation text explains completion,
  the success toast reports how many reverse sides were finished and the
  failure toast reports how many transitions were saved as soon as at least
  one save succeeded. Two scene-dictionary keys were added
  (`scenes.doorLinkComplete`, `scenes.doorLinksDoneComplete`) and
  `scenes.doorLinksDesc` was reworded; both locales have **2 110** keys (hashes
  updated).
- **Texture fixture cleanup and budgets.** The dead `texturePatterns` `prefix`
  option is removed (`surface-texture.ts` 687/800; the defs component builds
  the pattern ids), `-tex-wall` is absent from the arena fixture (its walls are
  open lines), and the `wallHatchPattern` definition that every flat map
  declares is documented as a harmless def, not dead code (closed flat walls
  are filled with it). The texture test stays at 398/400; the 804-line support
  fixture is outside the app budget because `systems:check` covers `src/`
  only.
- **No data or API change.** Scene schema v9, API 1.14.0, portable 5.7 and
  `data:upgrade` target 9 are unchanged: door-link completion adds an ordinary
  `portals` entry through the existing PATCH, the toast label and dialog texts
  are DOM/i18n only, the flake fix touches one visual test and the
  instrumentation split moves Node-only code between two source modules.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [parties.md](docs/system/parties.md), [parties.md](docs/parties.md),
  [testing.md](docs/testing.md), [development.md](docs/development.md),
  [deployment.md](docs/deployment.md),
  [ADR 0009](docs/adr/0009-scene-system.md) (amendment 23),
  [ADR 0013](docs/adr/0013-data-baseline.md) (baseline unchanged),
  [decisions.md](docs/decisions.md) (D82) and the README describe the new
  behaviour; the door-links dialog baseline is re-shot in the SCENE_TAILS
  stage.

### Added (D83)

- **Dense maps render lighter without changing their data.** Diorama ellipses,
  arcs and curves now pick their sample count from the screen size and a
  0.35 px silhouette tolerance instead of fixed 48/32/8 steps. On a stress
  scene of 240 shapes the rendered markup drops from 73 625 to 36 373 nodes
  (−50.6%), the byte size from 8.6 MB to 4.2 MB (−50.6%) and the walls from
  18 394 to 9 096 (−50.5%); the arena stays at 356 nodes and the flat map is
  unchanged. The outline stays within 0.35 px of the exact curve, and a
  scene-wide budget caps wall-ellipse extrusion on very dense wall scenes.
  Arcs, paths and CSG keep their exact data — only the render-time samples
  change.
- **Long scene labels no longer overlap or disappear.** Labels on the flat
  map and in the diorama wrap to two lines (three for free labels), shrink in
  the diorama down to a readable 0.6× / 9 px floor and keep the flat font size,
  then truncate with «…». The full text is always available in the accessible
  name, the tooltip (when wrapped or truncated) and the inspector; focused
  tokens and tokens come first, then zones and labels, then walls and doors;
  labels shift vertically and then in 2D with leader lines, and a label that
  still does not fit stays on its anchor and is counted as unplaced rather
  than hidden. This closes the R-14 debt.
- **Edit polygon, line, path and arc vertices directly.** Selecting a single
  polygon, polyline, path or arc shows handles on the map: drag vertices,
  anchors and Bézier control points (with guides) or the arc centre, radii
  and endpoints; double-click an edge or use the context menu to add a
  vertex/anchor; Delete removes one where the minimum vertex count allows;
  arrow keys nudge (Shift — a larger step) and Escape cancels. `largeArc` and
  `sweep` can be switched for arc segments of a path. Polygon/line vertices
  snap to the 0.5 grid; paths and arcs stay off-grid. Handles follow rotated,
  scaled and skewed objects and the pointer is mapped back correctly; one
  gesture is one undo step, a drag that changes nothing adds no step, and an
  operation stays inside the canvas, the path limits and the 600-point budget.
  CSG results can be edited the same way (undo works on snapshots).
- **A Layers tab in the scene editor.** A flat list of the map’s objects in
  z-order (top first), with a flat group shown as one collapsible block and
  tokens in their own section. Selecting a row selects it on the canvas and
  vice versa (Ctrl/Cmd-click toggles one item, Shift-click selects a range);
  `+`/`−`, Alt+arrows, Alt+Shift+arrows and the buttons move objects ±1, to
  the front or to the back, with a group moved as a block and its internal
  order kept. The panel also offers copy and paste and stays within the
  existing 300 primitives + 64 tokens limits.
- **Export the current scene view as SVG or PNG.** The scene panel has
  **Export scene**: choose Flat map, Skew 30° or Diorama, SVG or PNG, and for
  PNG 1× or 2× and the scene background or a transparent one. The file is
  built from the same rendered SVG the editor shows, so background, grid,
  textures, labels, HP and token stacking match the screen; hidden GM tokens
  and their labels are never included, HP appears only where `showHp` is on,
  and selection frames, ghosts, the focus aura and other editor-only marks are
  removed. SVG is a standalone XML document with a title, `role="img"` and
  system fonts; PNG is rasterized in the browser up to 4096 px per side and
  16 MP. The file is saved locally — nothing is sent to the server — and
  download/abort failures show a clear message. Only the current view is
  exported (no portals, initiative or other scenes).
- **Scene templates: five built-in presets and your own saved templates.**
  When creating a scene you can start from Empty, Room, Corridor, Arena or
  Camp/tavern; a template brings its grid, background, texture, shapes and
  tokens (never portals, initiative or sheet links) and gets fresh ids. A
  scene in a location also takes the location’s cell unit/size and background,
  and a preset whose grid does not fit the canvas is disabled. **Save as
  template** stores the current scene in this browser on this device (up to
  20 per table, with a name and optional description); these templates can be
  reused when creating scenes on the same device and deleted from the picker.
- **Copy/paste between scenes and tables, and duplicate a scene.** Copy the
  selected objects (shapes, groups and tokens) with Ctrl/Cmd+C and paste with
  Ctrl/Cmd+V or the Layers panel buttons; the clipboard is ordinary JSON, so
  it also works through the system clipboard. Pasted copies get new ids,
  groups are rebuilt, coordinates are shifted and clamped into the target
  grid, and limits 300 primitives / 64 tokens / 600 points are checked before
  anything is inserted. When the source table is not the same or a PC sheet
  would be duplicated, `memberId`/`characterId` links are stripped and a toast
  says how many. **Duplicate scene** creates a hidden copy named `… (copy)` in
  the same location or chapter with remapped groups and initiative; portals
  are not copied and sheet links are kept (a conflicting linked PC loses the
  link).

### Changed (D83)

- **Scene dictionaries and the 800-line budget.** The new keys for layers,
  export, templates, duplication and the clipboard (`scenes-g5`) are split
  into `scenes-g5.en.ts` and `scenes-g5.ru.ts` so the scene domain file stays
  under 800 lines; both locales have **2 211** keys (662 `scenes.*`, 83 of
  them in the new split) and the hashes are updated. The scene dictionary
  gains the vertex hints, handle names, add/delete and arc-flag labels.
- **No schema, API or portable change.** Scene schema v9, API 1.14.0, portable
  5.7, `data:upgrade` target 9 and the display/player allowlists are unchanged.
  Layers are array order, vertex editing changes only existing fields, and
  export, templates, duplication and copy/paste are client-side over the
  existing scene API. The R-11 `width` for rect/ellipse/polygon/closed arc
  remains a later v11 change; R-14 is closed, R-16 stays closed for viewing
  surfaces, and the track no longer includes G1 (nested groups) or G6
  (conditions/auras/token shapes/backgrounds/roles).
- **Test layout and budgets.** `test:layout` gets a ratchet exception for the
  parked `visual-ai-review.test.ts` (542 lines, may only shrink) because the
  Image AI screenshot review is disabled by owner decision; the scene canvas
  and editor files stay within their ceilings (`scene-canvas.tsx` 839/911,
  `ops/edit.ts` 1156/1176, `scene-editor.tsx` 716, `use-scene-editor.ts` 736),
  and the new modules stay under 800 lines (`label-layout.ts` 790/800,
  `templates.ts` 767/800, `scene-layers-panel.tsx` 582/800). The dead-code
  gate is green at 3 906 exports (used 2 973, dead 4 — allowlisted
  `plugin-api`, export-only 704, test-only 225/225): the three dead D83
  exports (`SceneSceneActions`, `SceneLayersController`, `arcStepsForProfile`)
  were removed, `arcStepsForSweep` became test-only, and `TEST_ONLY_MAX` was
  raised 178→225 for 48 public-API test sims (lowering the cap is tracked
  debt). `dedupe:check` is 118/2 199, `eol:check` covers 2 505 tracked files,
  `knip --include unlisted` exits 0. The 16 new visual baselines and 41
  re-shot existing PNGs bring the tracked visual set to 304 host + 196 plugin
  baselines.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [display.md](docs/system/display.md), [parties.md](docs/system/parties.md),
  [parties.md](docs/parties.md), [testing.md](docs/testing.md),
  [development.md](docs/development.md), [data-storage.md](docs/data-storage.md),
  [deployment.md](docs/deployment.md),
  [ADR 0009](docs/adr/0009-scene-system.md) (amendment 24),
  [ADR 0013](docs/adr/0013-data-baseline.md) (baseline unchanged),
  [decisions.md](docs/decisions.md) (D83) and the README describe the new
  behaviour; the new visual specs and the re-shot baselines are in the
  SCENE_ADVANCED visual stage.

### Fixed (D83)

- **Long names on small grids and in the diorama no longer collide or get
  cut silently.** 80-character names on a 4×4 or 4×6 grid and dense 16×12
  scenes now wrap, shrink (diorama only) or truncate with «…», keep the full
  text in `aria-label`/`<title>` and the inspector, and never hide a label;
  the viewBox is computed from the wrapped text box rather than only the
  estimated single-line width.
- **`npm run test:layout` no longer fails on the parked AI screenshot
  review.** The already committed `tests/unit/visual-ai-review.test.ts`
  (542 lines, over the 400-line limit) is listed as a ratchet exception that
  may only shrink, with the reason that the VLM screenshot review is disabled
  by owner decision; the layout check now passes 705 files with the limit
  enforced everywhere else.

### Added (D84)

- **Group tokens and move them as one formation.** In the scene editor you can
  group tokens into a flat, homogeneous group: a plain click on a single token
  selects its group; Ctrl/Cmd or Alt picks only that token; Shift toggles the
  group (Ctrl/Cmd+Shift — that token). In a stack, a plain click cycles single
  tokens, Alt+click steps to the next token alone (from the second when none of
  the stack is selected), Ctrl/Cmd+click picks the top token without cycling,
  and Shift+click toggles the top token's group (Ctrl/Cmd+Shift — only that
  token). A selected group or multi-selection is not narrowed by a click; a
  marquee over tokens expands to whole groups, and a stack or partial group can
  be selected via **Select group** in the context menu (right-click/`⋯`) or the
  inspector/token-panel group actions; the second toolbar row shows the group
  size or the mixed-selection hint. Group/Ungroup and Ctrl+G / Ctrl+Shift+G
  work for tokens, and the inspector/token panel shows “Group (N)” and the
  group actions. Dragging a selected group or pressing the arrow keys moves
  every member by one shared clamp (a formation stops at the map edge instead
  of squashing; a shift that cannot move everyone does nothing), while a single
  selected token moves alone; one gesture/step is one undo. A mixed selection
  of shapes and tokens disables Group/Ungroup and shows the hint (Ctrl+G /
  Ctrl+Shift+G show it as a toast without changes), and token groups have no
  resize/rotate handles — only the move. HP, initiative, `visible`/`showHp`,
  manual vitals, sheet links and PC-sheet uniqueness stay per token, so
  grouping never hides a token or changes its HP; the GM run screen shows the
  group label but keeps those per token and is read-only for grouping. Deleting
  a token prunes a one-member group and its initiative row; duplicate, paste
  and scene duplicate give a copied group a new id (a copied singleton loses
  the group); templates strip token groups.
- **Scene v10, portable 5.8, API 1.15.0, OpenAPI v10, `data:upgrade` target 10.** A token may carry an optional `groupId` (`grp_` + 10 Crockford, the
  same id space as a primitive group); groups are flat and homogeneous — there
  is no `groups[]` registry or nesting, and the same `groupId` may not appear
  on both primitives and tokens (`400 invalid_payload`; an invalid token group
  id is `400` `token.groupId is invalid`). Strict PATCH accepts v10 only (an
  explicit `v: 9` answers `400`). The reader upgrades a v9 scene to v10 by the
  identity step (`upgradeSceneV9`; a v9 record carrying `token.groupId` is
  rejected) and chains v8/v7/v6/v5 to v10. `data:upgrade` targets 10: 9→10 is
  identity (`rev+1`, fresh `updatedAt`, `.bak`), 8→10 adds `texture: 'off'` and
  keeps the matrix, 7→10 adds no matrix, older versions chain; v10 is a no-op
  validated for `texture`, matrix/world bounds, portals and homogeneous groups;
  v11+ is a newer-version error; the report gains a `tokenGroups` count.
  Portable 5.8 writes v10 and keeps token `groupId`; import accepts 5.0–5.8
  (5.7→v10 identity, 5.6→v10 with `texture: 'off'`, older chains), rejects a
  5.0–5.7 file carrying a token `groupId` and a 5.8 file without `texture` as
  `invalid_table`, and reports an invalid or mixed group as
  `scene_restore_failed`. OpenAPI 1.15.0 exposes `SceneGroupId`,
  `SceneToken.groupId`, `v: 10` and `v: 9` → `400`, and 5.8/v10 in the transfer
  descriptions; the export manifest lists the optional 5.8 token `groupId`.
- **TV and players are unchanged.** A token `groupId` never enters the
  display/player payload, the player allowlist or the render model (the token
  mapping is field-by-field); renderers and occlusion never read it. Hidden
  tokens are still filtered individually and hidden-token initiative is not
  leaked, so a grouped scene looks exactly the same on the TV and in the
  player viewer as before.
- **Draft restore follows the bump.** Unsaved scene drafts from v5–v9 are
  upgraded to v10 (`upgradeSceneV5..V9`; v9 through `upgradeSceneV9`, strict
  v10, `token.groupId` in a v9 draft rejected as corrupt) and v11+ drafts are
  refused as future. The draft tests were split for the 400-line test-layout
  limit (`scene-draft-storage` 7, `scene-draft-restore` 28,
  `scene-draft-upgrade` 45, `scene-editor-controller-drafts` 18 — 98
  passed), with support `scene-draft-fixtures.ts`/`scene-draft-editor.ts`.

### Changed (D84)

- **The data baseline moves to scene 10 / party 4 / export 5.8 / API 1.15.0 /
  `data:upgrade` target 10.** D84 is the first SCENE_ADVANCED change that moves
  the baseline (D77–D83 kept scene 9 / portable 5.7; D85 moves it again to
  scene 11 / 5.9). An operator upgrades a
  scene 9 data directory with one offline run (`npm run data:upgrade --
--dry-run`, then `--apply`; archive: `node ops/data-upgrade.mjs`): the 9→10
  step is identity plus `rev+1`, a fresh `updatedAt` and a `.bak`; party 4,
  the profile and the sheets do not move. A pre-D84 build refuses v10 files at
  preflight and cannot restore a 5.8 export, so rollback needs the pre-upgrade
  backup. The startup preflight demands scene 10 from the constants.
- **Token-group UI, i18n and visual baselines.** The editor adds the new
  `scenes.selectGroup`, `groupActions`, `tokenGroupLabel` («Group ({count})» /
  «Группа ({count})»), `tokenGroupHint`, `tokenGroupAria` and `groupMixedHint`
  keys and rewords `scenes.runCanvasHint`; both dictionaries are **2 217** keys
  (EN `4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`, RU
  `70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`), with
  `scenes.*` = 585 (579 + 6) and `scenes-g5` = 83. The visual suite adds
  `scene-token-groups.spec.ts` (desktop 4: selected/single/menu/mixed) and
  `scene-token-groups.tablet.spec.ts` (1) with `scene-token-groups-helpers.ts`
  and a temporary “Token groups workshop” table; the new host baselines are
  `scene-token-groups-{selected,single,menu,mixed}-desktop-en.png` and
  `scene-token-groups-tablet-en.png`. 8 existing frames are re-shot: GM-RUN
  desktop 3 + tablet 2, occlusion GM-RUN, editor multiselect (mixed hint and
  disabled group actions) and `/docs` map; editor frames with primitive groups
  and the TV/player baselines are unchanged. The tracked set is **309 host +
  196 plugin = 505 PNGs**; full visual 760 tests → 756 passed / 4 skipped
  (8.8m).
- **Budgets and tests.** `ops/token-group.ts` (145), `ops/group-membership.ts`
  (125), `ops/selection.ts` (379), `model/index.ts` (418),
  `validation/parse.ts` (761), `validation/upgrade.ts` (283),
  `openapi/scene.ts` (774), `scene-token-group-selection.ts` (140),
  `scene-draft-upgrade.ts` (193) and `scripts/data-upgrade.mjs` (5 754) stay in
  budget; `ops/edit.ts` is 1 166/1 176 and `scene-canvas.tsx` 843/911
  (`scene-toolbar.tsx` 779, `properties-panel.tsx` 793,
  `scene-context-menu-model.ts` 751). Nineteen new host unit files — ten core
  (seven scene-kernel token-group/v10 suites, `data-upgrade-scenes-v10`,
  `api/parties-scenes-token-groups`, `api/import-scenes-v58`) and nine UI
  (`scene-token-group-selection`, `-press`, `-panel`,
  `scene-editor-canvas-token-groups`, `-menu`,
  `scene-editor-controller-token-groups`, `scene-toolbar-token-groups`,
  `scene-token-groups-gm-run`, `scene-draft-restore`) — plus six support files,
  `transfer-portable-v58`, `openapi-scene-v10{,-matrix}` and updated
  fixtures/suites cover the feature; the host set is **724 files** (282 under
  `tests/unit/scene/`) and the full unit set **832 files**. The core focused
  batches pass 82 files / 690 tests and data-upgrade 31 files + data-baseline
  321 tests; the seven core scene token-group files pass 58 tests and the four
  draft suites pass 98. `dedupe:check` is 117/2 137, `test:layout` passes 724
  files (draft tests split for the 400-line limit), `eol:check` covers 2 538
  tracked files, and the UI stage wired the four token-group ops exports
  (`groupTokens`, `ungroupTokens`, `resolveTokenGroupSelection`,
  `expandSelectionToTokenGroups`) into the runtime, so `deadcode:check` is
  green at **3 923** exports (used 2 990, dead 4, export-only 704, test-only
  **225/225**; `TEST_ONLY_MAX` stays 225). Final verify: exit 0
  (`verify-20261219T040508.log`, build `4e0839e-mxtwbu2b`, smoke 100/100; unit
  830 passed / 2 skipped of 832, 7 210 tests passed / 2 skipped; eslint 0
  errors / 217 warnings).
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [display.md](docs/system/display.md), [parties.md](docs/system/parties.md),
  [parties.md](docs/parties.md), [transfer.md](docs/system/transfer.md),
  [api.md](docs/api.md), [export-format.md](docs/export-format.md),
  [data-storage.md](docs/data-storage.md), [deployment.md](docs/deployment.md),
  [testing.md](docs/testing.md), [development.md](docs/development.md),
  [ADR 0009](docs/adr/0009-scene-system.md) (amendment 25),
  [ADR 0013](docs/adr/0013-data-baseline.md) (scene 10 / export 5.8),
  [decisions.md](docs/decisions.md) (D84) and the README describe the new
  baseline, token groups and payload boundary. G1 (nested groups) stays
  removed; R-11 `width` for rect/ellipse/polygon/closed arc remains a v11
  item.

### Added (D85)

- **Stroke width for every shape, not just lines and arcs.** In the scene
  editor a single selected shape can now set its thickness (`width`, 0.1–2
  cells, step 0.05) for `rect`, `ellipse`, `polygon` and closed `arc` as well
  as for `polyline`, open `arc` and `path`; a label never has one. The
  Properties tab shows **Stroke width** only where the stroke is visible —
  wall/door shapes, `hazard`/dash contours and open contours — and displays
  the effective value (explicit width, else 0.24, else 0.2 for a door without
  one). A plain closed fill hides the field but keeps any stored value, so
  switching the role or dash back brings it back; a group selection hides the
  field; in read-only mode it is disabled. The same width sets the flat stroke
  and the diorama wall-prism thickness (a matrix never scales it), and the
  default widths keep the existing TV, player and GM-RUN look. The width
  survives rotation/resize/skew, vertex editing, duplicate, copy/paste,
  templates, scene duplicate and the knife; a Boolean result does not inherit
  it. No new UI text was needed: the field reuses the existing
  `scenes.strokeWidth` key, so both dictionaries stay at 2 217 keys.
- **Scene v11, portable 5.9, API 1.16.0, OpenAPI v11, `data:upgrade` target 11.** `width` is accepted on every shape in strict v11 (finite 0.1–2; an
  out-of-range or wrong-type value answers `400 invalid_payload`), while
  strict v10 and older records, and the lazy upgrades v5–v10, reject it on
  `rect`/`ellipse`/`polygon`/closed `arc` because the field did not exist
  there. The reader upgrades a v10 scene to v11 by the identity step
  (`upgradeSceneV10`; a v10 record with `width` on a new shape is rejected) and
  chains v9–v5 to v11; v12+ is refused. `data:upgrade` targets 11: 10→11 is
  identity (`rev+1`, fresh `updatedAt`, `.bak`), 9→11, 8→11, 7→11, 6→11 and
  5/4/1–3 chain; v11 is a no-op validated for `texture`, matrix/world bounds,
  portals, homogeneous groups and `width` 0.1–2; v12+ is a newer-version error;
  the report gains a `strokeWidths` count. Portable 5.9 writes v11 with
  `width` as written and accepts 5.0–5.9 on import (5.8 → v11 through
  `upgradeSceneV10` with its groups, matrix and texture; 5.7 → v11 identity;
  5.6 → v11 with `texture: 'off'`; older chains); a `width` on
  `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file, a token `groupId`
  in a 5.0–5.7 file, a 5.7/5.8/5.9 scene without `texture` and a 5.9 scene
  with an invalid `width` are `invalid_table`; `5.10+`/`6.0`/`4.1` are
  `unsupported_version`. OpenAPI 1.16.0 exposes `width` on every shape, `v: 11`
  (PATCH `v: 10` → `400`) and 5.9/v11 in the transfer descriptions; built-in
  templates materialize strict v11. A D84 debt is closed by test: an invalid
  or mixed token `groupId` in a portable 5.8 file now reaches the strict PATCH
  and reports `scene_restore_failed` instead of being lost silently.
- **TV and players are unchanged at default widths.** `width` is an ordinary
  primitive field, so the payload and render model are not extended; the flat
  stroke and the diorama prism read the same value (`wallWidthCells`), the
  visibility rule is `surfaceStyle(primitive).strokeWidth !== undefined`, and
  a plain closed fill stores the value without changing the picture. The
  default 0.24 (doors 0.2) keeps the previous TV/player output and baselines.
- **Draft restore follows the bump.** Unsaved scene drafts from v5–v10 are
  upgraded to v11 (`upgradeSceneV5..V10`; v10 through `upgradeSceneV10`, strict
  v11, a v10 draft with `width` on new shapes rejected as corrupt) and v12+
  drafts are refused as future.

### Changed (D85)

- **The data baseline moves to scene 11 / party 4 / export 5.9 / API 1.16.0 /
  `data:upgrade` target 11.** D85 is the second and last SCENE_ADVANCED change
  that moves the baseline (D77–D83 kept scene 9 / portable 5.7; D84 moved to
  scene 10 / portable 5.8) and closes the track (G7): R-11 is closed and G1/G6
  stay removed. An operator upgrades a scene 10 data directory with one
  offline run (`npm run data:upgrade -- --dry-run`, then `--apply`; archive:
  `node ops/data-upgrade.mjs`): the 10→11 step is identity plus `rev+1`, a
  fresh `updatedAt` and a `.bak`; party 4, the profile and the sheets do not
  move. A pre-D85 build refuses v11 files at preflight and cannot restore a 5.9
  export, so rollback needs the pre-upgrade backup. The startup preflight
  demands scene 11 from the constants.
- **UI, i18n and visual baselines.** The editor shows the existing
  `scenes.strokeWidth` field for a single selected shape where the stroke is
  visible (wall/door/hazard/dash shapes and open contours; plain fills and
  labels never) and writes through `updatePolylineWidth`; hiding the field
  keeps the stored value. No i18n key is added or reworded: both dictionaries
  stay at **2 217** keys (`scenes.*` 585, `scenes-g5` 83; EN `4a8926a1…`, RU
  `70b357be…`). The visual suite adds `scene-stroke-width.spec.ts` (desktop 1:
  TV diorama prism and flat `stroke-width` 48 vs 9.6 at `width` 1.2 vs 0.24,
  and the editor field 1.2/0.24 plus the 1.2→0.6 edit through PATCH/Save) with
  the shared `scene-scratch-helpers.ts` and a temporary `Stroke widths` scratch
  table; the new host baselines are
  `scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png`
  (3), and 4 existing frames are re-shot: `scene-vertex-polygon-desktop-en.png`,
  `scene-vertex-polygon-menu-desktop-en.png` (a polygon wall with `role: hazard`
  now shows the thickness field), `scene-csg-result-desktop-en.png` (the CSG
  result also has `role: hazard`, so the field appears there too) and
  `docs-en.png` (D85 docs map). TV/player/GM-RUN and the other fixtures are
  unchanged; the suite lists 761 tests in 113 files and 312 host (desktop 184,
  mobile 80, tablet 48) + 196 plugin = 508 PNGs. Full visual: 761 → 757 passed
  / 4 skipped (8.9m). Final gates: `verify` exit 0
  (`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke 100/100; unit
  837 passed / 2 skipped of 839, 7 303 tests passed / 2 skipped; eslint 0
  errors / 217 warnings); deadcode 3 926 (test-only 225/225); dedupe 117/2 135;
  eol 2 552; host PNG 312 / 508 total.
- **Budgets and tests.** `ops/stroke-width.ts` (55), `fields.tsx` (286),
  `properties-panel.tsx` (781), `model/index.ts` (427),
  `validation/parse.ts` (781), `validation/upgrade.ts` (347),
  `openapi/scene.ts` (776), `surface-style.ts` (327),
  `scene-draft-upgrade.ts` (200) and `scripts/data-upgrade.mjs` (5 877) stay
  in budget; `ops/edit.ts` shrank to 1 145/1 176, `knife-curves.ts` is
  800/800, `diorama-world.ts` 566/800 and `scene-canvas.tsx` 843/911. Seven
  new host unit files — five core (`scene-v11-width`, `scene-v11-width-ops`,
  `scene-v11-migration`, `data-upgrade-scenes-v11`, `api/import-scenes-v59`)
  and two UI (`scene-stroke-width-panel` 343, `scene-stroke-width-fixture` 129) — with support `scene-v11-width`, `scene-stroke-width`,
  `scene-stroke-width-fixtures` and `portable-v59-fixtures`;
  `transfer-portable-v59` and `openapi-scene-v11{,-matrix}` replace the
  v58/v10 names. The host set is **731 files** (286 under
  `tests/unit/scene/`) and the full unit set **839 files**; the profile
  batches pass 42 files / 452 tests (core), 32 / 335 (data-upgrade) and
  14/177, 36/311, 12/98 (UI). `dedupe:check` is 117/2 135, `test:layout`
  passes 731 files, `eol:check` covers 2 552 tracked files (PNG are not
  counted),
  `knip --include unlisted` exits 0 and `systems:check` is 0; no new test-only
  exports were added, so `deadcode:check` is green at **3 926** exports (used
  2 993, dead 4, export-only 704, test-only **225/225**; `TEST_ONLY_MAX` stays
  225). `tsc` is 0 and eslint reports 0 errors.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [display.md](docs/system/display.md), [parties.md](docs/system/parties.md),
  [parties.md](docs/parties.md), [transfer.md](docs/system/transfer.md),
  [api.md](docs/api.md), [export-format.md](docs/export-format.md),
  [data-storage.md](docs/data-storage.md), [deployment.md](docs/deployment.md),
  [testing.md](docs/testing.md), [development.md](docs/development.md),
  [ADR 0009](docs/adr/0009-scene-system.md) (amendment 26),
  [ADR 0013](docs/adr/0013-data-baseline.md) (scene 11 / export 5.9),
  [decisions.md](docs/decisions.md) (D85) and the README describe the new
  baseline, per-shape thickness and the unchanged TV/player boundary. R-11 is
  closed and D85 closes SCENE_ADVANCED (G7).

### Added (D76)

- **Surface textures: Off, Soft and Strong.** Every scene has a surface texture
  mode. **Off** keeps the map exactly as before; **Soft** adds restrained
  procedural patterns; **Strong** is richer. The author picks it in the scene
  properties; the choice is saved with the scene and shows the same in the
  editor, gallery preview, player viewer, GM run screen and on the TV. New
  scenes and migrated or imported old scenes get Off, so old maps do not change
  on their own.
- **Procedural patterns for every surface.** SVG patterns anchored to the grid
  (1 m, 5 ft and 2 m cells and any map size look the same): stone or paper base
  grain, floor slabs, water waves, hazard hatch, decor boards, a stone hatch on
  closed walls in flat/skew, and isometric wall tops with skewed wall sides in
  the diorama. Door lines, open walls, labels, tokens, HP/turn rings, portals
  and the D68/D69 cutaway, ghost and focus aura are not textured. Rotated,
  scaled and skewed shapes fill their world path with the pattern in map
  coordinates — the surface does not rotate with the figure. No rasters,
  filters or randomness: the same scene draws the same SVG on every run.
- **Scene v9, portable 5.7, API 1.14.0, target 9.** `texture`
  (`off | soft | strong`) is part of the scene schema and of the display and
  player payload (and its `ETag`), without widening the allowlist. Strict PATCH
  accepts v9 only (a `v: 8` body answers `400`); `data:upgrade` converts
  v8 → v9 with `texture: 'off'`, v9 is a no-op, and older chains reach v9.
  Portable format 5.7 writes v9 with `texture`; import accepts 5.0–5.7, gives
  old files `off`, and rejects a 5.7 scene without `texture` as
  `invalid_table`. OpenAPI 1.14.0 exposes `SceneTexture` in the scene, display
  and player schemas.
- **Textures in fixtures and visuals.** A new `Texture showcase` fixture (16×12,
  1 m cells, paper, all roles, closed/open walls, arcs, cubic paths with holes,
  matrix shapes and a group, tokens with manual HP, a hidden enemy, initiative
  and a portal) and a `scene-texture` visual scenario on desktop, mobile and
  tablet. The five demo scenes and the arena/occlusion fixtures use Soft; the
  **Bridge over the canyon** island is now a hexagonal opening in the river with
  a floor ellipse under the boulder (`24 shapes · 6 tokens`) instead of a square
  hole.

### Fixed (D76)

- **Choosing a texture now persists.** A texture change in the scene properties
  went through the editor save body, which did not include `texture`; the
  selector could show the new mode and then revert after a reload because the
  PATCH never carried it. The save body now includes `texture` for Off, Soft and
  Strong, so the choice survives Save, autosave and reload.
- **No more square hole around the Bridge island.** The River fixture used a
  2×2 rectangular hole, so water and the island met with a square gap; the
  opening now follows the island contour (a six-point hole on the 0.5 grid) and
  a floor ellipse under the boulder closes its edges.

### Changed (D76)

- **Texture selector in Scene properties.** The properties panel gains a
  **Surface texture** selector (Off/Soft/Strong) with a short hint. It is a
  scene property, so it stays available while a location locks the background
  and grid, and it is disabled only in read-only. The five new labels and the
  hint exist in both English and Russian.
- **Documentation and contracts.** [scene.md](docs/system/scene.md),
  [display.md](docs/system/display.md),
  [transfer.md](docs/system/transfer.md), [data-storage.md](docs/data-storage.md),
  [export-format.md](docs/export-format.md), [api.md](docs/api.md),
  [testing.md](docs/testing.md), [deployment.md](docs/deployment.md),
  [development.md](docs/development.md), [ADR 0009](docs/adr/0009-scene-system.md)
  (amendment 17), [ADR 0013](docs/adr/0013-data-baseline.md), [decisions.md](docs/decisions.md)
  (D76) and the README describe scene v9, textures, portable 5.7 and target 9.
  Textures add no new UI tokens or components, and the location overview stays
  untextured.

### Added (D74a)

- **Scene v7 geometry.** A new `arc` primitive (ellipse arc in degrees, open or
  closed with a chord) and a new `path` shape made of contours of line `L`,
  cubic `C` and elliptic arc `A` segments with `fillRule: 'evenodd'` (holes and
  several parts live in one path). Both are exact geometry: coordinates, angles
  and control points are no longer snapped to the 0.5 grid; the 0.5 grid stays
  for rect/ellipse/polygon/polyline, tokens, portals and labels. Limits: 256
  segments and 32 contours per path; the 600-point scene budget counts anchors
  plus two per arc segment (cubic control points do not count).
- **Exact knife and Window.** Split cuts a filled circle or ellipse into two
  closed arcs (no more wavy polygonal halves), a round wall into two open arcs,
  and arcs, cubic paths and v7 paths keep their arc/cubic segments with exact
  endpoints and preserved holes/parts; old rect/polygon shapes behave as
  before. Window cuts an opening of 1/2/3 cells on walls (exact arc angle or
  arc length along cubics) and now also works on fills: it subtracts a strip of
  the opening width along the drag, so a floor/water shape can be split into
  parts or get a slot hole (straight shapes via polygon clipping, curved L/A
  shapes with strict arcs, cubic fills temporarily as a polygon path). A
  geometric failure cancels the whole operation with a clear toast and leaves
  the scene unchanged.
- **Curve editor and rendering.** The Curve tool writes v7 paths (same smooth
  shape), flat/skew and diorama render arcs and cubic paths, bounds/hit-test/
  move/duplicate/clamp understand them, and Boolean Merge/Subtract accept the
  new shapes (temporarily through adaptive flattening; result is an exact
  off-grid path of line segments until the exact CSG lands).
- **Migration and contracts.** `data:upgrade` target 7 converts v1–v6 scenes
  (v6 paths become cubic contours with the same Catmull-Rom shape);
  `data:upgrade` v7 is a no-op and v8+ is refused. Reading is lazy (v6/v5 are
  upgraded on read); strict PATCH accepts v7 only. Portable format 5.5 writes
  v7 and imports 5.0–5.5 (5.4/v6 and 5.0–5.3 are upgraded; arc/v7 paths are
  never snapped); API 1.12.0 and OpenAPI describe v7.

### Changed (D74a)

- OpenAPI: `SceneView.v` and PATCH `v` are 7; the arc and multi-contour path
  schemas live in `src/lib/openapi/scene-curves.ts`.
- `data:upgrade` and preflight expect scenes at version 7; export format 5.5.
- Diorama cubic walls follow the curve with adaptive sampling (more wall
  faces than before); closed arc/path walls keep their wall thickness.
- Boolean previews and the properties inspector show arcs/paths and their
  stroke width; the layer-tool inspector labels the new `arc` shape.

### Fixed (D74a)

- Cutting round shapes with the knife no longer produces the wavy "blob"
  edges caused by 0.5-grid snapping and Catmull-Rom interpolation.
- Window on a round wall produces a clean open arc with a gap instead of a
  block-like opening; Window no longer ignores non-wall fills.

### Changed (D74b)

- **Exact Merge/Subtract for straight, arc and cubic shapes (D74b).** Boolean
  no longer turns circles and ellipses into 32-gons or flattens `arc` and v7
  `path` operands: the result keeps arcs (`arc`/`A`), full ellipses
  (`ellipse`), cubics (`C`) and straight edges (a `polygon` on the 0.5 grid or
  a `path` with L/A/C contours), with holes and several parts, the label on the
  largest part and z-order by area. Adjacent pieces of one cubic cut by an
  intersection are merged back exactly when possible; loop starts stay
  canonical even when a single closed cubic loop is split for mapping; nothing
  is snapped or simplified. A result that exceeds the v7 limits (256 segments / 32 contours
  per `path`, the 600-point scene budget, 300 primitives) or fails strict
  validation is refused and leaves the scene unchanged. Merge and Subtract
  explain a failure with a reason-specific toast (invalid operands, an
  ambiguous touch/overlap, or the scene limits) and keep the scene and selection
  untouched; the preview uses the same exact engine, crops to the result and is
  computed once per change of the scene, selection or base. `path` operands
  with cubic segments no longer use the temporary flattening path.

### Added (D74c)

- **Rotate, scale and skew any shape or group.** A shape (`rect`, `ellipse`,
  `arc`, `path` with L/C/A contours, `polygon`, `polyline` or `label`) and a
  full group can now be rotated by any angle, scaled non-uniformly and skewed
  without converting the figure to a polyline or losing its kind. The editor
  shows an oriented frame with four corner handles and a rotate handle for a
  single shape, or a world frame for a full group; Shift snaps a rotation to
  15°; a group scales in world axes (Shift keeps it uniform); single shapes
  resize along their local axes. The Properties panel gains a **Transform**
  section (angle, scale X/Y, skew X, Apply, Reset) and the context menu gains
  **Reset transform** for a single shape; one gesture or Apply is one undo,
  Escape cancels, and an invalid or out-of-canvas result changes nothing.
  Tokens, their HP and labels, initiative and portals are never transformed,
  and the phone editor stays read-only.
- **Arcs and cubics stay exact under rotation, scaling, skew and reflection.**
  The transformation is stored as an affine `matrix` on the primitive; the
  authored local geometry stays in its 0.5 grid (or exact for `arc`/`path`),
  while arcs map to exact ellipses by SVD and cubics keep their control points.
  Stroke width, dash and the diorama wall height are not scaled; a `label`
  rotates and scales, zone labels stay horizontal, and diorama labels remain
  readable billboards.
- **Exact CSG and knife on transformed shapes.** Merge/Subtract and Split/Window
  now work on the visible world geometry of rotated, scaled, skewed and
  reflected operands. The result is a normal world shape with no matrix, keeps
  arcs and cubics (canonical `path A` axes, cubics by de Casteljau) and inherits
  style, `width`, group, label and dash as before; Window on a transformed
  fill, including a cubic path, is exact. A geometric failure cancels the whole
  operation with a toast and leaves the scene, the selection and undo
  untouched.
- **Scene v8 and the affine `matrix`.** Shapes and labels carry an optional
  `matrix` (`[a, b, c, d, e, f]`, SVG `matrix` order); an absent or explicit
  identity is omitted, values are rounded to 1e-6, and strict limits apply
  (`|det| ≥ 1e-6`, singular values 0.01–100, `|e|,|f| ≤ 10000`, reflection
  allowed). The world image of every transformed shape must stay inside the
  scene canvas (a label is checked by its anchor only). Strict PATCH accepts v8
  only: a v7 body answers `400 invalid_payload`; `matrix` on a token, portal or
  the scene is rejected.
- **Migration and portable 5.6.** `data:upgrade` targets scene 8: a v7 scene is
  validated and written as v8 without a matrix, v6/v5 and older data are
  chained to v8, and a v8 scene is a no-op that validates its matrix and world
  bounds; a v9+ scene is refused. Reading stays lazy (v7, v6 and v5 are
  upgraded on read). Portable format 5.6 writes v8 scenes and carries the
  matrix as written; import accepts 5.0–5.6, upgrades 5.5 (v7) to v8 without a
  matrix and 5.4/5.0–5.3 scenes to v8, and never snaps or clamps the local
  geometry of a primitive with an active matrix. API contract **1.13.0** and
  OpenAPI expose `SceneMatrix`, `matrix?` on every shape and label and `v: 8`.
- **Visual and test coverage.** A new `scene-transform` visual scenario
  (desktop, mobile and tablet: group and single-shape frames, numeric Apply,
  rotate/reset/resize, TV flat/skew/diorama, read-only viewer, tablet panel)
  with baselines under `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-transform*/`;
  unit suites cover the matrix algebra, world geometry, rendering, editor
  transforms, CSG and knife, plus an independent affine oracle and corpus.

### Changed (D74c)

- **Rendering follows the matrix.** Flat and skew views draw a transformed
  shape as a world path (`M`/`L`/`C`/`A`, no SVG transform on the element), so
  arcs stay arcs and stroke width, dash and wall height do not scale; identity
  shapes keep their previous elements and old scenes are pixel-identical. The
  diorama extrudes world wall contours and feeds the transformed faces to the
  D68/D69 visibility; labels use their world anchor, size and rotation.
- **Editor transforms.** The Select tool gains the oriented frame, corner and
  rotate handles and the numeric Transform section; the toolbar, hand presets,
  knife modes, marquee, context menu, long-press and focus/aura behaviour are
  unchanged. Groups remain flat: `groupId` does not change and ungrouping keeps
  the world positions.
- **Data and contract versions.** `data:upgrade` and preflight expect scene 8;
  export format is 5.6; OpenAPI `SceneView.v` and PATCH `v` are 8. Docs, ADR
  0009/0013 and the decisions log describe the affine transform and world
  layer.

### Fixed (D74c)

- **Reflected closed arcs stay connected.** A closed `arc` under a reflection
  (or a skew with negative determinant) could produce a world contour where the
  chord ran opposite to the arc; `toWorldContours` now transforms the contour
  as a whole, so the chord joins the arc and CSG/knife keep the closed figure.
- **Transformed operands are cut where they are drawn.** CSG and the knife used
  to read local fields, so a rotated or scaled figure was hit and cut in the
  wrong place; they now work on world geometry, and the result is in world
  coordinates.
- **Window on transformed cubic fills keeps cubics.** A transformed `path`
  fill with `C` segments used to be flattened for a Window cut; on a matrix
  operand the exact curved subtraction is used and cubics/arcs survive.
- **Moving a transformed shape no longer distorts it.** Translation changes
  only the matrix's `e`/`f` (rounded, identity omitted when it lands back),
  leaving the authored local geometry intact.

## [0.55.1-rc.2] - 2026-12-17

Scene engine audit and editor development: correctness fixes in the SVG
renderers, the editor/save pipeline and the scene core; location canvas and
assembly (D66), extruded walls/camera memory (D67), Fallout-style visibility
(D68), editor Stage 1 with focus aura and boolean previews (D69), and scene v6
with Bezier paths, flat groups, the knife/curve tools, portable 5.4 and API
1.11.0 (D70), a custom location canvas plus a full-screen location viewer (D71), and
scene-resize auto-fit, cropped boolean previews, draggable portals, viewer
panning and Scenes-tab URL memory (D72), plus wall-aware knife modes, hand
zoom presets and scene-viewer panning (D73).

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs.

### Added (D73)

- **Knife modes for walls.** The knife second row now offers **Split** and
  **Window** (with 1/2/3-cell opening size). Walls are cut as open pieces:
  a round wall becomes two unclosed smooth arcs, a rectangular wall becomes open
  polylines, open walls split too; a filled ellipse splits into smooth path
  halves instead of a 32-gon. Window cuts an opening in the wall around the
  dragged segment without splitting the wall into filled blocks; non-wall
  shapes are ignored in Window.
- **Hand zoom presets.** The Hand tool’s second row is now 25 / 50 / 100 / 150 /
  200% (real zoom, clamped 25–400% and centred); Fit remains in the zoom
  section, so the row no longer duplicates it.
- **Scene viewer panning.** After zooming in the full-screen scene viewer, drag
  the map to pan (mouse and touch); 100% stays “fit” and a short click does not
  interfere.
- **Scene editor cleanup.** The duplicate “Table screen” block is removed from
  the editor’s Scene tab and remains in the Scenes library only.
- **Tests:** wall/window/ellipse knife unit suites, knife-mode toolbar/canvas
  tests, hand presets, scene-viewer pan unit + new `scene-viewer-pan` visual
  scenario.

### Added (D72)

- **Scene resize auto-fits its location.** Changing a scene's grid inside a
  location no longer fails with “save failed”: the canvas grows up to the
  150-per-side editor limit (or the current legacy side) and overlapping
  neighbours are pushed to the nearest free cells (the resized scene itself
  moves when it is at the limit); the layout and scene are saved together.
  An impossible fit answers a clear `resize_no_space` error.
- **Boolean previews show only the changed element.** Merge/Subtract previews
  render just the new result polygons, cropped to their bounding box with a
  small margin — not the whole scene with tokens and untouched shapes.
- **Portals are draggable and visible in the location viewer.** In the
  location overview, portal markers can be dragged on the map (snapped to 0.5
  inside the source scene, also with arrow keys) and saved immediately;
  creation/editing/deletion stays in the overview. The read-only location
  viewer draws the portals as arrows.
- **Location viewer panning.** At zoom >1 the map can be dragged anywhere,
  including over scene tiles; a short click still opens the scene.
- **Scenes tab remembers where you were.** Chapter, open location overview and
  open location viewer are kept in URL parameters and restored after reload;
  closing the viewer returns to the same chapter, and `?scene=` deep links
  still work.
- **Tests:** layout resize-fit unit/service suites, boolean preview crop,
  portal drag/pan/viewer unit suites, reload persistence and portal drag visual
  scenarios.

### Added (D71)

- **Custom location canvas on create and edit.** The location dialog now has
  editable width and height fields next to the 48×32 and 72×48 presets: the GM
  can set any size from 8 to 150 cells per side. The server/API/import limit
  stays 8–480, and legacy locations with a side above 150 stay editable
  (preserve or reduce it, not grow it); unsafe shrinking under placed scenes is
  still blocked, invalid input disables save, and a custom-canvas screenshot
  covers the dialog.
- **Full-screen location viewer.** Clicking a location image opens a read-only
  full-screen view of the whole location (zoom/pan, active-scene highlight)
  like the scene viewer; clicking a scene tile opens that scene's viewer on top
  and closing it returns to the location. “Open location” and “Open overview”
  still lead to the location overview; close/Esc returns focus to the card.
- **Tests:** location canvas helpers/dialog/viewer unit suites, updated
  location library scenario and new desktop/tablet/mobile viewer specs with
  `location-dialog-custom-en` and `location-viewer-desktop-en` baselines.

### Added (D70)

- **Scene v6: smooth Bezier curves and flat groups.** New `kind: 'path'`
  primitive stores anchors, a `closed` flag and optional open `width`; the
  shape is a Catmull-Rom interpolation rendered as cubic Bezier segments in
  flat/skew and sampled walls/fills/lines in the diorama. Shape and label
  primitives may carry a flat `groupId` (`grp_…`); tokens stay outside groups.
- **Curve, Knife and Group tools.** The Curve tool places anchors and smooths
  the contour with a "Close contour" toggle (default closed). The Knife tool
  drags a straight cut across selected closed shapes (or all crossed ones when
  nothing is selected), splitting them into polygons; both parts stay and are
  selected. Plain click on a group member selects the group, double-click or
  Ctrl/Cmd-click selects one member; Ctrl+G / Ctrl+Shift+G, the selection row
  and the context menu group/ungroup; duplicate creates fresh group ids.
- **Scene v6 compatibility.** Portable export/import is 5.4 (old 5.0–5.3 files
  remain importable; v5 scenes are upgraded on import), API 1.11.0 exposes
  `path`/`groupId` and SceneView v6, `data:upgrade` converts scenes v5→v6 and
  the runtime upgrades v5 scenes on read (`upgradeSceneV5`). Strict writes and
  PATCH require v6. Resize/rotate of groups and paths is out of scope.
- **Tests and fixtures:** scene v6/path/group/knife unit suites, curve/knife/
  group editor scenarios and a new `scene-editor-curve-group-en` visual
  baseline; update/import/OpenAPI/data-upgrade fixtures cover 5.3→5.4 and
  v5→v6.

### Fixed

- **Scene geometry is validated on the 0.5 grid on write.** New off-grid
  coordinates/sizes (including `ellipse` fields outside the bounding-box rule)
  are `400 invalid_payload`; disk reads stay lenient for legacy files, and a
  PATCH may preserve unchanged legacy values. Editor-created ellipses with
  quarter `cx`/`rx` and half-cell corners remain valid.
- **Boolean operations keep incoming holes and the top shape's dash**, so a
  polygon with a hole is no longer filled by Merge/Subtract.
- **Renderer labels no longer clip.** Flat clamps token/zone anchors and moves
  bottom-row token labels above the token; the diorama widens its `viewBox` by
  estimated text width and renders wall/door labels (and token-label opacity)
  as the flat map does.
- **HP and presentation parity.** `showHp` gates HP in both adapters and
  renderers; zero/invalid HP draws only the track. The player's viewer now
  receives the allowlist render model, so PC colour and HP rings match the TV;
  `toPlayerSceneRecord` carries only scene fields. `SceneSvg` uses `useId` for
  its grid pattern and is memoized like `DioramaSvg`, so a 304 TV pulse does
  not rebuild flat/skew SVG.
- **Editor/save race fixes.** Undo/redo no longer double-push in StrictMode;
  no-op drags do not dirty the scene or add an undo step; “Done”/Escape wait for
  an in-flight PATCH; over-limit, empty-text and structurally invalid drafts are
  blocked before PATCH with localized errors; restored and switched-away drafts
  are kept; stale scene loads and shortcut leakage into the read-only viewer
  are fixed; cross-grid paste is clamped/rejected instead of producing an
  invalid document.
- **Core operation and service fixes.** Label movement/duplication respects the
  grid and legacy bounds; polygon hit-testing handles repeated vertices; token
  link changes drop `memberId` from non-PC tokens; initiative round stops at
  999; opacity clamps NaN/Infinity; scene file writes roll back when the party
  update fails.

### Added

- **Location canvas, 2D assembly and composite overview (D66).** A location now
  owns a fixed `cols`×`rows` canvas (presets 48×32 default and 72×48, 8–480);
  every placed scene must fit it (`409 layout_conflict` `scene_out_of_canvas`).
  `party.json` is v4 (`data:upgrade` adds a legacy `max(48,bbox)×max(32,bbox)`
  canvas on 3→4), portable export/import is 5.3 (older 5.0–5.2 files derive the
  legacy canvas) and the API is 1.10.0. New scenes pick 24×16 / 24×24 / 16×12
  and inherit the location's unit/size/background.
- **Location overview and assembly.** The GM overview is one read-only map on
  the fixed canvas with each scene's tokens, HP and hidden markers; a click
  selects a scene and an explicit **Show** action puts it on TV (the TV still
  shows one scene). Assembly is a 2D canvas with zoom/pan, grid, magnetic edge
  snapping, collision preview, guides, arrow/X/Y moves and automatic
  grid/row/column packing. Scene, location and create cards share a 16:10
  preview; location dialogs offer the canvas presets.
- **Transitions in the location overview.** Existing explicit scene portals
  (non-adjacent targets allowed) are drawn as arrows with a transitions list
  and can be added, edited or removed from the overview through the scene
  PATCH; portals stay GM-only and never reach the TV. Automatic door-to-door
  linking is not implemented yet.
- **Diorama walls for every shape (D67).** `wall` polylines, rects, ellipses and
  polygons are all extruded one cell high (polygon holes included; ellipse 48
  segments); `door`/`water`/`hazard`/`decor` stay flat; `dash` is ignored on
  extruded walls.
- **Per-scene camera memory.** The scene editor stores each scene's pan/zoom
  (`dcs:scene-view:<partyId>:<sceneId>`) and restores and clamps it after
  returning, reloading or switching tabs; the viewer keeps its own camera.
- **Fallout-style token visibility (D68).** In the diorama, walls covering a
  token are cut away and the token appears as a ghost above the geometry;
  overlapping tokens sort by depth, the focused token rises and overlapping
  front tokens dim. Flat/skew sort by footprint base, raise the focus and ghost
  overlapped back tokens. Labels always stay visible and collide-resolve with
  leader lines. The device-local `tactical`/`cinematic` mode is toggled on the
  TV (`display-occlusion-toggle`) and in GM-RUN (`gm-run-occlusion-toggle`) and
  read by the editor and player viewer; clicks cycle a token stack
  (`Alt`+click selects the next). No schema, API or allowlist change.
- **Occlusion fixture and visual spec.** A permanent overlay scene (a token
  behind a wall, two overlapping tokens, labels, HP and a hidden token) and
  `scene-occlusion` visual scenario cover the TV tactical/cinematic toggle,
  flat overlap ghost and GM-RUN hover/cycle; baselines are captured.
- **Editor Stage 1 (D69).** A separate **Marquee** tool drags a selection frame
  over shapes and tokens (Shift adds, Alt subtracts); the marquee now starts at
  the raw pointer instead of a grid-snapped point. The toolbar is split into
  interaction / shapes / token / history / zoom sections with distinct icons
  (Pentagon, Spline, BoxSelect; role icons no longer collide with tools), and
  the second row is contextual: selection actions, fit/100%, surface roles,
  label size/opacity, or token kind/size. A linked PC token is unique per
  sheet on writes (disk reads stay lenient); the editor can add unlinked PC
  tokens and the link picker hides occupied sheets. Boolean actions show
  Merge/Subtract previews and an explicit Subtract base (`subtractFromPrimitives`).
- **Focus aura in the diorama (D69).** Auto cutaway + ghost stays for
  non-focused tokens; walls in front of the focused token fade only around it
  via a radial-gradient SVG mask instead of being cut globally. On the TV the
  current-turn token is the focus in tactical; cinematic stays solid.
- **Richer visual fixtures.** TV, GM-run, player, editor and locations seeds
  now contain coherent rooms, walls, doors, water, hazards, decor, labels,
  tokens with HP, hidden tokens and initiative; the Flooded crypt location
  uses a 48×32 canvas with three scenes in 2D and six portals. The arena fixture
  remains the dense all-roles case.
- **Rich option hints.** `SelectItem` accepts an optional `hint` shown at the
  right edge of the option list and linked with `aria-describedby`; it is not
  rendered in `SelectValue`, so the selected value stays short.

### Changed

- **Sheet rows reorder only in edit mode.** `SortableRow`/`SortableItem`
  render the grip only when the sheet is in edit mode (never in view or a
  guest share), and `ConditionsList` drops its view-mode drag list; the quest
  journal modal keeps reordering through a host-internal drag scope. This stops
  accidental reordering when a phone is held in the left hand; view baselines
  drop the handles.
- **One surface style for flat and diorama.** `door` and `hazard` are dashed
  everywhere (including `polyline`), `wall` is solid unless the user set
  `dash`, and `decor` dashes use the `decor` colour. The TV legend now lists
  all six roles: floor, stone, water, hazard, door and decor.
- **Editor and previews show hidden tokens and manual HP.** The flat renderer
  marks `visible:false` tokens with a dashed ring and slash; `manualVitals`
  tokens draw the HP ring in the editor, GM preview and GM run screen (linked
  sheets stay TV/player-only). GM previews use the scene record and roster
  colours (context, no prop drilling), while player previews keep the allowlist
  model and refresh on `updatedAt`.
- **Old portable backups import again.** Scene geometry outside the 0.5 grid is
  snapped on import (quarter-grid ellipses with grid-aligned corners are
  preserved); the normal PATCH/API stays strict.
- **Permanent "Sunken arena" visual fixture.** A 24×24 scene with all surface
  roles, all primitive kinds, a water ring with a hole, walls/doors, hazard
  lines/zones, decor blocks, PC/NPC, enemies of sizes 1/2/3, a hidden enemy,
  `showHp:false`, manual HP and initiative; covered by a unit test and a
  `scene-arena` visual spec (TV diorama/flat/skew, gallery, editor).
- Player viewer and TV now share the same PC colour and HP presentation; the
  player viewer baseline PNG and the scene/display/decisions/ADR docs are
  updated. Old editor extracts pass; portable files with truly off-grid
  coordinates are snapped on import instead of failing with
  `scene_restore_failed`.
- Visual baselines for display, GM-run, player, editor and locations are
  re-shot for the enriched fixtures, the all-shape diorama walls and the new
  location canvas; `scene-arena` keeps its five baselines.

## [0.55.1-rc.1] - 2026-12-16

Correct the PLAN 0 header/navigation fixes from 0.55.0. No API, schema or data
changes.

### Fixed

- **Join by code placement.** The duplicate button is removed from the
  **My tables** card header on the dashboard; the **Join by code** button is
  restored on the **My tables** page header (`/tables`) when active tables
  exist. Joining remains in the empty states.
- **Back from a table.** The header back arrow on a table screen now always
  leads to `/tables`, including when the table was opened from the dashboard or
  the archive. Wizard steps keep their URL-based history. The related docs and
  visual baselines are updated.

## [0.55.0] - 2026-12-16

GM-RUN TV view (step 4, owner-corrected): the GM pushes a TV view from the run
screen, the TV keeps its own manual choice, and three presentations are
available — flat map, skew (flat map tilted by 30° with no extruded walls) and
diorama. The DIORAMA HP/turn rings are fixed, and the PLAN 0 audit closes the
three skipped items: header join removal, default access, and wizard step URLs.
No data schema or export change; API 1.9.0 (additive).

### Added

- **GM push for the TV view.** The run screen header has a **TV view** selector
  (`As on TV`, `Flat map`, `Skew`, `Diorama`). The GM's choice is stored in
  memory for the run session only (`GET`/`PUT /api/parties/{id}/display-view`,
  GM only; archived tables read-only; TTL 12 h; capped at 500 entries; never in
  `party.json`, scenes or portable tables). `view` is now part of the display
  payload and its ETag, so the TV applies the push on its next 2.5 s poll;
  `As on TV` (`view: null`) returns control to the TV.
- **Three TV presentations.** The TV view group offers **Flat map**, **Skew**
  and **Diorama** (default on TV). Skew is the flat map under a 30° matrix with
  a skewed viewBox: walls stay flat, no extruded geometry or standees. Manual TV
  choice is stored in `dcs-display-view`; while the GM override is active the
  TV buttons are disabled with a **Chosen by the GM** badge and the local
  preference is kept for when the override is cleared. Tablet and phone remain
  flat (D12).
- **Default access presets and manual state.** The create-table access block
  now offers **Full sheet**, **Without personal**, **Visiting card** and a
  **Custom** badge for hand-picked combinations.
- **Wizard steps in the URL.** `/tables/new` uses `?game=…` and
  `&edition=…`: reload and deep links open the step, browser history follows
  the steps, and **Back** returns to the previous canonical URL.

### Changed

- **A new table starts with all four sections off.** `defaultGrant` is a full
  sheet with `notes`, `sheetNotes`, `backstory` and `quests` off, shown as the
  manual/Custom state rather than a preset. Old records without `defaultGrant`
  normalize to the same all-off default; explicit partial `permissions` keep
  the strict fill-up. The helper text explains that this is the GM's preference
  for future grants, not a requirement for the player and not a permission on
  the GM's sheet; the divider above the fields is gone.
- **Table list header.** The duplicate **Join by code** button is removed from
  the `/tables` header; joining remains in the empty state and on the dashboard.
- **API 1.9.0 / OpenAPI.** Adds `view` to `DisplayPayload` and the
  `/api/parties/{id}/display-view` `GET`/`PUT` pair; the display `ETag` changes
  when the override changes.
- **Docs and decisions.** `docs/system/display.md`, `docs/api.md`,
  `docs/parties.md`, `docs/ui-contract.md`, `docs/decisions.md` (D62, D63),
  `TESTING`/diagram notes and the plans/roadmap/journals are updated.

### Fixed

- **Diorama HP and turn rings.** The HP progress is drawn as an explicit path
  from the top clockwise instead of `strokeDasharray` + `pathLength` on an
  `<ellipse>` (browsers treated the ellipse length differently, so the arc came
  out shorter and looked like two side horns). The track is now visible, full
  HP is a full colour circle, and the gold turn ring is thicker; the Diorama
  tests and TV screenshots cover partial and full HP.
- **PLAN 0 audit.** P0-001 (scene/location comments), P0-008 (header join),
  P0-009 (default access), P0-010 (wizard URLs) and the re-opened P0-011 stage 4
  are verified and recorded in `locations-diorama/_PLAN0_INBOX.md`.
- Descriptions/decisions for the owner's 2026-12-16 correction: option 3 (GM
  push + TV manual choice) supersedes the accidental «absorbed by DIORAMA»
  closure.

### Notes

- No migration: data baseline stays party 3 / scene 5 / portable 5.2. The TV
  override is volatile by design; a server restart or its TTL clears it.
- No deployment was performed; the owner's tag and the GitHub Release remain
  the gate. The target-TV readability measurement and 30-cycle run are still
  the owner's manual check and are recorded in the DIORAMA plan.

## [0.54.0] - 2026-12-16

DIORAMA release: the public TV screen draws the active scene as an isometric
SVG diorama, with a flat-map fallback; tablets and phones stay flat. No data
schema, export/API version or allowlist changes.

### Added

- **TV diorama.** At TV widths (>= 1300 px) `/display/<token>` shows the active
  scene in a fixed 30° isometric projection: projected floor, grid,
  water/hazard/decor and zones; walls extruded from polyline strokes to a
  constant one-cell height (with corner/end cubes); tokens as vertical
  standees on elliptical bases with HP and turn rings, initials cards and
  top-layer names; labels are never hidden by geometry. The scene is drawn by
  `DioramaSvg` from the same `SceneRenderModel` as the flat map — the editor,
  gallery and players' viewer keep `SceneSvg` and remain flat.
- **Flat fallback and device-local choice.** The display controls gain a 32×32
  view toggle (shown only on TV widths). The flat map stays one click away, the
  choice is stored in the device's `localStorage` only, and tablet/phone widths
  are always flat (D12).
- **Readability and visibility.** Token names are at least 12 px in the 1920 TV
  layout (D18); hidden tokens never reach the display payload and the diorama
  additionally skips `visible: false` tokens — they affect neither its DOM nor
  its frame. The active scene, empty/unavailable states, polling and `304`
  handling are unchanged.

### Changed

- **One render model, two renderers.** [ADR 0009](docs/adr/0009-scene-system.md)
  is amended: `DioramaSvg` is a second renderer over the existing allowlist
  render model, not a third input adapter; `SceneSvg` and its editor/gallery
  baselines do not change. The projection and standee geometry live in
  `src/lib/scene/diorama.ts`; `DioramaSvg` is memoized and the display model is
  memoized by scene reference, so a `304` poll pulse does not rebuild the
  projection.
- **Docs and tests.** `docs/system/display.md`, `docs/ui-contract.md`,
  `docs/testing.md`, `docs/decisions.md` (D61), README and the scene ADR
  describe the TV modes and fallback; new unit tests cover projection, wall/
  standee geometry, depth sort, allowlist, SVG snapshot, view mode/local
  persistence, toggle and memoization; `tests/visual/display.spec.ts` covers
  the TV diorama in three themes and RU, the fallback toggle, `304` stability,
  > =12 px labels and the flat tablet/phone screens.

### Performance

- Dense limit scene (300 primitives, 64 tokens; 1301 polygons, 2248 SVG nodes,
  285 KiB): projection + viewBox **1 095 Hz** (mean 1.73 ms) and static SVG
  build **43.5 Hz** (mean 23.8 ms) in Node 24 on the local runner
  (`tests/bench/diorama.bench.ts`). The target-TV/stick measurement and the
  30-poll run are recorded in the DIORAMA tracker by the owner.

## [0.53.0] - 2026-12-16

GM-RUN release: a separate run screen where the map is read-only and tokens are
live, manual transitions between scenes of one location, and a fix for scene
saving that affected 0.51.0 and 0.52.0.

### Added

- **GM Run screen.** GMs get **Run game** in the table header, which opens
  `/tables/<id>/run`: a full-bleed view of the active scene with read-only
  geometry (no shape/role tools, no primitive selection or edits) and live
  tokens. Tokens can be selected, shifted-selected and dragged with cell
  snapping; their visibility, `showHp`, manual HP, position and the scene's
  initiative tracker are editable. **Add player** puts a PC token from the
  roster on the map (or selects the existing token for that sheet); enemies and
  NPCs are only manipulated. Changes autosave to the same scene document with
  undo/redo and the conflict dialog; there is no separate Save button. The
  screen follows the active scene, shows TV status, links to the editor for the
  current scene and back to the table, and is read-only on a phone.
- **Transitions (portals).** A scene in a location can contain up to 20
  transitions: a target scene of the same location, a cell point and an optional
  label. The GM authors them in the editor's Scene tab; in the run screen a
  click switches the active scene through the existing active-scene endpoint,
  so the TV updates. Tokens, HP and initiative stay in their own scenes and are
  never moved automatically. Deleting a scene or taking it out of its location
  removes the affected transitions in the same compensated transaction.
- **Scene schema v5, portable 5.2 and API 1.8.0.** Scenes gain `portals`;
  portable tables carry them as `targetSceneIndex` and imports restore them on
  the new scene ids (warning `portal_restore_failed` on a conflict, without
  losing scenes). The offline upgrade gains a scene 4 → 5 step, so 0.52 data
  upgrades in place; the data baseline is now scene 5 / party 3 / export 5.2.
  Portals are GM-only: they do not enter the display payload or the player
  allowlist, and the TV still shows only the active scene.

### Fixed

- **Scene saving works again (regression in 0.51.0 and 0.52.0).** The editor's
  save adapter sent PATCH to `/api/parties/{id}/scenes/{controller-id}` where the
  controller id was the placeholder `scene` created before the scene loaded, so
  every save from the editor failed with 404 (“Could not save”). The PATCH URL
  now comes from the loaded scene id. A new end-to-end visual test
  (`scene-save.spec.ts`) edits a scene, saves, reloads and saves again, so this
  path is covered; it failed with the old build.
- **Deleting a token cleans initiative.** Removing a token that had an entry or
  was the current turn left a stale initiative reference, and the next save was
  rejected as “initiative entry references an unknown token”. `removeToken(s)`
  now drops the token's entries and clears the current turn; single and
  multi-token deletion use it, and a regression test covers both.
- **Scene PATCH cannot break the location layout.** A scene inside a location
  cannot change its shared unit/size or background through the scene PATCH;
  overlaps or mismatches answer `409 layout_conflict` with a code. Shared values
  change through the location update with explicit `applyToScenes`.

### Changed

- **Editor and scene tools.** The editor has a Transitions section on the Scene
  tab; double-click selection no longer starts a native drag that broke marquee
  selection; the run canvas reuses the editor's geometry/gesture helpers.
- **Data baseline and upgrade.** `npm run data:upgrade` accepts 0.48, 0.51 and
  0.52 data and converts scenes to v5 (0.52 → 0.53 only needs the scene step);
  the party stays v3. The preflight requires scene 5 and party 3.
- **Docs and tests.** New pages/sections for GM Run and transitions, updated
  data-storage/ADR/decisions (D60), OpenAPI and export-format docs; new unit,
  API, migration, portable, i18n and visual coverage (desktop/tablet/mobile),
  including the save round-trip and the GM Run screen.

## [0.52.0] - 2026-12-16

LOCATIONS release: scenes are organised into chapters and locations, a
location can be composed as a mosaic of scenes on one shared grid, and the
whole layout is migrated from the old `folder` strings and carried in portable
exports. The TV screen still shows only the active scene and the display
allowlist is unchanged.

### Added

- **Chapters and locations.** A table has up to 50 chapters and 30 locations;
  a location belongs to one chapter, owns its shared `grid` cell unit/size and
  `background`, and holds up to 20 scenes at integer cell positions. A scene
  belongs either to a chapter (a standalone scene) or to a location, never
  both. Limits rise to 200 scenes per table.
- **GM Scenes library.** The Scenes tab now shows chapters, location cards and
  standalone scenes (plus a “No chapter” section for parentless scenes).
  Chapters and locations can be created, renamed, reordered (drag and drop,
  with keyboard/button alternatives) and deleted; a chapter is deleted only
  when empty, while deleting a location keeps its scenes as standalone scenes
  of that chapter. Scenes can be created in a chapter, added to a location from
  the same chapter, moved between chapters/locations or detached. The old
  folder field is gone from the UI.
- **Location overview.** A location opens as a mosaic of scene previews at
  their cell positions; the active scene is outlined and marked “ON TV”, and a
  click or **Show** switches the existing table display. The overview has a
  layout mode with cell snapping, arrow keys and X/Y fields; overlaps and
  conflicts are rejected before the request and checked again on the server.
  Tokens, HP and initiative stay in the scene editor and are not drawn in the
  overview. A new scene inside a location inherits the location's shared grid
  and background and takes a free cell.
- **Layout API and contract.** New GM-only endpoints for chapters, locations,
  their order, scene placement and location updates; scene list responses carry
  the chapter/location tree and each scene's parent. Layout writes use
  `If-Match: <scenesRev>`; the OpenAPI document and `API_VERSION` (1.7.0)
  describe the new paths, fields and limits.
- **Offline data upgrade.** `data:upgrade` accepts 0.48 and 0.51 data and
  converts it to scene v4 / party v3: every scene folder becomes a chapter
  (deterministic ids, first-appearance order), `folder` is removed, and scenes
  get `chapterId`. The table is written before its scenes, so a retry after a
  partial failure only completes the remaining scenes; a missing or ambiguous
  chapter fails closed.
- **Portable format 5.1.** Table exports carry chapters, locations and scene
  placements; imports restore them (with clear warnings when a single entity
  cannot be restored). Legacy 5.0 files remain importable: their scene
  `folder` values become chapters, and a 5.0 table without folders yields empty
  chapters/locations. A broken layout reference fails closed on export instead
  of silently dropping a scene.
- **Players stay flat.** The players' Scenes tab remains a flat list of scenes
  visible to players (`visibleToPlayers`), without chapters or locations; TV
  and display payloads are unchanged.

### Changed

- **Scene schema v4 and party schema v3.** Scenes store `chapterId` or
  `locationId` instead of `folder`; `party.json` stores `chapters` and
  `locations`. The runtime reads and writes only the new versions; old data
  must be converted with `data:upgrade` before starting 0.52. Existing scene
  ids, `activeSceneId`, `sceneOrder` and `scenesRev` survive the upgrade.
- **Export format 5.1.** New exports are 5.1; import accepts 5.1 and legacy
  5.0. A 0.51 importer can read a 5.1 envelope as major 5 but ignores the
  layout with an `unknown_field` warning.
- **Scene edits respect the layout.** A scene inside a location cannot change
  its shared unit/size or background through the scene PATCH; use the location
  update with explicit `applyToScenes` confirmation. Changing a scene's grid
  can no longer break a location silently; overlap/grid/background conflicts
  answer `409 layout_conflict`.
- **Limits and docs.** The scene limit is 200 (was 50); the docs, OpenAPI and
  tests describe chapters, locations, the upgrade and format 5.1. The data
  baseline is now profile 9, sheets 4/11/9/5, scene 4, party 3, export 5.1.
- **Scene deletion** also removes the scene from its location's placement list;
  deleting a location updates the scenes' parent links deterministically.

## [0.51.0] - 2026-12-16

Scene editor release: quick actions through a context menu, a touch-friendly
way to finish polygons and lines, and panel/audit fixes. The scene schema, the
scene API and the TV allowlist are unchanged.

### Added

- **Scene context menu.** Right-click, a long press, the `⋯` button near the
  selection and `ContextMenu`/`Shift+F10` open the scene menu. Common actions
  are duplicate, delete and layer; shapes get edit geometry (rect/ellipse),
  surface, opacity and dash; tokens get visibility, `showHp`, manual HP
  actions, initiative and token layer; labels get text editing; groups get the
  applicable subset. The menu supports arrows/Home/End/Tab/Escape, returns
  focus and stays out of read-only, viewer and phone surfaces. The empty canvas
  offers clear selection, fit to view and scene properties.
- **Explicit Done for polygons and lines.** The canvas shows a Done button
  while a contour is in progress; a polygon needs at least 3 points, a line 2,
  and a contour is capped at 64 points. Enter, double-click and closing a
  polygon on its first point continue to work.
- **Touch long press.** Holding for 500 ms opens the menu; moving more than
  8 px cancels it, so panning and drawing are not affected.
- **Panel accessibility.** Panel tabs expose `aria-controls`/`tabpanel`, a
  roving `tabIndex` and arrow keys; the tablet toggle exposes
  `aria-expanded`/`aria-controls`; Escape closes the tablet panel before
  leaving the editor.

### Changed

- **One undo/redo pair.** The duplicated Undo/Redo buttons in the editor header
  are gone; the toolbar pair remains.
- **Scene panel width stays fixed.** 360 px on desktop and a 340 px overlay on
  tablet across all tabs and at the 768/1024/1300/1440 breakpoints.
- **Scene editor documentation.** The scene system, testing and UI contract
  pages describe the menu, the Done button, the current file budgets and the
  known debt.

### Fixed

- Right-click in the editable editor no longer selects or draws with the
  active tool and no longer opens the browser menu; it opens the scene menu.
- The Turns tab labels hidden tokens as Hidden instead of Visible to players.
- Token opacity is clamped to 0.05…1; ellipses are at least 1×1 cell;
  duplicated shapes stay inside the grid; duplicate/paste and label/token
  creation respect scene limits.
- Dragging a single token keeps the grab point instead of jumping to the
  cursor; double-click outside Select no longer edits objects; changing the
  tool cancels an unfinished polygon/line; the footer unit label is localized.

## [0.50.0] - 2026-12-15

Self-hosted LAN release: the app can be run as a trusted-network instance
without a public HTTPS deployment, and shipped as self-contained L0/L1
archives. Public HTTPS deployments and the 0.49.0 data baseline are unchanged.

### Added

- **LAN mode (`DCS_LAN=1`, `DCS_EDGE=local|proxy`).** Explicit opt-in to serve
  plain HTTP in a trusted network: cookies lose `Secure`/`__Host-`, the local
  edge takes the client IP from the socket and ignores `X-Forwarded-For`, and
  startup logs one `lan_mode` warning. `DCS_COOKIE_SECURE=1` with `DCS_LAN=1`
  fails before start; the public HTTPS checklist is unchanged.
- **LAN operator guide and private instance preset.** `docs/lan.md` covers
  start, firewall, DHCP/IP changes, origin traps, backups and limits;
  `dcs.config.private.example.json` disables `/privacy`, `/terms`, the consent
  gate and `consents.jsonl`, shows a private-instance notice and hides the
  Privacy links in the footer and About page. `privacy=false` + `terms=true`
  is rejected by the config schema.
- **Self-contained L0 archive with `ops/`.** `RUNNING.md` and a short archive
  `README.md` are rendered per release; `ops/` ships a portable
  `dcs-backup.mjs` (tar + SHA-256 sidecar, rotation, dry-run, lock),
  `data-upgrade.mjs` and an archive-adapted `dcs-prod.service`. A release
  link-check validates every link, command and file reference in RUNNING,
  README, `docs/lan.md` and `ops/`, and fails before packing on a broken or
  repository-only reference.
- **Launcher and wrappers.** `launcher.mjs` with `start.cmd` /
  `start.command` / `start.sh` chooses a free port (3000–3010), a profile or
  `--portable` data directory, LAN addresses and the first administrator
  credentials; opens the browser at the LAN URL; supports `--headless`,
  `--connect` (print-only), `--open-connect` and `--no-open`; offers a menu
  (start/stop/restart, backup, restore, logs, data folder) and reminders to
  back up every 10th start / 14 days. Server logs live in
  `<data-dir>/logs/server.log`; the initial admin password is not written to
  the log or `launcher.json`.
- **L1 bundled kits.** `npm run release -- --kits` adds pinned Node.js 24.24.0
  runtimes for `win-x64`, `mac-arm64` and `linux-x64` (verified by SHA-256),
  Node's license and notice, CRLF `start.cmd`, and executable wrappers. The
  CI workflow `portable.yml` builds the kits on Linux and runs `kit-smoke.mjs`
  on Ubuntu, Windows and macOS; `release.yml` publishes L0 + L1 artifacts.
  macOS x64 kits and L2 single-file kits remain future work.
- **`/connect` page and QR.** A public, `noindex`/`no-store` page shows the
  server's RFC1918/link-local addresses, a QR code pointing at the LAN URL, a
  text link and three steps for players; `DCS_CONNECT_URL` overrides the
  address in non-standard networks. The admin overview links to it in LAN or
  private-preset mode, and the launcher can open it with `--open-connect`.
- **Visual and accessibility coverage.** Baselines for `/connect` (desktop,
  mobile, tablet; light/dark/warm; en/ru), plus axe and touch-target checks.

### Changed

- Cookie flags are built in one module (`cookie-flags.ts`), shared by the
  session, 2FA, sudo, language and pre-consent cookies.
- `fs-atomic` retries `rename` on `EBUSY`/`EPERM` (three attempts), which
  makes atomic saves reliable on Windows and synced folders.
- `start.js` checks Node.js >= 22.12 before loading the server; the preflight
  and `data-upgrade --help` print both archive and checkout command forms.
- Boot/login docs and archive README point at `RUNNING.md` and the kit
  wrappers instead of repository commands.

### Fixed

- TOTP backup codes are documented as tied to `.totp-key` (losing the key
  breaks them), matching the implementation.

## [0.49.0] - 2026-12-14

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs.

### Added

- **Plugin SDK 2.0: one edit mode and autosave for the whole sheet.** A sheet
  now opens in view mode with a single pencil toggle in the header (and in the
  mobile rail for phones); there are no per-block Edit/Save buttons any more.
  Sections save themselves through `useSectionDraft` (700 ms debounce, blur/
  focusout, flush on exit) and return `{ draft, setDraft, setPatch, dirty,
flush, reset }`; `useSectionSave(active, save)` covers aggregate drafts, and
  `useSheetSaveRegistry` exposes `{ register, saveAll, discardAll, hasDirty }`
  with `SheetSaveRegistryProvider` from `@/games/plugin-host`. Leaving edit
  mode with unsent local drafts opens one Save / Discard / Stay dialog; Add
  buttons and quick actions stay available in view mode, an untouched Add row
  is dropped on exit, and `SheetHandle.saveAll()` flushes the registry.
  `editMode`/`setEditMode` replace `showEditButtons`; `useSheetSave`,
  `EditSaveBar` and the `saving`/`autoRegister` options are gone. All four
  shipped editions are on the new contract.

- **Offline data upgrade `npm run data:upgrade` and a startup preflight.** The
  standalone script (`scripts/data-upgrade.mjs`, no project dependencies)
  converts a 0.48 data directory to the new data baseline:
  `--dry-run` is the default and writes nothing, `--apply` first takes a full
  tar backup of the data directory outside it (parent directory by default,
  `--backup-dir DIR`) and writes only changed files with a `.bak`; a live
  `.instance.lock` blocks `--apply`. Flags also include `--data-dir DIR`
  (`DCS_DATA_DIR`), `--invite-key VALUE` (or `DCS_INVITE_KEY` /
  `DCS_SESSION_SECRET` / the read-only `.session-secret`) and `--json`;
  exit codes are `0` (success or nothing to do), `2` (dry-run found changes)
  and `1` (error or refusal). It converts profile 8 → 9, sheets 3/10/8/4 →
  4/11/9/5, scene 1/2 → 3 and party 1 → 2, clears old random invite codes and
  43-character display links, and is idempotent. On startup the server checks
  the baseline versions after taking the instance lock and before any
  maintenance: an old, newer, unknown or unreadable profile, sheet, scene or
  party stops the start with the list of files and the upgrade commands
  instead of being migrated or quarantined. See
  [docs/data-storage.md](docs/data-storage.md) and
  [docs/deployment.md](docs/deployment.md#upgrades).

- **Storage helpers and an empty raw-write allowlist.** `appendText` is the
  only runtime append point (sheet history, consent journal at `0600`, mail
  events, quarantine report); `writeSecretFile`/`writeSecretFileSync` create
  `.session-secret`, `.totp-key` and the bootstrap admin file with `wx` + `0600`
  (or atomically with `overwrite: true`) and never leave a `.bak`;
  `movePath`/`copyPath` cover trash, account restore, mail queues, party trash
  and quarantine copies with an `EXDEV`-safe fallback and cache invalidation.
  The raw-write gate now also catches `cp`/`cpSync`, `fs.promises.*`, write-flag
  `open` and handle writes; `scripts/quality/raw-write-allowlist.json` is empty.
  `shares.json` is written with one `.bak` copy (SHA-256 hashes only, never
  bearer tokens).

- **Component test environment for the SDK.** `jsdom`, `@testing-library/react`,
  `@testing-library/dom` and `@testing-library/jest-dom` were added as
  dev-only dependencies (runtime dependencies are unchanged; third-party
  notices updated). Tests in jsdom cover the autosaving hook, focusout, the
  save registry and provider, `editMode` context, the leave dialog and a render
  test per edition; the public surface of Plugin API 2.0 is pinned by a
  snapshot with the `plugin.schema.json` and boundaries hashes.

### Changed

- **New data baseline.** The runtime reads and writes only the current
  versions: profile 9, sheets 4 (`dnd5e`), 11 (`dh1`), 9 (`dh2`) and 5
  (`sandbox`), scene 3 and `party.json` 2; party documents, named invites and
  `shares.json` stay at version 1. This is a breaking change for data written
  by 0.48: the new server refuses to start until `npm run data:upgrade -- --apply`
  has converted the data directory. Rollback after the upgrade requires
  restoring the data backup, not only the previous binary.

- **Portable export and import at format 5.0.** JSON, Excel, the full backup
  and the right-of-access export write 5.0 with the baseline sheet versions
  (`schemaVersion` 4/11/9/5); the export parity manifest gains an explicit
  `legacy-fields` exclusion.
  `gameSystem`, DH1 `advancedPath`/`alternatePath`, migration provenance, the
  old `email` and the old application name are no longer written, and a
  legacy-field filter strips them at every boundary (JSON, backup, Excel,
  right of access, import and the fallback of a removed plugin). Import accepts
  only 5.x and rejects older files and exports from the old application with a
  machine `reason` and a re-export message; there is no converter for old
  exports. Table, scene and document data stay owner-scoped: no uids, member
  ids, invite hashes or display tokens are exported or imported.

- **Scenes, parties, invites and display links at the baseline.** Scenes are
  read and written as schema 3 only; `party.json` schema 2 has no `initiative`
  field (the turn tracker lives in each scene); the common invite code is
  accepted only when its derivation from the party id, issue time and invite
  key matches the stored hash; the TV display link is accepted only in the
  16-character derived format. Old random codes and 43-character links stop
  working; `data:upgrade` clears their records and the owner reissues them.
  Named invites, normal share links and the `shares.json` `version: 1` check
  are unchanged.

- **The backup policy manifest has 26 writers, 9 of them with `.bak`** —
  `shares.json` is now one of the backed-up files. The operator backup scripts
  and restore test are unchanged; the offline upgrade adds its own tar backup
  outside the data directory.

- **The file-budget ratchet shrank.** The scene validation module dropped below
  the 800-line default, so its exception was removed; the cross-system
  allowlist remains empty and the new storage helpers are part of the
  `storage` public entry.

- **Playwright scenarios and visual baselines follow the edit mode.** The
  specs drive the pencil toggle instead of per-block buttons, cover autosave,
  the leave dialog, Add in view mode and read-only screens, and the baselines
  were updated for the new header/rail controls.

- **New view-mode controls follow the UI kit.** Add buttons exposed in view
  use the kit's variants instead of ad-hoc heights: `sm` (36 px) for wide Add
  buttons, `dense` (44 px on phones, 32 px above) for full-width rows, and
  `icon-sm` (28 px) / `icon-md` (32 px) for icon-only Add buttons next to
  fields. The leave dialog's discard action is a destructive button; the
  affected baselines were re-captured.

- **Documentation is current for the release.** `docs/plugin-sdk.md`,
  `docs/plugin-layout.md`, `docs/game-modules.md`, `docs/data-storage.md`,
  `docs/export-format.md`, `docs/deployment.md`, `docs/storage.md`,
  `docs/system/*` and the API reference describe SDK 2.0, the unified edit
  mode, the data baseline, `data:upgrade`/preflight, export 5.0 and the
  storage helpers; the decisions legend and ADR 0012/0013 record the new
  contract and baseline, and the old ADR 0002/0004 are removed.

### Removed

- **Old compatibility layers.** Read-time and startup sheet migrations and their
  chains, the `gameSystem`/`edition` resolver and manifest `aliases`, legacy
  import converters (`legacy-import`), legacy sheet/profile fields
  (`gameSystem`, `advancedPath`, `alternatePath`, `migratedFrom*`,
  `originalFirebaseId`, `email`), scene v1/v2 runtime support, `party.initiative`,
  legacy invite/display checks, and import of exports 2.0–4.1 and the old
  application name are removed. Deliberately kept: one-time SHA-256 password
  rehash on sign-in, plaintext recovery phrase hashing, current optional
  defaults, normal share links and named invites.

- **Old tooling and docs.** `scripts/legacy-migration/` (scripts, fixtures,
  README), `scripts/legal/backfill-divinations.mjs` with the `legal:backfill`
  npm script, ADR 0002 and ADR 0004 and their references are deleted.

- **Per-section editing APIs.** `EditSaveBar`, `useSheetSave`,
  `showEditButtons`/`setShowEditButtons`, `onEditingChange` and the section
  `is*Editing`/`useImperativeHandle` helpers are removed from the host and from
  all four editions; plugin authors use `editMode` and `useSectionDraft` /
  `useSectionSave`.

## [0.48.0] - 2026-12-14

### Added

- **One storage system for the data directory.** Paths, atomic JSON and text
  writes, locks, the read cache, path safety, entity ids, the one-process guard
  and the `.bak` manifest now live in one bottom layer with three public
  entries (`@/lib/storage`, `@/lib/storage/shared`, `@/lib/storage/client`).
  The old module paths are gone; `systems:check` enforces the direction and
  rejects deep imports.

- **The whole client saves through one engine.** Sheets keep their queue
  (coalesced batches, retries, `__page`/`__seq`, keepalive), scenes keep the
  manual save plus 60-second safety save and the `409` dialog, table documents
  and journal sessions keep an explicit `If-Match` save. Status, revision and
  the `If-Match` header now come from one `SaveController`; behaviour and
  layout did not change.

- **Plugin SDK 1.10 (additive): section helpers.** `useSectionDraft`,
  `useSheetSave`, `useSheetSaveRegistry` and `EditSaveBar` are exported from
  `@/games/plugin-host`. A sheet's `saveAll` walks the registry; existing
  `SheetHandle.saveAll()` and older plugin sheets keep working.

- **A second server on the same data directory refuses to start.** Startup
  takes `<data-dir>/.instance.lock`; a live foreign PID logs a fatal error and
  exits, a stale lock is taken over, and the lock is released on exit and on
  `SIGINT`/`SIGTERM`. Multi-process access remains unsupported.

### Changed

- **The four game editions moved to the shared section SDK** (Plugin API 1.10,
  additive): their sections no longer expose their own save refs and the
  duplicate edit/save buttons are one host component. Behaviour and visuals are
  unchanged; details are in each edition's changelog.

- **Text files are written through `writeTextAtomic`.** History compaction and
  the erased-account consent cleanup now get the same fsync, rename, cache
  invalidation and optional `.bak` as JSON; append-only JSONL logs stay
  append-only. The rate-limit snapshot uses `writeJsonAtomic`.

- **The `.bak` policy is a manifest.** `backup-policy.ts` lists every writer,
  whether it gets a `.bak`, the owner and the reason, and a test compares the
  manifest with the real call sites. `.bak` is still one copy per file; the
  operator backup scripts and the restore test are unchanged.

- **Release archives carry third-party licenses and no native modules.** The
  archive now ships `THIRD-PARTY-NOTICES.md` and `licenses/`: full texts for the
  packages actually traced into the build, the vendored Scalar and SheetJS
  assets and the `OFL` fonts. Packaging fails if the bundle is incomplete.
  `sharp`/libvips are no longer traced into the archive (image optimization is
  disabled), which removes the only LGPL dependency and about 19 MB of native
  binaries from the shipped artifact. Operators get the same archive on any OS
  with Node.js; no action is required on upgrade.

### Removed

- **`@scalar/nextjs-api-reference` is no longer a dependency.** `/api/docs`
  serves a small local HTML shell and the pinned
  `public/vendor/scalar/api-reference-1.78.0.js` bundle; the page, its CSP and
  its tests are unchanged. `xlsx` stays in the repository as a build/test
  dependency only: the shipped Excel export uses the generated
  `public/vendor/xlsx/xlsx.mini.min.js`.

## [0.47.0] - 2026-12-13

### Added

- **Public entries for the five remaining systems.** `characters`, `identity`,
  `mail`, `admin` and `transfer` now have one import path each
  (`@/lib/characters`, `@/lib/identity`, `@/lib/mail`, `@/lib/admin`,
  `@/lib/transfer`; `characters` and `transfer` also have a client-safe
  `shared.ts`). The systems map and the gate treat them as `enforced`; the
  project-wide allowlist is empty, so a new cross-system import fails
  `npm run verify`. [ADR 0010](docs/adr/0010-wave-3-boundaries.md) and D47
  record the decision.
- **One client data layer for the table screen.** `src/components/tables/data/`
  (`use-table-resource`, `use-table-data`) is the only place the table panels
  fetch data; `usePartyResource` stays the internal polling primitive and the
  table page is a thin composition of sections.
- **System pages for the five systems** (`docs/system/characters.md`,
  `identity.md`, `mail.md`, `admin.md`, `transfer.md`) with responsibilities,
  files, entries, invariants, dependencies, gates and known debt.

### Changed

- **The kernel no longer imports domain systems.** The sheet lookup moved to
  the characters entry, the expired-trash sweep removes the journal by the
  path the kernel owns, the own-account deletion handler and the TOTP failure
  type moved to identity/security, the mail error helper moved to the mail
  system, and the canonical email-address normaliser lives in the kernel.
- **Large modules split below the 800-line budget:** `server-storage` (1 076),
  `server-auth` (1 735), `admin-users` (1 189), `character-context` (1 686),
  `login/page` (1 394), `archive/page` (865) and `tables/[id]/page` (813).
  Behaviour, markup, texts and URLs are unchanged.
- **Dependency map:** `identity` may depend on characters/parties/compliance
  (account deletion cascades shares and tables, consents are recorded there),
  `admin` on characters/parties, `transfer` on the games contract, and all
  component systems on `ui-kit`. Cycles and deep imports are gate errors.

### Fixed

- **The plugin create form has its “Cancel” button again.** The shared wizard
  refactor dropped the `onCancel` prop, so dnd5e/dh1/dh2 forms rendered no
  cancel action next to the primary button.
- **Visual suite is green end to end:** the docs and profile-menu baselines
  were stale, the tablet scene-editor baseline predates the Hand tool, the
  sandbox history depended on a reorder test mutating the shared fixture, and
  the freshness test wrote into the seeded sheet. Baselines were re-shot
  deliberately (host and plugin separately); no check was skipped.
- **Flaky table-settings scenario** passed 3/3 runs under the full parallel
  projector and is no longer reported as flaky.

### Note

- No HTTP API, data-schema, export-format 4.1, `PRIVACY_VERSION`, plugin SDK
  or palette changes in this release.

## [0.46.0] - 2026-12-13

Internal architecture release: the app is split into documented, gate-checked
systems. There are no user-facing changes — the HTTP API, export format 4.1,
data-storage layout, UI text and behaviour are the same as 0.45.0.

### Added

- **An enforced systems map.** `docs/systems.md` and `docs/system/*` describe
  fourteen systems with owners, responsibilities, public entries and allowed
  dependencies; [ADR 0008](docs/adr/0008-systems-boundaries.md) records
  the decision. `npm run systems:check` (part of `npm run verify`) fails on a
  cross-system import outside `mayDependOn`, a deep import into another
  system's internals, a cycle among enforced systems or a file above its
  budget. The allowlist is a ratchet (`max`/`reason`/`removeBy`, may only
  shrink); it now holds only three kernel wave-3 edges (characters, identity,
  mail). The PR template asks which system a change touches.
- **A legal data map and a “text = code” gate.**
  `src/lib/legal/data-map.ts` lists the processed data categories, recipients
  and retention periods; `tests/unit/legal-data-map.test.ts` checks every
  marker in the RU and EN privacy policy and terms and pins the version rule
  (a text edit must change `PRIVACY_VERSION`/`TERMS_VERSION` and its recorded
  hash; two versions cannot share a hash). The texts themselves are unchanged.
- **An export parity manifest.** `src/lib/transfer/export-manifest.ts` lists
  what format 4.1 must contain and what it must never contain (account uid,
  member ids, invites, display tokens, credentials);
  `tests/unit/export-completeness.test.ts` enforces it as a ratchet without
  changing the format.

### Changed

- **The OpenAPI document is split by domain.** `src/lib/openapi.ts` (5 798
  lines) became `src/lib/openapi/` (`common`, `auth`, `characters`, `tables`,
  `scene`, `display`, `admin`, `transfer`, plus `helpers.ts` and an
  `index.ts` assembler; `auth`/`tables` further split into paths/schemas).
  `tests/unit/openapi-equivalence.test.ts` pins the canonical SHA-256 of the
  assembled document, so the contract is byte-for-byte equivalent.
- **The i18n dictionaries are split by domain.**
  `src/lib/i18n/translations/<domain>.<locale>.ts` (common, settings, io,
  dashboard, history, shell, auth, tables, scenes, display, admin, transfer,
  legal) with 32-line assemblers; keys and values are identical
  (`tests/unit/i18n-split-equivalence.test.ts` hashes both dictionaries). A
  string now goes to the file of its domain, both locales in one change.
- **`parties` has public entries and a client layer.** Server code imports
  `@/lib/parties`, client components `@/lib/parties/shared`; scene persistence
  is split into `scenes.ts` (service), `scenes-store.ts` (file layer) and
  `scenes-policy.ts` (GM/archived/member checks); scene client requests live in
  `src/components/scene/scene-client.ts`, and the editor and gallery do not
  call the API directly.
- **`display` and `scene` are complete systems.** The public screen is
  assembled from `src/lib/display/` + `src/components/display/`; the scene
  engine owns the render model and both adapters (stored record and display
  allowlist view), so the former parties/display cycle and deep imports are
  gone.
- **Owner-table export moved to the transfer system**
  (`src/lib/transfer/party-export.ts`, `src/components/transfer/`), removing
  the `parties → transfer` edge.
- Documentation updated: `docs/systems.md`, `docs/system/{kernel,parties,
scene,display}.md`, `docs/openapi` layout in `docs/api.md`, `docs/i18n.md`,
  `docs/testing.md`, `docs/security.md`, `CONTRIBUTING.md`, `docs/adr/0008`.

### Fixed

- Nothing user-facing: no API, data, UI or behaviour changes. PNG baselines
  were not re-photographed.

### Notes

- Verification for the release: `npm run verify` green (2 781 unit tests, the
  build and 98/98 smoke checks on the stand) and `npm run test:visual --grep
"@fast"` 179/179. The full visual run has known pre-existing failures
  outside this plan (stale `scene-editor.tablet` baseline without the “Hand”
  toolbar button, plugin and audit scenes from TABLES2); the list is in the
  workspace tracker `_NEW_SYSTEMS_PROMPT.md` §8.
- `package.json` scripts: `systems:check` added in 0.46.0.

## [0.45.0] - 2026-12-13

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md) and
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) changelogs.

### Added

- **Visit cards on the table show translated facts.** The `partySummary`
  contract gained `subtitleParts`: an array of translatable facts (`labelKey?`,
  `valueKey?`, `value?`) that the host joins with `·`; the public display
  screen renders the same facts.
- **Summary conditions can carry a full-list title.** The contract gained an
  optional free-text `title` on a summary condition, so an overflow badge can
  list the hidden names it stands for.
- **The table screen uses the health vital the plugin declares.**
  `partySummary` gained the optional `healthVitalId` (Plugin SDK 1.9,
  additive), and the server tags this vital as `isHealth` in the public payload.
  The TV HP bar and the token ring now follow the declared vital instead of a
  hard-coded `hp` id, so `showHp` works for every edition.
- **A player’s Scenes tab is a gallery, like the GM’s.** The visible-scenes
  endpoint now returns the folder, the active scene id and the counts of visible
  shapes and tokens; the tab renders the same `ScenesGallery` cards (with the
  “On screen” badge) and opens the same read-only full-screen `SceneViewer`,
  without edit mode or the editor.
- Plugin SDK 1.8 (additive).

### Changed

- **One table-screen block for the GM and a player.** A player’s read-only
  Scenes tab now renders the same “Table screen” block as the GM: status,
  address, copy and open. Only the issue, reissue and revoke controls are
  hidden for players, so the two roles no longer have two different controls
  for the same link (`DisplayLinkBox` gained an `audience` prop and the player
  card was removed from `player-scene-view.tsx`).
- **One access entry per table.** The roster header button is the only way into
  the access dialog for both roles: the duplicate button on the player’s own
  card and **Change access** in the “What the GM sees” card are gone. The roster
  is fetched once per page instead of twice (`RosterPanel` receives the
  `usePartyResource` result from `/tables/[id]`), so a player no longer issues
  the same `GET /api/parties/{id}/characters` twice every 4 s.
- **The access dialog fits a long roster and a phone.** Rows are compact
  (checkbox, name, **In table** / **My character** / **Summary only** badges and
  an icon remove), the access editor is a collapsed section with a one-line
  summary and the three presets from `grant-presets.ts`, the mode hint and the
  multi-table warning appear once, and the dialog has a single scroll area. The
  footer shows the selected count next to Cancel and Save, and rows stack with a
  40 px touch target below `md`.

- **The “active” PC grant is no longer a UI concept.** The roster card, the
  access dialog and the sheet’s “Tables (N)” popover stop showing the **Active**
  badge: the server still keeps one active grant per member internally (the
  first attached sheet, or the previous one when it survives), but the user has
  no control over it and it drives no visible behaviour. The multi-table limit
  now counts **attachments** instead of “active” grants: a sheet can be attached
  to at most ten tables (`409 grant_limit`), which is also what the popover
  warns about.

- **The GM’s Scenes tab is one dashboard-style gallery.** The edit-mode toggle and
  the separate drag list are gone: cards carry the pencil (full-screen editor)
  and a circular activation control (the active scene pulses green and the
  control is disabled), **Open** and a confirmed delete sit in the card footer,
  dragging by the handle reorders scenes and moves them between folders, and a
  **New scene** tile opens a dialog with a name and a folder
  (`scenes-gallery.tsx`, `scene-card.tsx`, `scene-create-dialog.tsx`,
  `scene-editor.tsx`; `scene-list.tsx` removed).

### Fixed

- **A player can remove their own sheet from the table.** The own PC card
  gained **Remove from table** with a confirmation. It sends the remaining
  grants as the full `PUT /api/parties/{id}/grants` list with `If-Match`, and a
  `409 grants_conflict` tells the user the sheet was not removed and refreshes
  the table instead of silently overwriting another window.
- **The GM manages NPC access like a player grant.** The roster header button
  becomes **NPC & access** when the GM has own NPCs, an NPC card shows the
  granted access mode, and the NPC dialog keeps `mode`/`permissions` editable
  for a hidden NPC — the explanation that players do not see it yet sits above
  the fields instead of replacing them.
- **A player’s Scenes tab and the display-link status stay fresh.** The player
  tab now polls the opened scenes and the selected scene every 4 s (paused in
  the background, like the other table panels) and offers a retry when a scene
  fails to load; the shared “Table screen” block polls its status every 10 s, so
  a link revoked from another tab stops looking active without a reload.
- **Table cards count only what the viewer can see.** `memberCount`,
  `grantCount` and `activeGrantCount` in `PartyView` now come from the same
  visibility matrix as the roster and the Members tab, so a player no longer
  sees hidden NPCs and other players’ sheets in the header while the tabs show
  fewer.
- **The GM’s table-screen panel no longer calls a dead link active.**
  `GET /api/parties/{id}/display` now returns `state` (`none`, `active`,
  `stale`, `expired`, `archived`, `blocked`) and reports `active: false` when
  the table is archived, the owner is blocked or the link has expired, so the
  Scenes tab asks for a new link instead of offering a copy/open that answers
  `404`. The status stays readable on an archived table for the restore path,
  and a stale link (the instance secret changed) still works by hash but is
  reported as `stale` without an address. `API_VERSION` is 1.6.0 (additive
  field).
- **The turn highlight stays visible next to HP.** The gold ring of the active
  turn now sits between the token and the HP ring instead of under it, so a
  token with `showHp` keeps its turn marker.
- **Several sheets of one player no longer collide on the TV party panel.**
  `DisplayPartyCardView` gained `characterId` and the card key is
  `memberId:characterId`, fixing the duplicate-key console error after the
  panel started listing every PC grant.
- **Players only get a card for another person's sheet.** A players-visible NPC
  or another player's grant no longer opens a full sheet: `GET
/api/parties/{id}/characters/{memberId}/{characterId}` answers `403
summary_only` for any grant that is not the caller's own sheet, and the roster
  shows those entries as `summary` (the plugin visit card stays). The GM still
  reads grantees' sheets by grant.
- **The GM opens own cards even from a “Summary only” grant.** A card of the
  viewer's own sheet (the GM's NPC, a player's PC) always offers **Open sheet**
  to the editable sheet; the grant mode stays informational on the card.
- **The TV lists the whole party and draws HP on PC tokens.** The party panel
  includes every PC grant of the table, not only the active sheet, and a linked
  PC token with `showHp` takes its vitals from the same `partySummary` allowlist
  as its card, so the HP ring works for the players' characters in the scene.
- **The TV page is rate limited and survives a busy link.** The proxy limits
  `/display/<token>` to 30 loads per minute per IP (the token resolution walks
  the table directory), answering `429` with `Retry-After` and the same
  `noindex`/`no-referrer` headers; metadata and the page share one resolution
  per request. The client pauses on `429` instead of calling it “reconnecting”,
  stops polling after `404` and keeps the last frame otherwise.
- **Condition tooltips reach the TV.** The public payload keeps the plugin’s
  free-text `title` on an NPC/enemy condition, so the “+N” critical-wound badge
  opens the full list the contract promises (`docs/parties.md`, API docs and
  OpenAPI updated).

- **Mouse wheel zooms the scene viewer.** The read-only canvas no longer hides
  the wheel target behind `pointer-events-none` in the viewer, so wheel zoom
  works without scrolling the page; the GM also gets an **Edit** button in the
  viewer header (`scene-canvas.tsx`, `scene-viewer.tsx`).
- **Negative HP is shown honestly on the table screen.** `hpFromVitals` keeps
  the parsed negative value instead of clamping it to zero, so a Dark Heresy
  character below zero reads `-5/20`; the TV number turns destructive while the
  bar/ring stays empty (`display-view.ts`, `display-panels.tsx`).

## [0.44.0] - 2026-12-12

### Added

- **Scenes open as a gallery, then a full-screen editor.** The table’s Scenes
  tab lists scene cards with SVG previews, folders, counts and an “on screen”
  badge; previews load lazily. A card opens a read-only full-screen viewer
  (zoom, fit, Esc). The **Edit mode** toggle (GM only, not archived, not on a
  phone) reveals the scene list with folders/order and opens the editor in a
  full-screen overlay above the app.
- **Full-screen editor shell**: portal, `aria-modal`, focus trap, locked page
  scroll, save state, undo/redo, Save and Done; closing by Done/Esc/Back saves a
  dirty draft first and keeps the editor open on conflict/error. The right
  panel has **Properties / Scene / Turns** tabs; the display link lives on the
  Scene tab.
- **Mixed multi-selection**: a marquee picks shapes and tokens together,
  Shift-click toggles one object, the group has a shared bounding box and can
  be moved (grid-snapped, clamped), duplicated, deleted, re-layered and given a
  surface role (layer and role are shape-only).
- **Token panel and on-map editing**: HP bar and manual vitals for unlinked
  tokens, type, size, opacity, linked sheet with “Open sheet”, token layer
  order, visibility switches; double-click a label to edit it in place,
  double-click a rectangle/ellipse for a small X/Y/W/H + role panel right on the
  map; arrow keys nudge the selection (Shift for a larger step).
- **Tablet layout**: the properties panel becomes a slide-over opened from the
  header, editor controls get 40 px touch targets; the phone keeps the gallery
  and the read-only viewer.

### Changed

- The 60-second safety autosave remains and is named in the editor status; a
  dirty draft is additionally saved when the editor closes.
- Editor screenshots and baselines now cover the gallery, viewer, editor,
  token panel, on-map shape panel, marquee group, tablet slide-over and the
  dark/warm themes; the viewer and editor are checked with axe
  serious/critical.

### Fixed

- Focus no longer escapes the full-screen editor or viewer with Tab; the avatar
  mask in overlay screenshots no longer paints a magenta block on dark themes.

## [0.43.0] - 2026-12-12

### Added

- **Tables and the public screen are part of the data-exchange format.** Export
  format **4.1** carries scenes (primitives, tokens, folders, initiative, active
  scene), every table visibility flag and archived sheets; the backup and the
  right-of-access export include archived sheets, and an import restores them as
  active with an `archived_restored` warning. The import parser also checks that
  the game edition is installed and enabled (`table_module_*`) and applies a
  5-requests-per-minute rate limit.
- **Non-mutating invite preview.** `GET /api/parties/join?code=` returns the
  table name, edition, join-time default access and `alreadyMember` for
  `/join/<code>` without consuming the code or creating a membership.
- **Table screen polling at 4 s.** The card, roster, documents, journal and
  invites reload through one `use-party-polling` hook: only while the tab is
  visible, one request in flight, `If-None-Match`/`304`, `AbortController`,
  `401` → sign-in and `403`/`404` → access error.
- **What the GM sees.** A player's table overview lists their sheets with the
  grant mode and the sections opened to the GM, with a shortcut to the access
  dialog. The roster gains a per-player filter, and the GM notes panel gains
  note templates (session, NPC, location, secret).
- **Default access when creating a table.** The creation wizard offers the
  access preset (default “no personal”) instead of an implicit server default.
- **Warnings before binding.** The grants dialog warns about a sheet already
  used by another table at selection time; `/join` shows the second-table
  warning after joining.
- **API:** `If-Match` on `PATCH /api/parties/{id}` (optional, `409
rev_mismatch`; invalid header `400 invalid_if_match`), `API_VERSION` 1.5.0.
  The edit dialog sends the table revision and reports a conflict instead of
  overwriting another window's edit.

### Changed

- **Legal texts revised (edition 2026-12-12).** The privacy policy and terms now
  describe tables, grants, GM notes, handouts, the session journal, scenes, the
  public screen bearer link and request logs, their recipients and retention;
  the false “no one else receives the data” claim is gone. `PRIVACY_VERSION`
  and `TERMS_VERSION` are `2026-12-12`, so the next sign-in asks for the current
  edition; `docs/deployment.md` warns operators who replace the built-in texts.
- **The profile-menu requirement is withdrawn.** Tables are reachable from the
  dashboard and `/tables`; the first-run text no longer promises a profile-menu
  item, and the archived concept/plan documents carry a revision note.
- **Docs and release history.** Architecture, security invariants, parties,
  data storage, API map, decisions (600-point scene budget, not 5000), testing
  map and the feature README are in sync with the code. The CHANGELOG restores
  the lost `[0.39.0]` section and states that 0.39.0–0.42.1 were internal
  milestones without signed tags, while 0.42.2 is defective and corrected in
  0.42.3.
- **Touch targets:** list and document-action icon buttons are 40×40 on phones;
  the archived-table view switches back without a reload.
- **Scenes internals:** `scenes.ts` is split into a file/version service, a
  validation module and shared errors; scene validation and the migration are
  covered separately. The remaining large UI/OpenAPI files are tracked in the
  backlog.

### Fixed

- Scene v1 records migrate to flat v2 primitives instead of being quarantined;
  the folder move sends a quoted `If-Match`; a save in flight no longer loses
  edits made meanwhile, and a scene/tab switch keeps the draft in session
  storage.
- `__proto__`/`constructor`/`prototype` keys are dropped from imported JSON;
  revoked grants are removed when a sheet is purged or hard-deleted; restoring
  a party from the trash checks the 20/50 quotas; the party directory is
  checked against its own byte quota; expired invites are swept on startup.
- Secret-bearing paths (`/share`, `/display`, `/join`) are redacted from request
  logs; `/join` and `/display` send `noindex`/`no-store`/`no-referrer`.

### Security

- The public display link is denied for archived tables and blocked owners;
  request logs carry no bearer tokens; the invite-key fallback risk (a data-dir
  copy enables offline code brute force) is documented with the recommendation
  to set `DCS_INVITE_KEY` outside the data directory.

### Tests and CI

- ETag/`304` tests for the table list, card and roster; `PATCH` `If-Match`
  matrix; display `429`; security acceptance suites (IDOR, roster, join, docs,
  archive, quotas, trash, invites) — 59 tests green.
- CI runs `verify` on pull requests and pushes, visual `@fast` on pull requests
  and the perf gate nightly; Playwright retries are reduced to 1. Visual
  baselines for the dashboard, docs, table screen and archived table are
  updated.

## [0.42.3] - 2026-12-12

### Fixed

- **Moving a scene into another folder works now (0.42.2 correction).** The
  0.42.2 entry below described the intended header fix, but the change was
  never applied: the folder `PATCH` still sent `If-Match: <rev>` without quotes
  and the server answered `400 invalid_if_match`. The header is now built by a
  single helper used by both the scene save and the folder move, and a unit
  test fails if the quotes are dropped.
- **Scenes created in 0.40.0 (schema v1) are readable again.** The v1→v2
  migration produced a nested `geometry` while the normalizer expects a flat
  primitive, so existing scenes were quarantined instead of upgraded.
- **Unsaved scene edits survive a save in flight.** The PATCH response
  overwrote the draft with the sent snapshot, silently discarding edits made
  during the request; only `rev`/`updatedAt` are merged into the current draft
  now.
- **Switching a scene or a table tab keeps the draft.** Leaving a scene with
  unsaved changes asks whether to save first, and an unmounted editor restores
  its draft from `sessionStorage` when the same revision comes back.
- **Clearing a scene folder is saved.** The save body omitted `folder` for an
  empty value, so the server kept the previous folder; it now sends
  `folder: null`.
- **Deleting a character removes its party grants after the trash.** The
  revoke helper existed but was not called from production code, so dangling
  grants stayed in rosters and quota counters.
- **Display tokens and invite codes no longer reach request logs.** The request
  logger redacts `/display/*`, `/api/display/*` and `/join/*` like `/share/*`.
- **`/join`, `/display` and `/tables` are closed from indexing.** Token pages
  also send `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- **Import cannot create a table for a disabled, hidden or unknown edition.**
  The catalog check used by `POST /api/parties` is applied to the owner-table
  import as well.
- **Restoring a table from the trash respects the 20/50 quotas** instead of
  letting a delete → create → restore cycle exceed them.

### Security

- Request logs no longer contain bearer display tokens or invite codes.

### Documentation

- `docs/parties.md` — scene draft guard and folder clearing.

## [0.42.2] - 2026-12-12

> **Correction (0.42.3):** this entry described the intended fix, but the
> header change was not applied in 0.42.2 — the folder move still failed with
> `400 invalid_if_match`. The actual fix is in 0.42.3.

### Fixed

- **Dragging a scene into another folder now actually moves it.** The
  cross-folder PATCH sent `If-Match: <rev>` without the required quotes; the
  server could not parse the ETag, rejected the folder update, and the list
  showed “Could not save the scene” while the scene stayed in place. The header
  is now `If-Match: "<rev>"`, matching the normal scene save, and the list
  refreshes the scene revision from the PATCH response.

## [0.42.1] - 2026-12-12

### Fixed

- **Scene drag and drop is actually wired.** The editor never passed the
  reorder callback to the list, so no drag handles were rendered and dragging
  did nothing. The list now receives both reorder and move callbacks.
- **Scenes with the same folder are grouped together.** The list used to emit a
  header only when the folder changed between neighbours, so an interleaved
  order printed “ПЕРВАЯ ГЛАВА” twice. Scenes are now grouped by folder
  (first-seen folder order) and all items of one folder are contiguous.
- **Dropping a scene onto another folder moves it there.** Cross-folder drop
  patches the scene `folder` (`If-Match` on the summary rev) and then saves the
  new order; dropping on a folder header moves it to the end of that folder,
  dropping on a row inserts it before that row. Same-folder drops only reorder.

## [0.42.0] - 2026-12-12

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md) and
[`dh2`](src/games/dh2/CHANGELOG.md) changelogs.

### Added

- **Scene folders, drag reorder and “last scene” memory.** The GM list can
  group scenes by an optional folder (`folder`, up to 40 chars, edited in the
  scene inspector), drag scenes into a saved order (`PUT
/api/parties/{id}/scenes/order`, `sceneOrder`, `scenesRev` bumped) and returns
  to the last scene opened in this browser (per table; the order and folders
  stay server-side). The scene cap grows to **50**.
- **Initiative is grouped by token kind.** Rows are grouped under
  “Players / Enemies / NPCs” headings with fixed-height rows and a fixed value
  column, so the list stops jumping while values change.

### Changed

- **The TV map lost its header strip.** The scene name/grid line above the map
  is gone; grid size and scale moved to the bottom-right corner next to the
  surface legend (grid is still configurable in the scene settings).
- **The scene point budget is 600 per scene** (was 5000), matching real table
  maps and keeping the editor responsive; all limits and docs updated.
- **“HP hidden” is no longer printed** on TV stage cards when a token keeps its
  HP hidden — the absence of the bar is enough.

## [0.41.9] - 2026-12-11

### Changed

- **One identity colour everywhere.** The profile avatar, the members list,
  the TV party card and the PC token now use the same seed — the login — instead
  of `displayName` or the internal `memberId`. The server computes the colour
  and exposes it as `color` in member/party-card/display-token views and as
  `memberColor` in the roster; the editor receives a `memberId → color` map and
  paints PC tokens with it. `username` and `uid` still never leave the server
  (D45). NPCs stay green and enemies stay red because that is a role, not an
  identity; older scenes without a colour map fall back to the previous
  deterministic hash for one render.
- Visual baselines for the TV, editor, player scenes and table member screens
  are regenerated with the unified colours.

## [0.41.8] - 2026-12-11

### Fixed

- **A scene with a linked NPC/enemy can be saved again.** The token inspector
  stored `memberId` for every roster link, but the server allows it only for
  `pc` tokens; a scene with an enemy or NPC linked to a sheet therefore failed
  the whole PATCH (`memberId is allowed for pc tokens only`) and the editor
  showed just “Could not save the scene”. Linking now writes `memberId` only
  for PCs (NPCs/enemies are linked by `characterId`), the select still shows the
  linked sheet through the roster, and the save body strips a stray `memberId`
  from old drafts as a safety net. Unit tests cover the enemy/NPC link and the
  sanitized body.

## [0.41.7] - 2026-12-11

### Fixed

- **The players’ “Table screen” row no longer depends on public scenes.** It
  used to render only after the player got at least one visible scene, because
  the empty-state screen returned before the link card. The row is now rendered
  in both states and its visibility is decided only by the display-link check
  (`active`, not revoked/expired, table not archived, owner not blocked) — a
  scene shown to players is a different permission and no longer gates the
  screen link.

### Added

- **Dashed contours on every shape, with a spacing control.** `dash` and
  `dashSpacing` (1–10 line widths, default 2) are part of the shape schema for
  rectangles, ellipses, polygons and polylines; the inspector shows the switch
  and spacing for any selected shape (useful for thick hazard/wall outlines),
  while line thickness stays polyline-only. OpenAPI and validation updated.
- **Canvas edge zone.** The map is inset by 14 px inside the editor viewport,
  so resize/move handles at the very edge of the grid stay grabbable instead of
  being clipped; zoom-to-fit accounts for the inset.

### Changed

- **New scenes start at 24×16 cells, 1 m per cell** (was 5 ft). The maximum grid
  grows to 24×24 rows/columns; docs and server tests updated.

## [0.41.6] - 2026-12-11

### Fixed

- **Initiative now saves.** The client save body forgot the `initiative` field,
  so toggling the tracker changed the draft but the PATCH never carried it and
  the TV never saw it. The body builder is extracted and unit-tested together
  with visibility; enabling the tracker and pressing Save now persists round,
  turn and entries.
- **Duplicate player tokens.** Ctrl/Cmd+D (and the Duplicate button in the
  token inspector) now duplicates the selected token — including PC tokens —
  with a half-cell offset, a new id and the same link/size/HP; previously only
  primitives could be duplicated.

### Added

- **Dashed lines.** Polylines (walls, paths) have a “Dashed line” switch in the
  inspector; the flag is part of the scene JSON (`dash: true`) and is rendered
  with the same thickness control.
- **Grouped invite code.** The 8-character code is displayed as `KSKK-XQG4`
  (four plus four) everywhere — invite dialog, named invites and the
  `/join/<code>` page; input still accepts it with or without hyphens, spaces
  and lowercase, and the join placeholder shows the same shape.

## [0.41.5] - 2026-12-11

### Added

- **Players can open the table screen from the Scenes tab.** While the GM
  keeps the display link active, the read-only Scenes tab shows a compact
  “Table screen” row with an “Open screen” button; revoking the link, expiry,
  archiving or a blocked owner hides it. The new member endpoint
  `GET /api/parties/{id}/display/visible` returns only the path (never the
  management actions), and `docs/security.md` records that the bearer token is
  shared with every party member by design (D44).

### Changed

- **The GM display-link block is a compact row.** Status, truncated address,
  copy/open buttons and reissue/revoke icons now fit in one ~44 px line
  instead of a multi-line card with long hints; expiry and hints moved to
  tooltips, confirmations stay in dialogs. The editor regains vertical space
  without hiding the link.

## [0.41.4] - 2026-12-11

### Added

- **Labels can be dragged and scaled.** Clicking and dragging a label moves it
  like any other primitive; a corner handle scales the text, and the inspector
  has an explicit “Label size” field (0.5–3, default 1). Hit-testing, selection
  bounds and the inline editor account for the scale.
- **Initiative shows why it is not on the TV yet.** When the tracker is enabled
  but the scene has unsaved changes, the panel shows a warning with a Save
  button; when the scene is not the active one, it explains that the TV shows
  initiative only for the active scene and offers “Show on screen”.

### Changed

- **HP is a ring around the token, not a bar under it.** On the map the token
  circle gets a track ring and a coloured progress arc (same high/mid/low tones)
  around it; the label below is no longer overlapped. Stage cards keep their
  horizontal bars.

## [0.41.3] - 2026-12-11

### Changed

- **The display link is short enough to type on a TV.** The token is now 16
  Crockford base32 characters in four groups (`ABCD-EFGH-JKMN-PQRS`, 80 bits)
  instead of 43 base64url characters; the server accepts the code with or
  without hyphens and in any case. Legacy 43-character links keep resolving
  by their stored hash until they are reissued. `docs/security.md` explains
  the strength trade-off (80 bits plus the public rate limit).
- **The TV header shows the game and the edition.** The game name from the
  plugin manifest sits above the table name, the edition stays in the meta
  line, and the game mark is now a link to the app home page.

### Added

- **Mobile scrolling on the display screen.** The TV layout stays fixed at
  `h-dvh`, but on a phone the screen is a vertical scroll container now, so
  the party/stage panels below the fold are reachable.
- **Limits are visible while editing.** The scene list shows `used / 20`
  scenes and blocks “New scene” at the cap; the editor status bar shows
  shapes/tokens/points against the server limits and disables Save (with a
  warning) when the scene is over budget.
- **“Clear map” in the GM editor** removes shapes and labels after a
  confirmation while keeping tokens, initiative and the scene itself.
- **The map panel is filled with the scene background** (stone/paper) on the
  TV and in the editor, including the empty margins around the grid.
- **The wake lock is re-armed on the first touch/key press** on TV browsers
  that reject a lock requested without a user gesture.

### Fixed

- **The map no longer “disappears” at some zoom/pan positions.** Panning is
  clamped so at least 40 px of the scene stays visible; wheel zoom, toolbar
  zoom and Space/middle-button pan all keep the scene on screen and Fit resets
  the view.

## [0.41.2] - 2026-12-11

### Added

- **Per-scene initiative.** Each scene now carries its own turn tracker
  (`enabled`, `round`, `turnTokenId`, `entries` of `{tokenId, value}`) in its
  JSON. The GM editor has an initiative section: enable/disable without losing
  values, edit rolls, make any row current, step to the next/previous turn
  (wrapping the round), reset the round, remove participants and add hidden
  tokens. Enabling fills the list with the scene’s visible tokens. The TV
  payload reads the tracker of the active scene, filters rows by visible
  tokens and shows nothing when the scene has it disabled; `party.initiative`
  remains only as legacy 0.40 data.
- **Zoom and pan in the scene editor.** Mouse wheel zooms to the cursor
  (50–400 %), toolbar buttons zoom in/out and fit to view, and the field can be
  panned with the middle button or Space+drag. Zoom is remembered per scene for
  the editor session (not stored in JSON), and click/handles stay accurate at
  any scale.
- **Line thickness and manual token vitals.** Polylines (walls, lines) got an
  editable `width` (0.1–2 cells, default 0.24). Tokens without a linked sheet
  can take manual current/max values under the neutral “HP / Wounds” label
  (the core stays free of game editions), and the TV shows the usual bar only
  when “Show HP” is on.

### Fixed

- **Ctrl/Cmd shortcuts work on any keyboard layout.** Scene editor actions now
  use `event.code` (physical key) instead of `event.key`: Ctrl+S saves and
  Ctrl+Z/Ctrl+Y undo/redo on a Russian layout as well.
- **Opacity 1 is fully opaque.** Role-based base translucency was removed:
  floor/water/hazard fills no longer stay semi-transparent at `opacity: 1`;
  lower the opacity to see the grid through a shape.
- **The canvas hint follows the scene grid.** It used to hardcode “5 ft”; the
  hint now interpolates the scene unit and cell size.
- **The “Live” indicator is visibly pulsing.** The dot itself flashes
  (opacity .3 → 1) and a larger contrast ring expands on each sync; the
  stronger variant fires on new data. Reduced-motion still disables it.

## [0.41.1] - 2026-12-11

### Changed

- **The “Live” indicator now pulses on sync.** The green dot gives a soft
  one-shot pulse on every successful display poll (including `304`) and a
  stronger, slightly longer pulse when new data actually arrived
  (`sync.strong`). The pulse is pure CSS, restarts via a React key and is
  disabled under `prefers-reduced-motion`; the `role="status"` text still
  changes only with the connection state, so screen readers are not spammed.
- **The TV header controls are aligned.** Language, the theme group and the
  fullscreen button are all 32×32 px now (the theme group keeps a 32 px outer
  frame with 28 px inner buttons and 16 px icons), with equal spacing and
  `shrink-0`, so the row no longer looks ragged at TV scale.

## [0.41.0] - 2026-12-11

### Added

- **Scene schema v2 and a real drawing toolkit.** A scene primitive is now a
  geometry (`rect | ellipse | polygon | polyline`) plus a surface role
  (`floor | wall | door | water | hazard | decor`), an `opacity` and an optional
  zone label; labels are a separate point with text. Tokens are 1/2/3 cells and
  may be translucent. v1 scenes are migrated on read (floor/water/hazard →
  polygon, wall/door → polyline) and saved back as v2; a file with a newer
  schema is neither quarantined nor overwritten. The editor gains geometry
  tools, a surface-role picker, drag and corner resize of shapes, Shift+click
  multi-selection, z-order buttons, opacity, duplicate, copy/paste
  (`Ctrl/Cmd+C/V/D`), click-to-build polygons/lines, and inline label editing
  on the canvas.
- **Merge/Subtract.** Two or more selected closed shapes can be united or
  subtracted; the operation is computed once on the client with the MIT
  `polygon-clipping` library and stored as ordinary polygons, so no live-CSG
  tree reaches the server. Inner holes are preserved as polygon `holes` and
  rendered with `fill-rule: evenodd`.
- **Players’ Scenes tab.** Each scene has a `visibleToPlayers` flag (default
  off). Players see a read-only list of the scenes the GM opened and can view
  any of them; the server returns a separate allowlist view with hidden tokens
  and `showHp: false` vitals filtered, and an unopened, unknown or foreign
  scene answers the same `404`.
- **Scene save model.** Explicit Save button and `Ctrl/Cmd+S`, a dirty/saving/
  saved indicator, a 60-second safety autosave and a save-on-page-hide
  attempt; saves are queued (one PATCH in flight) and always carry the server
  revision, so rapid edits no longer produce false `409` conflicts. A real
  conflict opens a dialog to load the server version or keep the local one.

### Changed

- **Display link is recoverable.** The bearer token is derived as
  `HMAC-SHA256(secret, 'display:token:<partyId>:<createdAt>')`; `party.json`
  still keeps only its SHA-256, but the owner-GM can see the same link in the
  panel at any time. Rotation changes the issue time, revocation removes the
  record; if the instance secret changed, the panel reports that the link
  cannot be reproduced and offers a reissue. The “Player screen” block moved
  from the per-scene inspector to the table level: one link per table, the
  active scene is still chosen by the GM.
- The scene map no longer captures the pointer or lets the browser select its
  text, so dragging a token does not select its name; `source map` colours now
  also cover the `decor` role.
- TV polling keeps its `ETag`/`304` behaviour; unchanged payloads still cost
  no body, and the screen updates in place without a page reload.

### Fixed

- False “Scene changed in another window, reload” banners during active
  editing (stale revision in the draft instead of the last server answer).
- Scene labels could not be moved and their text could not be edited on the
  canvas.
- The display link could not be shown again after reloading the panel.

### Security

- The display token is recoverable by the owner-GM from the instance secret;
  the security boundary is now the secret (`DCS_INVITE_KEY`, recommended and
  kept outside the data directory, or the session secret). A copy of
  `party.json` still does not open the screen. Existing random links keep
  working by their stored hash but cannot be re-derived.
- The players’ Scenes tab is a server-side allowlist: hidden tokens, NPC HP
  without `showHp`, uids, notes and full sheets never leave the server.

## [0.40.0] - 2026-12-11

### Added

- **Vector scenes per table.** A GM keeps several locations
  (`parties/<id>/scenes/<sceneId>.json`): a 24×16 cell grid, fixed primitives
  (floor, wall, door, water, hazard, label), up to 300 primitives and 64 tokens
  (`pc | npc | enemy`, 1 or 2 cells, visibility and `showHp`), one active scene
  per table. Scene writes are validated on the server (grid, points, snapped
  coordinates, total limits) and saved with a per-scene `If-Match`; scene edits
  bump `party.scenesRev`, not the party `rev`.
- **Scenes tab in the table screen** (GM only, `?tab=scenes`): scene list, SVG
  canvas with select/drag/draw tools, 0.5-cell snapping, inspector for the
  scene and the selected token or shape, undo/redo, keyboard delete, autosave
  on pause, one-click "Show on screen". The phone view is read-only.
- **Read-only display link.** The owner-GM issues, rotates or revokes a bearer
  link; the 32-byte token is shown once and only its SHA-256 is stored in
  `party.json`. `GET /api/display/<token>` returns a public allowlist payload
  (table name/edition/last session, the active scene without hidden tokens, PC
  vitals from `partySummary`, visible NPC/enemy summaries only with
  `showHp: true` and a players-visible grant, and initiative rows of visible
  tokens) with an `ETag`, rate limiting and `no-store`/`noindex`/`no-referrer`
  headers. Any refusal — unknown, revoked, expired, archived or blocked owner —
  is the same `404`.
- **`/display/<token>` screen** for a TV or tablet: full-bleed layout without
  the site header, map, party panel, "on stage" panel and initiative strip,
  RU/EN switch, the three global themes (light/dark/warm), fullscreen, Screen
  Wake Lock and polling every 2.5 s (a `304` keeps the current frame); a
  revoked link switches the open screen to an "unavailable" view.

### Changed

- `party.json` gains optional `scenesRev`, `activeSceneId`, `display` and
  `initiative`; records written before 0.40.0 are read with defaults, so no
  schema version bump and no migration are needed.
- Table tabs are addressable for `?tab=scenes` (GM only; a player's deep link
  falls back to Overview).

### Security

- Hidden scene tokens and `showHp: false` vitals are filtered on the server
  before the display payload leaves; the allowlist never includes uid, email,
  GM notes, handouts, journal, documents, full sheets or the token hash.
- The display endpoint is rate limited per IP, marked `noindex`/`no-referrer`
  and never cached; the editor validates every merged scene server-side, and
  the display token cannot be recovered from disk.

### Documentation

- `docs/api.md` (scene and display endpoints), `docs/data-storage.md` (scenes
  directory, `display`/`initiative` fields), `docs/security.md` (display link
  threat model), `docs/parties.md` (the `/display/<token>` route),
  `docs/ui-contract.md` (map content palette), `docs/testing.md` (visual
  coverage), `docs/decisions.md` (D39, D40) and the OpenAPI document.

## [0.39.5] - 2026-12-11

### Added

- Table tabs are addressable: `?tab=overview|characters|notes|handouts|journal|members|settings`,
  a reload and a deep link keep the tab, an unknown or role-forbidden tab falls
  back to Overview, and switching tabs does not add browser-history steps. The
  single header back arrow follows the trail (cold entry → `/tables`, from the
  dashboard → dashboard, from the archive → archive); the duplicate "Back to
  tables" button in the content is gone.
- The GM header has **Record session**: it opens the journal with the
  new-session form prefilled with today's date. `?tab=journal&session=new`
  opens the same state and is consumed when the form closes.
- The PC and NPC dialogs share one access editor (full sheet or summary plus
  the allowed sections). Summary only hides the section checkboxes and
  explains why; a hidden NPC shows an explanation instead of the editor; the
  existing choice is kept. **Remove from table** now works for NPCs too.
- Handouts choose their audience: all players or selected players, with an
  empty selection refused. The card shows **Everyone** or **Selected (N)**.
- The invite dialog offers three default-access presets (Full sheet, Without
  personal, Visiting card) that change `settings.defaultGrant` only for new
  grants, lists who already joined, and keeps the active common code, link and
  QR visible after a reload with **Revoke** and **Reissue** (both confirmed).
  Codes issued before this release keep working but are reported as not
  displayable, so the GM issues a new one to see it.
- Named one-time invites in a separate `parties/<id>/invites.json` (v1):
  `POST|GET /api/parties/{id}/invites` and `DELETE .../{inviteId}`, label
  1–40 characters, one-time code shown once (only its HMAC is stored), statuses
  `pending | accepted | expired | revoked`, up to 20 active per table. Joining
  accepts the common code and any pending named code; a named join marks the
  invite accepted in the same critical section and does not consume the common
  code's uses.
- **Members** rows show the profile avatar, name, role, a "you" badge and the
  join date. A player can **Leave table**, the GM can **Remove** a player: the
  membership and that member's grants are removed, the sheets stay with their
  owner. The rule also applies to an archived table (read-only covers content,
  not membership); the GM cannot leave or be removed.
- A GM **Settings** tab with roster visibility, other players' characters,
  handouts and journal, plus the default access for new grants. Old
  `party.json` files are read with defaults (other characters hidden, handouts
  and journal visible). The server enforces the same switches: a player gets
  `403 handouts_disabled` / `403 journal_disabled`, and another player's full
  sheet stays `403`; their cards are shown read-only only when both the roster
  and the other-characters switch are on.

### Fixed

- The keyboard reorder visual scenario no longer counts one character twice:
  the sortable wrapper and the card inside both carry
  `data-testid="character-card"`.

## [0.39.4] - 2026-12-10

### Fixed

- A table moved to the trash now really appears in **Trash** on `/archive` and
  can be restored by its owner (`GET /api/parties/trash`, `POST
/api/parties/trash/{id}/restore`). Before, the action only removed the
  directory from `data/parties` and the UI had no list or restore, so the table
  looked lost until the operator restored it.
- The archive tabs follow the useful order **Characters → Tables → Trash**;
  deep links stay `?tab=archive|tables|trash`.

### Added

- The trash tab lists the owner's deleted tables with `deletedAt`/`expiresAt`
  and a **Restore** action; foreign or expired entries stay hidden. The
  OpenAPI and `docs/api.md` describe both endpoints; `docs/parties.md` now says
  the owner restores a trashed table, not only the operator.

## [0.39.3] - 2026-12-10

### Added

- A GM adds their own sheets to the table as **NPC**: `PUT
/api/parties/{id}/npcs` replaces only the GM's `kind: npc` grants, and
  `visibleToPlayers` hides an NPC from players while keeping it in the GM
  roster. The table screen gets **Add NPC** and a one-click visibility switch
  on each GM-owned NPC card.
- The player's **Characters & access** dialog edits the access of an attached
  sheet: **full sheet** or **summary only**, and the notes, sheet-notes,
  backstory and quests sections. **Remove from table** unsets the grant; the
  same dialog opens during the join flow and from the player's own card after
  it.
- **Join by code** is available from the **Tables (N)** popover in a sheet
  header: it opens the existing `/join/<code>` confirmation, and the sheet can
  be attached from the table.

### Changed

- `PUT /api/parties/{id}/grants` keeps its shape; the new NPC collection is a
  sibling endpoint with the same `If-Match: <grantsRev>` contract, 8 MiB body
  limit and edition/ownership checks. OpenAPI and `docs/api.md` describe it.

## [0.39.2] - 2026-12-10

### Changed

- The character and table creation wizards share one action pattern: a
  `CreateStepHeader` with the step title, explanation and **Back** on the right,
  and a bottom-right `CardFooter` with **Cancel** (outline) and the primary
  **Create character** / **Create table** button. The table wizard no longer
  keeps a second back button next to the submit or puts the primary action on
  the left, and every game's create form aligns its footer the same way.
- The dashboard's dashed **Create table** and **Create character** tiles are
  one component now: the same border, hover colour, icon and height, with
  parallel labels. The game/edition chip on a table card uses the same
  `EditionBadge` as a character card, so the same pair of names looks identical
  in both sections.

## [0.39.1] - 2026-12-10

### Added

- A player attaches their own sheets to a table from the table screen: the
  **Add character** action (roster toolbar and empty state) opens the list of
  the caller's sheets of that edition, saves the selected set through
  `PUT /api/parties/{id}/grants`, and keeps the `mode`/`permissions` of grants
  that already exist. After joining by code the table opens on the characters
  tab with the same action, so a new member is not left without a way to add
  a character.
- The owner-GM edits the table name and description from the table header
  (**Edit table**, `PATCH /api/parties/{id}`). The edition stays immutable;
  an archived table hides the action.

### Fixed

- Read-only sheets — both the table view through a grant and a guest
  `/share/<token>` link — no longer leave action buttons clickable: damage,
  heal, rest, experience, point steppers, spell slots and Select triggers are
  disabled, while tabs, collapsible sections, popovers and dialogs stay
  usable.

## [0.39.0] - 2026-12-10

### Added

- Tables archive in the core (plan P3): the owner-GM archives and restores a
  table with `POST /api/parties/{id}/archive` and
  `POST /api/parties/{id}/restore`. A repeated call answers
  `409 party_already_archived` / `party_not_archived` instead of a silent
  success, a player gets `403 gm_required`, a non-member `404`, and the
  server-only `archivedBy` never leaves the server. `GET /api/parties` keeps
  `?archived=1` as the archived list next to the active one.
- An archived table is read-only for both roles: settings, invite issue and
  revoke, grants, notes/handouts and journal writes answer
  `403 party_archived`; an invite code issued before archiving cannot join and
  cannot be reissued until restore. Reads stay open: the card, roster,
  journal, handouts and the sheet through a grant. There is no display
  endpoint yet, so archived display is unavailable by absence, not by a flag.
- `/archive` gains the third **Tables** tab (`?tab=archive|trash|tables`):
  cards with the caller's role, edition and archive date; the owner restores a
  table or moves it to trash after a confirmation, a player gets a read-only
  open and the note that the GM restores it; the tab keeps its count, empty
  state and retry on a load error. The owner also archives an active table from
  its card on `/tables`: the owner action next to **Invite** opens a
  confirmation, the card leaves the active list and the archive badge grows.
- `/tables` shows only active tables and links to the archive with an
  **Archive (N)** badge; `/tables?archived=1` stays as a read-only deep-link
  list. The dashboard does not list archived tables.
- Raised list surface for the dashboard and `/tables` cards: the semantic token
  `--card-raised` in light, dark and warm, opt-in through
  `data-card-surface="raised"`; archived party cards use the muted surface.
  Party cards take the edition accent (`data-card-accent`, the same
  `gameAccentCss` variable as sheets) only when the admin allows the game theme
  and the player's personal settings keep it on.
- Party trash: `DELETE /api/parties/{id}` keeps the directory in
  `.trash/parties/<id>-<timestamp>/` with a versioned `meta.json` for 14 days;
  `cleanupExpiredTrash` removes expired copies and reports a party counter,
  never touching an archive. Account deletion cascades into parties: owned
  tables move to the trash, the uid's membership and grants are removed from
  other owners' parties. The operator script gains `list-parties` and
  `restore-party`.
- Tests and docs: `tests/unit/api/party-archive*.test.ts`, `parties-trash` and
  `parties-cascade`, the IDOR matrices (`tests/unit/api/party-idor-read.test.ts`
  and `party-idor-write.test.ts`), the invite rotation/limit/boundary cases
  and the `restore-party` CLI suite; the `table-archive` visual spec plus the
  archive-tab scenarios; `docs/parties.md`, `docs/api.md`,
  `docs/data-storage.md`, `docs/security.md`, `docs/testing.md` and
  `docs/ui-contract.md` describe the archive, the trash and the read-only
  matrix.
- `GET /api/export?tableId=` exports one owner-GM table as a portable table
  (settings, the owner's grants, GM notes, handouts and journal). A table card
  on `/tables` gains **Export table** with a GM-notes warning; the file is
  `dcs_table_<name>_<date>.json` in the 4.0 envelope. A member gets
  `403 gm_required`, a non-member `404`; no uid, member ids or invite hash is
  written.
- `POST /api/import` imports a 4.0 envelope (character, table or backup;
  3.0 files are still accepted): characters are created first and get new
  server ids, then owner tables are recreated with a new `partyId`, mapped
  grants, GM notes, handouts and journal (a restricted handout becomes visible
  to all with a warning; sessions keep only the owner's attendance). The
  response lists created characters/tables and warning codes; the import
  dialog shows a summary and warnings. A table file is limited to 8 MiB and a
  backup to 20 MiB (`413 payload_too_large`); repeated import creates copies.
- Operator backup and restore cover tables explicitly: `scripts/dcs-backup.sh`
  reports the number of `parties/` directories, and
  `scripts/dcs-restore-test.sh` counts restored tables and parses every
  `parties/<id>/party.json` before starting the server. The `restore-party`
  CLI is pinned by a host test: it never overwrites a live table and never
  follows an unsafe `partyId` from `meta.json`.
- **Backup All** now includes owner tables: `GET /api/export?tables=1`
  returns the caller's portable tables (empty for a player), and the client
  combines them with the sheets into the 4.0 backup
  `dcs_backup_<login>_<date>.json`. The right-of-access export
  (`POST /api/auth/pre-consent`) returns the same full backup, including
  owner tables. Export is not size-capped: the 8 MiB / 20 MiB limits apply to
  import only, so a data-subject export is never truncated or refused for
  size.

### Changed

- The JSON export format is **4.0** (plan P5, additive to 3.0): `kind` may be
  `character`, `table` or `backup`, and a backup carries a `tables` array with
  the owner's tables (settings, owner grants on own sheets, GM notes,
  handouts and journal). The import accepts 4.0 and the old 3.0; table files
  are named `dcs_table_*` and backups `dcs_backup_*`, and the file name is not
  validated on import. Exports never contain account uids, party members or
  their ids, other members' grants, invite hashes or display tokens; a
  restricted handout keeps only the `restricted` marker and a journal session
  only the owner's attendance.
- The HTTP API contract version is `1.4.0` (`X-API-Version`, OpenAPI
  `info.version`) because party archive/restore and the archived read-only
  matrix extend the public contract. The plugin SDK is unchanged.

## [0.38.0] - 2026-12-09

Game plugin changes: see the [`dnd5e`](src/games/dnd5e/CHANGELOG.md) changelog.

### Added

- Server foundation for game tables (`parties`, plan P1): one
  `data/parties/<id>/` directory per table with members and roles, per-sheet
  grants (`mode: sheet|summary`, `permissions`), settings, an HMAC invite and a
  14-day trash. New API: `/api/parties` CRUD, invite management,
  `PUT /grants` with `If-Match: <grantsRev>`, the roster, a read-only sheet
  through a grant, owner-only `GET /api/characters/{id}/parties`, and GM
  notes/handouts/journal with their own limits. The UI follows in P2, the
  archive behaviour in P3.
- `DCS_INVITE_KEY` (32 random bytes, base64) keys the party invite HMAC; when
  it is unset the key is derived from the session secret, so no extra file is
  needed.
- API failures that used to pass silently now reach the user as a destructive
  toast or an error state: deleting a character (no more "deleted" when the
  server refused, the card is restored), the dashboard "Backup All" (says the
  file was not downloaded and offers a retry), the `/reset-password` request
  (distinguishes `429 rate_limited` with its `Retry-After` from a sent letter
  and from an invalid link), the `/admin/manage` site-settings card (error with
  retry instead of an empty card), and signing out with unsaved edits (blocked
  with the same gate as "Refresh"). The bulk stats editor marks a row saved
  only after the server confirms the patch and shows one persistent error
  banner when a save finally fails.

- Tables UI (plan P2): "My Games" dashboard with the table section, role filter
  and first-run tracks; `/tables`, the game → edition → details wizard, the
  invite dialog with a locally generated QR and `/join/<code>` confirmation
  (the membership is created only by `POST`); the GM table with roster search,
  private notes, handouts, the session journal, member/access settings and a
  read-only sheet through a grant; "Tables (N)" in the sheet header with the
  multi-table warning. `PartyView.lastSessionAt` and `PartyMemberView.self`
  are additive API fields. The plugin SDK is now `1.7.0` with the optional
  `partySummary` hook (subtitle, up to three vitals and five conditions, no
  `initiative`), implemented by the shipped editions and covered by
  `tests/unit/parties-party-summary.test.ts`.
- New docs page [docs/parties.md](docs/parties.md) describes the routes, roles,
  invites, the table screen and the `partySummary` contract.

### Changed

- The HTTP API contract version is `1.3.0` (`X-API-Version`, OpenAPI
  `info.version`) because the party endpoints are new. The plugin SDK is
  `1.7.0` (`partySummary`).
- The header's back arrow is now derived from a per-tab navigation trail
  (`sessionStorage`, 20 places) instead of a `backHref` prop on each page. It
  appears only when its target is neither the dashboard (the brand link
  already goes there) nor the current place, and never on the dashboard
  itself. Returning to the previous entry pops the trail, so the arrow does not
  point forward after a "back". A cold entry falls back to the parent route
  (`/new/manual` → `/new`, a sheet's history → the sheet); auth, error and
  maintenance routes are excluded, admin tabs stay arrow-free on a cold entry,
  and the trail is cleared on sign-in and sign-out. `?from=` on `/settings`
  remains an explicit override.
- Filled checkboxes no longer draw a checkmark inside: the checked state is the
  palette fill alone. The `hideIndicator` prop was removed; the DH
  characteristic dots keep the same size and hit box.
- Plugin visual baselines moved from `tests/visual/__screenshots__/` into the
  plugin folder next to the spec:
  `src/games/<id>/tests/visual/__screenshots__/<project>/<spec>/`. Removing a
  game folder now removes its specs, fixtures and baselines together.
- Edition documentation moved out of `docs/` into the plugin it belongs to:
  `src/games/dh1/README.md` (rank graph, Sororitas, alternate ranks, legacy,
  edition comparison), `src/games/dh2/README.md` (data pack, 2e sheet rules),
  `src/games/dnd5e/README.md` and `src/games/sandbox/README.md`. The core
  `game-modules.md`, `plugin-layout.md` and `testing.md` keep the shared
  contract and list the tests/spec-map of each plugin there.
- Test iteration has documented timings and fast paths: `docs/development.md`
  now measures each check on a 6-core box (unit 4–7 min, `@fast` visuals
  3.5 min warm / 6 min cold, full visuals 19 min, `verify` 11–15 min) and
  lists the subsets. Six scripts were added: `test:host`, `test:games`,
  `test:integration`, `test:changed`, `test:visual:host`,
  `test:visual:games`. `scripts/visual.sh --project=` now documents that the
  flag is variadic in Playwright and must be written with `=`.
- `docs/testing.md` now documents the integration layer (the three
  `tests/integration/mail-*.test.ts` files that walk the real nodemailer and
  SMTP sink), the full type/location matrix, and the actual visual coverage
  (533 project runs, 363 unique cases, 333 baselines: 138 host and 195 plugin).
  Stale facts were corrected: the unit-test domain list, the spec map (removed
  the long-gone `form-validation`/`locale` host specs, added the missing
  host specs), `@fast` size, tablet coverage, and the schema versions in
  `game-modules.md`/`data-storage.md`.

## [0.37.0] - 2026-12-08

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md) and
[`dh2`](src/games/dh2/CHANGELOG.md) changelogs.

### Added

- Overlays opened from a game sheet — dialogs, slide-out sheets, popovers,
  selects and tooltips — now inherit the edition palette and the game headline
  font. The host hands the sheet's `data-system` scope to the portal content,
  so plugins need no change; overlays opened from the dashboard (import,
  share, admin) keep host styles.
- The import dialog accepts a dragged JSON file: drop it on the dashboard
  import tile (the dialog opens and starts the import) or into the drop area
  inside the dialog. Both paths use the same parser, localized errors and
  redirect as the file picker; a non-JSON file is rejected before reading.
- Plugin API 1.6.0 (additive). `ExperienceLogSheet` rows accept
  `direction: "award" | "spend"`: the host tints the row with the soft
  success/destructive surface and prints the amount with a sign (+/−), so a
  journal reads as income and expense; rows without the field keep the neutral
  look. The new `useSheetCollapse(blockId, defaultOpen?)` hook is re-exported
  from `@/games/plugin-host`: it remembers a sheet block's open state in
  `localStorage` under `sheet-collapse:v1:<blockId>`, keeps the first frame
  expanded and applies the stored value after mount, so hydration stays clean.

### Changed

- The password reset page uses the same auth layout as sign-in: the brand
  block, icon labels, `h-10` inputs, shared «Username or Email» wording (the
  duplicate reset-only label is gone), `Alert` messages and a link back to
  sign-in instead of a second full-width button.
- `ConditionsList` lets the owner reorder rows without entering the block's
  edit mode; guest shares keep the read-only list without drag handles.

### Fixed

- Signing in with a guest character draft no longer lands on the creation
  wizard. The login page ignores `next` targets on `/new`, `/new/*` and
  `/demo`: the draft form is not resumable and the draft itself waits on the
  dashboard (registration still creates it right away).

## [0.36.0] - 2026-12-07

### Added

- Admin panel is split into **Overview**, **Users**, **Management** and
  **Mail** tabs (`/admin`, `/admin/users`, `/admin/manage`, `/admin/mail`).
- Every admin mutation now requires the same 10-minute sudo window as
  `/settings`; `requireAdminSudo` returns `403 reason: sudo_required`, and the
  UI retries through the shared re-auth dialog. Reads stay sudo-free.
- Users can be created from `/admin/users` with a role, generated 20-character
  password and generated 8-word English recovery phrase; both are shown once
  and copyable. Generated passwords set `mustChangePassword`.
- Deleted accounts stay visible with status `Deleted`, a remaining-days hint
  and a **Restore** action. The login and verified e-mail of a trashed account
  are reserved in `index/reservations.json` until the trash copy is purged;
  registration, admin creation and login rename cannot take them.
- User list filters by role/status, sorts by user/role/status/sheets/created/
  login and pages server-side 25/50/100. `GET /api/admin/users` returns
  `total`, `page` and `pageSize`.
- `/api/admin/stats` shows active/deleted counts, sign-ins 24 h/7 d, live
  sessions, sessions in the last hour and server load without collecting new
  personal data.
- The per-user sheets dialog shows active, archived and trashed sheets with
  status badges and trash deadlines; the overview sheet counter stays
  active-only.
- Admin games show the `pluginApi` range that the generator actually checks,
  not the duplicate `dependencies.host` value.
- Every page carries its own `<title>` from the site-name template, and the
  metadata gets `og:url` plus `og:locale`/`og:locale:alternate` from the page
  language; documentation pages keep the site name in their titles.
- The access-confirmation badge counts down the remaining sudo time (`MM:SS`)
  and keeps the exact end time in its tooltip; the ticking text is not an
  `aria-live` region, so screen readers announce the state once.

### Changed

- Admin delete now describes the 14-day trash instead of “deleted forever”.
- “Last login” now shows date and time; active activity remains separate.

### Fixed

- Deleting an account releases its verified e-mail index entry immediately;
  the address is held by the trash reservation, so it cannot be taken by a new
  account and is restored with the account.
- The user table no longer collapses to a spinner on every search, filter or
  sort, so the scroll position survives; sorting keeps the current page.

## [0.35.0] - 2026-12-07

### Added

- Player-chosen game styling: `/settings?tab=interface` gets a "Use game
  styles" switch (`ui-game-theme` in localStorage). The sheet and the dashboard
  card accents follow the plugin palette only when an admin allows it and the
  player turns it on; the host resolves the theme, so plugins need no change.
- Build gate against dead weight: `knip` plus
  `scripts/quality/check-dead-code.mjs` and
  `scripts/quality/check-assets.mjs` make `npm run verify` fail on an
  unreferenced export, asset, CSS selector or unused npm dependency. The asset
  allowlist carries a reason and a removal date.

### Changed

- The product mark gets a second sheet behind the page (0.55 units up and
  right, `#E6DEC6`) and the portrait is inset by 1.2 units from the page
  edges. The bust used to end exactly on the bottom edge, where the clipped
  fill and the clip boundary left a half-transparent pixel row - at 16-32 px
  it read as a stray light strip under the portrait. The 16 px master keeps a
  single sheet: there the offset would be a quarter of a pixel.
- The header tools menu is hidden for guests. Both entries need a session:
  the stats editor redirects to login and the full backup belongs to the
  owner, so the wrench only offered a dead end.
- Dependencies removed: `@radix-ui/react-alert-dialog` (the dialog is built on
  `@radix-ui/react-dialog`) and `date-fns`; `knip` is a dev dependency and
  `THIRD-PARTY-NOTICES.md` is rebuilt for the new lock.

### Fixed

- The tab icon cache-buster is a static revision (`ICON_CACHE_VERSION`) instead
  of `Date.now()`, so the icon URL stays the same between mounts and the
  browser cache is not defeated on every render.
- Dashboard cards show no game accent while game styling is off: the accent
  attribute and border were emitted even though the accent variable was not.

## [0.34.0] - 2026-12-06

Game plugin changes: see the [`dh1`](src/games/dh1/CHANGELOG.md),
[`dh2`](src/games/dh2/CHANGELOG.md),
[`dnd5e`](src/games/dnd5e/CHANGELOG.md) and
[`sandbox`](src/games/sandbox/CHANGELOG.md) changelogs.

### Added

- Dependency licence gate: `npm run licenses:check` reads `package-lock.json`,
  applies the allowlist from `scripts/quality/licenses/policy.mjs` and keeps
  `THIRD-PARTY-NOTICES.md` in sync (`npm run licenses:write`). The pre-deploy
  gate fails on GPL/AGPL, an unknown licence or a stale notices file.
- Content similarity scan `scripts/legal/shingles.mjs`: word shingles against a
  private corpus index (`DCS_LEGAL_SHINGLES`) catch reprints that the marker
  list does not know; without the variable the step is skipped.
- Header profile badge: initials on a deterministic colour derived from the
  login (`src/lib/avatar.ts`, `src/components/ui/avatar.tsx`). No network call
  and no stored file; the same login keeps its colour across display-name
  renames and across the three themes. The colour is a secondary cue —
  collisions are expected — and every palette value keeps white initials at
  > = 4.5:1 (`tests/unit/avatar.test.ts`).
- UI kit contract: `src/components/ui/kit.registry.ts` lists every primitive,
  its sizes and the allowed one-off overrides, and `tests/unit/ui-kit.test.ts`
  enforces it. Buttons gain `dense`, `dense-icon`, `touch`, `touch-icon` and
  `xs` sizes, so height comes from a variant instead of `className`;
  `ChoiceTile` replaces the raw card buttons on the create page.
- Game theme: a plugin may declare its own warm token set
  (`GameTheme.tokens.warm`); manifests without it keep the light set in the
  warm theme.
- Plugin template: a new plugin gets a local `kit/` entry (`index.ts`,
  `tokens.ts`); `docs/plugin-sdk.md` documents when to reuse it and why the
  gate does not require it.

### Changed

- The takedown procedure and the repeated-infringer rule are public in
  `SECURITY.md`, and `CONTENT-POLICY.md` links to them.
- `docs/deployment.md` and the archive `RUNNING.md` describe an upgrade from a
  release archive without git: back up the data directory, verify
  `SHA256SUMS` and its signature, unpack beside the current release, switch
  the symlink or `WorkingDirectory`, and keep data and config outside.
- Dependencies updated: the npm minor/patch group and the GitHub Actions group.

### Fixed

- Account deletion calls `POST /api/auth/profile/delete`; the client used the
  removed endpoint and showed a 405 instead of the password check.
- The tab icon is rebuilt when the game changes, so the sheet shows its own
  icon without a reload.
- The privacy policy describes the mail channel in both languages and only
  when `mail.enabled`; the text changed, so `PRIVACY_VERSION` is `2026-12-05`.

## [0.33.2] - 2026-12-05

### Added

- `scripts/dcs-backup.sh` archives the data directory with rotation and a
  SHA-256 sidecar; `scripts/dcs-restore-test.sh` unpacks a backup into a
  temporary data directory and checks `/api/health`; `dcs-prod.sh deploy
--backup` takes a backup before an upgrade.
- `src/lib/env.ts` validates all runtime `DCS_*` values at startup; malformed
  numbers, URLs, cookie flags, TOTP keys or inline config now abort the boot.
  `.env.example` documents the variables.
- Structured JSON logs with `x-request-id` (`src/lib/log.ts`, proxy), and a
  graceful `SIGTERM`/`SIGINT` shutdown in the standalone release `start.js`.
- The browser SheetJS bundle is generated from the pinned npm package
  (`scripts/vendor-xlsx.mjs`) instead of being committed as a second copy.
- Next's build id is explicit (commit + release date), so a rebuilt server is
  visible to already-open tabs instead of reusing `.next/BUILD_ID`.
- `npm start` now runs through `scripts/start.mjs` with a `SIGTERM`/`SIGINT`
  graceful shim, so source checkouts get the same shutdown as the release
  archive.

### Changed

- `npm run build` no longer prefixes `NODE_ENV=production`: Next sets it, so
  the same command works in PowerShell and POSIX shells.

## [0.33.1] - 2026-12-05

### Added

- CI on pull requests and a tag-driven release workflow: GitHub Actions runs
  `verify`, builds the archives and `SHA256SUMS`, signs the checksums with the
  CI key and publishes the GitHub Release; Dependabot keeps npm and actions
  current.

### Changed

- `npm run verify` generates `next-env.d.ts` and `.next/types` before
  typecheck, so a clean clone (CI) also checks the generated icon imports.
- Tests that need the instance config set `DCS_CONFIG` themselves instead of
  depending on the operator's local `dcs.config.json`.

## [0.33.0] - 2026-12-04

### Added

- Sheets carry a server-owned `rev`, and `GET /api/characters/{id}` returns one
  sheet with an `ETag` (hash of the body without `rev`) and `304`, so the sheet
  page no longer downloads the whole list. `PUT` requires `If-Match`; a stale
  write answers `409 rev_mismatch` with the current sheet and writes nothing.
- The app re-reads data when a tab comes back (`visibilitychange`, `pageshow`
  from bfcache, `focus`, `online`) and refreshes only the affected sheet; two
  windows of one device sync through `BroadcastChannel`, other devices through
  a 20-second conditional poll that backs off to 300 s after errors.
- A failed save now survives closing the app: the changed fields, base `rev`
  and time are kept in `localStorage` for at most 24 hours, shown by an
  unsaved indicator with **Retry**, and replayed on the next visit (or offered
  as Apply/Discard when the server moved on).
- The build watcher uses `.next/BUILD_ID`, so rebuilding the same commit is
  visible; `/` reloads itself after 3 s when the input is clean, and the
  profile menu has a **Refresh** item that flushes the save queue first.
- `/maintenance` probes `/api/health` and returns to `/` when the site is back,
  with a manual **Check status** button; a broken data directory stays on the
  screen instead of redirecting.
- Storage durability: the data directory is fsynced after a rename, sheets,
  profiles and the login index keep one `.bak` of the previous version, and an
  unparsable sheet is copied to `.quarantine/<uid>/` with a `report.jsonl`
  line instead of silently disappearing.
- Every `/api` response carries `X-API-Version` (also `info.version` in
  OpenAPI); plugins can declare a `validate(character)` hook for game
  invariants (`400 invalid_invariant`, Plugin API 1.5.0); `POST
/api/auth/profile/delete` replaces a body-bearing `DELETE`.
- Read caches are bounded (LRU 512 entries / 5 min for files, 64 users / 60 s
  for sheet lists), so memory does not grow until restart.
- A standalone release archive (`npm run release`) with `.tar.gz`, `.zip` and
  `SHA256SUMS`; it runs with Node.js only, without `npm install` or network.
- Release artifacts are signed with SSH Ed25519: `SHA256SUMS.sig` covers both
  archives, and `vX.Y.Z` tags are signed with the same key; `keys/` publishes
  the verification key and `allowed_signers`.

### Changed

- `PUT /api/characters/{id}` now requires `If-Match`: a missing header answers
  `428 if_match_required` instead of the transition `Warning: 299`.
- The production build uses local `next/font/local` files instead of Google
  Fonts, and `xlsx` comes from a vendored tarball instead of
  `cdn.sheetjs.com`; `npm ci` and `next build` work without network access.

- Danger text and icons use the readable `destructive-soft-foreground` token
  on every surface (96 call sites in the core and the game plugins): the
  dark-theme contrast is 8.87:1 instead of 2.79:1, and the strong
  `destructive` colour is reserved for fills. Game plugins carry their own
  notes in the edition changelogs.
- Icon-only buttons use named sizes (`icon-xs` 24, `icon-sm` 28, `icon-md`
  32, `icon` 40) instead of 152 ad-hoc `h-6..h-9` overrides. Responsive
  touch and density overrides (`max-sm:h-11`, `sm:h-8`, `md:h-9`) stay
  explicit; the base size comes from the variant.

### Removed

- `DELETE /api/auth/profile` was removed after the transition release; use
  `POST /api/auth/profile/delete`.

### Fixed

- The header brand mark is a 40×40 square that matches the 40px icon buttons
  and keeps its aspect ratio in a narrow header: `max-w-none` stops the flex
  row from squeezing the image, and the explicit width/height keep it square
  on mobile.
- Character and export errors use the same `{success:false, error, reason}`
  envelope as the rest of the API, and `loadCharacters` checks `res.ok` instead
  of showing a `500` as an empty list.
- The privacy policy names the unsaved-edit storage in the browser; its version
  is 2026-12-04.
- The footer uses one internal layout on core pages and on sheets/share:
  a centered column on phones, version on the left and links on the right from
  `md`. Container widths stay page-specific (`--shell-max` vs `max-w-3xl`), so
  the sheet/share full-width contract is unchanged.

## [0.32.0] - 2026-12-04

The interface gets one shell and one palette, and the settings cabinet gets
four tabs plus a short sudo window for protected actions.

### Added

- `/settings` is split into four tabs (Account, Sign-in & security, Interface,
  Danger zone) with a sticky access panel and `?tab=` links. The panel is the
  shared local-tabs pattern used by `/admin`.
- A 10-minute sudo confirmation window for protected settings actions:
  `POST/GET/DELETE /api/auth/re-auth`, `dcs_sudo`/`__Host-dcs_sudo`, and
  `sudoUntil` on the session record. Email, password, recovery phrase, TOTP,
  email-OTP and email-login changes use the window; account deletion keeps its
  own password + TOTP confirmation and does not accept sudo.
- The privacy policy lists the `__Host-dcs_2fa` and `__Host-dcs_sudo` cookies;
  `PRIVACY_VERSION` moves to `2026-12-03`.

### Changed

- The UI kit is one board again: `/ui/theme-palette.html` shows buttons,
  fields, role/status badges, a table row, alerts and the type/shape scale in
  all three themes, and `npm run ui:palette` regenerates the PNG. Role and
  status badges use the semantic soft fills everywhere (`primary-soft` is now
  a real token): the administration list no longer paints “Administrator” and
  “Blocked” as solid blue/red pills.
- Status colours are tokens end to end: condition badges use success/secondary,
  quest priorities use destructive/warning/info, and danger panels, banners and
  the error screen use the soft pair instead of `bg-destructive/10
text-destructive` (2.79:1 on the dark card).
- Archived sheets can be moved straight to the trash from `/archive` with the
  same confirmation as the dashboard delete; restoring first is no longer
  required. `DELETE /api/characters/{id}` accepts an archived sheet.
- Site modes in `/admin` use switches and apply immediately; the Save button is
  gone. Games & editions use switches for enabled, show-on-demo and plugin
  theme; the publication mode moved into the gear dialog with the manifest
  default as a hint, while the table shows a coloured status pill. The Open
  demo action was removed from the dialog. Admin sections gained thematic
  icons. User status and role badges use the semantic
  success/destructive/primary palette.
- “Clear archive” now moves every archived sheet to the trash for 14 days
  instead of deleting it permanently; the archive row delete is a quiet icon
  instead of a filled red button.
- Main settings actions (save, remove email, set up 2FA, sign out everywhere,
  delete account, reset display settings) and the inline Cancel buttons share
  one full-width size; only the accent colour differs.
- `/admin/mail` uses the same 1152/960/720 standard width as `/admin`, so the
  local tabs do not shift when switching between Overview and Mail channel.

- The core UI now uses one 1152px shell for the header, content and footer,
  one `PageHeader` with a single `h1` in the content, and a shared width scale:
  auth 448, compact 512, narrow 672, reading 768, wide 896, standard 1152.
  Narrow columns are centered inside the shell; `--content-max` (1760px) and
  game sheets/share pages are unchanged.
- A unified palette for light, dark and warm themes, with semantic
  success/warning/info/destructive tokens and soft badge/alert surfaces.
- The legal pages keep their text and versions but gain a sticky table of
  contents (a `<details>` list on mobile) and anchored headings; `/admin` and
  `/admin/mail` share the same local tabs.
- The dashboard character card stacks its actions on 390 so «Просмотр листа»
  is no longer clipped; error screens and `/settings`, `/new`, `/archive`,
  `/stats-editor` use the same `PageHeader` and width contract.

### Fixed

- Adding an email in `/settings` is a form of its own: Enter in the password
  field sends `POST /api/auth/email/add` instead of saving the profile. The
  card names the real reason (wrong password, wrong app code, taken address,
  rate limit, queue failure), moves focus to the field at fault, and holds
  «Add/Replace email» and «Send again» for the cooldown returned by the
  server.

## [0.31.0] - 2026-12-02

Signing in becomes a two-step flow: the password can be followed by a code from
an authenticator app or from the account's own e-mail.

### Added

- Email sign-in codes as an optional second factor: a verified `contactEmail`
  can confirm a sign-in with a six-digit code (ten minutes, one use, five
  attempts, hash-only storage, send limits per account and IP). `/settings`
  shows both methods and switches the email method on and off with the password
  and, when TOTP is enabled, a current code.
- Two-step sign-in: a correct password for an account with a second factor
  answers `twoFactorRequired` and a five-minute `dcs_2fa` challenge cookie
  instead of a session; `POST /api/auth/2fa/{request,verify}` finish the
  sign-in. The password-only path and the inline `totpCode` remain for clients
  that send the code in one step.
- `/login` gains a confirmation step: method choice, code entry, resend with a
  countdown, masked address and a link to the recovery-phrase flow.
- Profile schema v8 (`emailOtpEnabled`, `emailOtpEnabledAt`) and two files under
  `<data-dir>/security/` (code store, challenge registry). See
  [ADR 0007](docs/adr/0007-two-step-sign-in.md).

### Changed

- The shared experience log sheet sorts rows by date and edits the description
  of player-entered rows; plugins mark which rows are editable and provide the
  update callback.

## [0.30.0] - 2026-12-01

The logo becomes a system instead of one drawing: a product mark, a matching
family for the games, and the masters every size is rendered from. The mail
channel arrives as an optional, off-by-default service.

### Added

- Optional email channel: `contactEmail` copied from an email login, single-use
  verification and password-reset links, security notices on account changes,
  a file-backed outbox with backoff/bounce handling, and `/admin/mail` with a
  pause switch, a test letter and a bilingual service campaign. Off by default
  (`mail.enabled`); see `docs/mail.md` and ADR 0006.
- Instance config is no longer tracked by git: `dcs.config.example.json` is the
  template, the working `dcs.config.json` stays `0600` on the host.
- `docs/brand.md`: the mark, the game family, every size and its master, and
  the usage rules. Lockup assets `public/brand/lockup.svg` and
  `lockup-inverse.svg` for README, docs and letters.
- `assets/brand/icon-app.svg`, `icon-maskable.svg` and `icon-16.svg`: masters
  for installation and for the 16 px tab, so no surface renders a scaled-down
  drawing of another size.
- PWA manifest (`src/app/manifest.ts`): `short_name` `DCS`, theme colour
  `#4F60C9`, icons 192/512 and a maskable 512. "Add to home screen" now shows
  the product icon instead of a favicon on a white plate, and the launcher can
  crop it to a circle without losing the mark.
- `appleWebApp` metadata and `viewport.themeColor`: iOS opens an added link
  full screen and labels it `DCS`, the browser bar is tinted with the tile
  colour.
- Two long-press shortcuts on the installed icon: `New sheet` (`/new`) and
  `Archive` (`/archive`), each with a 96 px icon.
- `monochrome-512.png` in the manifest: Android 13+ themed icons tint the mark
  instead of drawing a coloured square next to them.
- `brand/mask-icon.svg`: a one-colour silhouette for Safari pinned tabs.
- Twelve iOS launch screens (`public/splash/*.png`) and their
  `apple-touch-startup-image` links: an installed link no longer opens with a
  white flash.
- `opengraph-image.alt.txt` and `apple-mobile-web-app-capable`: the preview
  image has alt text, and older iOS still opens the added link full screen.
- `GET /api/games` returns `siteName`: the resolved instance name, so the
  header can show `instance.publicName` without exposing the config file.
- `favicon.ico` carries 64, 128 and 256 px frames: a Windows desktop shortcut
  no longer upscales the 48 px one and stops looking blurry.
- `og:type`, `og:site_name` and `og:image:alt` on every page; the preview image
  moved from the `app/opengraph-image.png` file convention to `public/og.png`
  so its alt text can follow the instance name.

### Changed

- The instance name comes from one chain: the site title from `/admin`, then
  `instance.publicName`, then the product name. The header used to fall back to
  the hardcoded name, so an operator who set `publicName` saw it only in mail.
  `manifest.name` still takes `publicName` at build time, because the manifest
  is prerendered.
- `metadataBase` from `instance.publicUrl`, falling back to `DCS_PUBLIC_URL`:
  behind a reverse proxy the absolute `og:image` URL no longer depends on the
  request `Host`, so messengers stop looking for the image on their own
  localhost.
- New product mark: a character sheet with a portrait. The tab icon gets its
  own 16 px master instead of being a halved 32 px drawing, where the strokes
  fell to 0.95 px and the text lines merged into a smear.
- Game marks share the product frame: the d20, the edition numerals and the
  flask now sit on the same sheet, with the game colour unchanged.
- The header shows the product mark on every page. It used to show a house
  icon, so the only place the logo appeared was the browser tab.

## [0.29.0] - 2026-11-30

Share links become granular: the owner picks which sections a guest sees, and
the server enforces it.

### Added

- Share links carry a per-link `permissions` object with four optional
  sections: `notes` (the Notes dialog and extra tabs), `sheetNotes` (inline
  notes on items, resources and stats), `backstory` and `quests` (the quest
  journal). The base sheet stays visible. `PATCH /api/characters/{id}/share`
  updates an active link without rotating its token, so an already sent URL
  keeps working.
- The owner dialog shows the four switches and saves them against the active
  link; `POST` accepts the same object when creating or rotating a link.
- The guest page now exposes read-only Notes and Quest Journal tools when the
  link allows them, on desktop and in the compact rail. A dedicated read-only
  quest journal replaces the editor for guests.

### Changed

- The plugin SDK docs now describe the sandbox pattern catalog:
  `src/games/sandbox/PATTERNS.md` indexes the shipped sheet patterns (one file
  each, guarded by `tests/unit/patterns.test.ts` and the screenshot matrix),
  and `plugin-layout.md` presents the reference plugin as a starter catalog.
  Architectural decision D34 records the role; game-specific changes stay in
  the plugin changelog.
- Denied sections are removed from the shared payload server-side, including
  nested `notes` values and matching history changes; old `shares.json`
  records without `permissions` keep the previous “everything visible”
  behaviour. Game modules hide the matching controls through the
  `shareAccess` context value.

### Security

- Change history included in a share link is filtered by the same content
  permissions, so turning off notes, backstory or quests also hides their old
  values from the guest timeline.

## [0.28.2] - 2026-11-29

Game plugins only — there are no core changes in this release. The sheet fixes
are described in the [dh1](src/games/dh1/CHANGELOG.md) and
[dh2](src/games/dh2/CHANGELOG.md) changelogs.

## [0.28.1] - 2026-11-29

### Fixed

- The quest journal no longer widens past the screen: Radix `ScrollArea`
  wrapped its content in `display: table`, so the longest quest title set the
  dialog width and pushed the add button off-screen. The wrapper is a block
  again, the title truncates with an ellipsis, and the status badge stays
  visible.
- The quest journal's expand chevron is no longer clipped by the rounded card
  edge: the trigger's row takes the remaining width instead of a full 100%.

## [0.28.0] - 2026-11-29

Tab icons stop being hand-drawn PNGs: they are rendered from SVG masters, and
the third-party game logos are gone.

### Added

- `npm run icons:build` renders `assets/brand/icon.svg` into
  `src/app/favicon.ico` (16/32/48) and `public/favicon-default.png`, and
  `src/games/<id>/assets/favicon.svg` into the plugin's `favicon.png` and
  `src/games/favicons.generated.ts` (also `predev`, `prebuild`, `pretest`,
  `pretypecheck`). `npm run icons:check` re-renders in memory and fails when
  a raster lags behind its master.
- `scripts/predeploy.sh` builds the icons in step 4, next to the registry.

### Changed

- On a character sheet the header shows that game's mark
  (`public/brand/<id>.svg`), so the tab icon and the in-app brand match. Other
  pages keep the house icon for now; `public/brand-mark.svg` remains the core
  fallback.
- `GameUiSlots.favicon` is removed: the tab icon is a build artefact, not a
  UI slot. A plugin without a master (and without a legacy `favicon.png`)
  gets no registry entry and the host shows the core icon through
  `getGameFavicon`, so the raster is not duplicated per plugin.
- `npm run plugins:layout` no longer requires `assets/favicon.svg`, only a
  non-empty icon file when the plugin has one.
- `NOTICE` and `CONTENT-POLICY.md` state that all shipped images are original
  artwork under MIT; publisher logos are not used, including as tab icons.

## [0.27.0] - 2026-11-28

The interface scale becomes a real zoom and the sheet sections lay themselves
out by the room they actually have.

### Added

- The skills and talents section follows the width of its **panel**, not the
  window: the skills tables sit one or two columns depending on the room, and
  the talents list (read mode) becomes two columns when the neighbouring panel
  is collapsed or the sheet is in the compact one-column layout. Dragging inside
  the grid uses the grid-aware sorting strategy.
- «UI scale» works like browser zoom: layout flags and the effective viewport
  follow `innerWidth / uiScale`, sheet and header bands are container queries on
  the app shell, and `--content-max` is expressed in visual pixels. At 80% the
  content fills the screen instead of leaving a strip; at 150% the sheet reflows
  to the tablet band instead of squeezing the desktop grid into a narrow box.
- Dense sheet labels (8–15 px) are theme tokens (`text-8px`…`text-15px`), so
  «Font size» reaches them too; `cn` registers them as font sizes so class
  conflicts still resolve to the last override.

### Fixed

- «Hide notes» now hides the note buttons of characteristics everywhere: the
  phone band and the tablet/desktop card ignored the flag (only the third code
  path checked it). The buttons also got accessible names.
- Skills tables no longer scroll horizontally inside their own box at 100%: the
  checkbox columns are 44 px instead of 60, the name field can shrink, and the
  two tables share the row only when both fit.

## [0.26.2] - 2026-11-27

The sheet view toggle does what its name says on a tablet and a desktop: one
column, every section, normal type — not the phone layout.

### Changed

- The sheet view toggle collapses the sheet into one column instead of
  switching to the phone layout. On tablet and desktop every section stays
  visible, the icon rail is gone, and type, paddings and tables stay normal; the
  choice is stored in `localStorage` (`sheet-view-compact`), survives a reload
  and is undone by the same header button.
- Dashboard cards get denser in the compact view (`16rem` minimum with a
  tighter gap, so five columns fit at 1440 and six at 1760) and their footer
  buttons shrink accordingly. The dashboard is not collapsed to one column: the
  card list is not a sheet.
- Plugins receive both flags: `isCompactView` (one-column layout) and
  `isPhoneView` (phone presentation) in `GameSheetProps` and the
  `HeaderActions` slot. The demo sheet collapses to one column too.

### Fixed

- The compact toggle used to turn a tablet or desktop window into the phone
  layout and the choice stuck for the whole tab: the rail appeared, sections
  were hidden one at a time, and a reload was the only way back. The phone
  presentation now requires a real phone width.

## [0.26.1] - 2026-11-27

The policy now has the terms of use it refers to, and "Export my data" works
again on every account.

### Added

- Terms of use at `/terms`, in Russian and English: a public offer, free of
  charge, as-is, with backups kept up to 30 days, content staying with its
  author, prohibited material, suspension, changes and governing law. The page
  uses the same frame as `/privacy`, is generated on the server from
  `dcs.config.json`, and answers `404` when the instance switches it off.
  Sign-in and registration accept both documents.
- The consent journal records the terms revision next to the policy revision in
  `<data-dir>/consents.jsonl` (`termsVersion`), and the tombstone written on
  account deletion keeps both.
- `dcs.config.json` ships with `legal.terms.enabled: true`; an instance without
  a terms text reports `400 terms_version_mismatch` instead of accepting a
  consent it cannot check.
- Sign-in and registration show one checkbox for both documents and a line with
  the current revisions ("Terms … · Policy …").
- The footer links "Terms" as a separate legal group.

### Changed

- The policy describes hosting as it is: without a configured provider it says
  the equipment is the operator's own, instead of claiming rented provider
  hosting.
- `POST /api/auth/register` takes `consent`, `privacyVersion` and `termsVersion`
  when a policy or terms are enabled.

### Fixed

- "Export my data" on the consent screen answered `500` on 0.26.0: the route
  called a client-only module from the server. The backup envelope now lives in
  a module without `'use client'`, shared with the in-app export, so the format
  stays one. Account deletion was not affected.
- A failed export on the consent screen names the reason: the policy is already
  accepted and the user only needs to sign in, or the server could not build
  the archive while the data stays intact.

## [0.26.0] - 2026-11-26

The policy becomes enforceable: an instance config, site modes, and consent that
survives account deletion.

### Added

- `dcs.config.json` — the instance config: public name, legal-text switches, the
  operator's details (name, postal address, contact e-mail, registry number),
  age minimum, hosting provider and country, and the dev hosts Next allows.
  Precedence is defaults → file → `DCS_CONFIG` (JSON), values are validated by a
  zod schema, and a broken file fails the start with the field name instead of
  silently replacing the operator's details with defaults. `allowedDevOrigins`
  in `next.config.ts` now comes from the config.
- The privacy policy is generated on the server from that config and follows
  ч. 1 п. 2 ст. 18.1: purposes, data, grounds and periods, processing methods,
  subject categories, protection measures, rights with 10 + 5 working days. The
  data map is a list that reads at 390 px, the registry line appears only when a
  number is set, GDPR is narrowed to the rights it actually grants, there is a
  "what we ask you not to enter" section (special categories) and an honest
  backups section (30 days, deletion reaches copies on rotation). The age
  minimum is 16 with a guardian note below 18.
- Sign-in requires the current policy version: after a correct password the
  server compares the accepted version with `PRIVACY_VERSION`; without consent
  it answers `403 privacy_consent_required` and no cookie, accepting in the same
  request writes the journal with `source: 'login'`, a foreign version is
  `400 privacy_version_mismatch`. Accounts created before consent existed can no
  longer sign in silently.
- Site modes on `/admin`: open registration, sign-in for staff only,
  maintenance. They live in `<data-dir>/site-settings.json` (1 s read cache,
  safe defaults on a broken file) and are changed through
  `GET/PUT /api/admin/settings` under `requireAdmin`, where a partial body is
  rejected so an accidental `{}` cannot open registration. Refusals are
  `403 registration_closed` and `403 login_restricted`; in maintenance the pages
  are rewritten to `/maintenance` and the API answers `503`, while `/login` and
  `/api/auth/*` stay open and an administrator passes by role.
- Subject rights are not gated by consent: `/api/auth/pre-consent` exports and
  deletes an account that has not accepted the current policy, by password and
  TOTP, without issuing a session; the consent screen offers both actions in two
  steps.
- Sign-in returns where the user left: `loginPath(next)`/`currentPathname()`
  validate `?next=` with `safeInternalPath`, a guest opening `/character/<id>`
  lands on the sign-in form instead of "sheet not found", and an expired session
  returns to the current page after login.
- Deleting an account writes a consent tombstone (`uid`, `at`, `version`), so
  the fact that the policy was shown and accepted outlives the profile; the row
  is not treated as an acceptance and is pruned after three years. The trash is
  swept once a day from `src/instrumentation.ts`, not only on start, so the
  14-day promise holds without frequent restarts.
- Both authors are named in `LICENSE` and `NOTICE` ("OtherSelf and Ruslan Komlev
  (ThFree)"), `package.json` repeats the same words in `author`/`contributors`,
  and `/about` gained an "Authors" block.

### Changed

- The footer spans the full width of `main`, its rule now matches the header; on
  a phone the links fit one line at 11 px, the commit hash moves into `title`
  below `sm`, and `/about` links to the policy instead of retelling it.
- `EXPORT_APP_NAME` is "Digital Character Sheets"; the import still accepts the
  old `DigitalCharsheets-qwen` name, because the app name is not part of the
  export format version.
- Deployment docs describe the instance config and its variables, the retention
  the policy promises (nginx logs 14 days, backups 30, the trash swept by the
  app, rate-limit snapshot 60 minutes), and the domain move to
  `dcsheets.space` / `dev.dcsheets.space` with ready nginx `301` redirects that
  keep path and query, HSTS only on the new names and one re-login after the
  move.

### Fixed

- The pre-consent export rejected a password shorter than 12 characters: the
  export branch checked `passwordPolicyError`, while sign-in deliberately does
  not check the length, so a legacy short password could export nothing.
- The consent label was one line and the version date wrapped mid-token; it is
  now two lines, with the version in small print.
- The delete-account dialog claimed the account cannot be restored "even by an
  administrator" while a service copy lives 14 days — the text now says so. The
  recovery-phrase hint said "at least 5 characters" and the admin password hint
  "minimum 4", while the real policies are 6 words or 24 characters and 12
  characters.

## [0.25.0] - 2026-11-26

The public instance gets a privacy policy and an explicit consent step.

### Added

- `/privacy`: versioned privacy policy in RU and EN, linked from the footer.
- Registration requires an explicit consent checkbox; the accepted policy
  version is stored in `data/consents.jsonl` (uid, time, version, source).
- `npm run legal:scan`: fails when a phrase from a private marker list appears
  in tracked files; the pre-deploy gate runs it when `DCS_LEGAL_MARKERS` is
  set and skips it otherwise.

### Changed

- `POST /api/auth/register` rejects a request without consent or with a stale
  policy version (`consent_required`, `privacy_version_mismatch`).

### Operator

- `data/consents.jsonl` is append-only proof of consent; back it up with the
  rest of `data/`. Deleting an account does not delete its consent record yet —
  see `_NEW_PRIVACY_PROMPT.md` stage 2.

## [0.24.1] - 2026-11-26

No core changes. The D&D 5e plugin changed; see
[`dnd5e`](src/games/dnd5e/CHANGELOG.md).

## [0.24.0] - 2026-11-26

No core changes. The Dark Heresy 2e and D&D 5e plugins changed; see
[`dh2`](src/games/dh2/CHANGELOG.md) and [`dnd5e`](src/games/dnd5e/CHANGELOG.md).

## [0.23.0] - 2026-11-25

The API allowlist keeps optional frozen-text fields when a sheet is saved.

### Fixed

- `divinationText`/`divinationEffectText` were dropped by the API allowlist on
  save; the zod schemas now include them.

## [0.22.0] - 2026-11-25

A backfill script can freeze the game text a player already sees, ahead of
removing book text from the build.

### Added

- `npm run legal:backfill`: freezes the phrase and effect in existing sheets in
  both locales, skips demo sheets, resolves legacy sheets by manifest aliases
  and by phrase, supports `--dry-run`, `--backup`, `--explain`. Idempotent.
- Deployment notes describe the order: run the backfill after 0.22.0 and again
  right before 0.23.0.

## [0.21.0] - 2026-11-25

Sheets can be ordered by hand, and panels collapse toward the edge they will
occupy.

### Added

- Reordering where it matters: skills (basic and advanced lists separately),
  talents, inventory and quest journal rows drag with a shared `sortable-rows`
  helper — pointer with an 8 px threshold, keyboard sensor, screen-reader
  announcements, a 24×24 handle on the desktop and 32 px on the phone. The order
  is saved as an ordinary sheet update, and the journal's up/down arrows are
  gone.
- Conditions have their own Edit/Save button independent of "Info", and `kind`
  gained `implant`/`blessing` with a positive badge driven by a prop, so the core
  does not name games.
- Custom resources in compact edit mode can change the name and "Max"; on the
  desktop the notes icon moved next to the name.
- Quest cards: the title is editable in the expanded card (before, only at
  creation), notes default to three rows and the field has a label.

### Changed

- Panels collapse towards the edge they will occupy, so the cursor does not
  travel across the screen; house rules write to the sheet immediately and lost
  their "Save changes" button; the sort handle is a narrow cell without a box
  (a thin frame on hover/focus), and guest links render no handles and no gutter
  column.
- "Hide notes" and "Hide edit buttons" now also cover the DH characteristics in
  the middle panel and the compact bar, the D&D compact bar and the companion
  sheet.

### Fixed

- The skills table no longer logs a hydration error: the drag wrapper wraps the
  table instead of putting a `div` inside `<tbody>`.
- Table headers line up with their content again, the inventory label aligns
  with the name instead of the handle, and compact columns narrow to 24 px so
  all flags fit at 412 px.

## [0.20.0] - 2026-11-25

The interface speaks the user's language from the first frame, and the dashboard
becomes a workspace.

### Added

- The interface language is known on the server: a `dcs_language` cookie,
  `Accept-Language` with q-weights, `<html lang>` and a first frame that is
  already in the right language — no flash and no mismatched tabs. The choice is
  stored in the profile (schema v6, `language`) and survives clearing the cookie;
  `PUT /api/auth/preferences` sets it, sign-in copies the profile language into
  the cookie, and an old `localStorage` choice migrates with one reload.
- Translation keys are typed: `TranslationKey` covers core and plugin keys
  (`i18n.keys.generated.ts`), a typo now fails `tsc`, `t(key, vars)`
  interpolates and `tPlural` picks an `Intl.PluralRules` form
  (`_one`/`_few`/`_many`/`_other`), so Russian counts read correctly. Plugins
  keep an untyped `t` because they build keys from their own data. Quest dates
  follow the UI locale instead of a hardcoded one.
- Drag-and-drop card ordering: a handle on each card (on hover on desktop,
  always visible on the phone, Space/arrows from the keyboard), an optimistic
  reorder through `PUT /api/characters/order` with a rollback on failure, and the
  order stored in the profile; the default list is "freshest first". Unknown ids
  are dropped and the order is capped at 500 entries.
- One tools menu in the header (stats editor, backup of all sheets) instead of
  three duplicate entry points.
- The admin "Show on demo" switch per edition: the demo list is built from
  published, enabled and marked editions, at most `DEMO_MAX = 3`, and no longer
  depends on who is looking.
- An accessibility gate: axe `wcag2a`/`wcag2aa` on `/`, `/demo`, `/login`,
  `/settings`, `/admin`, `/docs` and the D&D sheet, part of the fast set, with an
  allowlist and a ceiling for the known sheet debt. Card actions are 44 px on the
  phone and carry names, D&D section buttons, checkboxes and numeric fields are
  labelled, and the DH `EditSaveButton` takes its name from the dictionary.
- A "back to top" button at the end of a documentation article, and a unit test
  that compares the endpoint map in `docs/api.md` with the OpenAPI document
  (archive, trash and `buildId` included).

### Changed

- Typography: the headline font is Manrope with Latin and Cyrillic subsets —
  Space Grotesk had no Cyrillic, so Russian headings fell back to a system font.
  The scale now reads `--text-*` from `@theme`, so adaptive variants work again
  and the 22 `!important` overrides are gone; `--breakpoint-xl` is 1300 px,
  matching `viewport.ts`. Muted text and primary buttons were darkened to AA
  (4.97:1 and 5.47:1).
- Layout: content width is capped at `--content-max` (1760 px) for the frame and
  the header, the dashboard grid is `auto-fill minmax(18rem, 1fr)` (5/4/3/2/1
  columns instead of breakpoint steps), and cards in a row share one height.
- Character cards take their accent from the edition theme — a left bar, the
  badge backdrop and a hover ring (`--card-accent`, with a darker strong tone for
  small text) — and the badge shows the game and the edition on two lines. The
  accent respects the admin "core styles" flag.
- The header's home icon is a house instead of a shield; the shield stays for the
  admin entry in the profile menu.
- Repository links point to `https://github.com/digitalcharsheets/digital-character-sheets`.
- New dependencies: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`
  (runtime) and `@axe-core/playwright` (dev).

### Fixed

- `notFound()` from a route answers `404` instead of `200` (the root Suspense
  boundary masked the status), `/error/404` renders the real not-found page again
  (a type guard narrowed a string to a number), and `predeploy` checks the 404
  route through `_not-found`. The old `src/app/loading.tsx` is replaced by
  `PageLoader`.

## [0.19.0] - 2026-11-24

Two-factor sign-in, an archive with a 14-day trash, and a security pass.

### Added

- Two-factor authentication (TOTP, RFC 6238 on `node:crypto`): `POST
/api/auth/totp/setup` returns the base32 secret, an `otpauth://` URI and a QR
  generated on the server (`src/lib/qr-codegen.ts`, the vendored Project Nayuki
  encoder, MIT), so the secret never leaves the installation; `enable` returns
  ten one-time backup codes, and `disable`/`backup-codes` need the current
  password. The secret is AES-256-GCM ciphertext keyed by `DCS_TOTP_KEY` or by a
  key created at `<data-dir>/.totp-key` (0600), `lastStep` blocks a replayed
  code, and recovery or an admin reset switches 2FA off. Sign-in without the code
  answers `401 totp_required`, with a wrong one `401 totp_invalid`.
- Archive and trash: `archive/` and `trash/` inside every account, `GET
/api/characters/archive`, `POST /api/characters/{id}/archive`, `POST
/api/characters/{id}/restore`, `GET|DELETE /api/characters/trash`, an
  `/archive` page with both lists and an "Archive" action on character cards.
  Deleted sheets stay for 14 days with `deletedAt`/`expiresAt` metadata and are
  purged automatically; account deletion leaves a shadow copy in
  `data/.trash/users/<uid>-<timestamp>/` for the same 14 days. `npm run trash`
  (`scripts/trash.mjs`) lists, purges and restores by hand.
- Note tabs: an additive `noteTabs` field (up to 10) in every edition schema,
  tabs in the notes sheet, and coverage in JSON/Excel export and history.
- "Keep the screen on" in display settings (Screen Wake Lock API, re-requested
  after `visibilitychange`, a no-op without support), remembered across reloads.
- `npm run test:stand` (`scripts/stand-smoke.mjs`), an opt-in eight-step check
  against a real stand, plus `SECURITY.md` and ADR 0005 for the scrypt
  parameters.

### Changed

- Security pass (SEC2): changing the recovery phrase requires the current
  password on `/api/auth/phrase` and `PUT /api/auth/profile`; one phrase policy
  on every path (at least 6 words or 24 characters, max 256) while old short
  phrases still open their accounts; the client IP is the last hop of
  `X-Forwarded-For` and nginx overwrites the header; the rate limiter keeps a
  debounced snapshot in `<data-dir>/.state/rate-limit.json` and also counts per
  account, so rotating the IP does not reset the window; CSRF checks (`Origin` +
  `Sec-Fetch-Site`) live in `src/proxy.ts`; the session cookie is
  `__Host-dcs_session` in production (the old `dcs_session` is still read for 14
  days); `/api/search` is rate limited and `/login` answers `X-Robots-Tag:
noindex`; quotas are 100 sheets and 50 MiB per account, grandfathered for
  accounts already over them; `user.json` moves to schema v5 and scrypt to
  N=2^15, parameters are rehashed on the next successful sign-in. A nonce CSP
  was prototyped and rejected with a measurement (p95 6–10 → 21–22 ms), and the
  residual risk is written down in `docs/security.md`.
- The phone `/share` page uses the same read-only compact rail as the owner
  instead of a full desktop sheet.
- The quest journal has a visible delete-target action, quest confirmation and
  a progress bar; the creation wizard has one header per step and “Back”
  outside the card; a session's history changes are listed newest first with a
  line-by-line diff for text values.
- The import dialog has a localized drop zone instead of a native file input, so
  no Russian browser strings leak into the English UI; confirmation dialogs are
  `role="alertdialog"`, and Esc or a click outside closes them.

### Fixed

- TOTP setup no longer answers `503 totp_unavailable` when `DCS_TOTP_KEY` is
  unset: the key is created on first use. A broken environment value or a broken
  key file still fails at startup.
- `scripts/trash.mjs` restores an account on 9p and overlayfs, where `rename`
  between `.trash` and `users/` fails with `EXDEV`; the copy-and-remove fallback
  matches the runtime.
- The read cache no longer stores a parsed value when the file signature does not
  match.
- The TOTP QR renders at 240×240 with `#1f2937` modules and a quiet zone instead
  of an unstyled black square.

## [0.18.4] - 2026-11-23

### Added

- `plugin.json#shortCode` — a required, unique and untranslated short code per
  edition (`dh1e`, `dh2e`, `dnd5e`, `sandbox`). The generator rejects a
  duplicate, conformance compares the manifest with the module constant, and the
  core gates (purity, test layout) read the code from the manifest instead of
  keeping their own list of game ids.

### Changed

- Game visual screens moved into the plugin folders: locale, sheet themes, `/new`
  forms, demo previews, stats-editor vitals and form validation now live under
  `src/games/<id>/tests/visual/` together with their baselines. The host keeps
  login, dashboard, admin, history, share, settings and docs, and the sheet i18n
  cycle iterates the editions seeded by the registry instead of a hardcoded list.
- Character fixtures belong to the editions: the `dh1`/`dh2` legacy JSON moved to
  `src/games/dh{1,2}/tests/fixtures/`, `makeCharacter` builds a sheet through the
  plugin's `createDefaults`, and the per-edition factories
  `makeDndCharacter`/`makeDhCharacter` are gone.

### Fixed

- The notes preview no longer pushes Save/Cancel off the screen: the header and
  the bottom bar keep their size and the scroll area may shrink, so a long
  markdown document leaves both buttons in the viewport at 412×500.
- `scripts/quality/check-duplicates.mjs` is stored as `100644`: the executable
  bit produced a permanent mode-only diff on Windows and network shares.

## [0.18.3] - 2026-11-22

### Added

- `npm run dedupe:check`, step 6 of `npm run verify` next to the dead-code gate:
  jscpd over `src` (game folders excluded), `tests` and `scripts`, with an
  allowlist for editions, dictionaries, generated files, fixtures and vendored
  code, and a threshold that may only go down (baseline 45 clones / 720 lines;
  the tree is at 20 / 320). `jscpd@4.3.0` is a dev-only dependency.

### Changed

- Thirteen page shells share one `AppFrame` (`h-dvh` + header + `main` + footer,
  variants for wide, compact, stats, sheet, centered, plain, document and demo
  layouts, a `sidebar` rail and `after` overlays, plus a skip link), so the
  header and footer now exist in one place instead of thirteen.
- API routes use shared `jsonError` and `withOwnedCharacter`/`withOwner`
  helpers: 56 inline `success: false` envelopes across 14 routes went through
  them, with response shapes and `Retry-After` unchanged.
- Duplicated helpers are now single: password/secret verification shares one
  hash parser and constant-time compare, `derive` apply and heal share one
  scenario, history diff and session share `deepEqual`, the delete dialog,
  share actions and `postAuth` have one implementation each, and the scripts
  share `common.sh`, `wait-http.sh`, `self-copy.sh` and one source scanner.

### Fixed

- The bulk stats editor keeps what the player typed: `modules` is memoized and
  the init effect no longer recreates `characters`/`tables` on every render, so
  input and Save no longer snap back to the server value; numbers are clamped to
  the column `min`/`max` and a value cannot become `NaN`.
- `/api/auth/*` rejects a body over 16 KiB with `413` before `JSON.parse` and
  answers `400` for malformed JSON instead of `500`. `safeInternalPath` keeps
  `/settings?from=` on a single leading `/` (no `//host`, no backslashes), and
  `listCharactersForAdmin` validates the uid before touching the directory, so
  a path traversal through `/api/admin/users/<uid>/characters` is closed.
- `/about` no longer repeats the footer: the header lost the MIT badge and the
  version label, and the links block keeps documentation, API reference and
  changelog only.

## [0.18.2] - 2026-11-22

### Fixed

- `scripts/dcs-dev.bat` on Windows: `cmd.exe` misparsed the multi-line batch
  with LF line endings and executed fragments of comments instead of the script.
  The launcher is now a single line that runs `scripts/dcs-dev.mjs`, which keeps
  the same commands and flags.

## [0.18.1] - 2026-11-22

### Added

- `scripts/dcs-dev.bat`: a Windows launcher for the local dev server that needs
  neither bash, WSL nor `screen`. It checks Node.js, installs dependencies,
  starts `npm run dev` in a separate window, waits for `/api/health` and can
  stop, restart, show status and follow the log.

## [0.18.0] - 2026-11-22

Branded error pages, shared field limits and a plugin layout gate.

### Added

- Branded error pages for every status the app can answer — 400, 401, 403, 404,
  409, 413, 429, 500 and 503 — each with an explanation, the code and a sensible
  action (`src/lib/error-pages.ts`, `error-screen.tsx`). An unknown route gets a
  branded 404 instead of the English Next stub, `/error/<code>` serves static
  pages and `/error/404` answers a real `404`; `/admin` sends a non-admin to
  `/error/403`; a chunk-load failure ends in 503 with reload, a render error is
  500 with retry and the digest, and a root-layout crash still renders
  `global-error`.
- Field limits shared by the server and the forms: `src/games/shared/limits.ts`
  sets bounds for ids, names, notes, arrays, money, experience, wounds,
  quantities and weights, and all four edition schemas apply them (`max` on
  strings, `int`/`min`/`max` on numbers, array sizes). A violation answers
  `400 invalid_payload` with issues, and the create forms carry the same limits
  (`min`/`max`/`step`/`maxLength`, `noValidate`), so the player sees the
  localized message instead of the browser bubble.
- `npm run plugins:layout`, a gate over the canonical skeleton documented in the
  new `docs/plugin-layout.md`: required files, test names without the edition
  prefix, visual fixtures and a favicon. It runs in `npm run verify`, and the
  three shipped editions were aligned to it — D&D 5e gained `schema-version.ts`,
  DH tests dropped the `dh1-`/`dh2-` prefixes, `slots.tsx` became
  `slots/index.tsx`.

## [0.17.0] - 2026-11-22

The documentation now ships with the app: `/docs`, with search, on the same
origin.

### Added

- A documentation site at `/docs`: the existing `docs/*.md` and the four ADRs
  are rendered in the app (Fumadocs) with the site's own header, footer and
  language. There is no copy of the content and no external CDN, so the strict
  `script-src 'self'` holds; `docs/README.md` becomes the index at `/docs`,
  `/docs/<slug>` is a page, an unknown slug is a `404`, and each page keeps
  exactly one `h1`.
- Search over the documentation: a dialog in the docs header queries
  `/api/search`, an index built over the pages' structured data. Only the
  matches (3–20 KB per query) leave the server, not the ~450 KB of all indexes,
  and the endpoint is limited to the same origin.
- `/about` gained "Documentation" and "API reference" links, so the docs are
  reachable from the app and not only from the repository README.
- `npm run docs:generate` and `npm run docs:check`: `docs/meta.json` and
  `docs/adr/meta.json` are generated from the map in `docs/README.md` and
  checked by step 4 of `npm run verify`, so the sidebar order, the map and the
  files cannot drift apart.
- Coverage for the docs pipeline: every map row has a file and there are no
  orphans, `meta.json` matches the generator, the frontmatter `title` repeats
  the `# H1`, `description` repeats the map row and relative `*.md` links
  resolve; the link-rewriting plugin is tested on a synthetic tree. Smoke
  checks `/docs`, `/docs/architecture` (no `href="../"`, no external assets), an
  unknown slug (`404`) and `/api/search`.

### Changed

- Every documentation page starts with YAML frontmatter (`title`,
  `description`), which Fumadocs needs to build a page. The `# H1` stays, so the
  site renders exactly one heading and GitHub keeps showing the title.
- Links keep working in both views: `[api.md](api.md)` becomes `/docs/api`, an
  ADR's `../data-storage.md` becomes `/docs/data-storage`, and paths to code
  such as `../src/lib/session.ts` render as inline code instead of a dead link.
- New dependencies: `fumadocs-core` 16.19.7, `fumadocs-ui` 16.19.7,
  `fumadocs-mdx` 15.6.4 and `@types/mdx` 2.0.14 (84 transitive packages, no
  second React or Next). `next.config.ts` wraps the existing config with
  `createMDX()`, and the generated `.source/` types are ignored by git,
  Prettier and ESLint.

## [0.16.2] - 2026-11-22

A dead-code gate and a lighter repository.

### Added

- `npm run deadcode:check`, step 6 of `npm run verify`: a TypeScript program over
  `tsconfig` classifies every export as used, dead, export-only or test-only,
  finds files nobody imports, and fails on a dead export, an allowlist entry
  without a reason or a stale entry. Entry points (Next, plugin manifests,
  `<file>#<export>`), dynamic `import()` targets, the generated DH2 data and the
  shadcn kit are exempt; `test-only` has a ceiling (81) so a new test-only
  symbol is a deliberate change. At the moment of the release 5 exports remain
  dead and all of them are the allowlisted public `plugin-api` surface.

### Changed

- `src/games/*.generated.ts` (registry, i18n, games) are no longer tracked: they
  are the output of `scripts/plugins/generate.mjs` from the manifests and are
  regenerated by `postinstall`, `predev`, `prebuild`, `pretest`, `pretypecheck`,
  `predeadcode:check` and step 4 of `npm run verify`, so a manifest diff no
  longer drags 151 lines of generated code along.
- Dead code and files removed: `export-import-dialog.tsx` (270 lines, superseded
  by `import-character-dialog.tsx`), the `security/index.ts` barrel, the
  byte-identical `public/favicon-default.ico`, the localStorage sheet CRUD left
  from the pre-server era, unused schemas and export types, DH2 aptitude and
  divination helper exports, and `use-host-theme.ts`. The test-only
  server-storage factories moved to `tests/support/server-storage.ts`.

### Fixed

- The plugin theme no longer flashes on the first frame when an administrator
  has switched the game to the core styles: the flag arrives with the
  `/api/games` response the page already fetches, and `/share` computes it on
  the server, instead of a second client request that started too late.
- Closing a right sheet with a swipe no longer jerks back first: the panel
  animates to the edge of the screen (150 ms), Radix closes it after 180 ms and
  its exit animation is off. A short swipe still returns the panel in place.
- After a swipe-close the next opening shows the panel again: Radix keeps
  `SheetContent` mounted, so the drag offset and the dismissing state outlived
  the gesture and the panel opened off-screen; both are reset after the close
  and on `onOpenAutoFocus`.

## [0.16.1] - 2026-11-22

### Fixed

- The login page no longer fails with "The original argument must be of type
  Function". It imported the password-length constant from the server module,
  which calls `promisify(crypto.scrypt)` while loading and has no `crypto.scrypt`
  in a browser; the policy now lives in `security/password-policy.ts`, and a
  unit test forbids client modules from importing `security/{password,scrypt,
phrase}`, `server-*` and `node:fs`/`node:crypto`. The API was never affected —
  only the client bundle, so `/login` was the only broken screen.

## [0.16.0] - 2026-11-22

Reads and writes stop queueing, and the sheet list revalidates instead of
re-downloading.

### Added

- `GET /api/characters?view=summary` returns one card per sheet (`id`, `name`,
  `systemId`, `updatedAt`) instead of full bodies — the measured list drops from
  31.3 KB to 1.0 KB (30×). The response carries an `ETag` and
  `Cache-Control: private, no-cache`, and a matching `If-None-Match` answers
  `304` with no body. The default response is unchanged, and HTML, `/share/*`
  and the other API routes stay `no-store`.
- Excel export runs in a Web Worker: the page builds the rows and hands them
  over, the worker loads the vendored SheetJS from `public/vendor/xlsx` with
  `importScripts`, serializes the workbook off the main thread and returns an
  `ArrayBuffer`. Exporting a large sheet no longer freezes typing or scrolling;
  the file format and name are unchanged, `script-src 'self'` needs no
  exception, and a browser without Worker support falls back to the previous
  dynamic import.
- Performance checks, none of which are part of `npm run verify`:
  `npm run bench` (vitest microbenchmarks), `npm run test:load` (six autocannon
  scenarios on a throwaway server, `--assert` with calibrated thresholds),
  `npm run test:race` (registration, one-sheet PUTs, logout and deletion during
  a write) and `npm run test:perf` (Playwright `@perf`: LCP/CLS/first-input and
  a JS chunk budget on `/demo` and `/login`, plus a check that the built worker
  returns a non-empty xlsx). `autocannon` is a dev-only dependency.
- A `no-emoji` unit test rejects pictographs in `src/`, `tests/` and `scripts/`;
  arrows and `✓`/`⚠` are allowed.

### Changed

- Storage is asynchronous: file operations and the data lock use `fs/promises`
  and a FIFO queue with a 5 ms step instead of blocking `Atomics.wait`, and
  `updateCharacterOnServer` reads, checks `__seq` and writes under one lock.
- Single-sheet writes take a per-sheet lock instead of the global one; the
  global `mkdir` lock still covers registration, account deletion, the catalog
  and sessions, and it has priority over new per-sheet locks.
  `save-parallel` reached 325.6 rps against a 120 rps baseline (2.7×), the
  fsync ceiling being about 256 rps.
- `scrypt` runs in the libuv pool (`hashSecretAsync`/`verifySecretHashAsync`;
  the hash format, N/r/p and salt are unchanged), so a login no longer holds the
  event loop for ~50 ms: `login-storm` went from 21.7 to 46.7 rps.
  `UV_THREADPOOL_SIZE=8`–`16` is now documented for the service unit.
- Parsed JSON is cached per file and revalidated by `(ino, mtimeMs, size)`:
  sessions, profiles, the login index, the game catalog and every sheet are
  parsed once, `writeJsonAtomic` invalidates the entry, and an external edit is
  picked up by the signature. Session revocation and account blocking stay
  immediate, a corrupt `sessions.json` is still fail-closed, the history journal
  parse is cached the same way, and guest requests no longer copy an unchanged
  sheet.
- Data files are written as compact JSON (same schema and fields; pretty files
  are still read): a character file drops from 4.6 KB to 3.1 KB, while the
  user-facing export stays pretty.
- **One process per data directory** is a requirement, not a recommendation:
  the read cache only knows this process's writes and per-sheet locks are
  in-process, so `pm2 cluster`, several systemd instances or workers on one
  data dir are unsupported.

### Fixed

- A burst of parallel writes no longer answers `500 Data directory is locked`
  or stalls the event loop: the lock wait is a FIFO queue, not 50 pollers
  colliding on `mkdir` (event-loop p99 fell from 729 ms to 12 ms at 50 virtual
  users).

## [0.15.0] - 2026-11-22

A public about page and a core footer, and the phone gets layouts that fit.

### Added

- A core footer on all 11 screens: version, short commit, branch (from `md` up),
  repository, MIT license and a link to `/about`. It sits in the flow at the end
  of each page's scrollable `main` and is pinned to the bottom of a short page,
  so it no longer leaves a gap under the content.
- A public `/about` page, readable without signing in: what the project is, the
  stack, where `data/` lives and that it stays on your own server, the
  intellectual-property disclaimer, links to the source, changelog, license and
  issue tracker, and the running version.
- The tab icon is served on every page: `app/favicon.ico` covers `/login`,
  `/settings` and `/admin`, where the dynamic component is not mounted, so
  `/favicon.ico` no longer answers 404, and a plugin icon returns to the core
  one after an SPA transition.
- Below 768 px the admin games list and the bulk stats editor render a card per
  row instead of a table cropped halfway: the status select, the visibility
  checkbox and the gear stay reachable, card fields are labelled from the
  column headers, and the table is kept from `md` up with inner scroll.

### Changed

- The version label lives only in the footer: it is gone from the login card,
  the demo landing and the profile menu, and the footer shares one
  `/api/version` request per tab through `useAppVersion()`.
- The 768 and 1300 px thresholds are declared once in `src/lib/viewport.ts` and
  read through `useViewportFlags()`; the unused `ui/sidebar.tsx` and
  `use-mobile.tsx` (a second copy of 768) were removed, and the manual
  `viewport`/`title` tags in the root layout gave way to the `metadata` and
  `viewport` exports.

### Fixed

- Compact navigation scrolls again. D&D had no section anchors at all and Dark
  Heresy lacked skills/talents, so tapping the rail did nothing; the page now
  scrolls `main` to the section after the layout settles, with padding and
  clamping, repeats the scroll on a second tap, and warns in development when an
  id does not resolve.
- The rail itself scrolls on a short screen: on 360×640 the last buttons used to
  sit outside the window.
- Guest links use the mobile layout on the phone: the DH and D&D share pages no
  longer scroll sideways, their panels stack in a column, and no compact rail
  appears — a guest has no rail to switch sections with.
- iOS no longer zooms the page when a field gets focus: fields below 768 px use
  16 px on focus.
- Touch targets on the phone: dialog and sheet close buttons and destructive
  icons are 40×40, the D&D inspiration `±` and the rail buttons are at least
  32×32 with accessible names, and the DH characteristic dots keep their 12 px
  look inside a 24×24 hit area, so a tap 10 px off centre still counts.
- The demo buttons on the landing wrap their captions, so the Russian
  "Dungeons & Dragons · 5-я редакция" no longer pushes the grid 8 px past
  `main`.
- The document no longer carries two `viewport` meta tags, and removing the
  `<link>` nodes in `DynamicFavicon` no longer breaks the next SPA transition
  (`removeChild of null`).

## [0.14.0] - 2026-11-21

Right sheets close with a swipe, and plugins can opt into their own theme font.

### Added

- A plugin may import `next/font/local` (exact match; the rest of `next/*` stays
  forbidden) when it prefers that route. `@font-face` in the game's CSS module
  remains the recommendation: Turbopack hoists the CSS and preload links of a
  font module imported from a lazy chunk into every page.
- The admin Games table has a gear per edition that opens **Game settings**: a
  "Use the game's theme" switch stored as `useHostTheme` in
  `game-catalog.json`, applied without a rebuild to the sheet, `/share` and
  `/demo`; a reset back to the game theme; and a link to the demo. The first
  column now shows the game family and the second the edition.
- Right sheets — notes, quest journal, experience log, narrative and backstory —
  close with a rightward swipe on touch screens: the panel follows the finger and
  closes past `max(80 px, 25% of the width)` or faster than 0.5 px/ms. Text
  fields, selects and contenteditable areas are exempt, and vertical scrolling
  stays with the browser; the close button, Escape and the overlay still work.

### Fixed

- A guest share link is interactive again. The sheet is no longer `inert`:
  inputs and textareas are read-only, checkboxes and switches are disabled, and
  the narrative and experience log stay in view mode, so collapsing a section,
  opening info popovers and switching the history tab work again. Server-side
  write protection and the no-op mutations are unchanged.

## [0.13.0] - 2026-11-20

Plugins can theme their own sheet, and the core stops importing game folders.

### Added

- `ui.theme` in the plugin manifest: a plugin declares scoped light/dark design
  tokens (12 fixed tokens, colors as HSL triplets, `radius` as a length) and the
  sheet page applies them for that game only. Plugin API is now 1.4.0, and a
  plugin may ship a theme font that is loaded lazily (a failed chunk keeps the
  host fonts).
- Two core-purity gates: the core may not import a game folder
  (`check-core-imports.mjs`), and core CSS or string literals may not name a
  game (`check-core-purity.mjs`, with a ratchet for the current debt).

### Changed

- Games are independent copies: Dark Heresy family rules live inside each
  edition instead of `src/games/shared`, sheet styles are CSS modules per game
  (`dnd5e/sheet.module.css`, `dh1/…`, `dh2/…`) instead of `globals.css`, and
  the 2e data generator moved to `src/games/dh2/scripts` — no game scripts or
  game paths remain in the repo root or in `predeploy.sh`. Two dead CSS rules
  were removed with the move.
- Visual specs and baselines moved into the plugin folders; the host specs check
  only geometry, so the host test suite stays green without any stock edition.
- Alike Dark Heresy mechanics (stat arithmetic, cumulative skill training, the
  import-review banner) are copies inside each edition instead of a shared
  layer; a parity test compares their behaviour and skips when one edition is
  absent.
- Host unit tests no longer require a specific edition: the game catalog,
  slots, translations, admin badge and password helpers read the registry and
  files, and edition scenarios are guarded with `it.runIf(hasPlugin(id))`.
  Removing `src/games/dh2` now leaves `npm run verify` green (build and a
  temporary-server smoke test included).

### Fixed

- The compact characteristics block on mobile and tablet no longer draws Radix
  checkmarks inside the 10 px step boxes.
- The import review mode survives a hard navigation (the mark lives in the tab's
  sessionStorage), so an imported sheet keeps its review banner after the
  segment reloads.

## [0.12.0] - 2026-11-20

Custom resources, immediate Madness/Corruption steppers and a stable Equipped
toggle.

### Added

- Custom resources sit inside "Items" with their own plus/minus; the schema and
  `customResources` are unchanged.
- Madness and Corruption are edited with `−`/`+` buttons around the value
  (step 1, not below zero, saved immediately) instead of a modal and the
  points edit mode; notes stay in the popover.

### Changed

- The inventory model is split per game: `InventoryItem` no longer lives in the
  shared types — DH1 has quantity/weight/price, DH2 quantity/weight, D&D 5e
  keeps its previous shape — and the core no longer re-exports the item type.

### Fixed

- Toggling "Equipped" in read mode no longer rolls back when a neighbouring
  section saves: the equipment list is read from the current sheet and saved as
  one patch.

## [0.11.0] - 2026-11-19

Stale tabs notice a new build, error screens stop reloading silently.

### Added

- `/api/version` reports `buildId`: the deployment id in production
  (`deploymentId` comes from the build commit, with `.next/BUILD_ID` as the
  fallback) and a per-process id in development. `next.config.ts` sets
  `deploymentId`, so Next itself appends `?dpl=` to static assets.
- A tab notices a new server: it polls `/api/version` every 60 s in production
  (15 s in development), only while visible, and immediately on focus,
  `visibilitychange` and `online`. When the build differs it shows an
  "application updated" banner instead of silently running stale JS.
- `npm run check:build-id` probes any stand from outside; `docs/deployment.md`
  gained a "New build and stale tabs" section.

### Changed

- Error screens (`app/error.tsx`, the sheet error boundary) offer "Retry" and
  "Reload page" buttons instead of reloading on their own; a chunk-loading
  failure is recognised by its text and ends in that banner or screen instead of
  a stuck spinner.
- A lint rule forbids a static `xlsx` import in client modules, so the Excel
  library stays in the lazy chunk.
- `npm run verify` now checks CRLF in the index and in the working tree
  (`npm run eol:check`; the tree is fixed by `npm run eol:fix`).

### Fixed

- The tab no longer reloads itself on forms: the creation wizard, the stats
  editor and any focused input count as unsaved state and only get the banner,
  so the player does not lose input mid-edit.

## [0.10.1] - 2026-11-19

Plugin scaffolding, contract alignment and the decision canon.

### Added

- `npm run plugins:scaffold -- <id> [--game] [--order] [--title] [--title-ru]`
  copies the reference fixture into `src/games/<id>/` with the same rules the
  template gate enforces and regenerates the registry, so a new edition starts
  from a passing plugin instead of a copy with stale ids.
- `docs/decisions.md`: the canon of decisions D1–D21 plus troubleshooting and
  language rules, so plugin authors read one page instead of the commit log.

### Changed

- The plugin contract marks `normalize` and `merge` as required (SDK v1) and
  `game.description` as mandatory, matching what the schema and the registry
  gate already enforced. `docs/plugin-sdk.md` lists the fields to rename when
  the template is copied, and the test map is aligned with the code.
- Host plugin tests take the plugin list from the registry instead of a
  hard-coded list, so a newly scaffolded edition is picked up automatically.

### Fixed

- The generated registry sorts imports the way Prettier does, so
  `plugins:generate` no longer leaves a formatting diff.
- The reference fixture keeps the host service fields in its schema and passes
  the contract as a full plugin, including a copy under another id.

## [0.10.0] - 2026-11-18

Server-side derived values, declared migration chains and an honest API schema.

### Added

- The server recalculates derived sheet values (`DCS_SERVER_DERIVE`, on by
  default; `=0` is the emergency brake): creating or updating a sheet runs the
  plugin's `derive` hook before the diff and the write, so level and
  proficiency bonus (or DH characteristics and their consequences) can no
  longer contradict each other in the stored file. Documents written by older
  versions are recalculated when they are read or normalized.
- Plugins declare a full migration chain: D&D 5e ships 1→2 and Dark Heresy
  1→5 (`from`/`to`/`entry` per step). The chain validator now also runs for a
  manifest that declares no steps, and applied steps are reported.
- `derive` and `derived` in the plugin manifest: a plugin names its derivation
  entry point and the field paths it owns. The manifest fields are additive,
  `PLUGIN_API_VERSION` stays `1.3.0`.
- Negative conformance tests: schemas reject out-of-range values (D&D level
  1–20, characteristics 1–30; DH characteristics and Influence 0–100) and an
  empty sheet name in a request, with `issues[].path = "name"`.

### Changed

- `openapi.json` derives `Sheet_<systemId>` and `SheetInput_<systemId>` from the
  registry zod schemas, so the documented `required` fields match what the API
  really accepts; `Character` is an `anyOf` over editions and the component
  description carries the manifest `schemaVersion`.
- Excel export loads SheetJS on demand instead of shipping it in the initial
  client graph.
- The core no longer formats game fields: the admin character list shows a
  generic Details column (labels come from the plugin `CardSummary` slot), and
  the game dictionaries own their Excel captions and import-preview fields.
- UI slot names are normalized, and the manifest check fails on an unsupported
  `pluginApi` range instead of silently ignoring it.

### Fixed

- A Dark Heresy sheet without `systemId` (or with only
  `gameSystem: "Dark Heresy"`) no longer opens as DH1: the bare alias is gone
  and such a sheet opens read-only as "plugin missing" until its edition is
  known (ADR 0004).

## [0.9.1] - 2026-11-18

Plugin lifecycle guard and sheet access for a removed game.

### Changed

- `npm start` now runs `plugins:check` first (`prestart`): the server refuses to
  boot with a stale generated registry instead of failing later on import.
  Adding or removing a game is still: plugin folder → `npm run plugins:generate`
  → rebuild → restart (see [game-modules.md](docs/game-modules.md)).
- Plugin test suites moved next to the plugins: host specs no longer know about
  a specific game, and `test:plugin`, `test:visual:plugin` and `test:layout`
  run per-plugin checks with a layout budget.

### Fixed

- Removing a game plugin no longer breaks the app: sheets of the removed game
  stay in the list, open in a read-only "plugin missing" view instead of a 500,
  and are still exported as JSON and in a full backup.

## [0.9.0] - 2026-11-18

Import review mode, partial plugin locales and per-game favicons.

### Added

- Imported sheets open in a review mode: a banner lists the empty required
  creation fields (DH1 home world and career, DH2 home world, background and
  role) and lifts the creation locks until the player confirms. It works for a
  single sheet and for a package import and does not change the sheet schema.
- A plugin may declare a subset of the site languages and extra locales (`i18n`
  is a map, `en` or `ru` is required): a plugin that ships only RU is shown on
  EN through the site-language fallback instead of raw keys. Plugin SDK is now
  1.3.0.
- Every game ships its own favicon in `src/games/<id>/assets/`, so the tab icon
  follows the open sheet; the shared `public/favicon-dh*` / `favicon-dnd*`
  files are gone.

### Changed

- Dashboard cards show the full "game · edition" name again; the short code
  stays in the admin list only.
- Character history labels values from the game dictionaries: no raw codes or
  JSON paths in the timeline, boolean characteristic-advance lists render as
  `0/4 → 1/4`, and the shared history fields are an explicit allowlist.

## [0.8.0] - 2026-11-17

A show/hide password toggle and dialogs that open in place.

### Added

- Password fields have a show/hide toggle on the login, registration,
  recovery, settings, admin edit and account deletion forms.

### Changed

- `Dialog`/`AlertDialog` open in place with fade+zoom instead of sliding in
  from the top-left corner, are capped at the viewport height with internal
  scrolling, and keep a 1rem gutter on mobile. The right-side sheet is
  unchanged.

## [0.7.0] - 2026-11-17

Plugin SDK 1.2, creation hints in notes and the owner name on share pages.

### Added

- Creation hints are written to the character's notes as markdown; the Notes
  sheet opens once after creation so the player can copy them (any game may
  request this via the Plugin SDK).
- Guest share sheets show the owner's display name.

### Changed

- Plugin SDK 1.2: `manifestVersion` 2 (`game.description` is now required),
  `CreateFormCompletion` for post-creation panels, and game families generated
  from plugin manifests instead of a hand-written core list.
- Login and landing copy no longer name specific games.

## [0.6.9] - 2026-11-16

### Changed

- Deployment/caching: HTML responses are not cached and the `/:path*` proxy
  rule is restored, so a rebuild no longer breaks hydration.

## [0.6.8] - 2026-11-16

Notes, structured conditions, XP journal and sheet polish.

### Added

- Markdown Notes and Backstory in a right-side sheet.
- Structured Insanity/Corruption conditions for DH1 and DH2.
- XP journal sheet and an "Add XP" button on DH sheets.
- Short edition code in the admin character list.

### Changed

- DH1/DH2 Info block regrouped; "Fate points" is labelled on the sheet.
- DH2 can edit empty creation fields and gender.

### Fixed

- `playerName` removed from the DH1 schema/history; equipment "Not equipped"
  opens after adding a weapon.

## [0.6.7] - 2026-11-16

DH2 second-edition content and sheet depth.

### Added

- DH2 psychic rating, elite advances, aptitude block, Influence/Requisition,
  creation choices and wound/Fate ranges.
- Talent hints during DH2 creation; divinations and RU terms aligned with the
  RU book.
- Guest draft banner on creation.

### Fixed

- DH2 starter skills no longer contain `undefined`; RU sheet terms and skill
  names corrected.

## [0.6.6] - 2026-11-16

### Fixed

- DH2 starter skills no longer contain `undefined` entries.

## [0.6.5] - 2026-11-15

DH1 sheet blocks and DH2 progression.

### Added

- DH1: new sheet blocks, world features, starting profiles and career starting
  packages; three "Inquisitor's Handbook" worlds.
- DH2: purchase skills/talents with XP using the 2-2/2-4/2-6 cost tables;
  experience journal window; manual XP purchases and hidden wealth.
- Documentation for per-edition sheet schema versions.

### Fixed

- Nested history fields and array items are labelled; DH1/DH2 armour types and
  history labels translated.

## [0.6.1] - 2026-11-13

Change history and read-only sharing.

### Added

- Character change history: diff engine, 30-minute sessions, timeline, history
  API (`GET/DELETE /api/characters/{id}/history`) and an optional history view
  in guest links.
- Share links: revocable/expiring read-only sheet links, optionally including
  history.

### Security

- Owner-only history API; token-only guest access; history values sanitized for
  guests.

## [0.5.3] - 2026-11-13

### Added

- Offline Firebase migrator moved into the repository; dev/prod deploy scripts.

### Fixed

- Deploy scripts no longer overwrite themselves and run from their own
  directory.

## [0.5.2] - 2026-11-13

### Changed

- Character sheet moved to `/character/[id]`.
- `/api/version` reports the local git commit.

## [0.5.1] - 2026-11-13

Security hardening.

### Security

- scrypt password hashing, server-side session registry (`jti`), recovery-flow
  takeover protection, path-traversal fix in character API, request schema
  validation, security headers and same-origin API docs.

## [0.4.2] - 2026-11-12

### Changed

- Repository conventions (AGENTS.md), English docs, stricter TypeScript and
  atomic legacy import with `schemaVersion` protection.

### Fixed

- Form validation errors are visible and focus the first invalid field; screens
  no longer hang on a spinner; import errors are translated.

## [0.4.1] - 2026-11-12

Plugin architecture and licensing.

### Added

- Plugin SDK: manifests, generated registry/dictionaries, game modules, UI
  slots, bulk editor and admin plugin catalog.
- MIT license.

## [0.3.0] - 2026-11-12

Modular games and portable export.

### Added

- Game → edition → character creation wizard; independent D&D 5e, DH1 and DH2
  modules; export envelope 3.0 with per-module adapters; character schema
  migrations; i18n namespacing and per-module dictionaries; OpenAPI docs,
  `/api/health` and `/api/version`; admin roles and tester visibility; tablet
  visual baselines.

## Before 0.3.0

Early self-hosted prototype: local accounts, D&D 5e and Dark Heresy sheets,
character creation, export/import, themes and the first visual regression set.
