# Digital Character Sheets

**Free, open-source (MIT), self-hosted campaign hub for tabletop RPGs:
character sheets, a GM table and a shared TV screen.**
D&D 5e and Dark Heresy 1e/2e in your browser, on your own server: JSON files on
disk, no database, no cloud account. English and Russian UI.

Unofficial fan project: D&D, Dungeons & Dragons, Dark Heresy and Warhammer
40,000 are trademarks of their respective owners; see [NOTICE](NOTICE) and
[CONTENT-POLICY.md](CONTENT-POLICY.md).

A campaign hub for a real table: each player keeps their own sheet, the GM runs
one table with grants, invites, notes and a session journal, and the TV shows
the active scene, party vitals and visible enemies.

**[Live demo](https://dcsheets.space/demo)** ·
[Download](#download-for-windowsmacoslinux) · [Quick start](#quick-start) ·
[Documentation](docs/README.md)

## Demo

![Digital Character Sheets — Dark Heresy 2e demo](docs/media/demo-hero.gif)

A GM builds a table and a scene, players create and attach their sheets, and
the shared table TV follows the party's wounds live. [Video poster](docs/media/demo-poster.png).

## Features

- Full character sheets for D&D 5e and Dark Heresy (1st and 2nd Edition):
  stats, skills, combat, inventory, spells, psychic powers, quest journal and
  notes.
- **Read-only guest links:** share one sheet with a game master or friend; the
  link needs no account, is revocable and expires, and the sheet cannot be
  edited. History can be included per link (off by default). See
  [docs/sharing.md](docs/sharing.md).
- **Change history:** every save leaves a readable diff, grouped by game
  sessions, for long campaigns. It is owner-only and bounded; see
  [docs/character-history.md](docs/character-history.md).
- **Game tables for a GM and players:** membership, per-sheet grants with
  section permissions, an invite code and link, a table screen with the roster,
  read-only sheets, GM notes, handouts and a session journal. One edition per
  table; the owner archives it read-only or moves it to a 14-day trash. See
  [docs/parties.md](docs/parties.md).
- **Live tables:** an open table screen shares one authenticated SSE
  invalidation stream per tab, and the TV uses the same transport; while the
  stream is healthy the periodic polls stop and a missed event is covered by a
  safety read, with polling as the fallback when the stream is unavailable.
  Active streams are bounded by the `DCS_LIVE_MAX_*` limits (1000 per process,
  64 per IP, 8 per user, 24 per table, 4 per TV link). See
  [docs/deployment.md](docs/deployment.md).
- **Scenes and a shared TV screen:** vector maps with tokens, per-scene
  initiative and a full-screen editor; a public read-only display link shows the
  active scene, party vitals and visible enemies on a TV or tablet without an
  account. Shapes and whole groups can be rotated, scaled and skewed right in
  the editor — arcs and Bézier curves stay exact, and the knife and Boolean
  merge/subtract work on the transformed shapes — with one undo per gesture and
  a numeric Transform panel. A scene can also carry a surface texture — Off,
  Soft or Strong — that adds procedural stone, water, hazard, decor and wall
  patterns to floors, ground and walls; the choice is saved with the scene and
  looks the same in the editor, on the TV, in GM run and for players (new
  scenes start at Off, so existing maps keep their look). Every shape — walls,
  doors, hazards and open lines — can set its own stroke thickness (0.1–2
  cells; the inspector shows the field only where the stroke is visible), and
  walls can have a dashed style; both show in the diorama as well as on the
  flat map. Unsaved edits are kept in the browser tab and survive scene
  schema upgrades; in the location overview **Link doors** creates mutual
  transitions between neighbouring scenes with doors on their shared side
  without touching manual ones (and finishes the missing reverse side if an
  earlier run was interrupted). The GM workspace keeps mode, scene, location and
  chapter in the URL, and old Scenes-tab links redirect to it.
  The GM previews and the run screen show live HP from linked character
  sheets. On a TV the scene has three presentations — an
  isometric SVG diorama with extruded walls and token standees with HP/turn
  rings (default), a flat map and a 30° skew; the TV chooses manually, and the
  GM can push the view from the run screen at any time (`As on TV` returns
  control to the TV). Tablets and phones stay flat; editing is available on tablet and
  desktop, while a phone is run-only (direct edit mode shows an explanation). Saved token moves glide on the TV (180–320 ms, label and leader
  included), while the editor, previews, GM run and reduced-motion keep the
  still frame. The TV follows the table through an SSE invalidation stream and re-reads its payload only when something changes; a 2.5 s polling fallback remains for proxies or networks where the stream is unavailable. Viewing surfaces frame the map by its occupied content: the TV
  fits it into its 4:3 frame, and the read-only scene viewer and every GM/player
  preview use the same auto-fit (a one-cell margin, a 6×6-cell minimum, static
  geometry sets the baseline and tokens only expand it), while the editor and
  the run screen keep the full grid. The Scenes library, location overview, run
  screen, scene editor and read-only location viewer share one **Live /
  «В эфире»** status for the scene on the display, the TV corner follows one
  control standard, The editor now has vertex
  handles for polygons, lines, Bézier paths and arcs (drag, add, delete,
  `largeArc`/`sweep` flags, keyboard nudge, one undo per gesture, correct
  under rotated/scaled objects), a **Layers** tab with group blocks, tokens and
  move-to-front/back controls, copy/paste of selected objects between scenes
  and tables (sheet links are stripped when the table differs), scene
  duplication without portals, and **Export scene**: the current flat, skew or
  diorama view as standalone SVG or PNG (1×/2×, scene or transparent
  background, hidden GM tokens never included). New scenes can start from five
  built-in templates (Empty, Room, Corridor, Arena, Camp/tavern) or from your
  own templates saved in this browser on this device (up to 20 per table).
  Tokens can be grouped and moved as one formation (Ctrl+G / Ctrl+Shift+G,
  click and stack rules, a shared clamp at the map edge, one undo per drag);
  HP, initiative and visibility stay per token, token groups have no transform
  handles, and the TV/player screen never sees the group — it looks the same as
  before. Closed walls now carry an explicit **Line / Area** mode: **Area**
  fills the footprint (room walls and pillars), **Line** keeps a contour (the
  arena ring); new closed walls default to Area, the inspector switches a
  selected wall, and the mode survives flat, skew, diorama, TV, templates,
  knife/Boolean and export/import. Scenes with explicit wall modes, token
  groups or per-shape thickness require the current format (scene v12, export
  5.11, API 1.20.0); existing maps are upgraded at launch by the offline
  `data:upgrade` (manual `--dry-run`/`--apply` remain).
  Dense maps render lighter with adaptive level-of-detail sampling, and long
  labels wrap, shrink in the diorama and truncate with the full text in the
  tooltip and accessible name. See
  [docs/parties.md](docs/parties.md) and
  [docs/system/display.md](docs/system/display.md).
- **Play on your own Wi-Fi:** run the app on a laptop at the table and let
  players join from phones or tablets on the same trusted local network — no
  internet connection and nothing to install on their devices. LAN mode is an
  explicit opt-in; see [docs/lan.md](docs/lan.md).
- Local accounts with a recovery phrase, password change and account deletion;
  optional TOTP two-factor authentication with QR enrollment and one-time
  backup codes.
- Portable JSON export/import for one sheet or a full backup (sheets and owned
  tables), plus Excel export.
- English/Russian UI, light/dark/warm themes, compact sheet view, independent
  text and UI scaling, and an optional «keep the screen on» toggle for long
  sessions.
- Admin panel at `/admin`: users, roles, password resets, blocking, deletion,
  plugin management and the mail queue. See [docs/admin.md](docs/admin.md).
- **Optional email channel:** a login that is an email can be confirmed, used
  for password reset and security notices; an administrator can send a service
  letter. Off by default and switched per instance; see
  [docs/mail.md](docs/mail.md).
- **Games and editions are plugins:** a folder with a `plugin.json` and a
  custom React sheet/form, discovered at build time. Adding one needs no core
  edits — see [docs/plugin-sdk.md](docs/plugin-sdk.md). Game names are
  trademarks of their owners; the project is unofficial ([NOTICE](NOTICE)).

## Download for Windows/macOS/Linux

Download the latest release from
[GitHub Releases](https://github.com/digitalcharsheets/digital-character-sheets/releases).
No terminal, no Node.js install and no npm are needed: on Windows run the
installer (or unpack the zip), on macOS and Linux unpack one archive and start
the app with a double-click.

| Your computer                     | Download this file                                                                          | Start                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 10/11 x64                 | `dcs-<version>-win-x64-setup.exe` (installer) or `dcs-<version>-win-x64.zip` (portable kit) | Double-click the installer — it installs for the current user, creates Start Menu (and desktop) shortcuts to the tray, optional autostart and an uninstaller in Settings → Apps; or unpack the zip and double-click `start.cmd` |
| macOS on Apple silicon (M-series) | `dcs-<version>-mac-arm64.zip`                                                               | Unpack, then right-click `start.command` → **Open**                                                                                                                                                                             |
| Linux x64 (glibc)                 | `dcs-<version>-linux-x64.tar.gz`                                                            | Unpack, then run `start.sh`                                                                                                                                                                                                     |

The zip/tarball downloads are the **L1 bundled kits**: each archive contains the
pinned Node.js runtime under `runtime/` (with its license), the launcher, the
`start.*` wrappers, the built server and the operator documentation
(`RUNNING.md`, `docs/lan.md`, `docs/deployment.md`, `ops/`). The Windows kit and
installer also carry the native tray `dcs-tray.exe` and the desktop-agent
modules (`desktop-agent.mjs`, `desktop-ops.mjs`, `desktop-protocol.mjs`,
`desktop-settings.mjs`, `desktop-uninstall.mjs`). The Windows installer wraps
the same win-x64 kit: it installs the app under
`%LOCALAPPDATA%\DigitalCharsheets\app` (the folder can be changed), no
administrator rights or UAC are needed, and user data stays in
`%LOCALAPPDATA%\DigitalCharsheets\data` — updates and uninstalling keep it by
default. The Start Menu folder and the desktop have the app shortcut (both
start the tray); starting with Windows is off by default and can be enabled in
the installer, the first-run dialog or the tray menu. LAN access is enabled from
the tray menu or the installer's LAN option (one administrator confirmation;
cancelling it does not fail the install). The interactive installer starts
with a language dialog (English/Русский) and remembers the choice for the
uninstaller; a clean install also sets the tray language, which can be changed
at any time in the tray Settings (System default / English / Русский) and takes
effect immediately. `/S` installs and uninstalls show no language dialog. The tray icon starts the server in
the background, opens the browser, shows the server state, backs up and restores
data, changes the port and moves the data folder. On the first start it shows
the first-administrator login once (with copy/open/autostart controls); players
on the same Wi-Fi open `http://<ip>:<port>` from their phones, or scan the QR on
the `/connect` page (the launcher opens it with `--open-connect`, and `/admin`
links to it in LAN mode). Nothing is installed system-wide and no internet
connection is needed after the download. The data folder, `--portable` mode,
installer/uninstaller details, backups, firewall and limits are described in
[docs/lan.md](docs/lan.md); `RUNNING.md` inside the archive is the operator
guide for backup, updates and troubleshooting.

**One confirmation from the operating system.** The setup and the kits are not
signed with a paid Windows/macOS code-signing certificate, so the system may ask
once:

- **Windows SmartScreen:** click **More info → Run anyway** (the installer still
  shows no UAC prompt: it is per-user).
- **macOS Gatekeeper:** right-click `start.command` → **Open** → **Open** (or
  allow it in System Settings → Privacy & Security → **Open Anyway**).

Do not disable SmartScreen or Gatekeeper. After that one confirmation the setup
or kit starts normally. `SHA256SUMS` (and `SHA256SUMS.sig` when the release is
signed) verifies the downloaded files; that is release integrity, not an OS
signature.

**Intel Macs are the second wave.** `dcs-<version>-mac-x64.zip` is planned for
the second wave and is not part of this release; the macOS kit here is Apple
silicon (`mac-arm64`) only. On an Intel Mac, use the Node archive below with
Node.js >= 22.12, or wait for the `mac-x64` kit.

**Already have Node.js >= 22.12?** The Node archive (**L0**) is still published:
`dcs-<version>-node.tar.gz` and `dcs-<version>-node.zip` carry the same server,
launcher, `start.*` wrappers and docs without a bundled runtime. Unpack it,
then run `start.cmd` / `start.command` / `start.sh` (they use your installed
`node`) or `node start.js`; the archive's `RUNNING.md` covers the manual start,
`DCS_DATA_DIR` and the LAN variables. See
[docs/deployment.md](docs/deployment.md) for the archive contents and
`SHA256SUMS` verification.

## Quick start

Requirements: **Node.js >= 22.12** and npm 11 (`.nvmrc` points to 24).

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>.

- Data lives in `./data` and is gitignored. Point the app elsewhere with
  `DCS_DATA_DIR=/path/to/data`.
- On the first start the app creates a service administrator if there is no
  active one. The generated login and password are printed to the server console
  and written to `data/.initial-admin.txt` (mode `0600`) — change the password
  after the first login. See [docs/admin.md](docs/admin.md).

## Production

```bash
npm run build
npm start
```

Set `DCS_DATA_DIR` to a persistent writable directory and run behind HTTPS; the
session cookie is `Secure` and uses the `__Host-` prefix in production by
default. `DCS_COOKIE_INSECURE=1` is a local-http opt-out only. The full
environment-variable table and backup notes are in
[docs/deployment.md](docs/deployment.md).

For a table on a laptop in a trusted local network, LAN mode serves the same app
over plain HTTP to phones on the same Wi-Fi (`DCS_LAN=1`); it uses no TLS and is
not for the internet. See [docs/lan.md](docs/lan.md); a public instance still
needs HTTPS as above and the checklist in [docs/go-live.md](docs/go-live.md).

Running an instance for other people? Start with the
[operator kit](docs/operator-kit/README.md): responsibilities, limits and links
to the operator guides (not legal advice).

## Documentation

Start at **[docs/README.md](docs/README.md)** — it explains the structure and
rules for adding documentation. The same pages are rendered by the app at
`/docs` (no sign-in), and the API reference stays at `/api/docs`. Useful pages:

- [Plugin SDK](docs/plugin-sdk.md) — how to add a game/edition (`plugin.json`,
  UI slots, i18n, schema baseline, conformance).
- [Architecture](docs/architecture.md) — stack, auth/session, startup checks.
- [Data storage](docs/data-storage.md) — on-disk layout and `user.json` schema.
- [HTTP API](docs/api.md) — endpoints and the `/api/docs` / `/api/openapi.json`
  reference; human-readable docs are at `/docs`.
- [Administration](docs/admin.md) — `/admin`, roles, first administrator.
- [Export format](docs/export-format.md) — portable JSON/Excel envelope.
- [Development](docs/development.md) — setup, scripts, code style, release versions.
- [Changelog](CHANGELOG.md) — released app and plugin SDK versions. Game
  plugins have their own: [DH1](src/games/dh1/CHANGELOG.md),
  [DH2](src/games/dh2/CHANGELOG.md), [D&D 5e](src/games/dnd5e/CHANGELOG.md),
  [sandbox](src/games/sandbox/CHANGELOG.md).
- [Testing](docs/testing.md) — unit, smoke, visual and pre-deploy checks.
- [Deployment](docs/deployment.md) — production start, env vars, backups.
- [LAN mode](docs/lan.md) — offline play on a trusted local network: setup,
  firewall, backups, upgrades and limits.
- [Operator kit](docs/operator-kit/README.md) — operator responsibilities,
  limits and links to the operator guides (not legal advice).
- [Security policy](SECURITY.md) — reporting a vulnerability, scope, secure
  configuration and known residual risks.
- [Accessibility](ACCESSIBILITY.md) — supported environments, automated axe
  checks and how to report a barrier.
- [Release signing](keys/README.md) — SSH Ed25519 signatures for archives and
  tags.

## Contributing

Bug reports, feature requests and pull requests are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md); adding a game or edition has its own
checklist in
[Adding a new game](CONTRIBUTING.md#adding-a-new-game). Ownership, review and
the release checklist are in [docs/maintainers.md](docs/maintainers.md).
Participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md). Report
security issues privately as described in [SECURITY.md](SECURITY.md). Content
and licensing boundaries are in [CONTENT-POLICY.md](CONTENT-POLICY.md) and
[NOTICE](NOTICE).

## Tech stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix/shadcn ·
local JSON storage · Vitest · Playwright.

## Acknowledgements

The project began as a Firebase Studio prototype. The current Next.js App Router
implementation was completed with assistance from Qwen. Thanks to the Next.js,
React, Tailwind CSS and Radix UI maintainers.

## License

The source code is MIT — see [LICENSE](LICENSE). The license covers the code,
not game rules, names or trademarks; the boundaries are in [NOTICE](NOTICE),
and the content rules are in [CONTENT-POLICY.md](CONTENT-POLICY.md).

Source code: <https://github.com/digitalcharsheets/digital-character-sheets>.

This project is not affiliated with, sponsored or endorsed by Wizards of the
Coast or Games Workshop. D&D, Dungeons & Dragons, Dark Heresy and Warhammer
40,000 are trademarks of their respective owners. The build ships no text from
the rulebooks: game data is limited to names, numbers and short mechanical
statements, example phrases are invented for the demo, and the player's own
text stays in the player's sheet.
