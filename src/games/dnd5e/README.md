# Dungeons & Dragons — 5th Edition (`dnd5e`)

> Unofficial fan-made plugin. D&D, Dungeons & Dragons and related marks belong
> to Wizards of the Coast LLC; this project is not affiliated with or endorsed
> by Wizards of the Coast. See [NOTICE](../../../NOTICE) and
> [CONTENT-POLICY.md](../../../CONTENT-POLICY.md).

The D&D 5e game plugin: `systemId` `dnd5e`, `shortCode` `dnd5e`, sheet schema
v4, `defaultStatus` `published`. The folder owns its types, schema, defaults,
demo, normalization, export/Excel, sheet, creation form and dictionaries; the
core knows it only through [`plugin.json`](plugin.json) and the module in
[`index.ts`](index.ts). The manifest, module contract and import boundaries are
documented in [game-modules.md](../../../docs/game-modules.md) and
[plugin-sdk.md](../../../docs/plugin-sdk.md); the folder skeleton and the layout
gate are in [plugin-layout.md](../../../docs/plugin-layout.md).

## Sheet

The plugin ships a custom sheet and creation form ([`sheet.tsx`](sheet.tsx),
[`create-form.tsx`](create-form.tsx)). `sheet.tsx` assembles 14 section
placements from 11 section components in [`sections/`](sections) — the compact
layout mounts a few of them twice — covering info, progression, ability scores,
saves and skills, combat, inventory and attunement, spells, companions, divine
boons and narrative.

- **Epic boons** — the level-20+ Divine Boons block
  ([`sections/divine-boons-section.tsx`](sections/divine-boons-section.tsx)) and
  its dialog; the key list is game data owned by the plugin in
  [`epic-boons.ts`](epic-boons.ts). The block is shown at level 20 or when
  `allowDivineBoonsBeforeLevel20` is set, and the compact navigation exposes it
  only at level 20.
- **Embedded companions** — companions live inside the sheet
  (`character.companions`) and are opened through a virtual `companion-*` id by
  `findEmbedded`/`updateEmbedded`; the plugin's implementation is
  [`embedded.ts`](embedded.ts).
- **Derived values** — `derive` computes the level from experience (PHB
  advancement table), the `hitDice` string from class and level, proficiency
  bonus, saving throws, skills, spell save DC and the attack bonus/DC of each
  spellcasting entry ([`derive.ts`](derive.ts)); the manifest lists the derived
  fields.
- **Multiclass picker** — the toggle is available at any level and with any
  ability scores (only read-only view disables it); turning it on or pressing
  Add Class never preselects a class, so a new branch starts empty with the
  `Select a class` placeholder. The class list shows each class's PHB ability
  prerequisites (`Strength 13 and Charisma 13`, `Strength 13 or Dexterity 13`,
  …) instead of a bare `13+` and keeps classes with unmet prerequisites
  disabled. Rows over the level budget are paused (`isDisabled`).
- **Rules invariants** — the optional `validate` hook
  ([`invariants.ts`](invariants.ts)) rejects impossible sheets with
  `invalid_invariant`: a multiclass whose active class levels leave no level
  for the primary class, a duplicate class, classes listed while `isMulticlass`
  is off, and expertise on a skill without proficiency. `isMulticlass` with no
  chosen class (or a branch with `class: ''`) is valid; a paused multiclass
  (all branches disabled) stays saveable. More than three attuned items stay a
  UI warning — the sheet never drops the user's rows.
- **UI slots** — all six slots (header actions and subtitle, compact nav, card
  summary, house rules dialog, bulk editor) are assembled in [`ui.ts`](ui.ts);
  the edition theme tokens and the plugin font are declared in the manifest.
