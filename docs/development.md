---
title: "Development"
description: "Local setup, npm scripts, code style, formatting, lint, typecheck"
---

# Development

Local setup, the npm scripts that matter day to day, and the code-style rules.

## Requirements

- Node.js **>= 22.12.0** (`package.json` engines; `.nvmrc` currently points to
  24).
- npm 11 (`packageManager: npm@11.19.0`).
- A writable data directory. The default `./data` is created automatically.

## Local setup

```bash
npm ci
npm run dev
```

`npm ci` also generates `src/games/*.generated.ts` (registry, dictionaries,
game families) via `postinstall`; the files are derived from
`src/games/*/plugin.json` and are not tracked in git. If you removed them by
hand, run `npm run plugins:generate`.

Open <http://localhost:3000>. The first server start creates the data directory
and runs the startup **preflight**: profiles, sheets, scenes and parties must be
on the current baseline versions (profile 9; sheets 4/11/9/5; scene 12; party 5).
A data directory with older files is converted before the server starts:
`predev` runs `npm run data:upgrade -- --auto` (the same automatic call exists in
`scripts/start.mjs`, the archive `start.js` and the launcher). The in-process
preflight remains the guard if automatic conversion is disabled
(`DCS_AUTO_UPGRADE=0`), failed or skipped: the server prints the files and the
`npm run data:upgrade -- --dry-run` command instead of starting. On a clean or
baseline data directory the startup fills missing profile fields, rebuilds the
login index and, if there is no active administrator, creates the bootstrap
admin — watch the server console or `data/.initial-admin.txt` (see
[admin.md](admin.md)). For a reviewed conversion, stop the server, back it up,
run `npm run data:upgrade -- --dry-run`, then `--apply`, and start the build
(see [deployment.md](deployment.md)).

To keep development data out of the repository, point the app at another
directory:

```bash
DCS_DATA_DIR=/tmp/dcs-dev npm run dev
```

**Instrumentation and the dev server.** `src/instrumentation.ts` is the Next.js
entry for both server runtimes and only chooses the runtime: on anything other
than `NEXT_RUNTIME === 'nodejs'` it returns immediately, otherwise it dynamically
imports `./instrumentation-node` and awaits `registerNode()`. All Node-only work
— env validation, the LAN warning, TOTP key check, startup
maintenance/preflight, mail worker, memory watchdog and the daily maintenance
sweep — lives in `src/instrumentation-node.ts`. The split keeps Node-only
imports (`node:fs`, `node:path`, `BroadcastChannel`, `process.*`) out of the
Edge graph: Turbopack compiles `instrumentation.ts` for Edge as well, and a
static import would pull them in even behind the early `return`.

The runtime choice is pinned by `tests/unit/instrumentation-runtime.test.ts` and
the Node startup order and daily sweep by `tests/unit/instrumentation-node.test.ts`;
[deployment.md](deployment.md) covers the runtime consequences. To smoke it
locally:

```bash
DCS_DATA_DIR=$(mktemp -d) PORT=3199 npx next dev --turbopack
```

The server reports Ready, prints the `startup.*` JSON events and the
bootstrap-admin banner, and `/api/health` and `/` answer 200 without
Edge-runtime warnings.

## Production-like run

```bash
npm run build
npm start
```

`npm start` runs `prestart` (`plugins:check`), then `scripts/start.mjs` runs
`data:upgrade --auto` and only then starts the server with the data-baseline
preflight. Deployment details, reverse proxy and environment variables:
[deployment.md](deployment.md).

## Scripts

