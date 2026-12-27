# Dark Heresy — 1st Edition (`dh1`)

> Unofficial fan-made plugin. Dark Heresy, Warhammer 40,000 and related marks
> belong to Games Workshop Limited; this project is not affiliated with or
> endorsed by Games Workshop. See [NOTICE](../../../NOTICE) and
> [CONTENT-POLICY.md](../../../CONTENT-POLICY.md).

The 1e edition as an independent game plugin: `systemId` `dh1`, `shortCode`
`dh1e`, sheet schema v11 (baseline: `manifestVersion: 3`, `pluginApi: ^2.0.0`,
`migrations: []`). The folder owns its types, schema, defaults, demo,
normalization, export/Excel, sheet, creation form and dictionaries; the core
knows it only through [`plugin.json`](plugin.json) and the module in
[`index.ts`](index.ts). The manifest, module contract and import boundaries are
documented in [game-modules.md](../../../docs/game-modules.md) and
[plugin-sdk.md](../../../docs/plugin-sdk.md); the folder skeleton and the layout
gate are in [plugin-layout.md](../../../docs/plugin-layout.md).

## Editions at a glance

Dark Heresy 1e and 2e are independent copies (D10): they share the skeleton, the
concept file names and the test topics, but not mechanics, dictionaries or UI
sections. Where the rules differ, the sheet follows its own edition instead of
sharing a switch:

| Area           | dh1 (1e)                                                                                                                         | dh2 (2e)                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Progression    | career path, rank graph and `rankChoices` (fork → chosen node); `rank` and `characterClass` are derived from career and spent XP | no ranks or paths; manual XP journal                                                          |
| Wealth         | throne gelt and monthly income on the sheet; the "Collect salary" button adds the monthly income to the current capital          | wealth hidden; Influence is the resource                                                      |
| Requisition    | not a rule                                                                                                                       | Influence + availability/craftsmanship target (`influence.ts`)                                |
| Psychic        | one discipline plus a power list (`psy.discipline`)                                                                              | psyker-only psy rating (1→10, 200 × new rating), free-text disciplines/powers, elite advances |
| Identity       | `identity.gender`/`build`/`handedness`; an old `identity.playerName` is not a sheet field and is dropped from export             | `gender` is shown; no player name                                                             |
| Creation hints | world starting profile and starting packages                                                                                     | aptitude choices, wound/fate ranges, Influence acquisition limit                              |

The 2e side of each row, and the behaviour the two editions share, are
documented in [`../dh2/README.md`](../dh2/README.md). Stored fields are listed in
[data-storage.md](../../../docs/data-storage.md).

## Career rank graph

[`rank-graph.generated.ts`](rank-graph.generated.ts) is a generated file: each
career is a graph of rank nodes (`expFrom`/`expTo`, `next`, `kind`, `pathName`),
and the career declares its `start` node. The source is the external DH1 content
catalog, so one model covers the eight core careers and the Adepta Sororitas:
mandatory forks (Guardsman 6000, Psyker 2000), an optional alternate (Adept 2000
Chirurgeon) and convergence (Chirurgeon returns to Scholar).

```sh
DCS_CONTENT_DIR=/path/to/content/dh1 node src/games/dh1/scripts/generate.mjs
DCS_CONTENT_DIR=/path/to/content/dh1 node src/games/dh1/scripts/generate.mjs --check
```

The generator ([`scripts/generate.mjs`](scripts/generate.mjs)) owns only the
`dh1.rank.*` slice of [`i18n/{en,ru}.json`](i18n); every other key is
hand-written. Labels are per node, not per English name, so the same `Novice`
can be «Неофит» for a Cleric and «Неофитка» for a Sister of Battle. Drift is
caught by the plugin's own unit test
[`tests/unit/rank-graph-freshness.test.ts`](tests/unit/rank-graph-freshness.test.ts),
which is part of `npm run verify` and is skipped with a reason when the catalog
is absent.

The same graph covers the optional **Adepta Sororitas** career from the
Inquisitor's Handbook: `Novice → Cantus → Constantia`, three branches at 2000
(`Diologous`, `Hospitaller`, `Militant`), a second rank in each branch at 3000,
a third at 6000, convergence at `Superior` 8000 and `Legatine` 10000. The
career's catalog `props.restrictions` (gender, four native worlds, zero
Corruption, GM approval) are emitted as `CAREER_RESTRICTIONS`. Only the gender
and the home-world list are hard rules in the creation form: the gender is
locked to female and the world select is filtered. The rule banning Corruption
and the GM permission are shown as small hints; they are not checkboxes and do
not disable the inputs, because the table may allow an exception. Insanity is
not restricted by the rules and is not modelled as a restriction.

