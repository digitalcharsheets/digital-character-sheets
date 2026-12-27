---
title: "Plugin layout standard"
description: "Canonical folder/file skeleton for a game plugin, naming rules for code and tests, and the automated layout gate"
---

# Plugin layout standard

How a game plugin folder is organised. The manifest and the module contract are
described in [plugin-sdk.md](plugin-sdk.md) and
[game-modules.md](game-modules.md); this page is about the **shape of the
folder** — which files every plugin has, how they are named, and which
divergences are intentional.

The standard is enforced by `npm run plugins:layout` (a step of
`npm run verify`), so it describes the current tree rather than an aspiration.

## Canonical tree

```text
src/games/<id>/
  plugin.json              manifest: metadata, entry points, slots, theme
  CHANGELOG.md             plugin history, version = plugin.json#version
  README.md                plugin documentation: rules, data packs, tests
  index.ts                 GameModule + named entry points from the manifest
  types.ts                 sheet type, extends CharacterRecord
  schema.ts                zod schema (loose top level, bounded domains)
  schema-version.ts        SANDBOX_SCHEMA_VERSION etc., one literal
  defaults.ts              createDefaults() (no id)
  demo.ts                  createDemo() (no id, used by /demo and tests)
  normalize.ts             normalize/validate the current sheet → own type (required)
  merge.ts                 import merge over an existing sheet (required)
  export.ts                portable JSON field selection
  excel.ts                 Excel sections
  create-form.tsx          custom creation form
  sheet.tsx                custom sheet, forwardRef<SheetHandle>
  sheet.module.css         sheet layout, responsive rules, @font-face
  ui.ts                    GameUiSlots object (manifest ui.entry)
  bulk-editor.ts           BulkEditor tables for /stats-editor
  fonts.ts                 PluginFont for ui.theme.font
  assets/favicon.svg       tab icon master; favicon.png is generated
  i18n/en.json             dictionary, keys `<id>.*`
  i18n/ru.json             same key set as en.json
  sections/*.tsx           sheet blocks and dialogs
  slots/*.tsx              slot components/functions used by ui.ts
  kit/index.ts             local sheet primitives: the only entry sections import
  tests/unit/*.test.ts     plugin contract and mechanics tests (see below)
  tests/visual/*.visual.spec.ts  screenshots of this plugin (optional)
  tests/visual/__screenshots__/<project>/<spec>/*.png
                           Playwright baselines, live next to the spec
  tests/visual.json        visual coverage requirements (with visual specs)
  tests/fixtures/visual.ts seeded characters for the visual specs
  tests/fixtures/*.json    unit data owned by the edition (optional)
```

Every path in the tree above is required by the gate (`REQUIRED_FILES`, 19
files, in `scripts/plugins/check-layout.mjs`) except `sections/`, `slots/`,
`kit/`, `README.md` and `CHANGELOG.md` (documentation, not gated), the icon
files (`assets/favicon.svg`/`favicon.png`; without them the host shows the core
icon), the visual trio (`tests/visual/*.visual.spec.ts`, `tests/visual.json`,
`tests/fixtures/visual.ts`, required as a set as soon as one of them exists),
the `tests/visual/__screenshots__/` tree (Playwright-produced baselines, not
gated) and `tests/fixtures/*.json`, which is optional data for the edition's own
unit tests. `tests/unit/module.test.ts` and `tests/unit/contract.test.ts` are
required once the plugin is visible (`defaultStatus` is not `hidden`) or reaches
version 1.0; a hidden `0.x` scaffold may start without them.

