---
title: "Game modules"
description: "How a game/edition module is added, the registry contract and module layout"
---

# Game modules

How a game or an edition is plugged into the app. Everything game-specific
(sheet type, validation, creation defaults, demo character, translations,
export fields, Excel sections, UI) lives in one module under
`src/games/<systemId>/`; the core only talks to the registry.

Game names and trademarks belong to their owners; this project is unofficial.
The content and attribution boundaries are in [NOTICE](../NOTICE) and
[CONTENT-POLICY.md](../CONTENT-POLICY.md).

## Layout

```text
src/games/
  types.ts                  GameModule contract, SystemId/GameId, statuses
  plugin-api.ts             plugin contract: manifests, entry points, UI slots
  plugin.schema.json        JSON Schema of plugin.json (validated at build time)
  registry.generated.ts     modules + manifests, generated from plugin.json
  i18n.generated.ts         plugin dictionaries, generated from plugin.json#i18n
  registry.ts               registry factory + helpers (createGameRegistry)
  games.ts                  game families: re-exports games.generated.ts
  character-system.ts       systemId resolution and i18n name keys for UI
  i18n/{en,ru}.ts           registry/wizard metadata (games.*)
  shared/
    types.ts                game-agnostic primitives (CharacterBase, quests,
                            combat resources) — no game mechanics or translations
    schemas.ts              shared zod primitives for those types; game item
                            shapes (inventory) are declared by each module
    defaults.ts             readNumber/readString defaults helpers
    excel.ts                generic Excel section writer used by all modules
  dnd5e/
    plugin.json             manifest: id, order, entry points, i18n, demo
    README.md               plugin documentation: sheet, sections, tests
    index.ts                module object + named entry points
    types.ts, schema.ts, schema-version.ts, defaults.ts, demo.ts
    normalize.ts, merge.ts  sheet normalization + import merge
    export.ts, excel.ts, epic-boons.ts, embedded.ts
    i18n/{en,ru}.json       dictionary (keys dnd.* and dnd5e.*)
    create-form.tsx, sheet.tsx, sheet.module.css, fonts.ts
    ui.ts, bulk-editor.ts   slots and bulk-editor tables
    sections/*.tsx          sheet sections
    slots/*                 header/card/compact-nav slot components
    tests/unit, tests/visual, tests/fixtures, tests/visual.json
    tests/visual/__screenshots__/<project>/<spec>/*.png
                            Playwright baselines, next to the spec
  dh1/                      independent 1e edition module
    plugin.json             manifest (own copy, not shared with dh2)
    README.md               plugin documentation: rank graph, editions, tests
    index.ts                module object + named entry points
    types.ts, schemas.ts, schema.ts, schema-version.ts, defaults.ts, demo.ts
    normalize.ts, merge.ts  sheet normalization + import merge (own copies)
    capabilities.ts, stats.ts, dh-stats.ts, field-policy.ts
    skill-training.ts, skill-characteristic.ts
    export.ts, excel.ts, history.ts
    dark-heresy-data.ts, dark-heresy-ranks.ts, divination-i18n.ts
                            hand-written 1e reference data (own copy, D10)
    create-form.tsx, sheet.tsx, sheet.module.css, fonts.ts
    ui.ts, bulk-editor.ts, slots/*, sections/*
    i18n/{en,ru}.json       dictionary (keys games.dh1.* and dh1.*)
    tests/unit, tests/visual, tests/fixtures, tests/visual.json
    tests/visual/__screenshots__/<project>/<spec>/*.png
                            Playwright baselines, next to the spec
  dh2/                      independent 2e edition module
    (same skeleton; keys games.dh2.* and dh2.*)
    README.md               plugin documentation: data pack, 2e rules, tests
    dh2e-data.ts, dh2e-reference.ts, dh2e-rules.ts, dh2e-*.ts
                            generated 2e data pack (see its README)
    scripts/generate.mjs    generator for the data pack, lives with the edition
    tests/visual/__screenshots__/<project>/<spec>/*.png
                            Playwright baselines, next to the spec
```

