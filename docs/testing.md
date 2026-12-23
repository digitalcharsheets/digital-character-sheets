---
title: "Testing"
description: "Unit, smoke, visual regression, authoring rules and the pre-deploy gate"
---

# Testing

Layers: unit and integration tests (Vitest), an HTTP smoke test, Playwright
visual regression, an opt-in LAN browser e2e, the portable-kit smoke in the OS
CI matrix, and the pre-deploy gate that ties them together. The opt-in LAN,
portable-kit, performance, load, race and benchmark suites sit outside the
gate. None of them touch your real `./data` directory.

## Types and where they live

| Type | Runner | Location | In `npm run verify` | Time¹ |
| --- | --- | --- | --- | --- |
| Unit + component (host) | Vitest, Node; jsdom for files with the pragma | `tests/unit/**/*.test.ts` (743 files at the G4 close: 731 core + 12 UI, including 286 scene-kernel files and 31 party files; + the fixture test in `tests/fixtures/example-plugin`) | yes | ~5–6 min |
| Unit + component (plugin) | Vitest, same run | `src/games/<id>/tests/unit/*.test.ts` (103 files: dh1 35, dh2 36, dnd5e 15, sandbox 17) | yes | ~2–4 min |
| Data upgrade and preflight | Vitest, Node, temporary data dirs | `tests/unit/data-upgrade-*.test.ts`, `data-baseline.test.ts`, `preflight.test.ts` | yes | part of the host unit run |
| Integration (mail) | Vitest + loopback SMTP | `tests/integration/*.test.ts` (4 files / 10 tests) | yes | ~15 s |
| HTTP smoke | `scripts/smoke.mjs` | against a built server | yes | ~10 s |
| Visual regression | Playwright, 6 projects | `tests/visual/*.spec.ts` (83 host specs, including `scene-resize*`, `scene-knife*`, `scene-door-links*`, `scene-history`, `scene-walls`, `scene-stroke-width`, `scene-transform*`, `scene-texture*`, `scene-vertex-edit*`, `scene-layers*`, `scene-export*`, `scene-templates*` and `scene-token-groups*`), `src/games/<id>/tests/visual/*.visual.spec.ts` (31 plugin specs); baselines under `tests/visual/__screenshots__/` and the plugin folders | no | ~15–21 min full, ~3.5–6 min `@fast` |
| Engine smoke | Playwright WebKit + Firefox, 2 projects | `tests/visual/basic-pages.spec.ts` via `playwright.engines.config.ts` | no | ~4 min per engine |
| Performance (`@perf`) | Playwright | `tests/perf/*.spec.ts` | no | — |
| Load / race | autocannon / HTTP runner | `scripts/load.mjs`, `scripts/race.mjs` | no | — |
| Benchmarks | Vitest bench | `tests/bench/*.bench.ts` | no | — |
| Dev / stand smoke | Node + Chromium | `scripts/dev-smoke.mjs`, `scripts/stand-smoke.mjs` | no | — |
| LAN login e2e | Node + Playwright Chromium | `scripts/lan-login.mjs` against a throwaway production server on the LAN IP | no | ~35 s |
| Portable kits (L1) | Node + OS matrix (`.github/workflows/portable.yml`) | `scripts/kit-smoke.mjs` against the unpacked kit through its own `runtime/node` on `ubuntu-latest`, `windows-latest`, `macos-15` (arm64); macOS has one retry job (`smoke-mac-retry`) and an alert | no (separate workflow) | — |
| Windows installer (L2) | Node + Windows runner (`.github/workflows/portable.yml`) | `dcs-<version>-win-x64-setup.exe` installed silently (`/S`) into `%LOCALAPPDATA%\DigitalCharsheets\app`; checks files, version, no `data/`, Start Menu/desktop shortcuts and the HKCU uninstall entry, then `scripts/kit-smoke.mjs` through the installed `runtime\node.exe`, update over the install, and `uninstall.exe /S` (app/shortcuts removed, `data/` kept); `smoke-installer` job on `windows-latest`, logs artifact `l2-installer-smoke` on failure | no (separate workflow) | — |
| Backup, release and archive links | Vitest, Node, temporary data dirs and real `tar` | `tests/unit/dcs-backup-script.test.ts`, `tests/unit/release-*.test.ts` (archive docs, link-check, unit, start preflight), `tests/unit/ci-portable.test.ts` (kits workflow and download docs) | yes | part of the host unit run |
| Launcher | Vitest, Node, temporary dirs and fake health/process seams | `tests/unit/launcher*.test.ts` (data-dir, port, IP, credentials, flags, quiet log) | yes | part of the host unit run |