Shipped plugins keep a `CHANGELOG.md` scoped to that plugin and versioned by
`plugin.json#version`; the root `CHANGELOG.md` covers the app and the Plugin
SDK. See [development.md](development.md#versions-and-changelog) for what
belongs where.

## Required files and why

| File                                  | What breaks without it                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `plugin.json`                         | The folder is not discovered; no registry entry, no metadata                                     |
| `index.ts`                            | The manifest entry points cannot resolve; no module object                                       |
| `types.ts`                            | The sheet shape is implicit and `tsc` cannot check `schema.ts`                                   |
| `schema.ts`                           | Import/export cannot validate; OpenAPI has no sheet shape                                        |
| `schema-version.ts`                   | The version is duplicated between manifest and module                                            |
| `defaults.ts`, `demo.ts`              | Creation and `/demo` have no deterministic drafts                                                |
| `normalize.ts`, `merge.ts`            | Import/normalization branches by game appear in the core                                         |
| `export.ts`, `excel.ts`               | Export falls back to raw JSON or loses sections                                                  |
| `create-form.tsx`, `sheet.tsx`        | The plugin is not usable from `/new` or the sheet page                                           |
| `sheet.module.css`                    | Layout rules leak into `globals.css` (blocked by `plugins:purity`)                               |
| `ui.ts`, `bulk-editor.ts`, `fonts.ts` | Slots, `/stats-editor` and the theme font stay empty                                             |
| `assets/favicon.svg`                  | Not required: the tab icon has no master and falls back to the core icon                         |
| `i18n/en.json`, `i18n/ru.json`        | One site language falls back to raw keys                                                         |
| `tests/unit/module.test.ts`           | Required once visible or 1.0+: manifest ↔ module and defaults/demo are not checked by the plugin |
| `tests/unit/contract.test.ts`         | Required once visible or 1.0+: feature contract (sections, slots, bulk tables) has no owner      |

`README.md` and `CHANGELOG.md` are documentation rather than contract files, so
the gate neither requires them nor checks their content: they describe the
edition's rules and history and travel with the plugin folder. The visual
baselines under `tests/visual/__screenshots__/` are generated by Playwright from
the plugin's own specs (see [testing.md](testing.md)) and are not part of the
skeleton either.

## Naming rules

- **Folder = `plugin.json#id` = sheet `systemId`.** The generator rejects a
  mismatch; do not keep a second literal in code (`<ID>_SYSTEM_ID` is the
  source for the module and defaults).
- **Code files are `kebab-case` and name the concept, not the plugin.**
  `dh-stats.ts`, `skill-training.ts`, `influence.ts`, `psy.ts` — the folder
  already scopes the edition. A redundant `dh2-psy.ts` inside `dh2/` is the
  kind of name this rule removes.
- **Data packs may carry the edition code** (`dh2e-data.ts`,
  `dh2e-reference.ts`, `dh2e-rules.ts`) when they are generated or
  edition-specific references; hand-written feature modules stay unprefixed.
  Generated files carry an `AUTO-GENERATED` header and are never edited by
  hand.
- **Sections are `sections/<topic>.tsx`; slots are `slots/<slot>.tsx`.**
  `ui.ts` is the only place that assembles the `GameUiSlots` object.
- **A repeated sheet pattern moves to `kit/`.** `kit/index.ts` is the only
  entry sections import from; a `kit/tokens.ts` scale may join it once a
  primitive actually needs those numbers (an unused export fails `deadcode`).
  The kit composes `@/components/ui/*` and the game theme tokens — it
  never forks them and never imports another game. The second copy of a
  pattern may stay inline, the third belongs in `kit/`, except numeric
  counters, note icons and inline Add, which use the shared core
  `Stepper`/`StepButton`, `NoteButton` and `AddButton`
  (`@/components/ui/...`); the static `games-ui-standards.test.ts` gate checks
  the note and Add call sites. This is guidance, not a gate for sheet layout:
  the palette scan walks all of `src/` including games, while the
  height-class, raw-control and kit-registry gates stop at the core.
- **Tests are `<topic>.test.ts` under `tests/unit/`.** The folder already says
  which edition it is, so `dh1-fields`/`dh2-psy` become `fields`/`psy`. Visual
  specs are `<page>.visual.spec.ts` under `tests/visual/`.
- **Plugin tooling lives in `scripts/` inside the plugin** (for example
  `dh2/scripts/generate.mjs`), not in the root `scripts/` and not in
  `package.json`.
- **`README.md` is the plugin's own documentation page** — edition rules, data
  packs, test list — written in English like `docs/`; `CHANGELOG.md` keeps the
  plugin history. Both files are named exactly and are not gated.
- **Baselines are `<shot>.png` under
  `tests/visual/__screenshots__/<project>/<spec>/`**, next to the spec that
  takes them; names follow the general rules in [testing.md](testing.md) and are
  produced by `npm run test:visual:update`, never copied between plugins or
  edited by hand.

## Intentional differences

The gate checks the skeleton, not the mechanics. Different rules produce
different files and are expected:

| Area            | dh1                                                                                                           | dh2                                                       | dnd5e                                   | sandbox                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------- |
| Data pack       | `dark-heresy-data.ts`, `dark-heresy-ranks.ts`, `divination-i18n.ts` (hand-written)                            | `dh2e-*.ts` (generated from an external catalog)          | `epic-boons.ts` (feature data)          | inline demo data                                            |
| Edition helpers | `capabilities.ts`, `stats.ts`, `dh-stats.ts`, `field-policy.ts`, `experience.ts`, `gender.ts`, `inventory.ts` | same concept names, own copies                            | `embedded.ts` (companions), `derive.ts` | `capabilities.ts`, `derive.ts`, `embedded.ts`, `history.ts` |
| UI sections     | eight DH section files                                                                                        | nine DH section files (including `requisition-block.tsx`) | 14 5e section files                     | eight small section files                                   |
| Tests           | 35 files                                                                                                      | 34 files                                                  | 14 files                                | 17 files                                                    |

Two editions of one family (`dh1`, `dh2`) keep **independent copies** of the
alike mechanics (`dh-stats.ts`, `skill-training.ts`,
`creation-review-banner.tsx`) — that is decision D10, not drift. What they must
share is the skeleton: the same concept files, the same test topics, the same
slot names. `tests/unit/dh-family-parity.test.ts` compares behaviour; the
layout gate compares shape.

## Sandbox as the full example

`src/games/sandbox` is the reference plugin that exercises every optional SDK
branch in one place and doubles as a starter catalog. Its
[`PATTERNS.md`](../src/games/sandbox/PATTERNS.md) indexes the transferable
patterns (collection with drag reordering, one edit mode and section autosave
with `saveAll`/`discardAll` and empty Add rows, nested entity, derived values
with a manual override, progression journal, structured conditions, note tabs,
create form, creation locks, history labels, export, mobile sheet), one file
each, guarded by `tests/unit/patterns.test.ts` and the screenshot matrix in
`tests/visual.json`.

It covers:

- the SDK 2.0 edit mode: `SectionCard` without per-block pencils or save
  buttons, `editMode` from the context, `useSectionDraft` autosave,
  `useSheetSaveRegistry` (`saveAll`/`discardAll`/`hasDirty`), Add in view and
  empty Add rows that never reach the sheet;
- `derive`/`derived` (`derive.ts` and the computed `total` field);
- `import.normalize` / `import.merge` entry points;
- `history` labels and tokens;
- `findEmbedded` / `updateEmbedded` for a nested companion;
- all six UI slots (`HeaderActions`, `HeaderSubtitle`, `CompactNav`,
  `BulkEditor`, `CardSummary`, `HouseRulesDialog`) and its own icon master;
- a scoped theme with the full token set, `fonts.ts` and `@font-face` in the
  plugin CSS module;
- the sheet format baseline v5 (`migrations: []`; items, purchases,
  conditions, experience) with derived `total`/`carryWeight`/`xpFree`; there is
  no `legacy-import` and no runtime migration test.

Copy it when you need a working example of a capability or a section pattern;
use
`tests/fixtures/example-plugin` (the target of `npm run plugins:scaffold`) when
you need the smallest starting point. The fixture is a complete 2.0 plugin too:
`manifestVersion: 3`, `pluginApi: ^2.0.0`, baseline `schemaVersion: 2`,
`migrations: []`, `editMode`/`useSectionDraft`/`useSheetSaveRegistry` in its
`sheet.tsx`, and a small `tests/unit/plugin.test.ts` that checks the baseline
manifest.

## Adding a plugin

```bash
npm run plugins:scaffold -- mygame --game myFamily --order 60 --title "My Game"
npm run plugins:generate
npm run plugins:layout
npm run verify
```

`plugins:scaffold` copies the 2.0 fixture and renames it; the new folder already
has the required skeleton, `manifestVersion: 3`, `pluginApi: ^2.0.0`, a baseline
`schemaVersion` and `migrations: []`. Then replace types, schema, defaults,
schema-version, demo, form, sheet, dictionaries and tests, and add the plugin's
`README.md` with the edition's rules and its test list (documentation, not
gated). The generator and the layout gate fail on a missing required file, an
id-prefixed test name or a visual config without fixtures, so the standard is
not a checklist to remember.

