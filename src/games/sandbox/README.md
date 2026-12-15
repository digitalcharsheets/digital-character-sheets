# Sandbox — the shipped test game (`sandbox`)

A real plugin in the shipping build with `defaultStatus: "test"`: only testers
and admins see it in the creation wizard and the admin list, and an admin can
change that in `/admin` like any other game (see
[game-modules.md](../../../docs/game-modules.md)). It is the executable answer to
"what does a game get from the core?" and is intentionally small. The folder
skeleton is described in
[plugin-layout.md](../../../docs/plugin-layout.md); the manifest, module
contract and SDK are in [plugin-sdk.md](../../../docs/plugin-sdk.md).

## What it demonstrates

- the SDK 2.0 edit mode: the sheet opens in view, a single host toggle switches
  all sections and the companion, and sections autosave through
  `useSectionDraft` + the sheet registry (`useSheetSaveRegistry`); the sandbox
  `SectionCard` has no per-block pencils or save buttons, Add works in view, and
  empty Add rows are filtered before they reach the sheet;
- the core UI-kit component scale from
  [ui-contract.md](../../../docs/ui-contract.md) and the palette board: the
  sandbox's own fields are 40 px, text buttons use `sm`, icon actions
  `icon`/`icon-header`, dense rows `dense` — the same shapes a new game must
  follow, with no raw `h-*` in control classes (guarded by
  `section-sdk.test.ts`; the shared `ConditionsList` keeps its dense rows);
- its own schema (baseline v5, `migrations: []`), defaults, demo, export/Excel
  and i18n (`sandbox.*` keys in its own dictionaries);
- all optional SDK branches: `derive`/`derived`, `import.normalize`/`merge`,
  `history` and a nested companion
  ([`findEmbedded`/`updateEmbedded`](embedded.ts));
- a custom React sheet ([`sheet.tsx`](sheet.tsx)) and creation form
  ([`create-form.tsx`](create-form.tsx)), all six UI slots ([`ui.ts`](ui.ts)) and
  its own tab icon (`assets/favicon.svg`, rendered to PNG by
  `npm run icons:build`);
- a layout CSS module ([`sheet.module.css`](sheet.module.css)) with its own
  breakpoints, and a scoped `ui.theme` (light, dark and warm tokens) — all
  without a single line in `src/app/globals.css`;
- a custom font (Forum): two `woff2` subsets and `OFL.txt` in `assets/`,
  `@font-face` in `sheet.module.css` and `ui.theme.font` in the manifest; the
  sheet's `CardTitle`s opt in with `font-headline`.

## Start a new game from the sandbox

The scaffold is the smallest start; the sandbox is the finished reference. Do
not copy all of it — copy the pieces you need:

1. `npm run plugins:scaffold -- <id> [--game <family> --order <n> --title "…"]`
   creates the folder, manifest, schema, form, sheet and dictionaries from
   [`tests/fixtures/example-plugin`](../../../tests/fixtures/example-plugin),
   already on the 2.0 edit contract and the baseline (`migrations: []`).
2. Copy [`kit/`](kit) (`SectionCard`) and only the `sections/*` you need from
   this folder; wire them in `sheet.tsx`, `ui.ts` and (if used)
   `capabilities.ts`. Every pattern is isolated by file and flag, so dropping a
   row from [`PATTERNS.md`](PATTERNS.md) does not break its neighbours.
3. Keep the edit contract: `editMode` comes from the context,
   `SectionCard` has no edit/save buttons, drafts go through `useSectionDraft`
   and `useSheetSaveRegistry`; the host draws the single toggle, the leave
   dialog and the autosave indicator. Never re-introduce `EditSaveBar`,
   `showEditButtons` or a per-section save button.
4. Copy the markup as well as the data flow: use the core primitives and the
   component scale in [ui-contract.md](../../../docs/ui-contract.md) / the
   palette board; put only layout, font and game tokens in your own CSS module.
5. Take the matching tests and visual matrix (`tests/visual.json`), then run
   `npm run plugins:generate`, `plugins:check`, `npm run test:plugin -- <id>`,
   `npm run test:visual:plugin -- <id>` and `npm run verify`.

## Patterns

[`PATTERNS.md`](PATTERNS.md) indexes the transferable patterns (collection with
drag reordering, one edit mode and section autosave with
`saveAll`/`discardAll`, nested entity, derived values with a manual override,
progression journal, structured conditions, note tabs, create form, creation
locks, history labels, export, mobile sheet), one file each. The catalog is
kept in sync with the code by
[`tests/unit/patterns.test.ts`](tests/unit/patterns.test.ts), and the screenshot
matrix in [`tests/visual.json`](tests/visual.json) states the coverage the
naming gate requires.

## Sandbox vs the fixture

`tests/fixtures/example-plugin` is copied into temporary folders by unit tests
and is never built by Next; the sandbox is built, rendered by the real app and
visible to staff. Use the sandbox when you need a working example of a
capability or a section pattern, and the fixture when you need the smallest
starting point (`npm run plugins:scaffold` copies it).

## Tests

Unit tests live in [`tests/unit/`](tests/unit) (17 files) and run from the
repository root with `npm run test:plugin -- sandbox` (or the whole `npm test`):

- contract and layout — `module.test.ts`, `contract.test.ts`,
  `section-contract.test.ts`, `patterns.test.ts`;
- SDK 2.0 edit mode — `section-sdk.test.ts` (static section conformance and the
  UI-kit control-height guard) and `sdk-render.test.ts` (jsdom + RTL: view
  without inputs, Add in view, empty Add filtered,
  autosave/`saveAll`/`discardAll`, `readOnly`);
- creation and locks — `creation.test.ts`, `field-policy.test.ts`;
- mechanics — `derive.test.ts`, `export.test.ts`, `history.test.ts`,
  `narrative.test.ts`, `progression.test.ts`, `conditions.test.ts`,
  `collections.test.ts`, `embedded.test.ts`;
- dictionary labels — `i18n-labels.test.ts`.

The package has no `legacy-import` and no runtime migration tests: the sheet
format is the baseline v5 (`migrations: []`); older sandbox sheets are converted
offline by `npm run data:upgrade`.

The plugin has one visual spec,
[`tests/visual/sheet.visual.spec.ts`](tests/visual/sheet.visual.spec.ts), run
with `npm run test:visual:plugin -- sandbox`. Playwright writes its baselines
next to the spec, in
`tests/visual/__screenshots__/<project>/<spec>/*.png`
(`<project>` is `desktop-games`, `mobile-games` or `tablet-games`); they are
generated with `npm run test:visual:update` and never edited by hand. Conventions
and the pre-deploy gate are in [testing.md](../../../docs/testing.md).

## Related

- [PATTERNS.md](PATTERNS.md) — the transferable pattern catalog
- [game-modules.md](../../../docs/game-modules.md) — registry and module contract
- [plugin-sdk.md](../../../docs/plugin-sdk.md) — manifest, slots, theming
- [plugin-layout.md](../../../docs/plugin-layout.md) — folder skeleton and gate
- [testing.md](../../../docs/testing.md) — unit and visual test rules