| Script                                                                         | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                                  | Next.js dev server with Turbopack.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run build`                                                                | Production build; Next sets `NODE_ENV=production`, so the command also works in PowerShell.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm start`                                                                    | Start the production server.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `npm run demo`                                                                 | Record the README demo: local production server with a temporary data dir, seeded Dark Heresy 2e scenario, ffmpeg assembly of the local MP4 plus `docs/media` GIF and poster. Opt-in; see [Demo recording](#demo-recording).                                                                                                                                                                                                                                                                                                                          |
| `npm run lint`                                                                 | ESLint (flat config, `next/core-web-vitals` + `next/typescript`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run lint:fix`                                                             | Safe ESLint autofixes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run format`                                                               | LF normalization, then Prettier (TS/JS/JSON/CSS/HTML/YAML/Markdown, shell, nginx, INI/systemd), clang-format for C++, @nsis/dent for NSIS and pwsh-formatter for PowerShell.                                                                                                                                                                                                                                                                                                                                                                          |
| `npm run format:check`                                                         | The same checks in read-only mode plus the line-ending check (CI/pre-commit gate).                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run format:cpp` / `format:cpp:check`                                      | clang-format write/check for `scripts/wintray` only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run format:nsis` / `format:nsis:check`                                    | @nsis/dent write/check for `*.nsi`; placeholders `{{…}}` are round-tripped unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run format:pwsh` / `format:pwsh:check`                                    | pwsh-formatter write/check for `*.ps1`/`*.psm1`/`*.psd1`; BOM is preserved.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run lint:shell`                                                           | ShellCheck (`-S warning`) for `*.sh`; explicit skip if the system tool is not installed.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `npm run lint:nsis`                                                            | NSIS syntax/preprocessor check via `makensis -PPO`; explicit skip if NSIS is not installed.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run lint:pwsh`                                                            | High-signal PSScriptAnalyzer rules via `eslint-plugin-powershell` (secrets, injection, `$null` comparisons, unused parameters); style rules stay in the formatter.                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run lint:rc`                                                              | Syntax of `*.rc` via MinGW `windres`; explicit skip if MinGW is not installed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `npm run lint:systemd`                                                         | Syntax/semantics of `*.service`/`*.timer` via `systemd-analyze verify`; ExecStart is neutralized for the check.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run eol:check`                                                            | LF in the index and the working tree; fails on CRLF (also a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run eol:fix`                                                              | Rewrite CRLF → LF in the working tree; nothing else changes (`format` runs it first).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run typecheck`                                                            | `tsc --noEmit`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run deadcode:check`                                                       | Dead exports and files without importers; allowlist with reasons and a `test-only` cap (also a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run raw-writes:check`                                                     | Raw `writeFile`/`rename`/`appendFile`/`cp`/`fs.promises.*`/`open` with a write flag outside `src/lib/storage`; the allowlist (`scripts/quality/raw-write-allowlist.json`) is **empty**, and the detector's own cases are covered by `tests/unit/raw-writes-check.test.ts` (also a step of `npm run verify`).                                                                                                                                                                                                                                          |
| `npm run systems:check`                                                        | System boundaries (imports, cycles) and file-size budgets; rules in `scripts/systems/`, allowlist with `max`/`reason`/`removeBy` (also a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                   |
| `npm run deps:check`                                                           | `knip`: unused/undeclared dependencies and binaries; exceptions with reasons live in `knip.jsonc` (also a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run assets:check`                                                         | Assets in `public/` without a reference and CSS classes without a consumer; allowlist with reasons in `scripts/quality/asset-allowlist.json` (also a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run data:upgrade -- [flags]`                                              | Offline data conversion 0.48 → baseline: dry-run by default (read-only report, exit 2 when changes exist), writes only with `--apply` after a full tar backup outside the data dir; `--auto` is the launch-point mode (apply only when needed, no-op on current data, disabled by `DCS_AUTO_UPGRADE=0`); refuses `--apply`/`--auto` with a live `.instance.lock`; flags `--data-dir`/`DCS_DATA_DIR`, `--invite-key`, `--backup-dir`/`DCS_BACKUP_DIR`, `--json`, `--help`; exit codes 0 (success/no-op), 2 (dry-run found changes), 1 (error/refusal). |
| `npm run licenses:check`                                                       | Dependency licences and `THIRD-PARTY-NOTICES.md` against the lockfile (also a step of `npm run verify`); `npm run licenses:write` regenerates the notices after a dependency change.                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run plugins:generate`                                                     | Regenerate `src/games/*.generated.ts` from the manifests (also `postinstall`, `predev`, `prebuild`, `pretest`).                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run plugins:check`                                                        | Compare the generated files on disk with the manifests (drift check after manual edits).                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `npm run icons:build`                                                          | Render tab icons from the SVG masters (`assets/brand/icon.svg`, `src/games/*/assets/favicon.svg`) and regenerate `src/games/favicons.generated.ts` (also `predev`, `prebuild`, `pretest`, `pretypecheck`).                                                                                                                                                                                                                                                                                                                                            |
| `npm run icons:check`                                                          | Re-render in memory; fail when a PNG/ICO lags behind its master (a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run ui:palette`                                                           | Re-render `public/ui/theme-palette.png` from the static UI-kit board; run it after a token or component change.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run docs:generate`                                                        | Regenerate `docs/meta.json` and `docs/adr/meta.json` from the map in `docs/README.md` (also `predev`).                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run docs:check`                                                           | Compare the documentation meta files with the map (a step of `npm run verify`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm test`                                                                     | Unit and integration tests (Vitest).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run test:host`                                                            | Host unit tests only (`tests/unit`, plugins excluded).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run test:games`                                                           | Plugin unit tests only (`src/games/*/tests/unit`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:plugin -- <id>`                                                  | Unit tests of one plugin (id, fixture name or path); includes `section-sdk` and `sdk-render` tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `npm run test:integration`                                                     | Integration tests only (`tests/integration`: mail transport and LAN cookies).                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run test:changed`                                                         | Vitest for files affected by the current git diff (`--changed`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `npm run test:watch`                                                           | Vitest in watch mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run test:smoke`                                                           | HTTP smoke test against a running server (default `http://localhost:3000`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run test:dev`                                                             | Dev-proxy smoke: hydration through known dev hosts + `/api/health`/`/api/version`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:visual`                                                          | Playwright visual regression (full).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run test:visual:full`                                                     | Explicit alias for the full visual run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `npm run test:visual:fast`                                                     | Visual subset tagged `@fast`; `--list` prints the current cases.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `npm run test:visual:host`                                                     | Host screens only (`desktop`, `mobile`, `tablet` projects).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run test:visual:games`                                                    | Plugin screens only (`*-games` projects).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run test:visual:plugin -- <id>`                                           | One plugin's visual specs (`@plugin:<id>`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run test:visual:changed`                                                  | Only visual specs affected by the current diff.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npm run test:visual:prune`                                                    | List obsolete PNG baselines (`--write` to delete).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run test:visual:update`                                                   | Rewrite visual baselines.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run test:visual:report`                                                   | Open the Playwright HTML report.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `npm run test:webkit` / `test:webkit:mobile` / `test:firefox` / `test:engines` | Functional engine smoke: WebKit (desktop or iPhone), Firefox (desktop), or all three (`playwright.engines.config.ts`).                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run test:perf`                                                            | Playwright `@perf`: web vitals, chunk budgets, `/character` input, the Excel worker and vendor/cache headers (opt-in, not in `verify`; budgets in `perf/budgets.json`).                                                                                                                                                                                                                                                                                                                                                                               |
| `npm run test:perf:pr`                                                         | Fast PR subset of `@perf` (`/login`, `/character`, `/share`; ≤5–7 min) used by `perf.yml` `perf-pr`.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run test:load` / `test:race`                                              | autocannon load scenarios and HTTP race checks (opt-in; `--assert` for exit 1; load thresholds in `perf/budgets.json`).                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `npm run bench`                                                                | Vitest microbenchmarks of normalize/derive/diff, diorama, Excel, storage and sessions (baseline in `perf/budgets.json`; compared by the perf runner).                                                                                                                                                                                                                                                                                                                                                                                                 |
| `node scripts/perf/run.mjs all`                                                | Unified stand run (`web`+`load`+`bench`) with `.perf-results/<stamp>/summary.md`; `report`, `--compare`, `--trend`, `--runs`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run test:stand`                                                           | Opt-in browser smoke against a running stand (`DCS_STAND_*` env).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run test:lan`                                                             | LAN e2e: throwaway production server on `0.0.0.0` + Chromium over a real LAN IP (private preset, temporary data dir, `DCS_LAN=1`, `DCS_EDGE=local`); needs a fresh build and a LAN interface; opt-in, not in `verify`.                                                                                                                                                                                                                                                                                                                                |
| `npm run verify`                                                               | Full pre-deploy gate: lockfile + line endings + format + lint + plugin/system/layout gates + docs meta + typecheck + licences + dead code + unit/integration + build + smoke.                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run release`                                                              | Build the standalone release archive in `dist/`: `.tar.gz`, `.zip`, `SHA256SUMS`; with `DCS_RELEASE_SIGNING_KEY` also `SHA256SUMS.sig` (see [deployment.md](deployment.md#release-archive)).                                                                                                                                                                                                                                                                                                                                                          |
| `npm run backup`                                                               | Archive the data directory with rotation and a SHA-256 sidecar (`scripts/dcs-backup.sh`).                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run restore:test -- --backup FILE`                                        | Unpack a backup into a temporary data directory and check `/api/health` (`scripts/dcs-restore-test.sh`).                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Testing details: [testing.md](testing.md).

### Demo recording

`npm run demo` records the README demo against a throwaway local server: it
builds unless `--skip-build` is passed, starts `next start` with a temporary
`DCS_DATA_DIR`, seeds four demo accounts, runs the Dark Heresy 2e scenario from
`tests/demo/`, and assembles the video with ffmpeg. The scenario is opt-in and
is not part of `npm test`, `npm run verify` or CI.

Requirements: system `ffmpeg`/`ffprobe` (verified with 5.1.9) and the
Playwright Chromium build used by the visual suite. The temporary server
listens on plain HTTP loopback and sets `DCS_COOKIE_INSECURE=1`; its config
also enables both `showcase` flags so `/demo` and guest `/new` are reachable,
while the deployed defaults stay off. The deployed application is otherwise
unchanged. The dev stand is for manual review only: recording
uses a local build of the current HEAD.

| Output                                               | Location                                                  |
| ---------------------------------------------------- | --------------------------------------------------------- |
| Local promo video (1920×1080, H.264, 30 fps, silent) | `.temp/demo/out/demo.mp4` (ignored, not committed)        |
| README hero GIF                                      | `docs/media/demo-hero.gif`                                |
| Poster                                               | `docs/media/demo-poster.png`                              |
| Version and segment metadata                         | `docs/media/demo.json` and `.temp/demo/out/manifest.json` |
| Raw clips and run state                              | `.temp/demo/raw/`, `.temp/demo/state.json` (ignored)      |

Flags: `--skip-build`, `--keep` (keep the temporary server data and log),
`--no-assemble`, and `--grep <pattern>` (run a subset of clips and skip the
final assembly). `DCS_DEMO_ARTIFACTS` overrides the artifact/output directory
(default `.temp/demo`); the assembler reads the same variable. Raw clips and
the local MP4 are never committed. The title and closing cards are rendered in
the same scenario and saved as PNG stills used as fixed-length cards; the
closing card carries the unofficial-demo disclaimer.

The cut starts each UI clip at a page-ready mark, so page-load frames do not
enter it. Interactive segments play at 0.55×, key result states are held, and
static TV shots are capped; the promo stays within 60–90 s. The scene section
assembles three scenes on the location canvas with transitions, then opens the
full SceneViewer preview of the populated hall. The run screen triggers a
transition and the TV follows. After character creation the Character Notes
drawer with creation hints stays on screen and is closed deliberately.

The README GIF is a short cause→effect loop in the diorama view: TV at 9/9 →
player sheet Wounds 9→2 → TV at 2/9. Its final beat switches the TV view from
flat to diorama. The local promo keeps the diorama and both title cards.

### Remote gates

`npm run verify`, `npm run test:visual` and the engine smoke (`npm run test:webkit`,
`test:webkit:mobile`, `test:firefox` or `test:engines`, which reuse
`scripts/visual.sh`) can run on another machine without touching the repository.
The scripts resolve a command prefix — the _adapter_ — from two places, in this
order:

1. the `DCS_REMOTE_CMD` environment variable: one-off runs and CI;
2. the `.dcs-remote` file in the repository root: a local, untracked file with
   one line, so the same working copy keeps using the adapter in a new shell or
   a new session without an `export`.

When an adapter is found, `scripts/predeploy.sh` and `scripts/visual.sh` do no
work locally — they print it, hand themselves over and exit with its status:

```bash
$DCS_REMOTE_CMD scripts/predeploy.sh <arguments...>
$DCS_REMOTE_CMD scripts/visual.sh <arguments...>
```

The adapter owns delivery: it copies the working tree (uncommitted changes
included), runs `npm ci` when `package-lock.json` changed, executes the command
on the remote side and brings the artifacts back. The application knows nothing
about the remote host, so the same hook fits a Docker runner, a VM or a spare
laptop:

```bash
DCS_REMOTE_CMD="/path/to/adapter exec" npm run verify
DCS_REMOTE_CMD="/path/to/adapter exec" npm run test:visual -- --skip-build
```

`--help` and `--base-url` are always handled locally: help does not depend on a
server, and `--base-url` names a server reachable from this machine. In
`scripts/visual.sh` the snapshot update flags (`--update-snapshots`,
`--update-snapshots=all`) are local-only too: baselines are committed PNGs, and
an adapter that fetches only reports would discard a remote rewrite without a
trace.

`.dcs-remote` is listed in `.gitignore` and must stay out of version control: it
names a machine, not the project. A missing or empty file means a normal local
run, and `DCS_REMOTE_CMD` wins over the file. Without either both scripts behave
exactly as before, so CI and local runs are unaffected.

The adapter covers `predeploy.sh` and `visual.sh` (including the engine smoke
`test:webkit` / `test:webkit:mobile` / `test:firefox` / `test:engines`). The
offline `npm run data:upgrade`, unit tests and
`data/` edits are not routed through it: the data script reads and writes the
data directory on the machine where it runs, so run it there (with the server
on that directory stopped). On a shared `/work` runner, run `npm run verify` and
`npm run test:visual` sequentially, never in parallel: a concurrent `npm ci`
replaces `node_modules` mid-run.

### Local runs and false greens

- **`npm ci` before a local run.** Dependencies are generated by the lock file:
  a stale `node_modules` gives phantom `tsc` errors (missing optional packages
  such as `polygon-clipping`) and a build that differs from CI. If the working
  copy has `.dcs-remote`, the adapter already runs `npm ci` on its side; a
  deliberately local run does not.
- **Do not override the adapter without a reason.** `.dcs-remote` is the
  sanctioned path for this checkout (`AGENTS.md` §4); `DCS_REMOTE_CMD=/bin/false`
  (or `--no-remote` where supported) is for debugging a local build, and the
  result then proves only the local machine, not the stand.
- **A pipeline hides the exit code.** `npm run verify | tail` reports the exit
  status of `tail`, not of `verify`. Capture the log with `set -o pipefail` or
  read `"${PIPESTATUS[0]}"`, and quote the real numbers from the log in the
  commit/CHANGELOG; a recorded `exit=0` without the log is not evidence.
- **Visual baselines are never updated remotely.** `--update-snapshots` is
  local-only; the adapter fetches reports, and a rewrite it cannot bring back
  would be lost.

### How long checks take

Measured on a 6-core Linux machine with a warm `.next` (sources built), no other
heavy job and the default 4 visual workers. A 9p checkout is slower for
temp-file-heavy suites, so treat wall-clock as an upper bound and
`npm run test:visual -- --list` as the source of the current visual case count;
`npm test` prints the current file and test totals.

| Command                                     | Scope                                                         | Time                                           |
| ------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| `npm run test:games`                        | plugin unit tests only                                        | ~1–2 min quiet; slower on a busy 9p checkout   |
| `npm run test:integration`                  | integration layer (mail transport and LAN cookies)            | ~15 s                                          |
| `npm run test:host`                         | host unit tests                                               | ~3–4 min                                       |
| `npm test`                                  | all unit and integration tests                                | 4–8 min                                        |
| `npm run test:changed`                      | only tests affected by the diff                               | seconds – 2 min                                |
| `npm run test:visual:fast -- --skip-build`  | the `@fast` subset (`--list` prints the current cases)        | ~3.5 min                                       |
| `npm run test:visual:fast`                  | the same plus `next build`                                    | ~6 min                                         |
| `npm run test:visual:games -- --skip-build` | plugin screens                                                | ~6.5 min                                       |
| `npm run test:visual:host -- --skip-build`  | host screens                                                  | ≈10–11 min (estimated from the full-run share) |
| `npm run test:visual -- --skip-build`       | full suite, host + plugin (`--list` prints the current cases) | ~15–21 min                                     |
| `npm run test:visual`                       | the same plus `next build`                                    | ~19–22 min                                     |
| `npm run test:smoke`                        | HTTP checks against a running server                          | ~10 s                                          |
| `npm run verify`                            | the full gate without visual                                  | ~11–15 min                                     |

`--skip-build` reuses the existing `.next` and is valid only while the sources
have not changed since that build. The visual suite is Chromium-bound, not
CPU-bound at the top: `DCS_VISUAL_WORKERS` changes the default 4, but on the
6-core machine 6 workers made the `@fast` subset _slower_ (more worker accounts
are seeded and the extra browsers compete for the same cores), so raise it only
after measuring. `retries: 2` is there for the known flaky drag scenarios; for a
local iteration a real failure will therefore be tried three times.

Fast paths instead of waiting for the whole gate:

```bash
npm run test:changed                           # unit tests affected by the last edit
npm run test:plugin -- dh1                     # unit tests of one game plugin only
npm run test:visual:plugin -- dh1 --skip-build # its screens only
npm run test:visual:fast -- --skip-build       # UI smoke across both layers
npm run test:visual:changed -- --dry-run       # what the diff would run
npm run verify -- --skip-build --skip-smoke    # quick re-check: no build, no smoke
```

The full visual suite and the full `npm run verify` are release/pre-PR checks,
not the inner loop. `npm run test:visual:changed` is deliberately conservative:
unknown UI code falls back to the `@fast` set, helper/config changes fall back to
the full run.

### Windows dev server

[`scripts/dcs-dev.bat`](../scripts/dcs-dev.bat) is a one-line launcher for
[`scripts/dcs-dev.mjs`](../scripts/dcs-dev.mjs) — the Windows counterpart of
[`scripts/dcs-dev.sh`](../scripts/dcs-dev.sh) for a local test bench. The logic
lives in Node because `cmd.exe` reads a multi-line `.bat` whose lines end in LF
(the repository stores LF) with a shifted file position and then executes
fragments of comments and commands; a single-line launcher cannot desync.
Messages are printed by Node, so the Russian text does not depend on the
console code page.

Run it from `cmd`:

```bat
scripts\dcs-dev.bat            :: start on http://127.0.0.1:3000
scripts\dcs-dev.bat status
scripts\dcs-dev.bat logs 500
scripts\dcs-dev.bat restart
scripts\dcs-dev.bat stop
```

It checks Node.js >= 22.12, runs `npm ci` only when `node_modules` is missing or
`-f` is passed, starts `npm run dev` detached (output goes to
`%LOCALAPPDATA%\dcs-dev\logs\dcs-dev-3000.log`, `DCS_LOG_DIR` overrides it)
and waits for `200` from `/api/health`. `stop` terminates the process tree the
launcher started (the PID is kept next to the log); when that file is gone it
only kills a `node` process that owns the port. `restart` also deletes `.next`,
because the Turbopack cache belongs to one dev-server process. The server
outlives the script, so the console can be closed.

Flags: `-p/--port` (default `3000`), `-H/--host` (default `127.0.0.1`; use
`0.0.0.0` to reach the bench from another device), `--timeout` (seconds to wait
for health), `-f/--force-install`, `--skip-install`, `--fresh` (delete `.next`
before starting). Environment overrides: `DCS_PORT`, `DCS_HOST`,
`DCS_READY_TIMEOUT`, `DCS_LOG_DIR`, `DCS_DATA_DIR` (passed to Next unchanged;
the default is `<checkout>\data`).

The script is development-only: production stays on Linux with
[`scripts/dcs-prod.sh`](../scripts/dcs-prod.sh) and its systemd unit
([`scripts/deploy/dcs-prod.service`](../scripts/deploy/dcs-prod.service)),
see [deployment.md](deployment.md).

### Native Windows tray and installer toolchain

The native tray (`scripts/wintray/`, C++17/Win32, statically linked MinGW
runtime) and the NSIS installer (`scripts/l2/installer.nsi`) are built on
Linux for the Windows delivery; no Windows SDK is needed for the build itself.
The host needs Node.js 24, `g++-mingw-w64-x86-64` (provides
`x86_64-w64-mingw32-g++` and `windres`; GCC 12+), `nsis` 3.08+ (`makensis`) and
`python3`/`zip`/`tar` for the kits. On Debian/Ubuntu:

```bash
sudo apt-get install -y g++-mingw-w64-x86-64 nsis
```

Build and check the helper alone:

```bash
node scripts/wintray/build-wintray.mjs # scripts/wintray/build/dcs-tray.exe
node scripts/wintray/verify-pe.mjs scripts/wintray/build/dcs-tray.exe
npx vitest run tests/unit/wintray-*.test.ts tests/unit/tray-smoke.test.ts
```

`build-wintray.mjs` fails when the compiler is missing (never a silent skip),
builds atomically, and verifies the PE (x64 GUI subsystem, imports, icons,
VERSIONINFO, PerMonitorV2 manifest). The test suite also compiles and runs the
host-side `tests/selftest.cpp` and the Windows scripts' contract strings;
`tests/unit/wintray-pe.test.ts` is skipped when MinGW-w64 is absent (CI installs
it in `ci.yml` and `portable.yml`).

Full kits and the installer:

```bash
node scripts/release.mjs --kits --installer
# dist/dcs-<version>-win-x64.zip + dcs-<version>-win-x64-setup.exe
```

On a Windows machine, the installed-app smoke is
`scripts/l2/installer-smoke.ps1` (PowerShell 5.1+; no npm), and the native tray
smoke is `scripts/tray-smoke.mjs` (run through the kit's `runtime\node.exe`).
The manual Win11 stand harness and reports live in the workspace repository
(`tools/win11-stand/`, `reports/wintray/`); the manual checklist is in
[testing.md](testing.md#windows-installer-runtime-smoke-l2) and
[lan.md](lan.md#windows-installer-l2-0570). The desktop agent and data
operations are tested on any OS with `npx vitest run
tests/unit/desktop-*.test.ts`.

### Dead code

`npm run deadcode:check` walks the TypeScript program and fails on an exported
symbol with no references outside its declaration file, and on a `src/` file
nobody imports. It also keeps two ratchets: every allowlist entry needs a
`reason` and must still be needed, and `test-only` exports may not exceed
`TEST_ONLY_MAX` in `scripts/quality/check-dead-code.mjs`. A new test seam must
be a deliberate change — drop a production-dead export or raise the cap in the
same commit with a reason; lowering the cap as the test sims are wired or removed
is tracked debt. The command reports the current counts.

Two neighbouring gates cover what the TypeScript program cannot see:

- `npm run deps:check` runs `knip` over imports, `package.json` and npm
  scripts. A dependency that nobody imports, an import that is not declared
  (a transitive package) or a tool binary without a package fails the gate.
  Deliberate exceptions (type packages for a dev dependency, a plugin loaded
  by the linter, a binary invoked by a script) live in `knip.jsonc` with a
  comment explaining why.
- `npm run assets:check` walks `public/` and `src/**/*.css`. An asset needs a
  reference from source, docs or a generated registry; a CSS class needs a
  consumer outside its own stylesheet. Both allowlists require a `reason` and
  reject an entry that is no longer needed. Generated icons are found through
  the registry the icon build writes, so run `npm run icons:build` before the
  gate (verify does it earlier).

Deliberate exclusions — entry points and vendored code, not dead code:

- Next entry points: `src/app/**`, `src/instrumentation.ts`,
  `src/proxy.ts` (Next 16; middleware переименован); `src/instrumentation-node.ts`
  is reached through the Node-branch dynamic import in `src/instrumentation.ts`,
  so it is excluded as a dynamic-import target;
- plugin entry files (`games/<id>/{index,ui,sheet,create-form}`) and any
  `<file>#<export>` target named by `plugin.json`;
- files marked `AUTO-GENERATED` (DH2 rule data is written by
  `src/games/dh2/scripts/generate.mjs` from an external catalog `DCS_CONTENT_DIR`);
- targets of a dynamic `import()` in production code;
- `src/components/ui/**` — the vendored shadcn kit: an unused `Dialog.close` is
  upstream API, not project dead code. A kit _file_ without importers is still
  reported.
- `src/lib/qr-codegen.ts` — vendored QR encoder (Project Nayuki, MIT); the
  license header stays, and `src/lib/qr-svg.ts` is its only caller.

What it does not see: unused local variables (ESLint `no-unused-vars`), unused
npm dependencies, dead CSS, and binary assets such as `public/*.ico`.

## Code style

The Python equivalent of `isort --profile black .; black .` here is:

```bash
npm run format           # eol:fix + Prettier + clang-format + NSIS + PowerShell
npm run format:check     # the same checks in read-only mode — CI / pre-commit gate
npm run lint             # eslint . — hooks, async, React/Next correctness
npm run lint:fix         # eslint . --fix — safe autofixes only
npm run format:cpp       # clang-format -i scripts/wintray
npm run format:cpp:check # clang-format --dry-run --Werror scripts/wintray
npm run format:nsis      # @nsis/dent scripts/l2/installer.nsi
npm run format:pwsh      # pwsh-formatter for PowerShell scripts
npm run lint:shell       # ShellCheck when installed
npm run lint:nsis        # makensis -PPO when NSIS is installed
npm run lint:pwsh        # PowerShell static rules
npm run lint:rc          # windres syntax check when MinGW is installed
npm run lint:systemd     # systemd-analyze verify for bundled unit files
```

- **Prettier** — formatting (the `black` part) for TypeScript/JavaScript,
  JSON, CSS, HTML, YAML, Markdown, shell (`prettier-plugin-sh`), nginx
  (`prettier-plugin-nginx`) and INI/systemd (`prettier-plugin-ini`); config in
  [`prettier.config.mjs`](../prettier.config.mjs). Markdown uses
  `proseWrap: preserve`, so manual paragraph wrapping stays intact. Shell,
  nginx and systemd snippets inside Markdown are formatted by the same plugins.
- **clang-format** — formatting for the C++17 tray (include order is not
  sorted: Windows headers depend on it) (`scripts/wintray/**/*.{cpp,h}`);
  config in [`.clang-format`](../.clang-format); the package is a dev
  dependency so `npm ci` makes the check reproducible.
- **@nsis/dent** — NSIS formatter for `scripts/l2/installer.nsi`; the
  `{{…}}` placeholders that `build-windows-installer.mjs` substitutes later
  are preserved by `scripts/quality/format-nsis.mjs`.
- **pwsh-formatter** — PowerShell formatter (4-space indent, cuddled
  `else`/`catch`, one-line blocks kept) for `scripts/**/*.ps1`; BOM is
  preserved, which Windows PowerShell 5.1 needs for the Cyrillic smoke files.
- **ShellCheck**, **eslint-plugin-powershell**, **makensis**, **windres** and
  **systemd-analyze** — the static layer: ShellCheck warnings/errors for
  `*.sh`, high-risk PSScriptAnalyzer rules for PowerShell, NSIS
  preprocessing, resource syntax for `*.rc` and unit-file verification for
  `*.service`/`*.timer`. ShellCheck, makensis, windres and systemd-analyze
  are system tools: `npm run verify` runs them when installed (CI installs
  ShellCheck, MinGW and NSIS) and prints an explicit skip otherwise. On
  Debian/Ubuntu install them with
  `sudo apt-get install -y shellcheck nsis g++-mingw-w64-x86-64`;
  `systemd-analyze` comes with systemd.
- **`@ianvs/prettier-plugin-sort-imports`** — the `isort` part: groups imports
  as builtin → `react`/`next` → third-party → `@/…` → relative, and sorts them.
- **`prettier-plugin-tailwindcss`** — sorts Tailwind classes inside `className`.
- `.prettierignore` keeps `.next`, `node_modules`, Playwright reports, `data/`,
  `public/`, `vendor/`, generated `THIRD-PARTY-NOTICES.md`, generated
  `docs/**/meta.json` and `docs/ui-kit.md`, `scripts/wintray/build` and the
  hand-aligned service files (`.gitattributes`, `.gitignore`,
  `.prettierignore`, `.editorconfig`, `.nvmrc`). Their line endings are covered
  by `npm run eol:check`.
- `.rc` and `.cmd`/`.bat` have no canonical formatter: `.rc` is syntax-checked
  with `windres`, batch files remain covered by line endings and their Windows
  smoke runs.
- **ESLint** (flat config, `next/core-web-vitals` + `next/typescript`) — the part
  neither Prettier nor `tsc` covers: `react-hooks/exhaustive-deps`, async
  handlers in `onClick`/`onSubmit`, a11y and Next-specific rules. Errors block
  `npm run verify`; warnings (known `exhaustive-deps` and unused locals) are
  printed but do not block.
- **Heavy client dependencies are loaded lazily.** A static `import` of `xlsx`
  anywhere under `src/` is an ESLint error (`no-restricted-imports`, plugin
  tests excepted): the parser is needed only when the user presses "Export to
  Excel", and a chunk that big is what dies as `module factory is not available`
  in a tab opened before a dev-server restart. Load it as
  `const XLSX = await import('xlsx')` inside the handler. Config:
  [`eslint.config.mjs`](../eslint.config.mjs).

Markdown is formatted by Prettier (`proseWrap: preserve`). `THIRD-PARTY-NOTICES.md`
stays generated by `npm run licenses:write` and is excluded; keep docs
readable by meaning, not by fighting the formatter — see
[docs/README.md](README.md).

## Line endings and file modes

Text is stored as **LF** in the repository and in every working tree;
[`.gitattributes`](../.gitattributes) sets `text=auto eol=lf`, so `core.autocrlf`
on Windows cannot produce CRLF-only diffs. `.editorconfig` makes editors keep
LF, UTF-8 and a final newline.

A checkout can still end up with CRLF: a Windows shell (`>` redirection in
`cmd`) or an editor without `.editorconfig` support (Notepad) writes it, and git
normalizes the content when reading, so `git status` and `git diff` show
nothing. GitHub Desktop instead puts a yellow banner on such a file: "This file
uses 'CRLF' line endings, but Git is configured to convert them to 'LF' the next
time the file is checked out". `npm run eol:check` (a step of `npm run verify`)
reads `git ls-files --eol` and fails when a tracked text file has CRLF in the
index or in the working tree, or when a text file has no `eol=lf` rule.
`npm run eol:fix` rewrites the working tree CRLF → LF (every other byte stays as
it was), and `npm run format` runs it first. The hand-aligned service files
(`.nvmrc`, `.gitattributes`, `.gitignore`, `.prettierignore`, `.editorconfig`)
are excluded from Prettier, so their line endings still matter and are covered
here.

The repository does **not** track the executable bit: every file is `100644`,
and scripts are started through their npm wrapper or explicitly
(`bash scripts/predeploy.sh`, `node scripts/smoke.mjs`). A tracked `100755`
entry on a Windows or network-share checkout shows up as a permanent
mode-only `M` in VS Code even though the content matches.

If a fresh checkout still reports files as modified, check `git diff`: a
mode/EOL-only difference is clone noise, not an edit — `git checkout -- .`
restores the stored version and `npm run eol:fix` removes the CRLF variant. A
CRLF committed before `.gitattributes` existed is in the index: `npm run
eol:check` names such files, and `git add --renormalize .` plus a commit brings
the index back to LF.

## Dependencies

- Next.js 16 / React 19 / Tailwind CSS 4 / TypeScript 6.
- Lockfile is the source of truth; use `npm ci` for clean installs.
- `/api/docs` has no npm dependency of its own: the route serves a small HTML
  shell and the pinned vendored Scalar bundle from `public/vendor/scalar/` does
  the UI. There is no runtime integration package to keep in step with it.
- `xlsx` is a build/test dependency. Production code never imports the npm
  package: the classic export worker loads the generated
  `public/vendor/xlsx/xlsx.mini.min.js`, and `scripts/vendor-xlsx.mjs` rebuilds
  it from `devDependencies` during `prebuild`. A release archive carries the
  generated bundle plus its license text (`licenses/vendor/xlsx.txt`), not the
  npm package. Dependency licences of a release are bundled by
  `scripts/release/licenses.mjs`; see `docs/testing.md`.
- The component-test stack is `devDependencies` only: `jsdom`,
  `@testing-library/react`, `@testing-library/dom` and
  `@testing-library/jest-dom` (MIT). It is used by tests that opt into jsdom with
  `// @vitest-environment jsdom`; `vitest.config.ts` keeps the Node default and
  `tests/support/setup.ts` adds the jest-dom matchers. No runtime dependency was
  added for the SDK/edit-mode work. `npm run licenses:check` and
  `THIRD-PARTY-NOTICES.md` cover them like any other package; after changing the
  lockfile run `npm run licenses:write`.

## Versions and changelog

There are two changelog levels, and they do not mix:

| File                              | Scope                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`CHANGELOG.md`](../CHANGELOG.md) | Core app, HTTP API, storage, security, administration, build, documentation and the plugin SDK. |
| `src/games/<id>/CHANGELOG.md`     | One game plugin: its sheet, rules, data, schema and UI.                                         |

Both follow Keep a Changelog 1.1 and Semantic Versioning. `Unreleased`
collects changes until a release; the release commit moves them to a dated
version heading and bumps the corresponding version — `package.json` and the
lockfile for the app, `plugin.json` for a game.

### Drafting a changelog section

Before the release commit, generate a draft from the commits since the previous
tag:

```bash
node scripts/changelog.mjs --from <previous-tag> --to HEAD \
  --version <next-version> --date <YYYY-MM-DD>
```

The script maps Conventional Commits to Keep a Changelog sections: `feat` →
Added; `fix` → Fixed; `perf`, `refactor`, `docs`, `build`, `chore`, `revert` →
Changed; `feat(security)`/`fix(security)` and type `security` → Security;
`test`, `ci` and `style` are skipped unless `--all` is passed;
`chore(release)` is always skipped. `!` or a `BREAKING CHANGE:` footer prefixes
the bullet with `**BREAKING:**`. `--from` defaults to the latest reachable
tag, `--date` defaults to today (UTC) for version sections and `--out FILE`
writes the draft instead of stdout. The script never edits the file: edit the
draft (English prose, player/operator-facing, links) and paste it into
`CHANGELOG.md` before the release commit. The release workflow extracts the
`## [<version>]` section for the GitHub Release notes.

`node scripts/changelog.mjs --check` validates the heading format, the section
for the current `package.json` version, duplicate versions and relative links;
it runs in `npm run verify` (`scripts/predeploy.sh`). The generator is only a
drafting aid: existing history is not rewritten, and game changelogs follow the
same format without being merged into the root file. The maintainer's full
review and release checklist is in [maintainers.md](maintainers.md).

App releases run on two channels, selected by the tag:

- A pre-release tag `vX.Y.Z-rc.N` is unsigned. `package.json` and the changelog
  use the same `X.Y.Z-rc.N` version. CI publishes a GitHub pre-release with the
  changelog section as notes; it does not build, sign or attach archives, so
  the release carries only the GitHub-generated source archives. Pre-releases
  never become the latest release.
- A stable tag `vX.Y.Z` is signed by the owner. The release commit drops the
  `-rc.N` suffix and renames the changelog section to a dated `X.Y.Z`; the code
  is unchanged. CI builds the Node archives and the three portable kits, signs
  `SHA256SUMS`, publishes the GitHub Release and marks it latest. Only this tag
  is fast-forwarded into the `stable` branch that production deploys.

The tag is the contract: the release workflow fails when `package.json` does
not match the tag, when a stable tag is unsigned, or when the changelog has no
section for the version. A stable retry also refuses to promote a release that
is already marked pre-release.

The app version follows the owner's rules, not "features vs fixes":

- **MAJOR** — releases only, and only with the owner's explicit approval.
  This includes `0.x → 1.0.0`: it is a release, not an ordinary bump.
- **MINOR** — only on the owner's instruction, when a batch of changes has
  accumulated; that release gets a dated `CHANGELOG.md` section. An agent
  never raises MINOR on its own.
- **PATCH** — the default and free to bump for ordinary fixes. The release
  still needs a dated `CHANGELOG.md` section, because the release workflow
  takes the GitHub notes from it; keep the section short when nothing is
  player-facing.
- With the owner's go-ahead, `0.x → 0.y` is an ordinary MINOR; no extra
  ceremony beyond the release note.

Versions are independent:

| Axis                  | Source                                                                                                                                                                                | Changelog                     | Current value / when to bump                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                   | `package.json#version`                                                                                                                                                                | root `CHANGELOG.md`           | Current: **0.60.0**; bumped by the release commit. MAJOR and MINOR only with the owner; PATCH is the default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Plugin API            | `PLUGIN_API_VERSION` in `src/games/plugin-api.constants.mjs`                                                                                                                          | root `CHANGELOG.md`           | **2.0.0**. Additive SDK change → minor (2.1.0); deprecation warns for at least one minor; removal/rename → major (D56, [ADR 0012](adr/0012-plugin-sdk-2.md)). Plugin API is its own axis, separate from the app version. A public contract change updates `tests/unit/fixtures/plugin-sdk-surface.json` in the same commit.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Manifest format       | `PLUGIN_MANIFEST_VERSION` + `plugin.schema.json`                                                                                                                                      | root `CHANGELOG.md`           | **3**. A breaking manifest schema change (for example a new required field) increments the integer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Game edition (plugin) | `plugin.json#version`                                                                                                                                                                 | `src/games/<id>/CHANGELOG.md` | Each plugin's own semver; any change inside `src/games/<id>/` bumps it by one minor per release, even if several books are added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Sheet format          | `plugin.json#schemaVersion` and `schema-version.ts`                                                                                                                                   | that plugin's `CHANGELOG.md`  | Baseline: `4` (dnd5e), `11` (dh1), `9` (dh2), `5` (sandbox), with `migrations: []`. A new version starts from the baseline: a non-empty chain begins at `schemaVersion` minus its step count, runs by +1 and ends at `schemaVersion`; the baseline itself was reached offline via `data:upgrade` (D52, [ADR 0013](adr/0013-data-baseline.md)).                                                                                                                                                                                                                                                                                                                                                                                                      |
| Data baseline         | `USER_SCHEMA_VERSION` (`src/lib/user-schema.ts`), `SCENE_SCHEMA_VERSION` (`src/lib/scene`), `PARTY_SCHEMA_VERSION` (`src/lib/parties/record.ts`), `src/lib/data-baseline/versions.ts` | root `CHANGELOG.md`           | **Profile 9, scene 12, party 5**; sheet versions come from the plugin manifests. A bump changes the minimum the runtime reads and must also extend `scripts/data-upgrade.mjs`, the preflight and the docs. `npm run data:upgrade` is the only conversion path and the launch points invoke it with `--auto`; the runtime never migrates on read or at startup.                                                                                                                                                                                                                                                                                                                                                                                      |
| Export format         | `EXPORT_FORMAT_VERSION` in `src/lib/export-shared.ts` (and `src/lib/transfer/export-manifest.ts`)                                                                                     | root `CHANGELOG.md`           | **5.11**: party v5 locations with the required `visibleToPlayers`; scene v12 with explicit `wallMode` and the required `texture` `off \| soft \| strong`, `arc`, `path` contours L/C/A, `fillRule`, `width` 0.1–2 on every shape, primitive and token `groupId` and affine `matrix`. Import accepts 5.0–5.11: a 5.11/5.10 location without boolean `visibleToPlayers`, a 5.7–5.10 scene without `texture`, an invalid `width` in 5.9/5.10, a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in 5.0–5.8 and a token `groupId` in 5.0–5.7 are `invalid_table`; 5.9 and older locations import hidden; older envelopes, a newer minor and the old application name are rejected with a "re-export" message ([export-format.md](export-format.md)). |
| API contract          | `API_VERSION` in `src/lib/api-version.ts`                                                                                                                                             | root `CHANGELOG.md`           | **1.23.0** (`scenesRev` is a structural revision: content-only scene PATCHes move only `scene.rev` and do not write `party.json`; 1.22.0 added early ETag/304 validators for the party card, party list, roster and document lists, bounded derived caches and cache sizes in `/api/health`; 1.21.0 added the authenticated table SSE with topics, rights, limits and live health diagnostics; 1.20.0 brought scene v12 with explicit `wallMode`, the v11→v12 data upgrade and portable 5.11). Sent as `X-API-Version` and OpenAPI `info.version`; it changes with the public HTTP contract, independently of the app version ([api.md](api.md)).                                                                                                   |

The Plugin API follows a freeze-and-deprecate policy (2.x):

- **2.x is additive only.** New exports, optional manifest fields and optional
  hooks are a minor; removal, rename or changed semantics are a major with the
  owner's explicit decision.
- **Deprecate before removing.** A deprecated export or field keeps working,
  is marked `@deprecated` in its JSDoc and documented in the root
  `CHANGELOG.md`; it stays for at least one minor release and is removed only in
  the next major.
- **The surface snapshot moves deliberately.** `tests/unit/plugin-sdk-surface.test.ts`
  fails on any public-surface change; an intentional addition updates
  `tests/unit/fixtures/plugin-sdk-surface.json` in the same commit. The schema
  and boundaries SHA-256 values are part of that snapshot.
- **The data baseline is separate from the Plugin API.** The Plugin API,
  manifest format, app version, sheet schemas and data/export baselines are
  independent axes: a new `data:upgrade` step or an export minor does not
  silently move `PLUGIN_API_VERSION`, and a future 2.1 SDK addition does not
  renumber sheets or bump the data baseline.

The current data baseline (profile 9; sheets 4/11/9/5; scene 12; party 5;
export 5.11; API contract 1.23.0) is served by offline conversion, not runtime
chains: profiles and sheets from 0.48 and tables/scenes from 0.48 through 0.54
plus v6–v12 scenes are converted by `npm run data:upgrade` (the launch points
call the same script with `--auto` before the server starts), and the startup
preflight refuses to start on older files instead of migrating them on read.
Scene 4 → 5 keeps the parent and adds no portals; 5 → 6 adds no fields; 6 → 7
converts `path` anchors into C-contours; 7 → 8 validates v7 strictly and writes
`v: 8` without a matrix; 8 → 9 validates v8 strictly and adds `texture: 'off'`;
9 → 10 is the identity step with v9 `token.groupId` and bad `texture` rejected;
10 → 11 is the identity step with `width` on `rect`/`ellipse`/`polygon`/closed
`arc` in a v10 record rejected; 11 → 12 adds `wallMode` to closed walls by the
v11 heuristic; scene 12 is a no-op that validates `texture`, `wallMode`, the
matrix rules, world bounds, portals, homogeneous flat groups and `width` 0.1–2. Party 3 → 4 adds a canvas by the bbox of placed scenes; party 4 → 5 adds
`visibleToPlayers: false` to every location; v11 and v5 are no-ops at their
target. `data:upgrade -- --dry-run` is the read-only check; `--apply` makes a
full backup first. The full conversion rules and skipped files are in
[data-storage.md](data-storage.md#data-baseline-and-the-offline-upgrade) and
[ADR 0013](adr/0013-data-baseline.md). The baseline values live in one place
(`src/lib/data-baseline/versions.ts` reads the manifests and schema constants),
so the next bump cannot leave the preflight with a stale list.

What belongs where:

- A change inside `src/games/<id>/` — sheet, section, game data, game
  dictionary, plugin test — is described in that plugin's changelog. It does
  not appear in the root file.
- A core change — auth, API, storage, security, admin, build, docs, shared UI,
  plugin SDK — is described in the root file. When it changes what plugins
  must do, the root entry owns the host contract; a plugin that adapts its own
  code gets a short entry in its own changelog and a version bump.
- A release that changed only games keeps its app version heading in the root
  file with a pointer to the game changelog and no game details.
- Do not list `plugin.json` versions in the root file. Do not copy core, API
  or security changes into a game changelog.
- A game changelog starts at the first `plugin.json#version` of that plugin.
  Earlier game work was part of the app release and remains in the root
  history.
- Game families have no separate version: their id/order/name/description come
  from the `game` block of the manifests and are regenerated.

## Related

- [testing.md](testing.md) — unit/smoke/visual/pre-deploy
- [deployment.md](deployment.md) — production environment
- [architecture.md](architecture.md) — how the app is structured