¹ Measured on a 6-core Linux box with a warm `.next`, default 4 visual workers;
see [development.md](development.md#how-long-checks-take) for the command table
and for the subsets (`test:host`, `test:games`, `test:integration`,
`test:visual:host`, `test:visual:games`).

G4 (2026-12-20) adds **6 host unit files** — `link-origin` (14 tests),
`link-components` (2), `ci-portable-mac-retry` (4), `l2-sfx` (9 + 1 conditional
integration; replaced by `l2-installer` + `l2-installer-build` when the NSIS
installer replaced SFX), `l2-release` (4) and `visual-deployment-id` (5) — plus support
`ci-workflow`; PERF3 adds `ci-perf` and `perf-budgets`; the PRIVACY merge adds
`destruction-act` and `scripts-trash-purge` (and support
`destruction-fixtures`). The unit set is **851 files** at the G4 close
(`c495f439`, G2+G1+PERF3+G4): **743 host unit files** (731 core + 12 UI;
286 under `tests/unit/scene/`, 31 under `tests/unit/parties/`), the fixture
test, 4 integration files and 103 plugin files; `test:layout` passes **743**.
`verify` (`g4-verify-testlan-final.log`) is exit 0: **849 passed / 2 skipped of
851** test files and **7 391 tests passed / 3 skipped of 7 394** (the two
file-level skips plus the conditional L2 7z integration when the runner has no
`7z`; `ubuntu-latest` CI installs `p7zip-full` and runs it). Dead code is
225/225 (3 955 exports: used 3 013, dead 4 allowlisted, export-only 713,
test-only 225), dedupe 117 clones / 2 135 lines, knip/format/eslint/typecheck
clean, smoke 100/100; `test:lan` passes all checks (`/join`, `/display`, LAN
cookies, private preset, no unhandled page errors). The pre-rebase run
(`g4-stage2-verify5.log`) was 844/2 of 846 files and 7 356/3 of 7 359 tests.

L2 Windows SFX smoke and the OPS batch (2026-12-20, `0.57.0-rc.1` prep) add
**20 tests** and **2 unit files** (`http-request-log`, 6 tests;
`deploy-memory-calibration`) — `l2-sfx` (11 tests: 10 run + 1 conditional 7z
integration), `l2-release` (13 tests), plus updated log/proxy/instrumentation/
env/memory/release tests — for the `DCS_SFX_NO_START=1` hook, the `smoke-sfx`
workflow job, actual-status `http.request` logging and the memory warning
calibration. The unit set is **853 files**; `verify` is exit 0: **851 passed /
2 skipped of 853** files and **7 411 tests passed / 3 skipped of 7 414**;
format, lint (0 errors / 219 warnings), typecheck, dead code, build and smoke
100/100 clean. The `smoke-sfx` Windows job runs in `portable.yml` (dispatched
or stable tags); `0.57.0-rc.1` itself is a pre-release tag and skips the
portable workflow, so its Windows run is a separate dispatch. The SFX/7zSD
installer and `smoke-sfx` were later replaced by the NSIS `setup.exe` and
`smoke-installer`; the current contracts are `l2-installer`,
`l2-installer-build` and the L2 installer section below.

The observability/dependency batch (2026-12-20, `0.57.0-rc.2` prep) adds
**52 tests** and **5 unit files** — `deps-advisories` (9), `health-disk` (7),
`health-probe` (10), `deploy-nginx` (9), `deploy-monitoring` (7, plus the env,
OpenAPI and launcher contracts) — and moves the runtime to structured JSON
(`log.*` helpers, `startup.*` events, `memory.warning`). The unit set is
**858 files**; `verify` is exit 0: **856 passed / 2 skipped of 858** files and
**7 463 tests passed / 3 skipped of 7 466**; `test:layout` 750; format, lint
(0 errors / 219 warnings), typecheck, dead code, build and smoke 100/100 clean.

The API/config/i18n, UI/a11y and PERF/docs batch (2026-12-20, `0.57.0-rc.3`
prep) adds **45 tests** and **4 unit files** — `dh1`/`sandbox` invariants,
`error-envelope`, `changelog` — plus updates to i18n/config/API/admin, cache
signature, `next-config`, accessibility and visual specs; it removes all
`!important` declarations (79 → 0) and the D&D unnamed-button axe budget (52 →
0), and adds `@perf` coverage for the Scalar bundle and a 60-row Excel export
long-task budget (11 cases in the full run; the PR subset stays 5). The unit
set is **862 files**; `verify` is exit 0: **860 passed / 2 skipped of 862**
files and **7 508 tests passed / 3 skipped of 7 511**; `test:layout` 752;
format, lint (0 errors / 219 warnings), typecheck, dead code, build and smoke
100/100 clean. Full `@perf` on the build stand is **11/11** (30.1 s): the
60-row export produced no main-thread long task, and the Scalar bundle is
served immutable. Full visual on the UI batch is **761 passed / 4 skipped /
0 failed** (8.4m) with no baseline changes; the merged tree keeps the same UI
code.

The visual suite lists **765 tests in 113 files** (public 404 + `connect`
hydration tests in `connect.spec.ts`); the full visual on the integrated HEAD
is **761 passed / 4 skipped / 0 failed (8.5m)** with the LAN `/connect` server
up and no re-shot baselines. An earlier full run was 760/1/4: the only failure
was `player-scenes.spec.ts` expecting a relative `/display/<token>` `href`,
while `DisplayLinkBox` now builds it from `links.origin` (Q5); the expectation
was updated in `c495f439` and the spec passed 1/1 in isolation. The harness
`deploymentId` fix and the LAN-server startup are described under
[Connect baselines](#connect-baselines).

The rc.4 batch (2026-12-20, `0.57.0-rc.4` prep) — UI-1 residual, PERF-8
remainder, DOC-9/LEGAL-4/I18N-2/CFG-1 and the share read-only fix — adds
**9 unit files** (`history-lazy`, `api/history-lazy`, `admin/users-count-cache`,
`dashboard-summary`, `deploy-env-docs`, `share-readonly`,
`shared-history-permissions`, and two plugin `armor-display` specs) and
extends the dashboard/card, history, admin-users, share, env-docs and armor
contracts. Highlights: the dashboard loads cards via
`GET /api/characters?view=summary` (server `CardSummary` from the raw sheet,
language in the ETag, `Vary: Cookie, Accept-Language`; card export lazy-loads
the full sheet); history reads the journal tail with a cached metadata index
(first page without full grouping; `before`/cursor and the 2000-change cap
preserved); `/api/admin/users` caches per-user sheet counts for 30 s with
invalidation on writes/delete/restore. The axe gate now covers DH1/DH2 and
edit mode (3 sheets × view/edit × desktop/mobile; **40 axe tests**, 0
`serious`/`critical`); the phone card layout uses the `< 768 px` threshold
(container query) with two new baselines (`dashboard-641-en.png`,
`dashboard-767-en.png`) and two re-shot RU DH top baselines after the `Flak`
translation fix. The share read-only rule is explicit
(`src/lib/share-readonly.ts`: block > allow > combobox > tab >
aria-expanded/haspopup; default block), and `sheetNotes=false` now strips
`statNotes`/`hitPointsNotes`/`hpTracking` from the guest payload, history and
preview. The unit set is **871 files**; `verify` is exit 0: **869 passed / 2
skipped of 871** files and **7 547 tests passed / 3 skipped of 7 550**;
`test:layout` **759**; format, lint (0 errors / 219 warnings), typecheck, dead
code (3 991 exports; test-only 224/225), dedupe (114 clones / 2 095 lines),
build and smoke 100/100 clean. Full `@perf` on the build stand is **11/11**
(30.0 s; 60-row Excel export long task 0 ms). Full visual on the integrated
tree is **779 passed / 4 skipped / 0 failed** (8.7m, **783 tests in 115
files**), with only the intended baselines; `visual-naming` 12/12.

The rc.5 fix (2026-12-20, found in the manual Windows L2 run) restores plugin
dictionaries after core-only routes: `LanguageProvider` now tracks the scope
actually loaded, so `/login` → `/new`/dashboard reloads the plugin slice
instead of showing raw `games.*` keys until a full refresh. It adds one host
file (`tests/unit/language-scope.test.ts`, 1 test). The unit set is **872
files**; `verify` is exit 0: **870 passed / 2 skipped of 872** files and
**7 548 tests passed / 3 skipped of 7 551**; `test:layout` **760**.

The NSIS installer batch (branch, 2026-12-21; integrated into `0.57.0-rc.6`) replaces the Windows
SFX with a per-user NSIS installer: `scripts/l2/installer.nsi` +
`lan-access.cmd` + `build-windows-installer.mjs`, `release.mjs --installer`
(builds `dcs-<version>-win-x64-setup.exe` before `SHA256SUMS`; `--sfx` and
`DCS_7ZA` are removed), `nsis` in `portable.yml`/`release.yml`,
`smoke-installer` on `windows-latest` (silent `/S` install, files/version/no
`data/`, Start Menu/desktop shortcuts via `WScript.Shell`, HKCU uninstall
entry, `kit-smoke`, update over the install, `uninstall.exe /S` with `data/`
kept) and the optional `DCS_SIGN_CMD` hook. `l2-sfx` (11 tests: 10 run + 1
conditional 7z) is replaced by `l2-installer` (11 tests) and
`l2-installer-build` (6 tests: 5 run + 1 conditional `makensis` integration);
`l2-release` grows from 13 to 18 tests and `ci-portable` from 27 to 28; the
`l2-installer`/`l2-installer-build` contracts pin the `CreateShortcut`
argument order (NSIS: `link target parameters icon.file icon.index
start_options keyboard_shortcut description`). The unit set is **873 files**;
`verify` (`verify-20261220T213507.log`, build-stand) is exit 0: **871 passed /
2 skipped of 873** files and **7 560 tests passed / 3 skipped of 7 563** (the
two file-level skips plus the conditional `makensis` integration: the stand has
no NSIS; locally with `nsis` installed both installer files run, 17/17).
`test:layout` **761**; format, lint (0 errors / 218 warnings), typecheck, dead
code (test-only 224/225), dedupe, build and smoke 100/100 are clean. The
locally built `dcs-0.57.0-rc.5-win-x64-setup.exe` is 30 753 863 bytes
(29.3 MiB; 3 410 entries in `7z l`, no `data/`), SHA-256
`e4fce297df5cc50fe9bbb1ffef60edd560799c75327073fdbc341afc139e59ab`, and is
listed in `SHA256SUMS` (`sha256sum -c` 6/6 OK); it is unsigned, which the
builder logs.

The **0.57.0 stable** release (2026-12-21) consolidates `0.57.0-rc.1`–`rc.8`
and the `0.56.x` pre-releases; its release commit keeps the same unit counts
(**874 files / 7 572 tests**; 872/2 and 7 569/3) and `verify` is exit 0. Stable
assets are **8** (seven base files + `dcs-0.57.0-win-x64-setup.exe`), produced
by `release.yml` (`--installer`); `smoke-installer` on `windows-latest` and
the manual Windows L2 runs on rc.4/rc.8 cover the installer path. The audit
after the stable release is **184 findings** (1 open `PROC-9` closed by the
stable release; 3 partial; 23 accepted; 155 done; 2 wontfix). `docs/parties.md`,
`docs/lan.md` and the 0.57 CHANGELOG describe the install, copy and invite
contracts.

The rc.8 fix (2026-12-21, found by the manual Windows L2 after rc.7) removes
`GetFullPathName` from the installer's `$INSTDIR` normalization — NSIS returns
an empty string for a not-yet-existing folder, so a fresh install wrote to the
drive root; it also deletes the hidden manifest explicitly before clean/
uninstall loops and moves the uninstaller's working directory to `$TEMP`, so
`app/` is removed completely while `data/` is kept. Unit counts are unchanged
(874 files / 7 572 tests); the installer is rebuilt and checked by
`smoke-installer` and the manual Windows L2 run.

The rc.7 fix (2026-12-21) makes the per-user default folder resolve in
`.onInit` after `SetShellVarContext current` (`InstallDir ""` +
`InstallDirRegKey`, matching the official NSIS per-user example), so silent
installs, `/D=` and saved custom folders land in
`%LOCALAPPDATA%\DigitalCharsheets\app`; it also escapes `${data}` in the
Windows smoke PowerShell script. The unit counts are unchanged (874 files /
7 572 tests); the installer is rebuilt and checked by `smoke-installer` and
the manual Windows L2 run.

The rc.6 batch (2026-12-21) combines the NSIS installer with two fixes from the
owner's manual checks: `src/lib/clipboard.ts` adds a Clipboard-API →
`textarea`/`execCommand` fallback for the HTTP/LAN context (6 tests; used by
invite/share/display/TOTP/admin copy buttons), and named invites keep only
`pending` entries in the UI while terminal records are pruned from
`invites.json` after 7 days (`PARTY_LIMITS.namedInviteRetentionDays`; prune on
list/create/revoke and the startup sweep, whose report gains
`prunedNamedInvites`; `tables.spec.ts` checks that a revoked row disappears and
still returns 404 on join). Combined unit set **874 files**; `verify` on
`840ac51e` is exit 0: **872 passed / 2 skipped of 874** files and **7 569 tests
passed / 3 skipped of 7 572**; `test:layout` **762**; format, lint (0 errors /
218 warnings), typecheck, dead code (3 993 exports; test-only 224/225), dedupe
(114 clones / 2 095 lines), build and smoke 100/100 clean. `tables.spec.ts`
desktop+mobile is **38 passed** with no baseline changes; the full visual was
not rerun (no visual markup changed outside that scenario).

SCENE_ADVANCED D85 adds **7 host unit files** — 5 core ones
(`scene-v11-width`, `scene-v11-width-ops`, `scene-v11-migration`,
`tests/unit/data-upgrade-scenes-v11.test.ts`,
`tests/unit/api/import-scenes-v59.test.ts`) and 2 UI ones
(`scene-stroke-width-panel` 343 with 13 tests, `scene-stroke-width-fixture`
129 with 4 tests) — plus support `scene-v11-width`, `scene-stroke-width`,
`scene-stroke-width-fixtures` and `portable-v59-fixtures`;
`transfer-portable-v59` and `openapi-scene-v11{,-matrix}` replace their
v58/v10 names. The unit set is **839 files** at the D85 close: **731 host unit
files** (286 under `tests/unit/scene/`, 31 under `tests/unit/parties/`), the
fixture test, 4 integration files and 103 plugin files. The profile batches
passed **42 files / 452 tests** (core), **32 files / 335** (data-upgrade) and
**14/177, 36/311, 12/98** (UI); `test:layout` passes **731** files. The
dictionaries stay **2 217** keys per locale (no key added or reworded;
`scenes.*` 585, `scenes-g5` 83; EN `4a8926a1…`, RU `70b357be…`). The visual
suite lists **761 tests in 113 files** (82 host specs + 31 plugin specs):
`scene-stroke-width.spec.ts` adds 1 desktop test with 3 new host baselines
(`scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png`),
and 4 existing frames are re-shot (`scene-vertex-polygon{,-menu}-desktop-en.png`,
`scene-csg-result-desktop-en.png` — the CSG result has `role: hazard`, so the
field now appears there too — and `docs-en.png`); host PNGs 312 (desktop 184,
mobile 80, tablet 48) + 196 plugin = 508. Final gates: `verify` exit 0
(`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke 100/100; unit
837 passed / 2 skipped of 839, 7 303 tests passed / 2 skipped; eslint 0 errors
/ 217 warnings); full visual **761 tests → 757 passed / 4 skipped** (8.9m).

The unit set was **832 files** at the D84 close: **724 host unit files**
(282 under `tests/unit/scene/`, 31 under `tests/unit/parties/`), the fixture
test in `tests/fixtures/example-plugin`, 4 integration files and 103 plugin
test files. SCENE_ADVANCED D84 added **19 host unit files** — 10 core ones
(seven under `tests/unit/scene/`: `scene-v10-token-groups`, `scene-token-groups`,
`scene-token-groups-move`, `scene-token-groups-transfer`,
`scene-token-groups-templates`, `scene-token-groups-display`,
`scene-v10-migration`; `tests/unit/data-upgrade-scenes-v10.test.ts` at the
root; `tests/unit/api/import-scenes-v58.test.ts` and
`tests/unit/api/parties-scenes-token-groups.test.ts`) and **9 UI ones**
(`scene-token-group-selection`, `scene-token-group-press`,
`scene-token-group-panel`, `scene-editor-canvas-token-groups`,
`scene-editor-canvas-token-groups-menu`,
`scene-editor-controller-token-groups`, `scene-toolbar-token-groups`,
`scene-token-groups-gm-run`, `scene-draft-restore`), plus six support files
(`scene-token-group-ui`, `scene-token-groups-canvas`,
`scene-token-groups-controller`, `scene-toolbar-props`,
`scene-draft-fixtures`, `scene-draft-editor`) and a visual helper.
`transfer-portable-v58` and `openapi-scene-v10{,-matrix}` replace their
v9/v57 names. The core-focused batches passed **82 files / 690 tests** and
**data-upgrade 31 files + data-baseline 321 tests**; the seven core scene
token-group files pass **58 tests**, and the four draft suites were split for
the 400-line layout (`scene-draft-storage` 7, `scene-draft-restore` 28,
`scene-draft-upgrade` 45, `scene-editor-controller-drafts` 18 = **98
passed**). The full unit counts after the UI stage and the final `npm run
verify` are in the SCENE_ADVANCED tracker journal §11. The dictionaries are
**2 217** keys per locale (EN
`4a8926a18981decf2645c463338101fc5cf074f7034381ac56439d0dc608f9f1`, RU
`70b357bed72390174bc1620d47520abaebeea5ce8f8fdb4a6be75ee942245b9c`): 2 211 +
6 new `scenes.*` keys (`selectGroup`, `groupActions`, `tokenGroupLabel`,
`tokenGroupHint`, `tokenGroupAria`, `groupMixedHint`), so `scenes.*` = 585
(579 + 6) and `scenes-g5` = 83; `scenes.runCanvasHint` is reworded. The visual
suite adds `scene-token-groups.spec.ts` (desktop 4) and
`scene-token-groups.tablet.spec.ts` (1) — 2 tests, 5 new host baselines — and re-shoots 8 existing frames (GM-RUN
desktop 3 + tablet 2, occlusion GM-RUN 1, editor multiselect 1, `/docs` map
1); the full visual run is 760 tests → 756 passed / 4 skipped (8.8m), the
tracked set is 309 host + 196 plugin = 505 PNGs.
The unit set was **813 files** at the D83 close: **705 host unit
files** (266 under `tests/unit/scene/`, 31 under `tests/unit/parties/`), the
fixture test in `tests/fixtures/example-plugin`, 4 integration files and 103
plugin test files. SCENE_ADVANCED D83 added 44 host unit files, all under
`tests/unit/scene/` — 6 LOD/labels, 8 vertex-edit, 13 G5 core, 5 G4 UI and 12
G5 UI — which passed 349 tests in a focused run. The 705 included the parked
`tests/unit/visual-ai-review.test.ts` (542 lines, the one `test:layout`
exception; the VLM review is disabled), so 704 host files were D83-owned. At
that close the dictionaries were **2 211** keys per locale (EN `7b01233e…`, RU
`5e82be63…`, 662 `scenes.*`: 579 in `scenes.*` plus 83 in the new `scenes-g5`
split), pinned by `i18n-split-equivalence`. The visual suite listed **758
tests in 110 files** (`--list`: 79 host specs + 31 plugin specs), with 16 new
host PNG baselines (7 vertex + 9 G5) and 45 re-shot existing frames; the exact
full verify/visual/eol counts for D83 are in the SCENE_ADVANCED tracker journal
(§11). At the D84 close the suite lists **760 tests in 112 files** (`--list`:
81 host specs + 31 plugin specs), 756 passed / 4 skipped; D84 adds 2 tests in
2 files and 5 new + 8 re-shot host PNGs (309 host / 505 total). The unit set was 755 test
files at the SCENE_WORKFLOW close: 647 host unit
files (215 of them under `tests/unit/scene/`, 27 under `tests/unit/parties/`),
the fixture test in `tests/fixtures/example-plugin`, 4 integration files and
103 plugin test files. SCENE_TV adds eight host unit files — six under
`tests/unit/scene/` (`fit-view`, `fit-view-examples`, `diorama-fit-view`,
`use-fit-view`, `scene-svg-fit`, `gm-run-scenes-on-air`) and two under
`tests/unit/parties/` (`scenes-on-air`, `location-on-air`) — so the scene
kernel had 221 files and `tests/unit/parties/` 29; the final file and test
counts after the SCENE_TV close are in the SCENE_TV tracker journal (§11).
SCENE_TAILS adds five host unit files — `toast-a11y`, `instrumentation-runtime`
and `instrumentation-node` at the root of `tests/unit/`, plus
`layout-door-links-complete` and `location-door-links-complete-ui` under
`tests/unit/parties/` — so the host unit set was 660 files (221 scene-kernel
files, 31 under `tests/unit/parties/`) and the full unit set 768 files (660
host + the fixture test + 4 integration + 103 plugin); the dictionaries were
then 2 110 keys per locale (EN `4a576808…`, RU `a2ac0b18…`, 561 `scenes.*`),
pinned by `i18n-split-equivalence`. The SCENE_TAILS final `npm run verify` at HEAD
`bfc3eb58` (`verify-20261218T182254.log`) reported **766 passed / 768 unit files**
(2 skipped), **6664 tests passed / 2 skipped**, `deadcode` 3 627
(export-only 634, test-only 178/178, at the cap), `dedupe` 116/2 162, eol
2398, eslint 0 errors/186 warnings, `knip --include unlisted` exit 0,
build `bfc3eb5-mxtbiv1p` and smoke 100/100. Its full visual run was **745 тестов → 741 passed / 4 skipped / 0 failed (8.4m)**
(exit 0), re-shooting **1 existing PNG** (`locations-overview-door-links-dialog-desktop-en.png`)
with no new files (288 host + 196 plugin); evidence is in the SCENE_TAILS
tracker journal (§11).
The SCENE_TV final `npm run verify` at HEAD `790cfd09`
(`verify-20261218T165757.log`) reported **761 passed / 763 unit
files** (2 skipped), **6647 tests passed / 2 skipped**, `deadcode` 3 627
(test-only 177/178), `dedupe` 116/2 162, eol 2 390, eslint 0 errors/186
warnings, build `790cfd0-mxt8hnb5` and smoke 100/100. The last full `npm run verify`
before SCENE_TV, at HEAD `8767e8a` (`verify-20261218T142648.log`) during the
SCENE_WORKFLOW close, reported **753 passed / 755 unit files** (2 skipped),
**6 565 tests passed / 2 skipped**, `deadcode` 3 610 (test-only 178),
`dedupe` 117/2 188, eol 2 380, build `8767e8a-mxt3389h` and smoke 100/100;
the cleanup commit `09366abd` then removed the orphaned i18n keys and lowered
`TEST_ONLY_MAX` to 178. The visual suite lists **745 tests in 102 files**
(`--list`), with 71 host specs and 484 PNG baselines (288 host: desktop 166,
mobile 80, tablet 42; + 196 plugin: 127/61/8). SCENE_TV's full visual run on
the final tree was **745 тестов → 741 passed / 4 skipped / 0 failed (8.5m)** (exit 0); it re-shot **101 existing PNGs**
(desktop 74, mobile 10, tablet 17) with no new files, so the tracked set stays
288 host + 196 plugin; the run and the review of the changed frames are in the
SCENE_TV tracker journal (§11). SCENE_TV's pre-visual checks reported
`deadcode` 3 627 (used 2 811, dead 4, export-only 635, test-only 177/178)
and `dedupe` 116/2 162. For
comparison, the SURFACE_TEXTURES close at HEAD `8d15d306` reported 733 passed /
735 unit files (2 skipped), 6 355 tests, `deadcode` 3 555 (test-only 178/180),
`dedupe` 117/2 219 and a full visual of 733 tests → 729 passed / 4 skipped
(8.1m); the SCENE_TRANSFORM close reported 722 files / 6 217 tests (2 skipped),
`deadcode` 3 524 and `dedupe` 118/2 256, with 727 tests → 723 passed / 4
skipped. The scene kernel alone is 265 files under `tests/unit/scene/` (221 before D83).

SCENE_ADVANCED quality gates (D85): `dedupe:check` is 117 clones /
2 135 lines (threshold 118/2 259), `knip --include unlisted` exits 0,
`test:layout` passes **731** files at the D85 close (the parked
`visual-ai-review.test.ts` remains the only over-400 exception), and
`npm run eol:check` passes on **2 552** tracked files (PNG are not counted);
`verify` exit 0 (`verify-20261219T061157.log`, build `1768972-mxu0uraf`, smoke
100/100; unit 837 passed / 2 skipped of 839, 7 303 tests; eslint 0/217); full
visual 761 → 757 passed / 4 skipped (8.9m). `deadcode:check` is green at **3 926** exports (used 2 993,
dead 4 — the allowlisted `plugin-api` exports, export-only 704, test-only
**225/225**; `TEST_ONLY_MAX` stays 225 — D85 added no test-only exports).
`systems:check` passes (`ops/stroke-width.ts` 55, `fields.tsx` 286,
`properties-panel.tsx` 781, `ops/edit.ts` 1 145/1 176, `model/index.ts` 427,
`validation/parse.ts` 781, `validation/upgrade.ts` 347, `openapi/scene.ts`
776, `knife-curves.ts` 800/800, `scene-draft-upgrade.ts` 200); `tsc` is 0 and
eslint reports 0 errors. Profile batches: 42 files / 452 tests (core), 32 / 335
(data-upgrade), 14 / 177, 36 / 311 and 12 / 98 (UI).

SCENE_ADVANCED quality gates (D84): `dedupe:check` is 117 clones /
2 137 lines (threshold 118/2 259), `knip --include unlisted` exits 0,
`test:layout` passes **724** files at the D84 close (the draft tests were split
for the 400-line limit; the parked `visual-ai-review.test.ts` remains the
only over-400 exception), and `npm run eol:check` passes on **2 538** tracked
files. The core pass left `deadcode` at test-only 229/225; the UI stage wired
the four public ops exports (`groupTokens`, `ungroupTokens`,
`resolveTokenGroupSelection`, `expandSelectionToTokenGroups`) into the runtime,
so the final gate is green at **3 923** exports (used 2 990, dead 4 — the
allowlisted `plugin-api` exports, export-only 704, test-only **225/225**;
`TEST_ONLY_MAX` stays 225). Final gates: `npm run verify` exit 0
(`verify-20261219T040508.log`, build `4e0839e-mxtwbu2b`, smoke 100/100; unit
830 passed / 2 skipped of 832, 7 210 tests passed / 2 skipped; eslint 0 errors
/ 217 warnings); full visual **760 tests → 756 passed / 4 skipped** (8.8m). `systems:check` passes with the new
modules under the 800-line default (`ops/token-group.ts` 145,
`group-membership.ts` 125, `selection.ts` 379, `model/index.ts` 418,
`validation/parse.ts` 761, `upgrade.ts` 283, `openapi/scene.ts` 774,
`scene-token-group-selection.ts` 140, `scene-draft-upgrade.ts` 193,
`properties-panel.tsx` 793, `scene-toolbar.tsx` 779,
`scene-context-menu-model.ts` 751); `ops/edit.ts` is 1 166/1 176 and
`scene-canvas.tsx` 843/911.

SCENE_ADVANCED quality gates (D83): `deadcode:check` is green at 3 906
exports (used 2 973, dead 4 — the allowlisted `plugin-api` exports,
export-only 704, test-only 225/225). The three new dead exports from the
first D83 pass (`SceneSceneActions` in `use-scene-scene-actions.ts`,
`SceneLayersController` in `use-scene-layers.ts`, `arcStepsForProfile` in
`scene-lod.ts`) were removed, which turned `arcStepsForSweep` into a
test-only seam; `TEST_ONLY_MAX` was raised 178→225 for 48 public-API test
sims of the new modules, and lowering the cap as those sims are wired or
removed is debt. `npm run eol:check` passes on 2 505 tracked files,
`dedupe:check` reports 118 clones / 2 199 lines (threshold 118/2 259),
`knip --include unlisted` exits 0, and `test:layout` passes 705 files with
the parked `visual-ai-review.test.ts` (542) as the only over-400 exception.
The final verify figures are in the SCENE_ADVANCED tracker journal (§11).

Component tests are part of the unit layer, not a separate run: a file opts into
`jsdom` with the pragma `// @vitest-environment jsdom` and uses
`@testing-library/react`; every other file stays in the Node environment. They
live in `tests/unit/sdk-*.test.ts` and `src/games/<id>/tests/unit/sdk-render.test.ts`
(see [Test kit](#test-kit)).

## Commands

```bash
npm test                    # unit + integration tests (Vitest)
npm run test:host           # host unit tests only (~3 min)
npm run test:games          # plugin unit tests only (~1 min)
npm run test:integration    # mail integration tests only (~15 s)
npm run test:changed        # Vitest for files affected by the current diff
npm run test:plugin -- dh1  # unit tests of one plugin (id, fixture name or path)
npm run test:layout         # host test layout: 400-line limit and game placement
npm run systems:check       # system boundaries (imports, cycles) and file budgets
npm run plugins:layout      # plugin folder skeleton and test naming
npm run plugins:conformance # manifest ↔ module contract for every plugin
npm run deadcode:check      # dead exports / files without importers
npm run raw-writes:check    # raw fs writes outside the storage system (allowlist is empty)
npm run deps:check          # unused/undeclared packages and binaries (knip)
npm run assets:check        # dead public assets and CSS classes
npm run data:upgrade -- --dry-run  # offline data check (0.48 → baseline); writes only with --apply
npm run data:upgrade -- --help     # flags, conversions, skipped files and exit codes
npm run docs:check          # docs meta matches the map in docs/README.md (a verify step)
npm run docs:generate       # regenerate docs/meta.json and docs/adr/meta.json from the map
npm run verify              # full pre-deploy gate
npm run test:visual         # Playwright screenshot regression (full)
npm run test:visual:full    # explicit alias for the full visual run
npm run test:visual:fast    # screenshots tagged @fast (~3.5 min warm / ~6 min cold)
npm run test:visual:host    # host screens only (desktop, mobile, tablet)
npm run test:visual:games   # plugin screens only (*-games projects)
npm run test:visual:changed # only specs affected by the current diff
npm run test:visual:prune   # list obsolete PNG baselines
npm run test:visual:update  # rewrite baselines
npm run test:visual:report  # open the HTML report
npm run test:visual:ai      # disabled by default; manual VLM review (see "AI review of screenshots")
npm run test:webkit         # functional engine smoke: WebKit (desktop)
npm run test:firefox        # functional engine smoke: Firefox (desktop)
npm run test:engines        # both engines
npm run test:dev            # dev-proxy hydration + health/version smoke
npm run test:lan            # LAN e2e: login, cookies and tables over http://<lan-ip>:<port> (fresh build)
npm run check:build-id -- <url>  # HTML/dpl/buildId contract of a running server
```

`npm run verify` and `npm run test:visual` can be handed to another machine
with `DCS_REMOTE_CMD` — see
[development.md](development.md#remote-gates). Without it nothing changes.

### Fast paths

The full visual run (~19 min with the build) and the full `npm run verify`
(~11–15 min) are release/pre-PR checks. While iterating:

- unit tests of the touched area — `npm run test:changed`, or one plugin with
  `npm run test:plugin -- dh1`;
- backend/docs only — `npm test` plus `npm run docs:check` and
  `npx vitest run tests/unit/docs-*.test.ts`; `npm run verify -- --skip-build
  --skip-smoke` for the whole static gate without build/smoke;
- data baseline — `npm run data:upgrade -- --dry-run` against the data dir
  (read-only report), or `npx vitest run tests/unit/data-upgrade-*.test.ts
  tests/unit/data-baseline.test.ts tests/unit/preflight.test.ts`; tests always
  use temporary data dirs;
- UI — `npm run test:visual:fast -- --skip-build`, or one plugin with
  `npm run test:visual:plugin -- dh1 --skip-build`, or one project with
  `--project=desktop` / `--project=mobile`;
- before committing UI — `npm run test:visual:changed` (it is conservative:
  unknown UI code falls back to `@fast`, helpers/config to the full run);
- the `--skip-build` flag is valid only while `.next` is newer than the sources.

## Test kit

Shared helpers live in `tests/support/` (96 files; the package index re-exports
only the four below, the rest are imported by subpath such as
`@tests/support/mail-smtp`). The alias `@tests/*` is declared in
`tsconfig.json` and `vitest.config.ts`:

- `data-dir.ts` — `useTempDataDir()`, `removeDir()`, `readJson()`, `userPaths()`,
  `loginIndexPath()`;
- `auth.ts` — `sessionCookie()`, `sessionHeaders()` (uid always comes from a
  signed session);
- `fixtures.ts` — `makeCharacter(systemId, overrides)` builds the sheet through
  the plugin's `createDefaults()` and adds only the service fields; there are no
  per-edition factories;
- `server-storage.ts` — `createUserFolder()`, `userFolderExists()`,
  `saveCharactersToServer()`: file-level fixtures for storage tests (production
  code writes sheets through the API routes, not through these helpers).

The component and data-baseline layers add their own harnesses:

- `setup.ts` — Vitest `setupFiles`: imports `@testing-library/jest-dom/vitest`
  (the DOM matchers; safe in Node because tests without the jsdom pragma never
  call them) and installs the `FileReader` polyfill used by import tests.
- `sdk-dom.ts` — the jsdom + RTL harness for SDK tests: `registryWrapper(handle?)`
  wraps a hook under the real `SheetSaveRegistryProvider`, `createRegistryHandle`
  + `RegistryCapture`/`captureInto` expose the store for direct `saveAll`/
  `discardAll` calls, and `sectionCharacterContext(overrides)` builds the minimal
  `CharacterContext` slice a section reads (`editMode`, `setEditMode`, `readOnly`,
  `hideNotes`, `updateCharacter`). The full `CharacterProvider` pulls auth, the
  network and the router, so section tests use that slice.
- `data-upgrade-fixtures.ts` — temporary workspaces for `data:upgrade`: 0.48
  profiles/sheets/scenes/parties/docs/invites/shares, deterministic
  invite/display keys, `runUpgradeJson` (child process + JSON report) and
  `snapshotTree`; `preflight-fixtures.ts` — minimal data-dir files and a tree
  snapshot for the startup preflight.
- `plugin-generator.ts` — loads `scripts/plugins/generate.mjs` once for tests
  that validate manifests/examples; `cleanupTempDirs` removes temporary dirs.

Game plugins carry their own tests next to the code:

```text
src/games/<id>/tests/
  unit/*.test.ts             # schema, defaults, demo, export, i18n, rules
  visual/*.visual.spec.ts    # plugin screens (tag @plugin:<id>)
  visual/__screenshots__/    # Playwright baselines, next to their spec
  fixtures/visual.ts         # seeded characters (default export)
  fixtures/*.json            # unit data owned by the edition
```

A plugin that generates files from an external catalog keeps a freshness test
next to its other unit tests (`data-pack-freshness.test.ts` in dh2,
`rank-graph-freshness.test.ts` in dh1); without the catalog it is skipped with
a reason, so `npm run verify` stays green in CI.

The edition's fixtures live next to its tests, not in the host:
removing the plugin removes its data too, and the test reads the file by a path
relative to itself, not to the process working directory.

Plugins never import the kit from production files: ESLint
(`no-restricted-imports`) and `scripts/plugins/check-boundaries.mjs` allow
`vitest`, `@playwright/test`, `@tests/*` and `node:fs` only under
`src/games/<id>/tests/**`. Cross-plugin imports are forbidden there too, so a
DH1 test cannot build on DH2's internals. The minimal fixture
(`tests/fixtures/example-plugin`) carries a small `tests/unit/plugin.test.ts`
so `npm run test:plugin -- example` proves the command works end to end.
`plugins:scaffold` and `plugin-template.test.ts` skip the fixture's `tests/`
directory: a real plugin keeps its tests in `src/games/<id>/tests/`.

Host tests may use a live edition as a fixture (D24): a scenario about the API,
storage, export, history or admin pipeline stays in `tests/unit`, with the sheet
built by `makeCharacter(systemId)` from the plugin contract rather than by
hand-written fields. The edition must be removable: a single-edition scenario is
guarded with `it.runIf(hasPlugin(id))`, or it moves into the plugin. The
`GAME_MENTION_ALLOWANCE` ratchet in `scripts/tests/check-test-layout.mjs` counts
the remaining id/name literals in `tests/unit`, `tests/visual` and
`tests/support`; a new entry needs a reason and a real deadline.

## Test layout

Host unit tests are split by domain: `tests/unit/api/`, `auth/`,
`characters/`, `admin/`, `export/`, `games/`, `mail/`, `scene/`, `security/`,
`settings/`; the rest live in the root of `tests/unit/`. `tests/integration/`
is a separate layer (see below) and follows its own rules. A file must stay
within **400 lines**: a 1,500-line `api-routes.test.ts` hides which route broke
and makes review meaningless. `npm run test:layout` (also a step of `npm run verify`)
enforces the limit and fails in both directions:

- a file over 400 lines must be split by domain or listed as an exception with a
  reason and a ceiling in `scripts/tests/check-test-layout.mjs` (a ceiling is a
  ratchet: the file may shrink but not grow; an unused exception is an error).
  At the D83 close there are two exceptions: `plugins-registry.test.ts` (504)
  and the parked `visual-ai-review.test.ts` (542 lines, the VLM screenshot
  review is disabled by owner decision; D83, may only shrink). The D84 draft
  tests were split so no new exception is needed; D85's new test files are all
  under 400 lines (the largest is `data-upgrade-scenes-v11` at 392;
  `scene-stroke-width-panel` is 343); the check
  passes **731** files at the D85 close with the 400-line limit enforced
  everywhere else;
- a test that imports the modules of exactly one game belongs in
  `src/games/<id>/tests/unit/`, not in the host. A test that imports two
  editions (DH1/DH2 parity, shared labels) stays in `tests/unit` — it checks the
  contract between editions, and a plugin may not import another plugin.

`npm run plugins:layout` (also a step of `npm run verify`) checks the folder
skeleton described in [plugin-layout.md](plugin-layout.md): required files,
test names without the plugin-id prefix, the visual config/fixtures pair and a
non-empty icon file when the plugin has one. It is a separate axis from
`test:layout` (host file size)
and from `plugins:conformance` (manifest ↔ module).

## Plugin conformance

`npm run plugins:conformance` runs `tests/unit/plugin-conformance.test.ts`, which
discovers plugins by `src/games/*/plugin.json` — there is no file list in
`package.json`:

- folder ↔ manifest ↔ generated registry agree, and every manifest passes the
  same folder/schema validation as the generator;
- manifest ↔ module: id, gameId, schemaVersion; default and demo pass the
  module's own zod schema; en/ru dictionaries have the same keys;
- declared UI slots exist (runtime field names match manifest slot names);
- out-of-range values are rejected (negative TCK) and portable JSON round-trips;
- the reference fixture is installed into a temporary `src/games/` and goes
  through the same generator, so a folder + manifest is still enough.

The rest of the contract lives in sibling host suites, not in this file:
entry points, `order`/`defaultStatus` and the baseline chain semantics
(`migrations: []` is valid; a non-empty chain starts at `schemaVersion` minus
its step count) — `plugins-registry.test.ts`; the exact slot set —
`plugin-slots.test.ts`; `BulkEditor` — `bulk-editor.test.ts`; a renamed copy of
the fixture under another id — `plugin-template.test.ts`; byte-for-byte drift of
the generated files — `npm run plugins:check`; manifest examples in the docs —
`docs-manifest-examples.test.ts`. The full mapping is in
[`plugin-sdk.md`](plugin-sdk.md#tests-conformance).

The SDK 2.0 surface has its own frozen snapshot:
`tests/unit/plugin-sdk-surface.test.ts` compares the live exports and key
interface members of `plugin-host`, `plugin-api`, `types` and
`plugin-api.constants.mjs`, `PLUGIN_API_VERSION`, and the SHA-256 of
`plugin.schema.json` and `scripts/plugins/boundaries.json` with
`tests/unit/fixtures/plugin-sdk-surface.json`. An intentional public addition
updates the snapshot in the same commit; a removal or rename fails the test
until it is treated as a major change. The counts and hashes are listed in
[`plugin-sdk.md`](plugin-sdk.md#public-surface-snapshot).

Each edition also carries `section-sdk.test.ts` (static section conformance:
no `EditSaveBar`/`useSheetSave`/`showEditButtons`/`onEditingChange`, sections
read `editMode`, Add is gated only by `readOnly`, the sheet saves through the
registry, modal editors are exempt) and `sdk-render.test.ts` (behaviour on
jsdom + RTL). Host-side behaviour of the hooks, provider and exit dialog is
covered by `tests/unit/sdk-*.test.ts`.

Plugin-specific checks (bulk-editor table columns, custom slots) belong in
`src/games/<id>/tests/`; the dedicated host suites for them remain part of
`npm test`.

## Unit tests

- Runner: Vitest. The default environment is Node; a file opts into `jsdom`
  with `// @vitest-environment jsdom` at the top (component tests only), and
  every other file stays in Node. It picks up `tests/**/*.test.ts` (host) and
  `src/games/*/tests/**/*.test.ts` (plugins); Playwright specs are not part of
  this run. `.test.tsx` is not used: component tests use `createElement` or
  plain JSX in `.test.ts` so the layout/config gates do not change.
- They create a temporary data directory (`DCS_DATA_DIR`) per test and remove it
  afterwards; they never read or write the real data directory. `data:upgrade`
  and preflight tests build a 0.48 or baseline workspace through
  `@tests/support/data-upgrade-fixtures` / `preflight-fixtures` and compare a
  tree snapshot before and after; `data/` is never touched.
- `tests/unit/ui-kit.test.ts` is the palette gate: production `src/`
  must not contain Tailwind palette classes, literal `hex`/`rgb()`/`hsl()`
  colours or the strong `text-destructive`. Standalone files (error page,
  mail templates, QR, brand) are allowlisted, and a line can opt out with
  `ui-kit: allow — <reason>`.
- API route handlers are imported and called as ordinary functions with a
  `Request`; no HTTP server is started.
- Covered areas: auth and profile updates, account deletion, recovery, file
  storage/locks/atomic writes, the character schema baseline (current versions
  are accepted, older sheets are refused), **offline `data:upgrade`**
  (dry-run/apply, backup, instance lock, version gates, `.trash`, skips,
  conversions, idempotency) and the **startup preflight** (older/newer/unknown
  files, clean data dir, no side effects), skill characteristics (field +
  old-name suffix), condition kinds including `implant`/`blessing`,
  export/import 5.0 (old 2.0–4.1 envelopes and the old application name are
  rejected with a re-export message) (JSON and Excel), the game registry/module
  contract, game catalog visibility and module-access matrix, translations
  parity and hardcoded-UI checks, unused dictionary keys per edition, OpenAPI
  document and route coverage, admin API and bootstrap, health/version, the
  read-only share registry/API (`shares.json` v1 with its `.bak`, rotation,
  expiry, revocation, cleanup), the character history (diff engine, JSONL store,
  compaction, recording, owner-only API, labels), raw-write detector and empty
  allowlist (`raw-writes-check.test.ts`, `append-text`, `path-ops`,
  `secret-file`, `session-secret`, `shares-backup`, `backup-policy`), and the
  dashboard order (`characterOrder` normalization,
  `PUT /api/characters/order`, "most recently modified first" as the default).
- SDK component and behaviour tests: `sdk-use-section-draft.test.ts`
  (source/syncKey, dirty, flush/reset, `save → false`, debounce/`autoSaveMs`,
  empty Add), `sdk-section-draft-focusout.test.ts` (focusout/blur, suspend/
  resume), `sdk-registry-provider.test.ts` (`saveAll` mount order and
  stop-on-false, `discardAll`, `hasDirty`, throw without a provider),
  `sdk-use-section-save.test.ts` (active, latest callback), `sdk-edit-mode.test.ts`
  (default view, toggle, exit dialog Save/Discard/Stay, `save → false` keeps
  edit open, Escape), `sdk-character-context.test.ts` (default `editMode`,
  guest `readOnly`, dirty → `hasUnsavedChanges`); per-edition render checks in
  `sdk-render.test.ts`.
- `tests/unit/openapi.test.ts` compares the OpenAPI spec with every
  `src/app/api/**/route.ts`; a new endpoint without documentation fails it.
- `tests/unit/docs-api.test.ts` compares the endpoint map in `docs/api.md`
  with the OpenAPI document (methods and paths); a new operation must appear
  in both. The other docs gates are `docs-integrity` (frontmatter/title/description
  match the map, no broken structure), `docs-decisions` (D range and every
  `D<n>` reference resolves), `docs-meta` (meta generator), `docs-links`
  (link rewriting) and `docs-manifest-examples` (manifest examples in
  `plugin-sdk.md`/`game-modules.md` pass the schema and baseline rule).
- `tests/unit/toast-a11y.test.ts` (2) pins the toast close button: jsdom, the
  real `Toaster` inside `LanguageProvider` in EN and RU, a visible toast, the
  `aria-label`/`aria-hidden` check and the real axe `button-name` rule (core
  resolved through the declared `@axe-core/playwright`, so no `package.json`
  entry and `knip --include unlisted` stays clean). Removing the `aria-label`
  makes the test fail (D82).
- `tests/unit/instrumentation-runtime.test.ts` (4) pins the runtime choice of
  `src/instrumentation.ts` (Edge or no `NEXT_RUNTIME` → no Node load; Node.js
  → awaited `registerNode()`), and `tests/unit/instrumentation-node.test.ts`
  (2) pins the startup order and that the daily maintenance tick runs every
  cleanup. Together they protect the Node-only instrumentation split (D82; see
  [development.md](development.md) and [deployment.md](deployment.md)).
- Tests of one edition live in `src/games/<id>/tests/unit/` (for example
  `fields`, `psy`, `rules`) and are found by the same `npm test`. Tests that
  import two editions at once (DH parity, shared labels, schema versions) stay
  in `tests/unit`: a plugin test may not import another plugin.

### Scripts and launchers

Three host suites exercise the operations side of the repository, because a
broken shell helper or launcher is otherwise found only on a deploy:

- `tests/unit/scripts-lib.test.ts` runs `scripts/lib/*.sh` for real. It starts a
  temporary HTTP server in a child process, spawns an already dead process, and
  re-executes a fixture through `guard_self_copy`, so a broken port wait,
  process kill, temp-copy cleanup or recursion guard fails the suite instead of
  a stand. The `self-copy` case is the deploy-catalog regression: a script that
  updates the checkout it lives in must continue from a temporary copy.
- `tests/unit/scripts-launchers.test.ts` executes `scripts/dcs-dev.mjs`
  (`--help`, argument validation, and `status`/`logs`/`stop` with `-p`), checks
  that `dcs-dev.sh`/`dcs-prod.sh` honour `--dir`, and pins the Windows launcher:
  `scripts/dcs-dev.bat` is exactly one LF line that passes `%*` to
  `%~dp0dcs-dev.mjs`. `cmd.exe` misparses a multi-line LF batch file, so the
  one-line shape is a contract, not a style choice.
- `tests/unit/scripts-trash-party.test.ts` runs `scripts/trash.mjs
  restore-party`/`list-parties` against a temporary data directory: a valid
  copy returns to `parties/<id>` without `meta.json`, a live table is never
  overwritten, an unsafe `partyId` in `meta.json` is ignored in favour of the
  directory name, and a copy with no safe id is refused.

Bash-dependent suites are skipped with an explicit reason when bash is absent;
Node-only checks still run.

### Writing a unit test

- Name the file `tests/unit/<topic>.test.ts` or, for an edition-specific
  scenario, `src/games/<id>/tests/unit/<topic>.test.ts`. Anything that writes
  to disk creates a temporary data directory in `beforeEach`
  (`useTempDataDir()`) and removes it in `afterEach` (`removeDir(dataDir)`).
  The real `./data` is never touched. Import the helpers from `@tests/support`,
  not from a neighbouring file: copies drift.
- Assert behaviour, not internals: statuses, bodies and the files on disk. If a
  module persists data, read the file back — that is how the "200 but nothing was
  saved" class of bugs is caught.
- For expected errors, stub `console.error` (`vi.spyOn(console, 'error')`) and
  restore it, otherwise the output is noise.
- Wait for background work explicitly (`await queue.idle()` for the save queue).
  The queue accepts `setTimeoutFn`/`clearTimeoutFn`, so fake timers are not
  needed.
- `describe`/`it` names are Russian imperatives with the expected result
  ("отбрасывает запоздавшую запись"). Usernames are unique per file
  (`api-user`, `gm-dnd`), never real data.

Component tests (jsdom + Testing Library):

- Put `// @vitest-environment jsdom` on the first line of the file; do not
  change the default environment. The dev dependencies are `jsdom`,
  `@testing-library/react`, `@testing-library/dom` and
  `@testing-library/jest-dom`; they are test-only and never enter the runtime
  bundle.
- Matchers such as `toBeInTheDocument` come from
  `@testing-library/jest-dom/vitest`, imported once in `tests/support/setup.ts`.
  Cleanup is explicit: `afterEach(() => { cleanup(); vi.useRealTimers(); })`.
- Use fake timers only for the autosave pause:
  `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })` — Radix and
  dnd-kit need real RAF/Date; advance the pause with
  `act(() => vi.advanceTimersByTime(700))`.
- Mount hooks under the real registry with `registryWrapper()` from
  `@tests/support/sdk-dom`; mount a section under `CharacterContext.Provider`,
  `SheetSaveRegistryProvider` and `LanguageProvider` with
  `sectionCharacterContext()`, as `src/games/<id>/tests/unit/sdk-render.test.ts`
  does. Do not mount the full `CharacterProvider` just for a section: it pulls
  auth, the network and the router.
- `createElement` (or plain JSX in `.test.ts`) keeps the file a `.test.ts`; the
  layout/config gates do not need a `.test.tsx` exception.
- UI that only a browser can judge (layout, widths, screenshots, overflow)
  stays in the visual specs below; jsdom checks state and event behaviour.

`testTimeout` is 40 s and `hookTimeout` is 20 s: `plugin-slots.test.ts`
dynamically imports every game sheet, and on a loaded machine those imports
alone exceed 20 s (observed at ~10 s standalone and >20 s in the full suite).
Do not run heavy jobs (another full suite, a build) in parallel with
`npm test`. Measured run times are in
[development.md](development.md#how-long-checks-take).

### Common failures

| Symptom | Cause / fix |
| --- | --- |
| `DCS_DATA_DIR` leaks between tests; a sheet is visible to another account | Missing `useTempDataDir()` in `beforeEach` / `removeDir(dataDir)` in `afterEach` |
| `FileReader is not defined` | The file is outside the Vitest include, or `setupFiles` lost `tests/support/setup.ts` |
| `document is not defined` / `window is not defined` | The component test lacks `// @vitest-environment jsdom` on its first line |
| `toBeInTheDocument` is not a function / unknown matcher in types | `tests/support/setup.ts` lost `@testing-library/jest-dom/vitest`; do not import it twice in a test |
| A jsdom test sees the previous test's DOM or a stale timer | Add explicit `cleanup()` in `afterEach` and restore real timers; fake only `setTimeout`/`clearTimeout` |
| `data:upgrade`/preflight test reads the real `data/` or sees a live lock | Build the workspace with `data-upgrade-fixtures`/`preflight-fixtures`; never point `--data-dir` at `./data` |
| `console.error` noise from expected errors | Stub it with `vi.spyOn(console, 'error')` and restore it |
| `visual-naming` reports a missing section or baseline | Add the screenshot with the right name (see Visual regression) or extend `src/games/<id>/tests/visual.json` (`requiredLangs`/`requiredSections`) |
| `docs:check` reports drift | `docs/meta.json`/`docs/adr/meta.json` disagree with the map in `docs/README.md`; edit the map, then `npm run docs:generate`. Frontmatter `title`/`description` must match the map entry |
| Passes locally, times out elsewhere | Raise `testTimeout`/`hookTimeout` in `vitest.config.ts`, or lighten the test |
| A coverage report is wanted | `@vitest/coverage-v8` is not installed: `npm i -D @vitest/coverage-v8`, then `npx vitest run --coverage` |

### Party tests

The server foundation and the P3 archive lifecycle of game tables are covered
by host suites; they do not open a browser and do not need a real edition (the
fixtures take the first installed plugin, `PARTY_TEST_SYSTEM`):

| File | Covers |
| --- | --- |
| `tests/unit/parties-record.test.ts` | ids and path safety, `PartyRecordV1` normalization, validation |
| `tests/unit/parties-store.test.ts` | create/read, `.bak`, broken file and quarantine, newer version, cache, concurrent writes, limits |
| `tests/unit/parties-access.test.ts` | membership/role matrix, grant lookup, NPC visibility |
| `tests/unit/parties-grants.test.ts` | full grant replacement, active character, If-Match conflicts, foreign sheet, edition mismatch |
| `tests/unit/parties-multitable.test.ts` | 10/11 active grants, revoke and promotion, `{locked:true}` without deadlock |
| `tests/unit/parties-invite.test.ts` | code normalization, HMAC at rest, expiry (alive up to the last millisecond, dead exactly at `expiresAt`), maxUses, idempotent join |
| `tests/unit/api/parties.test.ts` | create/list/detail/patch/delete, owner-only trash |
| `tests/unit/api/party-invite.test.ts` | issue/status/revoke, rotation invalidating the previous code, `429` on the 21st issue per minute, validation |
| `tests/unit/api/party-grants.test.ts` | route-level 428/409/403 and `*` |
| `tests/unit/api/party-roster.test.ts` | roster visibility, read-only sheet, `summary_only`, blocked owner |
| `tests/unit/api/party-docs.test.ts` | GM notes, shared visibility, `gmNotes` removed for players |
| `tests/unit/api/party-docs-limits.test.ts` | 100-document and 2 MiB quotas, 8 MiB body, archived party |
| `tests/unit/api/party-idor-read.test.ts` | read matrix owner/member/stranger/no session across the card, roster, notes, handouts, journal, invite status and the sheet; cross-party `partyId`/`memberId`/`characterId` answer `404`; the party list carries only memberships; malformed ids answer `400`; no uid in any `2xx` |
| `tests/unit/api/party-idor-write.test.ts` | write matrix for `PATCH`, grants, notes/handouts/journal, invite, archive/restore and delete; a foreign `docId`/`sessionId` is not found inside the caller's party; the archived table is read-only |
| `tests/unit/api/character-parties.test.ts` | owner-only `GET /api/characters/{id}/parties`, multi-table counts |
| `tests/unit/api/party-join.test.ts` | `GET /join?code=` preview is non-mutating (no `uses` growth, no membership), `POST /join` idempotency and rate limit, `alreadyMember` |
| `tests/unit/api/party-archive.test.ts` | owner-only archive/restore, `?archived=1` list split, `409 party_already_archived`/`party_not_archived`, `archivedBy` absent from every response, delete still moves to `.trash/parties` |
| `tests/unit/api/party-archive-readonly.test.ts` | archived read-only matrix: `PATCH`, invite, grants, notes/handouts and journal writes answer `403 party_archived`; card, archive list, roster and the sheet through a grant stay readable for both roles; the owner still deletes to trash |
| `tests/unit/api/party-archive-invite.test.ts` | an archived party cannot issue or revoke an invite (`403 party_archived`); the status read stays allowed and never returns the code |
| `tests/unit/parties-scenes.test.ts`, `parties-scenes-texture.test.ts`, `parties-scenes-versions.test.ts`, `parties-scenes-lifecycle.test.ts`, `parties-scenes-order.test.ts`, `parties-scenes-portals.test.ts` | scene schema v11 (`matrix`, world bounds, `texture: off|soft|strong`, flat token groups, `width` 0.1–2 on every shape; create default `off`, explicit/invalid values, PATCH/edit summary/reload, location scenes, lazy v10/v9/v8→v11 read, a v10 record with `width` on a new shape, a v9 record with `token.groupId` and a v8 record with `texture`/`token.groupId` quarantined, a record without `texture` quarantined, v12+ untouched), ids/paths, create/update/delete under the party lock, reorder, active scene, quarantined files, limits, portals (PATCH validation, cross-file fail-closed, cleanup and compensation) |
| `tests/unit/scene/curve-*.test.ts`, `scene-v7-*.test.ts`, `scene-v6-validation.test.ts`, `scene-v5-validation.test.ts`, `scene-path-*.test.ts`, `scene-curve-*.test.ts`, `scene-group.test.ts`, `scene-knife*.test.ts`, `scene-boolean-*curves*.test.ts`, `diorama-path.test.ts`, `diorama-curves.test.ts` | L/A/C core and its corpus (analytic intersections, splits, boolean, half-plane split, loop assembly, fuzz/oracle), strict v7 `arc`/`path` validation and v6/v5 migration, v7 sampling/SVG/hit, group ops, Split/Window for walls and fills, temporary curve booleans and diorama curve paths |
| `tests/unit/scene/scene-v9-validation.test.ts`, `scene-v9-migration.test.ts`, `scene-v8-validation.test.ts`, `scene-v8-migration.test.ts`, `scene-transform-matrix.test.ts`, `scene-affine-geometry.test.ts`, `scene-affine-world-bounds.test.ts` | strict v10 `texture` (required, `off|soft|strong`, unknown → 400 `invalid_payload`, PATCH, `v: 9`/`v: 8`/`v: 7` → 400) and token `groupId` rules, plus strict v8 `matrix` validation (6 finite numbers, `|det| ≥ 1e-6`, σ 0.01–100, `|e|,|f| ≤ 10000`, rounding to 1e-6, identity omitted, reflection accepted, world canvas bounds ±1e-4, `lenientGeometry` not relaxing matrix/world); lazy v9→v10 identity (v9 `token.groupId` → null, matrix/world/rev/dates preserved), v8→v10 (matrix/world kept, `texture:'off'`, `texture`/`token.groupId` in v8 → null), v7/v6/v5 → v10, `matrix`/`texture`/`token.groupId` rejection in old records, SVD/decomposition identities, world geometry (strict arcs, path A/C, bounds/hit/translate) |
| `tests/unit/scene/scene-affine-render*.test.ts`, `scene-affine-diorama*.test.ts` | transformed flat/skew rendering (world paths, `A`/`C` preserved, unscaled width/dash, rotated/scaled labels, zone labels), diorama world contours/extrusion, label billboards and transformed wall faces for D68/D69 occlusion |
| `tests/unit/scene/scene-transform-ops*.test.ts`, `scene-transform-panel.test.ts`, `scene-editor-controller-transform.test.ts`, `scene-editor-canvas-transform*.test.ts`, `scene-edit-transform.test.ts` | transform ops (rotate/resize/skew/numeric/reset, full groups, local vs world axes, Shift 15°, matrix limits and world bounds), panel fields/errors/read-only, one undo and save/draft with `matrix`, handles/oriented frame/full-group-only rule, gestures and Escape, context-menu reset, matrix-aware move/duplicate |
| `tests/unit/scene/scene-affine-csg*.test.ts`, `scene-affine-knife*.test.ts`, `scene-affine-csg-corpus.test.ts`, `scene-affine-knife-corpus.test.ts`, `scene-affine-editor-ops.test.ts`, `scene-affine-csg-perf.test.ts`, `scene-affine-knife-measure.test.ts` | CSG and knife on transformed operands: world regions/operands, result with identity matrix, strict arcs (`path A` canonical `rx ≥ ry`/rotation `[0,180)`), the reflected closed-arc contour fix, Window 1/2/3 with exact `booleanCurved` including `C`, errors/undo/PATCH, the independent affine oracle/corpus and 2–10-operand measurements |
| `tests/unit/scene/surface-texture.test.ts` (18), `scene-svg-texture.test.ts` (13, 398/400), `diorama-texture.test.ts` (8), `surface-texture-perf.test.ts` (2), `scene-panel-texture.test.ts` (3) | D76 surface textures: `off` builds no patterns; Soft/Strong produce the full surface set and differ in density; tiles are cell-anchored (2×2 floor, 3.5×1.8 water, 0.8×0.8 hazard, 1×1.1 decor, wall hatch, 1×1 iso top, 0.8×0.4 skewed sides); colours derive from `SCENE_PALETTE`; ids are unique per instance; flat/skew closed shapes, closed walls (hatch), open walls and `door` (no pattern), closed/open `arc` and `path` layers, mixed wall paths, matrix shapes (pattern in world coordinates, `d` unchanged), skew wrapper; diorama base/ground/faces with `patternTransform`, D68/D69 and labels unchanged; `off` equals v8 markup plus `data-texture`; deterministic repeat render; the 300-primitive perf budget (median <500 ms) and no shape duplication; the Scene properties Select (Off/Soft/Strong, hint, read-only, location-locked background while the Select stays enabled) |
| `tests/unit/scene/scene-texture-fixture.test.ts` (6), `scene-texture-geometry.test.ts` (6) | the `Texture showcase` fixture (`tests/support/scene-texture.ts`): strict v9 and limits, PATCH `off`/`soft`/`strong` preserving tokens/initiative/portal, the neighbouring scene, matrix shapes and the full group, tokens/hidden/manual HP and expectation consistency; all roles and geometry kinds, polygon and path holes, closed/open walls, arcs, door and dashed fissure, 0.5 grid and the 48×32 location with its portal |
| `tests/unit/data-upgrade-scenes-v8.test.ts`, `data-upgrade-scenes-v9.test.ts`, `tests/unit/transfer-portable-v56.test.ts`, `tests/unit/api/import-scenes-v6.test.ts` | chain targets v11: 8→11 (`texture:'off'`, `rev+1`, `.bak`, matrix/world kept, v8 with `texture` or `token.groupId` refused), 9→11 identity (v9 with `token.groupId` refused, `texture`/matrix/world kept, `rev+1`/`.bak`), 10→11 identity (v10 with `width` on a new shape refused), v11 no-op (texture/matrix/world/portals/groups/width, v12+ untouched, idempotence); portable 5.6 and 5.0–5.6 compatibility (5.6→v11+`off`, matrix-aware import, off-grid under an active matrix → `scene_restore_failed`); the v11 contract suites (`data-upgrade-scenes-v11`, `data-upgrade-scenes-v10`, `transfer-portable-v59`, `import-scenes-v59`, `openapi-scene-v11*`) are in the D85 row below |
| `tests/unit/scene/scene-boolean*.test.ts`, `scene-csg-*.test.ts`, `scene-boolean-feedback.test.ts` | exact Merge/Subtract (D74b): strict `polygon`/`ellipse`/`arc`/`path` results with holes/parts, cubic merge, N operands, canonical loop start (including split closed cubic loops), limits and reason codes; UI reason-toast mapping, preview crop and memoization; analytic corpus with S0 oracle, Paper.js cross-check (`scene-csg-oracle*`: `paper` 0.17.0 is a devDependency used only in `tests/support/csg-oracle.ts`, never shipped; `THIRD-PARTY-NOTICES.md` lists it as development), the §5.5 degeneration matrix (`scene-csg-degenerate`), deterministic fuzz (`scene-csg-fuzz-extended`, seed `0x51cec4a4`, 48 cases + oracle subset) and 2/5/10-shape measurements (`scene-csg-perf`; C1–C4) |
| `tests/unit/scene/scene-editor-canvas-{curve,knife,groups}.test.ts`, `scene-editor-controller-groups.test.ts`, `scene-context-menu-groups.test.ts` | Curve anchors/close toggle, knife targeting/splitting, group click/double/Ctrl, grouping shortcuts/menu and selection pruning (the transform overlay adds reset for a single shape with a matrix) |
| `tests/unit/parties/location-canvas-custom.test.ts`, `location-canvas-field.test.ts`, `location-dialog-canvas.test.ts` | Custom location canvas 8–150 per side, presets sync, legacy >150 preserved/reducible, invalid/overflow guards (D71) |
| `tests/unit/parties/location-viewer.test.ts`, `location-card.test.ts` | Location viewer open/close/focus, scene viewer on top, overlay scrim/zoom, card image vs overview button (D71); D81: the viewer header's single `Live: name`/`Not live` indicator and the card without a status badge |
| `tests/visual/locations-library.spec.ts`, `location-viewer.spec.ts`, `location-viewer.tablet.spec.ts` | Custom canvas creation/edit dialog and screenshot; location viewer desktop/mobile/tablet (zoom, pan, portals, scene-on-top, Esc, overview, fit); D81: one header Live indicator, active tile ring/`aria-current` without a text badge, re-shot baselines (see the SCENE_TV journal) |
| `tests/unit/parties/layout-resize-fit.test.ts`, `parties-scenes-resize-fit.test.ts` | Scene-resize auto-fit: canvas growth, neighbour push, limit relocation, `resize_no_space`, service integration (D72) |
| `tests/unit/parties/location-map-{portal-drag,interactions,pan}.test.ts`, `scene-library-url.test.ts` | Portal marker drag coordinates/snap, viewer pan vs click, Scenes-tab URL restore/write (D72); `sceneView`, `locationView` without a location, preserved `tab`/`scene`/hash and invalid ids (D79) |
| `tests/unit/parties/scene-library-history.test.ts` (12), `tests/visual/scene-history.spec.ts` (3: desktop 2 + phone 1), `scene-history-helpers.ts` | Scenes-tab history and scroll (D79): `dcsScenes` marker with foreign/Next fields kept, push/replace, depth/base, overlay close plans (`history.back()` vs `replaceState`), editor-from-viewer return, scroll key/resolution, `repairSceneLibraryHistory`; browser: chapter → overview → location view → scene view, Back/Forward, scroll restore, F5, deep links (`locationView`/`sceneView`), `?tab=scenes&scene=…` opens the editor and clears `scene`, `tab`/hash preserved, axe/overflow/i18n/console checks — no new PNGs |
| `tests/visual/scene-resize.spec.ts` + `.tablet.spec.ts` (2), `scene-knife.spec.ts` + `.tablet.spec.ts` (2), `scene-resize-helpers.ts` (447), `scene-knife-helpers.ts` (657), `tests/support/scene-resize.ts` (103), `scene-knife.ts` (332), `editor-helpers.ts` additions | D77 resize and knife end to end: 130×130 location with A 4×4 at (126,0) and B 4×4 at (126,4) → edit A to 24×8 → Save → PATCH auto-fit grows the canvas to 150×130 and moves B to (122,4); list/overview refresh without F5; F5 keeps it; tablet through the slide-over. Knife: Split y=7 through the round wall and the filled circle → 4 `arc` (2 open wall, 2 closed fill), labels/roles/opacity/group kept, no `polygon`/`path`; Window 2 cells through the round wall → C-arc, through a straight wall → 2 open polylines; miss → `knifeNothing` toast, scene unchanged; Save → F5 strict; axe/i18n/overflow on desktop; 3 new desktop baselines |
| `tests/visual/scene-library-persist.spec.ts`, `locations-overview.spec.ts` | Reload keeps chapter/overview/viewer; portal drag in overview and portals in viewer; D81: the «Scenes in location» section pill, active-tile ring/`aria-current`, hidden «Show» for the active scene and the re-shot overview baselines (see the SCENE_TV journal); D82: the auto-layout and X/Y-then-drag races are gone (saved placements polled with `expect.poll`, tile position awaited via its `aria-label`), the door-links dialog baseline is re-shot for the reworded `scenes.doorLinksDesc` and no new PNG is added |
| `tests/unit/parties/layout-door-links.test.ts` (13), `layout-door-links-shapes.test.ts` (6), `layout-door-links-complete.test.ts` (6), `location-door-links-ui.test.ts` (5), `location-door-links-complete-ui.test.ts` (2), `tests/visual/scene-door-links.spec.ts` + `.tablet.spec.ts` (3), `scene-door-links-helpers.ts` (357), `tests/support/scene-door-links.ts` (95), `door-links-fixtures.ts` (97), `door-links-ui-harness.ts` (210) | Adjacent door links (D78/D82): touching/1-cell gap, non-neighbours, doors on the shared side (±1 cell, any shape, matrix-aware), nearest pair and tie-break, one mutual pair per scene pair, existing portal in either direction, limit 20 with planned pairs, deterministic/idempotent/immutable plan; D82 completion: exactly one unlabelled forward portal at the planned door point → `mode: 'complete'` adds only the reverse side, a labelled manual/different anchor/edge/target/reverse/2+ portal stays `already-linked`, completion limit only in the target scene, repeat = `already-linked`; UI fresh-record load → dialog pairs/skips (completion row `data-mode="complete"` + `door-link-complete` badge) → sequential `saveScenePortals`, no forward PATCH for `complete`, `doorLinksDone` + `doorLinksDoneComplete`/`doorLinksPartial` toasts, partial failure + retry, busy/disabled; browser: mutual portals, manual portal kept, `already-linked` skip, repeat = nothing, arrows/labels, F5, axe, mobile read-only — one new dialog baseline and three re-shot overview baselines (D78); the D82 dialog wording re-shoots `locations-overview-door-links-dialog-desktop-en.png` in `locations-overview.spec.ts` |
| `tests/unit/api/party-if-match-lists.test.ts` (4), `tests/unit/parties-scenes-single-read.test.ts` (2) | C-14b: `If-Match` lists (`"1", "2"`/`"2", "1"`) accepted for notes/shared/journal/scene/chapters when the current revision is in the list, mismatch `409 rev_mismatch`, unquoted list `400 invalid_if_match`, `*`/missing unchanged; C-14c: `listPartyScenes` reads the party exactly once and keeps fresh `activeSceneId`/`scenesRev` |
| `tests/unit/scene/scene-knife-walls.test.ts`, `scene-knife-window.test.ts`, `scene-knife-ellipse.test.ts` | Wall-aware knife: open arcs/polylines, smooth ellipse halves, Window openings, targeting (D73) |
| `tests/unit/scene/scene-editor-canvas-knife*.test.ts`, `scene-toolbar*.test.ts`, `scene-editor-canvas-pan.test.ts`, `scene-viewer-pan.test.ts` | Knife modes UI/apply, hand zoom presets, `vertexHint`/`arcHint` in `InfoTip` (`scene-vertex-hint`; single polygon/arc only, rect/none — no tip), read-only scene-viewer pan; `tests/visual/scene-viewer-pan.spec.ts` |
| `tests/unit/parties-scenes-migration.test.ts` | runtime scene versions: v1–v4 files are quarantined and not opened through `getPartyScene`; v5 (with and without portals), v6 (`path` anchors → C contours) and v7 are upgraded to v11 on read without rewriting the file; v8 is read lazily to v11 (`texture:'off'`, `matrix`/world kept); v9 is read lazily to v11 (identity chain, `token.groupId` rejected); v10 is read lazily to v11 (`width` on a new shape rejected); a newer schema (v12) is left untouched |
| `tests/unit/scene-edit*.test.ts`, `scene-boolean.test.ts` | editor operations: move/resize/rotate, labels, tokens, initiative, line widths/dashes, one-shot polygon booleans |
| `tests/unit/scene/scene-hit-test-holes.test.ts` (5, 89) | C-14d polygon hit-testing: click on a hole edge/vertex within tolerance selects the polygon, deep inside a hole passes through, outer edge and no-hole regression, `primitiveAtPoint`; `path`/CSG evenodd unchanged |
| `tests/unit/scene-context-menu*.test.ts`, `scene-audit-fixes.test.ts` | context menu (empty canvas, common/element actions, submenus, focus/Escape/keyboard), ellipse 1×1, duplicate at grid edge, token opacity clamp |
| `tests/unit/scene-save-body.test.ts`, `scene-remove-token-initiative.test.ts` | `If-Match` helpers, saved revision reconciliation; removing a token clears its initiative row/current turn so the next PATCH stays valid |
| `tests/unit/scene/scene-draft-storage.test.ts` (7), `scene-draft-restore.test.ts` (28), `scene-draft-upgrade.test.ts` (45), `scene-editor-controller-drafts.test.ts` (18); `tests/support/{scene-draft-fixtures,scene-draft-editor}.ts` | D77/D84/D85 drafts (98 tests; the old single file was split for the 400-line test-layout limit): raw JSON read (`ok`/`empty`/`corrupt`), v5–v10 → v11 restore with `upgradedFrom` (`upgradeSceneV5..V10`; v10→v11 identity, v10 with `width` on a new shape corrupt, v9 with `token.groupId` corrupt, strict v11, future v12+), `memberId`, refusals (`outdated`/`future`/`unsupported`/`corrupt`), toast mapping; controller: restore with server `id/rev/updatedAt`, `dirty`, no PATCH/no PATCH on reset, delete clears the draft |
| `tests/unit/scene/scene-editor-controller-active.test.ts` (9, 279), `scene-editor-controller-save.test.ts` (7, 399), `scene-editor-save-hook.test.ts` (9, 284), `scene-canvas-gestures.test.ts` (6, 213), `scene-editor-controller-shortcuts.test.ts` (11, 340), `scene-viewer.test.ts` (12, 263) | D80 editor debts: E-14 desired-state active switch (deferred A→B→C, coalescing, `scenesRev` from the current response, rollback to confirmed, stale error ignored, unmount); E-15 fake-timer 12 s deadline (editor open, toast, draft, PATCH not cancelled/duplicated, late success); E-16 Space only on canvas/body and Escape priorities (panel → hand → editor); R-17 new `onClose` reference does not restart focus/trap, Esc calls the latest callback; D81 auto-fit frame in `SceneViewer` (`data-fit="content"`, frame aspect from the frame, grid fallback) |
| `tests/unit/scene/fit-view.test.ts` (18, 381), `fit-view-examples.test.ts` (11, 244), `diorama-fit-view.test.ts` (12, 327), `use-fit-view.test.ts` (6, 289), `scene-svg-fit.test.ts` (12, 391) | D81 auto-fit: 1-cell margin + 6 px safety pad, 4:3 from the content centre, 6×6-cell minimum, empty/invalid fallback, content bounds of shapes/labels/tokens (matrix, `width` stroke, hidden tokens), pixel examples (flat sparse 2.89× / Arena 0.95× / Occlusion 0.84× / Texture 0.86×; diorama variant A 3.33× / 1.41× / 0.94× / 1.07×), actual diorama projection and hidden-token exclusion, hybrid (`tokens expand, never shrink`, reset by scene id + static bounds, `rev` does not reset, empty → none), `SceneSvg`/`DioramaSvg` `fit`/`fitAspect` (default byte-identical, `data-fit`, labels inside the frame, skew label frame, `ScenePreview`/`SceneViewer` forwarding) |
| `tests/unit/parties/scenes-on-air.test.ts` (5, 212), `location-on-air.test.ts` (5, 185), `tests/unit/scene/gm-run-scenes-on-air.test.ts` (2, 82) | D81 unified Live status: library counter row `Live: name · N / 200` / `Not live` without a duplicate pill, scene card activation (`aria-pressed`, `Show live`/`Live`, no «On screen» text), hidden activate button for players; overview/location viewer/GM-RUN single indicator, active tile ring + `aria-current`, active row/panel highlight, hidden «Show» on the active scene, GM-RUN lists: live scene by a green dot, open scene by highlight + `aria-current` (no text); GM-RUN's header has no `Live: name`/`Not live` scene badge — only the TV link-status pill (`gm-run-tv-status`) — and «Show live» lives in the Initiative panel |
| `tests/unit/scene/gm-run-header-occlusion.test.ts` (4, 117) | GM-RUN header: occlusion toggle modes, TV-view selector, phone read-only, and the status rule: no duplicate `Live: name` / `Not live` chip and no header «Show live» — the only indicator is `gm-run-tv-status` (`data-state="checking"`) |
| `tests/unit/info-tip.test.ts` (4, 108), `theme-contrast.test.ts` (10, 199), `connect-view.test.ts` (5, 264) | `InfoTip` (native button with `aria-label`/`aria-haspopup="dialog"`, popover `role="dialog"` with the same name, click/Esc with focus return/outside click, `data-info-tip-content` pause marker, no text in the DOM before opening); the contrast matrix incl. `primary-soft-foreground/card` (9.38/9.94/9.54 in light/dark/warm) and `primary-soft/primary-soft-foreground`; Connect links use `text-primary-soft-foreground` on the card (the old `text-primary` was 2.78:1 in dark) |
| `tests/unit/scene/diorama-projection.test.ts`, `diorama-objects.test.ts`, `diorama-svg.test.ts`, `skew-view.test.ts` | isometric projection/bounds/grid/labels; wall prisms+cubes, standee geometry, depth sort with id tie-break; explicit HP arc (start/top, length, full circle), visible track, turn ring, `DioramaSvg` floor/walls/tokens/rings/labels, hidden-token allowlist, top-layer labels, SVG snapshot; skew matrix/viewBox and skewed `SceneSvg` |
| `tests/unit/scene/render-model-vitals.test.ts` (15, 256), `scene-member-vitals.test.ts` (8, 143), `scene-preview-vitals.test.ts` (6, 220), `gm-run-token-panel-vitals.test.ts` (6, 197), `gm-run-readonly-vitals.test.ts` (1, 229), `scene-run-canvas.test.ts` (398) | R-10 live sheet HP: `hpFromSummaryVitals` by `healthVitalId`, `sceneMemberVitalsFromRoster`/`runTokenHp`, `toRenderModelFromRecord` third argument (linked `showHp` token gets sheet HP, manual fallback, unlinked manual, hidden unchanged, no provider = old behaviour), GM preview jsdom with a real `SceneSvg`, GM-RUN token panel/read-only list/run canvas, TV/player allowlist adapter untouched |
| `tests/unit/scene/diorama-wall-style.test.ts` (5, 260), `diorama-walls.test.ts` (7, 404), `diorama-wall-dash-render.test.ts` (3, 296), `scene-walls-fixture.test.ts` (4, 218), `tests/support/scene-wall-style.ts` (117), `scene-walls.ts` (262), `tests/visual/scene-walls.spec.ts` (2, 239), `scene-walls-helpers.ts` (168) | R-11 walls: `wallWidthCells` (polyline/open `arc`/`path` width, 0.24 for rect/ellipse/polygon/closed arc), `wallDashArray` (`dashSpacing` only with `dash:true`), diorama prism thickness and dashed visible edges (top + vertical, deduplicated, canonical, cutaway/ghost/aura, soft textures, CSG), default markup byte-identical without `dash`; curved-wall joins: ellipse/arc smooth vertices get miter wedges (`join:`), sharp corners and straight walls keep `cube:` (ellipse 1.2 → 40 joins, closed arc → 20 joins + 2 cubes, straight path from `L` → cubes only); `Wall styles` fixture 24×16 (solid 0.24/0.45/0.8, dashed 0.24/0.45/0.7, closed rect/path wall, two tokens) and the TV diorama/flat + editor scenario with 4 new desktop baselines |
| `tests/unit/scene/scene-label-contrast.test.ts` (11, 254), `scene-token-label-size.test.ts` (7, 151), `diorama-curved-wall-joins.test.ts` (10, 275), `scene-label-token-obstacles.test.ts` (14, 304), `scene-token-rings.test.ts` (13, 396); `tests/support/scene-token-rings.ts`, `tests/visual/token-rings-helpers.ts` | VISUAL-FIX display/scene: paper zone/marker labels — WCAG contrast with label opacity (zone 6.48/4.71, marker 7.51/5.32 at 0.85; old fills on paper 1.95/1.69), `tokenLabelHalo` halo + dark leaders in flat/diorama markup, dark stone unchanged; D18 token labels — default 0.26 cell, `tvTokenLabels` 0.32 cell flat, `skewLabelScale` compensation (≥12 px at 1920), `skewLabelScale` frame maths; curved wall joins — outer offset q ≤ 1.02 (old cubes 1.11), join/cube counts, 0.24 prism width, straight walls keep `cube:`; UI-14 token obstacles — zone/marker/wall labels avoid token boxes on showcase flat/skew/diorama, minimal up→down→right→left shift with clearance 4, token labels ignore obstacles, `expectPaperLabelsReadable` also checks label×token overlap; UI-15 rings — turn ring inside the base (flat r 12.8/sw 2.4, diorama rx 21.56/ry 12.45/sw 2.4), HP outside (flat r 20.8/sw 5.6, diorama rx 29.39/ry 16.97/sw 4.8), gaps 4 / 4.23×0.9, low/mid/high HP colours, ghosts, hidden+active, old crossing geometry fails |
| `tests/unit/scene/curve-sampling.test.ts` (164), `scene-lod-silhouette.test.ts` (334), `scene-lod-budget.test.ts` (182), `label-layout.test.ts` (256), `scene-label-fixtures.test.ts` (211), `scene-label-dense.test.ts` (154); `tests/support/scene-lod-probe.ts` (180), `scene-lod-stress.ts` (174), `scene-label-fixtures.ts` (279), `scene-label-probe.ts` (229) | D83 LOD and R-14 labels: sagitta formula and 0.35 px tolerance, FLAT/HIT/DIORAMA/KNIFE_TARGET profiles, caps (ellipse 8–128, wall 8–96, arc 2–512, cubic 1–256), multiples of 4, the 4096-step wall budget (`wallEllipseStepCap`), hit tolerance 0.00875 cells, determinism, data `arc`/`path`/`matrix` unchanged, silhouette ≤0.35 px, node/time budgets (arena not worse, stress −50.6% nodes / −50.6% bytes); wrap by words/hyphens, 2/3-line limits, diorama shrink 0.85 steps to `max(9 px, 0.6×)`, flat never shrinks, «…» truncation with `fullText`/`aria-label`/`<title>`, priorities, vertical shifts (up to 64) + horizontal/diagonal 2D rings (8), leaders, `unplaced`, `data-label-*`, 80-character names on 4×4/4×6, long zones and a dense 16×12 scene, matrix labels un-wrapped, frame from the wrapped box |
| `tests/unit/scene/vertex-edit-polygon.test.ts` (396), `vertex-edit-path.test.ts` (364), `vertex-edit-path-add.test.ts` (232), `vertex-edit-path-delete.test.ts` (257), `vertex-edit-arc.test.ts` (201), `vertex-edit-arc-angles.test.ts` (310), `vertex-edit-hittest.test.ts` (384), `vertex-edit-limits.test.ts` (285); `tests/support/vertex-edit-shapes.ts` (59) | D83 vertex editing: polygon/polyline handles (move, snap 0.5/clamp, legacy off-grid neighbours, holes), add on an edge and delete minimums, path anchors/C controls with guides, add by L projection / C de Casteljau / A angle, delete anchor → L and control pair → L, arc centre/radii/start/end normalization (`0 ≤ start < 360`, sweep 0.5…359.5°, min radius 0.5), `A` flags, hit-test radius/priority, world↔local under `matrix`, no-op returns the same scene, strict validation of every candidate, 64/32/256/600 limits and CSG-result editing |
| `tests/unit/scene/scene-export.test.ts` (280), `scene-export-plan.test.ts` (259), `scene-export-safety.test.ts` (152), `scene-export-png.test.ts` (195), `scene-export-download.test.ts` (89), `scene-templates.test.ts` (333), `scene-user-templates.test.ts` (144), `scene-user-templates-storage.test.ts` (288), `scene-clipboard.test.ts` (320), `scene-clipboard-links.test.ts` (379), `scene-clipboard-limits.test.ts` (376), `scene-duplicate.test.ts` (236), `scene-duplicate-extra.test.ts` (175) | D83 G5 core (13 files): export plan/file name/title/hidden tokens, standalone SVG (xmlns, viewBox, role/title/system font, editor artifact and hidden-token cleanup, HP by `showHp`, forbidden tags/attrs/URIs re-checked), PNG raster size (2× default, 0.25–8×, ≤4096 px/16 MP), background resolution, jsdom PNG/canvas/download/abort, error codes; five built-in templates and strict trial parse, id materialization and singleton groups, user templates in `localStorage` (v1, limit 20, broken/foreign storage, links stripped, no portals/initiative), duplicate plan (name, ids, groups, initiative remap, no portals, kept links, PC conflict, limits) and clipboard JSON (copy z-order, paste ids/groups, `sameTable` strip, PC conflict, offset/clamp, atomic 300/64/600, strict parse, no initiative/portals) |
| `tests/unit/scene/scene-vertex-edit.test.ts` (386), `scene-vertex-edit-keys.test.ts` (285), `scene-vertex-edit-canvas.test.ts` (390), `scene-vertex-edit-menu-model.test.ts` (262), `scene-vertex-edit-menu.test.ts` (222), `scene-layer-order.test.ts` (206), `scene-layer-move.test.ts` (299), `scene-layers-panel.test.ts` (194), `scene-layers-panel-actions.test.ts` (333), `scene-clipboard-ui.test.ts` (283), `scene-clipboard-offsets.test.ts` (260), `scene-export-dialog.test.ts` (383), `scene-create-dialog.test.ts` (360), `scene-create-flow.test.ts` (396), `scene-save-template-dialog.test.ts` (248), `scene-duplicate-flow.test.ts` (347), `scene-panel-actions.test.ts` (153); `tests/support/{scene-actions-harness,scene-clipboard-harness,scene-layers-harness,scene-g5-fixtures,scene-ui-test,scene-vertex-*,local-storage-stub,scene-summary}.ts` | D83 G4/G5 UI (17 files): vertex handle policy/drag/one undo/no-op, arrow/Delete/Esc and menu model, context-menu add/delete/arc flags, double-click add; layer blocks/focus rows/moves/selection sync/roving tabindex/keyboard, panel actions and copy/paste; clipboard UI `sameTable`/strip/offset/too-large toasts; export dialog 1×/2×/background/hidden tokens/cancel/errors; create dialog presets/user templates/location fit, create-from-template POST+PATCH with rollback, Save-as-template dialog and errors, duplicate flow in a chapter and a location without portals, Scene-panel buttons (export/duplicate/save-template) |
| `tests/unit/scene/scene-v11-width.test.ts` (228, 6), `scene-v11-width-ops.test.ts` (201, 8), `scene-v11-migration.test.ts` (251, 7), `scene-stroke-width-panel.test.ts` (343, 13), `scene-stroke-width-fixture.test.ts` (129, 4); `tests/support/{scene-v11-width,scene-stroke-width,scene-stroke-width-fixtures}.ts` | D85 wall thickness (v11): strict `width` 0.1–2 for `rect`/`ellipse`/`polygon`/closed `arc` (bounds/errors, PATCH), `wallWidthCells`, flat stroke/dash and diorama prism thickness, `surfaceStyle` visibility and the panel field (`editableStrokeWidth`/`visibleStrokeWidth`, defaults 0.24/0.2, hidden fill keeps the value, `dash`/`hazard`, step/clamp, `readOnly`, group selection), `updatePolylineWidth` for all shapes and `width` kept by transform/vertex-edit/duplicate/clipboard/user templates/knife, lazy v10→v11 identity (`width` on a new shape → null, groups/matrix/portals/initiative kept), `upgradeSceneV10`, v11 strict and v12+ refusal, the `Stroke widths` fixture and flat 48 vs 9.6 / diorama prism width |
| `tests/unit/data-upgrade-scenes-v11.test.ts` (392), `tests/unit/api/import-scenes-v59.test.ts` (218), `tests/unit/transfer-portable-v59.test.ts` (376), `tests/unit/openapi-scene-v11.test.ts` (375), `openapi-scene-v11-matrix.test.ts` (229); `tests/support/{portable-v59-fixtures,data-upgrade-scenes-helpers,openapi-scene-helpers}.ts` | D85 contracts: `data:upgrade` v11 no-op (`width`/matrix/groups/portal/token group, `width` only on polyline/open arc/path, invalid `width`/`groupId`/`texture` refused, v12/v13 newer-version error), 10→11 identity (`rev+1`, `.bak`, `width` on a new shape refused), 9→11 and 8→11; API `import` 5.9→v11 with `width`, invalid `width` → `scene_restore_failed`, 5.8→v11 with groups/matrix/texture/portal, 5.0–5.8 `width` on new shapes → `invalid_table`, D84 debt (invalid/mixed token `groupId` in 5.8 → `scene_restore_failed`); portable 5.9 round-trip with `width`/texture/matrix/groups/portal, 5.0–5.8 `width` → `invalid_table`, `5.10+`/`6.0`/`4.1` rejected; OpenAPI 1.16.0 `width` on every shape, `v: 11`, PATCH `v: 10` → 400, transfer 5.9/v11, Ajv v11-matrix |
| `tests/unit/scene/scene-v10-token-groups.test.ts` (214), `scene-token-groups.test.ts` (271), `scene-token-groups-move.test.ts` (255), `scene-token-groups-transfer.test.ts` (289), `scene-token-groups-templates.test.ts` (239), `scene-token-groups-display.test.ts` (94), `scene-v10-migration.test.ts` (209); `tests/support/scene-token-group-fixtures.ts` (51) | D84 token groups (core, 7 files / 58 tests in the focused run — 15 + 12 + 8 + 8 + 6 + 3 + 6): strict v10 `token.groupId` accepted/re-read, several token groups and primitive groups with distinct ids, singleton token group accepted, invalid ids → `token.groupId is invalid`, mixed primitive+token `groupId` → 400 `groupId cannot be shared by primitives and tokens`, PATCH `v: 10` accepted / `v: 9` → 400, 64-token limit with a group; `groupTokens`/`ungroupTokens`/`resolveTokenGroupSelection`/`expandSelectionToTokenGroups`/`tokenGroupMembers`/`pruneSingletonTokenGroups`; common-clamp move at edges and opposite edges, mixed selection, 0.5 step and no-op, per-token `visible`/`showHp`/HP/initiative/PC uniqueness, `transformTarget` → `null`; duplicate/clipboard/templates remap and strip; display/player/render-model omit token `groupId` while primitive `groupId` stays; lazy v9→v10 identity with `token.groupId` rejected, v5–v8 → v10 chain, `upgradeSceneV9` scope and `lenientGeometry` |
| `tests/unit/data-upgrade-scenes-v10.test.ts` (294), `tests/unit/api/parties-scenes-token-groups.test.ts` (260), `tests/unit/api/import-scenes-v59.test.ts` (218; renamed from `import-scenes-v58` at D85), `tests/unit/transfer-portable-v59.test.ts` (376; renamed from v58 at D85), `tests/unit/openapi-scene-v11.test.ts` (375) and `openapi-scene-v11-matrix.test.ts` (229; renamed from v10 at D85); `tests/support/{portable-v58-fixtures,data-upgrade-scenes-helpers}.ts` | D84 contracts (the files were renamed and extended for v11 at D85 — see the D85 contracts row above for the current coverage): `data:upgrade` v10 no-op (texture/matrix/token group/portal, singleton token group, mixed/invalid group and bad texture refused, v11+ newer-version error) and 9→10 identity (`rev+1`, `.bak`, v9 `token.groupId` refused); API PATCH token groups/mixed body/PC uniqueness/player 403; portable 5.8 round-trip with token groups, 5.7→v10, 5.0–5.6 → `off`, 5.0–5.7 token `groupId` → `invalid_table`, 5.9+/6.0/4.1 rejected; import 5.8/5.7/5.6 → v10; OpenAPI 1.15.0 `SceneGroupId`/`SceneToken.groupId`, `v: 10` and Ajv v10-matrix |
| `tests/unit/scene/scene-token-group-selection.test.ts` (252), `scene-token-group-press.test.ts` (206), `scene-token-group-panel.test.ts` (141), `scene-editor-canvas-token-groups.test.ts` (216), `scene-editor-canvas-token-groups-menu.test.ts` (180), `scene-editor-controller-token-groups.test.ts` (397), `scene-toolbar-token-groups.test.ts` (122), `scene-token-groups-gm-run.test.ts` (236), `scene-draft-restore.test.ts` (225); `tests/support/{scene-token-group-ui,scene-token-groups-canvas,scene-token-groups-controller,scene-toolbar-props,scene-draft-fixtures,scene-draft-editor}.ts(x)` | D84 UI (9 files): token click/toggle/expand policy and selection helpers; `planTokenPress` stack/Alt/Ctrl/Shift rules (Alt next and single, Ctrl/Cmd top single, Shift group toggle, Ctrl+Shift single, selected group/multi not narrowed); canvas group drag with the shared clamp, one `onChange`, no transform handles, context menu «Select group»/Group/Ungroup and the mixed-selection hint; controller group/ungroup and undo/dirty; toolbar group hint/size and mixed disabled state; token/group panel group info, members, select/ungroup; GM-RUN group label read-only; draft restore v5–v9→v10 (v9 identity, strict v10, future v11+, `token.groupId` in v9 corrupt) |
| `tests/visual/scene-vertex-edit.spec.ts` + `.tablet.spec.ts`, `scene-layers.spec.ts` + `.tablet.spec.ts`, `scene-export.spec.ts` + `.tablet.spec.ts`, `scene-templates.spec.ts` + `.tablet.spec.ts` | D83 browser scenarios: desktop 9 + tablet 4 = 13 tests in 8 files with 16 new baselines (7 vertex + 9 G5); vertex polygon/path/arc handles, one-undo drags, add/delete, menu and A flags; Layers list/groups/selection/keyboard/copy-paste and block moves; export dialog, SVG/PNG download, hidden tokens and HP; built-in/user templates, location presets, Save as template and duplicate without portals; axe/overflow/i18n checks; helpers `scene-vertex-edit-helpers.ts` (283) and `scene-g5-helpers.ts` (297) |
| `tests/visual/scene-stroke-width.spec.ts` (desktop 1); `tests/support/scene-stroke-width.ts` (256); `scene-scratch-helpers.ts` (108) | D85 `width` scenario on a temporary `Stroke widths` scratch scene (24×16, four wall pairs at 1.2 vs 0.24, title label, two tokens): TV diorama top-face span of the thick prism is wider for `rect`/`ellipse`/`polygon`/closed `arc`; curved-wall smoothness in the same DOM — thick ellipse 40 `join:`/0 `cube:` with normalized outer offset q ≤ 1.02 (old axis cubes 1.11), thick closed arc 20 `join:` + 2 `cube:` at the chord corners, thin 0.24 ellipse 40 `join:`/0 `cube:` with q ≤ 1.02; TV flat `stroke-width` 48 vs 9.6 without a dash array, editor field 1.2 on all four forms, 0.24 on the default wall, edit 1.2→0.6 → canvas `stroke-width` 24 → PATCH/Save persists 0.6; 3 new baselines `scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png`, 2 re-shot `scene-vertex-polygon{,-menu}-desktop-en.png`; expected tracked set 312 host PNGs; exact counts in §11 |
| `tests/visual/scene-token-groups.spec.ts` + `scene-token-groups.tablet.spec.ts`; `scene-token-groups-helpers.ts` (224) | D84 editor token-group scenarios (desktop 4 + tablet 1 = 5 tests): selected group, single token, context menu («Select group»/Group/Ungroup) and mixed selection; temporary “Token groups workshop” table (T1+T2 grouped, T3/T4 outside, 2 rectangles); shared-clamp drag, absent transform handles, Ctrl/Cmd/Alt/Shift selection, Ctrl+G/Ctrl+Shift+G, hint row; axe/overflow/i18n checks. Expected new baselines: `scene-token-groups-{selected,single,menu,mixed}-desktop-en.png` and `scene-token-groups-tablet-en.png`; GM-RUN frames with the reworded `runCanvasHint` are re-shot; the exact re-shot list/final counts are in §11 |
| `tests/unit/display/display-view.test.ts`, `diorama-memo.test.ts`, `display-controls-view.test.ts`, `display-screen-occlusion.test.ts` | TV/tablet three-view mode (flat/skew/diorama, default diorama on TV) and local persistence; GM override precedence and clearing; `DioramaSvg` memoization under unchanged props / rebuild on scene or turn change; three-button view group visibility, labels and disabled state under override; D81: the override wrapper (`display-view-by-gm`/`data-overridden`), `title`/`aria-label` hint and no visible «Chosen by the GM» text with disabled buttons, no wrapper without an override; all three TV views pass `fit="content"` with 4:3 |
| `tests/unit/scene-view.test.ts` | gallery/viewer model: scene → SVG view keeps hidden tokens for the GM and drops scene metadata |
| `tests/unit/scene-selection.test.ts` | marquee selection of shapes and tokens, Shift-click toggling, group bounds and clamped group move |
| `tests/visual/scene-editor.spec.ts`, `scene-editor.tablet.spec.ts`, `scene-save.spec.ts` | library/overview, read-only viewer, full-screen editor, Transitions panel, context menu and element submenus, long-press touch, polygon/line Done and completion paths, panel widths 360/340 and the four inspector tabs (Properties/Layers/Scene/Initiative), token panel, on-map shape panel, marquee group, tablet slide-over properties, Russian menu and dark/warm themes; axe serious/critical on the editor and viewer; full save round-trip after deleting a token that was in initiative; D81: the back button is `ChevronLeft` + «Back to scenes» with no raw `←`, and the baselines are re-shot for the auto-fit previews, the Live indicators and the back icon (see the SCENE_TV journal) |
| `tests/visual/scene-curves.spec.ts`, `scene-curves.tablet.spec.ts`, `scene-csg.spec.ts`, `scene-csg.tablet.spec.ts` | v7 curves (arcs, Window walls, cubic paths) and the exact Boolean scenario: operand selection, Merge/Subtract previews with exact crop, Subtract apply producing one `path` with an arc cut and a round hole whose `d` matches the preview; tablet 340 px panel; phone result in the viewer without Boolean controls (desktop/mobile/tablet baselines) |
| `tests/visual/scene-transform.spec.ts`, `scene-transform.tablet.spec.ts` | transformed scene (`tests/support/scene-transform.ts`, `tests/visual/transform-helpers.ts`), 9 tests: desktop — full group selected (world frame, four corner handles, rotate handle, neutral Transform fields), numeric Apply on the group (Angle 15, Scale X 110) with a reload check, a single transformed shape with decomposed fields, rotate with Shift 15° plus undo/redo and Reset, resize (group in world axes with Shift, single shape in local axes), TV flat/skew/diorama with tokens; mobile — the read-only viewer and the TV for the transformed result without handles or fields; tablet — the 340 px properties panel with the group frame/handles, numeric Apply and the applied result on the canvas. 15 new PNG baselines under `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-transform*/` (desktop 10: group, group-applied, single, rotate, reset, resize-group, resize-single, tv-flat, tv-skew, tv-diorama; mobile 2: viewer, tv; tablet 3: group, applied, applied-canvas) |
| `tests/visual/scene-texture.spec.ts`, `scene-texture.tablet.spec.ts` | texture showcase (`tests/support/scene-texture.ts`, `tests/visual/texture-helpers.ts`), 6 tests, 14 new PNGs: desktop — TV flat Off/Soft/Strong after PATCH and reload, diorama Soft/Strong, skew Soft (declared patterns and unique ids, `data-texture`, world-coordinate pattern for matrix shapes, readable token labels, paper zone/marker halos via `expectPaperLabelsReadable` — `tokenLabelHalo` stroke 2.4, `paint-order="stroke"`, label boxes inside the map, on TV/editor/mobile/tablet; hidden token/portal not leaked, axe/overflow/i18n checks), editor Soft → Strong via the Select with a reload/reopen check (tokens, labels, portal and geometry unchanged); mobile — player screen at Strong and read-only viewer; tablet — 340 px panel with the Select and hint inside, canvas Soft → Strong and TV flat. Baselines under `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-texture*/` (desktop 8: TV flat off/soft/strong, diorama soft/strong, skew soft, editor soft/strong; mobile 2: display, viewer; tablet 4: editor soft/strong, editor canvas, TV flat); the soft demo fixtures and the Bridge island were re-shot in the same pass — final list/counts in the SURFACE_TEXTURES journal |
| `tests/visual/scene-resize.spec.ts` + `.tablet.spec.ts`, `scene-knife.spec.ts` + `.tablet.spec.ts` | D77 resize and knife (2 + 2 tests, 3 new desktop PNGs): resize 130×130 → 150×130 with neighbour push, list/overview refresh and F5; Split/Window on a round wall and filled circle with strict Save/F5 and the miss toast; desktop and tablet; fixtures `tests/support/scene-resize.ts` (103) and `scene-knife.ts` (332), helpers `scene-resize-helpers.ts` (447) and `scene-knife-helpers.ts` (657) |
| `tests/visual/scene-door-links.spec.ts` + `.tablet.spec.ts` | D78 adjacent door links (desktop 1 + tablet 1; new dialog baseline + 3 re-shot overview baselines): mutual portals for adjacent scenes, a manual portal kept, an already-linked pair skipped, repeat creates nothing, arrows/labels, F5, axe, mobile read-only; fixture `tests/support/scene-door-links.ts` (95), helper `scene-door-links-helpers.ts` (357) |
| `tests/visual/scene-history.spec.ts` | D79 Scenes-tab history and scroll (desktop 2 + phone 1, no new PNGs): chapter → overview → location view → scene view, Back/Forward, scroll restore, F5, deep links, `scene=` cleanup, `tab`/hash preserved, axe/overflow/i18n/console checks; helper `scene-history-helpers.ts` (368) |
| `tests/visual/scene-walls.spec.ts` | R-11 wall styles (desktop 2, 4 new PNGs): solid walls 0.24/0.45/0.8 and dashed walls 0.24/0.45/0.7 with different `dashSpacing`, closed rect and `width` 0.5 path walls, TV diorama dark/soft and flat dark, editor canvas; asserts prism thickness, `data-wall-dash` placement, step parity with flat, cutaway/ghost/aura and soft textures; fixture `tests/support/scene-walls.ts` (262), helper `scene-walls-helpers.ts` (168) |
| `tests/visual/scene-vertex-edit.spec.ts` + `.tablet.spec.ts` | D83 vertex editing (desktop 3 + tablet 1; 7 new PNGs): polygon handles, drag with one undo, add on an edge, delete, context menu and keyboard; path L+C+A anchors, control points, `largeArc`/`sweep` flags and control-pair deletion; arc centre/radii/endpoints with a single undo for a centre drag; tablet touch handles for polygon and path; fixture/helpers `tests/support/scene-vertex-*` (138/91/219), `scene-vertex-edit-helpers.ts` (283) |
| `tests/visual/scene-layers.spec.ts` + `.tablet.spec.ts` | D83 Layers tab (desktop 2 + tablet 1; 2 new PNGs): flat list, group block, selection↔canvas sync, Ctrl/Cmd and Shift selection, keyboard, copy/paste; block moves ±1/front/back and Alt+arrows; tablet slide-over, Layers tab, selection and Escape; harnesses `scene-layers-harness.ts` (79), `scene-g5-helpers.ts` (297) |
| `tests/visual/scene-export.spec.ts` + `.tablet.spec.ts` | D83 export (desktop 1 + tablet 1; 3 new PNGs): dialog with flat/skew/diorama and SVG/PNG, SVG/PNG download, hidden GM tokens excluded, HP only with `showHp`, PNG 1×/2× and transparent/scene background, cancel/abort; tablet dialog from the Scene tab, PNG options and cancel; mocks in `tests/support/scene-export-mocks.ts` (156) and `scene-g5-helpers.ts` |
| `tests/visual/scene-templates.spec.ts` + `.tablet.spec.ts` | D83 templates and duplicate (desktop 3 + tablet 1; 4 new PNGs): creating from a built-in and a user template, location canvas fit and Save as template, duplication in a chapter and a location without portals; tablet template dialog and Room creation; fixtures `scene-template-fixtures.ts`, `scene-g5-fixtures.ts` (230), `scene-actions-harness.ts` (395) |
| `tests/visual/gm-run.spec.ts`, `gm-run.tablet.spec.ts`, `gm-run-helpers.ts` | GM Run screen: GM-only access, read-only geometry, token select/drag/HP/visibility, add PC from roster, initiative, portal transition switching the active scene/TV, GM TV-view push (flat/skew/diorama/As on TV) with TV manual choice and override precedence, edit-scene entry, phone read-only; desktop, tablet and mobile; the fixture scenes carry `texture: 'soft'` and their baselines were re-shot for the patterns and again for R-10, when linked tokens began showing live sheet HP in the GM preview and GM-RUN (see the baselines section); GM-RUN header: scene name + context readable in full at 1024 (`gm-run-scene-name`/`gm-run-context`, no `gm-run-on-tv`), only the TV link-status pill `gm-run-tv-status` (`data-state` live/off), «Show live» in the Initiative panel, the scene lists without text (dot/highlight + `aria-current`), the view-by-GM hint without a visible badge, and the re-shot baselines (see the SCENE_TV journal) |
| `tests/visual/display.spec.ts` | TV 1920 active scene as a diorama in three themes and RU; flat, skew and diorama manual views (D81: auto-fit content frame, 4:3, `data-fit="content"`); 304-poll stability; D18: token label ≥12 px in diorama, flat and skew (screen-space glyph em through `getScreenCTM()`; the dense 24×24 arena stays the D67 limit); hidden tokens absent; 32×32 controls, one-row TV corner and three-button view group; tablet 810 and phone stay flat; UI-9: complete scene title on 810 and 412 (`display-scene-title`, own row, ≤2 lines) and one line on the TV; UI-12: legend overlay on md+ and the same row below the map on the phone without overlapping token labels; UI-13: footer fits the 412 scroller with no horizontal overflow; UI-15: `expectTurnRingSeparated` checks the turn/HP bands, colours and gap in diorama/flat/skew and the mid-HP Ash scout case (`scene-occlusion.spec.ts` uses the same helper); D81 baselines re-shot (see the SCENE_TV journal) |
| `tests/unit/api/display-payload.test.ts` | public display allowlist: active scene, hidden tokens and `showHp:false` vitals filtered, NPC visibility, initiative rows |
| `tests/unit/api/display-screen.test.ts` | display screen access: `ETag`/`304`, revoke/archive/unknown token `404`, rate limit |
| `tests/unit/api/party-display.test.ts` | display link lifecycle: issue/rotate/revoke, only the hash is stored, expiry, archived status `active:false` |
| `tests/unit/api/display-visible.test.ts` | member-visible link path and `active:false` after revoke |
| `tests/unit/api/display-view.test.ts` | GM TV-view override: `GET`/`PUT` and clearing, GM-only and archived refusal, `view` in payload and ETag, invalid value `400`, in-memory TTL; the override is not written to the party |
| `tests/unit/display-view.test.ts` | helpers for the TV screen: token initials, HP parsing/ratio/tone from plugin vitals |
| `tests/unit/export/portable-table-scenes.test.ts`, `portable-table-portals.test.ts` | export 5.2 scenes (`characterId`, tokens, active scene, portals as `targetSceneIndex`, `broken_portal`, parse validation), GM-note and unknown-field warnings |
| `tests/unit/api/import-archived.test.ts`, `import-portals.test.ts` | archived sheets in the backup restore as active with the `archived_restored` warning; 5.2 portals restore on new scene ids, a conflict gives `portal_restore_failed` without losing scenes, legacy 5.1 stays importable |
| `tests/unit/legal-tables.test.ts` | policy and terms name tables, recipients and retention in both locales; old false claim is gone |
| `tests/unit/parties-trash.test.ts` | `PartyTrashMeta` (version/kind/`partyId`/retention), delete → `.trash/parties` + `.bak`, expired entry removed by cleanup, archive never auto-deleted, operator-restore fixture |
| `tests/unit/parties-cascade.test.ts` | account deletion cascade (owned party trashed, membership and grants removed from other owners' parties, failures logged), character archive keeping grants and restoring access, no deadlock under `{locked:true}` |
| `tests/unit/export/portable-table.test.ts` | owner-only portable table: no uid/member ids/invite hash, restricted visibility and owner attendance, grant limits, parser rejects bad modes/dates/member-id visibility, scenes/unknown fields only warn |
| `tests/unit/api/export-table.test.ts` | `GET /api/export?tableId=`: owner-only table JSON, member `403 gm_required`, non-member `404`, bad id `400`, archived table with `archivedAt`, `?tables=1` owner list, no secrets |
| `tests/unit/api/import.test.ts` | `POST /api/import`: full 5.0 round-trip with new ids and mapped grants, documents/journal restored, repeat import = copy, per-table import warns about unresolved grants, old versions rejected, oversized table `413` |
| `tests/support/party-fixtures.ts`, `tests/support/table-fixtures.ts`, `tests/support/layout-fixtures.ts` (`sceneSummary`) | shared party/player/sheet and portable-table fixtures; layout factories and the scene summary used by the D81 on-air UI tests |

## Integration tests

`tests/integration/` is the layer that exercises a real process boundary
without leaving Vitest. It has three files and six tests, and it runs inside
the ordinary `npm test` / `npm run verify` unit step (there is no separate
script); each test skips with an explicit reason when `openssl` is missing.

- `mail-smtp.test.ts` — starts `smtp-server` on `127.0.0.1:0` with STARTTLS
  and AUTH, generates a CA and a server certificate with `openssl` in a
  temporary directory, then sends through the real `nodemailer` path. It
  asserts that the session is encrypted, AUTH is enforced, `MAIL FROM` is the
  bounce address and both the token and `no-reply@` reach the message.
- `mail-verify-flow.test.ts` — the route handler `POST
  /api/auth/email/verify/request` → the real mail worker → the in-process SMTP
  sink → the token decoded from the raw message → `POST
  /api/auth/email/verify/confirm`; it asserts `contactEmailVerifiedAt`.
- `mail-email-otp.test.ts` — email-OTP sign-in: password step returns
  `two_factor_required`, the code arrives by mail, the wrong old code is
  rejected after a resend, an outbox row older than ten minutes is not sent
  (`code_expired` in `mail/failed`), and a disabled channel answers
  `method_unavailable`.

The HTTP server is not started: route handlers are called as ordinary
functions and the transport is replaced by a loopback socket. Real HTTP
coverage belongs to the smoke and visual layers. Process-level host suites that
also spawn real processes live under `tests/unit/` (`scripts-lib`,
`scripts-launchers`, `fs-rename-fallback`, `test-plugin-script`), and the
plugin freshness tests execute their generators.

## Mail transport tests

The mail channel is tested without a real mailbox and without Docker:

- **Unit** — `tests/support/mail.ts` provides a fake transport that records
  messages and can fail once with a chosen SMTP code; templates, tokens, the
  outbox, retry/backoff and `bounced` handling are covered there.
- **Dev `file` transport** — `mail.transport=file` renders a real RFC822
  message into `<data-dir>/mail/preview/`; a unit checks the `.eml` and that no
  SMTP connection is opened.
- **In-process sink** — `tests/helpers/smtp-sink.ts` starts `smtp-server` on
  `127.0.0.1:0` with STARTTLS and AUTH, using a CA and server certificate
  generated by `openssl` in a temporary directory. The three
  `tests/integration/mail-*.test.ts` files send through the real `nodemailer`
  path, walk the verify/OTP flows and assert encryption, AUTH and message
  contents (see Integration tests above). If `openssl` is unavailable they
  skip with an explicit reason.

`npm run verify` never contacts an external SMTP server and never uses real
addresses. What still needs the owner's real mailbox: SPF/DKIM/DMARC
alignment, PTR, IP reputation, provider spam filters, real AUTH/TLS behaviour
and asynchronous DSNs.

## HTTP smoke test

[`scripts/smoke.mjs`](../scripts/smoke.mjs) runs against an already started
server (default `http://localhost:3000`):

```bash
npm run test:smoke
node scripts/smoke.mjs -u http://127.0.0.1:3001 --data-dir /path/to/data
```

It checks pages, login/registration, character CRUD, export, recovery, account
deletion, admin role enforcement, OpenAPI/docs availability, `/api/health`,
`/api/version`, the guest share link (create, open without a cookie, headers,
hashed token on disk, revoke), the history API (read, clear, owner-only), and —
with `--data-dir` — the on-disk `user.json`, login index
and sheet files. It creates a disposable `smoke-*` account and removes it
afterwards.

`npm run test:dev` starts `next dev`, verifies the proxy/hydration setup for the
known dev hosts, and checks `/api/health` and `/api/version` directly.

`npm run verify` starts its own throwaway production server on a free port with
a temporary `DCS_DATA_DIR`, so the smoke test never touches your real data.

## New-build detection

The build-identity contract (see
[deployment.md](deployment.md#new-build-and-stale-tabs)) is checked on three
levels, and the tab reload itself only in a browser:

- `tests/unit/build-guard.test.ts` — when to show the banner, when to wait, and
  the 15/60 s intervals;
- `tests/unit/chunk-error.test.ts` — the error texts recognised as a chunk-load
  failure;
- `tests/unit/health-version.test.ts` — every `buildId` source (deployment id,
  `.next/BUILD_ID`, per-process id in development);
- `scripts/smoke.mjs` — the running server's `buildId` is non-empty and matches
  `data-dpl-id` in the HTML;
- `npm run check:build-id -- <url>` — the same contract against any deployment,
  including a remote stand.

To watch it by hand, open the app, restart the server that serves it, and wait
one interval: the tab shows the "the app has been updated" banner. Nothing
reloads automatically — reload the tab yourself.

## Data freshness and unsaved edits

These suites cover the sheet revision, conflict and freshness behaviour:

- unit — `character-revision`, `character-freshness`, `character-conflict`,
  `freshness-channel`, `freshness-poll`, `unsaved-store`, `storage-durability`,
  `cache-bounds`, `maintenance-probe`, plus the `save-queue` retry and the DH2
  invariant test in `src/games/dh2/tests/unit/invariants.test.ts`;
- Playwright — `tests/visual/freshness.spec.ts` (dashboard `pageshow` + ETag),
  `tests/visual/maintenance.spec.ts` (probe, button, return), and in the DH1
  plugin: `freshness.visual.spec.ts` (single-sheet `304`, `409` auto-retry,
  two windows under 2 s, polling with a hidden tab) and
  `unsaved.visual.spec.ts` (a failed save survives a reload and is resent;
  a `baseRev` conflict offers Apply/Discard).

The unified edit mode and autosave have their own layer:

- unit/component — `tests/unit/sdk-*.test.ts` (draft autosave pause, focusout,
  `flush`/`reset`, registry `saveAll`/`discardAll`/`hasDirty`, exit dialog
  Save/Discard/Stay and its autosave pause, `editMode` defaults/readOnly) and
  `src/games/<id>/tests/unit/sdk-render.test.ts` (view without inputs, Add in
  view, empty Add filtered, `saveAll`/`discardAll`, `readOnly`);
- Playwright — `tests/visual/basic-pages.spec.ts` (the sheet opens in view with
  no inputs or per-block buttons; the toggle labels are «Редактировать»/«Готово»;
  the mobile rail has the same toggle), `tests/visual/sandbox.spec.ts` and the
  plugins' `editing.visual.spec.ts` / `unsaved.visual.spec.ts` (one toggle edits
  the whole sheet, Add in view and an empty Add discarded on exit, debounce/blur
  autosave, the Save/Discard/Stay dialog, the companion follows the same mode,
  and a guest/readOnly sheet has no toggle and no Add).

## Visual regression

The public display screen (diorama/skew/flat on TV, flat tablet/phone, GM view push) and the scene editor are covered by
`tests/visual/display.spec.ts`, `scene-editor.spec.ts`,
`scene-editor.tablet.spec.ts`, `scene-transform.spec.ts`,
`scene-transform.tablet.spec.ts`, `scene-texture.spec.ts`,
`scene-texture.tablet.spec.ts`, `scene-resize.spec.ts`,
`scene-resize.tablet.spec.ts`, `scene-knife.spec.ts`,
`scene-knife.tablet.spec.ts`, `scene-door-links.spec.ts`,
`scene-door-links.tablet.spec.ts`, `scene-history.spec.ts`,
`scene-walls.spec.ts`, `scene-stroke-width.spec.ts`,
`scene-vertex-edit.spec.ts`/`.tablet.spec.ts`,
`scene-layers.spec.ts`/`.tablet.spec.ts`,
`scene-export.spec.ts`/`.tablet.spec.ts` and
`scene-templates.spec.ts`/`.tablet.spec.ts` (the last four pairs are D83);
SCENE_ADVANCED D85 adds `scene-stroke-width.spec.ts` (desktop 1: TV diorama
prism and flat `stroke-width` at `width` 1.2 vs 0.24, the editor field/PATCH)
with `scene-scratch-helpers.ts` and three new host baselines, and re-shoots the
two `scene-vertex-polygon*` editor frames; TV/player/GM-RUN frames are
unchanged because default widths keep the markup;
SCENE_ADVANCED D85 adds `scene-stroke-width.spec.ts` (desktop 1) with
`scene-scratch-helpers.ts` and three new host baselines, and re-shoots the two
`scene-vertex-polygon*` editor frames (default widths keep TV/player frames
unchanged); SCENE_ADVANCED D84 added `scene-token-groups.spec.ts` (desktop 4) and
`scene-token-groups.tablet.spec.ts` (1) with `scene-token-groups-helpers.ts`
and five new host baselines; the TV/player specs stay unchanged because
token `groupId` never reaches their payload, while 8 existing frames are
re-shot (GM-RUN desktop/tablet, occlusion GM-RUN, editor multiselect, `/docs`
map); the editor specs exercise the context menu,
touch long-press, polygon/line completion, the Transform section, the Surface
texture Select, resize/knife saving, the door-links dialog, Back/Forward and
panel widths in addition to the screenshots. In **SCENE_TV** (D81) the TV, the
read-only scene viewer and every `ScenePreview` switch to the content auto-fit
frame (4:3 on the TV), the TV header controls follow one standard row and
«В эфире»/Live becomes the single scene-status term; the affected specs
(`display`, `gm-run`, `location-viewer`, `locations*`, `player-scenes`,
`scene-arena`, `scene-editor*` and the other shots that capture the TV,
previews or on-air indicators) update their selectors/assertions — the old
«On screen» text is gone, the player's active card is marked by a ring, the GM
view lock is checked through `display-view-by-gm`/`data-overridden` plus
`title`/`aria-label`, and the editor back button is `ChevronLeft` — and their
PNG baselines are re-shot in the SCENE_TV stage (the exact list and counts are
in the SCENE_TV tracker journal §11). In **SCENE_TAILS** (D82) the
`locations-overview` auto-layout/drag flake is fixed in the test, not in the
app (`expect.poll` on the saved placements and `expectEastAt` by the tile
`aria-label`; assertions, timeouts and retries are unchanged — the two races
and the evidence are under [Determinism](#determinism)); the door-links dialog
re-shoots its baseline for the reworded `scenes.doorLinksDesc`, and
`ToastClose` gains a localized accessible name with no visual change. In
**SCENE_ADVANCED** (D83) the eight new specs cover vertex editing
(`scene-vertex-edit`: desktop 3 + tablet 1 — polygon handles/drag/one undo/
add/delete/menu/keyboard, path L+C+A anchors/controls/flags/delete-C and arc
centre/radii/ends; 7 new PNGs), the **Layers** tab (`scene-layers`: desktop 2 + tablet 1 — list, group blocks, selection↔canvas, multi-select, keyboard,
copy/paste, moves ±/front/back; 2 new PNGs), current-view export
(`scene-export`: desktop 1 + tablet 1 — dialog, SVG/PNG download, hidden tokens
and HP, PNG options and cancel; 3 new PNGs) and templates/duplicate
(`scene-templates`: desktop 3 + tablet 1 — built-in and user templates,
location presets and Save as template, duplicate in a chapter and a location
without portals; 4 new PNGs) — 13 tests in 8 files, 16 new baselines. The
adaptive LOD and shared label layout re-shoot the existing TV/preview/editor
frames with ellipses, arcs, curves and long labels, and the fourth inspector
tab and new Scene-panel buttons re-shoot the editor chrome; in total 41
existing PNGs are re-shot (editor four tabs/Scene panel, LOD and labels in
diorama/TV/preview frames, vertex handles instead of transform frames for
polygon/path/arc), and the exact re-shot list and the final full visual run
are in the SCENE_ADVANCED tracker journal §11. The five visual-seed scenes, the arena/occlusion fixtures and the
`scene-texture` showcase carry `texture: 'soft'` (or switch between
Off/Soft/Strong), so TV, GM-RUN, player and editor shots show the patterned
surfaces; the
`scene-transform`, CSG and curve fixtures stay `off`. The visual setup seeds a dedicated
`visual-display` account with a party, a vector scene, an active-scene link and
a display token, so the TV snapshot is the real public payload (the hidden
token is filtered out) and the editor is opened through `?tab=scenes`. The TV
shot sets its viewport to 1920×1080 inside the desktop project, because the
screen is not a separate Playwright project.



Playwright renders the app in Chromium and compares screenshots with the
baselines. Host screens keep theirs in `tests/visual/__screenshots__/`; a game
plugin keeps its own inside the plugin folder, next to the spec:
`src/games/<id>/tests/visual/__screenshots__/`.

- Projects: `desktop` (1440×900) and `mobile` (Pixel 7); host `tablet`
  (1024×768) only for `tests/visual/tablet.spec.ts`, which covers dashboard,
  settings, new, admin, archive, connect and the guest share link. The same file has a
  768×1024 portrait block (`dashboard`, `settings`, `new`, `admin`, `archive`,
  `share`) because the narrow tablet reflows those screens; portrait PNGs use
  the `*-portrait-*` suffix so they do not collide with the landscape set.
  Plugin specs run in `desktop-games` / `mobile-games` / `tablet-games`: their
  own `testDir` is `src/games`, a project-level `snapshotPathTemplate` keeps
  the baselines in `src/games/<id>/tests/visual/__screenshots__/<project>/`
  next to the spec, and the projects filter by tag (`@desktop`, `@mobile`,
  `@tablet`) so a screenshot is compared only in the width it was taken in. A sheet scenario at 1024×768
  belongs to the plugin (`tablet-games`), not to the host.
- Game scenarios live in the plugin: screens in
  `src/games/<id>/tests/visual/*.visual.spec.ts`, the seeded character in
  `src/games/<id>/tests/fixtures/visual.ts`. The host (`tests/visual/`) keeps
  only host screens and host fixtures (auth, dashboard, settings, admin,
  share, history, guest drafts) and never imports a game fixture, so deleting a
  game folder removes its specs/baselines/fixture without touching the host.
- Game scenarios are tagged `@plugin:<id>` (`@plugin:dh1`, `@plugin:dh2`,
  `@plugin:dnd5e`): `npm run test:visual:plugin -- dh1` runs only that plugin
  through `playwright --grep`. A new game adds
  `src/games/<id>/tests/visual/*.visual.spec.ts` and `tests/visual.json`
  (name segment, required languages/sections) — no host edits.

The axe gate (`a11y.spec.ts`) runs in the host `desktop` and `mobile` projects
and covers the key host screens, the D&D 5e sheet and both Dark Heresy sheets
(`dh1`/`dh2`) in view and edit modes. `button-name` has a zero budget for every
sheet, and any other `serious`/`critical` WCAG 2.0/2.1 A/AA finding fails the
gate. On a phone the edit-mode pass covers the active section and the pinned
characteristics bar; on desktop it opens every section.

The 641–767 phone band has its own spec (`mid-band.spec.ts`). Phone card layout
now starts at the same `< 768 px` threshold as `isPhoneView`, and the
`.compact-mobile-card` rules use a container query over the app shell so the
band follows the effective width under UI scale. The spec asserts the card
actions row (`space-between`, 8 px gap, no overflow), captures the dashboard
character cards at 641 and 767 (`dashboard-641-en.png`, `dashboard-767-en.png`),
and guards 390 (unchanged phone layout) as well as 768/1024/1440 (the regular
card without `compact-mobile-card`); no existing baseline changes for this
band. Tailwind `sm:` utilities (640 px) keep their typography/grid step; the
641–767 change is the phone card layout, not a global breakpoint move.

- Data is isolated per **project and worker**: `workerIndex` is unique only
  within a project, so the same index in `desktop` and `mobile` would share one
  account and parallel scenarios would clear each other's history or add sheets.
  global-setup creates a canonical `visual-tests` account, one account per
  (project, worker) pair and a separate `visual-tests-guest` account that owns
  the `/share/<token>` snapshots, each with the same fixtures. Fixtures are
  discovered, not imported: global-setup scans
  `src/games/<id>/tests/fixtures/visual.ts`, imports the default export and
  seeds one character per found game in plugin-registry order (`plugin.json` →
  `order`). `state.characters` maps the game segment (`dnd`, `dh`, the same
  `nameSegment` used in baseline names) to the created id; a game without a
  fixture is simply skipped. The legacy `dndId` / `dhId` fields stay as
  aliases of `characters.dnd` / `characters.dh` for host specs.

### Core UI contract in visual tests

The core shell is part of the screenshots, not just of the CSS:

- `/settings` visual scenarios follow the four tabs (`?tab=account/security/
  interface/danger`) and the sudo access panel; current-password inputs exist
  only in the re-auth and delete dialogs, not on the page itself.

- `--shell-max` is 1152px; the header, content and footer share the same left
  edge (144/32/16 at 1440/1024/390), while the narrow columns are centered
  inside it. `layout-width.spec.ts` pins the shell and the dashboard grid:
  three columns normally, four in compact view.
- Every core page has exactly one `h1` in `PageHeader`; screenshots cover
  `/login`, `/demo`, `/privacy`, `/terms`, `/about`, `/new`, `/archive`,
  `/settings`, `/stats-editor`, `/admin`, `/admin/users`, `/admin/manage`, `/admin/mail`,
  `/reset-password`, `/verify-email`, errors and 404. The legal pages keep
  their text/version SHA: adding the ToC changed anchors, not the article.
- The suite ships PNG baselines under `tests/visual/__screenshots__/` (host)
  and `src/games/<id>/tests/visual/__screenshots__/` (plugins), grouped by
  project (`desktop`, `mobile`, `tablet`, `desktop-games`, `mobile-games`,
  `tablet-games`). They grow with the spec map and are not hand-maintained
  here: `npm run test:visual -- --list` prints the current cases, and the
  SCENE_WORKFLOW tracker journal (§11) records the current per-project PNG
  counts: at the SCENE_WORKFLOW close 288 host PNGs (desktop 166, mobile 80,
  tablet 42) and 196 plugin PNGs (127/61/8), 484 in total. The
  `scene-transform` baselines live in
  `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-transform*/`,
  the 14 new `scene-texture` baselines in
  `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-texture*/`, and
  the SCENE_WORKFLOW sets in `desktop/scene-{resize,knife,door-links,walls}*/`.
  Project runs are one per scenario × project, not per PNG.
  `npm run test:visual:update` rewrites baselines; update them deliberately
  after a shell/width/theme change, never to hide a diff.
- `scripts/visual.sh` builds the app (unless `--skip-build`), starts a temporary
  production server with a temporary data directory, and runs Playwright.
- The script also checks for JS errors, horizontal overflow and mobile
  navigation.
- Run `npx playwright install chromium` once if the browser is missing.
- The engine smoke also needs `npx playwright install webkit firefox`.

Coverage is intentionally tiered instead of a full
theme × language × mode × viewport cross-product:

- EN is the full baseline; RU covers the layout-sensitive screens (login,
  dashboard, sheet top, dense sections, settings, admin, profile menu).
- Themes are sampled: dark dashboard (en/ru), dark/warm sheet tops on desktop,
  one mobile dark sheet and one mobile warm sheet; the switcher itself covers
  Light / Dark / Light (Warm).
- Edit mode is full on desktop EN and sampled on mobile; the dense (compact)
  and tablet views stay in their own specs. The dense view is asserted, not only
  photographed: the tablet scenarios check that the rail is absent, the grid
  keeps its tablet columns and the pinned phone bands are not rendered.
- `/` and `/demo`, `/new` and `/new/manual` are checked by assertions but
  share one baseline pair instead of duplicating identical PNGs.
- Tests that only make sense in one project are tagged `@desktop`/`@mobile`;
  `playwright.config.ts` filters them with `grepInvert`, so there are no
  skipped duplicates in the report.
- `share.spec.ts` covers the public read-only link (desktop/mobile), the
  read-only Notes and Quest Journal tools, the optional history tab
  (`includeHistory`), the invalid link and the owner dialog with its permission
  switches. Its link is seeded directly into the temporary data directory; with
  `--base-url` there is no data directory, so the share screenshots are skipped
  like the admin ones.
- `history.spec.ts` covers the owner timeline (desktop/mobile), the empty
  state after clearing, and functional DH1/DH2 timelines on temporary accounts:
  labels and code values are localised and no raw JSON reaches the page.
  History fixtures are written into the temporary data directory with fixed
  dates, so PNGs do not drift.

`test:visual:changed` maps the current diff (committed vs `--base`, plus
staged/unstaged/untracked files) to specs. It is deliberately conservative:
unknown UI code and `package.json` changes fall back to `@fast`, helper/config
changes run the full set, and backend/docs-only diffs skip visuals.

```bash
npm run test:visual:changed -- --dry-run
npm run test:visual:changed -- --base origin/main
npm run test:visual:changed -- --skip-build
```

Removing a test or a screenshot does not delete its PNG automatically:

```bash
npm run test:visual:prune
npm run test:visual:prune -- --write
```

`@full` is not a separate tag: the full suite is the default run;
`test:visual:full` is an explicit alias. `@fast` is the small PR/pre-commit
subset.

Useful flags:

```bash
bash scripts/visual.sh --skip-build
bash scripts/visual.sh --grep "admin"
bash scripts/visual.sh --update-snapshots
bash scripts/visual.sh --base-url http://127.0.0.1:3000
```

### Mobile sheets (below 768 px)

- The sheet is a compact React view, not a CSS adaptivity layer: below 768 px
  one section and the icon rail are rendered at a time. Sheet layout rules for
  that range belong to the plugin (`src/games/<id>/sheet.module.css`); a
  `.dh-sheet`-style selector in `globals.css` is a core-knows-games violation
  caught by `npm run plugins:purity`.
- One column and the phone presentation are separate flags. `isPhoneView`
  decides *what* is rendered (rail, one section, pinned bands); `isCompactView`
  collapses the sheet into one column of full-width panels and leaves type,
  paddings and tables alone. The header toggle therefore never hides a section
  and never draws the rail on tablet or desktop; on the dashboard the same
  preference only tightens the card grid (`16rem` minimum instead of `18rem`),
  it does not collapse it to one column.
  `prepare(context, { viewMode: 'compact' })` seeds that preference in
  `localStorage` (`sheet-view-compact`) for screenshots of the compact sheet.
  The preference survives a reload and is reset by the same toggle, so a
  scenario that toggles must not assume a clean default afterwards.
- UI scale is a zoom, not just geometry: the shell is laid out in `100/scale vw`,
  so the sheet must reflow by the space it actually has. Flags use
  `innerWidth / uiScale`; sheet and header bands are container queries on the
  shell; `--content-max` is expressed in visual pixels. Two scenarios guard the
  ends: `масштаб 150%` (a 1440 window must switch to the tablet band, tables
  must fit) and `масштаб 80%` (a 1920 window keeps the 1760 visual cap but fills
  the screen). Radix menus and dialogs live in portals outside the shell, so
  `DialogContent`/popper content receive `scale: var(--ui-scale)` themselves;
  dialog width and max-height are expressed in pre-scale units with
  `--ui-scale-inverse`, so at 150% they still fit `100vw - 2rem`. A 390px
  regression scenario combines 140% text and 150% UI. Font sizes below the base step are theme tokens
  (`text-8px`…`text-15px`), so «Размер шрифта» reaches dense sheet labels too;
  `cn` knows them as font sizes (see `src/lib/utils.ts`).
- Mobile baselines live in two projects: `mobile` (host screens) and
  `mobile-games` (plugin sheets, PNGs inside the plugin folder). A screenshot taken in one width is never
  compared in another, so a sheet scenario at 412 px belongs to `mobile-games`
  even when the host owns the page around it.
- Thresholds live in `src/lib/viewport.ts`; `tests/unit/viewport.test.ts` guards
  the numbers at 767/768/1299/1300 and the fractional width under browser zoom.
- The compact navigation contract: every `CompactNav` item id has an element
  with the same id in the DOM. The page scrolls `main` to it, and the
  `контракт CompactNav` scenario in `basic-pages.spec.ts` walks the rail
  buttons (`data-section-id`), asserts the element exists, is not collapsed and
  lands in the frame. A missing id logs `[sheet]` on the console in dev and
  fails that test.
- `openMobileSection(page, label, sectionId)` requires the id and scrolls to
  that section; it never resets the scroll to the top of the page. A screenshot
  named after a section must contain the section. When the sheet is shorter than
  the viewport the scroll stops at the end: the section stays visible, which is
  what the test asserts instead of an exact zero offset.
- The guest page `/share/<token>` uses the same compact rail below 768 px as
  the owner, but in `shared` mode: sections plus read-only Notes and Quest
  Journal when the link allows them, without house rules, edit toggles or
  editors. On `md+` it renders the full sheet, and panels are stacked by a rule
  in the plugin's `sheet.module.css`.
  `share.spec.ts` asserts that neither the document nor `main` overflows, that
  the rail is present on mobile and that the active section is visible.
- Dialogs, Sheets and confirmations close on Escape and on an outside click.
  `AlertDialog` is a thin `Dialog` wrapper with `role="alertdialog"` because
  Radix `AlertDialog` blocks outside clicks by design; the confirmation still
  looks like an alert dialog. `tests/unit/dialog-dismiss.test.ts` guards that no
  component reintroduces `preventDefault` on `onEscapeKeyDown`,
  `onInteractOutside` or `onPointerDownOutside`.
- Inputs take `font-size: 16px` on focus below 768 px (`globals.css`), so iOS
  does not zoom the page; the mobile editing scenario asserts the computed size
  on a focused field and blurs it before taking the screenshot.
- Dense screens (admin games, bulk editor) render cards below 768 px and the
  table from `md` up. The switch is `useViewportFlags()` and only one tree is in
  the DOM, so text queries and labels are not duplicated.
- The tab icon is part of the shell, not of a screen: `src/app/favicon.ico` is
  rendered by `npm run icons:build` from `assets/brand/icon.svg`, served at
  `/favicon.ico` and injected by Next on every page, and
  `DynamicFavicon` keeps one `#dynamic-favicon` link that it updates instead of
  removing React-owned links (removing them made the next client navigation
  crash with `removeChild of null`). The mobile scenario `иконка вкладки`
  checks the core pages, that both sheets serve their own icon with 200 and
  that the icon switches back after a client-side navigation.
- Touch targets: ordinary buttons are at least 32×32 px below 768 px; the
  dialog and sheet close buttons (test ids `dialog-close` / `sheet-close`) and
  destructive icon buttons are at least 40×40 px. The DH characteristic dots
  keep their 12 px look but have a 24×24 hit box (the `dot` prop of `Checkbox`):
  the compact grid does not fit a bigger square, so a click test checks the edge
  of the enlarged box.

### Admin screenshots

[`tests/visual/admin.spec.ts`](../tests/visual/admin.spec.ts) covers the user
list at `/admin/users` (en/ru), create/edit dialogs, sheet list with statuses,
block/delete dialogs and the access panel on desktop and mobile;
`/admin/manage` covers site modes, games and the game-settings dialog. It uses three deterministic `visual-admin-*` demo accounts with
fixed dates/roles/blocks and sheet mtimes, seeded by `tests/visual/global-setup.ts`
into the temporary data directory. When running against an external server
(`--base-url`) there is no data directory to seed: the admin and share
scenarios and the data-dependent tablet/basic-pages cases skip themselves.

The profile dropdown in the header is covered separately by
[`tests/visual/user-menu.spec.ts`](../tests/visual/user-menu.spec.ts): regular
user (en/ru) and administrator (with the Administration item), desktop and
mobile. The same spec covers the Display Settings modal and the dashboard at
80% UI scale; the theme switcher is in `themes.spec.ts`, and the import dialog
is in `pages.spec.ts`; the creation wizard (game → edition → form), `/demo`
with one character per edition, and the dashboard game/edition badges also live
there.

### Determinism

- Viewport, DPR, `locale: 'en-US'`, `timezoneId: 'UTC'`, `colorScheme: 'light'`
  and `reducedMotion: 'reduce'` are fixed; animations are disabled, the caret is
  hidden, `document.fonts.ready` is awaited, and screenshots use `scale: 'css'`,
  so PNGs do not depend on the device pixel ratio.
- `fullyParallel: false` (tests inside a file share one scenario), `workers: 4`
  (`DCS_VISUAL_WORKERS` overrides it), `retries: 2`, `timeout: 90 s`,
  `expect.timeout: 15 s`, `threshold: 0.2`, `maxDiffPixelRatio: 0.002`.
- Host fonts ship only the `latin` subset (`src/app/layout.tsx`), so Cyrillic
  UI text falls back to the system `sans-serif` face. The baselines were
  captured with DejaVu Sans as that fallback; installing Arial-metric fonts
  (`fonts-liberation`, often pulled in by `playwright install-deps`) makes
  `Arial` resolve to Liberation Sans and shifts every RU screenshot. Check with
  `fc-match Arial` before updating or comparing baselines.
- The app lives in `h-dvh` + `overflow: hidden`, so Chromium draws content below
  the viewport non-deterministically. `screenshotElement` pins an element that is
  taller than its scroll container to the top of `<main>` and captures the
  visible part via `clip`.
- Fixtures carry fixed dates and ids; a dynamic block (counter, avatar, date) is
  `mask`ed instead of being baked into the baseline.
- Visual fixtures enable the player's game-theme preference by default
  (`gameTheme` in `prepare()`), so sheet baselines keep exercising the plugin
  palette and font. Scenarios that check the default pass `gameTheme: false` and
  get the core palette.
- Two test-side races in `locations-overview.spec.ts` were fixed without
  weakening assertions (D82). Auto-layout is optimistic (`commitList` +
  `PUT /placement`), so the test used to read `GET /scenes` before the PATCH
  finished (trace: GET 2 ms before the PATCH, Delta `48,16` → `24,16`) and now
  polls the saved placements with `expect.poll`; after typing X/Y the fields
  hold the draft while the tile is still in the old cell (trace: mouse down
  before the 147 ms `PUT (16,1)` finished), so `expectEastAt(x,y)` waits for
  the tile `aria-label` (built from the real `placement.x/y`) after each X/Y
  Enter and before each drag. `retries: 2`, `timeout: 90 s` and
  `expect.timeout: 15 s` did not change; under load the scenario passed 20/20
  with 20 CPU hogs, 25/25 with `--repeat-each=5`, and a temporary 500 ms `PUT`
  delay passed 2/2 (2 failed before the fix). Evidence:
  `.temp/flake-evidence-tail-flake.md` and `.temp/flake-*.log` in the
  workspace; the final full visual run is in the SCENE_TAILS tracker journal
  (§11).

### Baselines

Names encode `<page>-[dnd|dh]-[field]-<en|ru>` (the game token only on game
screens); `snapshotPathTemplate` in `playwright.config.ts` keeps host PNGs in
`tests/visual/__screenshots__/<project>/<spec>/` and plugin PNGs in
`src/games/<id>/tests/visual/__screenshots__/<project>/<spec>/`. A static guard,
`tests/unit/visual-naming.test.ts`, fails on a wrong name, an orphaned PNG, a
screenshot without a baseline and on missing required coverage. Coverage is not
hardcoded in the test: each plugin declares its name segment and required
languages/sections in `src/games/<id>/tests/visual.json`, the host keeps only the
game-agnostic screens — that test, not this page, is the source of truth for
what has to exist.

At the SCENE_TRANSFORM close the set was **266 host PNGs** (desktop 150, mobile
78, tablet 38) and **196 plugin PNGs** (desktop-games 127, mobile-games 61,
tablet-games 8), about 30 MB. SURFACE_TEXTURES added the 14 `scene-texture`
baselines (desktop 8, mobile 2, tablet 4), bringing the set to 280 host PNGs
(desktop 158, mobile 80, tablet 42). SCENE_WORKFLOW adds 8 host baselines, all
desktop (3 D77 resize/knife, 1 D78 door-links dialog, 4 D80 `scene-walls`), and
re-shoots 24 existing PNGs (2 `/docs` map baselines at stage 2, 3 overview
baselines with the door-links button at stage 3, and 19 GM preview/GM-RUN
baselines for R-10 at stage 5: 13 desktop, 4 mobile, 2 tablet). The tracked set
is therefore **288 host PNGs** (desktop 166, mobile 80, tablet 42) and **196
plugin PNGs** (desktop-games 127, mobile-games 61, tablet-games 8), 484 in
total: most screens have a desktop and a mobile baseline, and the host `tablet`
project owns the tablet PNGs (landscape and portrait). Plugin baselines live in
their own folder inside the plugin. The 19 R-10 shots are `gm-run` (desktop 3,
mobile 1, tablet 2), `location-viewer` (desktop 1), `locations` add-scene
(desktop 2), `locations` library (desktop 3, mobile 1), `locations` overview
(desktop 3, mobile 1), `locations-overview` layout (desktop 1, tablet 1),
`locations-overview` tablet (tablet 1) and `scenes-gallery` (desktop 1, mobile
1); the TV `display` baselines and the player set did not change, because R-10
is a GM preview/GM-RUN feature and neither the display payload nor the player
allowlist adapter was modified. The R-10 pass ran the affected 25/25 and a
32/32 regression green; `scene-walls` ran 2/2 with a 38/38 regression; the
door-links scenarios ran 3/3 with a 27/27 regression; `scene-history` ran 3/3
with 34 passed / 1 known `locations-overview` auto-layout flake (retry passed)
/ 0 failed. An existing baseline is replaced, so the count does not change.
`npm run test:visual -- --list` prints 745 tests in 102 files, the HTML report
shows current coverage, and the SCENE_WORKFLOW tracker journal (§11) records
the final full visual run and the re-shot list, so the numbers cannot drift
away from the code.

SCENE_TV adds no new PNG baselines of its own: it re-shoots the existing
baselines that show the TV, previews, library/overview/location viewer,
GM-RUN and the scene editor for the auto-fit frame (4:3 on the TV), the
one-row TV corner, the unified Live indicators (the player's active card is a
ring instead of the old «On screen» text, the library/overview/editor
indicators moved) and the `ChevronLeft` back button. Later (2026-12-22) the
GM-RUN header dropped its `Live: name` / `Not live` scene badge altogether: the
only header indicator is the TV link-status pill `gm-run-tv-status`, and «Show
live» moved to the Initiative panel (`SceneTurnsPanel`). The tracked set stays 288 host PNGs (desktop 166,
mobile 80, tablet 42) and 196 plugin PNGs (484 in total) unless the re-shoot
adds scenarios; the exact re-shot list, the counts and the final full visual
run are in the SCENE_TV tracker journal (§11), and
`npm run test:visual -- --list` prints the current cases.

SCENE_TAILS (D82) also adds no new PNG baselines: it re-shoots one existing
file, `locations-overview-door-links-dialog-desktop-en.png`, because
`scenes.doorLinksDesc` now mentions finishing the reverse side (commit
`c322d3d3`; the door-links scenario ran 3/3 and only that PNG changed). The
tracked set stays 288 host PNGs (desktop 166, mobile 80, tablet 42) and 196
plugin PNGs (484 in total). The `locations-overview` auto-layout/drag flake
fix is test-side and changes no PNG; the final full visual run is in the
SCENE_TAILS tracker journal (§11).

SCENE_ADVANCED (D83) adds **16 new host baselines**: 7 vertex
(`scene-vertex-edit`: desktop 5 — polygon, polygon menu, path, path flags,
arc; tablet 2 — polygon, path), 2 layers (`scene-layers`: desktop, tablet),
3 export (`scene-export`: desktop dialog, desktop PNG dialog, tablet) and 4
templates (`scene-templates`: desktop list, save dialog, duplicate, tablet).
After D83 the tracked set is **304 host PNGs** (desktop 177, mobile 80, tablet 47) plus
196 plugin PNGs — **500** in total. **45 existing PNGs are re-shot**: the
editor's fourth inspector tab and new Scene-panel buttons, the adaptive LOD /
shared label layout in diorama/TV/preview frames with ellipses, arcs, curves
and long labels, and vertex handles replacing the transform frame for
polygon/path/arc; after the D83 docs/UI updates four more frames were re-shot — the `/docs` map (desktop/mobile) and the CSG Subtract result (desktop/tablet), committed separately (`235b22c0`). The exact re-shot list, the full visual run and the final
counts are in the SCENE_ADVANCED tracker journal (§11). The new specs are
`scene-vertex-edit`, `scene-layers`, `scene-export`, `scene-templates` (each
desktop + tablet; 13 tests in 8 files: vertex desktop 3 + tablet 1 with 7
PNGs, layers 2 + 1 with 2 PNGs, export 1 + 1 with 3 PNGs, templates 3 + 1 with
4 PNGs).

SCENE_ADVANCED (D85) adds `scene-stroke-width.spec.ts` (desktop 1) with the
new shared `scene-scratch-helpers.ts` (108; `scene-walls-helpers.ts` 123 now
builds on it) and the `Stroke widths` scratch fixture
(`tests/support/scene-stroke-width.ts` 256, `scene-stroke-width-fixtures.ts`
88). It seeds four wall pairs (`rect`, `ellipse`, `polygon`, closed `arc` at
`width` 1.2 vs 0.24) in a scratch table, checks the TV diorama prism span and
the curved-wall smoothness (miter `join:` on smooth vertices, `cube:` only on
the arc–chord corners, outer-offset q ≤ 1.02; see the VISUAL-FIX notes), flat
`stroke-width` 48 vs 9.6, then the editor field (1.2 on all four forms,
0.24 on the default wall, edit 1.2→0.6 → canvas 24 → PATCH/Save persists 0.6).
The **new host baselines** (3) are
`tests/visual/__screenshots__/desktop/scene-stroke-width.spec.ts/scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png`;
D85 re-shoots **4** existing baselines: `scene-vertex-polygon{,-menu}-desktop-en.png`
(a polygon wall with `role: hazard` now shows the thickness field),
`scene-csg-result-desktop-en.png` (the CSG result has `role: hazard`, so the
field appears there too) and `docs-en.png` (D85 docs map). TV/player/GM-RUN and
other fixtures are unchanged because default widths keep the previous markup.
The tracked set is **312 host PNGs** (desktop 184, mobile 80, tablet 48) plus
196 plugin PNGs — **508** in total; the full run is **761 tests → 757 passed /
4 skipped** (8.9m).

SCENE_ADVANCED (D84) added `scene-token-groups.spec.ts` (desktop 4:
selected/single/menu/mixed) and `scene-token-groups.tablet.spec.ts` (1 tablet)
with `scene-token-groups-helpers.ts` (224) and a temporary “Token groups
workshop” table (T1+T2 in a group, T3/T4 outside, two rectangles). The
**new host baselines** (5) are
`tests/visual/__screenshots__/desktop/scene-token-groups.spec.ts/scene-token-groups-{selected,single,menu,mixed}-desktop-en.png`
and `tests/visual/__screenshots__/tablet/scene-token-groups.tablet.spec.ts/scene-token-groups-tablet-en.png`.
D84 re-shoots **8** existing baselines: five GM-RUN frames (`gm-run` desktop 3,
`gm-run.tablet` 2), the occlusion GM-RUN frame
(`scene-occlusion-gm-run-desktop-en.png`), the editor multiselect frame
(`scene-editor-multiselect-en.png` — mixed-selection hint and disabled group
actions) and the `/docs` map (`docs-en.png`). Editor frames with primitive
groups and the TV/player fixtures are unchanged because token `groupId` never
enters the display/player payload and renderers/occlusion ignore it. The
final tracked set is **309 host PNGs** (desktop 181, mobile 80, tablet 48)
plus 196 plugin PNGs — **505** in total; the full visual run is 760 tests →
756 passed / 4 skipped (8.8m).

The deliberate re-shoot in SCENE_TRANSFORM stage 5 was
`tests/visual/__screenshots__/desktop/scene-csg.spec.ts/scene-csg-result-desktop-en.png`:
after Subtract the result is selected, so the frame now shows the stage-3
oriented frame, four corner handles, the rotate handle and the Transform
section. In SURFACE_TEXTURES the deliberate re-shoot is the `soft`/Bridge set
above (54 existing PNGs, `df2be5d1`) plus the two `/docs` map baselines
(`8d15d306`) — 56 existing PNGs in total. In SCENE_WORKFLOW the deliberate
re-shoots are the two `/docs` map baselines for the v9 description
(`57adfa49`), the three overview baselines with the **Link doors** button and
the new dialog baseline (`aeb7317c`), and the 19 GM preview/GM-RUN baselines
for R-10 (`b276bd42`); the complete list and the full-run counts are in the
SCENE_WORKFLOW tracker journal (§11). In SCENE_TV the deliberate re-shoots are
the baselines that show the auto-fit frame, the one-row TV corner, the unified
Live indicators and the `ChevronLeft` back button — the exact list and counts
are in the SCENE_TV tracker journal (§11). In SCENE_TAILS (D82) the deliberate
re-shoot is the existing door-links dialog baseline for the reworded
`scenes.doorLinksDesc` (`c322d3d3`, one PNG); the full visual run is in the
SCENE_TAILS tracker journal (§11). Never re-baseline a failing test without looking at the
diff.

Updating, only when the layout changed on purpose:

1. `npm run test:visual:update` (or `--update-snapshots` for one spec).
2. Review `git diff --stat -- tests/visual/__screenshots__ 'src/games/*/tests/visual/__screenshots__'` and the PNGs themselves.
   On failure Playwright leaves `<name>-expected.png`, `<name>-actual.png`,
   `<name>-diff.png` and `trace.zip` in `test-results/visual/<test>/`
   (`npx playwright show-trace …`).
3. Commit sources and baselines together. Never re-baseline a failing test
   without looking at the diff — that diff is the signal the suite exists for.

A trap for small changes: Playwright rewrites a baseline only when the
comparison fails. A shot whose diff stays under `maxDiffPixelRatio: 0.002`
passes and keeps its old PNG, so a new badge, an icon button or a one-word
label can leave a stale baseline behind — the run is green, the PNG is old.
With the bare `--update-snapshots` flag Playwright updates failed snapshots
only; use `--update-snapshots=all`, or delete the stale PNG by name before the
run. Afterwards `git diff --stat` on the screenshots must show the expected
PNGs: a deliberate UI change that moved no baseline did not actually update it.

Baselines are sensitive to the OS and fonts: capture and compare them in one
environment (Linux, ideally the official Playwright Docker image matching
`npx playwright --version`). A diff "out of nowhere" usually means a different
OS or missing fonts.

### AI review of screenshots

**Status: disabled by default.** The VLM workflow is not part of the normal
visual loop; run it only on an explicit request. The script, tests and npm
command are kept for manual use. The deterministic checks below stay active.

When run manually, `scripts/visual-ai-review.mjs` sends screenshots to an
OpenAI-compatible vision model and writes a compact text report. It supplements
the pixel comparison; it does not replace it. Use it to triage failed
comparisons and to sweep existing screens for anomalies, then open the PNG with
its finding instead of every image in the run.

- Configuration (environment; CLI flags win): `DCS_VLM_API_URL` /
  `OPENWEBUI_API_URL`, `DCS_VLM_MODEL` / `OPENWEBUI_MODEL`, optional
  `DCS_VLM_API_KEY` / `OPENWEBUI_API_KEY` (or `--api-key-env NAME`) and
  `DCS_VLM_PROVIDER` / `LLM_PROVIDER`. The key is sent only in the
  `Authorization` header and is never logged or written to the report. The
  current test stand uses `OPENWEBUI_API_URL=http://<vlm-host>:1234/v1`,
  `OPENWEBUI_MODEL=qwen/qwen3-vl-8b`, `LLM_PROVIDER=openwebui`; the 3090 stand
  adds its key to `OPENWEBUI_API_KEY`.
- `npm run test:visual:ai` reads `test-results/visual` in `triage` mode: it
  pairs `<name>-actual.png` with `<name>-expected.png` and, when present,
  `<name>-diff.png`. A failed test that left only an actual screenshot is
  reviewed in `sweep` mode. `--mode sweep --dir <path>` reviews every PNG in a
  directory without a baseline (the committed baselines are valid input; this
  never rewrites them). `--dry-run` writes `request-preview.json` without
  calling the model.
- Output: `test-results/ai-review/report.md` (compact, for the agent/human) and
  `report.json` (full findings). `--limit`, `--grep`, `--min-severity`,
  `--concurrency` and `--timeout-ms` control the run. A cached result is reused
  while the image stat, model, prompt version and resize limit do not change;
  `--no-cache` disables it.
- A model verdict is a candidate, not a gate. Verify `regression`/`uncertain`
  findings against the actual PNG, the DOM or the test, and never update a
  baseline on the strength of the report alone. `--fail-on-flag` opts into a
  non-zero exit for flagged results; by default only per-case request/parse
  errors fail the run (`--allow-errors` keeps the partial report and exits 0).
- Deterministic checks stay in the specs: `expectNoBrokenImages` and
  `expectNoHorizontalOverflow` run without a model and fail on a broken image or
  a page that overflows horizontally; `basic-pages.spec.ts` runs the broken-image
  check on every core page in en and ru.
- The model host receives the image itself. Point `--mode sweep` at fixture or
  test screenshots, or at a host you trust with the data; do not send real user
  screens off-site without permission.

### Connect baselines

`tests/visual/connect.spec.ts` captures the LAN `/connect` page in the desktop
and mobile projects: light en/ru, dark and warm. `tablet.spec.ts` adds the
1024×768 en/ru shots. The page builds the QR and text link from the server's
LAN address; `scripts/visual.sh` starts the visual server with a fixed
`DCS_CONNECT_URL=http://192.168.1.20:3000`, so the baselines do not depend on
the container/stand IP or the random port.

`/connect` is gated: in public HTTPS it returns 404, so the visual run starts a
second temporary server with `DCS_LAN=1` (`DCS_VISUAL_LAN_BASE_URL`) and a
separate data directory. `openApp` routes `/connect` to that server;
`connect.spec.ts` also checks the public 404 on the main server and that the
page hydrates as a guest (`Sign In` in the header and the version in the
footer). In a real installation the address is computed from
`os.networkInterfaces()` or set by `DCS_CONNECT_URL`. Update the PNGs with
`npm run test:visual:update -- --grep connect` in a separate `test(visual)`
commit.

**Deployment id in the visual harness.** `scripts/visual.sh` builds and starts
with the same `DCS_GIT_COMMIT=0000000` (and `DCS_GIT_BRANCH=visual`,
`DCS_BUILD_DATE=`). Next uses `deploymentId` in the RSC/asset `?dpl=`; if
`next build` sees a different id from `next start`, the force-dynamic pages
(`/connect`, `/share`, `/display`) return server HTML but never hydrate — no
`/api/version`, no `/api/auth`, no console error. `--skip-build` therefore
requires a `.next` built with the same id (the script checks the `/connect`
client-reference manifest for `dpl=0000000` and stops otherwise); a plain
`npm run verify` build on a checkout without `.git` is not suitable for
`--skip-build`. The production archive is consistent: `release.mjs` passes
`DCS_GIT_COMMIT` to `next build` and `start.js` restores it for `next start`.

### Docs baselines

`tests/visual/docs.spec.ts` captures two public `/docs` screens in the desktop
and mobile projects: the documentation root (the map from `docs/README.md`) and
one long article, `/docs/architecture` (sidebar, table of contents, code blocks
and the scroll container). That is four PNGs under
`tests/visual/__screenshots__/{desktop,mobile}/docs.spec.ts/`:
`docs-en.png` and `docs-architecture-en.png`.

The pages are rendered from `docs/*.md`, so a documentation edit can change the
article baseline (and a map row in `docs/README.md` the docs root baseline) even
when no component code changed. In SCENE_WORKFLOW the two map baselines were
re-shot at stage 2 (`57adfa49`) once the v9 map row was in place, while the
final documentation pass edits `docs/system/scene.md`, `docs/decisions.md`,
`docs/testing.md`, ADR 0009/0013 and `CHANGELOG.md` only — `docs/README.md`
map rows and `/docs/architecture` are unchanged, so the four docs baselines
stay current; if a later edit touches the map, re-shoot with `--grep docs`:

- `scripts/visual-changed.mjs` maps a `docs/` diff to the `docs` spec (and
  documentation code under `src/app/docs/`, `src/lib/docs/` to the same spec);
- after a docs change, run `npm run test:visual:update -- --grep docs` (or the
  whole update on the stand), review the four PNGs, and commit them as a
  separate `test(visual): обновить эталоны docs …` commit — never mixed with
  sheet baselines;
- `docs:check` and the docs unit tests (`docs-integrity`, `docs-meta`,
  `docs-links`, `docs-decisions`, `docs-api`, `docs-manifest-examples`) do not
  look at pixels; a green docs gate does not mean the docs screenshot is
  current.

### Spec map

| Spec | Covers |
| --- | --- |
| `pages.spec.ts` | Login (sign-in, registration, recovery), dashboard, `/demo`, settings, creation wizard, import dialog and the post-import creation review |
| `tables.spec.ts` | `/tables` list (en/ru/empty), the creation wizard, invite code/QR, `/join` confirmation and a real join; the GM table (overview, roster search, notes, journal, read-only sheet) and the player table; the owner table-export dialog and the **Backup All** download (5.0 envelope with owner tables); axe on the table screen |
| `sheet-tables.spec.ts` | "Tables (N)" in the sheet header: owner-only table list, multi-table warning and links back to the tables |
| `reset-password.spec.ts` | `/reset-password`: the unavailable-email state and the request form (mail status mocked) that follows the sign-in layout |
| `import-i18n.spec.ts` | Import errors come from parser reason codes in both languages; Russian diagnostics never leak into the English UI |
| `import-drop.spec.ts` | JSON import by drag-and-drop: on the dashboard import tile and in the dialog's drop area |
| `basic-pages.spec.ts` | Guest header, adaptivity, compact vs normal sheet view, the default view (no inputs or per-block buttons), the «Редактировать»/«Готово» toggle labels, cross-tab sync, functional checks without PNGs |
| `smart-back.spec.ts` | Header back arrow from the navigation trail: hidden on the dashboard and after arriving from it, shown on sheet history and after admin tab switches, preserved by reload, parent fallback on a cold entry |
| `creation.spec.ts` | UI sign-in and the guest draft → account flow, including a sign-in on the same `/login` page that must not send the guest back to the creation wizard |
| `session-return.spec.ts` | `?next=` after sign-in: a sheet link returns to the sheet, while stale `/new` and `/demo` targets fall back to the dashboard |
| `dialogs.spec.ts` | Host-level dialog geometry only (centered, inside the viewport); the dialog screens themselves live with the games |
| `themes.spec.ts` | Light / dark / warm themes; game-theme opt-in and the default core palette |
| `user-menu.spec.ts` | Profile menu (user, admin, RU), display settings, 80% UI scale, 140% text + 150% UI at 390 |
| `admin.spec.ts` | `/admin/users`: list, create/edit/block/delete dialogs, sheet statuses, access panel; `/admin/manage`: games & editions |
| `connect.spec.ts` | LAN `/connect` in light, dark and warm themes, en/ru: QR, text URL, steps and warning; public HTTPS returns 404; `DCS_CONNECT_URL` fixes the address so QR/baselines do not depend on the stand IP/port |
| `share.spec.ts` | Guest read-only share link (no edit toggle, no Add, read-only notes/tools), optional history tab, invalid link, owner dialog |
| `history.spec.ts` | Character history timeline, empty state, and DH1/DH2 label/code checks |
| `robustness.spec.ts` | Load failures: not-found and retry screens |
| `i18n-raw.spec.ts` | No raw translation keys in the rendered UI |
| `language.spec.ts` | First-frame language: server-rendered `lang`/strings for cookie and `Accept-Language`, switch without reload, profile save |
| `tablet.spec.ts` | Tablet 1024×768 screens, landscape and portrait: dashboard, tables, settings, new, admin, archive, share, connect |
| `a11y.spec.ts` | axe gate on the key host screens (including `/connect`), the D&D 5e and both Dark Heresy sheets in view and edit modes (desktop and mobile; zero unnamed icon buttons), plus the Russian locale and the dark/warm dashboard (accent contrast); fails on `serious`/`critical` |
| `layout-width.spec.ts` | Content cap (1760px, centered) and card grid: five columns at 1760+, four at 1440, three at 1024, two at 768, one at 393 |
| `mid-band.spec.ts` | The 641–767 phone band: dashboard cards use the phone layout (actions row `space-between`, 8 px gap, no overflow) at 641 and 767 with new baselines `dashboard-641-en.png` and `dashboard-767-en.png`; 390 stays on the phone layout and 768/1024/1440 render the regular card without `compact-mobile-card` |
| `character-order.spec.ts` | Drag-and-drop card order with the keyboard, `PUT /api/characters/order`, persistence after reload; restores the original order afterwards |
| `a11y-touch.spec.ts` | Touch target sizes of the compact shell, the `/connect` address link/home button and sheets below 768 px |
| `admin-mail.spec.ts` | `/admin/mail`: settings, queue and delivery states |
| `archive.spec.ts` | `/archive`: archived sheets, restore, delete and trash purge; archive/trash cards reuse the dashboard `CharacterCard` view and `PartyCard`; the **Tables** tab (owner and player cards, tab counts, restore, move to trash, clear archive, clear trash, `?tab=` deep links) and the read-only `/tables?archived=1` view |
| `table-archive.spec.ts` | owner archives an active table from `/tables` through the confirmation and restores it from `/archive` (end-to-end); the archived table screen is read-only with the banner and no invite action, desktop and mobile |
| `docs.spec.ts` | Public `/docs`: the root map, one long article (`/docs/architecture`) with sidebar, table of contents, code blocks and its own scroll container, and the `docs-back-to-top` button. The four PNG baselines (`docs-en.png`, `docs-architecture-en.png` in desktop and mobile) are rendered from `docs/*.md`, so a documentation edit can change them — update them in a separate `test(visual)` commit (see *Docs baselines* below) |
| `scene-transform.spec.ts`, `scene-transform.tablet.spec.ts` | The transformed scene (9 tests, 15 new PNGs): group selection with the world frame/handles/rotate and neutral Transform fields, numeric Apply with reload, a single transformed shape, rotate with Shift 15°/undo/Reset, resize in world vs local axes, TV flat/skew/diorama, read-only mobile viewer/TV, and the tablet 340 px panel with Apply and the applied canvas; the fixture stays `off` in SURFACE_TEXTURES; details and final counts are in the SCENE_TRANSFORM tracker journal |
| `scene-texture.spec.ts`, `scene-texture.tablet.spec.ts` | Surface textures (6 tests, 14 new PNGs): TV flat Off/Soft/Strong after PATCH and reload, diorama Soft/Strong, skew Soft; the editor's Surface texture Select (enabled while the location locks the background), Strong save/reopen and unchanged tokens/labels/portals; mobile player screen and read-only viewer at Strong; tablet 340 px panel with the Select/hint inside, canvas Soft → Strong and TV flat; checks for `data-texture`, declared patterns and unique ids, world-coordinate pattern of matrix shapes, readable token labels and paper zone/marker halos (`tokenLabelHalo`), no raw keys, no overflow and axe; details and final counts are in the SURFACE_TEXTURES tracker journal |
| `email.spec.ts` | Email sign-in, verification and the second-factor screen |
| `freshness.spec.ts` | Dashboard reload, ETag revalidation and cross-tab updates |
| `maintenance.spec.ts` | Maintenance probe, the maintenance screen and the return to the app |
| `narrative-preview.spec.ts` | Note tabs: narrative preview and switching |
| `sandbox.spec.ts` | The shipped sandbox plugin's sheet through the host: default view, Add in view (an empty Add sends no PUT), edit mode, autosave and the mobile sheet |
| `second-factor.spec.ts` | Two-factor sign-in: challenge, recovery code and expiry |
| `sheets-swipe.spec.ts` | Swipe-to-close for the right-hand sheets on mobile |
| `tools-menu.spec.ts` | Header tools menu: export, backup and the guest/full menu |

Game sheets are hosted by the plugins, not by `tests/visual`. The plugin owns
its specs, its baselines and the list of what they cover; the per-plugin
coverage lives in the plugin's own docs (`src/games/<id>/README.md`, section
`Tests`). The host keeps only host screens and host fixtures.

Tests that only make sense in one project are tagged `@desktop`/`@mobile` and
filtered with `grepInvert`, so the report has no skipped duplicates.
`npm run test:visual:fast` (`@fast`) is the iteration subset; `--list` prints
the current cases.

### Other suites (outside the gate)

These run by hand against a built server and are not part of `npm run verify`:

- `npm run test:perf` — Playwright with `playwright.perf.config.ts`: LCP 4 s,
  CLS 0.1, first input 500 ms, per-route JS budgets (`/login` 2,3 MB,
  `/demo` 2,76 MB = факт + 10 %), INP листа ≤ 200 мс, immutable-вендор,
  Excel worker и long task экспорта 60 строк; артефакты в
  `.perf-results/<stamp>/` (`perf-web.json`, `summary.json`,
  `perf-web.log`), `--assert` для гейта;
- `npm run bench` — Vitest benchmarks of normalize/derive/Excel/storage and the dense diorama (`tests/bench/diorama.bench.ts`);
- `npm run test:load` — autocannon scenarios (read list, save, parallel save,
  mixed, login storm, share page); report-only unless `--assert` is passed;
- `npm run test:race` — four HTTP race scenarios (parallel registration,
  parallel writes to one sheet, logout during writes, delete during writes);
  report-only unless `--assert`;
- `npm run demo` — record the README demo from `tests/demo/`, assemble the
  local MP4 and the `docs/media` GIF/poster with ffmpeg; see
  [development.md](development.md#demo-recording);
- `npm run test:dev`, `npm run test:stand` and `npm run test:lan` —
  hydration/health, remote stand smoke and the LAN login e2e;
  `npm run check:build-id -- <url>` — the build-id contract;
- `scripts/kit-smoke.mjs` — L1 kit smoke through the kit's own runtime; it runs
  in the portable-kits CI matrix and locally (see
  [Portable kits CI and kit-smoke](#portable-kits-ci-and-kit-smoke)).

### WebKit and Firefox (engine smoke)

`npm run test:webkit` / `test:firefox` run the functional
`tests/visual/basic-pages.spec.ts` (desktop, 1440×900) in Playwright WebKit —
the engine behind Safari — or Firefox/Gecko. `npm run test:engines` runs both
projects. They take no screenshots and do not enlarge the Chromium PNG matrix:
[playwright.engines.config.ts](../playwright.engines.config.ts) imports the base
config and adds separate `desktop-webkit` and `desktop-firefox` projects. The
runs need `npx playwright install webkit firefox`.

WebKit does not send `Secure` cookies over plain HTTP, so `test:webkit` and
`test:engines` start the temporary server with `DCS_COOKIE_INSECURE=1`
(`--insecure-cookies`). `test:firefox` keeps the production cookie flags, as do
the default Chromium runs; do not use that flag for a production-cookie check.

This is an engine-level smoke, not Safari or Firefox: Playwright builds are not
stock desktop browsers and provide no macOS/iOS Safari UI, Apple system fonts,
extensions or device features. It tests layout, JavaScript, storage, focus and
the authenticated flow, but pixel-level Safari/iOS or stock-Firefox checks still
need the real browser.

### Limits

- Pixel comparison does not judge meaning: a "correct" baseline can come from an
  already broken layout. Review the first run by eye.
- Not every state is covered (tooltips, long names, empty lists, API errors);
  extend the suite as bugs appear.
- Baselines are binary and grow with the matrix; if the set outgrows a few
  hundred megabytes, Git LFS is the escape hatch.
- A full run is sequential within a file and takes several minutes even with
  four workers — the price of stable screenshots. Use `--skip-build` and
  `--grep` for iteration.

## RC-FIX (0.57.1-rc.2)

The owner-review batch (RC-1…RC-17) added **7 host unit files** (777 total in
`tests/unit`; `test:layout` passes 777), kept 108 plugin unit files and added
no new test-layout exception: the full unit run is **890 files / 7 697 tests**
(888 passed, 2 skipped; 7 694 passed, 3 skipped), with the RC-FIX suites:

- party v5 and locations: `tests/unit/data-upgrade-parties*.test.ts` (32 files
  / 336 tests), `tests/unit/parties/party-v5-record.test.ts` (renamed from
  party-v4), `tests/unit/api/parties-player-locations.test.ts` (6),
  `tests/unit/api/parties-scenes-visible.test.ts` (8), `LocationDialog` tests,
  `tests/unit/api/party-docs.test.ts` (5; Markdown round-trip),
  `tests/unit/api/auth-pre-consent.test.ts` (5.10);
- export/portable/OpenAPI: `tests/unit/export/format.test.ts`,
  `tests/unit/export-completeness.test.ts`, `tests/unit/transfer-portable-v56`
  / `v59` fixtures extended with `visibleToPlayers`, `api/import-archived`,
  `openapi-scene-v11`, `openapi-equivalence` (canonical hash
  `36b3440a769fe7dc1f7eecf08009a9c746b2c76fcbc6e1791559b1e077ad4786`), and
  `docs-api` (API 1.17.0 endpoints);
- viewer/location/notes: `tests/unit/scene/scene-viewer.test.ts` (12),
  `scene-viewer-pan` (6), `scene-viewer-views` (5),
  `tests/unit/parties/location-viewer.test.ts` (7, composite/portals/focus),
  `tests/unit/scene/location-composite.test.ts` (from the player-location
  work), `tests/unit/narrative.test.ts`, `tests/unit/ui-kit.test.ts` (36),
  `tests/unit/docs-decisions.test.ts` (D1–D90), `i18n-split-equivalence`
  (2 203 keys), `tests/unit/api/display-member-name.test.ts`,
  `tests/unit/scene/skew-content-bounds.test.ts`.

Visual suite: **86 host specs** (+3: `scene-viewer-views` desktop/tablet,
`player-scenes` location case) and **31 plugin specs**, with the same 6
projects; `tests/visual/location-viewer.spec.ts` and `.tablet.spec.ts` were
rewritten for the composite map (portals are `scene-portal-marker` divs,
zoom/fit in the shared footer, scene click by cell rectangle), and
`tests/visual/player-scenes.spec.ts` adds the player composite without tokens.
`tests/visual/texture-helpers.ts`/`transform-helpers.ts` open the scene viewer
through the location deep link and scope canvas assertions to the active
`scene-viewer`; `scene-history` clicks the Hall area of the composite instead
of a tile. `tables.spec` checks the `5.10` export envelope; `scene-arena` and
`scene-occlusion` assert that player allowlist scenes carry no tokens (the TV
display payload still does). New baselines: `player-location-viewer-desktop-en`
and `table-gm-note-view-en`; re-shot: `location-viewer-desktop-en` (composite),
`location-dialog-custom-en` (visibility switch), `player-scenes-desktop-en`
(no token count/locations block). The final full run (`--update-snapshots=
changed`) passed **806 passed / 4 skipped of 810** in 9.0 min with **0 failed**
and **523 PNG baselines** (322 host + 201 plugin; 5 changed/new); the other
editor/viewer/sheets/GM-RUN baselines did not change. The run and counts are
also in the tracker journal §11.

**Follow-up 0.57.1-rc.3 (D91, air toggle and TV placeholder):** one more host
unit file — `tests/unit/scene/gm-run-tv-status.test.ts` (6 tests: «Live»/«Not
live» toggle, `aria-pressed`, `title` link hint, read-only status) — brings the
host set to **778** files; `gm-run-header-occlusion`, `scene-panel-texture`,
`scene-panel-actions`, `scenes-on-air` and `i18n-split-equivalence` (2 202
keys) are updated. Visual: new `tests/visual/scene-air.spec.ts` (editor Scene
tab + library card toggle, TV placeholder; new baselines
`display-empty-desktop-en.png`, `scene-air-editor-desktop-en.png`); `gm-run.spec`
covers preview switching → toggle off → TV placeholder → on and
`gm-run-off-air-desktop-en.png` is re-shot; `gm-run.tablet`, `scene-arena`,
`scene-editor`, `scene-occlusion` and the GM-RUN/editor frames that show the
air badge are re-shot in the full pass (`--update-snapshots=all`), recorded in
the journal §11.

**Follow-up 0.57.1-rc.4 (D92, «Экран стола» on every tab):** no new host unit
file — `tests/unit/link-components.test.ts` gains 6 `DisplayLinkBox` role
cases (player hidden without a link, player active without management, GM
issue/active/read-only/archived) — host units stay **778** files, the unit
suite is **891** files / **7 711** tests (7 708 passed / 3 skipped). Visual:
new `tests/visual/table-display-link.spec.ts` (3 tests: GM scratch — block on
all 8 tabs, issue from Settings, reissue/revoke from Journal, block persists
on Scenes; GM demo — block on all 8 tabs with «Create link»; player — active
link on all 6 tabs without management) with new baselines
`table-gm-display-link-journal-en.png` and
`table-player-display-link-overview-en.png`; `table-archive.spec` asserts the
archived GM block is read-only on desktop and mobile (no stored link →
`data-state="none"`, disabled «Create link», no management); `tables.spec`
asserts the player table without an active link has no block; `locations.spec`
masks the ephemeral display URL on the now-visible overview block. Full pass
(`--update-snapshots=changed`, clean `npm ci`) — **810 passed / 4 skipped /
0 failed** (9.1m), **528 baselines** (327 host + 201 plugin; 2 new + 28
re-shot: GM table tabs overview/characters/notes/journal/members/settings,
archived desktop+mobile, location library/overview/add-scene/layout/resize
desktop+dark+warm+mobile+tablet, scene galleries editor/arena/player/duplicate,
tablet `table-scenes` 768/820/834). The run and counts are in the journal §11.

**Follow-up 0.57.1-rc.5 (D93, restored unsaved edits merge and minimal D&D
patches):** new plugin unit file
`src/games/dnd5e/tests/unit/sheet-patches.test.ts` (16: minimal
progression/spells/combat diffs, untouched spellcasting entries, attack
normalization) and 7 new `tests/unit/unsaved-store.test.ts` cases (`base`
parsing, legacy entry drop, `pickBaseValues`, `mergeRestoredPatch` — independent
edits apply, server-changed spell levels/XP kept, already-applied skipped)
bring the unit suite to **892** files / **7 734** tests (7 731 passed /
3 skipped); `tests/unit/i18n-split-equivalence.test.ts` pins **2 203** keys (EN
`868f65437f2f5b4e71ff3d6207e0df7e232837f53eada6ecf7f98b2da9581099`, RU
`47fbab95efd988a50ae1f0cd30e9518a26a338452817183d7d3f7fd80d4f6b5e`).
Visual: new `src/games/dnd5e/tests/visual/unsaved-restore.visual.spec.ts`
(1: an old broad spell patch with stale `spellSlots` applied over the server's
new slot levels keeps levels 1–2 and applies only the spell edit);
`src/games/dh1/tests/visual/unsaved.visual.spec.ts` is now 3 tests (same-field
name conflict keeps the server name and shows the partial warning; an
independent name edit applies over an external `quirk`). The full pass
(`--update-snapshots=changed`, clean `npm ci`) — **812 passed / 4 skipped /
0 failed**, **528 baselines unchanged** (the change is behaviour/copy only;
`common.unsavedRestoreDesc` is not on any baseline); the run and counts are in
the journal §11.

**Follow-up 0.57.1-rc.6 (D94, walls block tokens and cover them with X-ray off;
tokens on a 0.25 grid):** new host unit files
`tests/unit/scene/scene-token-placement.test.ts` (13: quarter-step validation,
legacy 0.5 acceptance, wall-capsule clearance, `moveToken`/`addToken`/size/
duplicate wall avoidance, rigid selection shift, `makeToken` snap) and
`tests/unit/scene/wall-occlusion.test.ts` (8: flat/skew `wall-overlay` layer,
diorama cinematic order for behind/on-wall/front tokens, focused aura,
`DioramaSvg` object order); `scene-editor-canvas-occlusion` follows the raw
pointer drag (quarter-cell result). The core unit suite is **894** files / **7 755** tests (7 752 passed / 3 skipped). Visual: new
`tests/visual/scene-token-walls.spec.ts` (2 tests: GM-RUN X=6 → 6.25, drag into
the wall holds, drag across lands on 4.25; TV cinematic diorama order and flat
`wall-overlay` with a legacy on-wall token); `scene-occlusion.spec.ts` adds
the flat-cinematic overlay assertion/order check and the
`scene-occlusion-tv-flat-cinematic-dark-en.png` baseline. Full pass
(`--update-snapshots=changed`, clean `npm ci`) — **813 passed / 4 skipped /
0 failed** (1 flaky retried: D&D mobile theme font), 9.1m; **532 baselines**
(331 host + 201 plugin; **4 new, 0 re-shot**: `scene-occlusion-tv-flat-cinematic-dark-en.png`,
`scene-token-walls-{gm-run,tv-diorama-cinematic,tv-flat-cinematic}-desktop-en.png`;
`scene-occlusion-tv-cinematic-dark-en.png` is unchanged). `npm run verify` — exit 0 (894 unit files: 892/2; 7 755 tests: 7 752/3; smoke 100/100); deadcode 4 084 exports (test-only 225/225); dedupe **115 clones / 2 138 lines** (ceiling 116 / 2 150, tightened this release); `test:layout` 780 unit files. Unit and full-pass counts are in the journal §11.

**Follow-up 0.57.1-rc.7 (D95, location overview sidebar tabs):** no new host
unit file; `tests/unit/parties/location-map-overview.test.ts` adds a
tab-switching case and retargets the Live-status check to the scenes tab panel
(+1 test); `tests/unit/i18n-split-equivalence.test.ts` pins **2 204** keys (EN
`b1aec490a32aa4291f2a2d120da299551992acc1648f0eb5d9504039325f756d`, RU
`06ac61aba9b8ae12955b8051775a0369ecc8a4c63fb7e3ffca56c1d6b1baf153`;
+`scenes.locationPanelTabs`). Visual: `location-label-helpers.ts` adds
`openLocationPanel` and `expectLocationListsReadable` switches tabs (checking
both lists and restoring the scenes tab); `locations.spec.ts` opens the
transitions tab for its portal assertions and adds the new
`locations-overview-portals-desktop-en.png` baseline; `locations-overview.spec.ts`
(portal scenario), `scene-door-links.spec.ts` (+ helper),
`scene-door-links.tablet.spec.ts` and `locations.tablet.spec.ts` open/expect
the tabs. Full pass (`--update-snapshots=changed`, clean `npm ci`) — **814
passed / 4 skipped / 0 failed** (9.1m); **533 baselines** (332 host + 201
plugin; **1 new + 11 re-shot**: `locations-overview-portals-desktop-en.png`,
`locations-overview-{desktop,dark,warm,mobile,tablet}-en.png`,
`locations-overview-layout-{desktop,tablet}-en.png`,
`locations-overview-resize-desktop-en.png`,
`locations-overview-door-links-dialog-desktop-en.png`, `locations-add-scene-{dark,warm}-en.png`;
the four library frames re-shot byte-noise by `--update-snapshots=all` in the
targeted run were reverted to HEAD). The core unit suite is **894** files /
**7 756** tests (7 753 passed / 3 skipped); `npm run verify` — exit 0 (894
unit files: 892/2; 7 756 tests: 7 753/3; smoke 100/100; deadcode 4 084
exports, test-only 225/225; dedupe 115 clones / 2 137 lines, ceiling 116 /
2 150; `rc7-final-verify.log`). Unit and full-pass counts are in the journal
§11.

**Follow-up 0.57.1-rc.8 (D96, one card template for GM and player):** new host
unit file `tests/unit/parties/player-location-preview.test.ts` (3: token-free
composite from the allowlist detail, empty location without a request plus the
empty state, failed load) and 2 new player-audience cases in
`tests/unit/parties/location-card.test.ts` (shared template without GM controls,
preview vs open separation, menu suppressed) — the unit suite becomes
**895** files / **7 761** tests. Visual: `player-scenes.spec.ts` checks the
unified location card (`data-audience="player"`, composite preview ready with
no tokens/portals, no GM menu/map, no GM `location-card` test id) and opens the
player location viewer from the preview; `player-scenes-desktop-en.png` is
re-shot (no new baseline; GM frames unchanged). `npm run verify` — exit 0
(895 unit files: 893/2; 7 761 tests: 7 758/3; smoke 100/100; deadcode 4 087
exports, test-only 225/225; dedupe 115 clones / 2 137 lines, ceiling 116 /
2 150; `rc8-final-verify.log`; `test:layout` 781 unit files). Full visual
(`--update-snapshots=changed`, clean `npm ci`) — **814 passed / 4 skipped /
0 failed** (9.1m); **533 baselines** (332 host + 201 plugin; 0 new, 1 re-shot:
`player-scenes-desktop-en.png`). Unit and full-pass counts are in the journal
§11.

**Follow-up 0.57.1-rc.9 (D97, TV screen on a phone at UI scale below 100%):**
`tests/unit/viewport.test.ts` pins `ROOT_VIEWPORT` (`minimumScale: 1`,
initial 1, maximum 5, user-scalable) — 24 tests; `tests/visual/display.spec.ts`
adds the phone scenario `телефон: масштаб интерфейса 60% заполняет экран в обеих
ориентациях`: `ui-scale=0.6`, viewport meta assertions, `visualViewport.scale
=== 1`, shell and `display-screen` filling the viewport in portrait and
landscape (839×412 after `setViewportSize`), no horizontal overflow, and two
new baselines `display-tv-mobile-ui-scale-60-en.png` (412×839) and
`display-tv-mobile-landscape-ui-scale-60-en.png` (839×412). `npm run verify` —
exit 0 (895 unit files: 893/2; 7 762 tests: 7 759/3; smoke 100/100;
deadcode 4 088 exports, test-only 225/225; dedupe 115 clones / 2 137 lines,
ceiling 116 / 2 150; `rc9-final-verify.log`; `test:layout` 781 unit files).
Full visual (`--update-snapshots=changed`, clean `npm ci`) — **815 passed /
4 skipped / 0 failed** (9.2m); **535 baselines** (334 host + 201 plugin; 2 new,
0 re-shot). Unit and full-pass counts are in the journal §11.

**Follow-up 0.57.1-rc.10 (D98, DH1/DH2 weapon add buttons under headings):**
visual-only fix in both DH equipment sections; `section-sdk.test.ts` regexes
(`!readOnly && <Button data-testid="add-melee-weapon" …>`) still pass in both
games, and `section-sdk`/`section-drag` unit files pass (23 tests). The DH1/DH2
visual equipment frames with the add buttons are re-shot; unit counts stay
895 files / 7 762 tests. `npm run verify` — exit 0 (895 unit files: 893/2;
7 762 tests: 7 759/3; smoke 100/100; deadcode 4 088 exports, test-only 225/225;
dedupe 115 clones / 2 137 lines, ceiling 116 / 2 150; `rc10-final-verify.log`;
`test:layout` 781 unit files). Full visual (`--update-snapshots=changed`, clean
`npm ci`) — **815 passed / 4 skipped / 0 failed** (9.2m); **535 baselines**
(334 host + 201 plugin; 0 new, 8 re-shot: DH1 editing ×2, locale ×2, sheets ×3
(desktop + mobile), DH2 mobile sheets ×1). Unit and full-pass counts are in the
journal §11.

**Follow-up 0.57.1-rc.11 (D99, carry zone load bar / breakdown / «How it
works»):** DH1/DH2 `carry.test.ts` +1 each (breakdown: all armour slots,
equipped weapons only, inventory × quantity without «lost»; total equals
`carriedWeight`); new `tests/unit/carry-summary.test.ts` (5: segment widths
from Carry, legend and free, overload marker at 45/52 + hatch + badge, empty,
popover content, notes editing); new `tests/visual/dh-carry.spec.ts` (DH1 +
DH2, dark EN, seeded 12/5/21 = 38/45 kg and 14/9/29 = 52/45 kg: bar/legend/
free, popover with live Strength/Toughness examples and formula, overload
marker/hatch; 6 new baselines; the shared host spec is listed in `GAME_MENTION_ALLOWANCE`
because both editions use one component) and the DH inventory frames re-shot
(7: DH1 editing inventory ×2, locale inventory ru, sheets inventory en; DH2
sheets inventory en, mobile inventory, tablet compact). Full visual
(`--update-snapshots=changed`, clean `npm ci`) — **816 passed / 1 flaky /
4 skipped / 0 failed** (9.2m; the flaky `creation.spec` auth scenario passed on
retry, unrelated); **541 baselines** (340 host + 201 plugin; 6 new, 7 re-shot).
`npm run verify` — exit 0 (896 unit files: 894/2; 7 769 tests: 7 766/3;
smoke 100/100; deadcode 4 088 exports, test-only 225/225; dedupe 115 clones /
2 137 lines, ceiling 116 / 2 150; `rc11-final-verify.log`; `test:layout` 782
unit files). Unit and full-pass counts are in the journal §11.

**Follow-up 0.57.1-rc.12 (D100, carry texts):** `tests/unit/carry-summary.test.ts`
updated (popover carries the weight composition, no bottom hint, modifiers note
explained); `tests/visual/dh-carry.spec.ts` asserts the composition in the
popover, the edition's own rounding line and the absence of the other edition's
name, plus the modifiers note; the 6 `dh-carry` baselines are re-shot (the DH
inventory frames stay unchanged: the edits are below their 819 px crop). Full
visual (`--update-snapshots=changed`, clean `npm ci`) — **817 passed / 4 skipped
/ 0 failed** (9.2m); **541 baselines** (340 host + 201 plugin; 0 new, 6
re-shot). `npm run verify` and `test:visual` share the remote `/work` runner —
run them sequentially, never in parallel (a concurrent `npm ci` replaces
`node_modules` mid-run). `npm run verify` — exit 0 (896 unit files: 894/2;
7 769 tests: 7 766/3; smoke 100/100; deadcode 4 088 exports, test-only 225/225;
dedupe 115 clones / 2 137 lines, ceiling 116 / 2 150; `rc12-final-verify.log`;
`test:layout` 782 unit files). Unit and full-pass counts are in the journal §11.

## Pre-deploy gate

`npm run verify` runs [`scripts/predeploy.sh`](../scripts/predeploy.sh):

1. lockfile check (`npm ci --dry-run`);
2. line endings: LF in the index and the working tree (`npm run eol:check`);
3. Prettier check;
4. ESLint, plugin boundaries, core purity and reverse imports; the systems gate
   (`npm run systems:check` — imports between all fifteen systems, cycles
   and file budgets; eleven systems are enforced today: storage, kernel, scene,
   display, parties, characters, identity, admin, mail, transfer, api-contract;
   ui-kit, games, compliance and engineering-meta are documented and covered by
   their own gates); regenerate the plugin
   registry/dictionaries from the manifests (the files are not tracked); build
   icons (`npm run icons:build`) and check the UI kit docs
   (`scripts/ui/kit-doc.mjs --check`); check that `docs/meta.json` matches the
   map in `docs/README.md`; validate `CHANGELOG.md` headings, the current
   version section and relative links (`scripts/changelog.mjs --check`); test
   layout (`npm run test:layout` — 731 files at the D85 close, with the parked
   VLM test as the only over-400 exception) and plugin
   layout (`npm run plugins:layout`); legal scan (`scripts/legal/scan.mjs`) —
   skipped unless `DCS_LEGAL_MARKERS` points to a private list of phrases;
   similarity scan against a private index (`scripts/legal/shingles.mjs`) —
   skipped unless `DCS_LEGAL_SHINGLES` points to it; dependency licences
   (`npm run licenses:check`, including the dev-only jsdom/Testing Library
   packages);
5. TypeScript;
6. dead code: dead exports and files without importers
   (`npm run deadcode:check`), duplicated code (`npm run dedupe:check`),
   unused/undeclared dependencies (`npm run deps:check`), dead public
   assets/CSS classes (`npm run assets:check`) and raw fs writes outside the
   storage system (`npm run raw-writes:check`: the allowlist is empty, and the
   detector covers `cp`/`cpSync`, `fs.promises.*`, `open`/`openSync` with a
   write flag and `handle.write*`);
7. unit and integration tests, including documentation gates: integrity
   (`docs-integrity`), decisions (`docs-decisions`), the meta generator
   (`docs-meta`), the link rewriter (`docs-links`), manifest examples
   (`docs-manifest-examples`), the API map (`docs-api`) and the SDK surface
   snapshot (`plugin-sdk-surface`), plus the plugin conformance, `section-sdk`
   and `sdk-render` suites; the data-baseline tests (`data-baseline`,
   `preflight`, `data-upgrade-*`) run here too;
8. production build and the presence of the `404`/`500` artifacts;
9. HTTP smoke test against a temporary server, including `/docs` (200),
   `/docs/no-such-page` (404) and `/api/search` (JSON results).

### Systems and file-size gate

`npm run systems:check` (`scripts/systems/check.mjs`) makes the boundaries in
[systems.md](systems.md) visible to the gate: which files belong to each of the
fifteen systems, what each system may import and which files are its public
entries. Enforced today: `storage`, `kernel`, `scene`, `display`, `parties`,
`characters`, `identity`, `admin`, `mail`, `transfer`, `api-contract`; `ui-kit`,
`games`, `compliance` and `engineering-meta` are documented and covered by their
own gates. The project-wide allowlist is empty: no legacy cross-system edge
remains. It fails on four things:

1. an import from one system into a system that is not in its `mayDependOn`;
2. an import into another system that bypasses its `publicEntries` (a deep
   import, e.g. `@/lib/parties/scenes` instead of the parties entry);
3. a cycle: a strongly connected group of enforced systems;
4. a file over its budget: new files are capped by `defaultMaxLines` (800),
   and the existing large files listed in `budgets.json` may only shrink.

Config lives in `scripts/systems/`: `systems.json` (paths, allowed
dependencies, public entries), `allowlist.json` (legacy violations with `max`,
`reason` and `removeBy`) and `budgets.json` (line ceilings, scope, exceptions).
The ratchet is strict: a violation without an allowlist entry fails, a count
above `max` fails, an allowlist entry that is no longer used fails (remove it),
an exception for a file that is gone or already under the default budget fails,
and shrinking the debt lets the next commit lower `max`. Fix the code by moving
it to the owning system or importing through the public entry; paying the debt
in the same change is preferred, an allowlist entry is for work that cannot land
in this PR. `node scripts/systems/check.mjs --json` prints the same report as
JSON for CI.

### Legal text gate

`tests/unit/legal-data-map.test.ts` keeps the legal texts and the data map in
sync: [`src/lib/legal/data-map.ts`](../src/lib/legal/data-map.ts) lists the data
categories, recipients and retention periods, and the test requires each marker
in the RU and EN privacy policy and, where the terms regulate the topic, in the
terms. It also pins the version rule: the current `PRIVACY_VERSION` and
`TERMS_VERSION` must match the map, the SHA-256 of the full text must match the
recorded entry for that version, and two versions may not share a hash — a text
edit without a version bump, or a version bump without a text edit, fails.
`legal-tables`, `legal-toc` and `docs-integrity` stay green. The rule is also in
`AGENTS.md` §10 and `CONTRIBUTING.md`.

The dead-code gate is a ratchet. An export with no references outside its own
file fails the build, and so does a `src/` file nobody imports. Exceptions live
in `scripts/quality/dead-code-allowlist.json` and must carry a `reason`; an
entry that is no longer needed is itself an error. `test-only` exports are
capped by `TEST_ONLY_MAX` in `scripts/quality/check-dead-code.mjs` (225 in
use at the D83 close, raised from 178 for 48 public-API test sims of the D83
modules — three dead D83 exports were removed in the same change). The D84
core pass reported 229/225 because four new token-group ops exports
(`groupTokens`, `ungroupTokens`, `resolveTokenGroupSelection`,
`expandSelectionToTokenGroups`) awaited the UI wiring; the UI stage wired them
into the runtime, so at the D84 close the gate is green at **3 923** exports
(used 2 990, dead 4 — allowlisted `plugin-api`, export-only 704, test-only
**225/225**; `TEST_ONLY_MAX` stays 225). D85 added no test-only exports
(`updatePolylineWidth` is wired by the inspector and re-exported from the
public entry), so at the D85 close the gate is green at **3 926** exports (used
2 993, dead 4, export-only 704, test-only **225/225**; `TEST_ONLY_MAX` stays
225); `dedupe:check` is 117/2 135, `test:layout` 731 and `eol:check` 2 552
tracked files; `verify` exit 0 (`verify-20261219T061157.log`, build
`1768972-mxu0uraf`, smoke 100/100; unit 837 passed / 2 skipped of 839, 7 303
tests; eslint 0/217); full visual 761 → 757 passed / 4 skipped (8.9m); host
PNG 312 / 508 total. A new test seam must be a deliberate
change (drop a production-dead export or raise the cap in the same commit),
and lowering the cap as the test sims are wired or removed is tracked debt.

The dependency and asset gates work the same way. `knip.jsonc` holds the
dependency exceptions (a plugin loaded by `eslint-config-next`, type packages
for a dev dependency, a binary started by a script) and the entry points for
scripts, tests and the example plugin. `scripts/quality/asset-allowlist.json`
holds the asset/CSS exceptions; the vendored Scalar bundle is one, because its
URL is assembled from `SCALAR_VERSION` at runtime. Both gates reject an entry
without a `reason` and an entry that is no longer needed. Generated icons are
resolved through the registry `npm run icons:build` writes, so run that first
when calling `npm run assets:check` on a clean checkout.

The legal scan searches tracked files for phrases from a private marker list.
The list is never committed: point `DCS_LEGAL_MARKERS` at it before running
`npm run verify` or `npm run legal:scan`. Without the variable the step is
skipped, so CI without secrets stays green; add `--build .next` to scan the
built client bundles as well.

The similarity scan covers what markers cannot: a reprint with reworded or
reordered sentences. It compares word shingles (n-grams) of the shipped text
with an index built from a private corpus. The corpus and the index stay
outside the repository; the project only receives a path:

```bash
node scripts/legal/shingles.mjs index --corpus <private-corpus> --out <index>
DCS_LEGAL_SHINGLES=<index> npm run legal:shingles
```

Without `DCS_LEGAL_SHINGLES` the gate step prints a skip and exits 0. The index
is a build artifact of the operator's private data: do not commit it, and
rebuild it when the corpus changes.

Dependency licences are checked against
[`scripts/quality/licenses/policy.mjs`](../scripts/quality/licenses/policy.mjs):
permissive licences pass, GPL/AGPL fail, LGPL passes only for the native
`sharp`/libvips binaries, and MPL/CC-BY require attribution.
`npm run licenses:check` also verifies that
[`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md) matches
`package-lock.json`; after a dependency change run `npm run licenses:write`.
The component-test stack (`jsdom`, `@testing-library/react`,
`@testing-library/dom`, `@testing-library/jest-dom`) is `devDependencies` only,
with no runtime dependency added; the notices list them after
`licenses:write` and `licenses:check` covers them like any other package.
The release archive has its own gate: `scripts/release.mjs` writes
`licenses/` (texts for the packages actually shipped, vendored assets and
`OFL` fonts) plus `THIRD-PARTY-NOTICES.md`, then fails before packing if any
of those files is missing. The generator is pure and covered by
`tests/unit/release-licenses.test.ts`; `npm run verify` therefore checks the
rules, while the artifact itself is checked at packaging and acceptance.

Useful flags: `--skip-build`, `--skip-unit`, `--skip-smoke`, `--base-url URL`,
`--keep` (keep the temp data/logs). The real `./data` is never touched.

## External stand smoke

`npm run test:stand` is an opt-in browser check against a running stand (dev or
production). It is not part of `verify` or CI: the stand is deployed manually,
the test needs network access, and it creates a temporary character. Credentials
come from the environment and are never committed:

```bash
DCS_STAND_URL=https://<host> \
DCS_STAND_LOGIN=<login> \
DCS_STAND_PASSWORD=<password> \
npm run test:stand
```

It signs in, opens the dashboard, the archive page, a temporary sheet and its
history, archives/restores the sheet, creates a read-only link and checks the
mobile guest sheet for a compact section rail. The temporary sheet is moved to
trash and purged in `finally`. Without the three variables the script prints a
skip message and exits 0.

## LAN login e2e

`npm run test:lan` is an opt-in browser check of the LAN mode described in
[lan.md](lan.md): the client side of HTTP cookies, session survival on reload
and the table flow over a real LAN address. It is not part of `verify` or CI —
CI runners have no private LAN interface and the check needs a fresh production
build, a real RFC1918 address and Chromium:

```bash
npm run build            # .next/BUILD_ID must be newer than the sources
npm run test:lan         # start a throwaway server, run the browser scenario
npm run test:lan -- --keep   # keep the temporary data dir and server log
```

The script starts `node scripts/start.mjs -H 0.0.0.0 -p <port>` with
`NODE_ENV=production`, `DCS_LAN=1`, `DCS_EDGE=local`, a temporary
`DCS_DATA_DIR`, `DCS_CONFIG_PATH=dcs.config.private.example.json` and a
deterministic test `DCS_INVITE_KEY`, waits for `/api/health` 200 (75 s timeout),
and stops the server with SIGTERM (SIGKILL only after a 20 s timeout). The
temporary data directory is removed afterwards; `--keep` keeps it and the
server log and prints their path. Passwords, recovery phrases, the invite code
and the display token are never printed; the server log is shown only on
failure, with the known secrets redacted (the temporary server's generated
initial-admin password included).

The LAN address comes from `os.networkInterfaces()`: a non-internal IPv4 from
`10/8`, `172.16/12` or `192.168/16`, preferring physical interfaces and
`192.168.*`. When no such address exists the script fails with exit code 1 and
explains why instead of a silent skip. `DCS_LAN_TEST_IP=<ipv4>` overrides the
choice on a machine with Docker/VPN interfaces. Loopback is never used: the
browser opens `http://<lan-ip>:<port>`, and every navigation is checked to stay
on that origin.

What the scenario covers:

- guest `/` — `private-instance-notice` is visible, the footer has no links to
  `/privacy` or `/terms`;
- registration through the `/login` UI without a consent checkbox; a fresh
  account, no `/privacy` link in the form, and the browser cookie jar shows
  `dcs_session` without `Secure` or `__Host-` (`HttpOnly`, `SameSite=Lax`),
  with no Secure cookie at all (the raw `Set-Cookie` header is checked too
  when Playwright exposes it);
- reload keeps the session (`app-header` is still there); logout drops it
  (`GET /api/characters` → 401), and login through the UI works without
  consent and sets a LAN-safe cookie again;
- `GET /api/characters` through `context.request` → 200; `GET /privacy` → 404;
  `consents.jsonl` is absent from the temporary data dir;
- `/about` shows the private "Your data" text and has no `/privacy` or `/terms`
  links;
- a table, its invite code and its display link are created through the API;
  a second account registers through the UI in a phone-sized context, opens
  `/join/<code>`, sees the preview and joins; an anonymous context opens
  `/display/<token>` (200, the table name and `display-screen` are present, no
  session);
- switching the language writes `dcs_language` without `Secure`; after a reload
  `<html lang="ru">` proves the cookie is read by the server.

Exit codes are 0 (all checks passed) and 1 (any failure, no LAN IP, no build or
the server did not stop in time). `--help` prints the same requirements. The
real `./data`, the public deploy and `playwright.config.ts` are never involved.

## Portable kits CI and kit-smoke

`scripts/kit-smoke.mjs` is the smoke check for the L1 bundled kits (Windows x64,
macOS arm64, Linux x64; see [lan.md](lan.md#bundled-l1-kit)). It is not part of
`npm run verify`: `verify` and `test:visual` are bash scripts and a kit has to
be launched on a real Windows and macOS runner, so the check lives in its own
workflow, `.github/workflows/portable.yml`.

### CI matrix

- **`build`** (`ubuntu-latest`): checkout, Node from `.nvmrc`, `npm ci`,
  `sudo apt-get install -y nsis` (NSIS 3 for the Windows `setup.exe`), then
  `npm run release -- --kits --installer`. `release.mjs` builds the three kits
  and `dcs-<version>-win-x64-setup.exe` before `SHA256SUMS`, so
  `sha256sum -c dist/SHA256SUMS` verifies the installer too. The
  `portable-kits` artifact then carries the three kit archives
  (`dcs-<version>-win-x64.zip`, `dcs-<version>-mac-arm64.zip`,
  `dcs-<version>-linux-x64.tar.gz`), the L0 archives
  (`dcs-<version>-node.tar.gz`, `dcs-<version>-node.zip`), the Windows
  installer (`dcs-<version>-win-x64-setup.exe`), `SHA256SUMS` and
  `SHA256SUMS.sig` when the build produced one. The portable workflow does
  not configure the signing secret, so its `SHA256SUMS` is unsigned; the
  signed path is the tag release in `release.yml` (which passes `--installer`
  and the optional `DCS_SIGN_CMD` for OS signing). The runtime cache lives in
  `.cache/runtime` and is restored by `actions/cache` keyed on
  `scripts/runtime.json`.
- **`smoke`** (`needs: build`, matrix `include`): `ubuntu-latest` →
  `linux-x64`, `windows-latest` → `win-x64`, `macos-15` → `mac-arm64` (Apple Silicon).
  `macos-15` выбран явно: `macos-latest` (macOS 26) в этом репозитории долго
  стоял в очереди mac-раннеров; при желании замените обратно после проверки.
  Each leg downloads `portable-kits`, unpacks **its own** kit (`tar -xzf` for
  Linux, `unzip` for macOS, `Expand-Archive` in PowerShell for Windows), checks
  that the kit runtime is present and executable (Linux/macOS), and runs the
  checkout's `scripts/kit-smoke.mjs` from the checkout directory with the kit's
  runtime:
  - Linux/macOS:
    `<extracted>/runtime/node scripts/kit-smoke.mjs --app-dir <extracted> --node <extracted>/runtime/node`
  - Windows:
    `<extracted>\runtime\node.exe scripts\kit-smoke.mjs --app-dir <extracted> --node <extracted>\runtime\node.exe`
  The leg installs no npm dependencies and never calls `npm run verify`; it
  uses the kit's `runtime/node` directly. Console output is teed to
  `smoke-logs/`; on failure the job uploads the `kit-smoke-<target>` artifact.
  Job timeout is 25 minutes (15 per smoke step) so a hung server cannot block
  the matrix.
- **`smoke-mac-retry`** (`needs: [build, smoke]`, `runs-on: macos-15`): runs
  only when the main `smoke` job ended `failure` or `cancelled` and `build`
  succeeded. It downloads the same `portable-kits` artifact and repeats the
  macOS arm64 kit smoke once. A successful retry writes a warning and a
  summary note; a failed retry emits an `::error::` annotation, writes the job
  summary and uploads `kit-smoke-mac-arm64-retry` logs. The retry exists
  because `macos-15` runners can sit in the queue for 15+ minutes and be
  cancelled before the first step (observed on the `v0.55.0` tag run).
- **`smoke-installer`** (`needs: build`, `runs-on: windows-latest`, 30 min):
  installs the L2 Windows `setup.exe` from `portable-kits` silently and checks
  shortcuts, the uninstaller, `kit-smoke`, an update and data preservation; see
  [Windows installer runtime smoke (L2)](#windows-installer-runtime-smoke-l2).
- **Triggers:** `pull_request`, `push` to stable tags (`v*`, excluding
  `v*-*`), nightly `schedule` and `workflow_dispatch`;
  `permissions: contents: read`; concurrency cancels a superseded run on the
  same ref. Pre-release tags (`vX.Y.Z-rc.N`) and branch pushes do not run this
  workflow. `release.yml` separately rebuilds with
  `node scripts/release.mjs --kits --installer` on a stable 0.57.0+ tag and
  attaches the three kits, the Windows installer, `SHA256SUMS` and
  `SHA256SUMS.sig` to the GitHub Release; a pre-release tag only publishes a
  GitHub pre-release with the source archives.

### Windows installer runtime smoke (L2)

The L2 installer `dcs-<version>-win-x64-setup.exe` is assembled on Linux in
`build`, but its install path is checked on Windows in the `smoke-installer` job
(`windows-latest`, `needs: build`, 30 min). The job downloads `portable-kits`
and:

1. removes any previous `%LOCALAPPDATA%\DigitalCharsheets`, shortcuts and HKCU
   entries, then runs `setup.exe /S` through `Start-Process -PassThru` and
   `WaitForExit(ms)` with a 10-minute deadline; on timeout it kills the process
   tree (`taskkill /PID <pid> /T /F`) and fails; the setup SHA-256, exit code and
   elapsed time go to `smoke-logs/installer-install.log`;
2. verifies `%LOCALAPPDATA%\DigitalCharsheets\app`: `server.js`, `start.js`,
   `launcher.mjs`, `runtime\node.exe`, `start.cmd`, `package.json` (version
   matches the setup.exe name), `lan-access.cmd` and `uninstall.exe`; `data/`
   must be absent (a silent install does not start the launcher);
3. reads the shortcuts through `WScript.Shell`: the Start Menu folder
   `Digital Character Sheets` has links to `start.cmd` and `lan-access.cmd`, the
   desktop has a link to `start.cmd`, and there is no Startup link by default
   (autostart is off); the HKCU
   `Software\Microsoft\Windows\CurrentVersion\Uninstall\DigitalCharsheets`
   entry has `DisplayName`, `DisplayVersion`, `Publisher`, `DisplayIcon`,
   `InstallLocation`, `UninstallString`, `NoModify` and `NoRepair`;
4. runs the checkout's `scripts/kit-smoke.mjs` through the installed
   `app\runtime\node.exe` with `--app-dir <installed>` and `--node <installed>`;
   `kit-smoke` starts the launcher with `--headless --no-open`, so no GUI or
   browser is opened;
5. creates `data\smoke-keep.txt`, runs `setup.exe /S` again (update over the
   existing install) and checks the exit code, the marker in `data/`, and
   `launcher.mjs`/`uninstall.exe` in `app/`;
6. runs `uninstall.exe /S`. The NSIS uninstaller copies itself to `%TEMP%` and
   runs from there, so the original process may exit before the work is done;
   the job waits (up to 5 minutes) until `app/`, the shortcuts and the HKCU
   uninstall key are gone, then checks they are absent and that
   `data\smoke-keep.txt` still exists;
7. uploads `smoke-logs/` as `l2-installer-smoke` on failure and removes
   `%LOCALAPPDATA%\DigitalCharsheets`, test shortcuts and registry keys in an
   `if: always()` step.

Why the job waits instead of trusting exit codes: NSIS silent installers return
the installer's exit code, but the uninstaller re-launches itself from `%TEMP%`
and the launcher starts a child server, so the job polls for the observable
state (files, shortcuts, registry, data marker) with deadlines. Step timeouts
are 10 minutes (install), 5 (checks), 20 (kit-smoke), 10 (update) and 10
(uninstall) under the 30-minute job timeout.

Limits: the smoke runs on a clean GitHub runner and does not exercise the
unsigned SmartScreen prompt, the MUI pages, a custom install folder, the LAN
`runas` option or the autostart shortcut; those remain manual Windows checks.
`l2-installer`, `l2-installer-build` and `l2-release` unit tests pin the
template/helper contract, the builder/manifest/signing hook, the
`smoke-installer` job shape and these documentation contracts.

### What kit-smoke checks

`scripts/kit-smoke.mjs` is `node:*`-only and runs from the checkout; the
application under test is the unpacked kit. It starts
`launcher.mjs --headless --data-dir <temp> --port <free> --no-open` through the
kit's `runtime/node` (or `runtime\node.exe`), waits for `/api/health` 200,
checks `/privacy` 404 (private preset), registers an account over HTTP without
consent, checks that the LAN `Set-Cookie` has no `Secure` or `__Host-`, signs
in, reads `/api/characters` (and checks `401` without the cookie), and checks
that the generated administrator password never reaches
`<data-dir>/logs/server.log`. It then stops the server: Linux/macOS send
SIGTERM and expect exit 0, a released instance lock and a free port; Windows
terminates the process tree and waits for the port to be free (the launcher's
exit code is not asserted as 0 there). The temporary data directory is removed
at the end, on failure too unless `--keep` is passed; `--keep` keeps the
temporary directory and logs and prints the path. Exit code 0 means all checks
passed, 1 means any failure or timeout. On failure the redacted tails of
`server.log` and the launcher log are printed. `--help` documents `--app-dir`,
`--node`, `--port` and `--keep`.

### Local run

Build the kits from a checkout; the pinned Node.js runtime is downloaded from
nodejs.org into `.cache/runtime` (or `RUNTIME_CACHE`) and verified against
`scripts/runtime.json`; packaging needs `python3` (or `zip`) for zips and `tar`:

```bash
npm run release -- --kits
ls -lh dist/   # dcs-<version>-{win-x64,mac-arm64,linux-x64}.* + L0 + SHA256SUMS
```

Unpack a kit outside the checkout and run the checkout's smoke through the
kit's runtime:

```bash
# Linux example
mkdir -p /tmp/dcs-kit
tar -xzf dist/dcs-<version>-linux-x64.tar.gz -C /tmp/dcs-kit
app="/tmp/dcs-kit/dcs-<version>-linux-x64"
"$app/runtime/node" scripts/kit-smoke.mjs --app-dir "$app" --node "$app/runtime/node"
```

On macOS use `unzip -q dist/dcs-<version>-mac-arm64.zip -d /tmp/dcs-kit` and
`$app/runtime/node`; on Windows expand `dcs-<version>-win-x64.zip` and run
`<extracted>\runtime\node.exe scripts\kit-smoke.mjs --app-dir <extracted> --node <extracted>\runtime\node.exe`
from the checkout. `--keep` keeps the temp data directory and server log for
inspection, and `--port PORT` pins the port. The point of the check is the
kit's own runtime: do not replace it with the developer's `node`.

`tests/unit/ci-portable.test.ts` pins this contract: the `portable.yml` jobs,
matrix, artifact and unpack commands, no `npm` in the smoke job, the
`release.yml` `--kits` build and three kit assets, and the download docs in
README and `docs/lan.md`.

## Performance checks

These checks are **not** part of `npm run verify`: load, race and fsync-heavy
benchmarks are noisy and slow. Run them on demand from a built checkout.

```bash
npm run bench                 # microbenchmarks (vitest bench)
npm run test:race -- --assert # HTTP correctness races, exit 1 on failure
npm run test:load -- --vus 50 --sheets 10 --duration 10 --warmup 3
npm run test:load -- ... --assert
npm run test:perf             # Playwright @perf: web-vitals, chunk budget, Excel worker
```

### Budgets and thresholds (single source)

All numbers for `@perf`, `test:load` and `bench` live in
[`perf/budgets.json`](../perf/budgets.json). `scripts/load.mjs` reads the load
thresholds from it, `tests/perf/web-vitals.spec.ts` reads the web budgets, and
the tables below are generated by `node scripts/perf/render-docs.mjs`.
`tests/unit/perf-budgets.test.ts` fails on schema drift, duplicate/missing
scenarios or stale docs; a missing or corrupt manifest is a startup error, not
a silent default.

<!-- PERF_BUDGETS:START -->
_Сгенерировано из `perf/budgets.json` (v1, стенд `p4-4vcpu-2026-12`, обновлён 2026-12-20). Не редактировать вручную: `node scripts/perf/render-docs.mjs`._

**Web / `@perf`** (baseline 2026-12-10 (web-vitals); 2026-12-20 (character/share); PERF2 §15.14; @perf baseline на стенде 0.56.1-rc.1 (2026-12-20); budget = baseline + 10 %; допуск +10 %).

| Маршрут / метрика | Baseline | Бюджет |
| --- | --- | --- |
| `/login` JS-чанки | 2 074 624 B (1.98 MiB) | < **2 300 000 B (2.19 MiB)** |
| `/demo` JS-чанки | 2 458 624 B (2.34 MiB) | < **2 760 000 B (2.63 MiB)** |
| `/character/<id>` JS-чанки | 2 386 024 B (2.28 MiB) | < **2 624 627 B (2.50 MiB)** |
| `/share/<token>` JS-чанки | 2 395 081 B (2.28 MiB) | < **2 634 590 B (2.51 MiB)** |
| `/share/<token>` HTML | 221 383 B (0.21 MiB) | < **243 522 B (0.23 MiB)** |
| `/share/<token>` RSC (`self.__next_f`) | 183 675 B (0.18 MiB) | < **202 043 B (0.19 MiB)** |
| LCP | — | < **4000 мс** |
| CLS | — | < **0.1** |
| first-input | — | < **500 мс** |
| boot-screen снят | — | < **10000 мс** |
| `/character/<id>` INP ввода | — | < **200 мс** |
| `/character/<id>` коммитов на keystroke | — | ≤ **2** |
| Excel-экспорт 60 строк: long task главного потока | — | < **50 мс** |
| SheetJS mini-бандл | — | **200 000…400 000 B**; full → **404** |

**Нагрузка `test:load`** (baseline 2026-12-10 (PERF2); 2026-12-20 (login-storm/share-page, 0.56.1-rc.1); PERF2 §15.14 / §2.1; login-storm и share-page перекалиброваны 2026-12-20 по медиане 3 прогонов на стенде 0.56.1-rc.1 (rps/p95 — медиана ±15 %, loop — медиана +33 %, запас как у PERF2); профиль 50 VU × 10 листов, 10 с, warmup 3 с).

| Сценарий | RPS ≥ | p95 ≤ | loop p99 ≤ |
| --- | --- | --- | --- |
| `read-list` | — | 169 мс | 75 мс |
| `save-own` | — | 792 мс | 75 мс |
| `save-parallel` | 239 | 456 мс | 75 мс |
| `mixed` | — | 361 мс | 75 мс |
| `login-storm` | — | 2600 мс | 75 мс |
| `share-page` | 42 | 2600 мс | 260 мс |

**Bench** (Vitest bench; baseline 2026-12-20; стенд §2.1, 0.56.1-rc.1 (45944ac3), Node 24; hz, больше — быстрее; warn ниже 90 %, fail ниже 80 % от baseline).

| Бенчмарк | Baseline, Hz | Warn < | Fail < |
| --- | --- | --- | --- |
| normalizeCharacterRecord (DH1, ~50 КБ notes) | 9 918 | 8 926 | 7 934 |
| applyCharacterDerive (DH1) | 459 958 | 413 962 | 367 966 |
| DH1: все характеристики + notes | 39 138 | 35 224 | 31 310 |
| DH1: без изменений (ранний выход) | 72 718 | 65 446 | 58 174 |
| 1000 строк × 4 колонки | 43 | 39 | 34 |
| 100 КБ + fsync | 1 318 | 1 186 | 1 054 |
| appendHistory при файле ~2 MiB | 27 | 24 | 22 |
| readHistory при файле ~2 MiB | 36 | 32 | 29 |
| sessions.json: 100 записей → isSessionActive читает и валидирует файл | 15 660 | 14 094 | 12 528 |
| sessions.json: 1000 записей → isSessionActive читает и валидирует файл | 3 476 | 3 128 | 2 781 |
| sessions.json: 10000 записей → isSessionActive читает и валидирует файл | 281 | 253 | 225 |
| проекция + viewBox | 564 | 508 | 451 |
| сборка SVG плотной сцены | 21 | 19 | 17 |

Политика дрейфа: 3 прогона, медиана; >10 % — warn, >20 % — fail; два fail подряд — регрессия. Бюджет меняется только отдельным PR с фактом, датой и причиной.
<!-- PERF_BUDGETS:END -->








### Unified run and artifacts

`node scripts/perf/run.mjs all --assert` runs `web`, `load` and `bench` in one
go on the stand and writes `.perf-results/<stamp>/`: `env.json` (commit,
BUILD_ID, host, Node), `web.json`, `load.json`, `bench.json`, `summary.md` and
`failures/` for failed steps. It exits 1 on any failed step or bench drift.
`--compare <run-dir>` adds a baseline → current → Δ table to `summary.md` and
`compare.md`; `--runs 3` takes the median for `load` (D6); `report [dir]`
prints a saved summary, `report --trend` lists recent runs.

### `@perf`

`test:perf` runs against a throwaway production server, like `test:load`. It
uses the local `.playwright-browsers` bundle when present, measures LCP/CLS and
first-input on `/demo` and `/login`, sums initial JS chunks, checks that the
boot screen is removed, INP and React commits on `/character/<id>` with a
60-row inventory, the immutable SheetJS and Scalar vendor bundles, the built
Excel worker, and that exporting a 60-row sheet produces no main-thread long
task above the budget. Budgets are read from `perf/budgets.json`. Failures
already return non-zero (the Playwright exit code); `--assert` keeps the CI
intent explicit and only removes the "add --assert" hint. Artifacts:
`.perf-results/<stamp>/` (`perf-web.json`, `summary.json`, `perf-web.log`); a
failed gate prints the failed tests and the log path.
`.github/workflows/perf.yml` is the only source of the nightly `@perf`
schedule.

The `/character` gate is the measurement behind the sheet input path: typing in
the 60-row inventory produces one React commit and stays well under the 200 ms
INP budget, so sections are not wrapped in `React.memo` and the inventory is
not virtualized. The large section components are structural debt: split a
section when it is changed, not as a standalone refactor. CLS is gated on
`/demo` and `/login`; the sheet route's CLS is not gated — theme fonts use
`font-display: swap` and the residual shift is an accepted risk. For Excel,
`XLSX.write` runs in the worker while row assembly and translations stay on the
main thread; the export long-task budget covers that remaining main-thread work
and the first import of the export module (the test warms the chunk with a JSON
export first). The dashboard loads its cards through
`GET /api/characters?view=summary` (the server builds the localized `CardSummary`
subtitle; the language is part of the ETag and `Vary: Cookie, Accept-Language`),
so the 60-row export scenario also covers the card's lazy full-sheet fetch
(`GET /api/characters/:id`) before both JSON and Excel export.

The PR gate (`perf-pr` in the same workflow) runs a fast browser subset on
`pull_request`: `npm run test:perf:pr` — the `/login`, `/character` and
`/share` tests (5 cases; ≤5–7 min including build and Chromium). Full `@perf`
(11 tests) stays nightly/dispatch; `test:load` and `bench` are never run on
PRs. `ci.yml` has no perf job, so the nightly schedule is not duplicated.

### `test:load`

`test:load` starts a throwaway production server with a temporary
`DCS_DATA_DIR` and a privacy-off `DCS_CONFIG_PATH` (the runner writes a
temporary config unless `DCS_CONFIG_PATH` is supplied), seeds 50 users × 10
sheets over HTTP, and runs six autocannon scenarios: `read-list`, `save-own`,
`save-parallel`, `mixed`, `login-storm`, `share-page`. It records p50/p95/p99,
RPS, status codes, and the server's event loop delay
(`perf_hooks.monitorEventLoopDelay` through a preload probe). Reports land in
`.perf-results/` (gitignored), as JSON plus a markdown summary. Without
`--assert` the runner is report-only; `--assert` exits 1 on any miss: errors or
non-2xx in any scenario and the calibrated RPS/p95/loop bounds from
`perf/budgets.json`. On the perf stand run with `--warmup 3`. For a series
(`--runs 3`) each run is report-only and the gate compares the median, per D6.
`login-storm` and `share-page` thresholds were recalibrated on 2026-12-20 from
three 0.56.1-rc.1 runs (medians 2259 ms p95; 49.2 rps / 2245 ms / 195 ms loop;
rps/p95 = median ±15 %, loop = median +33 %, the same headroom as PERF2, so a
noisy single run does not turn the night red); the 0.38 baseline was 63–65
rps / 1552–1654 ms.

The working copy lives on a 9p mount (`D:\` under WSL), which makes fsync and
small-file I/O unrepresentative. Measurements are taken on the external perf
stand (see `tools/perf-stand/README.md`); the ext4-copy recipe remains the
fallback for a machine without SSH access to the stand:

```bash
tar -C . -cf - --exclude=node_modules --exclude=.next --exclude=.git \
  --exclude=.perf-results . | tar -C /tmp/dcs-perf-app -xf -
cd /tmp/dcs-perf-app && npm ci && npm run build
cd - && npm run test:load -- --app-dir /tmp/dcs-perf-app --assert --warmup 3
```

### `bench`

`npm run bench` runs Vitest benchmarks: character normalize/derive/diff, the
dense diorama scene, Excel `XLSX.write`, storage write/history and sessions.
Baselines and warn/fail ratios live in `perf/budgets.json`; the perf runner
compares medians against them (`--assert` on drift), so a drop is a visible
signal rather than a silent pass. Re-run `--warmup 3` before comparing load
numbers: without warm-up the first seconds are JIT/GC noise.

### Drift policy and trend

- Baseline is tied to the stand profile and date; absolute numbers are not
  transferred between hardware (D2). Re-measure after a new baseline before
  comparing.
- Drift: 3 runs, median; >10 % — warn, >20 % — fail; two fails in a row —
  regression (D6).
- Budgets/thresholds change only in a separate PR with fact, date and reason;
  never raise a threshold to make a run green (D7).
- Nightly `test:load` is scheduled by cron/systemd on the perf stand
  (`scripts/perf/stand-nightly.sh`: build, one small-sheet run, three
  big-sheet `share-page` runs, medians) with retention 30 days + manual
  archive under `~/dcs-perf/artifacts/archive/`; nightly `@perf` is scheduled
  only by `.github/workflows/perf.yml`; the PR subset is a fast browser run
  ≤5–7 min while load/bench stay off PRs (Q1/Q2/Q3 closed 2026-12-19).

### Trend (7/30 days)

Filled from the run artifacts (`summary.md`/`env.json`); important runs are
copied to the manual archive. Baseline and post-fix rows for 0.56.1-rc.1
(2026-12-19/20):

| Дата | Прогон | `/login` JS, B | `/demo` JS, B | `/character` commits | `/share` RSC, B | `share-page` RPS / p95, мс | `normalize` Hz |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19 | 0.56.1-rc.1, до Q5-фикса | 2 919 905 | 2 914 597 | 3 | — | 49.2 / 2 224 | 9 918 |
| 2026-12-20 | 0.56.1-rc.1, после Q5-фикса | 2 261 199 | 2 621 758 | 1 | 183 600 | 49.2 / 2 114 | 10 001 |

`npm run verify` пишет полный лог в `test-results/verify/verify-<stamp>.log`
(последние 10 прогонов), поэтому «см. вывод выше» не теряет цифры; в CI лог
уходит артефактом `verify-log`.

## Related

- [development.md](development.md) — scripts and code style
- [admin.md](admin.md) — admin behaviour covered by the tests
- [api.md](api.md) — endpoints covered by smoke/OpenAPI tests

## Test layout ratchet

`npm run test:layout` (`scripts/tests/check-test-layout.mjs`) keeps tests of a
single edition out of the host and caps file size. It also ratchets **game
mentions** in `tests/visual/**` and `tests/support/**`: the number of
identifiers and string literals that name an edition may only go down
(`GAME_MENTION_ALLOWANCE`, each entry with a reason and a removal deadline).
An empty entry is an error — debt has to be removed, not parked. The parked
`visual-ai-review.test.ts` (542 lines) is the only over-400 exception added in
D83: the VLM screenshot review is disabled by owner decision, so the file
keeps its current size and may only shrink; `test:layout` passes 724 files at
the D84 UI stage (the draft tests were split to stay under 400 lines) and 731
files at the D85 close (the largest new test file is
`data-upgrade-scenes-v11` at 392 lines).
