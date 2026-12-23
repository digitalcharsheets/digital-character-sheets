# Dark Heresy — 2nd Edition (`dh2`)

> Unofficial fan-made plugin. Dark Heresy, Warhammer 40,000 and related marks
> belong to Games Workshop Limited; this project is not affiliated with or
> endorsed by Games Workshop. See [NOTICE](../../../NOTICE) and
> [CONTENT-POLICY.md](../../../CONTENT-POLICY.md).

The 2e edition as an independent game plugin: `systemId` `dh2`, `shortCode`
`dh2e`, sheet schema v9 (baseline: `manifestVersion: 3`, `pluginApi: ^2.0.0`,
`migrations: []`). The folder owns its types, schema, defaults, demo,
normalization, export/Excel, sheet, creation form and dictionaries; the core
knows it only through [`plugin.json`](plugin.json) and the module in
[`index.ts`](index.ts). The manifest, module contract and import boundaries are
documented in [game-modules.md](../../../docs/game-modules.md) and
[plugin-sdk.md](../../../docs/plugin-sdk.md); the folder skeleton and the layout
gate are in [plugin-layout.md](../../../docs/plugin-layout.md).

## Data pack

[`dh2e-data.ts`](dh2e-data.ts), [`dh2e-reference.ts`](dh2e-reference.ts),
[`dh2e-rules.ts`](dh2e-rules.ts) and the other `dh2e-*.ts` files are generated:
they carry the 2e reference data (home worlds, backgrounds, roles, aptitudes,
divinations, skills, talents, disciplines, psychic powers, elite advances, XP
cost tables) taken from an external content catalog (`catalog.json` and
`rules.json`).

The module never reads that catalog at runtime; the generated files are
committed. The generator lives in the plugin folder — the data pack belongs to
the edition, not to the core tooling — so rebuild after the catalog changes
with:

```sh
DCS_CONTENT_DIR=/path/to/content/dh2 node src/games/dh2/scripts/generate.mjs
DCS_CONTENT_DIR=/path/to/content/dh2 node src/games/dh2/scripts/generate.mjs --check
```

Elite advances carry a structured `prereq` list (characteristic minimum,
background, gender, another elite, a trait). The generator validates every
reference and writes it as `requirements`; a typo fails the generator's
`--check` instead of producing a silent no-op. The sheet checks the
requirements it can compare (background, gender, characteristics, elites) and
shows red warnings, while a `trait` stays a hint because traits are free text
on the sheet.

`DCS_CONTENT_DIR` points to the external catalog (default `./content/dh2`). The
generator owns only the `dh2.catalog.*` slice of
[`i18n/{en,ru}.json`](i18n); every other key is hand-written. Drift is caught
by the plugin's own unit test
[`tests/unit/data-pack-freshness.test.ts`](tests/unit/data-pack-freshness.test.ts),
which is part of `npm run verify`: when the catalog is present, stale generated
files fail the unit step; without it the test is skipped with a reason. Nothing
in `scripts/predeploy.sh` or `package.json` mentions the edition.

## Sheet rules

The 2e module owns the rules that only exist in that edition:

- **Aptitudes** — `deriveAptitudes` ([`dh2e-aptitudes.ts`](dh2e-aptitudes.ts))
  builds the profile from world, background and role; `chosen` keeps the
  player's background/role picks and duplicate replacements. The sheet block
  with sources and duplicates is editable
  ([`aptitudes-sheet.ts`](aptitudes-sheet.ts)).
- **Psychic** — the block appears for characters with the Psyker elite advance
  (or with psy data already on the sheet, so a sheet that carries it keeps the
  block); [`psy.ts`](psy.ts) computes the rating price (200 × new rating, steps
  1→10) and writes a `psy-rating` journal entry. Buying «Псайкер» sets the
  rating to 1, and the Mystic role takes that advance for free. Disciplines and
  powers are free text; the Focus Power hint shows Willpower with purchases.
- **Elite advances** — [`elite.ts`](elite.ts) lists available advances, their
  prerequisites and cost; purchase writes `elite-advance` to the journal.
  Removing the advance from the block or deleting its journal row is symmetric:
  both drop the id and the row and return the cost to `totalExpSpent` (a sheet
  without a row loses only the id). Instant changes are a memo only; the
  psy rating 1 of «Псайкер» is the exception because the Psychic block reads
  it. The memo bullets are hand-written in `elite.ts` (`eliteMemoKeys`) and
  live in the plugin's i18n, not in the generated `dh2.catalog.*` (the catalog
  is still unsanitized); `changeKeys` stays as a fallback for unknown ids.
- **Starting package** — `Dh2eBackground` may carry optional `startingTraits`,
  `startingCorruption` and `startingMalignancy`
  ([`dh2e-types.ts`](dh2e-types.ts)); the creation form shows them as hints and
  the player applies them to the sheet manually. DH1/DH2 also write a markdown
  hint sheet into `notes` and ask the host to open Notes once after creation
  (`CreateFormCompletion.openNotes`).