The expansion adds **15 alternate career ranks**. The
catalog marks them with `props.alternative`, `props.careerIds` and
`props.minRank`; the generator inserts a node for every allowed career (and per
branch, when the rank sits inside a branch) as an optional `next` of the
previous tier. The standard rank stays the default, the dialog labels the option
"Requires GM approval", and the choice goes to `rankChoices` like any other
fork. After the replaced tier the alternative is no longer offered and the
normal ladder continues. The prerequisites, unique advances and the
"later than the minimum rank" case are deliberately not modelled.

The sheet walks the graph with `rankStateForCharacter`
([`rank-graph.ts`](rank-graph.ts)): spent XP opens the next node, a choice from
`rankChoices` picks the branch, and a fork without a choice returns `fork` plus
its options instead of guessing. A mandatory fork opens the dialog by itself and
keeps the previous rank until the player chooses; an optional alternate only
adds a button, because the standard path already works. The choice is locked
after creation — only the import review unlocks it
([`../shared/creation-review.ts`](../shared/creation-review.ts)), and the lock is
a UI rule, not a server check.

## Note fields carried in «Наследие»

The «Наследие» notes tab is where earlier versions moved the DH1 fields that
the paper sheet had but the digital one does not show: `traits`,
`eliteAdvances`, insanity degree/trauma modifier and corruption degree/test.
They are not shown by the sheet, JSON or Excel, and the workspace field
inventory marks them `missing`. The baseline v11 stores them only as notes;
there is no runtime migration (`migrations: []`) and old sheet files are
converted offline by `npm run data:upgrade`. `psy.testedAgainst` deliberately
stays one free-text line instead of the paper sheet's nine characteristic
cells.

## Editing and reordering

The sheet opens in view mode; one toggle switches the whole sheet to edit mode,
where section fields autosave as drafts. Row reordering — skills, talents,
inventory items, weapons, custom resources and conditions — is available only
in edit mode: in the normal view the grip handles and the weapon group drop
zones are not rendered, and an empty weapon group shows a neutral
"No weapons." note. The quest journal is a modal editor outside the sheet edit
mode and keeps its drag handles in the normal view.

## Tests

Unit tests live in [`tests/unit/`](tests/unit) and run from the repository root
with `npm run test:plugin -- dh1` (or the whole `npm test`). They are grouped by
topic, not by plugin id:

- contract and schema — `module.test.ts`, `contract.test.ts`, `schema.test.ts`,
  `schema-version.test.ts`, `fields.test.ts`, `character-payload.test.ts`;
- creation and locks — `creation.test.ts`, `creation-hints.test.ts`,
  `field-policy.test.ts`, `starting-profile.test.ts`, `sanctioning.test.ts`;
- careers and ranks — `rank-graph.test.ts`, `rank-graph-freshness.test.ts`,
  `rank-choices.test.ts`, `rank-derive.test.ts`, `alternatives.test.ts`,
  `sororitas.test.ts`;
- gender — `gender.test.ts`, `career-gender.test.ts`;
- sheet mechanics — `rules.test.ts`, `skill-training.test.ts`,
  `skill-characteristic.test.ts`, `skill-name.test.ts`, `inventory.test.ts`,
  `wealth.test.ts`, `carry.test.ts`, `carry-summary.test.ts`, `points.test.ts`,
  `movement.test.ts`, `conditions.test.ts`, `experience-log.test.ts`,
  `bulk-editor.test.ts`;
- history and dictionary labels — `history-labels.test.ts`, `i18n-labels.test.ts`,
  `ru-labels.test.ts`;
- party showcase — `party-summary.test.ts`;
- SDK 2.0 edit mode — `section-sdk.test.ts` (static section conformance) and
  `sdk-render.test.ts` (jsdom + RTL behaviour of a section).

The plugin has no `legacy-import` and no runtime migration tests: the baseline
format is v11 with `migrations: []`, and old files are converted by
`npm run data:upgrade`.

Visual specs live in [`tests/visual/`](tests/visual) and run with
`npm run test:visual:plugin -- dh1`: `create-form`, `creation`, `demo`,
`sheets`, `editing`, `dialogs`, `locale`, `themes`, `display-settings`,
`unsaved`, `freshness`, `bulk-editor`, `conditions`, `reorder`,
`weapons-reorder` and `carry`. [`tests/visual.json`](tests/visual.json) declares the
screenshots the naming gate requires. Playwright writes the baselines next to the
specs, in `tests/visual/__screenshots__/<project>/<spec>/*.png` (`<project>` is
`desktop-games`, `mobile-games` or `tablet-games`); they are generated with
`npm run test:visual:update` and never edited by hand. Conventions and the
pre-deploy gate are in [testing.md](../../../docs/testing.md).

## Related

- [../dh2/README.md](../dh2/README.md) — the second edition
- [game-modules.md](../../../docs/game-modules.md) — registry and module contract
- [plugin-layout.md](../../../docs/plugin-layout.md) — folder skeleton and gate
- [data-storage.md](../../../docs/data-storage.md) — stored sheet fields
- [testing.md](../../../docs/testing.md) — unit and visual test rules