The full skeleton, required files and naming rules are in
[plugin-layout.md](plugin-layout.md) and checked by `npm run plugins:layout`.
A plugin `README.md` is its documentation and the `__screenshots__` tree holds
the Playwright baselines generated from its specs; neither is part of the gate.
Two editions of one family are independent (D10): they share the skeleton, the
concept file names and the test topics, but not mechanics, dictionaries or UI
sections.

## Adding and removing a plugin

A plugin is discovered from `src/games/<id>/plugin.json`; the core never lists
games. The generated registry is still a static import graph, so both
directions rebuild it:

```sh
# add: copy a plugin folder (or tests/fixtures/example-plugin), then
npm run plugins:generate
npm run build && npm start

# remove: delete src/games/<id>, then
npm run plugins:generate
rm -rf .next && npm run build && npm start
```

`next start` never regenerates the registry: `prestart` runs `plugins:check`
and refuses to start with a clear error when a folder was added or removed
without `plugins:generate`.

Sheets of a removed game stay in the data directory — the server never deletes
data on its own. Such a sheet is still listed, opens as `UnknownSheetView`
(«plugin not installed», `resolveSheetReadOnly` → `plugin_missing`), and exports
as portable JSON or Excel; history and the dashboard label do not depend on the
module being present. `tests/unit/games/removed-plugin.test.ts` locks this
behaviour.

## Edition-specific documentation

The rules and reference data of one edition belong to its plugin, not to this
page. Each shipped game keeps a `src/games/<id>/README.md` next to the code:

- `src/games/dh1/README.md` — the career rank graph, Adepta Sororitas, the 15
  alternate ranks, the note fields carried in the «Наследие» tab and the
  dh1/dh2 comparison table (`Editions at a glance`).
- `src/games/dh2/README.md` — the generated 2e data pack and the sheet rules
  that only exist in 2e (aptitudes, psychic, elite advances, starting package,
  influence/requisition, wounds/fate).
- `src/games/dnd5e/README.md` — the 5e sheet (baseline schema v4), epic boons
  and companions.
- `src/games/sandbox/README.md` — the reference plugin and the pattern catalog.

