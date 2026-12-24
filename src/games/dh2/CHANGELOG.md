# Changelog — Dark Heresy 2nd Edition

Player-facing, operator-facing and plugin-contract changes to the `dh2` game
plugin. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0) and
[Semantic Versioning](https://semver.org/); the released version is
`plugin.json#version`, independent of the app version in the
[root changelog](../../../CHANGELOG.md). A sheet `schemaVersion` changes only
when the stored character format changes; the version is the minimum readable
baseline, and old sheets are converted by the host's `data:upgrade`.

## [1.43.0] - 2026-12-25

### Changed

- **Notes use the shared `NoteButton`.** Every note trigger on the sheet now
  renders `NoteButton` (`src/components/ui/note-button.tsx`): a ghost icon
  without a background, muted when empty and the game's primary colour when a
  note is written. Characteristics, the compact strip and compact resource
  cells use the 16 px compact density (Influence in the compact strip keeps
  `touch={false}`), while rows, lists and `MetricBox` use the 24/40 row
  density. Aria labels, popover contents, placeholders and hide-notes
  behaviour are unchanged; the now-unused local `TinyIcon` is removed from the
  kit.
- **Add buttons follow `AddButton`.** Every add action — skills, talents,
  critical conditions, weapons, inventory, custom resources, XP and elite
  advances, house rules and the XP award dialog — uses `AddButton`
  (`src/components/ui/add-button.tsx`) with an explicit `editing` mode:
  outline in view, primary in edit; modal Add buttons are primary. Sizes,
  classes, aria labels and test ids are kept, and «Spend XP» remains a minus
  action. No sheet data, schema, API or plugin-contract changes.
- **Counters use the shared core `Stepper`.** Wounds, Fate Points, Fatigue,
  Insanity, Corruption, Influence and custom resources render the shared
  `Stepper`/`StepButton` (`src/components/ui/stepper.tsx`): a 24×24 visible
  square with a 16 px icon, outer hit area 24×24 on desktop and 40×40 on a
  phone, instead of 40×40 outline squares and the local `PointsStepper` copy.
  Influence stays vertical in the compact phone strip and horizontal in the
  characteristics card; aria labels and test ids are kept, edit-mode inputs
  stay, and read-only keeps the disabled controls for the shared guard.
  No sheet data, schema, API, export or plugin-contract changes.

## [1.42.0] - 2026-12-24

### Changed

- The carry summary, weight parser, skill-name splitter, point clamps and
  inventory item schema now live in this plugin instead of `src/games/shared`.
  No sheet data, API, schema, export or visual behaviour changes.
- The `SB`/`TB` abbreviations in the carry popover come from this plugin's
  dictionary (`carrySb`/`carryTb`) instead of a hardcoded constant; both locales
  keep the book abbreviations.

## [1.41.0] - 2026-12-23

### Changed

- **«How it works» speaks for its own edition (D100).** The popover now names
  only this edition's rounding rule; DH1 is not mentioned. The weight
  composition moved into the popover and the bottom hint is gone.
  «Modifiers» is described as a manual note that does not affect calculations.
  `carryHint` is removed; `carryHowWeight` and `carryNotesHint` are added.
  No data, schema or API changes.

## [1.40.0] - 2026-12-23

### Added

- **Carry zone load bar and breakdown (D99).** The «Load» block has a
  segmented bar for armour, equipped weapons and inventory relative to Carry,
  with a legend, Free/Overload line, marker and hatch. Armour, weapons and
  inventory weights come from `carriedWeightBreakdown` in `carry.ts`.
  `ⓘ How it works` explains the SB/TB table, the formula, overload and this
  edition's rounding rule. The hint now states the real weight composition.
  No data, schema or API changes.

## [1.39.0] - 2026-12-23

### Fixed

- **Weapon add buttons under their section headings (D98).** The Add melee and
  Add ranged weapon buttons now render beneath the Melee Weapons / Ranged
  Weapons headings instead of above them. No data, schema or API changes.

## [1.38.0] - 2026-12-23

### Changed

- Game-specific UI strings moved out of the core dictionary into the plugin
  (`dh2.*`): characteristic and stat abbreviations, wounds/fate, creation
  review, sample badge and armor types. Labels are aligned with the new core
  contract; no sheet data, schema or Plugin SDK change.
- "Information" on tablets: field values no longer break mid-word, and the
  card uses two columns on a narrow layout and three on a wide one.

## [1.37.0] - 2026-12-22

### Changed

- The skills and talents editor on phones is now laid out as cards: the skill
  name takes the full row, the characteristic select and the labelled training
  checkboxes sit underneath, so long names are not clipped, the select does not
  collapse to one or two characters and the checkbox no longer covers it. The
  row select is 80 px wide and matches the add-row select, whose width is no
  longer squeezed by the row; `Per`/`Perception` and «Вос»/«Восприятие» are
  readable in EN and RU. The RU column header abbreviates "Skilled" to «Ум.»
  (the full word stays in `title`/`aria-label`), leaving at least 8 px before
  the bonus. No data, schema or rules changes.
- Armor hit-location headings wrap to a second line with the full name in
  `title` instead of truncating («Правая рука», «Right leg»); the bulk-editor
  vitals headings now name the edition ("Dark Heresy Vitals · 2nd Edition") so
  the two editions are distinguishable. No data or schema changes.

### Fixed

- Phone touch targets: resource and characteristic counters, notes toggles, row
  deletion, select and input controls, and training checkboxes now have at
  least a 40×40 px hit area on `<md`; the Influence notes icon keeps a 32×32
  hit area and the compact upgrade dots stay 24×24 with a documented reason.
  Layouts were checked across every section in view and edit mode.
- The talents visual frame now scrolls to `#talents-section`, so it no longer
  duplicates the skills frame.


## [1.36.1] - 2026-12-20

### Changed

- Creation and catalog hints no longer cite rulebook table numbers:
  `dh2.divinationHint` asks to roll 1d100 and pick the matching row from the
  list, and the Malignancies effects (`dh2.catalog.divination.d100-01.effect`,
  `d100-50.effect`) refer to the table by name without a number. No mechanics,
  data or schemas changed.
- Page and table citations were removed from the remaining hints, effects and
  comments in the create, requisition and info files (LEGAL-4); the plugin
  README carries the local trademark disclaimer.

### Fixed

- The armor-by-hit-location block translates the canonical `Flak` value with
  the plugin's `dh2.armorType*` keys and normalizes the legacy `Flack` value
  from saved sheets, so a Russian sheet shows «Флак» instead of the raw `Flak`.
  The normalization lives in `armor-types.ts` and is shared with the equipment
  section, which keeps the select in sync with the stored value.
- The sheet's section triggers keep a visible `focus-visible` ring.
- Icon-only buttons and form fields across the sheet have accessible names;
  `PhoneSectionToggle` is a real button on phones.
- In guest shares and party read-only views, the Backstory button, the XP log
  button and the Skills/Equipment collapse toggles stay usable while editing
  controls remain blocked.

## [1.36.0] - 2026-12-20

### Changed

- The sheet has its own density scale: `SHEET_HEIGHTS` in `kit/tokens.ts`
  (`tiny 16`, `micro 20`, `compact 24`, `base 28`, `control 32`) and kit
  primitives `MicroButton` (20 px) and `TinyIcon` (16 px) composed from the
  core `Button`. Counter and influence steppers, notes toggles and resource
  deletion use the kit instead of one-off `h-5`/`h-4` classes; the phone delete
  control keeps its `icon-xs-touch` size. No data, schema or behaviour changes.

- The inventory armor block on phones uses the kit `PhoneSectionToggle`;
  requisition and aptitudes share the local `PanelTrigger` (same geometry, with
  the title and chevron sizes set per place). Phone row actions take the core
  `icon-sm-touch`/`icon-xs-touch` sizes instead of `max-md:h-10` overrides; the
  header house-rules control stays at 28 px with a documented reason. No data,
  schema or behaviour changes.

## [1.35.0] - 2026-12-17

### Changed

- Sheet rows — skills, talents, weapons, inventory, custom resources and
  conditions — can be reordered only in edit mode: the grip handles and weapon
  group drop zones are hidden in the normal view, and the conditions list has
  no drag wrapper outside edit mode, so a stray touch on a phone no longer
  rearranges the sheet. Empty weapon groups in the normal view show a neutral
  «No weapons.» / «Нет оружия.» note (`dh2.noWeapons`) instead of a dashed drop
  zone, and the inventory item header no longer reserves a column for the
  absent handle. Edit-mode layout is unchanged.

## [1.34.0] - 2026-12-14

### Changed

- Plugin SDK 2.0: unified edit mode and autosaving drafts in every section; the shared characteristics draft (`characteristics-draft.ts`) feeds the section and the built-in cards through the aggregate save.
- View-mode controls follow the UI kit: custom-resource Add buttons use the `sm` and `icon-md`/`icon-sm` variants instead of ad-hoc heights, the inputs drop their fixed `h-8` overrides, and the new critical-condition fields are 40 px with 16 px text on phones. No data or schema changes.
- Sheet baseline is schema 9 (`migrations: []`): the migration chain, legacy-import and the `gameSystem` / `edition` fields are removed; old sheets are converted by `data:upgrade`. DH1-to-2e divination conversion is removed (values are not carried over); export is 5.0 without legacy fields.

### Removed

- Legacy and migration tests and fixtures (`legacy.test.ts`, `migration-v6/v7/v8.test.ts`, `dh2-legacy-v2.json`).

## [1.33.0] - 2026-12-14

### Changed

- Section edit/save and `saveAll` now use the host section SDK (Plugin SDK 1.10): sections register their saves in one registry instead of exposing `saveAll` refs, and the edit/save button is the shared `EditSaveBar` (the edition helper stays as a thin wrapper). Markup, `data-testid` names and behaviour are unchanged.

## [1.32.0] - 2026-12-13

### Changed

- The visit card declares health for the public screen: `partySummary.healthVitalId` marks the vital the TV draws the HP bar and token ring from (`wounds`), so `showHp` works for the edition instead of the host looking for a hard-coded `hp` id (Plugin SDK 1.9).
- Party visit cards show «Усталость» (fatigue current) instead of Insanity as the third vital, after wounds and fate; critical wounds remain, and the duplicate fatigue condition badge is gone.
- The visit card subtitle is built from translatable facts (`partySummary.subtitleParts`): the background and role use the edition dictionary, and an unknown value is shown as stored. Critical wounds show up to four entries plus a “+N” overflow badge whose `title` lists every hidden name.

## [1.31.0] - 2026-12-08

### Fixed

- Psychic block follows the rules again: psykers only — the raise button and
  the price hint appear only for a character with the Psyker elite advance,
  the first purchasable step is 1→2 (400 XP, not the phantom rating 1 for
  200 XP), and the rating is capped at 10 (`psy.ts`,
  `sections/info-progression-section.tsx`). Without the advance the block is
  replaced by a note explaining how to become a psyker; sheets that already
  have psy data keep the block as a memo.
- The Psyker elite advance now sets psy rating 1 when purchased, and the
  Mystic role takes that advance for free (`elite.ts`), so the Psychic block
  and the elite advance no longer disagree.

### Fixed

- Elite advance memos are complete and no longer come from the generated
  catalog: the Untouchable list gains the missing "no benefit from positive
  psychic effects" bullet, its first bullet speaks of the Psyker elite advance
  rather than the trait, the Sister of Battle memo mentions the granted
  equipment, and the Astropath memo keeps the permanent sight loss
  (`elite.ts`, `i18n/{en,ru}.json`). The remove hint now says that the XP is
  returned, and the Psyker memo explains that the sheet applies psy rating 1
  itself.

### Changed

- The palette declares `ring` in the light and dark sets (the same terracotta
  as `primary`, as the warm set already did). Focus rings on the sheet, its
  dialogs and its slide-out panels now follow the edition colour instead of the
  host blue.
- The RU Peer talent is «Связи» (the book's term), so the talent list and the
  elite memos agree; EN keeps `Peer`.
- Divination effects are written in original mechanical wording in both locales:
  the numbers and conditions are unchanged, while book phrasing, flavour and
  page references are gone (`src/games/dh2/i18n/{en,ru}.json`). The test that
  pinned the old verbatim text now checks the new wording.

### Added

- The XP journal separates income from spending: an award row gets the soft
  success tint and a `+` amount, a purchase gets the soft destructive tint
  and a `−` amount. The journal adapter decides by `kind` and the sign of
  `cost`.
- Conditions can be reordered by dragging the handle in the normal view, not
  only in the block's edit mode; the order is saved to the sheet at once, and
  a guest share keeps the read-only list without handles.
- Collapsed sheet blocks are remembered per browser: the skills and talents
  sections, equipment and inventory, the info sub-blocks (personal, creation,
  conditions), aptitudes, requisition and the desktop panel collapse. The
  state lives in `localStorage` (`sheet-collapse:v1:<block>`), so the sheet
  JSON and the export are unchanged.

## [1.30.0] - 2026-12-06

### Added

- Warm theme tokens for the sheet: the plugin now has its own warm palette in addition to light and dark.

## [1.29.0] - 2026-12-06

### Changed

- Collapsible section headers, the talent row expander and the equipment
  icon toggles are composed from the plugin's local kit
  (`src/games/dh2/kit/`), with the same component names and props as DH1.
  Hover and chevron behaviour is identical across sections; no user-facing
  behaviour or data changes.

## [1.28.0] - 2026-12-04

### Added

- The sheet rejects a second row with the same skill name (`400
  invalid_invariant` on save). A legacy sheet that already contains duplicates
  still opens and accepts unrelated edits; only a new duplicate is rejected.
  This uses the host `validate` hook (Plugin SDK 1.5).

### Changed

- Danger text and icons on the sheet use the shared
  `destructive-soft-foreground` token: readable in dark (8.87:1) and
  consistent with the core UI.
- Icon-only controls use the host's named sizes (`icon-xs`…`icon`) instead of
  ad-hoc heights.

## [1.27.0] - 2026-12-01

### Added

- The experience journal sorts entries by date (newest first by default) and
  lets the player edit the description of manual purchases and awards.
- Weapons and armour carry `weight`; the carried weight now includes worn
  armour and equipped weapons. The fields are additive: older sheets open
  without a migration.
- The Requisition block collapses and shows the search time from the DH1
  Table 5-5 by population (under 1,000 / 10,000 / 100,000 / 100,000+), with
  the dice and the quality multiplier. Very Rare and rarer steps extend the
  table and are marked as a GM call.
- The «Personal data», «Creation» and «Conditions» blocks of «Information»
  can be collapsed; the edit action stays in the header.
- Conditions can be reordered with the grip handle in the editing list; the
  order is saved with the sheet.
- The Aptitudes card collapses: the collapsed header lists the aptitudes and
  wraps them onto new lines instead of truncating with an ellipsis; the open
  card shows them as chips.

### Changed

- **Breaking (schema 8):** `skills[].type` is removed. The second edition has
  no basic/advanced split, so the sheet shows one «Skills» list, rows can be
  dragged across the whole list, and Excel no longer prints the type column.
- Weapon and armour weight use the same numeric control and «Вес, кг»
  label/placeholder as the inventory, instead of a free-text field.
- The armour block on desktop is a card grid (1–3 columns) instead of a
  seven-column table, so it no longer scrolls horizontally.
- Armour quality in DH2 is the same four-step list as Requisition
  (Poor/Common/Good/Best); legacy `Cheap`/`Master-Crafted` are normalized to
  Poor/Best.
- Requisition search time depends only on availability and population: the
  DH2 book has no quality/time rule, so quality stays in the target test. The
  population hint explains why a larger population means a longer search, and
  the redundant «Influence bonus · At creation» line is removed.

### Removed

- The «Acquisitions at creation» counter is gone from the creation form. It
  was only a form self-check and was never written to the sheet; the creation
  limit remains a hint in the Requisition block.

### Fixed

- A short parenthesis in a skill name that is not a known characteristic
  (`Язык (Тзынч)`) no longer disappears: the display and Excel keep it in the
  name, and opening the editor no longer strips it from the saved row.
- Wounds, Fate and Fatigue have separate edit buttons and drafts, and
  Insanity/Corruption have their own edit mode with a direct total input
  instead of a read-only stepper.
- The talent description chevron now rotates when the card is opened: the
  rotation selector was on the icon itself instead of the trigger state.
- On the phone, armour AP/type values are centred like on desktop.
- The phone vitals block follows the desktop order: Wounds/Fate in one row,
  Fatigue full width, Critical conditions under it, Insanity/Corruption in
  one row. Critical conditions were missing on the phone.
- The skill name column now absorbs the table width, and the delete column is
  fixed; the empty strip on the right in edit mode is gone.
- Skills are one sortable list again: the two visual tables created two
  independent drag contexts, so a row could not be moved from one half to the
  other. One table keeps the order and drag across all rows.
- The condition editor uses a six-column grid so the name and effect get the
  width, the remove button sits in the card header, and the card no longer
  leaves a mostly empty row.
- A single skills column no longer reserves the second half of the grid.

## [1.26.0] - 2026-12-01

### Changed

- The tab icon now sits on the product frame: the edition numeral is drawn
  on a character sheet instead of an octagon, so the tab and the header read
  as part of one family. The tile colour is unchanged.

## [1.25.0] - 2026-11-30

### Changed

- The information section hides the backstory button when the host reports
  that the active share link does not allow backstory.

## [1.24.0] - 2026-11-29

### Changed

- Influence no longer has advance ticks. In the 2nd edition it is not bought
  with experience: it changes through play and GM decisions, so the sheet
  edits it with a `−/+` stepper like Insanity and Corruption (edit mode still
  accepts a typed value; on the phone the stepper is vertical so it fits the
  narrow cell). **Breaking (schema 7):** the `+5` from each old
  Influence tick is folded into `stats.influence` and the flags are cleared;
  the total on the sheet stays the same.

### Fixed

- The last skill-training checkbox no longer sticks to the table border: the
  checkbox cells keep symmetric padding instead of losing their right inset,
  so the ticks sit under their headers and the last one has breathing room on
  desktop and phone.
- Empty skill-training ticks no longer sit 1 px lower than checked ones: the
  checkboxes are vertically centred in the row, so the last tick lines up with
  the rest regardless of its state.
- A talent note saved from the reading view no longer disappears when the
  Talents block is opened for editing: the edit draft is rebuilt from the
  sheet on entry, so Save no longer writes the snapshot captured at mount.

## [1.23.0] - 2026-11-29

### Changed

- Russian load labels are shorter and clearer: «Общий вес» and «Ноша»
  instead of «Общий переносимый вес» (wrapped to three lines) and «Перенос».
- The characteristics column has a fixed width on desktop (256 px) instead of
  being content-sized, so the stat cells no longer change width with the
  language.
- The movement block is a 2×2 grid in every language: English used four
  columns and wrapped the labels onto two lines.
- Russian movement labels use the short 1st-edition wording («Половинное»,
  «Полное»); the 2e wording wrapped and looked cramped in the 2×2 grid.

## [1.22.0] - 2026-11-29

### Added

- Custom resources are reordered with the same grip handle as inventory and
  weapons; the order is saved with the sheet.

### Changed

- Movement is derived from the effective Agility (base + 5 per advance) on every
  save and at export, so the sheet, JSON and Excel agree after characteristic
  advances. The AgB 0 row shows ½/1/2/3; the three copies of the formula are
  replaced by one helper.
- Carrying capacity is computed from the SB+TB table (DH2 Table 7-26) and the
  carried weight comes from inventory; DH2 gains the optional carry fields.
- The equipment section shows the carry limits and inventory weight; only the
  modifiers note is editable.
- Movement labels follow the books: Half/Full/Charge/Run; «Рывок» is now
  reserved for the Sprint talent, not the Charge rate.

### Fixed

- A weapon can be dragged into an empty equipped or «Not equipped» group: the
  empty group is now a dashed drop zone, so changing the equipped flag no
  longer needs another weapon in the target group. Melee and ranged share the
  fix.

## [1.21.0] - 2026-11-28

### Changed

- Character creation no longer asks for “XP spent”: a new sheet starts at 0 and
  the field remains on the sheet, in the API and in imported sheets.
- The sheet's layout bands are container queries on the app shell instead of
  media queries, so «UI scale» no longer leaves the desktop grid in a narrower
  box: at 150% the sheet reflows to the tablet band. Dense labels use the shared
  `text-8px`…`text-15px` theme tokens, so «Font size» reaches them.

### Fixed

- Deleting an experience entry no longer pushes `experience` or `totalExpSpent`
  below zero after a manual edit. The sheet used to send a negative number and
  the API rejected the save with `invalid_payload`.

## [1.20.0] - 2026-11-27

### Changed

- The sheet reads `isCompactView` (one-column layout) and `isPhoneView` (phone
  presentation) separately. A tablet or desktop compact sheet keeps every
  section, normal type and normal tables; the phone layout requires a real
  phone width.
- The experience block is called «Опыт»/«Experience», and its three actions
  are icon buttons with tooltips, so they stay on one row in a narrow panel.
  English labels use XP consistently.
- Skill training checkboxes («Умелый», +10, +20, +30) save without edit mode;
  unchecking a level clears it together with every higher level.

## [1.19.0] - 2026-11-26

### Changed

- Home world and background bonuses (15 + 14) are written as short mechanical
  statements instead of book wording; ids, numbers and prerequisites are
  unchanged.

## [1.18.0] - 2026-11-25

### Changed

- Divination and role texts are replaced with invented examples. The sheet
  shows the frozen `divinationText`/`divinationEffectText` (both locales) when
  the frozen-text backfill filled them, otherwise the example with a “Sample”
  badge.
- Divination is edited as text in the sheet; the row picker stays for creation
  and import review and resets the frozen text when the row changes.
- Divination options show the d100 range (`02–03 · …`).
- Startup logs a warning when a sheet from before the frozen text still has a
  divination id without `divinationText`.

## [1.17.0] - 2026-11-25

### Added

- `divinationText` and `divinationEffectText`: optional localized (`en`/`ru`)
  copies of the phrase and effect shown in the sheet. A sheet that has them
  renders them instead of the dictionary text.

### Changed

- Sheet `schemaVersion` is now `6`. The new migration step is a no-op; older
  sheets stay valid and are migrated on first open. The bump keeps an older
  build that does not know the fields from stripping them on save.
- Portable JSON export carries the frozen text next to the divination id.

## [1.16.0] - 2026-11-25

### Added

- `Skill.characteristic` (a code from `stats`) replaces the `(Инт)` suffix in
  the name. The skill table gained a “Хар.” column, notes became an icon next
  to the name, the Excel export carries the characteristic and history shows
  its code. An old suffix is parsed for display only and moved into the field
  by the next edit.
- Weapons reorder by dragging: melee and ranged are one visible list, dropping
  onto the other group moves the weapon and flips “Equipped”, and the array
  stays grouped.

## [1.15.0] - 2026-11-25

### Changed

- The armour type reads `Flak`, and a legacy `Flack` value is translated.

## [1.14.0] - 2026-11-24

### Added

- Ranged weapons carry armour penetration in the type, schema, cards, Excel
  export and demo.

### Changed

- Wounds accept negative values down to `-max`.

## [1.13.0] - 2026-11-23

### Added

- `plugin.json#shortCode` is `dh2e`, the required edition code used by the
  generated registry.

## [1.12.0] - 2026-11-22

### Changed

- The data pack is decoupled from a local checkout: `generate.mjs` reads only
  `DCS_CONTENT_DIR` (default `./content/dh2`), the freshness test skips
  without it, and the regenerated `dh2e-*` files no longer mention a
  workspace.

## [1.11.0] - 2026-11-22

### Changed

- The sheet schema adopts the shared field limits for ids, names, notes,
  arrays, money, experience, wounds, quantities and weights.

## [1.10.0] - 2026-11-22

### Fixed

- On the phone the hit-location block is its own full-width card in the
  Information column instead of being squeezed inside the Info card, where its
  heading dropped to 9 px and wrapped. The compact-navigation anchor still
  points at the column, so scrolling to “Info” includes the locations.

## [1.9.0] - 2026-11-22

### Fixed

- The sheet exposes the expected section anchors, so compact navigation and
  guest links land on the section. The page scrolls to it after the layout
  settles and warns in development when an id does not resolve.

## [1.8.0] - 2026-11-21

### Added

- Cormorant SC as the sheet typeface: two `woff2` subsets and the `OFL.txt`
  licence in `assets/`, declared with a Cyrillic `unicode-range` in the sheet
  CSS module and opted in through `ui.theme.font`.

### Changed

- Inventory totals multiply a row's weight by the row's quantity: the stored
  numbers are per unit. A row without a quantity reads as 1, so only rows
  already at 2 or more change their totals.
- The inventory edit fields are labelled “Qty / Weight, kg” instead of two bare
  numbers.

## [1.7.0] - 2026-11-20

### Added

- A terracotta on parchment palette for both modes: the sheet no longer uses
  the host indigo, while cards and the rest of the site stay as they were.

### Changed

- The sheet layout lives in its own CSS module inside the plugin instead of
  `globals.css`; the core keeps a gate that fails on game selectors in core
  CSS.
- Alike Dark Heresy mechanics (stat arithmetic, cumulative skill training, the
  import-review banner) are copies inside the edition instead of a shared
  layer. A parity test compares behaviour and skips when one edition is absent.
- The data-pack generator moved to `src/games/dh2/scripts/`, and the
  game-specific `dh2e:*` npm scripts are gone.

## [1.6.0] - 2026-11-20

### Added

- Inventory rows show quantity and weight, with totals under the columns, a
  “Lost” checkbox that greys the row out, a compact grid on mobile and numeric
  fields in edit mode. A sheet from an older version is not rewritten:
  quantity defaults to 1, and weight reads as “not set”.
- Hit locations and AP are visible on mobile: the armour scheme is its own
  section and, in compact view, is also rendered at the end of the “Info” card.

### Changed

- The armour scheme returns to the bottom of “Info” (no separate compact tab,
  the sidebar is back to six tabs); body-part labels wrap instead of being
  clipped.

### Fixed

- Toggling “Equipped” in read mode no longer rolls back when a neighbouring
  section saves: the equipment list is read from the current sheet and saved as
  one patch.

## [1.5.0] - 2026-11-19

### Changed

- Removed leftover edition-split code. The sheet format is unchanged.

## [1.4.0] - 2026-11-18

### Added

- A declared migration chain 1→5 (`from`/`to`/`entry` per step), with chain
  validation and applied-step reporting.
- Server-side derived characteristics and their consequences: creating or
  updating a sheet runs the plugin's `derive` hook before the diff and the
  write, so the stored file cannot contradict itself.
- Negative conformance tests: the schema rejects out-of-range characteristics,
  Influence and an empty sheet name in a request.

## [1.3.0] - 2026-11-18

### Changed

- Creation no longer highlights empty required choices in red — the form
  validation reports them on submit — and the starting-package hint lists the
  variants without the “Choose…” placeholder.

### Fixed

- Deleting an elite advance also removes its journal line and its cost from
  spent XP, so the two delete paths stay symmetric.

## [1.2.0] - 2026-11-17

### Added

- Gender is stored as a canonical code (`male`, `female`, `unspecified` or
  empty for “not chosen”) instead of a localized label. Old labels in RU/EN
  are migrated on read; an unrecognized value becomes `unspecified` and the
  original text is kept in the notes as a `[gender migration] …` line.
- Elite advances carry structured requirements (characteristic minimum,
  background, gender, another elite). The sheet shows the conflicts in red with
  the reason, while the purchase stays possible for GM exceptions.
- Aptitude choices are locked once made: the ones chosen at creation and the
  ones filled on the sheet are read-only and marked with a lock; the aptitude
  profile is rebuilt from them.

### Changed

- Sheet `schemaVersion` is now `5`.
- Creation shows the Adepta Sororitas background as a gender lock: the gender
  becomes Female and the select is disabled until the background changes.
- The Info “Backstory” button uses a book icon instead of an eye.
- Character history labels gender values from the dictionaries instead of
  showing raw codes; Excel exports show the localized label while portable JSON
  keeps the code.

### Fixed

- The gender no longer changes meaning when the sheet language changes, and
  rule checks (Sister of Battle) compare a code instead of a translated string.

## [1.1.0] - 2026-11-17

### Added

- Options from *Enemies Within*, *Enemies Without* and *Enemies Beyond*: 15
  home worlds, 13 backgrounds and 12 roles, with aptitudes, skills, talents and
  full EN/RU bonus texts.
- Elite advances: Sister of Battle (750 XP) and Astropath (300 XP).
- First versioned 2e plugin after the Plugin SDK 1.2 migration: manifest
  version 2 and the edition code used by the generated game family.
- The Info section no longer duplicates the Notes entry; Notes open from the
  header icon or the compact navigation.
- Insanity and Corruption cards show their values without −/+ steppers; edit
  stays in the card's edit button. Characteristic checkboxes use a filled
  state without an overflowing tick.
- History entries for structured conditions are labelled instead of showing
  raw `conditions.0.*` paths.

### Fixed

- Generated data drift is caught by `npm run verify` (`dh2e:check`), so
  supplements cannot silently diverge from the catalog.
- Characteristic checkbox ticks no longer look broken on mobile and desktop.