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

| Type                              | Runner                                                     | Location                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | In `npm run verify`    | Time¹                               |
| --------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ----------------------------------- |
| Unit + component (host)           | Vitest, Node; jsdom for files with the pragma              | `tests/unit/**/*.test.ts` and the fixture test in `tests/fixtures/example-plugin`                                                                                                                                                                                                                                                                                                                                                                                                        | yes                    | ~5–6 min                            |
| Unit + component (plugin)         | Vitest, same run                                           | `src/games/<id>/tests/unit/*.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                    | yes                    | ~2–4 min                            |
| Data upgrade and preflight        | Vitest, Node, temporary data dirs                          | `tests/unit/data-upgrade-*.test.ts`, `data-baseline.test.ts`, `preflight.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                        | yes                    | part of the host unit run           |
| Integration                       | Vitest + loopback SMTP / local HTTP                        | `tests/integration/*.test.ts` (mail transport and LAN cookies)                                                                                                                                                                                                                                                                                                                                                                                                                           | yes                    | ~15 s                               |
| HTTP smoke                        | `scripts/smoke.mjs`                                        | against a built server                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | yes                    | ~10 s                               |
| Visual regression                 | Playwright, 6 projects                                     | `tests/visual/*.spec.ts` and `src/games/<id>/tests/visual/*.visual.spec.ts`; baselines under `tests/visual/__screenshots__/` and the plugin folders                                                                                                                                                                                                                                                                                                                                      | no                     | ~15–21 min full, ~3.5–6 min `@fast` |
| Engine smoke                      | Playwright WebKit (desktop + iPhone) + Firefox, 3 projects | `tests/visual/basic-pages.spec.ts` via `playwright.engines.config.ts`                                                                                                                                                                                                                                                                                                                                                                                                                    | no (CI job `engines`)  | ~3–4 min                            |
| Performance (`@perf`)             | Playwright                                                 | `tests/perf/*.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | no                     | —                                   |
| Load / race                       | autocannon / HTTP runner                                   | `scripts/load.mjs`, `scripts/race.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                   | no                     | —                                   |
| Benchmarks                        | Vitest bench                                               | `tests/bench/*.bench.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | no                     | —                                   |
| Dev / stand smoke                 | Node + Chromium                                            | `scripts/dev-smoke.mjs`, `scripts/stand-smoke.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                       | no                     | —                                   |
| LAN login e2e                     | Node + Playwright Chromium                                 | `scripts/lan-login.mjs` against a throwaway production server on the LAN IP                                                                                                                                                                                                                                                                                                                                                                                                              | no                     | ~35 s                               |
| Portable kits (L1)                | Node + OS matrix (`.github/workflows/portable.yml`)        | `scripts/kit-smoke.mjs` against the unpacked kit through its own `runtime/node` on `ubuntu-latest`, `windows-latest`, `macos-15` (arm64); Windows additionally runs `scripts/tray-smoke.mjs` against `dcs-tray.exe`; macOS has one retry job (`smoke-mac-retry`) and an alert                                                                                                                                                                                                            | no (separate workflow) | —                                   |
| Windows installer (L2)            | Node + Windows runner (`.github/workflows/portable.yml`)   | `dcs-<version>-win-x64-setup.exe` installed silently (`/S`) into `%LOCALAPPDATA%\DigitalCharsheets\app`; checks files (including `dcs-tray.exe`), version, no `data/`, Start Menu/desktop shortcuts and the HKCU uninstall entry, then `scripts/kit-smoke.mjs` through the installed `runtime\node.exe`, update over the install, and `uninstall.exe /S` (app/shortcuts removed, `data/` kept); `smoke-installer` job on `windows-latest`, logs artifact `l2-installer-smoke` on failure | no (separate workflow) | —                                   |
| Backup, release and archive links | Vitest, Node, temporary data dirs and real `tar`           | `tests/unit/dcs-backup-script.test.ts`, `tests/unit/release-*.test.ts` (archive docs, link-check, unit, start preflight), `tests/unit/ci-portable.test.ts` (kits workflow and download docs)                                                                                                                                                                                                                                                                                             | yes                    | part of the host unit run           |
| Launcher                          | Vitest, Node, temporary dirs and fake health/process seams | `tests/unit/launcher*.test.ts` (data-dir, port, IP, credentials, flags, quiet log, IPC stop)                                                                                                                                                                                                                                                                                                                                                                                             | yes                    | part of the host unit run           |
| Desktop agent                     | Vitest, Node, fake app/health/locks, temporary XDG dirs    | `tests/unit/desktop-*.test.ts` (NDJSON protocol, `desktop.json`, agent lifecycle, failures/degraded)                                                                                                                                                                                                                                                                                                                                                                                     | yes                    | part of the host unit run           |