This page keeps the parts that are shared by every plugin: the registry, the
manifest, the module contract, the import boundaries and
[`src/games/shared`](../src/games/shared). Edition documentation follows the
same rules as `docs/` (English, one topic, link to the code) and travels with
the plugin folder; see [Plugin-owned documentation](#plugin-owned-documentation).

## Creation review after import

An imported sheet opens in review mode: the creation locks are lifted until
the player confirms the choices. The flag lives in the browser tab only
(`src/games/shared/creation-review.ts`), so a reload returns the sheet to its
normal locked state and the sheet schema does not change. The confirm button
stays disabled until the required fields are filled (dh1: `homeWorld` and
`careerPath`; dh2: `homeWorld`, `background` and `role`). The banner and the
store are shared (`src/games/shared/`), so a plugin can opt in without a core
change; D&D 5e does not use them.

## Plugin manifest

Every module folder has a `plugin.json` (`src/games/plugin.schema.json`):

```json
{
  "manifestVersion": 3,
  "pluginApi": "^2.0.0",
  "id": "dh1",
  "gameId": "darkHeresy",
  "shortCode": "dh1e",
  "version": "1.0.0",
  "order": 20,
  "defaultStatus": "published",
  "name": {
    "en": "Dark Heresy — 1st Edition",
    "ru": "Dark Heresy — 1-я редакция"
  },
  "description": { "en": "…", "ru": "…" },
  "tags": ["d100", "grimdark"],
  "author": "Digital Character Sheets",
  "license": "MIT",
  "schemaVersion": 11,
  "game": {
    "id": "darkHeresy",
    "order": 20,
    "name": { "en": "…", "ru": "…" },
    "description": { "en": "…", "ru": "…" }
  },
  "dependencies": { "host": "^2.0.0", "plugins": {} },
  "entry": { "module": "index.ts#dh1Module" },
  "sheet": {
    "mode": "custom",
    "client": "sheet.tsx",
    "createForm": "create-form.tsx"
  },
  "i18n": { "en": "i18n/en.json", "ru": "i18n/ru.json" },
  "demo": { "entry": "index.ts#createDemo" },
  "export": {
    "json": "index.ts#toPortableJson",
    "excel": "index.ts#buildExcelSections"
  },
  "migrations": [],
  "tests": { "conformance": ">=1" }
}
```

Rules:

- `manifestVersion` is `3` (`PLUGIN_MANIFEST_VERSION`); `pluginApi` is the
  Plugin API range (`^2.0.0` for the 2.0 contract), mirrored by
  `dependencies.host` and checked against the host version (`^`, `~`, `>=`,
  exact, `*`). An unsupported range form is an explicit generation error, not
  a silent reinterpretation.
- `id` equals the folder name and the sheet `systemId`; `version` is semver.
- `name`/`description` are the display source (admin, creation wizard) and
  declare at least one of `en`/`ru`; other strings stay in `i18n/<locale>.*`.
- `game` is the family block (D17): every edition of one `gameId` declares the
  same `id`/`order`/`name`/`description`, and the generator fails if they
  differ. `name` and `description` are required on both `en` and `ru`.
- `order` is unique across all plugins (a duplicate is a generator error), not
  just a sort key; `game.order` is unique per family.
- `entry.module` is `<file>#<export>`; `demo`/`export`/`derive` and migration
  steps are entry points too. The manifest member must be a real named export —
  the `plugins-registry` test checks every reference against the module
  namespace.
- `dependencies.plugins` is reserved (D14).
- `systemId` is the only sheet discriminant: `aliases` and the
  `gameSystem`/`edition` resolver are removed, and a sheet without `systemId` or
  with an unknown id opens read-only (`plugin_missing`) instead of being
  guessed (ADR 0013, D52).
- `migrations` is the apply order of future steps. An empty chain
  (`migrations: []`) is the baseline: `schemaVersion` is the minimum the runtime
  reads. A non-empty chain starts at `schemaVersion` minus its step count, runs
  consecutively by one and ends at `schemaVersion`; the generator enforces this.
  The baseline itself was reached by the offline `data:upgrade` (ADR 0013).
- `normalize` and `merge` are **required module fields**: the import and
  normalization path is the plugin's, not the core's. `ui.slots` is optional;
  `dependencies.plugins` is reserved (D14).

`registry.generated.ts`, `i18n.generated.ts` and `games.generated.ts` are
produced by `npm run plugins:generate` from the manifests. They are **not
tracked in git**: `postinstall`, `predev`, `prebuild`, `pretest` and the
pre-deploy gate regenerate them, so a clean checkout gets them from `npm ci`.
`npm run plugins:check` compares the files on disk with the manifests and is
useful after a manual edit; `npm run verify` regenerates instead, because there
is no committed copy to compare against. `registry.ts` no longer contains a
hand-written list — it only re-exports the generated plugins and helpers
(`gameRegistry`, `listGamePlugins`, `getPluginManifest`).

`i18n.generated.ts` exists because `src/lib/i18n` must be importable before the
registry is initialised (language context is imported by plugin UI slots); it
contains only dictionaries, no modules or UI.

UI slots live in a separate file (`ui.ts`, `plugin.json#ui.entry`) and are
loaded lazily through the registry — the module object itself stays free of
React components and host context, so the shared bundle/import graph is not
pulled into every page:

```tsx
const slots = useGameUiSlots(systemId);
slots?.HeaderSubtitle?.(character, t);
slots?.CardSummary?.(character, t);
{
  slots?.HeaderActions && (
    <slots.HeaderActions
      character={character}
      isCompactView={isCompactView}
      isPhoneView={isPhoneView}
    />
  );
}
```

`loadGameUiSlots(systemId)` caches the loaded object; if the chunk fails the
host keeps the neutral fallbacks (and logs the error).

The sheet itself is loaded lazily (`components.loadSheet`), so a render error in
a plugin shows the _sheet unavailable_ card instead of breaking the page; the
header, sidebar, dialogs and JSON export keep working.

`BulkEditor` is data, not a component: the plugin returns
`BulkEditorTable[]` (`ui.BulkEditor`) and the host (`/stats-editor`) renders the
tabs, table markup, edit state and save buttons. Each table declares its tab,
title/description keys, grid template, columns (`key`, `labelKey`, `type`,
`value(character)`) and `apply(character, values) -> Partial<T>` for the save
patch. Tabs are merged across plugins: `stats` is shared, the vitals tabs come
from the game/edition. This is what keeps `DH_STATS`, `isDh1/isDnd` and the
per-game save handlers out of the page.

## Contract

`GameModule<TCharacter>` ([`src/games/types.ts`](../src/games/types.ts)):

| Field                                     | Purpose                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                      | `SystemId` (`dnd5e`, `dh1`, `dh2`, …); stored as `systemId` in sheets.                                                                                                                                                                                                                                             |
| `gameId`                                  | Game family (`dnd`, `darkHeresy`). Editions are grouped by it.                                                                                                                                                                                                                                                     |
| `order`                                   | Sort order in the creation wizard and admin lists.                                                                                                                                                                                                                                                                 |
| `defaultStatus`                           | `published` / `test` / `hidden`; runtime override in the game catalog.                                                                                                                                                                                                                                             |
| `nameKey`, `descriptionKey`               | i18n keys; names are never stored in sheets.                                                                                                                                                                                                                                                                       |
| `shortCode`                               | Locale-independent edition code for the admin character list (`dnd5e`, `dh1e`, `dh2e`); declared in `plugin.json#shortCode` and duplicated in the module, not translated, the full game + edition goes to the tooltip (D29).                                                                                       |
| `schemaVersion`                           | Sheet format written and read by the module, its baseline minimum: `4` for `dnd5e`, `11` for `dh1`, `9` for `dh2`, `5` for `sandbox`; the manifest declares it and a future migration chain ends here.                                                                                                             |
| `schema`                                  | Zod schema; `ZodType<TCharacter>` makes `tsc` check it against the type.                                                                                                                                                                                                                                           |
| `i18n`                                    | Declared locales (`en`/`ru` plus optional extras), merged by the core with an en↔ru fallback.                                                                                                                                                                                                                      |
| `capabilities`                            | Fixed feature flags of the module (edition, +30, fatigue field).                                                                                                                                                                                                                                                   |
| `createDefaults()`                        | Character draft (no `id`) for forms/tests.                                                                                                                                                                                                                                                                         |
| `createDemo()`                            | Demo character for `/demo` (no `id`).                                                                                                                                                                                                                                                                              |
| `components.loadCreateForm` / `loadSheet` | Lazy UI entry points; the host wraps the sheet in `Suspense` + `ErrorBoundary` and passes a typed `ref: SheetHandle` (`saveAll()`).                                                                                                                                                                                |
| `ui`                                      | Optional UI slots (stage 3): `HeaderActions`, `HeaderSubtitle`, `CompactNav`, `BulkEditor`, `CardSummary`, `HouseRulesDialog`. The host renders a neutral fallback when a slot is missing. The tab icon is not a slot: it is generated from `assets/favicon.svg` (see [plugin-layout.md](plugin-layout.md#icons)). |
| `export.toPortableJson`                   | JSON field selection for export 5.2.                                                                                                                                                                                                                                                                               |
| `export.buildExcelSections`               | Localized Excel sections.                                                                                                                                                                                                                                                                                          |
| `normalize(raw, options?)`                | **Required.** Normalization of the current sheet: coerces types and (with `applyDefaults`) fills missing structures. The core has no per-game branches.                                                                                                                                                            |
| `merge(target, source, config)`           | **Required.** Import merge; the host checks only that both sides are the same edition.                                                                                                                                                                                                                             |
| `validate(character)`                     | **Optional.** Cross-field game invariants that the zod schema cannot express; the server calls it after schema/derive and answers `400 invalid_invariant` with `path`/`message`. Pre-existing violations do not block an unrelated save.                                                                           |

## Adding a new edition (example: `dh3`)

1. **Module folder** `src/games/dh3/`:
   Contribution path and PR/issue checklist:
   [Adding a new game](../CONTRIBUTING.md#adding-a-new-game); content rules:
   [CONTENT-POLICY.md](../CONTENT-POLICY.md).
   Start from the scaffold, not from a neighbouring edition:
   `npm run plugins:scaffold -- dh3 --game darkHeresy --order 40`. The scaffold
   copies `tests/fixtures/example-plugin` and leaves the required skeleton
   (`index.ts`, `types.ts`, `schema.ts`, `schema-version.ts`, `defaults.ts`,
   `demo.ts`, `normalize.ts`, `merge.ts`, `export.ts`, `excel.ts`,
   `create-form.tsx`, `sheet.tsx`, `sheet.module.css`, `ui.ts`,
   `bulk-editor.ts`, `fonts.ts`, `i18n/{en,ru}.json`, `tests/unit/`) in place.
   Replace the fixture content with your edition; do **not** copy `dh1` or
   `dh2` wholesale, and do not extract a shared DH core: each edition owns its
   types, schema, defaults, capabilities, stats, exports, translations, form,
   sheet and sections (D10).
   - `types.ts` — base Dark Heresy types + `DH3Character`; `systemId: 'dh3'`.
   - `schemas.ts` / `schema.ts` — base schema + full `ZodType<DH3Character>`.
   - `defaults.ts` — base defaults + `createDh3Defaults(input)`.
   - `demo.ts` — `createDh3Demo()`.
   - `capabilities.ts`, `stats.ts` — fixed 3e flags and stat view.
   - `i18n/en.json`, `i18n/ru.json` — `games.dh3.*` and `dh3.*` keys (D13).
   - `export.ts`, `excel.ts` — `buildDh3PortableJson` / `buildDh3ExcelSections`.
   - `create-form.tsx`, `sheet.tsx`, `sections/*` — own UI copies.
   - `index.ts` — the `GameModule<DH3Character>` object plus the named entry
     points the manifest references (`createDefaults`, `createDemo`,
     `toPortableJson`, `buildExcelSections`).
   - `plugin.json` — the manifest (see _Plugin manifest_).
   - `README.md` — the edition's own documentation: what it adds, its rules
     and test list (English, not gated; see _Plugin-owned documentation_).
2. **Manifest** — add `src/games/dh3/plugin.json` (see _Plugin manifest_
   above) and run `npm run plugins:generate`. The registry is generated; no
   core edit is needed.
3. **Game metadata** — nothing to edit: the family block in `plugin.json`
   feeds `games.generated.ts` (id, order, name/description keys), and
   `src/games/games.ts` only re-exports it. A new family appears after
   `npm run plugins:generate`.
4. **Translations** — the merge in `src/lib/i18n/index.ts` picks the module
   dictionaries up automatically. Add the same keys to `en` and `ru`.
5. **Data** — the edition owns its normalization: `normalize.ts` (defaults,
   type coercion) and `merge.ts` (import merge); both are required module
   fields. The sheet is identified by `systemId` only; the core
   [`src/lib/character-version.ts`](../src/lib/character-version.ts) only
   orchestrates. Never drop fields silently: move values into `notes` and
   return them as warnings.
6. **Visibility** — `defaultStatus` in the manifest is the default; admins can
   override it in `settings/game-catalog.json` via `/admin` (Games & editions).
7. **Tests**:
   - edition-specific unit tests live in `src/games/<id>/tests/unit/` and run
     from the repo root (`npm test`, `npm run test:plugin -- <id>`); the shared
     kit is `@tests/support`, and test-only dependencies are allowed under
     `src/games/<id>/tests/**` only;
   - `npm run plugins:conformance` discovers `src/games/*/plugin.json` and runs
     the manifest↔module contract (entry points, demo vs schema, i18n parity,
     UI slots) — no expected list to edit when a game is added;
   - a copy of `tests/fixtures/example-plugin` proves that a folder + manifest is
     enough — use it as the template (`docs/plugin-sdk.md`);
   - i18n parity (`tests/unit/translations.test.ts`) runs per module;
   - export tests — JSON round-trip and Excel sections for the new module;
   - on the baseline, `schema.test.ts`/`schema-version.test.ts` pin the current
     version and the manifest carries `migrations: []`; if the edition later
     declares future migration steps, add a baseline/migration-chain test;
   - section conformance (`section-sdk.test.ts`) and a behavioural
     `sdk-render.test.ts` for the edit mode/autosave contract;
   - a dummy module test in `game-registry.test.ts` proves that a new edition
     needs no core changes.
8. **Docs** — add the edition to `docs/data-storage.md` (if its fields differ),
   mention it in the admin visibility table, and start
   `src/games/<id>/README.md` with the edition rules and its tests.

## Rules

- The core (`src/app`, `src/components`, `src/lib/export-utils.ts`,
  `src/lib/game-catalog.ts`) must not branch by game name or edition.
  UI resolves a module through `src/games/character-system.ts`; server checks go
  through `src/lib/module-access.ts` and `src/lib/game-catalog.ts`.
- Sheet types are discriminated by `systemId`; a sheet never stores a
  human-readable game name.
- Editions are **independent copies**: no `dh-shared`, no shared DH types,
  translations, form or sheet. Divergence between dh1 and dh2 is expected and
  edited in the respective module.
- `src/games/shared` is only a tiny game-agnostic kernel (base character
  fields, quests, combat resources, Excel writer, the tab-scoped
  `creation-review` store); game mechanics and translations never live there.
  Mechanics that look alike are **copies inside each edition** — dh1 and dh2
  each own `dh-stats.ts`, `skill-training.ts` and `creation-review-banner.tsx`
  (`tests/unit/dh-family-parity.test.ts` compares the behaviour of both copies,
  and skips when one edition is absent). Inventory items are per-edition: dh1
  has `quantity`/`weight`/`price`, dh2 has `quantity`/`weight`, dnd5e keeps the
  original `{id, name, status, notes}` shape. Missing numeric fields read as
  defaults (`quantity = 1`) and are not written back until the player saves.
- A skill keeps its characteristic as data, not in the name:
  `Skill.characteristic` holds a stat code (`agility`, …; dh2 adds
  `influence`). A row whose name still carries the old suffix
  (`Акробатика (Лов)`) is resolved at render time by `skill-characteristic.ts`
  in each edition, and only the explicit edit moves the value into the field.
  The editor and the Excel export read the same resolver, so the column and the
  file agree. The baseline itself stores the field; the fallback is for rows
  that still carry the suffix.
- Export JSON fields and Excel sections are part of the module; the core only
  writes the technical envelope/block.
- Navigation belongs to the host. A module renders no header or Back button and
  owns no routes or pages; the host header arrow follows the history-first Back
  model ([architecture.md](architecture.md#back-navigation)). UI slots such as
  `HeaderActions` carry content (inspiration, house rules, boosts), not
  navigation. The creation form receives `onCreated` and `onCancel`, asks for
  the notes panel with `openNotes: true`, and never navigates itself
  (`next/navigation` is forbidden); see [plugin-sdk.md](plugin-sdk.md).
- Every module declares `defaultStatus` and `createDemo`; hiding a module in the
  catalog affects creation and menus, not opening existing sheets.
- Keep `LANDMARK` comments at the module boundary, registry, catalog and the
  data baseline/migration points.
- Game data belongs to the module: a `src/lib/*` file that only a game reads
  must live in `src/games/<id>/` (`epic-boons.ts`, the DH data packs).
  The folder skeleton and naming rules are in
  [plugin-layout.md](plugin-layout.md).
- A module imports the core only through the lists in
  `scripts/plugins/boundaries.json` (`forbidden`, `allowed`, `legacy`) —
  see [Import boundaries](#import-boundaries).

## Sandbox: a shipped test game

`src/games/sandbox` is a real plugin in the shipping build with
`defaultStatus: "test"`: only testers and admins see it, and an admin can change
that in `/admin` like any other game. It is the executable answer to "what does
a game get from the core?" — the sheet, the SDK 2.0 edit mode with autosave,
optional SDK branches, theme, font and tests are documented in
`src/games/sandbox/README.md`, and `src/games/sandbox/PATTERNS.md` indexes the
transferable patterns. The sheet format is baseline v5 with `migrations: []`.

## Reference plugin (fixture)

`tests/fixtures/example-plugin/` is a complete, hidden 2.0 plugin with
`manifestVersion: 3`, `pluginApi: ^2.0.0`, baseline `schemaVersion: 2`,
`migrations: []`, its own types, zod schema, defaults, demo, export/Excel, i18n
and **custom React sheet and creation form**, plus
`HeaderSubtitle`/`CompactNav`/`CardSummary`/`BulkEditor` slots and a theme font.
Its `sheet.tsx` is the smallest complete example of `editMode`,
`useSectionDraft` and `useSheetSaveRegistry` (`SheetHandle.saveAll` flushes the
registry). `tests/unit/example-plugin.test.ts` copies it into a temporary
`src/games/` and runs the same generator/conformance checks the shipped plugins
go through.

It is the executable form of "new game = folder + `plugin.json` + `sheet.tsx` +
`create-form.tsx` + rebuild": the only core-facing API is
`@/games/plugin-api`, `@/games/types`, `@/games/plugin-host`, the UI kit and the
host contexts.

## Import boundaries

`npm run plugins:boundaries` (also part of `npm run verify`) reads
`scripts/plugins/boundaries.json` and checks every file under
`src/games/<id>/`:

| List        | Meaning                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `forbidden` | never importable from a module: `@/app*`, `@/instrumentation`, `fs`, `path`, `child_process`, `os` (with `node:` variants). Saving goes through the host API, not the file system.                                                                                                                           |
| `allowed`   | always importable: React, zod, react-hook-form, Radix primitives, lucide icons, `@/components/ui/*`, `@/lib/utils`, `@/lib/i18n`, `@/lib/form-validation`, `@/games/plugin-api` (types), `@/games/plugin-host` (host hooks), and `next/font/local` (exact match only; the rest of `next/*` stays forbidden). |
| `legacy`    | debt ratchet. **Empty since stage 5**: plugins no longer import `@/context/*`, `@/hooks/*`, `@/lib/types` or `next/navigation`; the list is kept as the mechanism for future transitional debt.                                                                                                              |

`legacy` is a ratchet, not a permission list: adding an import of a listed
module from one more file fails the check, and so does a stale entry after the
imports were removed — fix it with
`npm run plugins:boundaries -- --update`, which recomputes the counters and
keeps the `why`/`removeBy` notes.

Relative imports are only allowed inside the module's own folder and inside
`src/games` core files (`types.ts`, `shared/*`); an import that resolves into
another module's folder fails (editions are independent copies, D10).

### The reverse direction: the core never imports a plugin folder

`npm run plugins:imports` (`scripts/plugins/check-core-imports.mjs`, also in
`npm run verify`) checks that `src/lib`, `src/components`, `src/app`,
`src/context`, `src/hooks`, `src/games/shared` and `src/games/i18n` import only
the contract of `src/games` — `registry*`, `types`, `plugin-api*`,
`plugin-host`, `character-system`, `games*`, `i18n*`, `*.generated` and
`shared/*`. An `@/games/<id>/…` import (or a relative path that resolves into a
plugin folder) fails, because it restores the dependency the layers exist to
remove: removing the game would then break the core.

### Styles are part of the same rule

`npm run plugins:purity` scans the core `.ts/.tsx` files for game names, game
fields and exact game ids in string literals, and the core `.css` files for
game selectors (`.dnd-sheet`, `.dh-sheet`, `dcs-info-grid`, …). A layout
selector for one game in `src/app/globals.css` is the same violation as
`if (systemId === 'dh1')` in code: the layout belongs to the plugin. Current
CSS debt would be pinned by the `CSS_ALLOWLIST` ratchet in
`scripts/plugins/check-core-purity.mjs` (`max` lines per file, `removeBy`): the
number can only go down, and the entry is deleted with the last block. The list
is empty now — the sheet layout lives in the plugins' CSS modules.

### What counts as game knowledge

Game knowledge is anything that makes the core depend on one edition:

- an edition id (`dh1`, `dnd5e`) or short code (`dh1e`) that selects a branch,
  including one hidden in a string literal (`if (systemId === 'dh1')`);
- a game or family display name used to choose behaviour;
- a sheet field that exists only in one edition (`weaponSkill`,
  `proficiencyBonus`, …), and a layout selector for one game (`.dh-sheet`).

The same values are **not** knowledge when they are data read from the
contract: a `systemId` in an API request (D3), a value in `plugin.json`, a plugin
dictionary entry, or a generated registry entry. That is why the gate scans
code and string literals separately: a comment or a translated label is data, a
literal in a condition is a branch.

`GAME_FIELDS` stays a curated list: sheet fields are not declared in the
manifest, so the gate cannot derive them. Ids, short codes and display names
must come from the contract (`plugin.json`, D2/D7), so a new plugin is covered
without editing the script; a new mechanic still needs its field added to
`GAME_FIELDS` with a comment.

Tests follow the same line. A scenario of one edition lives in
`src/games/<id>/tests/`. A host test may use a live edition as a fixture (D24),
but its subject must be host behaviour (API, storage, export, history, admin),
and removing the edition must not break the suite: either the scenario is
guarded with `it.runIf(hasPlugin(id))` or it moves into the plugin.

## Related

- [architecture.md](architecture.md) — overall layout and startup
- [data-storage.md](data-storage.md) — sheet/profile schemas and the game catalog
- [export-format.md](export-format.md) — envelope 5.0 and module adapters
- [i18n.md](i18n.md) — dictionary layers and rules
- [`src/games/types.ts`](../src/games/types.ts),
  [`src/games/registry.ts`](../src/games/registry.ts)

## Demo page

The demo page (`/demo`) lists published editions that carry the demo flag.
The public presentation (`/` for a guest and `/showcase`) never lists editions;
it speaks about supported systems generically and is controlled by
`showcase.presentation`. The demo flag lives in `game-catalog.json`
(`plugins.<id>.demo`), defaults to `published` so existing installations keep
their demo list, and is toggled by an admin in **/admin → Games & editions**
(`showOnDemo` in the admin API). At most `DEMO_MAX` (3) editions are shown, in
registry order. The list is computed by the server for every visitor, so a guest
and an admin see the same demo.

## Plugin-owned documentation

Edition-specific documentation lives with the plugin, so it is versioned and
removed together with the code:

- `src/games/dh1/README.md` — rank graph, careers, the «Наследие» note fields,
  the dh1/dh2 comparison table and its test list;
- `src/games/dh2/README.md` — data pack, 2e sheet rules, shared-with-DH1
  behaviour and its test list;
- `src/games/dnd5e/README.md` — the 5e sheet (baseline v4), epic boons,
  companions and its test list;
- `src/games/sandbox/README.md` — the SDK 2.0 reference plugin and the pattern
  catalog (`src/games/sandbox/PATTERNS.md`).

`CHANGELOG.md` and `README.md` travel with the plugin: a release that changes
one game records it in `src/games/<id>/CHANGELOG.md`, while the root
`CHANGELOG.md` keeps the core and the Plugin SDK (see
[development.md](development.md#versions-and-changelog)). A plugin README is
documentation, not part of the layout gate — `docs/plugin-layout.md` lists it
among the plugin files, and `npm run plugins:layout` does not require it.