## Icons

The tab icon is not a hand-drawn PNG: the plugin keeps an SVG master and the
build renders it.

- master - `src/games/<id>/assets/favicon.svg` (32x32 viewBox, own artwork
  only: publisher logos and artwork are not shipped, see `CONTENT-POLICY.md`);
- generated - `src/games/<id>/assets/favicon.png` (32 px), committed next to
  the master so a clone builds without rendering anything;
- registry - `src/games/favicons.generated.ts` (not in git, like the other
  `*.generated.ts` files), read through `getGameFavicon` in
  `src/games/favicons.ts`;
- core - `assets/brand/icon.svg` renders frames 32/48 of `src/app/favicon.ico`
  and `public/favicon-default.png`, and is copied as `public/brand-mark.svg`:
  vector, no raster. Frame 16 comes from the micro master
  `assets/brand/icon-16.svg`, and the installation icons
  (`app/apple-icon.png`, `public/icons/*.png`) come from `icon-app.svg` and
  `icon-maskable.svg`. Sizes, masters and usage rules live in
  [brand.md](brand.md).
- header - on a character sheet the header shows the game mark
  (`public/brand/<id>.svg`, a copy of the plugin master); every other page
  shows the core mark. `getGameMark` picks the mark by `systemId` and falls
  back to the core one.