- **Baseline schema v4** — the optional fields of the official 2014 sheet are
  part of the baseline format: `initiative` (bonus on top of the Dexterity
  modifier), `spells[].prepared`, `attacks[].attackBonus` and `damageType`,
  `treasure`, `symbol`, `allies` (name + note, separate from stat-block
  companions) and `spellcastingEntries[].class`. The manifest declares
  `schemaVersion: 4` and `migrations: []`; older sheet files are converted
  offline by `npm run data:upgrade` and the runtime never migrates on read.
  The sheet is identified by `systemId` only — there is no `edition` or
  `gameSystem` field.
- **House rules and free text** — conditions (the 14 appendix conditions),
  concentration and temporary effects stay free text (`hpTracking`, notes); the
  sheet does not impose a structured condition list. A long rest applies the
  PHB effects (hit points, half of the spent Hit Dice, spell slots, one
  exhaustion level, temporary hit points and death saves); a short rest is
  manual because the sheet does not roll dice. Attunement above three items is
  a warning, never a silent row deletion.
- **Localization** — the Russian dictionary follows the Russian Player's
  Handbook (Внимательность, Анализ, «(Мдр)», «Прислужник»). The official
  Russian character sheet uses «Восприятие»/«Расследование»; the difference is
  documented rather than mixed.

## Tests

Unit tests live in [`tests/unit/`](tests/unit) and run from the repository root
with `npm run test:plugin -- dnd5e` (or the whole `npm test`):

- `module.test.ts` — manifest metadata and entry points, schema rejection,
  export adapter and defaults without Dark Heresy fields;
- `contract.test.ts` — declared UI slots, compact navigation at level 20 and
  the bulk-editor tabs;
- `creation.test.ts` — edition-specific sheet fields in the creation defaults
  (spells, saves, spellcasting entries, divine boons);
- `form-values.test.ts` — form string-to-number helpers behind the creation and
  sheet inputs;
- `bulk-editor.test.ts` — the ability-score and vitals tables behind
  `/stats-editor`;
- `derive.test.ts` — PHB formulas: modifiers, proficiency bonus, experience,
  expertise, saves, spell DC/attack, hit dice;
- `progression-rules.test.ts` — PHB multiclass prerequisites, toggle and level
  rules;
- `progression-section.test.ts` — the toggle stays available with low stats and
  level 1, Add Class leaves the class empty, and the picker shows prerequisites;
- `rest.test.ts` — long-rest effects and the half Hit Dice allowance;
- `invariants.test.ts` — the `validate` hook (multiclass, expertise);
- `normalize.test.ts` — start/save normalization does not invent new fields;
- `schema-v4.test.ts` — the baseline v4 fields, schema and export;
- `section-sdk.test.ts` — section conformance for the unified edit mode (no
  per-block edit/save API, Add gated only by `readOnly`, save through the
  registry, modal dialogs exempt);
- `sdk-render.test.ts` — jsdom + RTL behaviour of a section: view without
  inputs, Add in view, autosave/`saveAll`/`discardAll`, `readOnly`;
- `i18n-labels.test.ts` — the dictionary-usage guard: unused keys, every
  literal key in both locales, boon pairs and no English spell names in RU.

Visual specs live in [`tests/visual/`](tests/visual) and run with
`npm run test:visual:plugin -- dnd5e`: `create-form`, `creation`, `demo`,
`sheets`, `editing`, `dialogs`, `locale`, `themes` and `bulk-editor`.
[`tests/visual.json`](tests/visual.json) declares the screenshots the naming
gate requires. Playwright writes the baselines next to the specs, in
`tests/visual/__screenshots__/<project>/<spec>/*.png` (`<project>` is
`desktop-games`, `mobile-games` or `tablet-games`); they are generated with
`npm run test:visual:update` and never edited by hand. Conventions and the
pre-deploy gate are in [testing.md](../../../docs/testing.md).

## Related

- [game-modules.md](../../../docs/game-modules.md) — registry and module contract
- [plugin-layout.md](../../../docs/plugin-layout.md) — folder skeleton and gate
- [data-storage.md](../../../docs/data-storage.md) — stored sheet fields
- [testing.md](../../../docs/testing.md) — unit and visual test rules