¹ Measured on a 6-core Linux box with a warm `.next`, default 4 visual workers;
see [development.md](development.md#how-long-checks-take) for the command table
and for the subsets (`test:host`, `test:games`, `test:integration`,
`test:visual:host`, `test:visual:games`). Times are approximate: a 9p checkout,
another heavy job or a cold build makes them longer. The exact file and case
counts are not pinned here — `npm run test:layout` reports the host unit files,
`npm test` prints the current totals, and `npm run test:visual -- --list`
prints the visual cases and files.

Component tests are part of the unit layer, not a separate run: a file opts into
`jsdom` with the pragma `// @vitest-environment jsdom` and uses
`@testing-library/react`; every other file stays in the Node environment. They
live in `tests/unit/sdk-*.test.ts` and `src/games/<id>/tests/unit/sdk-render.test.ts`
(see [Test kit](#test-kit)).

## Commands

```bash
npm test                    # unit + integration tests (Vitest)
npm run test:host           # host unit tests only (~4 min)
npm run test:games          # plugin unit tests only (~2 min)
npm run test:integration    # integration tests: mail transport and LAN cookies (~15 s)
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
npm run test:webkit:mobile  # functional engine smoke: WebKit (iPhone 16)
npm run test:firefox        # functional engine smoke: Firefox (desktop)
npm run test:engines        # all engine projects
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

Shared helpers live in `tests/support/` (the package index re-exports the
common helpers listed here; the rest are imported by subpath such as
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
  code writes sheets through the API routes, not through these helpers);
- `startup-output.ts` — `captureStartupOutput()` collects the startup banner
  and JSON events for tests that assert secrets are not printed.

The component and data-baseline layers add their own harnesses:

- `setup.ts` — Vitest `setupFiles`: imports `@testing-library/jest-dom/vitest`
  (the DOM matchers; safe in Node because tests without the jsdom pragma never
  call them) and installs the `FileReader` polyfill used by import tests.
- `sdk-dom.ts` — the jsdom + RTL harness for SDK tests: `registryWrapper(handle?)`
  wraps a hook under the real `SheetSaveRegistryProvider`, `createRegistryHandle`
  - `RegistryCapture`/`captureInto` expose the store for direct `saveAll`/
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
  There are two exceptions: `plugins-registry.test.ts` (the plugin conformance
  runner; ceiling 504, currently well under it) and the parked
  `visual-ai-review.test.ts` (the VLM screenshot review is disabled by owner
  decision; ceiling 542, at its ceiling, may only shrink). Any other file over
  400 lines fails the gate; split it by domain rather than adding a new
  exception;
- a test that imports the modules of exactly one game belongs in
  `src/games/<id>/tests/unit/`, not in the host. A test that imports two
  editions (DH1/DH2 parity, shared labels) stays in `tests/unit` — it checks the
  contract between editions, and a plugin may not import another plugin.

Two host tests guard repository-wide rules: `tests/unit/comment-rules.test.ts`
forbids `D<number>` decision references in code comments (the only exception is
the mathematical vector notation in `src/lib/scene/ops/curve/intersect.ts`), and
`tests/unit/shared-kernel.test.ts` requires every module in `src/games/shared`
to be imported by at least two game families.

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
- `tests/unit/ui-kit.test.ts` (36 tests) is the palette gate: production `src/`
  (including `src/games/**`) must not contain Tailwind palette classes, literal
  `hex`/`rgb()`/`hsl()` colours or the strong `text-destructive`; standalone
  files (error page, mail templates, QR, brand) are allowlisted and a line can
  opt out with `ui-kit: allow — <reason>`. The core-only checks also reject raw
  height classes on `Button` and raw controls outside the kit.
- `tests/unit/ui-rule10.test.ts` (6 tests) rejects bare `text-primary` (not
  `-soft`/`-foreground`) in core files and kit primitives. Its single allowance
  is `src/components/ui/note-button.tsx`: the note icon, not text — the game
  accent is ≥ 3:1 (min 4.11:1), in the core dark theme 3.12:1 on
  `--background` (above the icon threshold, below text); text still uses the
  soft foreground. Game-sheet **text** accents are a documented follow-up
  (about 60 occurrences, mostly large values), not covered by this gate; game
  `primary`/`muted-foreground` accents on `card`/`background` are checked by
  `games-ui-standards.test.ts` (icon threshold 3:1).
- `tests/unit/sheet-action-buttons.test.ts` (7 tests) pins `NoteButton`
  (ghost/no background, muted → primary, `data-note-state`, row 24/40 and
  compact 16/32 classes, `touch=false`) and `AddButton` (view `outline`, edit
  `primary`, `data-add-state`, size/disabled/type and prop pass-through).
- `tests/unit/games-ui-standards.test.ts` (2 tests) is the static gate over
  `src/games/**` and `src/components/sheets/**`: note popover triggers must be
  `NoteButton` with explicit `hasNote`, Add controls must be `AddButton` with
  explicit `editing` (only the D&D inspiration «+» counter and the sandbox
  «Spend XP» expense are exempt); the second test checks icon contrast ≥ 3:1
  for `primary` and `muted-foreground` on `card`/`background` in every game and
  theme (min 4.11:1, muted ≥ 4.98:1).
- `tests/unit/ui-contract.test.ts` (8 tests) guards the token JSON and prose of
  `docs/ui-contract.md`: the 26 documented roles against `globals.css`, the
  mobile/stepper/notes-Add/sticky/Rule 10 sections and the prose contrast
  tuples (`primary-soft-foreground/card` and the «Saved» alpha composite,
  light / dark / warm).
- `tests/unit/ui-board.test.ts` (17 tests) guards the palette board: every
  documented token on the board against the contract, the eight contrast
  numbers printed on the board recomputed from `globals.css`, the required
  standards blocks (mobile windows, steppers, notes/Add, banners/sticky,
  anatomy), the board-first inventory link, no hardcoded app version and no
  stale `max-sm:h-11`.
- `tests/unit/stepper.test.ts` pins the shared counter (`Stepper`/`StepButton`):
  group and button names, `${testId}-decrease`/`-increase`/`-value`, click and
  disabled/readOnly behaviour, the vertical `+ value −` order, the 24 px visual
  square and the 40 px phone hit class (`icon-xs-touch`); the rendered geometry
  is pinned in the DH and D&D visual specs.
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
- Back navigation: `tests/unit/navigation-trail.test.ts` (push/replace/pop,
  error invalidation, `findPreviousIndex`, warm history), `tests/unit/navigation-places.test.ts`
  (place normalization and policy, service screens, cold `parentRoute`/`?from=`,
  `parentRoute`, storage validation), `tests/unit/navigation-history-sync.test.ts`
  (`dcsIdx` through Next-style
  push/replace, popstate and cursor, service and invalidated entries, tab
  restore, archive replace, reset and reload) and `tests/unit/routes.test.ts`
  (`safeInternalPath`, `loginPath`, `resumableReturnPath`).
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

| Symptom                                                                   | Cause / fix                                                                                                                                                                             |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DCS_DATA_DIR` leaks between tests; a sheet is visible to another account | Missing `useTempDataDir()` in `beforeEach` / `removeDir(dataDir)` in `afterEach`                                                                                                        |
| `FileReader is not defined`                                               | The file is outside the Vitest include, or `setupFiles` lost `tests/support/setup.ts`                                                                                                   |
| `document is not defined` / `window is not defined`                       | The component test lacks `// @vitest-environment jsdom` on its first line                                                                                                               |
| `toBeInTheDocument` is not a function / unknown matcher in types          | `tests/support/setup.ts` lost `@testing-library/jest-dom/vitest`; do not import it twice in a test                                                                                      |
| A jsdom test sees the previous test's DOM or a stale timer                | Add explicit `cleanup()` in `afterEach` and restore real timers; fake only `setTimeout`/`clearTimeout`                                                                                  |
| `data:upgrade`/preflight test reads the real `data/` or sees a live lock  | Build the workspace with `data-upgrade-fixtures`/`preflight-fixtures`; never point `--data-dir` at `./data`                                                                             |
| `console.error` noise from expected errors                                | Stub it with `vi.spyOn(console, 'error')` and restore it                                                                                                                                |
| `visual-naming` reports a missing section or baseline                     | Add the screenshot with the right name (see Visual regression) or extend `src/games/<id>/tests/visual.json` (`requiredLangs`/`requiredSections`)                                        |
| `docs:check` reports drift                                                | `docs/meta.json`/`docs/adr/meta.json` disagree with the map in `docs/README.md`; edit the map, then `npm run docs:generate`. Frontmatter `title`/`description` must match the map entry |
| Passes locally, times out elsewhere                                       | Raise `testTimeout`/`hookTimeout` in `vitest.config.ts`, or lighten the test                                                                                                            |
| A coverage report is wanted                                               | `@vitest/coverage-v8` is not installed: `npm i -D @vitest/coverage-v8`, then `npx vitest run --coverage`                                                                                |

### Party tests

The server foundation and the P3 archive lifecycle of game tables are covered
by host suites; they do not open a browser and do not need a real edition (the
fixtures take the first installed plugin, `PARTY_TEST_SYSTEM`):

| File                                                                                                                                                                                                           | Covers                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/parties-record.test.ts`                                                                                                                                                                            | ids and path safety, `PartyRecordV1` normalization, validation                                                                                                                                                                                                                     |
| `tests/unit/parties-store.test.ts`                                                                                                                                                                             | create/read, `.bak`, broken file and quarantine, newer version, cache, concurrent writes, limits                                                                                                                                                                                   |
| `tests/unit/parties-access.test.ts`                                                                                                                                                                            | membership/role matrix, grant lookup, NPC visibility                                                                                                                                                                                                                               |
| `tests/unit/parties-grants.test.ts`                                                                                                                                                                            | full grant replacement, active character, If-Match conflicts, foreign sheet, edition mismatch                                                                                                                                                                                      |
| `tests/unit/parties-multitable.test.ts`                                                                                                                                                                        | 10/11 active grants, revoke and promotion, `{locked:true}` without deadlock                                                                                                                                                                                                        |
| `tests/unit/parties-invite.test.ts`                                                                                                                                                                            | code normalization, HMAC at rest, expiry (alive up to the last millisecond, dead exactly at `expiresAt`), maxUses, idempotent join                                                                                                                                                 |
| `tests/unit/api/parties.test.ts`                                                                                                                                                                               | create/list/detail/patch/delete, owner-only trash                                                                                                                                                                                                                                  |
| `tests/unit/api/party-invite.test.ts`                                                                                                                                                                          | issue/status/revoke, rotation invalidating the previous code, `429` on the 21st issue per minute, validation                                                                                                                                                                       |
| `tests/unit/api/party-grants.test.ts`                                                                                                                                                                          | route-level 428/409/403 and `*`                                                                                                                                                                                                                                                    |
| `tests/unit/api/party-roster.test.ts`                                                                                                                                                                          | roster visibility, read-only sheet, `summary_only`, blocked owner                                                                                                                                                                                                                  |
| `tests/unit/api/party-docs.test.ts`                                                                                                                                                                            | GM notes, shared visibility, `gmNotes` removed for players                                                                                                                                                                                                                         |
| `tests/unit/api/party-docs-limits.test.ts`                                                                                                                                                                     | 100-document and 2 MiB quotas, 8 MiB body, archived party                                                                                                                                                                                                                          |
| `tests/unit/api/party-idor-read.test.ts`                                                                                                                                                                       | read matrix owner/member/stranger/no session across the card, roster, notes, handouts, journal, invite status and the sheet; cross-party `partyId`/`memberId`/`characterId` answer `404`; the party list carries only memberships; malformed ids answer `400`; no uid in any `2xx` |
| `tests/unit/api/party-idor-write.test.ts`                                                                                                                                                                      | write matrix for `PATCH`, grants, notes/handouts/journal, invite, archive/restore and delete; a foreign `docId`/`sessionId` is not found inside the caller's party; the archived table is read-only                                                                                |
| `tests/unit/api/character-parties.test.ts`                                                                                                                                                                     | owner-only `GET /api/characters/{id}/parties`, multi-table counts                                                                                                                                                                                                                  |
| `tests/unit/api/party-join.test.ts`                                                                                                                                                                            | `GET /join?code=` preview is non-mutating (no `uses` growth, no membership), `POST /join` idempotency and rate limit, `alreadyMember`                                                                                                                                              |
| `tests/unit/api/party-archive.test.ts`                                                                                                                                                                         | owner-only archive/restore, `?archived=1` list split, `409 party_already_archived`/`party_not_archived`, `archivedBy` absent from every response, delete still moves to `.trash/parties`                                                                                           |
| `tests/unit/api/party-archive-readonly.test.ts`                                                                                                                                                                | archived read-only matrix: `PATCH`, invite, grants, notes/handouts and journal writes answer `403 party_archived`; card, archive list, roster and the sheet through a grant stay readable for both roles; the owner still deletes to trash                                         |
| `tests/unit/api/party-archive-invite.test.ts`                                                                                                                                                                  | an archived party cannot issue or revoke an invite (`403 party_archived`); the status read stays allowed and never returns the code                                                                                                                                                |
| `tests/unit/parties-scenes.test.ts`, `parties-scenes-texture.test.ts`, `parties-scenes-versions.test.ts`, `parties-scenes-lifecycle.test.ts`, `parties-scenes-order.test.ts`, `parties-scenes-portals.test.ts` | scene schema v11 (`matrix`, world bounds, `texture: off                                                                                                                                                                                                                            | soft | strong`, flat token groups, `width`0.1–2 on every shape; create default`off`, explicit/invalid values, PATCH/edit summary/reload, location scenes, lazy v10/v9/v8→v11 read, a v10 record with `width`on a new shape, a v9 record with`token.groupId`and a v8 record with`texture`/`token.groupId`quarantined, a record without`texture` quarantined, v12+ untouched), ids/paths, create/update/delete under the party lock, reorder, active scene, quarantined files, limits, portals (PATCH validation, cross-file fail-closed, cleanup and compensation) |

### Read caches and conditional responses

The table caches are covered by host suites that warm the cache, then clear the
read cache or edit a file externally to prove the next read is fresh:

| File                                                                | Covers                                                                                                                                                                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/read-cache.test.ts`, `tests/unit/derived-cache.test.ts` | Single-flight of one file, missing/broken/invalid reads not cached, byte-budget eviction and stats, derived-cache TTL/LRU/byte caps, `cacheable=false`, null/rejection not cached and prefix invalidation                             |
| `tests/unit/parties-scene-summary-cache.test.ts`                    | Repeated scene list after `clearReadCache` reads no scene file; external scene/party edits update names, counts, chapters/locations; player list keeps only `primitiveCount`, hides hidden scenes/tokens and sees a later publication |
| `tests/unit/parties-roster-cache.test.ts`                           | Plugin `partySummary` runs once per sheet and is reused across tables; external sheet/profile edits change the next roster; blocked owner and revoked grant are not served from cache; viewer/role visibility is per request          |
| `tests/unit/api/party-response-validators.test.ts`                  | Party card, party list and roster answer `304` without reading profiles/sheets/journal; external party/sheet edits give a new body/ETag; a removed member gets `404` despite an old ETag                                              |
| `tests/unit/api/party-doc-validators.test.ts`                       | Notes/journal/shared lists answer `304` before reading the document file; a changed document gives a new ETag; `gmNotes`, role, handout/journal settings and viewer scope stay per request and never turn a denial into `304`         |

### SSE invalidation

| File                                                                                                                                       | Covers                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/live/live-core.test.ts`, `tests/unit/live/live-limits.test.ts`, `tests/support/display-sse.ts`                                 | One hub/listener/heartbeat per key, per-connection metadata and addressed `changed`, abort/cancel cleanup, token/IP/user/party limits, env defaults overrides and invalid values, `onDispose` cleanup, no leaked connections/listeners/timers, and 300 streams of the reference profile (100 TVs + 200 table tabs on 100 tables) under the default limits                                                       |
| `tests/unit/display/display-sse.test.ts`, `display-sse-sources.test.ts`, `display-sse-party-sources.test.ts`, `display-sse-limits.test.ts` | TV SSE lifecycle, token revalidation, character/profile relevance, hidden-data filtering, open/active limits and fallback                                                                                                                                                                                                                                                                                       |
| `tests/unit/parties/party-sse.test.ts`, `party-sse-lifecycle.test.ts`, `party-sse-limits.test.ts`, `tests/support/party-sse.ts`            | Table stream access and topics: GM notes, hidden/visible NPC, hidden/visible scene, grant and settings changes, 401/404, member removal, blocked/deleted account, table deletion, coalescing, per-user/per-party/total limits, 30/minute open limit and cleanup                                                                                                                                                 |
| `tests/unit/health-live.test.ts`                                                                                                           | `/api/health` reports active connections/hubs and effective limits, reads overrides, and falls back to defaults on a broken env                                                                                                                                                                                                                                                                                 |
| `tests/unit/live/live-client.test.ts`, `tests/unit/live/use-party-polling-live.test.ts`, `tests/unit/scene/use-scene-session.test.ts`      | Table client: one EventSource per URL/tab and topic routing, coalesced changed/conditional GETs, 60 s safety, fallback/backoff, hidden-tab close and visible snapshot, 401/403/404 stop, 429 `Retry-After`, reconnect snapshot, unmount cleanup, no render on ping/304; scene list by `party.scenes` and selected scene by `scene:<id>`. `tests/support/fake-event-source.ts` is the shared EventSource double. |

### Scene, display and export suites

The rest of the host suite map covers the scene engine, display, tables and transfer:

| `tests/unit/scene/curve-*.test.ts`, `scene-v7-*.test.ts`, `scene-v6-validation.test.ts`, `scene-v5-validation.test.ts`, `scene-path-*.test.ts`, `scene-curve-*.test.ts`, `scene-group.test.ts`, `scene-knife*.test.ts`, `scene-boolean-*curves*.test.ts`, `diorama-path.test.ts`, `diorama-curves.test.ts` | L/A/C core and its corpus (analytic intersections, splits, boolean, half-plane split, loop assembly, fuzz/oracle), strict v7 `arc`/`path` validation and v6/v5 migration, v7 sampling/SVG/hit, group ops, Split/Window for walls and fills, temporary curve booleans and diorama curve paths |
| `tests/unit/scene/scene-v9-validation.test.ts`, `scene-v9-migration.test.ts`, `scene-v8-validation.test.ts`, `scene-v8-migration.test.ts`, `scene-transform-matrix.test.ts`, `scene-affine-geometry.test.ts`, `scene-affine-world-bounds.test.ts` | strict v10 `texture` (required, `off \| soft \| strong`, unknown → 400 `invalid_payload`, PATCH, `v: 9`/`v: 8`/`v: 7` → 400) and token `groupId` rules, plus strict v8 `matrix` validation (6 finite numbers, `|det| ≥ 1e-6`, σ 0.01–100, `|e|,|f| ≤ 10000`, rounding to 1e-6, identity omitted, reflection accepted, world canvas bounds ±1e-4, `lenientGeometry` not relaxing matrix/world); lazy v9→v10 identity (v9 `token.groupId` → null, matrix/world/rev/dates preserved), v8→v10 (matrix/world kept, `texture:'off'`, `texture`/`token.groupId` in v8 → null), v7/v6/v5 → v10, `matrix`/`texture`/`token.groupId` rejection in old records, SVD/decomposition identities, world geometry (strict arcs, path A/C, bounds/hit/translate) |
| `tests/unit/scene/scene-affine-render*.test.ts`, `scene-affine-diorama*.test.ts` | transformed flat/skew rendering (world paths, `A`/`C` preserved, unscaled width/dash, rotated/scaled labels, zone labels), diorama world contours/extrusion, label billboards and transformed wall faces for D68/D69 occlusion |
| `tests/unit/scene/scene-transform-ops*.test.ts`, `scene-transform-panel.test.ts`, `scene-editor-controller-transform.test.ts`, `scene-editor-canvas-transform*.test.ts`, `scene-edit-transform.test.ts` | transform ops (rotate/resize/skew/numeric/reset, full groups, local vs world axes, Shift 15°, matrix limits and world bounds), panel fields/errors/read-only, one undo and save/draft with `matrix`, handles/oriented frame/full-group-only rule, gestures and Escape, context-menu reset, matrix-aware move/duplicate |
| `tests/unit/scene/scene-affine-csg*.test.ts`, `scene-affine-knife*.test.ts`, `scene-affine-csg-corpus.test.ts`, `scene-affine-knife-corpus.test.ts`, `scene-affine-editor-ops.test.ts`, `scene-affine-csg-perf.test.ts`, `scene-affine-knife-measure.test.ts` | CSG and knife on transformed operands: world regions/operands, result with identity matrix, strict arcs (`path A` canonical `rx ≥ ry`/rotation `[0,180)`), the reflected closed-arc contour fix, Window 1/2/3 with exact `booleanCurved` including `C`, errors/undo/PATCH, the independent affine oracle/corpus and 2–10-operand measurements |
| `tests/unit/scene/surface-texture.test.ts`, `scene-svg-texture.test.ts`, `diorama-texture.test.ts`, `surface-texture-perf.test.ts`, `scene-panel-texture.test.ts` | D76 surface textures: `off` builds no patterns; Soft/Strong produce the full surface set and differ in density; tiles are cell-anchored (2×2 floor, 3.5×1.8 water, 0.8×0.8 hazard, 1×1.1 decor, wall hatch, 1×1 iso top, 0.8×0.4 skewed sides); colours derive from `SCENE_PALETTE`; ids are unique per instance; flat/skew closed shapes, closed walls (hatch), open walls and `door` (no pattern), closed/open `arc` and `path` layers, mixed wall paths, matrix shapes (pattern in world coordinates, `d` unchanged), skew wrapper; diorama base/ground/faces with `patternTransform`, D68/D69 and labels unchanged; `off` equals v8 markup plus `data-texture`; deterministic repeat render; the 300-primitive perf budget (median <500 ms) and no shape duplication; the Scene properties Select (Off/Soft/Strong, hint, read-only, location-locked background while the Select stays enabled) |
| `tests/unit/scene/scene-texture-fixture.test.ts`, `scene-texture-geometry.test.ts` | the `Texture showcase` fixture (`tests/support/scene-texture.ts`): strict v9 and limits, PATCH `off`/`soft`/`strong` preserving tokens/initiative/portal, the neighbouring scene, matrix shapes and the full group, tokens/hidden/manual HP and expectation consistency; all roles and geometry kinds, polygon and path holes, closed/open walls, arcs, door and dashed fissure, 0.5 grid and the 48×32 location with its portal |
| `tests/unit/data-upgrade-scenes-v8.test.ts`, `data-upgrade-scenes-v9.test.ts`, `tests/unit/transfer-portable-v56.test.ts`, `tests/unit/api/import-scenes-v6.test.ts` | chain targets v11: 8→11 (`texture:'off'`, `rev+1`, `.bak`, matrix/world kept, v8 with `texture` or `token.groupId` refused), 9→11 identity (v9 with `token.groupId` refused, `texture`/matrix/world kept, `rev+1`/`.bak`), 10→11 identity (v10 with `width` on a new shape refused), v11 no-op (texture/matrix/world/portals/groups/width, v12+ untouched, idempotence); portable 5.6 and 5.0–5.6 compatibility (5.6→v11+`off`, matrix-aware import, off-grid under an active matrix → `scene_restore_failed`); the contract rows below cover the v10/v11 steps, portable export and OpenAPI |
| `tests/unit/scene/scene-boolean*.test.ts`, `scene-csg-*.test.ts`, `scene-boolean-feedback.test.ts` | exact Merge/Subtract (D74b): strict `polygon`/`ellipse`/`arc`/`path` results with holes/parts, cubic merge, N operands, canonical loop start (including split closed cubic loops), limits and reason codes; UI reason-toast mapping, preview crop and memoization; analytic corpus with S0 oracle, Paper.js cross-check (`scene-csg-oracle*`: `paper` 0.17.0 is a devDependency used only in `tests/support/csg-oracle.ts`, never shipped; `THIRD-PARTY-NOTICES.md` lists it as development), the §5.5 degeneration matrix (`scene-csg-degenerate`), deterministic fuzz (`scene-csg-fuzz-extended`, seed `0x51cec4a4`, 48 cases + oracle subset) and 2/5/10-shape measurements (`scene-csg-perf`; C1–C4) |
| `tests/unit/scene/scene-editor-canvas-{curve,knife,groups}.test.ts`, `scene-editor-controller-groups.test.ts`, `scene-context-menu-groups.test.ts` | Curve anchors/close toggle, knife targeting/splitting, group click/double/Ctrl, grouping shortcuts/menu and selection pruning (the transform overlay adds reset for a single shape with a matrix) |
| `tests/unit/parties/location-canvas-custom.test.ts`, `location-canvas-field.test.ts`, `location-dialog-canvas.test.ts` | Custom location canvas 8–150 per side, presets sync, legacy >150 preserved/reducible, invalid/overflow guards (D71) |
| `tests/unit/parties/location-viewer.test.ts`, `location-card.test.ts` | Location viewer open/close/focus, scene viewer on top, overlay scrim/zoom, card image vs overview button (D71); D81: the viewer header's single `Live: name`/`Not live` indicator and the card without a status badge |
| `tests/visual/location-viewer.spec.ts`, `location-viewer.tablet.spec.ts`, `gm-scenes-launcher.spec.ts` | Custom-canvas location dialog coverage moved to the shared dialog tests; location viewer desktop/mobile/tablet (zoom, pan, portals, scene-on-top, Esc, overview, fit); launcher read-only previews and viewer stacking; D81: one header Live indicator, active tile ring/`aria-current` without a text badge |
| `tests/unit/parties/layout-resize-fit.test.ts`, `parties-scenes-resize-fit.test.ts` | Scene-resize auto-fit: canvas growth, neighbour push, limit relocation, `resize_no_space`, service integration (D72) |
| `tests/unit/parties/location-map-{portal-drag,interactions,pan}.test.ts`, `tests/unit/parties/gm-query.test.ts` | Portal marker drag coordinates/snap, viewer pan vs click; workspace query normalization (`mode`, `scene`, `location`, `chapter`, viewer ids) and old-link redirects (D72/D79) |
| `tests/visual/gm-workspace.spec.ts`, `gm-scenes-launcher.spec.ts` | Workspace modes and URL persistence, launcher previews and read-only viewers, old scene/sceneView/locationView redirects, phone direct-edit notice; the old Scenes-tab history stack is gone |
| `tests/visual/scene-resize.spec.ts` + `.tablet.spec.ts`, `scene-knife.spec.ts` + `.tablet.spec.ts`, `scene-resize-helpers.ts`, `scene-knife-helpers.ts`, `tests/support/scene-resize.ts`, `scene-knife.ts`, `editor-helpers.ts` additions | D77 resize and knife end to end: 130×130 location with A 4×4 at (126,0) and B 4×4 at (126,4) → edit A to 24×8 → Save → PATCH auto-fit grows the canvas to 150×130 and moves B to (122,4); list/overview refresh without F5; F5 keeps it; tablet through the slide-over. Knife: Split y=7 through the round wall and the filled circle → 4 `arc` (2 open wall, 2 closed fill), labels/roles/opacity/group kept, no `polygon`/`path`; Window 2 cells through the round wall → C-arc, through a straight wall → 2 open polylines; miss → `knifeNothing` toast, scene unchanged; Save → F5 strict; axe/i18n/overflow on desktop |
| `tests/visual/locations-overview.spec.ts` | Workspace location overview: add/move/auto-layout scenes, resize/canvas/limit, portals and overview lists; the old Scenes-tab persistence scenario was removed with the history stack |
| `tests/unit/parties/layout-door-links.test.ts`, `layout-door-links-shapes.test.ts`, `layout-door-links-complete.test.ts`, `location-door-links-ui.test.ts`, `location-door-links-complete-ui.test.ts`, `tests/visual/scene-door-links.spec.ts` + `.tablet.spec.ts`, `scene-door-links-helpers.ts`, `tests/support/scene-door-links.ts`, `door-links-fixtures.ts`, `door-links-ui-harness.ts` | Adjacent door links (D78/D82): touching/1-cell gap, non-neighbours, doors on the shared side (±1 cell, any shape, matrix-aware), nearest pair and tie-break, one mutual pair per scene pair, existing portal in either direction, limit 20 with planned pairs, deterministic/idempotent/immutable plan; D82 completion: exactly one unlabelled forward portal at the planned door point → `mode: 'complete'` adds only the reverse side, a labelled manual/different anchor/edge/target/reverse/2+ portal stays `already-linked`, completion limit only in the target scene, repeat = `already-linked`; UI fresh-record load → dialog pairs/skips (completion row `data-mode="complete"` + `door-link-complete` badge) → sequential `saveScenePortals`, no forward PATCH for `complete`, `doorLinksDone` + `doorLinksDoneComplete`/`doorLinksPartial` toasts, partial failure + retry, busy/disabled; browser: mutual portals, manual portal kept, `already-linked` skip, repeat = nothing, arrows/labels, F5, axe, mobile read-only; the dialog wording is covered in `locations-overview.spec.ts` |
| `tests/unit/api/party-if-match-lists.test.ts`, `tests/unit/parties-scenes-single-read.test.ts` | C-14b: `If-Match` lists (`"1", "2"`/`"2", "1"`) accepted for notes/shared/journal/scene/chapters when the current revision is in the list, mismatch `409 rev_mismatch`, unquoted list `400 invalid_if_match`, `*`/missing unchanged; C-14c: `listPartyScenes` reads the party exactly once and keeps fresh `activeSceneId`/`scenesRev` |
| `tests/unit/scene/scene-knife-walls.test.ts`, `scene-knife-window.test.ts`, `scene-knife-ellipse.test.ts` | Wall-aware knife: open arcs/polylines, smooth ellipse halves, Window openings, targeting (D73) |
| `tests/unit/scene/scene-editor-canvas-knife*.test.ts`, `scene-toolbar*.test.ts`, `scene-editor-canvas-pan.test.ts`, `scene-viewer-pan.test.ts` | Knife modes UI/apply, hand zoom presets, `vertexHint`/`arcHint` in `InfoTip` (`scene-vertex-hint`; single polygon/arc only, rect/none — no tip), read-only scene-viewer pan; `tests/visual/scene-viewer-pan.spec.ts` |
| `tests/unit/parties-scenes-migration.test.ts` | runtime scene versions: v1–v4 files are quarantined and not opened through `getPartyScene`; v5 (with and without portals), v6 (`path` anchors → C contours) and v7 are upgraded to v11 on read without rewriting the file; v8 is read lazily to v11 (`texture:'off'`, `matrix`/world kept); v9 is read lazily to v11 (identity chain, `token.groupId` rejected); v10 is read lazily to v11 (`width` on a new shape rejected); a newer schema (v12) is left untouched |
| `tests/unit/scene-edit*.test.ts`, `scene-boolean.test.ts` | editor operations: move/resize/rotate, labels, tokens, initiative, line widths/dashes, one-shot polygon booleans |
| `tests/unit/scene/scene-hit-test-holes.test.ts` | C-14d polygon hit-testing: click on a hole edge/vertex within tolerance selects the polygon, deep inside a hole passes through, outer edge and no-hole regression, `primitiveAtPoint`; `path`/CSG evenodd unchanged |
| `tests/unit/scene-context-menu*.test.ts`, `scene-audit-fixes.test.ts` | context menu (empty canvas, common/element actions, submenus, focus/Escape/keyboard), ellipse 1×1, duplicate at grid edge, token opacity clamp |
| `tests/unit/scene-save-body.test.ts`, `scene-remove-token-initiative.test.ts` | `If-Match` helpers, saved revision reconciliation; removing a token clears its initiative row/current turn so the next PATCH stays valid |
| `tests/unit/scene/scene-draft-storage.test.ts`, `scene-draft-restore.test.ts`, `scene-draft-upgrade.test.ts`, `scene-editor-controller-drafts.test.ts`; `tests/support/{scene-draft-fixtures,scene-draft-editor}.ts` | D77/D84/D85 drafts (split across four files for the 400-line test-layout limit): raw JSON read (`ok`/`empty`/`corrupt`), v5–v11 → v12 restore with `upgradedFrom` (`upgradeSceneV5..V11`; v11→v12 heuristic, v10→v11 identity, v10 with `width` on a new shape corrupt, v9 with `token.groupId` corrupt, strict v12, future v13+), `memberId`, refusals (`outdated`/`future`/`unsupported`/`corrupt`), toast mapping; controller: restore with server `id/rev/updatedAt`, `dirty`, no PATCH/no PATCH on reset, delete clears the draft |
| `tests/unit/scene/scene-editor-controller-active.test.ts`, `scene-editor-controller-save.test.ts`, `scene-editor-save-hook.test.ts`, `scene-canvas-gestures.test.ts`, `scene-editor-controller-shortcuts.test.ts`, `scene-viewer.test.ts` | D80 editor debts: E-14 desired-state active switch (deferred A→B→C, coalescing, `scenesRev` from the current response, rollback to confirmed, stale error ignored, unmount); E-15 fake-timer 12 s deadline (editor open, toast, draft, PATCH not cancelled/duplicated, late success); E-16 Space only on canvas/body and Escape priorities (panel → hand → editor); R-17 new `onClose` reference does not restart focus/trap, Esc calls the latest callback; D81 auto-fit frame in `SceneViewer` (`data-fit="content"`, frame aspect from the frame, grid fallback) |
| `tests/unit/scene/fit-view.test.ts`, `fit-view-examples.test.ts`, `diorama-fit-view.test.ts`, `use-fit-view.test.ts`, `scene-svg-fit.test.ts` | D81 auto-fit: 1-cell margin + 6 px safety pad, 4:3 from the content centre, 6×6-cell minimum, empty/invalid fallback, content bounds of shapes/labels/tokens (matrix, `width` stroke, hidden tokens), pixel examples (flat sparse 2.89× / Arena 0.95× / Occlusion 0.84× / Texture 0.86×; diorama variant A 3.33× / 1.41× / 0.94× / 1.07×), actual diorama projection and hidden-token exclusion, hybrid (`tokens expand, never shrink`, reset by scene id + static bounds, `rev` does not reset, empty → none), `SceneSvg`/`DioramaSvg` `fit`/`fitAspect` (default byte-identical, `data-fit`, labels inside the frame, skew label frame, `ScenePreview`/`SceneViewer` forwarding) |
| `tests/unit/parties/scenes-on-air.test.ts`, `location-on-air.test.ts`, `tests/unit/scene/gm-run-scenes-on-air.test.ts` | D81 unified Live status: library counter row `Live: name · N / 200` / `Not live` without a duplicate pill, scene card activation (`aria-pressed`, `Show live`/`Live`, no «On screen» text), hidden activate button for players; overview/location viewer/GM-RUN single indicator, active tile ring + `aria-current`, active row/panel highlight, hidden «Show» on the active scene, GM-RUN lists: live scene by a green dot, open scene by highlight + `aria-current` (no text); GM-RUN's header has no `Live: name`/`Not live` scene badge — only the TV link-status pill (`gm-run-tv-status`) — and «Show live» lives in the Initiative panel |
| `tests/unit/scene/gm-run-header-occlusion.test.ts` | GM-RUN header: occlusion toggle modes, TV-view selector, phone read-only, and the status rule: no duplicate `Live: name` / `Not live` chip and no header «Show live» — the only indicator is `gm-run-tv-status` (`data-state="checking"`) |
| `tests/unit/info-tip.test.ts`, `theme-contrast.test.ts`, `connect-view.test.ts` | `InfoTip` (native button with `aria-label`/`aria-haspopup="dialog"`, popover `role="dialog"` with the same name, click/Esc with focus return/outside click, `data-info-tip-content` pause marker, no text in the DOM before opening); the contrast matrix in three themes incl. `primary-soft-foreground` on `background`/`card`/`card-raised`/`popover` (`primary-soft-foreground/card` = 9.38/9.54/9.94 in light/dark/warm), `primary-soft/primary-soft-foreground`, `destructive-soft-foreground/card` and the `bg-primary/5`, `/10`, `/15` alpha composites; Connect links use `text-primary-soft-foreground` on the card (the old `text-primary` was 2.78:1 in dark) |
| `tests/unit/ui-contract.test.ts`, `ui-board.test.ts`, `ui-rule10.test.ts`, `stepper.test.ts` | Token/prose contract (26 roles; contrast tuples in light/dark/warm), board drift guard (board tokens, 8 contrast numbers, mobile/stepper/notes-add/sticky/anatomy blocks, no hardcoded version, no `max-sm:h-11`), Rule 10 bare-`text-primary` gate (core + kit primitives; single `note-button.tsx` icon allowance; game-sheet text is a documented follow-up) and `Stepper`/`StepButton` API (labels, testids, disabled/readOnly, vertical order, 24 px square / 40 px phone hit) |
| `tests/unit/sheet-action-buttons.test.ts`, `games-ui-standards.test.ts` | `NoteButton`/`AddButton` contracts (ghost no background, muted → primary, row 24/40, compact 16/32, `data-note-state`; view outline vs edit primary, `data-add-state`, size/disabled/type) and the static sheet-standards gate over games + shared sheet sections plus game icon contrast (≥ 3:1; min 4.11:1 primary, muted ≥ 4.98:1); visual helpers live in `tests/visual/sheet-ui-standard.ts` |
| `tests/unit/scene/diorama-projection.test.ts`, `diorama-objects.test.ts`, `diorama-svg.test.ts`, `skew-view.test.ts` | isometric projection/bounds/grid/labels; wall prisms+cubes, standee geometry, depth sort with id tie-break; explicit HP arc (start/top, length, full circle), visible track, turn ring, `DioramaSvg` floor/walls/tokens/rings/labels, hidden-token allowlist, top-layer labels, SVG snapshot; skew matrix/viewBox and skewed `SceneSvg` |
| `tests/unit/scene/render-model-vitals.test.ts`, `scene-member-vitals.test.ts`, `scene-preview-vitals.test.ts`, `gm-run-token-panel-vitals.test.ts`, `gm-run-readonly-vitals.test.ts`, `scene-run-canvas.test.ts` | R-10 live sheet HP: `hpFromSummaryVitals` by `healthVitalId`, `sceneMemberVitalsFromRoster`/`runTokenHp`, `toRenderModelFromRecord` third argument (linked `showHp` token gets sheet HP, manual fallback, unlinked manual, hidden unchanged, no provider = old behaviour), GM preview jsdom with a real `SceneSvg`, GM-RUN token panel/read-only list/run canvas, TV/player allowlist adapter untouched |
| `tests/unit/scene/diorama-wall-style.test.ts`, `diorama-walls.test.ts`, `diorama-wall-dash-render.test.ts`, `scene-walls-fixture.test.ts`, `tests/support/scene-wall-style.ts`, `scene-walls.ts`, `tests/visual/scene-walls.spec.ts`, `scene-walls-helpers.ts` | R-11 walls: `wallWidthCells` (polyline/open `arc`/`path` width, 0.24 for rect/ellipse/polygon/closed arc), `wallDashArray` (`dashSpacing` only with `dash:true`), diorama prism thickness and dashed visible edges (top + vertical, deduplicated, canonical, cutaway/ghost/aura, soft textures, CSG), default markup byte-identical without `dash`; curved-wall joins: ellipse/arc smooth vertices get miter wedges (`join:`), sharp corners and straight walls keep `cube:` (ellipse 1.2 → 40 joins, closed arc → 20 joins + 2 cubes, straight path from `L` → cubes only); `Wall styles` fixture 24×16 (solid 0.24/0.45/0.8, dashed 0.24/0.45/0.7, closed rect/path wall, two tokens) and the TV diorama/flat + editor scenario |
| `tests/unit/scene/scene-label-contrast.test.ts`, `scene-token-label-size.test.ts`, `diorama-curved-wall-joins.test.ts`, `scene-label-token-obstacles.test.ts`, `scene-token-rings.test.ts`; `tests/support/scene-token-rings.ts`, `tests/visual/token-rings-helpers.ts` | VISUAL-FIX display/scene: paper zone/marker labels — WCAG contrast with label opacity (zone 6.48/4.71, marker 7.51/5.32 at 0.85; old fills on paper 1.95/1.69), `tokenLabelHalo` halo + dark leaders in flat/diorama markup, dark stone unchanged; D18 token labels — default 0.26 cell, `tvTokenLabels` 0.32 cell flat, `skewLabelScale` compensation (≥12 px at 1920), `skewLabelScale` frame maths; curved wall joins — outer offset q ≤ 1.02 (old cubes 1.11), join/cube counts, 0.24 prism width, straight walls keep `cube:`; UI-14 token obstacles — zone/marker/wall labels avoid token boxes on showcase flat/skew/diorama, minimal up→down→right→left shift with clearance 4, token labels ignore obstacles, `expectPaperLabelsReadable` also checks label×token overlap; UI-15 rings — turn ring inside the base (flat r 12.8/sw 2.4, diorama rx 21.56/ry 12.45/sw 2.4), HP outside (flat r 20.8/sw 5.6, diorama rx 29.39/ry 16.97/sw 4.8), gaps 4 / 4.23×0.9, low/mid/high HP colours, ghosts, hidden+active, old crossing geometry fails |
| `tests/unit/scene/curve-sampling.test.ts`, `scene-lod-silhouette.test.ts`, `scene-lod-budget.test.ts`, `label-layout.test.ts`, `scene-label-fixtures.test.ts`, `scene-label-dense.test.ts`; `tests/support/scene-lod-probe.ts`, `scene-lod-stress.ts`, `scene-label-fixtures.ts`, `scene-label-probe.ts` | D83 LOD and R-14 labels: sagitta formula and 0.35 px tolerance, FLAT/HIT/DIORAMA/KNIFE_TARGET profiles, caps (ellipse 8–128, wall 8–96, arc 2–512, cubic 1–256), multiples of 4, the 4096-step wall budget (`wallEllipseStepCap`), hit tolerance 0.00875 cells, determinism, data `arc`/`path`/`matrix` unchanged, silhouette ≤0.35 px, node/time budgets (arena not worse, stress −50.6% nodes / −50.6% bytes); wrap by words/hyphens, 2/3-line limits, diorama shrink 0.85 steps to `max(9 px, 0.6×)`, flat never shrinks, «…» truncation with `fullText`/`aria-label`/`<title>`, priorities, vertical shifts (up to 64) + horizontal/diagonal 2D rings (8), leaders, `unplaced`, `data-label-*`, 80-character names on 4×4/4×6, long zones and a dense 16×12 scene, matrix labels un-wrapped, frame from the wrapped box |
| `tests/unit/scene/vertex-edit-polygon.test.ts`, `vertex-edit-path.test.ts`, `vertex-edit-path-add.test.ts`, `vertex-edit-path-delete.test.ts`, `vertex-edit-arc.test.ts`, `vertex-edit-arc-angles.test.ts`, `vertex-edit-hittest.test.ts`, `vertex-edit-limits.test.ts`; `tests/support/vertex-edit-shapes.ts` | D83 vertex editing: polygon/polyline handles (move, snap 0.5/clamp, legacy off-grid neighbours, holes), add on an edge and delete minimums, path anchors/C controls with guides, add by L projection / C de Casteljau / A angle, delete anchor → L and control pair → L, arc centre/radii/start/end normalization (`0 ≤ start < 360`, sweep 0.5…359.5°, min radius 0.5), `A` flags, hit-test radius/priority, world↔local under `matrix`, no-op returns the same scene, strict validation of every candidate, 64/32/256/600 limits and CSG-result editing |
| `tests/unit/scene/scene-export.test.ts`, `scene-export-plan.test.ts`, `scene-export-safety.test.ts`, `scene-export-png.test.ts`, `scene-export-download.test.ts`, `scene-templates.test.ts`, `scene-user-templates.test.ts`, `scene-user-templates-storage.test.ts`, `scene-clipboard.test.ts`, `scene-clipboard-links.test.ts`, `scene-clipboard-limits.test.ts`, `scene-duplicate.test.ts`, `scene-duplicate-extra.test.ts` | D83 G5 core (13 files): export plan/file name/title/hidden tokens, standalone SVG (xmlns, viewBox, role/title/system font, editor artifact and hidden-token cleanup, HP by `showHp`, forbidden tags/attrs/URIs re-checked), PNG raster size (2× default, 0.25–8×, ≤4096 px/16 MP), background resolution, jsdom PNG/canvas/download/abort, error codes; five built-in templates and strict trial parse, id materialization and singleton groups, user templates in `localStorage` (v1, limit 20, broken/foreign storage, links stripped, no portals/initiative), duplicate plan (name, ids, groups, initiative remap, no portals, kept links, PC conflict, limits) and clipboard JSON (copy z-order, paste ids/groups, `sameTable` strip, PC conflict, offset/clamp, atomic 300/64/600, strict parse, no initiative/portals) |
| `tests/unit/scene/scene-vertex-edit.test.ts`, `scene-vertex-edit-keys.test.ts`, `scene-vertex-edit-canvas.test.ts`, `scene-vertex-edit-menu-model.test.ts`, `scene-vertex-edit-menu.test.ts`, `scene-layer-order.test.ts`, `scene-layer-move.test.ts`, `scene-layers-panel.test.ts`, `scene-layers-panel-actions.test.ts`, `scene-clipboard-ui.test.ts`, `scene-clipboard-offsets.test.ts`, `scene-export-dialog.test.ts`, `scene-create-dialog.test.ts`, `scene-create-flow.test.ts`, `scene-save-template-dialog.test.ts`, `scene-duplicate-flow.test.ts`, `scene-panel-actions.test.ts`; `tests/support/{scene-actions-harness,scene-clipboard-harness,scene-layers-harness,scene-g5-fixtures,scene-ui-test,scene-vertex-*,local-storage-stub,scene-summary}.ts` | D83 G4/G5 UI (17 files): vertex handle policy/drag/one undo/no-op, arrow/Delete/Esc and menu model, context-menu add/delete/arc flags, double-click add; layer blocks/focus rows/moves/selection sync/roving tabindex/keyboard, panel actions and copy/paste; clipboard UI `sameTable`/strip/offset/too-large toasts; export dialog 1×/2×/background/hidden tokens/cancel/errors; create dialog presets/user templates/location fit, create-from-template POST+PATCH with rollback, Save-as-template dialog and errors, duplicate flow in a chapter and a location without portals, Scene-panel buttons (export/duplicate/save-template) |
| `tests/unit/scene/scene-v11-width.test.ts`, `scene-v11-width-ops.test.ts`, `scene-v11-migration.test.ts`, `scene-stroke-width-panel.test.ts`, `scene-stroke-width-fixture.test.ts`; `tests/support/{scene-v11-width,scene-stroke-width,scene-stroke-width-fixtures}.ts` | D85 wall thickness (v11): strict `width` 0.1–2 for `rect`/`ellipse`/`polygon`/closed `arc` (bounds/errors, PATCH), `wallWidthCells`, flat stroke/dash and diorama prism thickness, `surfaceStyle` visibility and the panel field (`editableStrokeWidth`/`visibleStrokeWidth`, defaults 0.24/0.2, hidden fill keeps the value, `dash`/`hazard`, step/clamp, `readOnly`, group selection), `updatePolylineWidth` for all shapes and `width` kept by transform/vertex-edit/duplicate/clipboard/user templates/knife, lazy v10→v11 identity (`width` on a new shape → null, groups/matrix/portals/initiative kept), `upgradeSceneV10`, v11 strict and v12+ refusal, the `Stroke widths` fixture and flat 48 vs 9.6 / diorama prism width |
| `tests/unit/data-upgrade-scenes-v11.test.ts`, `tests/unit/api/import-scenes-v59.test.ts`, `tests/unit/transfer-portable-v59.test.ts`, `tests/unit/openapi-scene-v11.test.ts`, `openapi-scene-v11-matrix.test.ts`; `tests/support/{portable-v59-fixtures,data-upgrade-scenes-helpers,openapi-scene-helpers}.ts` | v11 contracts: `data:upgrade` v11 no-op (`width`/matrix/groups/portal/token group, `width` only on polyline/open arc/path, invalid `width`/`groupId`/`texture` refused, v12/v13 newer-version error), 10→11 identity (`rev+1`, `.bak`, `width` on a new shape refused), 9→11 and 8→11; API `import` 5.9→v11 with `width`, invalid `width` → `scene_restore_failed`, 5.8→v11 with groups/matrix/texture/portal, 5.0–5.8 `width` on new shapes → `invalid_table`, D84 debt (invalid/mixed token `groupId` in 5.8 → `scene_restore_failed`); portable round-trip with `width`/texture/matrix/groups/portal, legacy `width` → `invalid_table`, newer formats rejected; OpenAPI schema `width` on every shape, `v: 11`, PATCH `v: 10` → 400, transfer/import rules, Ajv v11-matrix |
| `tests/unit/scene/scene-v10-token-groups.test.ts`, `scene-token-groups.test.ts`, `scene-token-groups-move.test.ts`, `scene-token-groups-transfer.test.ts`, `scene-token-groups-templates.test.ts`, `scene-token-groups-display.test.ts`, `scene-v10-migration.test.ts`; `tests/support/scene-token-group-fixtures.ts` | D84 token groups (core): strict v10 `token.groupId` accepted/re-read, several token groups and primitive groups with distinct ids, singleton token group accepted, invalid ids → `token.groupId is invalid`, mixed primitive+token `groupId` → 400 `groupId cannot be shared by primitives and tokens`, PATCH `v: 10` accepted / `v: 9` → 400, 64-token limit with a group; `groupTokens`/`ungroupTokens`/`resolveTokenGroupSelection`/`expandSelectionToTokenGroups`/`tokenGroupMembers`/`pruneSingletonTokenGroups`; common-clamp move at edges and opposite edges, mixed selection, 0.5 step and no-op, per-token `visible`/`showHp`/HP/initiative/PC uniqueness, `transformTarget` → `null`; duplicate/clipboard/templates remap and strip; display/player/render-model omit token `groupId` while primitive `groupId` stays; lazy v9→v10 identity with `token.groupId` rejected, v5–v8 → v10 chain, `upgradeSceneV9` scope and `lenientGeometry` |
| `tests/unit/data-upgrade-scenes-v10.test.ts`, `tests/unit/api/parties-scenes-token-groups.test.ts`; `tests/support/{portable-v58-fixtures,data-upgrade-scenes-helpers}.ts` | `data:upgrade` 10→11 identity (`rev+1`, `.bak`, `width` on a new shape refused) and token-group validation; API PATCH token groups, mixed body, PC uniqueness and player 403; portable 5.8 and import 5.8/v10 compatibility (the v11 contract row above covers the current envelope) |
| `tests/unit/scene/scene-token-group-selection.test.ts`, `scene-token-group-press.test.ts`, `scene-token-group-panel.test.ts`, `scene-editor-canvas-token-groups.test.ts`, `scene-editor-canvas-token-groups-menu.test.ts`, `scene-editor-controller-token-groups.test.ts`, `scene-toolbar-token-groups.test.ts`, `scene-token-groups-gm-run.test.ts`; `tests/support/{scene-token-group-ui,scene-token-groups-canvas,scene-token-groups-controller,scene-toolbar-props}.ts(x)` | D84 UI: token click/toggle/expand policy and selection helpers; `planTokenPress` stack/Alt/Ctrl/Shift rules (Alt next and single, Ctrl/Cmd top single, Shift group toggle, Ctrl+Shift single, selected group/multi not narrowed); canvas group drag with the shared clamp, one `onChange`, no transform handles, context menu «Select group»/Group/Ungroup and the mixed-selection hint; controller group/ungroup and undo/dirty; toolbar group hint/size and mixed disabled state; token/group panel group info, members, select/ungroup; GM-RUN group label read-only; draft restore is covered by the drafts row |
| `tests/visual/scene-vertex-edit.spec.ts` + `.tablet.spec.ts`, `scene-layers.spec.ts` + `.tablet.spec.ts`, `scene-export.spec.ts` + `.tablet.spec.ts`, `scene-templates.spec.ts` + `.tablet.spec.ts` | D83 browser scenarios (desktop and tablet): vertex polygon/path/arc handles, one-undo drags, add/delete, menu and A flags; Layers list/groups/selection/keyboard/copy-paste and block moves; export dialog, SVG/PNG download, hidden tokens and HP; built-in/user templates, location presets, Save as template and duplicate without portals; axe/overflow/i18n checks; helpers `scene-vertex-edit-helpers.ts` and `scene-g5-helpers.ts` |
| `tests/visual/scene-stroke-width.spec.ts` (desktop 1); `tests/support/scene-stroke-width.ts`; `scene-scratch-helpers.ts` | D85 `width` scenario on a temporary `Stroke widths` scratch scene (24×16, four wall pairs at 1.2 vs 0.24, title label, two tokens): TV diorama top-face span of the thick prism is wider for `rect`/`ellipse`/`polygon`/closed `arc`; curved-wall smoothness in the same DOM — thick ellipse 40 `join:`/0 `cube:` with normalized outer offset q ≤ 1.02 (old axis cubes 1.11), thick closed arc 20 `join:` + 2 `cube:` at the chord corners, thin 0.24 ellipse 40 `join:`/0 `cube:` with q ≤ 1.02; TV flat `stroke-width` 48 vs 9.6 without a dash array, editor field 1.2 on all four forms, 0.24 on the default wall, edit 1.2→0.6 → canvas `stroke-width` 24 → PATCH/Save persists 0.6; baselines `scene-stroke-width-{tv-diorama-dark,tv-flat-dark,editor-desktop}-en.png` and the polygon editor frames `scene-vertex-polygon{,-menu}-desktop-en.png` |
| `tests/visual/scene-token-groups.spec.ts` + `scene-token-groups.tablet.spec.ts`; `scene-token-groups-helpers.ts` | D84 editor token-group scenarios (desktop and tablet): selected group, single token, context menu («Select group»/Group/Ungroup) and mixed selection; temporary “Token groups workshop” table (T1+T2 grouped, T3/T4 outside, 2 rectangles); shared-clamp drag, absent transform handles, Ctrl/Cmd/Alt/Shift selection, Ctrl+G/Ctrl+Shift+G, hint row; axe/overflow/i18n checks. Baselines: `scene-token-groups-{selected,single,menu,mixed}-desktop-en.png` and `scene-token-groups-tablet-en.png`; GM-RUN uses the reworded `runCanvasHint` |
| `tests/unit/display/display-view.test.ts`, `diorama-memo.test.ts`, `display-controls-view.test.ts`, `display-screen-occlusion.test.ts`, `display-live-hook.test.ts` | TV/tablet three-view mode (flat/skew/diorama, default diorama on TV) and local persistence; GM override precedence and clearing; `DioramaSvg` memoization under unchanged props / rebuild on scene or turn change; three-button view group visibility, labels and disabled state under override; D81: the override wrapper (`display-view-by-gm`/`data-overridden`), `title`/`aria-label` hint and no visible «Chosen by the GM» text with disabled buttons, no wrapper without an override; all three TV views pass `fit="content"` with 4:3; TV client transport: initial snapshot, `ready`/`changed`/`gone`, coalesced GETs, `304` without a pulse, fallback, reconnect snapshot, hidden/visible tab, `online`, `404`, `429`/`Retry-After`, and fallback without `EventSource` |
| `tests/unit/display/display-motion.test.ts`, `display-motion-hook.test.ts`, `tests/unit/scene/token-motion.test.ts`, `scene-token-motion.test.ts` | TV token motion: snapshot/scene/view reset, common tokens with changed `x`/`y`, size-only and removed-token cases, duration 180–320 ms and flat/isometric offsets; hook first frame/snapshot/view/reduced-motion; renderer WAAPI on token, label and leader, ghost/focused selection, interruption from the current visual point, reset/unmount and reduced-motion; existing `SceneSvg`/`DioramaSvg` memo tests stay green and a motion batch does not rebuild their projection |
| `tests/unit/scene-view.test.ts` | gallery/viewer model: scene → SVG view keeps hidden tokens for the GM and drops scene metadata |
| `tests/unit/scene-selection.test.ts` | marquee selection of shapes and tokens, Shift-click toggling, group bounds and clamped group move |
| `tests/visual/scene-editor.spec.ts`, `scene-editor.tablet.spec.ts`, `scene-save.spec.ts` | Workspace editor via `/gm?mode=edit`: context menu and element submenus, long-press touch, polygon/line Done and completion paths, panel widths 360/340 and the four inspector tabs (Properties/Layers/Scene/Initiative), token panel, on-map shape panel, marquee group, tablet slide-over properties, Russian menu and dark/warm themes; axe serious/critical on the editor and viewer; full save round-trip after deleting a token that was in initiative. The old library/overview portal and its `Back to scenes` header were removed |
| `tests/visual/scene-curves.spec.ts`, `scene-curves.tablet.spec.ts`, `scene-csg.spec.ts`, `scene-csg.tablet.spec.ts` | v7 curves (arcs, Window walls, cubic paths) and the exact Boolean scenario: operand selection, Merge/Subtract previews with exact crop, Subtract apply producing one `path` with an arc cut and a round hole whose `d` matches the preview; tablet 340 px panel; phone result in the viewer without Boolean controls (desktop/mobile/tablet baselines) |
| `tests/visual/scene-transform.spec.ts`, `scene-transform.tablet.spec.ts` | transformed scene (`tests/support/scene-transform.ts`, `tests/visual/transform-helpers.ts`), 9 tests: desktop — full group selected (world frame, four corner handles, rotate handle, neutral Transform fields), numeric Apply on the group (Angle 15, Scale X 110) with a reload check, a single transformed shape with decomposed fields, rotate with Shift 15° plus undo/redo and Reset, resize (group in world axes with Shift, single shape in local axes), TV flat/skew/diorama with tokens; mobile — the read-only viewer and the TV for the transformed result without handles or fields; tablet — the 340 px properties panel with the group frame/handles, numeric Apply and the applied result on the canvas. 15 new PNG baselines under `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-transform*/` (desktop 10: group, group-applied, single, rotate, reset, resize-group, resize-single, tv-flat, tv-skew, tv-diorama; mobile 2: viewer, tv; tablet 3: group, applied, applied-canvas) |
| `tests/visual/scene-texture.spec.ts`, `scene-texture.tablet.spec.ts` | texture showcase (`tests/support/scene-texture.ts`, `tests/visual/texture-helpers.ts`): desktop — TV flat Off/Soft/Strong after PATCH and reload, diorama Soft/Strong, skew Soft (declared patterns and unique ids, `data-texture`, world-coordinate pattern for matrix shapes, readable token labels, paper zone/marker halos via `expectPaperLabelsReadable` — `tokenLabelHalo` stroke 2.4, `paint-order="stroke"`, label boxes inside the map, on TV/editor/mobile/tablet; hidden token/portal not leaked, axe/overflow/i18n checks), editor Soft → Strong via the Select with a reload/reopen check (tokens, labels, portal and geometry unchanged); mobile — player screen at Strong and read-only viewer; tablet — 340 px panel with the Select and hint inside, canvas Soft → Strong and TV flat. Baselines cover the TV, diorama, skew, editor, mobile viewer and tablet panel under `tests/visual/__screenshots__/{desktop,mobile,tablet}/scene-texture*/` |
| `tests/visual/scene-resize.spec.ts` + `.tablet.spec.ts`, `scene-knife.spec.ts` + `.tablet.spec.ts` | D77 resize and knife (desktop and tablet): resize 130×130 → 150×130 with neighbour push, list/overview refresh and F5; Split/Window on a round wall and filled circle with strict Save/F5 and the miss toast; desktop and tablet; fixtures `tests/support/scene-resize.ts` (103) and `scene-knife.ts` (332), helpers `scene-resize-helpers.ts` (447) and `scene-knife-helpers.ts` (657) |
| `tests/visual/scene-door-links.spec.ts` + `.tablet.spec.ts` | D78 adjacent door links (desktop and tablet): mutual portals for adjacent scenes, a manual portal kept, an already-linked pair skipped, repeat creates nothing, arrows/labels, F5, axe, mobile read-only; fixture `tests/support/scene-door-links.ts` (95), helper `scene-door-links-helpers.ts` (357) |
| `tests/visual/gm-workspace.spec.ts` | Workspace modes and URL persistence (mode/scene/location/chapter), shared header, Done/save/refresh, phone read-only notice |
| `tests/visual/scene-walls.spec.ts` | R-11 wall styles (desktop): solid walls 0.24/0.45/0.8 and dashed walls 0.24/0.45/0.7 with different `dashSpacing`, closed rect and `width` 0.5 path walls, TV diorama dark/soft and flat dark, editor canvas; asserts prism thickness, `data-wall-dash` placement, step parity with flat, cutaway/ghost/aura and soft textures; fixture `tests/support/scene-walls.ts` (262), helper `scene-walls-helpers.ts` (168) |
| `tests/visual/scene-vertex-edit.spec.ts` + `.tablet.spec.ts` | D83 vertex editing (desktop and tablet): polygon handles, drag with one undo, add on an edge, delete, context menu and keyboard; path L+C+A anchors, control points, `largeArc`/`sweep` flags and control-pair deletion; arc centre/radii/endpoints with a single undo for a centre drag; tablet touch handles for polygon and path; fixture/helpers `tests/support/scene-vertex-*` (138/91/219), `scene-vertex-edit-helpers.ts` (283) |
| `tests/visual/scene-layers.spec.ts` + `.tablet.spec.ts` | D83 Layers tab (desktop and tablet): flat list, group block, selection↔canvas sync, Ctrl/Cmd and Shift selection, keyboard, copy/paste; block moves ±1/front/back and Alt+arrows; tablet slide-over, Layers tab, selection and Escape; harnesses `scene-layers-harness.ts` (79), `scene-g5-helpers.ts` (297) |
| `tests/visual/scene-export.spec.ts` + `.tablet.spec.ts` | D83 export (desktop and tablet): dialog with flat/skew/diorama and SVG/PNG, SVG/PNG download, hidden GM tokens excluded, HP only with `showHp`, PNG 1×/2× and transparent/scene background, cancel/abort; tablet dialog from the Scene tab, PNG options and cancel; mocks in `tests/support/scene-export-mocks.ts` (156) and `scene-g5-helpers.ts` |
| `tests/visual/scene-templates.spec.ts` + `.tablet.spec.ts` | D83 templates and duplicate (desktop and tablet): creating from a built-in and a user template, location canvas fit and Save as template, duplication in a chapter and a location without portals; tablet template dialog and Room creation; fixtures `scene-template-fixtures.ts`, `scene-g5-fixtures.ts` (230), `scene-actions-harness.ts` (395) |
| `tests/visual/gm-workspace-tree.spec.ts` | Tree library in `/gm?mode=edit`: chapter/location create-rename-delete, scene from template, rename, duplicate, order and delete; the shared chapter/location dialogs are covered by the same tree scenarios |
| `tests/visual/gm-workspace.spec.ts` | SCENEWORKSPACE modes on `/gm`: run ↔ edit without reload, `mode`/`scene`/`location` in the URL, F5, phone without the switch, tree location → `LocationOverview` → scene editor, Done to overview/cleared selection, live-edit warning, no-scene hint. Shared session and inline editor are covered here; full visual baselines with the new header are refreshed in a separate visual pass |
| `tests/visual/gm-run.spec.ts`, `gm-run.tablet.spec.ts`, `gm-run-helpers.ts` | GM Run workspace at `/tables/<id>/gm` (`/run` redirects, `?scene=` persists; opening a scene does not air it): GM-only access, read-only geometry, token select/drag/HP/visibility, add PC from roster, initiative, portal transition switching the active scene/TV, GM TV-view push (flat/skew/diorama/As on TV) with TV manual choice and override precedence, edit-scene entry, phone read-only; desktop, tablet and mobile; the fixture scenes carry `texture: 'soft'`; linked tokens show live sheet HP in the GM preview and GM-RUN (R-10); GM-RUN header: scene name + context readable in full at 1024 (`gm-run-scene-name`/`gm-run-context`, no `gm-run-on-tv`), only the TV link-status pill `gm-run-tv-status` (`data-state` live/off), «Show live» in the Initiative panel, the scene lists without text (dot/highlight + `aria-current`), the view-by-GM hint without a visible badge; **Back to table** returns to the previous table place (the same tab or Scenes layer) and a cold run entry replaces to the table overview |
| `tests/visual/display.spec.ts` | TV 1920 active scene as a diorama in three themes and RU; flat, skew and diorama manual views (D81 auto-fit content frame, 4:3, `data-fit="content"`); live SSE updates (no 2.5 s GET while live, a scratch scene rename arrives via `changed`), fallback polling when SSE is blocked, revoke → unavailable; D18: token label ≥12 px in diorama, flat and skew (screen-space glyph em through `getScreenCTM()`; the dense 24×24 arena stays the D67 limit); hidden tokens absent; 32×32 controls, one-row TV corner and three-button view group; tablet 810, phone 412 and the audit widths 360/768/1024 stay flat; UI-9: complete scene title on 810 and 412 (`display-scene-title`, own row, ≤2 lines) and one line on the TV; UI-12: legend overlay on md+ and the same row below the map on the phone without overlapping token labels; UI-13: footer fits the 412 scroller with no horizontal overflow; UI-15: `expectTurnRingSeparated` checks the turn/HP bands, colours and gap in diorama/flat/skew and the mid-HP Ash scout case (`scene-occlusion.spec.ts` uses the same helper); the audit loop also checks header, scene, status, flat policy and no horizontal overflow at 360/768/1024 |

Display pages hold a live SSE stream: `openApp` skips `networkidle` for `/display/*`, the specs wait for `data-mode="live"` (or `"fallback"` when they block `/events`) and the screenshots are taken in live mode. The live transport tests use a scratch party so the shared display fixture is not mutated.

Manual SSE check: through the reference nginx, `curl -N` on
`/api/display/<token>/events` yields `retry: 3000`/`ready`, then `changed`
after a scene edit, `ping` every 20 s and `gone` after revoke; the direct
`127.0.0.1:3001` (LAN/no-proxy) stream behaves the same. Proxy settings and
diagnostics are in [deployment.md](deployment.md#server-sent-events-sse).

The table stream is cookie-authenticated, so its manual check is in the browser:
open a table, confirm one `/api/parties/<id>/events` request in Network, then edit
another tab (a journal note or a scene name) and expect only matching resource
GETs. While the stream is healthy the 4 s/10 s GETs and the 10 s display-status
GET do not repeat; a 60 s safety GET is the only idle read. If updates stop,
check `/api/health` (`live.connections`, `live.hubs`, limits), the `ready`/`ping`
sequence and whether the stream is in fallback (the former intervals resume) or
closed by `429`/`401`/`403`/`404`. A hidden tab closes the stream; returning opens
it again and makes a snapshot GET. Table and GM-workspace pages therefore skip
`networkidle` in the visual helpers; visual tests wait for their concrete data
instead.
| `tests/visual/display-motion.spec.ts`, `display-motion.tablet.spec.ts`; `display-motion-helpers.ts` | TV token motion with explicit `reducedMotion: 'no-preference'`: real GM-RUN drag on the TV diorama, flat/skew single and group PATCH moves, WAAPI start/duration/easing, label and leader sharing the offset, final token base coordinate, view change without motion, hidden token disappears, reduced-motion TV, phone 412 and tablet 810; no PNG baselines change |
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
| `tests/unit/data-upgrade-parties*.test.ts`, `tests/unit/parties/party-v5-record.test.ts`, `tests/unit/api/parties-player-locations.test.ts`, `tests/unit/api/parties-scenes-visible.test.ts`, `tests/unit/api/auth-pre-consent.test.ts` | party v5 and locations: `visibleToPlayers`, upgrade to party 5, player-visible locations and composites, allowlist scenes without tokens, pre-consent 5.10 backup |
| `tests/unit/scene/scene-viewer*.test.ts`, `tests/unit/scene/skew-content-bounds.test.ts`, `tests/unit/narrative.test.ts`, `tests/unit/api/display-member-name.test.ts` | viewer shell and pan, player skew bounds, Markdown narrative, display member names |
| `tests/unit/export/format.test.ts`, `tests/unit/export-completeness.test.ts`, `tests/unit/openapi-equivalence.test.ts`, `tests/unit/docs-decisions.test.ts`, `tests/unit/i18n-split-equivalence.test.ts` | export format completeness, OpenAPI canonical equivalence, decision references and dictionary split parity |
| `tests/support/party-fixtures.ts`, `tests/support/table-fixtures.ts`, `tests/support/layout-fixtures.ts` (`sceneSummary`) | shared party/player/sheet and portable-table fixtures; layout factories and the scene summary used by the on-air UI tests |

## Integration tests

`tests/integration/` is the layer that exercises a real process boundary
without leaving Vitest. It has four files and ten tests, and it runs inside the
ordinary `npm test` / `npm run verify` unit step (there is no separate script).
The mail tests skip with an explicit reason when `openssl` is missing;
`lan-cookie.test.ts` runs against real route handlers in production mode.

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
- `lan-cookie.test.ts` — LAN production cookies: the session and language
  cookies lose `Secure`/`__Host-` on LAN and keep them on public HTTPS; the
  pre-consent path clears the session through the shared builder, so no
  `__Host-` cookie is left behind after account deletion.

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

Playwright renders the app in Chromium and compares screenshots with the
baselines. Host screens keep theirs in `tests/visual/__screenshots__/`; a game
plugin keeps its own inside the plugin folder, next to the spec:
`src/games/<id>/tests/visual/__screenshots__/`.

The public display screen (diorama/skew/flat on TV, flat tablet/phone, GM view
push), the scene editor and the other scene surfaces are covered by
`tests/visual/display.spec.ts`, `scene-editor.spec.ts`,
`scene-editor.tablet.spec.ts`, `scene-transform.spec.ts`,
`scene-transform.tablet.spec.ts`, `scene-texture.spec.ts`,
`scene-texture.tablet.spec.ts`, `scene-resize.spec.ts`,
`scene-resize.tablet.spec.ts`, `scene-knife.spec.ts`,
`scene-knife.tablet.spec.ts`, `scene-door-links.spec.ts`,
`scene-door-links.tablet.spec.ts`,
`scene-walls.spec.ts`, `scene-stroke-width.spec.ts`,
`scene-token-groups.spec.ts`, `scene-token-groups.tablet.spec.ts`,
`scene-vertex-edit.spec.ts`/`.tablet.spec.ts`,
`scene-layers.spec.ts`/`.tablet.spec.ts`,
`scene-export.spec.ts`/`.tablet.spec.ts` and
The TV token-motion specs `display-motion.spec.ts` and `display-motion.tablet.spec.ts` run with an explicit `reducedMotion: 'no-preference'`; the rest of the suite keeps `reduce` and the still baselines. They assert WAAPI calls, final DOM coordinates and no leftover transforms without PNG baselines.
`scene-templates.spec.ts`/`.tablet.spec.ts` (D83). The editor specs exercise the
context menu, touch long-press, polygon/line completion, the Transform section,
the Surface texture Select, resize/knife saving, the door-links dialog,
Back/Forward and panel widths in addition to the screenshots.

The TV, the read-only scene viewer and every `ScenePreview` use the content
auto-fit frame (4:3 on the TV), the TV header controls follow one row and
«В эфире»/Live is the single scene-status term. The player's active card is
marked by a ring, the GM view lock is checked through `display-view-by-gm`/
`data-overridden` plus `title`/`aria-label`, and the editor back button is
`ChevronLeft` + «Back to scenes». Auto-layout and X/Y-then-drag races in
`locations-overview.spec.ts` are handled in the test, not by weakening the app
(`expect.poll` on the saved placements and `expectEastAt` by the tile
`aria-label`; see [Determinism](#determinism)).

The five visual-seed scenes, the arena/occlusion fixtures and the
`scene-texture` showcase carry `texture: 'soft'` (or switch between
Off/Soft/Strong), so TV, GM-RUN, player and editor shots show the patterned
surfaces; the `scene-transform`, CSG and curve fixtures stay `off`. The visual
setup seeds a dedicated `visual-display` account with a party, a vector scene,
an active-scene link and a display token, so the TV snapshot is the real public
payload (the hidden token is filtered out) and the editor is opened through
`?tab=scenes`. The TV shot sets its viewport to 1920×1080 inside the desktop
project, because the screen is not a separate Playwright project.

Playwright renders the app in Chromium and compares screenshots with the
baselines. Host screens keep theirs in `tests/visual/__screenshots__/`; a game
plugin keeps its own inside the plugin folder, next to the spec:
`src/games/<id>/tests/visual/__screenshots__/`.

- Projects: `desktop` (1440×900) and `mobile` (Pixel 7); host `tablet`
  (1024×768) only for `tests/visual/tablet.spec.ts`, which covers dashboard,
  showcase, demo, settings, new, admin, archive, connect and the guest share link. The same file has a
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

The axe gate (`a11y.spec.ts`, tagged `@fast`; the dark/warm block also carries
`@desktop`) runs in the host `desktop` and `mobile` projects and covers the key
host screens, the D&D 5e sheet and both Dark Heresy sheets (`dh1`/`dh2`) in
view and edit modes. `button-name` has a zero budget for every sheet, and any
other `serious`/`critical` WCAG 2.0/2.1 A/AA finding fails the gate. On a phone
the edit-mode pass covers the active section and the pinned characteristics
bar; on desktop it opens every section. The light page matrix is extended by
dark and warm axe runs of `/`, `/terms`, `/privacy`, `/login`,
`/reset-password` and both wizard done-steps (`/new?game=dnd`,
`/tables/new?game=dnd`) — 12 themed page tests plus the two dark/warm
dashboards — which pin the Rule 10 accent-text fixes (`@fast`, `@desktop`).

The 641–767 phone band has its own spec (`mid-band.spec.ts`). Phone card layout
starts at the same `< 768 px` threshold as `isPhoneView`, and the
`.compact-mobile-card` rules use a container query over the app shell so the
band follows the effective width under UI scale. The spec asserts the card
actions row (`space-between`, 8 px gap, no overflow), the compact **My tables**
action tiles (64–120 px, descriptions hidden, one column) at 641 and 767, and
captures the dashboard at 641 and 767 (`dashboard-641-en.png`,
`dashboard-767-en.png`). It guards 390 (phone layout), 768/1024 (two/three
columns with 234 px cells, tiles and cards equal, descriptions visible) and 1440. Tailwind `sm:` utilities (640 px) keep their typography and density step
(`dense` 32, `touch` 40); the 641–767 band is the phone layout, not a global
breakpoint move. The dashboard and mid-band baselines are in the separate
`test(visual)` baseline commit for the compact tiles and the tables grid.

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
  only in the re-auth and delete dialogs, not on the page itself. The access
  panel is an in-flow banner on `/settings` and `/admin`: scrolling moves it
  out of the viewport, its computed position is not `sticky`, and the TOTP QR
  shot is taken without masking it; its desktop and mobile baselines are in the
  separate `test(visual)` baseline commit described below.
- `--shell-max` is 1152px; the header, content and footer share the same left
  edge (144/32/16 at 1440/1024/390), while the narrow columns are centered
  inside it. `layout-width.spec.ts` pins the shell and the character card grid:
  three columns normally, four in compact view. The **My tables** grid has its
  own rule (one column below `md`, then `md:grid-cols-2 lg:grid-cols-3` with
  234 px cells); the phone and `md+` geometry is pinned by `pages.spec.ts` and
  `mid-band.spec.ts`.
- Every core page has exactly one `h1` in `PageHeader`; screenshots cover
  `/login`, `/showcase`, `/demo`, `/privacy`, `/terms`, `/about`, `/new`, `/archive`,
  `/settings`, `/stats-editor`, `/admin`, `/admin/users`, `/admin/manage`, `/admin/mail`,
  `/reset-password`, `/verify-email`, errors and 404. The legal pages keep
  their text/version SHA.
- The suite ships PNG baselines under `tests/visual/__screenshots__/` (host)
  and `src/games/<id>/tests/visual/__screenshots__/` (plugins), grouped by
  project (`desktop`, `mobile`, `tablet`, `desktop-games`, `mobile-games`,
  `tablet-games`) and then by spec. They grow with the spec map and are not
  hand-maintained here: `npm run test:visual -- --list` prints the current
  cases, and `npm run test:visual:prune` lists obsolete PNGs. Project runs are
  one per scenario × project, not per PNG. `npm run test:visual:update`
  rewrites baselines; update them deliberately after a shell/width/theme
  change, never to hide a diff.
- `scripts/visual.sh` builds the app (unless `--skip-build`), starts a temporary
  production server with a temporary data directory, and runs Playwright.
- The script also checks for JS errors, horizontal overflow and mobile
  navigation.
- Run `npx playwright install chromium` once if the browser is missing.
- The engine smoke also needs `npx playwright install webkit firefox`.

The baselines for the dashboard windows, the in-flow access panel, the shared
stepper and the Rule 10 contrast work are committed separately as
`test(visual): обновить эталоны …` in the same change-set: the mobile dashboard
and mid-band frames, the desktop/mobile settings TOTP shots, the DH1 and DH2
mobile sheet frames and the D&D spell/death-save frames on desktop, mobile and
tablet (22 PNGs). `public/ui/theme-palette.png` is regenerated with the board
(`npm run ui:palette`), not by Playwright. The notes/Add sheet standard
(transparent note icons, outline view Add buttons) refreshes the affected game
sheet baselines in its own `test(visual): обновить эталоны …` commit.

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
- `/` (guest presentation), `/showcase`, `/demo` and `/new` have their own
  scenarios and baselines; `/new/manual` is checked by an assertion and shares
  the `/new` baseline.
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
  decides _what_ is rendered (rail, one section, pinned bands); `isCompactView`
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
- Touch targets: ordinary buttons, fields and icon buttons are at least 32×32 px
  below 768 px; the dialog and sheet close buttons (test ids `dialog-close` /
  `sheet-close`), destructive icon buttons and the shared stepper hit area are
  at least 40×40 px. The DH characteristic dots keep their 12 px look but have a
  24×24 hit box (the `dot` prop of `Checkbox`): the compact grid does not fit a
  bigger square, so a click test checks the edge of the enlarged box. A
  `Stepper` keeps its 24×24 visible square on every width; only the outer
  `StepButton` grows to 40×40 below 768 px (`icon-xs-touch`), and the DH/D&D
  specs pin both the visible square and the outer box (24 desktop / 40 phone).
  `sm` = 640 switches `dense` 32 / `touch` 40, while phone layout and the
  `icon-*-touch` / `icon-header` / close targets stay on `md` = 768; the
  641–767 band is still the phone one. A `NoteButton` row is 24×24 with a 40×40
  phone hit (`icon-xs-touch`); its compact form is 16×16 with a 32×32 phone hit
  (`::before`, `touch={false}` disables it for DH2 Influence). `AddButton`
  keeps the caller's `Button` size and only changes the tone.
- Sheet action standards in the game specs: `tests/visual/sheet-ui-standard.ts`
  exports `expectNoteButtonStandard` (transparent background, no border, icon
  colour equals the nearest `[data-system]` token for the empty/filled state,
  row 24/40 or compact 16) and `expectAddButtonStandard` (view = `background` +
  border, not `primary`; edit = `primary` + `primary-foreground`). DH1
  (`ui-standard.visual.spec.ts`), DH2 (`ui-standards.visual.spec.ts`) and
  D&D 5e (`ui-standard.visual.spec.ts`) use both helpers on a filled and an
  empty note and on view/edit Add; sandbox checks view/edit Add in
  `sheet.visual.spec.ts`, and D&D dialogs/editing reuse the helper. These are
  assert-only scenarios (no new baseline PNGs). The component contract is
  `tests/unit/sheet-action-buttons.test.ts`; the static per-game gate is
  `tests/unit/games-ui-standards.test.ts` (see _Unit tests_).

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
  so PNGs do not depend on the device pixel ratio. The TV token-motion specs
  explicitly switch to `reducedMotion: 'no-preference'` and have no PNG
  baselines; every still baseline keeps `reduce`.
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
- Two test-side races in `locations-overview.spec.ts` are handled with polling
  instead of weaker assertions (D82). Auto-layout is optimistic (`commitList` +
  `PUT /placement`), so `expect.poll` waits for the saved placements; after
  typing X/Y the fields hold the draft while the tile is still in the old cell,
  so `expectEastAt(x,y)` waits for the tile `aria-label` (built from the real
  `placement.x/y`) after each X/Y Enter and before each drag. `retries: 2`,
  `timeout: 90 s` and `expect.timeout: 15 s` are unchanged.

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

The tracked set grows with the spec map and is not hand-maintained here:
`npm run test:visual -- --list` prints the current cases and files, the HTML
report shows current coverage, and `npm run test:visual:prune` lists obsolete
PNGs. Most screens have a desktop and a mobile baseline; plugin baselines live
in their own folder inside the plugin. A deliberate visual change updates the
affected PNGs in the same commit as the source change, and a baseline that
moves without a UI change needs an explanation before it is committed.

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
when no component code changed. When a docs edit changes the map or the
`/docs/architecture` page, re-shoot with `--grep docs`:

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

| Spec                                                        | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pages.spec.ts`                                             | Login (sign-in, registration, recovery), dashboard, guest presentation, `/showcase`, `/demo`, settings, creation wizard, import dialog and the post-import creation review; phone dashboard windows (one column, compact 64–120 px table action tiles without descriptions, 234 px table card, compact character card, 641–767 included), `md+` 2/3 columns with equal 234 px cells, and the access panel in flow on `/settings` and `/admin` (scrolled out of the viewport, not `sticky`)                                                                                                                                                                                                             |
| `tables.spec.ts`                                            | `/tables` list (en/ru/empty), the creation wizard (steps replace one history entry, the header arrow is hidden on steps, the created screen's arrow leads to the origin or `/tables`), invite code/QR, `/join` confirmation and a real join; the GM table (overview, roster search, notes, journal, read-only sheet) and the player table; Back from a table opened on the dashboard returns to the dashboard, the **Characters** tab and a Scenes layer are restored after returning from a sheet (header arrow and browser Back), and a cold table entry leads to `/tables`; the owner table-export dialog and the **Backup All** download (5.0 envelope with owner tables); axe on the table screen |
| `sheet-tables.spec.ts`                                      | "Tables (N)" in the sheet header: owner-only table list, multi-table warning and links back to the tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `table-live.spec.ts`                                        | Real-browser table SSE: one `/api/parties/<id>/events` request on the overview, no 4 s resource GETs while live, an external rename arrives through `changed`, a hidden tab stops the resource GETs, and returning reopens the stream and makes a snapshot GET; no screenshot baselines                                                                                                                                                                                                                                                                                                                                                                                                                |
| `reset-password.spec.ts`                                    | `/reset-password`: the unavailable-email state and the request form (mail status mocked) that follows the sign-in layout                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `import-i18n.spec.ts`                                       | Import errors come from parser reason codes in both languages; Russian diagnostics never leak into the English UI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `import-drop.spec.ts`                                       | JSON import by drag-and-drop: on the dashboard import tile and in the dialog's drop area                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `basic-pages.spec.ts`                                       | Guest header, adaptivity, compact vs normal sheet view, the default view (no inputs or per-block buttons), the «Редактировать»/«Готово» toggle labels, cross-tab sync, functional checks without PNGs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `smart-back.spec.ts`                                        | Header Back under the history-first model: hidden on `/` and on the dashboard after returning; dashboard → sheet targets `/`; sheet → history → Back does not point forward and survives reload; cold history uses its parent; admin tab switches; settings tabs are history steps, a warm `?from=` is ignored and a cold `?from=` is honored; `/join` has its own Back; warm `/new` creation drops the wizard and leaves a clean sheet URL, a cold `/new` creation adds `?from=/`, DH1 `openNotes` opens once with `?panel=notes` cleaned; unknown/hidden `/new` catalog values are canonicalized; 404 and `/error/403` are not targets and a cold error has no dead Back                             |
| `creation.spec.ts`                                          | UI sign-in and the guest draft → account flow, including a sign-in on the same `/login` page that must not send the guest back to the creation wizard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `session-return.spec.ts`                                    | `?next=` after sign-in: a sheet link returns to the sheet, a guest opening `/character/<id>/history` is sent to `/login?next=…` and returns to the history, while stale `/new` and `/demo` targets fall back to the dashboard                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `dialogs.spec.ts`                                           | Host-level dialog geometry only (centered, inside the viewport); the dialog screens themselves live with the games                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `themes.spec.ts`                                            | Light / dark / warm themes; game-theme opt-in and the default core palette                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `user-menu.spec.ts`                                         | Profile menu (user, admin, RU), display settings, 80% UI scale, 140% text + 150% UI at 390                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `admin.spec.ts`                                             | `/admin/users`: list, create/edit/block/delete dialogs, sheet statuses, access panel; `/admin/manage`: games & editions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `connect.spec.ts`                                           | LAN `/connect` in light, dark and warm themes, en/ru: QR, text URL, steps and warning; public HTTPS returns 404; `DCS_CONNECT_URL` fixes the address so QR/baselines do not depend on the stand IP/port                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `share.spec.ts`                                             | Guest read-only share link (no edit toggle, no Add, read-only notes/tools), optional history tab, invalid link, owner dialog                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `history.spec.ts`                                           | Character history timeline, empty state, and DH1/DH2 label/code checks; the header arrow is the only Back (no content "Back to sheet" button)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `robustness.spec.ts`                                        | Load failures: not-found and retry screens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `i18n-raw.spec.ts`                                          | No raw translation keys in the rendered UI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `language.spec.ts`                                          | First-frame language: server-rendered `lang`/strings for cookie and `Accept-Language`, switch without reload, profile save                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `tablet.spec.ts`                                            | Tablet 1024×768 screens, landscape and portrait: dashboard, showcase, demo, tables, settings, new, admin, archive, share, connect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `a11y.spec.ts`                                              | axe gate on the key host screens (including `/connect`), the D&D 5e and both Dark Heresy sheets in view and edit modes (desktop and mobile; zero unnamed icon buttons), plus the Russian locale, the dark/warm dashboard and 12 dark/warm runs of `/terms`, `/privacy`, `/login`, `/reset-password` and both wizard done-steps (`@fast`; the themed block is `@desktop`); fails on `serious`/`critical`                                                                                                                                                                                                                                                                                                |
| `layout-width.spec.ts`                                      | Content cap (1760px, centered) and the character card grid: five columns at 1760+, four at 1440, three at 1024, two at 768, one at 393 (the **My tables** grid is covered by `pages.spec.ts` and `mid-band.spec.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `mid-band.spec.ts`                                          | The 641–767 phone band: dashboard cards use the phone layout (actions row `space-between`, 8 px gap, no overflow) and **My tables** is one column with compact action tiles (64–120 px, descriptions hidden) at 641 and 767 with baselines `dashboard-641-en.png` and `dashboard-767-en.png`; 390 stays on the phone layout; from 768 the tables grid is two columns (three at 1024) with 234 px cells where cards and tiles are equal, and the regular card renders without `compact-mobile-card`                                                                                                                                                                                                     |
| `character-order.spec.ts`                                   | Drag-and-drop card order with the keyboard, `PUT /api/characters/order`, persistence after reload; restores the original order afterwards                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `a11y-touch.spec.ts`                                        | Touch target sizes of the compact shell, the `/connect` address link/home button and sheets below 768 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/games/<id>/tests/visual/ui-standard*.visual.spec.ts`   | Plugin sheet action standard (assert-only, no baseline PNG): `NoteButton` empty/filled, row/compact, and `AddButton` view/edit on DH1, DH2 and D&D 5e; sandbox checks view/edit Add in `sheet.visual.spec.ts`. Uses `tests/visual/sheet-ui-standard.ts`; the static per-game gate is `tests/unit/games-ui-standards.test.ts`                                                                                                                                                                                                                                                                                                                                                                           |
| `admin-mail.spec.ts`                                        | `/admin/mail`: settings, queue and delivery states                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `archive.spec.ts`                                           | `/archive`: archived sheets, restore, delete and trash purge; archive/trash cards reuse the dashboard `CharacterCard` view and `PartyCard`; the **Tables** tab (owner and player cards, tab counts, restore, move to trash, clear archive, clear trash, `?tab=` deep links), an archived table returning Back to the Tables tab of `/archive`, and the read-only `/tables?archived=1` view with its back-like **Back to active tables** control                                                                                                                                                                                                                                                        |
| `table-archive.spec.ts`                                     | owner archives an active table from `/tables` through the confirmation and restores it from `/archive` (end-to-end); the archived table screen is read-only with the banner and no invite action, desktop and mobile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `docs.spec.ts`                                              | Public `/docs`: the root map, one long article (`/docs/architecture`) with sidebar, table of contents, code blocks and its own scroll container, the `docs-back-to-top` button and the **Back to Dashboard** link to `/`. The four PNG baselines (`docs-en.png`, `docs-architecture-en.png` in desktop and mobile) are rendered from `docs/*.md`, so a documentation edit can change them — update them in a separate `test(visual)` commit (see _Docs baselines_)                                                                                                                                                                                                                                     |
| `scene-transform.spec.ts`, `scene-transform.tablet.spec.ts` | The transformed scene: group selection with the world frame/handles/rotate and neutral Transform fields, numeric Apply with reload, a single transformed shape, rotate with Shift 15°/undo/Reset, resize in world vs local axes, TV flat/skew/diorama, read-only mobile viewer/TV, and the tablet 340 px panel with Apply and the applied canvas; the fixture stays `off`                                                                                                                                                                                                                                                                                                                              |
| `scene-texture.spec.ts`, `scene-texture.tablet.spec.ts`     | Surface textures: TV flat Off/Soft/Strong after PATCH and reload, diorama Soft/Strong, skew Soft; the editor's Surface texture Select (enabled while the location locks the background), Strong save/reopen and unchanged tokens/labels/portals; mobile player screen and read-only viewer at Strong; tablet 340 px panel with the Select/hint inside, canvas Soft → Strong and TV flat; checks for `data-texture`, declared patterns and unique ids, world-coordinate pattern of matrix shapes, readable token labels and paper zone/marker halos (`tokenLabelHalo`), no raw keys, no overflow and axe                                                                                                |
| `email.spec.ts`                                             | Email sign-in, verification and the second-factor screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `freshness.spec.ts`                                         | Dashboard reload, ETag revalidation and cross-tab updates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `maintenance.spec.ts`                                       | Maintenance probe, the maintenance screen and the return to the app                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `narrative-preview.spec.ts`                                 | Note tabs: narrative preview and switching                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `sandbox.spec.ts`                                           | The shipped sandbox plugin's sheet through the host: default view, Add in view (an empty Add sends no PUT), edit mode, autosave and the mobile sheet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `second-factor.spec.ts`                                     | Two-factor sign-in: challenge, recovery code and expiry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sheets-swipe.spec.ts`                                      | Swipe-to-close for the right-hand sheets on mobile                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `tools-menu.spec.ts`                                        | Header tools menu: export, backup and the guest/full menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Game sheets are hosted by the plugins, not by `tests/visual`. The plugin owns
its specs, its baselines and the list of what they cover; the per-plugin
coverage lives in the plugin's own docs (`src/games/<id>/README.md`, section
`Tests`). The host keeps only host screens and host fixtures.

Tests that only make sense in one project are tagged `@desktop`/`@mobile` and
filtered with `grepInvert`, so the report has no skipped duplicates.
`npm run test:visual:fast` (`@fast`) is the iteration subset; `--list` prints
the current cases.

### Other suites (outside the gate)

These are outside `npm run verify`; most run by hand against a built server. The
engine smoke runs in the separate CI job `engines`:

- `npm run test:perf` — Playwright with `playwright.perf.config.ts`: LCP 4 s,
  CLS 0.1, first input 500 ms, per-route JS budgets (`/login` 2,3 MB,
  `/demo` 2,76 MB = факт + 10 %), INP листа ≤ 200 мс, immutable-вендор,
  Excel worker и long task экспорта 60 строк; артефакты в
  `.perf-results/<stamp>/` (`perf-web.json`, `summary.json`,
  `perf-web.log`), `--assert` для гейта;
- `npm run bench` — Vitest benchmarks of normalize/derive/Excel/storage and the dense diorama (`tests/bench/diorama.bench.ts`);
- `npm run test:load` — autocannon scenarios (read list, save, parallel save,
  mixed, login storm, share page) and the 100-table `party-idle`/`party-active`
  profile; report-only unless `--assert` is passed;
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

`npm run test:webkit` / `test:webkit:mobile` / `test:firefox` run the functional
`tests/visual/basic-pages.spec.ts` in Playwright WebKit (desktop 1440×900 or
iPhone 16 profile) or Firefox/Gecko (desktop). `npm run test:engines` runs all
three projects: currently 99 tests (32 WebKit desktop, 32 Firefox desktop, 35
WebKit mobile). They take no screenshots and do not enlarge the Chromium PNG
matrix: [playwright.engines.config.ts](../playwright.engines.config.ts) imports
the base config and adds `desktop-webkit`, `desktop-firefox` and
`mobile-webkit`. The runs need `npx playwright install webkit firefox`.

WebKit does not send `Secure` cookies over plain HTTP, so `test:webkit`,
`test:webkit:mobile` and `test:engines` start the temporary server with
`DCS_COOKIE_INSECURE=1` (`--insecure-cookies`). `test:firefox` keeps the
production cookie flags, as do the default Chromium runs; do not use that flag
for a production-cookie check.

The `engines` job in [ci.yml](../.github/workflows/ci.yml) runs
`npm run test:engines` on pull requests and `workflow_dispatch`, in parallel
with the Chromium `visual` job. It installs WebKit and Firefox only.

This is an engine-level smoke, not Safari or Firefox: Playwright builds are not
stock desktop browsers, and `mobile-webkit` is an emulated iPhone viewport/UA,
not iOS Safari. No macOS/iOS Safari UI, Apple system fonts, extensions or device
features are covered. It tests layout, JavaScript, storage, focus and the
authenticated flow, but pixel-level Safari/iOS or stock-Firefox checks still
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

## Pre-deploy gate

`npm run verify` runs [`scripts/predeploy.sh`](../scripts/predeploy.sh):

1. lockfile check (`npm ci --dry-run`);
2. line endings: LF in the index and the working tree (`npm run eol:check`);
3. Prettier (scripts/configs/Markdown), clang-format, NSIS and PowerShell format checks;
4. ESLint, ShellCheck, PowerShell static rules, `makensis`/`windres`/`systemd-analyze` syntax checks, plugin boundaries, core purity and reverse imports; the systems gate
   (`npm run systems:check` — imports between all sixteen systems, cycles
   and file budgets; twelve systems are enforced today: storage, kernel, scene,
   live, display, parties, characters, identity, admin, mail, transfer,
   api-contract; ui-kit, games, compliance and engineering-meta are documented and covered by
   their own gates); regenerate the plugin
   registry/dictionaries from the manifests (the files are not tracked); build
   icons (`npm run icons:build`) and check the UI kit docs
   (`scripts/ui/kit-doc.mjs --check`); check that `docs/meta.json` matches the
   map in `docs/README.md`; validate `CHANGELOG.md` headings, the current
   version section and relative links (`scripts/changelog.mjs --check`); test
   layout (`npm run test:layout` — the 400-line limit and current exceptions;
   see [Test layout](#test-layout)) and plugin layout (`npm run plugins:layout`); legal scan (`scripts/legal/scan.mjs`) —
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

The palette board PNG (`public/ui/theme-palette.png`) is not part of `verify`:
`npm run ui:palette` rewrites it, so run it and include the PNG whenever tokens,
anatomy or standards on the board change. The unit step's
`tests/unit/ui-contract.test.ts` and `tests/unit/ui-board.test.ts` check the
tokens, the board HTML and the contrast numbers (not the pixels);
`npm run ui:kit` and `scripts/ui/kit-doc.mjs --check` keep the kit inventory in
sync with `kit.registry.ts`.

### Systems and file-size gate

`npm run systems:check` (`scripts/systems/check.mjs`) makes the boundaries in
[systems.md](systems.md) visible to the gate: which files belong to each of the
sixteen systems, what each system may import and which files are its public
entries. Enforced today: `storage`, `kernel`, `scene`, `live`, `display`,
`parties`, `characters`, `identity`, `admin`, `mail`, `transfer`,
`api-contract`; `ui-kit`,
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
capped by `TEST_ONLY_MAX` in `scripts/quality/check-dead-code.mjs` (the
allowlist for public-API test seams). A new test seam must be a deliberate
change — drop a production-dead export or raise the cap in the same commit and
explain the reason; lowering the cap as the test sims are wired or removed is
tracked debt. `npm run deadcode:check` reports the current counts; they are not
pinned in this page.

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
DCS_STAND_URL=https:// < host > \
DCS_STAND_LOGIN= < login > \
DCS_STAND_PASSWORD= < password > \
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
npm run build              # .next/BUILD_ID must be newer than the sources
npm run test:lan           # start a throwaway server, run the browser scenario
npm run test:lan -- --keep # keep the temporary data dir and server log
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

- guest `/` redirects to `/login` because the public presentation is off by
  default; the sign-in footer has no links to `/privacy` or `/terms`;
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
  `sudo apt-get install -y nsis g++-mingw-w64-x86-64` (NSIS 3 for the
  Windows `setup.exe`, MinGW-w64 for `dcs-tray.exe`), then
  `npm run release -- --kits --installer`. `release.mjs` builds the native tray
  first, then the three kits and `dcs-<version>-win-x64-setup.exe` before
  `SHA256SUMS`, so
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
    The Windows leg then runs `scripts\tray-smoke.mjs --app-dir <extracted>` with
    the same kit runtime: `--background` must start the tray, the hidden agent
    and the server (health 200, version matches `package.json`), the tray must
    have no visible window, a second `--background` must not create a second
    tree, and `--shutdown` must stop everything (exit 0, no leftover processes,
    free port, released `.instance.lock`, `shutdown.start`/`done` in
    `server.log`, no `shutdown.fallback`); see
    [What tray-smoke checks](#what-tray-smoke-checks).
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
  cancelled before the first step.
- **`smoke-installer`** (`needs: build`, `runs-on: windows-latest`, 30 min):
  downloads `portable-kits` and runs
  `scripts/l2/installer-smoke.ps1 -LogDir smoke-logs`; the scenario installs the
  L2 Windows `setup.exe` silently and checks shortcuts, the uninstaller,
  `kit-smoke`, updates over a stopped and a running tray, rollback and data
  preservation; see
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
and runs the self-contained scenario `scripts/l2/installer-smoke.ps1 -LogDir
smoke-logs` (a checkout script, also used for manual runs on the Win11 stand).
The job itself only checks out the repository, downloads the artifact, invokes
the script and uploads `smoke-logs/` as `l2-installer-smoke` on failure; a
fallback `if: always()` step removes app, shortcuts and registry if the script
was killed before its own cleanup. The script uses only built-in PowerShell
(`WScript.Shell` for `.lnk` files, `Get-CimInstance` for processes, node from
the installed app for `kit-smoke`) and never calls npm.

The scenario runs these stages on each invocation:

1. **Clean `/S` install.** Previous `%LOCALAPPDATA%\DigitalCharsheets`,
   shortcuts and HKCU entries are removed; stale old-style links (`start.cmd`,
   `Allow LAN access.lnk`, the Russian LAN link, a Startup link) are created on
   purpose. `setup.exe /S` runs through `Start-Process` + `WaitForExit(ms)` with
   a 10-minute deadline (`taskkill /PID ... /T /F` on timeout). The script
   checks the installed files (`server.js`, `start.js`, `launcher.mjs`,
   `desktop-agent.mjs`, `desktop-ops.mjs`, `desktop-protocol.mjs`,
   `desktop-settings.mjs`, `runtime\node.exe`, `start.cmd`, `package.json`,
   `lan-access.cmd`, `uninstall.exe`, `dcs-tray.exe`, the hidden manifest), the version against
   the setup name, the HKCU uninstall entry (`DisplayName`, `DisplayVersion`,
   `Publisher`, `DisplayIcon`, `InstallLocation`, `UninstallString`,
   `QuietUninstallString`, `NoModify`, `NoRepair`), and that neither `data/`
   nor `app\data` exists and no app process runs. Through `WScript.Shell` it
   checks the Start Menu folder (exactly one link → `dcs-tray.exe`, no link to
   `start.cmd`/`lan-access.cmd`, no LAN link), the desktop link →
   `dcs-tray.exe`, and no Startup link. Then `scripts/kit-smoke.mjs` runs
   through `app\runtime\node.exe` (`--headless --no-open`).
2. **Old console version.** `data\smoke-keep.txt` and portable
   `app\data\portable-keep.txt` are created; a `runtime\node.exe` process
   from the app folder plays the old console version. `setup.exe /S` must exit
   with code 2, must not kill the process and must leave app, data and
   shortcuts untouched.
3. **Stopped-app update.** `setup.exe /S` over the install must exit 0 and
   keep `data\smoke-keep.txt`, portable `app\data\portable-keep.txt`, the
   version, the desktop link, the absent Startup link and the uninstall entry.
4. **Running-tray update.** `desktop.json` is seeded with a free fixed port
   and `firstRunSeen: true`; a Startup shortcut → `dcs-tray.exe --background`
   is created; `dcs-tray.exe --background` must start one tray, one agent and
   one server, health 200 (`/api/health`) and the version (`/api/version`). A
   direct `--shutdown --report-running --app-dir <app>` must return code 4 and
   stop the tree. Then the tray is started again and `setup.exe /S` runs while
   it is live: exit 0, health 200 and the version again, `desktop.json` keeps
   the port and `firstRunSeen`, both data sentinels survive, the desktop and
   Startup (`--background`) shortcuts are still there, the tree was restarted
   and a new tray/agent/server set is running.
5. **Uninstall while running.** A `backups\smoke-backup-keep.txt` sentinel and
   a fake `data-move.json` are created, then `uninstall.exe /S` runs while the
   tray is live. It must stop the tray and server, remove the app files,
   shortcuts, `desktop.json`, `data-move.json` and HKCU entries while keeping
   the per-user data sentinel, portable `app\data` and `backups\` (a portable
   `app\data` keeps the app folder itself); the captured process ids must be
   gone. `/S` never calls the interactive `--uninstall-data` helper.
6. **Reinstall, rollback and recovery.** After a clean reinstall, the script
   locks `app\server.js` exclusively and runs `setup.exe /S`: the rename to
   `app.old` fails, the installer must exit 2 and leave the app, `data/`,
   shortcuts and the uninstall entry intact with no `app.old`/`app.staging`
   left. A locked `app.staging\locked.txt` blocks the next update before the
   app is touched (exit 2). It then simulates an interrupted swap (`app` renamed
   to `app.old` with portable data, a partial `app` with only `launcher.mjs`)
   and runs `setup.exe /S`: the old app with its data must be restored and
   updated, keeping `portable-keep.txt`, the version and the shortcuts.
7. **Data removal helper and LAN rule.** `desktop-uninstall.mjs --inspect` must
   report per-user data and portable `app\data` (`hasData=true`,
   `hasBackups=false`). The script then calls the installed
   `dcs-tray.exe --uninstall-data --app-dir <app>` directly with the C++ test
   hook environment (`DCS_TRAY_TEST_HOOK=1`, `DCS_TRAY_TEST_UNINSTALL_CHOICES`,
   optional `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR`; see the WINTRAY prompt for the
   full contract) and checks, in order:
   - `cancel` → exit 2, empty stdout, app/data/portable data untouched;
   - `keep` → exit 0, inspect JSON `ok=true`, data and portable data kept;
   - `delete-backups` (without `delete-data`) → exit 0, `backups\` removed,
     data and portable data kept;
   - `delete-data` (without backup/`delete-backups`) → exit 0, per-user data
     and portable `app\data` removed, `backups\` kept;
   - `delete-data,no-backup,delete-backups` → exit 0, data, portable data and
     backups removed, `finalBackup` is null;
   - `delete-data,backup,delete-backups` with `DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR`
     → exit 0, `dcs-backup-*.tar.gz` archive(s) and matching `.sha256` sidecars
     in the chosen folder (SHA-256 re-computed by the script, archive listed
     with `tar -tzf`), data, portable data and backups removed;
   - with no data/backups left → exit 0 and inspect JSON with
     `hasData=false`/`hasBackups=false` (no dialogs in the helper's normal mode
     for this case).
     The app files stay in place during these helper calls. In addition, a copy
     of `dcs-tray.exe` in a temporary folder (like `$PLUGINSDIR`) runs
     `--remove-lan --app-dir <app>` when no LAN rule exists: it must return 0
     without UAC and leave no rule; if a rule is already present (manual Win11
     run), this check is skipped and the UAC path is verified manually.
8. **Silent uninstall with no app running.** Before `uninstall.exe /S`, the
   script recreates data/portable/backups sentinels and `data-move.json` and
   sets `DCS_TRAY_TEST_HOOK=1` with
   `DCS_TRAY_TEST_UNINSTALL_CHOICES=delete-data,delete-backups`. `/S` must not
   call the interactive helper even then: data, portable data and backups stay
   intact, while the app files, shortcuts, `desktop.json`, `data-move.json` and
   HKCU entries are removed and the process list is empty.

9. **Installer language seeding and `--lang`.** After the silent uninstall,
   the script runs clean `/S` installs and updates with a preset
   `HKCU\Software\DigitalCharsheets\InstallerLanguage`:
   - clean `/S` with `InstallerLanguage=1049` → `desktop.json` is exactly
     `{"version":1,"language":"ru"}` (minimal file: only `version` and
     `language`); `InstallerLanguage=1049` is kept;
   - `/S` update with `InstallerLanguage=1033` over that install → exit 0,
     `desktop.json` is still `{"version":1,"language":"ru"}` (an update never
     changes or creates the seeded file), `InstallerLanguage` becomes `1033`;
   - clean `/S` with a pre-existing `desktop.json`
     `{"version":1,"language":"auto"}` → the file is byte-for-byte unchanged;
   - clean `/S` with `InstallerLanguage=1033` → `{"version":1,"language":"en"}`;
   - `/S` update after deleting `desktop.json` → exit 0 and no `desktop.json`
     is created (seeding happens only on a clean install);
   - `/S` uninstall after language seeding keeps data/portable/backups, removes
     the app, shortcuts, `desktop.json`, `data-move.json`, HKCU Uninstall and
     `HKCU\Software\DigitalCharsheets` (including `InstallerLanguage`).
     A clean `/S` without a saved language seeds `ru` on a Russian Windows and `en`
     on an English one (the script checks the minimal `en|ru` shape; the Windows
     UI language decides). Helper calls are checked with `--lang`: the direct
     `--shutdown --report-running` in step 4 passes `--lang en`, the
     `--uninstall-data` branches in step 7 pass `--lang en`/`ru`, and the
     `--remove-lan` copy passes `--lang en`; the uninstaller itself passes
     `--lang` derived from the selected UI language. The interactive language
     dialog, its Cancel and the uninstaller remembering the installer language
     are not clickable in CI and are checked manually on Win11 (below).

Why the script waits instead of trusting exit codes: NSIS silent installers
return the installer's exit code, but the uninstaller copies itself to `%TEMP%`
and re-launches from there, and the tray starts child agent/server processes,
so the script polls for the observable state (files, shortcuts, registry, data
markers, process tree) with deadlines. Setup runs have a 10-minute deadline
each, uninstall waits up to 5 minutes, health up to 90 seconds; the CI step
timeout is 25 minutes under the 30-minute job timeout. Logs go to
`smoke-logs/`: `installer-install.log`, `installer-old-console.log`,
`installer-update.log`, `installer-update-running.log`,
`installer-uninstall.log`, `installer-rollback.log`, `installer-recovery.log`,
`installer-remove-lan.log`, `uninstall-data-*.json` / `uninstall-data-*.err`,
`final-backup/` (final backup archives and sidecars), `installer-lang-ru.log`,
`installer-lang-update.log`, `installer-lang-existing.log`,
`installer-lang-en.log`, `installer-lang-no-desktop.log`,
`installer-lang-uninstall.log`, `installer-smoke.log`, `installed-files.txt`
and `kit-smoke-installer.log`.
`-KeepInstall` / `-KeepOnFailure` keep the app, shortcuts and registry for
inspection; `-SkipKitSmoke` skips kit-smoke (for manual Win11 runs).

CI cannot click the native uninstaller dialogs, so the interactive
`--uninstall-data` branches are exercised through the helper's test-hook
environment directly (step 7) and the full interactive uninstaller flow is a
manual Win11 check (below). CI also cannot click the language dialog; the
seeding and `--lang` contract is covered by step 9 and the manual checks.
`l2-installer`, `l2-installer-update`, `l2-installer-uninstall`,
`l2-installer-language`, `l2-installer-build`, `l2-installer-smoke` and
`l2-release` unit tests pin the template contract (shortcuts, Startup, LAN via
`--allow-lan`, `--shutdown --report-running`, staging/rollback, manifest logic,
uninstaller: shutdown 0/4/2/1, `--uninstall-data` 0/2/1, `/S` never calls the
helper, LAN via `$PLUGINSDIR --remove-lan`, `desktop.json`/`data-move.json`,
language: `MUI_LANGDLL_*`/`MUI_UNGETLANGUAGE`, `InstallerLanguage`, seeding
guards/atomic write, `--lang en|ru` on every helper call), the
builder/manifest/signing hook, the job and script shape and these documentation
contracts.

#### Manual Win11 checks for the installer

CI covers the silent path on a clean runner. The following parts are checked
manually on the Windows 11 stand (`10.221.11.90`, see the workspace
`tools/win11-stand/README.md` and `reports/wintray/`); `run-win11-smoke` in the
workspace is the tray-only harness and stays useful for the tray part.

1. **Interactive install, MUI pages, finish page.** Push `setup.exe` to the
   stand, run it, walk through the welcome → folder → components → install →
   finish pages in EN and RU. Check the component descriptions, that **Run**
   is checked by default and starts `dcs-tray.exe` (tray icon, browser opens,
   no console window), and that the finish text matches the shortcuts. The
   first-run dialog shows the login/password once and offers autostart.
2. **Shortcuts and Startup.** Check the Start Menu folder contains only the
   app shortcut → `dcs-tray.exe`; the desktop shortcut → `dcs-tray.exe`; there
   is no LAN shortcut; enabling **Start at Windows sign-in** in the installer (or
   the tray menu/first-run dialog) creates
   `Startup\Digital Character Sheets.lnk` → `dcs-tray.exe --background`; a
   sign-in (`logoff`/RDP reconnect) starts the tray without a browser window.
3. **LAN through the installer (UAC cancel, then allow).** Run the installer
   with **Allow LAN access** checked; when UAC appears click
   **No**: installation continues, a message is shown, no firewall rule is
   added. Repeat and click **Yes**: the rule `Digital Character Sheets (LAN)`
   for `<app>\runtime\node.exe` on the Private profile appears
   (`netsh advfirewall firewall show rule name=...`), and a phone/LAN peer can
   reach the app. `dcs-tray.exe --allow-lan` from the tray menu (UAC cancel →
   code 2 with a message) and the fallback `lan-access.cmd` must behave the
   same. At the end remove the rule with `dcs-tray.exe --remove-lan` (UAC
   allow), or clean it manually.
4. **Update over a running tray with a real version bump.** Install an older
   setup built with `--version` from the same kit (for example
   `dcs-0.58.0-win-x64-setup.exe`), start the tray, enable autostart, create a
   table/character so data exists, then run the new `setup.exe` interactively
   (or `/S`): the tray/server stop without manual closing, the version becomes
   the new one (`package.json`, `/api/version`), health is 200, data and
   `desktop.json` survive, desktop and Startup shortcuts still point to
   `dcs-tray.exe`, and the server is running again. For an `/S` update no
   browser opens. Check the details log (`Show details`) contains the stop
   step and no error message.
5. **Old console version.** Start the app through `start.cmd` (or run
   `app\runtime\node.exe launcher.mjs --headless`) so a console process from
   the app folder runs, then run `setup.exe`: the installer must show the
   message about the old console version and abort without changing files;
   close the console and repeat — the update then succeeds.
6. **Rollback.** With the app installed, open an exclusive handle on
   `app\server.js` (or start a process from the app folder that keeps a file
   open), run `setup.exe /S`: it must exit non-zero, the old version and its
   data must remain complete and no `app.staging`/`app.old` must be left. The
   automated script covers the same check; the manual pass adds the GUI message
   and confirms the old version still starts.
7. **Custom folder.** Install into a folder with a foreign file (for example
   `D:\DCS-test` containing `notes.txt`) and `data\`: the foreign file and
   `data\` survive both install and update; the manifest
   `.dcs-installed-files.txt` is hidden; uninstall removes only the installed
   files and keeps the foreign file and `data\`.
8. **Interactive uninstall, data and final backup.** With the tray running,
   data (a table/character or just `data\keep.txt`), `backups\keep.txt`, a
   LAN rule and a Startup link present, run `uninstall.exe` from Settings → Apps
   (or the app folder). Verify:
   - the tray/server stop without manual closing; the first dialog asks about
     data with **No** (keep) focused; cancel it with **Cancel** → uninstall
     aborts, nothing (app, data, backups, shortcuts) is removed;
   - default **keep**: answer **No** to data and **No** to backups → app,
     shortcuts, Startup, HKCU, `desktop.json`/`data-move.json` are removed;
     `data\keep.txt` and `backups\keep.txt` stay; the LAN rule is removed
     best-effort (UAC prompt; cancelling it only shows a message and the
     uninstall finishes);
   - **delete data with final backup**: answer **Yes** to data, **Yes** to the
     final backup (leave the default `Documents\Digital Character Sheets
Backups` or pick a folder), **Yes**/**No** to backups → archive
     `dcs-backup-*.tar.gz` + `.sha256` appears in the chosen folder, data (and
     portable `app\data` if present) is removed; declining the backup asks a
     separate confirmation (default **No**) before deleting without one;
   - **keep backups**: answer **Yes** to data, choose `no-backup` or a final
     backup, answer **No** to deleting backups → `backups\` stays; repeat with
     **Yes** to backups → `backups\` is removed; `data/` kept when **No** to
     data;
   - `data-move.json` (a journal from a previous data move) and `desktop.json`
     are gone afterwards; `%LOCALAPPDATA%\DigitalCharsheets` disappears only
     when empty; logs remain.
9. **Silent uninstall (`/S`) and LAN rule.** Run `uninstall.exe /S` with data,
   portable data, `backups\` and `data-move.json` present and with
   `DCS_TRAY_TEST_HOOK=1` + `DCS_TRAY_TEST_UNINSTALL_CHOICES=delete-data,delete-backups`
   in the environment: no UI, no UAC, data/portable/backups are **kept**
   (proving `/S` does not call `--uninstall-data`), app/shortcuts/Startup/
   `desktop.json`/`data-move.json`/HKCU are removed. If the LAN rule still
   exists in `/S`, it may remain (the unelevated `netsh` fallback cannot remove
   it); delete it manually or with `dcs-tray.exe --remove-lan` (UAC). Clean the
   stand afterwards (`appdata clean --yes`, `cleanup`, remove any firewall
   rule, close the RDP session).
10. **Installer/uninstaller language, seeding and memory.** With
    `%LOCALAPPDATA%\DigitalCharsheets` and
    `HKCU\Software\DigitalCharsheets` cleared:
    - run `setup.exe` interactively: the standard language dialog appears
      (**English / Русский**); click **Cancel** → setup exits without changes
      (no `app`, no `InstallerLanguage`, no `desktop.json`). Run again, choose
      **English**, finish the install: pages and messages are English,
      `HKCU\Software\DigitalCharsheets\InstallerLanguage` is `1033`, and a
      clean install seeded `desktop.json` `{"version":1,"language":"en"}`;
      the tray menu/tooltip/window are English (its settings window shows
      language English/auto). Repeat from a clean state with **Русский**:
      `InstallerLanguage` is `1049`, `desktop.json` is
      `{"version":1,"language":"ru"}`, the tray UI is Russian;
    - start `setup.exe` again over the Russian install: the dialog appears
      again with **Русский** pre-selected; switch to **English** and complete
      the update → `desktop.json` stays `{"version":1,"language":"ru"}`
      (update never changes it), `InstallerLanguage` becomes `1033`; change the
      tray language in the settings window to **Системный** / **English** and
      check that `desktop.json.language` becomes `auto` / `en` immediately; then
      run setup again and keep the language — the user's `desktop.json` choice
      survives the update;
    - uninstall from Settings → Apps: the uninstaller UI is in the remembered
      installer language and shows **no** language dialog; the
      `--uninstall-data` dialogs and messages match that language. Clear
      `InstallerLanguage` (or install with an older setup that did not save it)
      and run `uninstall.exe` interactively: the language dialog appears; click
      **Cancel** → uninstaller exits without changing anything; run again,
      choose a language, and verify the uninstaller UI and the data/backup
      dialogs use it;
    - `/S` install/uninstall use the saved or Windows language with **no**
      dialog; the tray language window itself is covered by the tray checks.

### What kit-smoke checks

`scripts/kit-smoke.mjs` is `node:*`-only and runs from the checkout; the
application under test is the unpacked kit. It starts
`launcher.mjs --headless --data-dir <temp> --port <free> --no-open` through the
kit's `runtime/node` (or `runtime\node.exe`), waits for `/api/health` 200,
checks `/privacy` 404 (private preset), registers an account over HTTP without
consent, checks that the LAN `Set-Cookie` has no `Secure` or `__Host-`, signs
in, reads `/api/characters` (and checks `401` without the cookie), and checks
that the generated administrator password never reaches
`<data-dir>/logs/server.log`. It then stops the launcher with the
`{type:'shutdown'}` command over Node IPC on every OS and expects exit 0, a
released instance lock, a free port and `shutdown.start`/`shutdown.done` in
`server.log`; SIGTERM and `taskkill /T /F` are fallback only, and a fallback
fails the smoke. The temporary data directory is removed at the end, on
failure too unless `--keep` is passed; `--keep` keeps the temporary directory
and logs and prints the path. Exit code 0 means all checks passed, 1 means any
failure or timeout. On failure the redacted tails of `server.log` and the
launcher log are printed. `--help` documents `--app-dir`, `--node`, `--port`
and `--keep`.

### What tray-smoke checks

`scripts/tray-smoke.mjs` is the Windows smoke for the native tray
(`dcs-tray.exe`, 0.60.0+) from the `win-x64` kit or an installed app. It runs
with the kit's `runtime\node.exe` from the checkout, isolates `LOCALAPPDATA`
and `APPDATA` in a temporary directory (the user profile and `data/` are not
touched), and:

1. starts `dcs-tray.exe --background` and waits for exactly one tray process,
   one agent (`runtime\node.exe launcher.mjs --desktop-agent`) and one server
   (`runtime\node.exe start.js`) whose executable paths lie inside the app
   directory; the tray must have `MainWindowHandle = 0` (no taskbar window);
2. reads `desktop.json` and `launcher.json` from the temporary profile, waits
   for `/api/health` 200 and checks `/api/version` against `package.json`;
3. runs a second `dcs-tray.exe --background`, expects exit 0 and an unchanged
   process tree (no second server);
4. runs `dcs-tray.exe --shutdown --app-dir <app>`, expects exit 0, no leftover
   processes, a free port, no `.instance.lock`, `shutdown.start`/`shutdown.done`
   in `server.log` and no `shutdown.fallback`; `desktop.json` stays;
5. runs `--shutdown` again with nothing running and expects exit 0.

On failure the redacted tails of `tray.log`, `desktop-agent.log` and
`server.log` are printed, leftover processes under the app directory are
terminated with `taskkill /PID ... /T /F`, and the temporary profile is
removed unless `--keep` is passed. The script needs Windows and only
`node:*` plus `scripts/kit-smoke.mjs` from the checkout; `--help` documents
`--app-dir` and `--keep`.

### Desktop agent, data operations and uninstall tests

The tray's data features are covered on Linux by unit/integration tests with
temporary directories and an injected fake server, and on Windows by the
Fake-kit PowerShell scenarios plus the real installed-app `installer-smoke`:

```bash
npx vitest run \
  tests/unit/desktop-agent*.test.ts \
  tests/unit/desktop-ops*.test.ts \
  tests/unit/desktop-uninstall*.test.ts \
  tests/unit/tray-smoke.test.ts \
  tests/unit/wintray-*.test.ts
```

- `desktop-ops-*` (56 tests) drives `scripts/desktop-ops.mjs`: backup and
  restore wrappers, path/volume/space/symlink preflight, copy/manifest/switch
  faults, rollback, partial deletion (`cleanupPending`), journal recovery
  (`rolled_back`, `completed`, `cleanup_pending`, corrupt journal,
  `rollback_failed`) and `onPhase` events; failures are injected through the
  module's options, no real data is touched.
- `desktop-agent-data/move/recovery` (12 tests) runs the real hidden agent
  with a fake app/server: `backup` stops/returns the server and updates
  `launcher.json`, `restore` keeps `.before-restore-*`, `moveData` moves both
  folders and restarts health on the new path (including stopped-state and
  `target_not_empty`/`invalid_path` failures), and a corrupt or completed
  `data-move.json` is handled at startup before any server start.
- `desktop-uninstall-*` (30 tests) checks helper target validation, keep/delete
  combinations, final backup before deletion (archive + sidecar + SHA-256 +
  tar listing, failure deletes nothing), unsafe paths (root/home/app/Desktop/
  OneDrive/UNC, file targets, intersections), JSON/exit codes and archive
  layout.
- `wintray-contract`, `wintray-ui-contract`, `wintray-uninstall-contract`,
  `wintray-pe` and `wintray-selftest` pin the C++ PE/resources/protocol,
  menu/dialog strings, `--report-running`, `--tray-log`, uninstall helper
  invocation, `--remove-lan` pre-check and host-side parser/string checks
  (the PE build test is skipped when MinGW-w64 is not installed; CI installs
  it).
- Windows scenarios: `scripts/wintray/tests/windows/win11-smoke.ps1`
  (tray), `win11-firstrun.ps1`, `win11-settings.ps1`, `win11-uninstall.ps1`,
  `win11-lan.ps1` and the real-installer scenario
  `scripts/l2/installer-smoke.ps1` (section H covers the uninstall-data
  helper through its test-hook environment and `/S`). The manual checklist is
  in [lan.md](lan.md#windows-installer-l2-0570) and in the Win11 run report.

### Local run

Build the kits from a checkout; the pinned Node.js runtime is downloaded from
nodejs.org into `.cache/runtime` (or `RUNTIME_CACHE`) and verified against
`scripts/runtime.json`; packaging needs `python3` (or `zip`) for zips and `tar`:

```bash
npm run release -- --kits
ls -lh dist/ # dcs-<version>-{win-x64,mac-arm64,linux-x64}.* + L0 + SHA256SUMS
```

Unpack a kit outside the checkout and run the checkout's smoke through the
kit's runtime:

```bash
# Linux example
mkdir -p /tmp/dcs-kit
tar -xzf dist/dcs- -C /tmp/dcs-kit < version > -linux-x64.tar.gz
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
npm run test:perf # Playwright @perf: web-vitals, chunk budget, Excel worker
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

_Сгенерировано из `perf/budgets.json` (v1, стенд `p4-4vcpu-2026-12`, обновлён 2026-12-29). Не редактировать вручную: `node scripts/perf/render-docs.mjs`._

**Web / `@perf`** (baseline 2026-12-10 (web-vitals); 2026-12-20 (character/share); PERF2 §15.14; @perf baseline на стенде 0.56.1-rc.1 (2026-12-20); budget = baseline + 10 %; допуск +10 %).

<!-- prettier-ignore -->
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

**Нагрузка `test:load`** (baseline 2026-12-10 (PERF2); 2026-12-20 (login-storm/share-page, 0.56.1-rc.1); 2026-12-29 (party-idle/party-active, 0.63.0-rc.5); PERF2 §15.14 / §2.1; login-storm и share-page перекалиброваны 2026-12-20 по медиане 3 прогонов на стенде 0.56.1-rc.1 (rps/p95 — медиана ±15 %, loop — медиана +33 %, запас как у PERF2); party-idle/party-active перекалиброваны 2026-12-29 на стенде 0.63.0-rc.5 по медиане 3 прогонов 20 с (warmup 3 с) профиля 100 столов × 30 сцен, 20 активных GM, 200 экранов и 100 ТВ (party-idle без HTTP: loop 14.885; party-active: rps 42, p95 95.982, p99 123.041, loop 15.991; тот же запас, округление вверх); профиль 50 VU × 10 листов, 10 с, warmup 3 с).

<!-- prettier-ignore -->
| Сценарий | RPS ≥ | p95 ≤ | p99 ≤ | loop p99 ≤ |
| --- | --- | --- | --- | --- |
| `read-list` | — | 169 мс | — мс | 75 мс |
| `save-own` | — | 792 мс | — мс | 75 мс |
| `save-parallel` | 239 | 456 мс | — мс | 75 мс |
| `mixed` | — | 361 мс | — мс | 75 мс |
| `login-storm` | — | 2600 мс | — мс | 75 мс |
| `share-page` | 42 | 2600 мс | — мс | 260 мс |
| `party-idle` | — | — мс | — мс | 20 мс |
| `party-active` | 36 | 111 мс | 142 мс | 22 мс |

**Bench** (Vitest bench; baseline 2026-12-20; стенд §2.1, 0.56.1-rc.1 (45944ac3), Node 24; hz, больше — быстрее; warn ниже 90 %, fail ниже 80 % от baseline).

<!-- prettier-ignore -->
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
`compare.md`; `--runs 3` takes the median for `load` (D6); `--duration SEC`
overrides the 10 s load window (the nightly party profile uses 20 s);
`report [dir]` prints a saved summary, `report --trend` lists recent runs.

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
temporary config unless `DCS_CONFIG_PATH` is supplied). By default it seeds 50
users × 10 sheets over HTTP and runs six autocannon scenarios: `read-list`,
`save-own`, `save-parallel`, `mixed`, `login-storm`, `share-page`. It records p50/p95/p99,
RPS, status codes, and the server's event loop delay
(`perf_hooks.monitorEventLoopDelay` through a preload probe). Reports land in
`.perf-results/` (gitignored), as JSON plus a markdown summary. Without
`--assert` the runner is report-only; `--assert` exits 1 on any miss: errors or
non-2xx in any scenario and the calibrated RPS/p95/loop bounds from
`perf/budgets.json`. On the perf stand run with `--warmup 3`. For a series
(`--runs 3`) each run is report-only and the gate compares the median, per D6.
`login-storm` and `share-page` have their own calibrated thresholds in
`perf/budgets.json`, with headroom chosen so a noisy single run does not turn
the night red; recalibrate them only in a separate PR with the measured
evidence (D7).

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

#### Party profile

Two additional scenarios exercise the many-tables shape under live play:

```bash
npm run test:load -- --scenarios party-idle,party-active --warmup 3 --duration 20
npm run test:load -- --scenarios party-idle,party-active --warmup 3 --duration 20 --assert
npm run test:load -- --scenarios party-idle --party-tables 2 --party-scenes 2 --party-active 1 --duration 5
```

They use the same throwaway server, but seed a different fixture over HTTP:
`--party-tables 100` tables (default), `--party-scenes 30` scenes each,
2 players with 4 character sheets each (8 PC grants per table), and
`--party-active 20` GMs in the GM workspace. The standard users are not seeded
when only party scenarios are selected.

- `party-idle` opens 100 TVs with SSE and 200 table screens. Each screen opens
  its table SSE and subscribes its resources to `party.meta`/`party.journal`,
  `party.roster`, `party.journal`, `party.scenes` and `party.display`; no screen
  polls on the 4 s/10 s timers while the stream is live. No sheet writes.
- `party-active` runs the same viewers plus 20 GMs. Each GM opens a table SSE for
  the workspace status (`party.display`) and moves a token in the active scene
  through the runtime autosave interval, sending the explicit
  `X-DCS-Scene-Save: runtime` marker like the run screen; the 10 s status poll
  is gone. It also records scene/party file rewrites, backups and server RSS.

The fixture creates 30 scenes per table and one visible active scene with
eight linked PC tokens and initiative. Every account and TV gets its own
`X-Forwarded-For`, so the run measures the table logic rather than the
per-address connection limits. Snapshot requests (initial page data, first TV
payload, GM scene read) are part of setup and excluded from the reported RPS;
the measured window contains only resource GETs triggered by matching SSE
topics, a 60 s safety read when the run is long enough, invalidation-driven TV
reads and runtime PATCHes. The report adds per-stream changed/ping counts and the
opened/ready counters for the table streams. The report breaks requests down by client kind and
keeps setup timing separately.

Both scenarios are calibrated in `perf/budgets.json` from the 100-table
profile at 20 s per scenario, warmup 3 s and the median of three runs.
`party-idle` has no HTTP requests or latency to gate, so it gates the server
event-loop p99; `party-active` gates RPS, p95, p99 and the event-loop p99.
The thresholds keep the headroom of the existing calibrated load scenarios:
RPS is allowed 15 % below the median, p95/p99 15 % above it and event-loop
p99 33 % above it; a `--runs 3` series compares the median (D6). They apply to
the default 100-table profile with 20 active GMs; a smaller exploratory
`--party-*` profile is report-only. Without
`--assert` the run is report-only: errors, non-2xx and a missing threshold are
reported but do not fail it. With `--assert` they are hard failures, together
with an RPS/p95/p99/loop miss; a dropped SSE stream or a transport error
aborts the scenario in either mode.
The nightly stand script runs the party profile three times with `--assert`,
20 s per scenario and a 3 s warmup after the existing small-sheet and
share-page runs; it is not part of `verify` or PRs. A 70 s idle run is the
evidence for the 60 s safety GET while the same 300 streams stay open (100 TVs

- 200 table tabs); the active run holds 320 streams with the 20 GMs.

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
  big-sheet `share-page` runs and three 20 s `party-idle`/`party-active` runs
  with `--assert`, medians) with retention 30 days + manual archive under
  `~/dcs-perf/artifacts/archive/`; nightly `@perf` is scheduled only by
  `.github/workflows/perf.yml`; the PR subset is a fast browser run ≤5–7 min
  while load/bench stay off PRs.

### Trend (7/30 days)

The trend is filled from the run artifacts (`summary.md`/`env.json`); important
runs are copied to the manual archive. `node scripts/perf/run.mjs report --trend`
lists recent runs and `--compare <run-dir>` prints the baseline → current → Δ
table, so history stays in the artifacts rather than in this page. Compare
against a baseline only on the same stand profile (D2).

`npm run verify` writes the full log to
`test-results/verify/verify-<stamp>.log` (last 10 runs), so the numbers survive
the terminal output; in CI the log is uploaded as the `verify-log` artifact.

## Related

- [development.md](development.md) — scripts and code style
- [admin.md](admin.md) — admin behaviour covered by the tests
- [api.md](api.md) — endpoints covered by smoke/OpenAPI tests

## Test layout ratchet

`npm run test:layout` (`scripts/tests/check-test-layout.mjs`) keeps tests of a
single edition out of the host and caps file size. It also ratchets **game
mentions** in `tests/unit/**`, `tests/visual/**` and `tests/support/**`: the
number of identifiers and string literals that name an edition may only go down
(`GAME_MENTION_ALLOWANCE`, each entry with a reason and a removal deadline).
An empty entry is an error — debt has to be removed, not parked. The parked
`visual-ai-review.test.ts` (542 lines) is the only over-400 exception that is
not a conformance runner: the VLM screenshot review is disabled by owner
decision, so the file keeps its current size and may only shrink. The two
exceptions and their ceilings are listed under [Test layout](#test-layout); the
command itself reports the current file count.