`npm run icons:build` (also `predev`, `prebuild`, `pretest`, `pretypecheck`)
rewrites the rasters and the registry; `npm run icons:check` re-renders in
memory and fails when a raster lags behind its master (a step of `verify`).
The plugin list comes from the manifests, not from a hard-coded list in the
script. A plugin without a master (and without a ready-made `favicon.png`) gets
no registry entry: the host shows the core icon - that is the supported
fallback, and the reason a copy of the core icon is not duplicated per
plugin. Rendering uses `sharp`, pinned in `devDependencies`.

## Checks

| Command                       | What it verifies                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| `npm run plugins:generate`    | registry, dictionaries and family list from manifests                                 |
| `npm run plugins:check`       | generated files are in sync with manifests                                            |
| `npm run plugins:layout`      | required skeleton, test names, visual config                                          |
| `npm run icons:build`         | render tab icons from the SVG masters and write the registry                          |
| `npm run icons:check`         | rasters and registry are in sync with the masters                                     |
| `npm run plugins:boundaries`  | plugin imports only the allowlisted host API                                          |
| `npm run plugins:imports`     | the core imports only the plugin contract                                             |
| `npm run plugins:purity`      | no game names/selectors in core code and CSS                                          |
| `npm run plugins:conformance` | manifest ↔ module, schema, i18n, slots                                                |
| `npm run test:plugin -- <id>` | plugin-specific unit tests (including `section-sdk.test.ts` and `sdk-render.test.ts`) |
| `npm run verify`              | the full gate: all of the above plus typecheck, dead code, unit/smoke and docs checks |

## Related

- [plugin-sdk.md](plugin-sdk.md) — manifest, module contract, slots, theming
- [game-modules.md](game-modules.md) — registry, import boundaries, editions
- [testing.md](testing.md) — test layout and the pre-deploy gate
- [`scripts/plugins/check-layout.mjs`](../scripts/plugins/check-layout.mjs)
- [`src/games/sandbox/`](../src/games/sandbox/)