- **Influence / Requisition** — [`influence.ts`](influence.ts) caps creation
  acquisitions at the Influence bonus (Scarce −10 or better) and computes the
  Requisition target from the availability/craftsmanship tables.
  Influence has no advancement steps: it changes through play and GM decisions,
  so the sheet edits it with a `−/+` stepper (the edit mode also accepts a typed
  value). The baseline v9 stores the value directly; there is no runtime
  migration.
- **Wounds/Fate** — [`dh2e-starting-profile.ts`](dh2e-starting-profile.ts)
  shows the world range and prefills the minimum; the player enters the roll.

All of these are mirrored in behaviour, not shared with `dh1` (D10).

## How it differs from DH1

The modules intentionally duplicate code (D10); where the rules differ, the
sheet follows its edition instead of sharing a switch. See the full comparison
in the DH1 plugin: [how it differs from DH1:
../dh1/README.md#editions-at-a-glance](../dh1/README.md#editions-at-a-glance).

## Shared with DH1

Common behaviour is mirrored on purpose: creation fields, the XP journal,
history labels, compact view and the export channels (JSON/Excel). Rules are
kept in the module, not in the core; see
[data-storage.md](../../../docs/data-storage.md) for the stored fields.

**Terminology (RU).** Both editions call the advance «элитное улучшение» /
«элитные улучшения»; the Peer talent is «Связи (X)», as in the DH2 book (EN
keeps `Peer`); psy rating is «Пси-рейтинг». The DH1 paper sheet's collection
label «Взятые наборы элитных улучшений» stays as the sheet wording.

The experience block works the same in both editions: current and spent XP are
read-only text until Edit, and the derived free XP (`experience −
totalExpSpent`) turns `text-destructive` when negative. The value is a computed
number, not a stored field, and it is not clamped.

Both creation forms require only the character name. Home world, career or
background/role, divination and the rest may stay empty and be chosen later on
the sheet while the creation field is still empty.

## Editing and reordering

The sheet opens in view mode; one toggle switches the whole sheet to edit mode,
where section fields autosave as drafts. Row reordering — skills, talents,
weapons, inventory, custom resources and conditions — is available only in edit
mode: in the normal view the grip handles and the weapon group drop zones are
not rendered, and an empty weapon group shows a neutral "No weapons." note (RU:
«Нет оружия.»). A stray touch on a phone therefore cannot rearrange the sheet.

## Tests

Unit tests live in [`tests/unit/`](tests/unit) and run from the repository root
with `npm run test:plugin -- dh2` (or the whole `npm test`). They are grouped by
topic, not by plugin id:

- contract and schema — `module.test.ts`, `contract.test.ts`, `schema.test.ts`,
  `schema-version.test.ts`, `invariants.test.ts`, `field-policy.test.ts`;
- creation and choices — `creation.test.ts`, `creation-hints.test.ts`,
  `starting-choices.test.ts`, `starting-profile.test.ts`,
  `background-gender.test.ts`, `gender.test.ts`;
- 2e rules and data — `data-pack-freshness.test.ts`, `aptitudes-sheet.test.ts`,
  `elite.test.ts`, `psy.test.ts`, `influence.test.ts`, `acquisition-time.test.ts`,
  `rules.test.ts`;
- sheet mechanics — `skill-training.test.ts`, `skill-characteristic.test.ts`,
  `skill-name.test.ts`, `inventory.test.ts`, `carry.test.ts`,
  `carry-summary.test.ts`, `points.test.ts`, `movement.test.ts`,
  `conditions.test.ts`, `experience-log.test.ts`, `bulk-editor.test.ts`;
- party showcase and display — `party-summary.test.ts`,
  `display-conditions.test.ts`;
- history and dictionary labels — `history-labels.test.ts`,
  `i18n-labels.test.ts`, `ru-labels.test.ts`;
- SDK 2.0 edit mode — `section-sdk.test.ts` (static section conformance),
  `sdk-render.test.ts` (jsdom + RTL behaviour of a section) and
  `section-drag.test.ts` (grip handles and weapon drop zones only in edit
  mode).

The plugin has no `legacy-import` and no runtime migration tests: the baseline
format is v9 with `migrations: []`, and old files are converted by
`npm run data:upgrade`.

Visual specs live in [`tests/visual/`](tests/visual) and run with
`npm run test:visual:plugin -- dh2`: `create-form`, `creation`, `demo`,
`sheets`, `editing`, `resources-reorder` and `carry`.
[`tests/visual.json`](tests/visual.json) declares the screenshots the naming
gate requires. Playwright writes the baselines next to the specs, in
`tests/visual/__screenshots__/<project>/<spec>/*.png` (`<project>` is
`desktop-games`, `mobile-games` or `tablet-games`); they are generated with
`npm run test:visual:update` and never edited by hand. Conventions and the
pre-deploy gate are in [testing.md](../../../docs/testing.md).

## Related

- [../dh1/README.md](../dh1/README.md) — the first edition and the comparison
  table
- [game-modules.md](../../../docs/game-modules.md) — registry and module contract
- [plugin-layout.md](../../../docs/plugin-layout.md) — folder skeleton and gate
- [data-storage.md](../../../docs/data-storage.md) — stored sheet fields
- [testing.md](../../../docs/testing.md) — unit and visual test rules
