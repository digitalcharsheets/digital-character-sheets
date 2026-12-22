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
on the current baseline versions (profile 9; sheets 4/11/9/5; scene 11; party 4).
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
than `NEXT_RUNTIME === 'nodejs'` it returns immediately, otherwise it
dynamically imports `./instrumentation-node` and awaits `registerNode()`. All
Node-only work — env validation, the LAN warning, TOTP key check, startup
maintenance/preflight, mail worker, memory watchdog and the daily maintenance
sweep — lives unchanged in `src/instrumentation-node.ts` (164 lines). The split
exists because Turbopack compiles `instrumentation.ts` for Edge as well: with
the Node-only imports in that file it pulled `node:fs`/`node:path`,
`BroadcastChannel` and `process.*` into the Edge graph even after the early
`return`, and `next dev --turbopack` printed 70 unique Edge Runtime warnings
(140 with repeat) on a clean `DCS_DATA_DIR`. Moving the Node-only module behind
the Node-branch import lets Turbopack fold the condition and skip it; the same
dev run now prints none.

To check it locally: `DCS_DATA_DIR=$(mktemp -d) PORT=3199 npx next dev --turbopack`
— the server reports Ready, prints the usual `startup.*` JSON events and the
human bootstrap-admin banner, `/api/health` and `/` answer 200, and no `not supported
in the Edge Runtime` warnings appear (the `Custom Cache-Control` and `Slow
filesystem` notices are unrelated). The runtime routing is pinned by
`tests/unit/instrumentation-runtime.test.ts` (4) and the Node startup order and
daily sweep by `tests/unit/instrumentation-node.test.ts` (2). A clean
production build after the split succeeds (`next build` exit 0 after removing
the stale `.next`; the first attempt had hung on it); `npm run verify` and the
smoke test are covered by the final gate. The triage and after logs are
`.temp/edge-*` in the workspace.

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

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server with Turbopack. |
| `npm run build` | Production build; Next sets `NODE_ENV=production`, so the command also works in PowerShell. |
| `npm start` | Start the production server. |
| `npm run demo` | Record the README demo: local production server with a temporary data dir, seeded Dark Heresy 2e scenario, ffmpeg assembly of the local MP4 plus `docs/media` GIF and poster. Opt-in; see [Demo recording](#demo-recording). |
| `npm run lint` | ESLint (flat config, `next/core-web-vitals` + `next/typescript`). |
| `npm run lint:fix` | Safe ESLint autofixes. |
| `npm run format` | LF normalization, then Prettier: formatting + import sorting + Tailwind class sorting. |
| `npm run format:check` | Prettier check plus the line-ending check (CI/pre-commit gate). |
| `npm run eol:check` | LF in the index and the working tree; fails on CRLF (also a step of `npm run verify`). |
| `npm run eol:fix` | Rewrite CRLF → LF in the working tree; nothing else changes (`format` runs it first). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run deadcode:check` | Dead exports and files without importers; allowlist with reasons and a `test-only` cap (also a step of `npm run verify`). |
| `npm run raw-writes:check` | Raw `writeFile`/`rename`/`appendFile`/`cp`/`fs.promises.*`/`open` with a write flag outside `src/lib/storage`; the allowlist (`scripts/quality/raw-write-allowlist.json`) is **empty**, and the detector's own cases are covered by `tests/unit/raw-writes-check.test.ts` (also a step of `npm run verify`). |
| `npm run systems:check` | System boundaries (imports, cycles) and file-size budgets; rules in `scripts/systems/`, allowlist with `max`/`reason`/`removeBy` (also a step of `npm run verify`). |
| `npm run deps:check` | `knip`: unused/undeclared dependencies and binaries; exceptions with reasons live in `knip.jsonc` (also a step of `npm run verify`). |
| `npm run assets:check` | Assets in `public/` without a reference and CSS classes without a consumer; allowlist with reasons in `scripts/quality/asset-allowlist.json` (also a step of `npm run verify`). |
| `npm run data:upgrade -- [flags]` | Offline data conversion 0.48 → baseline: dry-run by default (read-only report, exit 2 when changes exist), writes only with `--apply` after a full tar backup outside the data dir; `--auto` is the launch-point mode (apply only when needed, no-op on current data, disabled by `DCS_AUTO_UPGRADE=0`); refuses `--apply`/`--auto` with a live `.instance.lock`; flags `--data-dir`/`DCS_DATA_DIR`, `--invite-key`, `--backup-dir`/`DCS_BACKUP_DIR`, `--json`, `--help`; exit codes 0 (success/no-op), 2 (dry-run found changes), 1 (error/refusal). |
| `npm run licenses:check` | Dependency licences and `THIRD-PARTY-NOTICES.md` against the lockfile (also a step of `npm run verify`); `npm run licenses:write` regenerates the notices after a dependency change. |
| `npm run plugins:generate` | Regenerate `src/games/*.generated.ts` from the manifests (also `postinstall`, `predev`, `prebuild`, `pretest`). |
| `npm run plugins:check` | Compare the generated files on disk with the manifests (drift check after manual edits). |
| `npm run icons:build` | Render tab icons from the SVG masters (`assets/brand/icon.svg`, `src/games/*/assets/favicon.svg`) and regenerate `src/games/favicons.generated.ts` (also `predev`, `prebuild`, `pretest`, `pretypecheck`). |
| `npm run icons:check` | Re-render in memory; fail when a PNG/ICO lags behind its master (a step of `npm run verify`). |
| `npm run ui:palette` | Re-render `public/ui/theme-palette.png` from the static UI-kit board; run it after a token or component change. |
| `npm run docs:generate` | Regenerate `docs/meta.json` and `docs/adr/meta.json` from the map in `docs/README.md` (also `predev`). |
| `npm run docs:check` | Compare the documentation meta files with the map (a step of `npm run verify`). |
| `npm test` | Unit and integration tests (Vitest). |
| `npm run test:host` | Host unit tests only (`tests/unit`, plugins excluded). |
| `npm run test:games` | Plugin unit tests only (`src/games/*/tests/unit`). |
| `npm run test:plugin -- <id>` | Unit tests of one plugin (id, fixture name or path); includes `section-sdk` and `sdk-render` tests. |
| `npm run test:integration` | Mail integration tests only (`tests/integration`). |
| `npm run test:changed` | Vitest for files affected by the current git diff (`--changed`). |
| `npm run test:watch` | Vitest in watch mode. |
| `npm run test:smoke` | HTTP smoke test against a running server (default `http://localhost:3000`). |
| `npm run test:dev` | Dev-proxy smoke: hydration through known dev hosts + `/api/health`/`/api/version`. |
| `npm run test:visual` | Playwright visual regression (full). |
| `npm run test:visual:full` | Explicit alias for the full visual run. |
| `npm run test:visual:fast` | Visual subset tagged `@fast`; `--list` prints the current cases. |
| `npm run test:visual:host` | Host screens only (`desktop`, `mobile`, `tablet` projects). |
| `npm run test:visual:games` | Plugin screens only (`*-games` projects). |
| `npm run test:visual:plugin -- <id>` | One plugin's visual specs (`@plugin:<id>`). |
| `npm run test:visual:changed` | Only visual specs affected by the current diff. |
| `npm run test:visual:prune` | List obsolete PNG baselines (`--write` to delete). |
| `npm run test:visual:update` | Rewrite visual baselines. |
| `npm run test:visual:report` | Open the Playwright HTML report. |
| `npm run test:webkit` / `test:firefox` / `test:engines` | Functional engine smoke: WebKit (Safari), Firefox (Gecko), or both (`playwright.engines.config.ts`, desktop). |
| `npm run test:perf` | Playwright `@perf`: web vitals, chunk budgets, `/character` input, the Excel worker and vendor/cache headers (opt-in, not in `verify`; budgets in `perf/budgets.json`). |
| `npm run test:perf:pr` | Fast PR subset of `@perf` (`/login`, `/character`, `/share`; ≤5–7 min) used by `perf.yml` `perf-pr`. |
| `npm run test:load` / `test:race` | autocannon load scenarios and HTTP race checks (opt-in; `--assert` for exit 1; load thresholds in `perf/budgets.json`). |
| `npm run bench` | Vitest microbenchmarks of normalize/derive/diff, diorama, Excel, storage and sessions (baseline in `perf/budgets.json`; compared by the perf runner). |
| `node scripts/perf/run.mjs all` | Unified stand run (`web`+`load`+`bench`) with `.perf-results/<stamp>/summary.md`; `report`, `--compare`, `--trend`, `--runs`. |
| `npm run test:stand` | Opt-in browser smoke against a running stand (`DCS_STAND_*` env). |
| `npm run test:lan` | LAN e2e: throwaway production server on `0.0.0.0` + Chromium over a real LAN IP (private preset, temporary data dir, `DCS_LAN=1`, `DCS_EDGE=local`); needs a fresh build and a LAN interface; opt-in, not in `verify`. |
| `npm run verify` | Full pre-deploy gate: lockfile + line endings + format + lint + plugin/system/layout gates + docs meta + typecheck + licences + dead code + unit/integration + build + smoke. |
| `npm run release` | Build the standalone release archive in `dist/`: `.tar.gz`, `.zip`, `SHA256SUMS`; with `DCS_RELEASE_SIGNING_KEY` also `SHA256SUMS.sig` (see [deployment.md](deployment.md#release-archive)). |
| `npm run backup` | Archive the data directory with rotation and a SHA-256 sidecar (`scripts/dcs-backup.sh`). |
| `npm run restore:test -- --backup FILE` | Unpack a backup into a temporary data directory and check `/api/health` (`scripts/dcs-restore-test.sh`). |

Testing details: [testing.md](testing.md).

### Demo recording

`npm run demo` records the README demo against a throwaway local server: it
builds unless `--skip-build` is passed, starts `next start` with a temporary
`DCS_DATA_DIR`, seeds four demo accounts, runs the Dark Heresy 2e scenario from
`tests/demo/`, and assembles the video with ffmpeg. The scenario is opt-in and
is not part of `npm test`, `npm run verify` or CI.

Requirements: system `ffmpeg`/`ffprobe` (verified with 5.1.9) and the
Playwright Chromium build used by the visual suite. The temporary server
listens on plain HTTP loopback and sets `DCS_COOKIE_INSECURE=1`; the deployed
application is unchanged. The dev stand is for manual review only: recording
uses a local build of the current HEAD.

| Output | Location |
| --- | --- |
| Local promo video (1920×1080, H.264, 30 fps, silent) | `.temp/demo/out/demo.mp4` (ignored, not committed) |
| README hero GIF | `docs/media/demo-hero.gif` |
| Poster | `docs/media/demo-poster.png` |
| Version and segment metadata | `docs/media/demo.json` and `.temp/demo/out/manifest.json` |
| Raw clips and run state | `.temp/demo/raw/`, `.temp/demo/state.json` (ignored) |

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
`test:firefox` or `test:engines`, which reuse `scripts/visual.sh`) can run on
another machine without touching the repository. The scripts resolve a command
prefix — the *adapter* — from two places, in this order:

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
`test:webkit` / `test:firefox` / `test:engines`). The offline
`npm run data:upgrade`, unit tests and
`data/` edits are not routed through it: the data script reads and writes the
data directory on the machine where it runs, so run it there (with the server
on that directory stopped).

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
heavy job, default 4 visual workers; visual and gate times are from 2026-12-08.
File counts are current as of the D85 close (2026-12-19). Final gates: `npm
run verify` exit 0 (`verify-20261219T061157.log`, build `1768972-mxu0uraf`,
smoke 100/100; unit 837 passed / 2 skipped of 839, 7 303 tests passed / 2
skipped; eslint 0 errors / 217 warnings); full visual 761 tests → 757 passed /
4 skipped (8.9m); `deadcode` **3 926** exports (used 2 993, dead 4, export-only
704, test-only 225/225); `dedupe` 117/2 135; `test:layout` 731; `eol` 2 552
tracked files (PNG are not counted); host PNG 312 / total 508 (3 new + 4
re-shot); `systems:check` 0; `knip --include unlisted` exit 0. The profile
batches passed 42 files / 452 tests (core), 32 / 335 (data-upgrade) and 14/177,
36/311, 12/98 (UI). The first verify run had one timing flake in
`tests/unit/auth/totp.test.ts` (the replay code was recomputed across the
30-second TOTP boundary); the replay test now reuses the first login code
(`17689726`) and the second verify is green. The D84 final gates were: `npm run
verify` exit 0 (`verify-20261219T040508.log`, build `4e0839e-mxtwbu2b`, smoke
100/100; unit 830 passed / 2 skipped of 832, 7 210 tests passed / 2 skipped;
eslint 0 errors / 217 warnings); full visual 760 tests → 756 passed / 4 skipped
(8.8m); deadcode 3 923 exports (used 2 990, dead 4, export-only 704, test-only
225/225); dedupe 117/2 137; eol 2 538; host PNG 309 / total 505 (5 new + 8
re-shot).
SCENE_ADVANCED (D85) adds **7 host unit files** — 5 core ones (`scene-v11-width`,
`scene-v11-width-ops`, `scene-v11-migration`, `data-upgrade-scenes-v11` at the
root, `api/import-scenes-v59`) and 2 UI ones (`scene-stroke-width-panel`,
`scene-stroke-width-fixture`), with support `scene-v11-width`,
`scene-stroke-width`, `scene-stroke-width-fixtures` and `portable-v59-fixtures`;
`transfer-portable-v59` and `openapi-scene-v11{,-matrix}` replace their
v58/v10 names — so the host unit set is **731 files** (286 scene-kernel, 31
under `tests/unit/parties/`) and the full unit set is **839 files** (731 host +
the fixture test + 4 integration + 103 plugin). The new modules stay within
the 800-line default (`ops/stroke-width.ts` 55, `fields.tsx` 286,
`properties-panel.tsx` 781, `model/index.ts` 427, `validation/parse.ts` 781,
`validation/upgrade.ts` 347, `openapi/scene.ts` 776, `surface-style.ts` 327,
`scene-draft-upgrade.ts` 200) while `ops/edit.ts` shrank to 1 145/1 176,
`knife-curves.ts` is 800/800 and `scene-canvas.tsx` 843/911;
`scripts/data-upgrade.mjs` is 5 877 lines and `portable-parse.ts` 740/800.
`npm run eol:check` passes on **2 552** tracked files (PNG are not counted),
`dedupe:check` is 117/2 135 and `test:layout` passes **731** files.
Dictionaries are unchanged at **2 217** keys per locale (EN
`4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`, RU
`70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`;
`scenes.*` 585, `scenes-g5` 83). The visual suite has 82 host specs:
`scene-stroke-width.spec.ts` (desktop 1) adds 3 new host baselines and
re-shoots 2 frames (`scene-vertex-polygon{,-menu}-desktop-en.png`); the suite
lists 761 tests in 113 files; final gates: verify exit 0
(`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke 100/100; unit
837/839, 7 303 tests; eslint 0/217), full visual 761 → 757 passed / 4 skipped
(8.9m), 3 new + 4 re-shot host PNGs → 312 host / 508 total.
SCENE_ADVANCED (D84) added **19 host unit files** — 10 core ones (seven under
`tests/unit/scene/`: `scene-v10-token-groups`, `scene-token-groups`, `-move`,
`-transfer`, `-templates`, `-display`, `scene-v10-migration`;
`data-upgrade-scenes-v10` at the root; `api/import-scenes-v58` +
`api/parties-scenes-token-groups`) and 9 UI ones (`scene-token-group-selection`,
`-press`, `-panel`, `scene-editor-canvas-token-groups`,
`scene-editor-canvas-token-groups-menu`, `scene-editor-controller-token-groups`,
`scene-toolbar-token-groups`, `scene-token-groups-gm-run`,
`scene-draft-restore`), with six support files and a visual helper — so the
host unit set is **724 files** (282 scene-kernel, 31 under
`tests/unit/parties/`) and the full unit set is **832 files** (724 host + the
fixture test + 4 integration + 103 plugin). The core focused batches pass
**82 files / 690 tests** and **data-upgrade 31 files + data-baseline 321
tests**; the seven core scene token-group files pass 58 tests, and the four
draft suites (split for the 400-line test-layout limit) pass **98** tests
(`scene-draft-storage` 7, `scene-draft-restore` 28, `scene-draft-upgrade` 45,
`scene-editor-controller-drafts` 18). `data:upgrade` grew to 5 754 lines,
`openapi/scene.ts` to 774, `src/lib/scene/ops/token-group.ts` to 145 and
`src/components/scene/scene-token-group-selection.ts` to 140; the budget stays
within the 800-line default (`model/index.ts` 418, `validation/parse.ts` 761,
`validation/upgrade.ts` 283, `selection.ts` 379, `scene-toolbar.tsx` 779,
`properties-panel.tsx` 793, `scene-context-menu-model.ts` 751,
`scene-draft-upgrade.ts` 193) while `ops/edit.ts` is 1 166/1 176 and
`scene-canvas.tsx` 843/911. `npm run eol:check` passes on **2 538** tracked
files, `dedupe:check` is 117/2 137 and `test:layout` passes **724**
files. Dictionaries are **2 217** keys per locale (EN
`4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`, RU
`70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`;
`scenes.*` 585 = 579 + 6, `scenes-g5` 83); the visual suite has 81 host specs
and adds `scene-token-groups.spec.ts` (desktop 4) and
`scene-token-groups.tablet.spec.ts` (1), 5 new host baselines and 8 re-shot
frames (GM-RUN desktop/tablet, occlusion GM-RUN, editor multiselect, `/docs`
map) — the suite lists 760 tests in 112 files (756 passed / 4 skipped), 309
host / 505 total PNGs.

At the D83 close, SCENE_ADVANCED added 44 host unit files, all under
`tests/unit/scene/` (6 LOD/labels, 8 vertex-edit, 13 G5 core, 5 G4 UI and 12
G5 UI), so the host unit set was **705 files** (266 scene-kernel, 31 under
`tests/unit/parties/`) and the full unit set was **813 files** (705 host + the
fixture test + 4 integration + 103 plugin). The 705 included the parked
`tests/unit/visual-ai-review.test.ts` (542 lines, the one `test:layout`
exception; the VLM review is disabled), so the D83-owned host count was 704.
The 44 new D83 unit files passed 349 tests in a focused run; the full-suite and
verify counts are in the SCENE_ADVANCED tracker journal (§11). D83 added 13
modules under `src/lib/scene/` (`curve-sampling`, `scene-lod`, `label-layout`,
the four `ops/vertex-*` files, `templates`, `user-templates`, `clipboard`,
`duplicate-scene`, `export-plan`, `export-svg`) and 16 under
`src/components/scene/` plus `use-scene-scene-actions.ts` and the updated
`scene-create-dialog.tsx` in `components/parties/`; all stayed within the
800-line budget (`label-layout` 790, `templates` 763, `scene-layers-panel`
582), and `scene-canvas.tsx` dropped 888 → 839 (ceiling 911) while
`ops/edit.ts` stayed at 1 166/1 176 after D84. At the D83 close the
dictionaries were **2 211** keys per locale (EN `7b01233e…`, RU `5e82be63…`,
662 `scenes.*`: 579 in `scenes.*` plus 83 in the new `scenes-g5` split),
pinned by `i18n-split-equivalence`; D84 brings the dictionaries to 2 217 keys
(585 `scenes.*` + 83 `scenes-g5`; EN `4a8926a1…`, RU `70b357be…`). The D83 visual suite added 8 specs (13 tests: 9 desktop, 4 tablet), 16
new PNG baselines (7 vertex + 9 G5) and 45 re-shot existing frames (editor
four tabs/Scene panel, LOD/labels in diorama/TV/previews, vertex handles
instead of transform frames); D84 adds 2 visual specs (2 tests, 5 PNGs) and re-shoots 8 frames (§11). The
previous closes were SCENE_TAILS at
660 host / 768 full files (221 scene-kernel, 31 party; 766 passed / 2 skipped
unit files, 6 664 tests passed / 2 skipped), SCENE_TV at 655 host files
(221/29), SCENE_WORKFLOW at 647 host files (215/27), and SURFACE_TEXTURES at
735 unit files / 6 355 tests; the SCENE_TAILS five new host files were
`toast-a11y`, `instrumentation-runtime`, `instrumentation-node`,
`layout-door-links-complete` and `location-door-links-complete-ui`, and
SCENE_TV added `fit-view`, `fit-view-examples`, `diorama-fit-view`,
`use-fit-view`, `scene-svg-fit`, `gm-run-scenes-on-air`, `scenes-on-air` and
`location-on-air`. The full visual/verify/eol counts for SCENE_ADVANCED are in
the SCENE_ADVANCED tracker journal (§11).
SCENE_TV's final `npm run verify` at HEAD `790cfd09`
(`verify-20261218T165757.log`) reported unit 761 passed / 2 skipped of 763
files (6647 tests passed / 2 skipped), `deadcode` 3 627 (test-only 177/178),
`dedupe` 116/2 162, eol 2 390, build `790cfd0-mxt8hnb5`, smoke 100/100; its
full visual run was 745 тестов → 741 passed / 4 skipped / 0 failed (8.5m)
(exit 0) with 101 re-shot existing PNGs (no new files; 288 host + 196 plugin)
— see the SCENE_TV tracker journal (§11), as are the SCENE_WORKFLOW final
re-run and full visual result. SCENE_TAILS' final `npm run verify` at HEAD
`bfc3eb58` (`verify-20261218T182254.log`) reported unit 766 passed / 2 skipped of 768
files (6664 tests passed / 2 skipped), `deadcode` 3 627 (export-only 634,
test-only 178/178, at the cap), `dedupe` 116/2 162, eol 2398, eslint 0
errors/186 warnings, `knip --include unlisted` exit 0, build `bfc3eb5-mxtbiv1p` and
smoke 100/100; its full visual run was 745 тестов → 741 passed / 4 skipped / 0 failed (8.4m) (exit 0) with **1 re-shot
existing PNG** (`locations-overview-door-links-dialog-desktop-en.png`), no new
files (288 host + 196 plugin), and the same 745 tests in 102 files — evidence
is in the SCENE_TAILS tracker journal (§11). The checkout is a
9p mount, where temp-file-heavy suites
can be several times slower than on ext4: the plugin run took 4.5 min on a busy
9p checkout while other test jobs were running, so treat wall-clock as an upper
bound and `--list` as the source of the current visual case count.

| Command | Scope | Time |
| --- | --- | --- |
| `npm run test:games` | 103 plugin test files (their tests are part of the `npm test` total below; the 2 skipped tests are in this layer) | ~1–2 min quiet; 4.5 min measured on the busy 9p checkout |
| `npm run test:integration` | 4 files / 10 mail tests | ~15 s |
| `npm run test:host` | 731 files at the D85 close (host unit; 286 scene-kernel files among them; 31 under `tests/unit/parties/`; 724/282/31 at the D84 close; 715/273/31 at the D84 core; 705/266/31 at the D83 close; 660/221/31 at SCENE_TAILS; 655/221/29 at SCENE_TV; 647/215/27 at SCENE_WORKFLOW) | ~3–4 min |
| `npm test` | all test files: 731 host unit + the fixture test + 4 integration + 103 plugin (839 files at the D85 close; 832 at the D84 UI stage; 823 at the D84 core; 813 files at the D83 close; 768 files / 766 passed / 2 skipped / 6664 tests passed at SCENE_TAILS; 763 files / 6647 tests passed at SCENE_TV) | 4–8 min |
| `npm run test:changed` | only tests affected by the diff | seconds – 2 min |
| `npm run test:visual:fast -- --skip-build` | the `@fast` subset (`--list` prints the current cases) | ~3.5 min |
| `npm run test:visual:fast` | the same plus `next build` (~2.7 min) | ~6 min |
| `npm run test:visual:games -- --skip-build` | plugin screens (196 PNG baselines) | ~6.5 min |
| `npm run test:visual:host -- --skip-build` | host screens (312 PNG baselines at the D85 close: desktop 184, mobile 80, tablet 48; 309 at D84: 181/80/48; 304 at D83: 177/80/47; 288 at SCENE_TAILS plus 16 new — 7 vertex + 9 G5: desktop 11, tablet 5 — and 45 re-shot existing frames for LOD/labels, the fourth inspector tab and the panel buttons; the exact re-shot list and final counts are in the SCENE_ADVANCED journal §11) | ≈10–11 min (estimated from the full-run share) |
| `npm run test:visual -- --skip-build` | full suite, host + plugin PNG baselines (508 = 312 host + 196 plugin at the D85 close; 505 at D84; 500 = 304 + 196 at D83; 484 = 288 + 196 at SCENE_TAILS; 45 existing frames re-shot; `--list` prints the current cases) | ~15–21 min |
| `npm run test:visual` | the same plus `next build` | ~19–22 min |
| `npm run test:smoke` | 100 HTTP checks against a running server | ~10 s |
| `npm run verify` | the full gate without visual | ~11–15 min |

`--skip-build` reuses the existing `.next` and is valid only while the sources
have not changed since that build. The visual suite is Chromium-bound, not
CPU-bound at the top: `DCS_VISUAL_WORKERS` changes the default 4, but on the
6-core machine 6 workers made the `@fast` subset *slower* (more worker accounts
are seeded and the extra browsers compete for the same cores), so raise it only
after measuring. `retries: 2` is there for the known flaky drag scenarios; for a
local iteration a real failure will therefore be tried three times.

Fast paths instead of waiting for the whole gate:

```bash
npm run test:changed                     # unit tests affected by the last edit
npm run test:plugin -- dh1               # unit tests of one game plugin only
npm run test:visual:plugin -- dh1 --skip-build   # its screens only
npm run test:visual:fast -- --skip-build         # UI smoke across both layers
npm run test:visual:changed -- --dry-run         # what the diff would run
npm run verify -- --skip-build --skip-smoke      # quick re-check: no build, no smoke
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

### Dead code

`npm run deadcode:check` walks the TypeScript program and fails on an exported
symbol with no references outside its declaration file, and on a `src/` file
nobody imports. It also keeps two ratchets: every allowlist entry needs a
`reason` and must still be needed, and `test-only` exports may not exceed
`TEST_ONLY_MAX`. For SCENE_ADVANCED (D83) the gate had reported 3 909 exports
(used 2 974, dead 7, export-only 704, test-only 224) and failed on three new
dead exports (`SceneSceneActions`, `SceneLayersController`,
`arcStepsForProfile`) and the test-only cap; the fix removed the three dead
exports and raised `TEST_ONLY_MAX` 178→225 for 48 public-API test sims. At the
D83 close the gate was green at 3 906 exports (used 2 973, dead 4 — allowlisted
`plugin-api`, export-only 704, test-only 225/225); lowering the cap as the test
sims are wired or removed is debt. The D84 core pass reported test-only
**229/225**; the UI stage wired the four token-group ops exports
(`groupTokens`, `ungroupTokens`, `resolveTokenGroupSelection`,
`expandSelectionToTokenGroups`) into the runtime, so at the D84 close the gate
is green at **3 923** exports (used 2 990, dead 4 — allowlisted `plugin-api`,
export-only 704, test-only **225/225**); `TEST_ONLY_MAX` stays 225. D85 added
no test-only exports (`updatePolylineWidth` is wired by the inspector and
re-exported from the public entry), so at the D85 close the gate stays green at
**3 926** exports (used 2 993, dead 4, export-only 704, test-only
**225/225**); `dedupe` is 117/2 135, `test:layout` 731 and `eol` 2 552 tracked
files (PNG are not counted); final gates: `verify` exit 0
(`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke 100/100; unit
837/839, 7 303 tests; eslint 0/217) and full visual 761 → 757/4 (8.9m).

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
  `src/games/dh2/scripts/generate.mjs` from an external catalog (`DCS_CONTENT_DIR`);
- targets of a dynamic `import()` in production code;
- `src/components/ui/**` — the vendored shadcn kit: an unused `Dialog.close` is
  upstream API, not project dead code. A kit *file* without importers is still
  reported.
- `src/lib/qr-codegen.ts` — vendored QR encoder (Project Nayuki, MIT); the
  license header stays, and `src/lib/qr-svg.ts` is its only caller.

What it does not see: unused local variables (ESLint `no-unused-vars`), unused
npm dependencies, dead CSS, and binary assets such as `public/*.ico`.

## Code style

The Python equivalent of `isort --profile black .; black .` here is:

```bash
npm run format         # eol:fix + prettier --write . — LF, import sorting, formatting
npm run format:check   # eol:check + prettier --check . — CI / pre-commit gate
npm run lint           # eslint . — hooks, async, React/Next correctness
npm run lint:fix       # eslint . --fix — safe autofixes only
```

- **Prettier** — formatting (the `black` part), config in
  [`prettier.config.mjs`](../prettier.config.mjs).
- **`@ianvs/prettier-plugin-sort-imports`** — the `isort` part: groups imports
  as builtin → `react`/`next` → third-party → `@/…` → relative, and sorts them.
- **`prettier-plugin-tailwindcss`** — sorts Tailwind classes inside `className`.
- `.prettierignore` keeps `.next`, `node_modules`, Playwright reports, `data/`,
  `public/` and `*.md` out of the run, plus parser-less dotfiles such as
  `.nvmrc`: Prettier cannot format them, so their line endings are covered by
  `npm run eol:check` instead.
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

Markdown files are not formatted by Prettier (`*.md` is ignored). Keep docs
readable manually and follow [docs/README.md](README.md).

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
it was), and `npm run format` runs it first. Prettier cannot do this job for
`.nvmrc`, `.gitattributes` and `*.sh` (no parser), and `*.md` is in
`.prettierignore`, so `npm run format` silently skips those files.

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

| File | Scope |
|---|---|
| [`CHANGELOG.md`](../CHANGELOG.md) | Core app, HTTP API, storage, security, administration, build, documentation and the plugin SDK. |
| `src/games/<id>/CHANGELOG.md` | One game plugin: its sheet, rules, data, schema and UI. |

Both follow Keep a Changelog 1.1 and Semantic Versioning. `Unreleased`
collects changes until a release; the release commit moves them to a dated
version heading and bumps the corresponding version — `package.json` and the
lockfile for the app, `plugin.json` for a game.

### Drafting a changelog section

Before the release commit, generate a draft from the commits since the previous
tag:

```bash
node scripts/changelog.mjs --from v0.57.0-rc.2 --to HEAD \
  --version 0.57.0-rc.3 --date 2026-12-21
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

| Axis | Source | Changelog | Current value / when to bump |
|---|---|---|---|
| App | `package.json#version` | root `CHANGELOG.md` | The SDK 2.0 release is **0.49.0** (a MINOR by the owner's decision); MAJOR and MINOR only with the owner. |
| Plugin API | `PLUGIN_API_VERSION` in `src/games/plugin-api.constants.mjs` | root `CHANGELOG.md` | **2.0.0**. Additive SDK change → minor (2.1.0); deprecation warns for at least one minor; removal/rename → major (D56, [ADR 0012](adr/0012-plugin-sdk-2.md)). Plugin API is its own axis, separate from the app version. A public contract change updates `tests/unit/fixtures/plugin-sdk-surface.json` in the same commit. |
| Manifest format | `PLUGIN_MANIFEST_VERSION` + `plugin.schema.json` | root `CHANGELOG.md` | **3**. A breaking manifest schema change (for example a new required field) increments the integer. |
| Game edition (plugin) | `plugin.json#version` | `src/games/<id>/CHANGELOG.md` | Each plugin's own semver; any change inside `src/games/<id>/` bumps it by one minor per release, even if several books are added. |
| Sheet format | `plugin.json#schemaVersion` and `schema-version.ts` | that plugin's `CHANGELOG.md` | Baseline: `4` (dnd5e), `11` (dh1), `9` (dh2), `5` (sandbox), with `migrations: []`. A new version starts from the baseline: a non-empty chain begins at `schemaVersion` minus its step count, runs by +1 and ends at `schemaVersion`; the baseline itself was reached offline via `data:upgrade` (D52, [ADR 0013](adr/0013-data-baseline.md)). |
| Data baseline | `USER_SCHEMA_VERSION` (`src/lib/user-schema.ts`), `SCENE_SCHEMA_VERSION` (`src/lib/scene`), `PARTY_SCHEMA_VERSION` (`src/lib/parties/record.ts`), `src/lib/data-baseline/versions.ts` | root `CHANGELOG.md` | **Profile 9, scene 11, party 4**; sheet versions come from the plugin manifests. A bump changes the minimum the runtime reads and must also extend `scripts/data-upgrade.mjs`, the preflight and the docs. `npm run data:upgrade` is the only conversion path and the launch points invoke it with `--auto`; the runtime never migrates on read or at startup. |
| Export format | `EXPORT_FORMAT_VERSION` in `src/lib/export-shared.ts` (and `src/lib/transfer/export-manifest.ts`) | root `CHANGELOG.md` | **5.9** (scene v11 with the required `texture` `off \| soft \| strong`, `arc`, `path` contours L/C/A, `fillRule`, `width` 0.1–2 on every shape, primitive and token `groupId` and affine `matrix`; additive to 5.8 v10 token groups, 5.7 v9 texture, 5.6 v8 matrix, 5.5 v7, 5.4 v6, 5.3 canvas, 5.2 portals and 5.1 layout). Import accepts 5.0–5.9; a 5.7/5.8/5.9 scene without `texture`, a 5.9 scene with an invalid `width`, a `width` on `rect`/`ellipse`/`polygon`/closed `arc` in a 5.0–5.8 file and a token `groupId` in a 5.0–5.7 file are `invalid_table`; older envelopes, a newer minor and the old application name are rejected with a "re-export" message ([export-format.md](export-format.md)). |
| API contract | `API_VERSION` in `src/lib/api-version.ts` | root `CHANGELOG.md` | **1.16.0** (scene v11 with `width` 0.1–2 on every shape, including `rect`/`ellipse`/`polygon`/closed `arc`, `v: 11`; 1.15.0 added scene v10 flat token groups and `SceneToken.groupId`, 1.14.0 scene v9 `texture`, 1.13.0 scene v8 `matrix`, 1.12.0 v7 `arc`/`path`, 1.11.0 v6 `path`/`groupId`, 1.10.0 the location canvas). Sent as `X-API-Version` and OpenAPI `info.version`; it changes with the public HTTP contract, independently of the app version ([api.md](api.md)). |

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
- **The data baseline is separate from the Plugin API.** SDK 2.0 and manifest 3
  ship together in 0.49.0; export 5.1 and the scene 4 / party 3 schema versions
  ship with 0.52.0; export 5.2 with scene 5 (portals), export 5.3 with
  party 4 (location canvas), export 5.4 with scene 6 (`path`/`groupId`) and
  export 5.5 with scene 7 (`arc`, `path` contours L/C/A, `fillRule`), export 5.6
  with scene 8 (affine `matrix`), export 5.7 with scene 9 (surface `texture`),
  export 5.8 with scene 10 (flat token groups) and export 5.9 with scene 11
  (`width` on every shape) follow additively;
  they are independent axes: a new `data:upgrade` step or
  an export minor does not silently move `PLUGIN_API_VERSION`, and a future 2.1
  SDK addition does not renumber sheets.

The current data baseline (profile 9; sheets 4/11/9/5; scene 11; party 4;
export 5.9; API contract 1.16.0) replaces the old runtime chains: profiles and
sheets from 0.48 and tables/scenes from 0.48 through 0.54 plus v6/v7/v8/v9/v10
scenes (scene 4 → 5 keeps the parent and adds no portals; scene 5 → 6 adds no
fields; scene 6 → 7 converts `path` anchors into C-contours; scene 7 → 8
validates v7 strictly and writes `v: 8` without a matrix; scene 8 → 9
validates v8 strictly and adds `texture: 'off'`; scene 9 → 10 is the identity
step — `v: 10`, `rev+1`, fresh `updatedAt`, `.bak`, with v9 `token.groupId`
and bad `texture` rejected; scene 10 → 11 is the identity step — `v: 11`,
`rev+1`, fresh `updatedAt`, `.bak`, with `width` on `rect`/`ellipse`/
`polygon`/closed `arc` in a v10 record rejected; scene 11 is a no-op that
validates `texture`, the matrix rules, world bounds, portals, homogeneous flat
groups and `width` 0.1–2; party 3 → 4
adds a canvas by the bbox of placed scenes; v11 and v4 are no-ops at their
target) are converted by `npm run data:upgrade` (the launch points call the
same script with `--auto` before the server starts), and the startup preflight
refuses to start on older files instead of migrating them on read.
SCENE_WORKFLOW (D77–D80), SCENE_TV (D81), SCENE_TAILS (D82) and
the no-bump part of SCENE_ADVANCED (D83) did not move these versions, D84 moved
the baseline to scene 10 / export 5.8 / API 1.15.0 / target 10, and D85 moves
it to **scene 11 / export 5.9 / API 1.16.0 / target 11** (one `data:upgrade`
run; 10→11 is identity and party 4 does not move; 9→11 and 8→11 chain through
it; `width` on a new shape in a v10 record is refused).
SCENE_TV's auto-fit frame and Live status are presentation and i18n only, and
SCENE_TAILS's changes are the toast close label, the door-link completion and
dialog wording (i18n), a test-only flake fix, the texture-fixture cleanup and
the Node-only instrumentation split.
`data:upgrade -- --dry-run` is the read-only check; `--apply` makes a full
backup first. The baseline values live in one place (`src/lib/data-baseline/versions.ts`
reads the manifests and schema constants), so the next bump cannot leave the
preflight with a stale list.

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
