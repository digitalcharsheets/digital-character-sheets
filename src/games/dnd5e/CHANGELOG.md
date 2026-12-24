# Changelog — Dungeons & Dragons 5th Edition

Player-facing, operator-facing and plugin-contract changes to the `dnd5e` game
plugin. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0) and
[Semantic Versioning](https://semver.org/); the released version is
`plugin.json#version`, independent of the app version in the
[root changelog](../../../CHANGELOG.md). A sheet `schemaVersion` changes only
when the stored character format changes; the version is the minimum readable
baseline, and old sheets are converted by the host's `data:upgrade`.

## [1.33.0] - 2026-12-25

### Changed

- **Counters use the shared core `Stepper`.** Death saves, exhaustion, hit
  dice, resources and spell slots render the shared
  `Stepper`/`StepButton` (`src/components/ui/stepper.tsx`): a 24×24 visible
  square with a 16 px icon, outer hit area 24×24 on desktop and 40×40 on a
  phone, instead of 40×40 outline squares and `MicroButton` counters. Dots and
  pips stay between the buttons; aria labels, disabled states and edit-mode
  values are kept. The header inspiration pill remains a separate compact
  header control. No sheet data, schema, API, export or plugin-contract
  changes.
- **Notes and Add buttons use the shared core primitives.** Every note trigger
  renders `NoteButton` (`src/components/ui/note-button.tsx`): a transparent
  ghost icon (muted when empty, the game accent when a note exists), 24×24
  with a 40×40 phone hit area in rows and 16×16 with a 32×32 phone hit area in
  the ability cells; every Add control renders `AddButton`
  (`src/components/ui/add-button.tsx`): outline in view mode and primary in
  edit mode, with modal editors always primary.
  Labels, `title` hints, popovers, read-only gating, edit-mode inputs and the
  header inspiration counter are preserved. No sheet data, schema, API, export
  or plugin-contract changes.

## [1.32.0] - 2026-12-24

### Changed

- The inventory item schema now lives in this plugin instead of
  `src/games/shared`; validation behavior is unchanged. No sheet data, API,
  schema, export or visual behavior changes.

## [1.31.0] - 2026-12-23

### Changed

- Game-specific UI strings moved out of the core dictionary into the plugin
  (`dnd.*`): inspiration, proficiency abbreviations, ability/stat short names,
  HP maximum/current, creation review, sample badge and armor types. Labels
  are aligned with the new core contract; no sheet data, schema or Plugin SDK
  change.
- "Information" on tablets: field values no longer break mid-word, and the
  card uses two columns on a narrow layout and three on a wide one.

### Fixed

- Progression, spells and combat send only the fields that actually changed: a
  spell edit no longer carries stale `spellSlots`, an XP/multiclass edit no
  longer carries stale `level`/`multiclasses`, and an HP edit no longer carries
  stale AC/attacks/resources. This also keeps a live `409` retry from
  overwriting untouched fields changed elsewhere.

## [1.30.0] - 2026-12-22

### Added

- "EXP to add" and an "Add experience" button in the progression card in view
  mode: an owner can add experience without entering edit mode; the write
  happens immediately, the button is disabled at zero, and the block is hidden
  in read-only shares. RU label: «Опыт к начислению» / «Добавить опыт».
- The race select keeps a value outside the built-in list (for example an
  imported "High Elf") as a selectable option, and view mode shows the full
  value with a `title` instead of an empty cell.
- The second attack card has its own "Attacks"/«Атаки» heading.

### Changed

- RU attack and spell tables use short headings («Хар-ка», «Класс», «Бонус»,
  «DC») with the full names in `title`, and the spell row is aligned with the
  attack table.
- Progression: on phones the class takes its own full-width row with the level
  fields below and the class select spans the card; on tablets the section
  stretches across the sheet column.
- House Rules: only the dialog body scrolls, the Close/Save Changes footer stays
  visible on phones, and controls meet the 40 px touch target.
- Sheet header: on phones the name and subtitle yield to game header actions
  (Inspiration pill, Sandbox boost); on `md–lg` Inspiration is shortened to
  "Insp."/«Вдохн.» with the full label from `xl`, and the subtitle may wrap to
  two lines. Character Info wraps long names with a `title`; attack edit
  selects use `Str`/`Dex`/… abbreviations in the trigger with full names in the
  options; `MicroTitle` gains word spacing; the card summary reads «Lvl 7
  Fighter»/«Ур. 7 Воин» with a space.
- Phone touch targets across the sheet — checkboxes (40×40 label hit area around
  a 16 px box), counters, fields, selects, icon buttons, accordion headers,
  attack/spell tables and saving throws — are at least 40×40 px on `<md`; the
  compact controls that remain dense have documented reasons. No data, schema
  or rules changes.

### Fixed

- Mobile edit mode no longer clips the sheet name in Character Info, the
  "Add" row in narrative/inventory/attunement sections, or the action buttons;
  the mobile header regression is covered in the sheet spec.
- Icon-only buttons (dice steps, resources, spell slots, notes, deletes,
  checkboxes) have accessible names, as do edit-mode fields and selects; the
  sheet's axe budget for unnamed buttons dropped from 52 to 0.
- The combat HP Tracking block follows the owner's "Hide Notes" toggle and is
  omitted when notes are hidden.
- Visual baselines for the shell, RU tables, phone and tablet frames were
  re-shot; the admin-created shell no longer duplicates a table heading.


## [1.29.0] - 2026-12-20

### Changed

- The sheet has its own density scale: `SHEET_HEIGHTS` in `kit/tokens.ts`
  (`tiny 16`, `micro 20`, `compact 24`, `base 28`, `control 32`) and kit
  primitives `MicroButton` (20 px) and `TinyIcon` (16 px) composed from the
  core `Button`. Steppers, notes toggles, row deletion and the manual-modifier
  reset use the kit instead of one-off `h-5`/`h-4` classes. No data, schema or
  behaviour changes.

- Section headings follow the same kit pattern: the repeated uppercase
  micro-title (45 sites across ten sections and the sheet — card headings,
  muted field labels and coloured or offset labels; 19 with `tracking-tight`)
  is now `MicroTitle`, and the three accordion card headers (character info,
  divine boons, progression) share `AccordionSectionHeader`. `MicroTitle`
  inherits the parent's line-height, so the existing vertical rhythm and
  visual etalons stay unchanged. The remaining 24/28 px controls (combat reset
  and long-rest, header inspiration steppers and house rules) and two
  `icon-md` touch overrides carry explicit reason comments; the resource
  delete button uses the core `icon-xs-touch`. No data, schema or behaviour
  changes.

## [1.28.0] - 2026-12-17

### Changed

- Multiclassing is available at any level and with any ability scores: only
  read-only (share) view disables the toggle, and turning it on no longer
  chooses a class for the character.
- The multiclass class picker shows each class's PHB ability prerequisites in
  the option (`Strength 13 and Charisma 13`, `Strength 13 or Dexterity 13`, …)
  instead of a bare `13+`; classes with unmet prerequisites stay disabled.
- Add Class creates an empty branch with a `Select a class` placeholder and
  level 1; the class is never preselected. A saved branch may have `class: ''`
  while the user has not picked a class yet.

### Fixed

- Turning multiclassing on and saving before choosing a class no longer fails
  with `400 invalid_invariant`: `isMulticlass` with an empty class list is a
  valid state. The level-budget, duplicate-class and flag-off checks are
  unchanged, and a paused multiclass (all branches disabled by XP) stays valid.

## [1.27.0] - 2026-12-14

### Changed

- Plugin SDK 2.0: one edit mode and autosaving sections replace the nine per-block Edit/Save buttons; the five sheet areas are saved through one aggregate `useSectionSave` callback, and the companion uses the same draft contract.
- View-mode controls follow the UI kit: full-width Add rows use the `dense` variant (44 px on phones, 32 px above) and icon-only Add buttons use `icon-sm`/`icon-md`; ad-hoc `h-7`/`h-8` overrides are gone from attunement, combat, inventory, narrative, progression, spells and stats. No data or schema changes.
- Sheet baseline is schema 4 (`migrations: []`): migrations 1→2 and 2→3, legacy-import and the `gameSystem` / `edition` fields are removed; old sheets are converted by `data:upgrade`; export is 5.0 without legacy fields.

### Fixed

- The inventory Add row now sits outside the item list, so view mode never renders a non-list element inside `<ul>` (axe `list`).

### Removed

- `legacy.test.ts`; `schema-v3.test.ts` replaced by `schema-v4.test.ts`.

## [1.26.0] - 2026-12-14

### Changed

- The nine local edit/save buttons and the ref-based save list were replaced by the host section SDK (Plugin SDK 1.10): the button is the shared `EditSaveBar` (same ghost variant and icon size), drafts use `useSectionDraft` or `useSheetSave`, and `SheetHandle.saveAll` walks one registry. Behaviour and layout are unchanged.

## [1.25.2] - 2026-12-13

### Fixed

- Create form: Spell Attack Bonus and Spell Save DC are now computed from the
  chosen spellcasting ability, level and ability scores and shown read-only
  (INT 16, level 5 → +6 / 14). Before, the fields accepted input that the
  server silently replaced by the same formula on create.
- Editor fields clamp to schema limits instead of poisoning the whole save:
  ability scores 1–30, manual save/skill modifiers ±100, money 0–1e9, armor
  class 0–100, initiative ±100, speed 0–1000, hit points within the pool,
  spell save DC 0–100. A value such as 31 in Strength or −1 gold no longer
  rejects the rest of the same Save with a generic error.
- Combat fields stop fighting the user: a negative attack bonus (−3) can be
  typed and is kept, clearing Armor Class stores 0 instead of silently writing
  10, and the speed suffix follows the locale (`ft` / `фт`).
- The phone layout has a single spellcasting-entry editor again: the duplicate
  card in the spell list was removed, entries are edited in Combat like on
  desktop, so two editors can no longer overwrite each other.
- The sheet resyncs Statistics, Saves, Skills, Proficiencies and Progression
  from a fresh record when no editor is open, so a save after a change made in
  another tab/device no longer writes back the stale arrays (and the old
  level write-back effect was removed).
- Host "save all" (History, share link, leaving the page) now flushes open
  companion editors as well; before, companion sub-section refs were created
  but never called and the draft was lost on navigation.

## [1.25.1] - 2026-12-13

### Fixed

- Saving a companion's Combat Stats no longer fails with 400: the section kept
  the companion's `speed` as a parsed number while the schema stores a string
  ("5 ft, fly 60 ft"), so every such save was rejected and the companion's text
  was lost. The speed field now keeps a string when the stored value is a
  string, and the sheet shows the full text instead of `5ft`.
- Combat Stats edits are no longer reverted: the Save callback was missing
  `initiative` in its dependency list, so changing only the initiative bonus
  wrote the stale value. The section also stopped overwriting open drafts
  (HP, attacks, resources, spellcasting) whenever a sibling autosave
  re-rendered the parent.
- Spell list edits (renamed or added spells, prepared flags) survive the
  spell-slot +/- buttons; the section used to reseed its local list from props
  on every save of the same card and lost the draft. The spell-notes popover now
  saves on blur instead of writing only to local state, and the host's
  "save all" (history, share link, navigation) now flushes an open spell
  editor.
- The create form calculates the level from experience and the first-level Hit
  Points from Constitution: `watch` returns the raw string of a number input,
  so the helpers treated it as empty and the level box stuck at 1 while Max HP
  ignored the ability modifier.
- The multiclass toggle persists immediately when used outside edit mode,
  clears the class list on disable and adds a first eligible class on enable —
  otherwise the server invariant rejected the sheet and the toggle silently
  reverted.
- Multiclassing works end to end: adding a class, its level and the Save
  button keep the class list, and the derived hit dice show the split
  (e.g. `3d6+2d8+2d8`). Lowering experience now re-evaluates the branches in
  the same save instead of failing with `400`: overflow branches are paused
  (`isDisabled`) and re-enabled when the level comes back, so a paused
  multiclass at level 1 is a valid state. The toggle is disabled with a hint
  when the character is level 1 or no class matches the ability scores, and a
  click that would leave "multiclassing on with no class" no longer corrupts
  the sheet.
- Multiclass rule messages are translated (`dnd.multiclassNeedsLevel2`,
  `dnd.multiclassNoClassAvailable`).

- Character Info saves only the fields changed in that edit session, so saving
  the card no longer overwrites notes written in the Notes panel with a stale
  copy. Companion sub-sections and "show section" toggles now have unique DOM
  ids, and unchecking "Attacks" or "Hit Dice" actually hides those cards.

## [1.25.0] - 2026-12-13

### Changed

- The visit card declares health for the public screen: `partySummary.healthVitalId` marks the vital the TV draws the HP bar and token ring from (`hp`), so `showHp` works for the edition instead of the host looking for a hard-coded `hp` id (Plugin SDK 1.9).

## [1.24.0] - 2026-12-09

### Added

- Sheet schema v3: optional initiative bonus, prepared spells, attack bonus and
  damage type, treasure and symbol, allies and organizations, and the
  spellcasting class of each spellcasting entry.
- Server-side invariants: multiclass totals and expertise without proficiency
  are rejected with `invalid_invariant`; `derive` now recalculates the level
  from experience and the hit dice string from class and level.

### Changed

- Russian terms follow the RU Player's Handbook: Acolyte is «Прислужник»,
  Wisdom skills use «(Мдр)», bonds are «Привязанности», features are
  «Умения и черты», and the spellcasting section no longer shares the
  «Заклинания» label with the spell list.
- Epic boon descriptions are more precise and fully Russian: spell names are
  translated («Туманный шаг», «Огненные ладони», «Волна грома», «Уход в иной
  мир», «Рывок», «Отход», «Сл 15»), and the Combat Prowess wording restores the
  melee-weapon-attack restriction. Texts stay short mechanics, not DMG prose.
- The dictionary gate also checks every literal plugin key against both
  locales, the 26 boon name/description pairs, and the absence of English spell
  names in RU boon descriptions.
- The long rest action applies the PHB effects (hit points, half of the spent
  Hit Dice, spell slots, one exhaustion level, temporary hit points and death
  saves) instead of resetting every Hit Die.
- Ally notes stay separate from stat-block companions; more than three attuned
  items remain a UI warning.

## [1.23.0] - 2026-12-06

### Added

- Warm theme tokens for the sheet: the plugin now has its own warm palette in addition to light and dark.

## [1.22.0] - 2026-12-06

### Changed

- The companions and spell-list section headers are composed from the plugin's
  local kit (`src/games/dnd5e/kit/`) instead of two inline copies. Visual
  behaviour is unchanged; the header markup now has one owner.

## [1.21.0] - 2026-12-04

### Changed

- Icon-only controls use the host's named sizes (`icon-xs`…`icon`) instead of
  ad-hoc heights.
- The colour-gate markers are shorter and formatted; no behaviour change.

## [1.20.1] - 2026-12-04

### Changed

- Danger text and icons on the sheet use the shared
  `destructive-soft-foreground` token: readable in dark (8.87:1) and
  consistent with the core UI.
- Death saves, exhaustion and the companion edit button use semantic tokens
  instead of raw green/red/amber. Exhaustion keeps four levels (ok, mild,
  serious, critical) in the plugin stylesheet; the companion edit button is
  the primary action again.

## [1.20.0] - 2026-12-01

### Changed

- The tab icon now sits on the product frame: the d20 is drawn on a
  character sheet instead of a bare tile, so the tab and the header read as
  part of one family. The tile colour is unchanged.

## [1.19.0] - 2026-11-30

### Changed

- The character-info section honours the host's `shareAccess` value: on a
  read-only share link that disallows notes or backstory, the matching
  accordion item is not rendered (the data is already removed server-side).

## [1.18.0] - 2026-11-29

### Changed

- The tab icon is no longer a UI slot: the plugin ships an SVG master at
  `assets/favicon.svg` and the host renders the raster during the build, so
  `GameUiSlots.favicon` is gone from `ui.ts`. The header on a sheet shows the
  same mark.

## [1.17.0] - 2026-11-28

### Changed

- The sheet's layout bands are container queries on the app shell instead of
  media queries, so «UI scale» no longer leaves the desktop grid in a narrower
  box: at 150% the sheet reflows to the tablet band. Dense labels use the shared
  `text-8px`…`text-15px` theme tokens, so «Font size» reaches them.

## [1.16.0] - 2026-11-27

### Changed

- The sheet reads `isCompactView` (one-column layout) and `isPhoneView` (phone
  presentation) separately. A tablet or desktop compact sheet keeps every
  section, normal type and normal tables; the phone layout requires a real
  phone width.

## [1.15.0] - 2026-11-26

### Fixed

- Four epic boon descriptions (Fortitude, Irresistible Offense, Skill
  Proficiency, Truesight) still carried rulebook wording; they are now short
  mechanical statements like the other boons.

## [1.14.0] - 2026-11-26

### Changed

- Epic boon descriptions (22) are short mechanical statements instead of book
  wording; names and keys are unchanged.

## [1.13.0] - 2026-11-25

### Changed

- Internal: version bump for the shared conditions and hide-notes changes;
  the sheet itself is unchanged.

## [1.12.0] - 2026-11-25

### Changed

- Alignment wraps to two lines instead of being cut.

## [1.11.0] - 2026-11-24

### Added

- The sheet schema accepts the additive `noteTabs` field (up to 10), and the
  notes sheet, JSON/Excel export and history cover it.

## [1.10.0] - 2026-11-23

### Added

- `plugin.json#shortCode` is `dnd5e`, the required edition code used by the
  generated registry.

## [1.9.0] - 2026-11-22

### Changed

- The sheet schema adopts the shared field limits: level is 1–20, abilities are
  1–30, and names, notes, arrays, money, experience, wounds, quantities and
  weights are bounded like the other editions.

## [1.8.0] - 2026-11-22

### Added

- A dictionary guard: every `dnd.*`/`dnd5e.*` key must be used somewhere in the
  code (literals, template prefixes, the `…Desc` family by rule). Nine unused
  keys were removed, including `dnd.neutralGood`, whose Russian value carried a
  typo.

## [1.7.0] - 2026-11-22

### Fixed

- The sheet exposes the expected section anchors, so compact navigation and
  guest links land on the section. The page scrolls to it after the layout
  settles and warns in development when an id does not resolve.
- “Add Companion” no longer covers the “Companions” heading and stays on its
  own line when the width is short; the inspiration pill is a labelled group.

## [1.6.0] - 2026-11-21

### Added

- Forum as the sheet typeface: two `woff2` subsets and the `OFL.txt` licence in
  `assets/`, declared with a Cyrillic `unicode-range` in the sheet CSS module
  and opted in through `ui.theme.font`.

## [1.5.0] - 2026-11-20

### Changed

- A deep carmine sheet palette with pink frames and a matching focus ring
  through `plugin.json#ui.theme`; the rest of the site keeps the host palette.
- The sheet layout lives in its own CSS module inside the plugin instead of
  `globals.css`.

## [1.4.0] - 2026-11-20

### Changed

- The inventory model moved into the plugin; the 5e shape is unchanged.

## [1.3.0] - 2026-11-19

### Fixed

- The experience label comes from the D&D dictionary instead of the host or
  another edition, and leftover edition-split rudiments were removed.

## [1.2.0] - 2026-11-18

### Added

- A declared migration chain 1→2 (`from`/`to`/`entry`), with chain validation
  and applied-step reporting.
- Server-side derived values: creating or updating a sheet runs the plugin's
  `derive` hook before the diff and the write, so level, proficiency bonus,
  saving throws, skills and spellcasting values can no longer contradict each
  other in the stored file.
- Negative conformance tests: the schema rejects a level outside 1–20 or an
  ability outside 1–30 and an empty sheet name in a request.

## [1.1.0] - 2026-11-18

### Added

- The plugin ships its own dictionary files and favicon; the sheet itself is
  unchanged.

## [1.0.0] - 2026-11-17

### Added

- First versioned 5e plugin after the Plugin SDK 1.2 migration: manifest
  version 2 and the edition code used by the generated game family.