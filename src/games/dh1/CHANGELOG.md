# Changelog — Dark Heresy 1st Edition

Player-facing, operator-facing and plugin-contract changes to the `dh1` game
plugin. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0) and
[Semantic Versioning](https://semver.org/); the released version is
`plugin.json#version`, independent of the app version in the
[root changelog](../../../CHANGELOG.md). A sheet `schemaVersion` changes only
when the stored character format changes; the version is the minimum readable
baseline, and old sheets are converted by the host's `data:upgrade`.

## [1.45.0] - 2026-12-25

### Changed

- **Notes use the shared core `NoteButton`.** All note triggers in DH1 render
  `NoteButton` (`src/components/ui/note-button.tsx`): a ghost icon with a
  transparent background, `muted-foreground` when empty and `primary` when a
  note is written. Characteristic cards, the phone characteristic strip and
  compact custom-resource cells use `size="compact"` (16×16), while lists,
  rows and `MetricBox` use `size="row"` (24×24, 40×40 hit area on a phone).
  The `secondary` background, `text-primary` colour hacks and local
  `MicroButton`/`TinyIcon` note copies are gone and the now-unused local
  `TinyIcon` is removed from the kit; aria labels, popovers, notes
  visibility, `onBlur`/`onChange` and read-only guards are kept. The skills
  notes column widens to 40 px on a phone so the touch target fits the table.
- **Add buttons use the shared core `AddButton`.** Inline Add controls for
  weapons, inventory, skills, talents, custom resources, critical conditions,
  experience and the house-rules dialog render `AddButton`
  (`src/components/ui/add-button.tsx`): light `outline` in view and the game
  accent in edit, with `editing` set explicitly per branch. Sizes, labels,
  test ids and add behaviour are unchanged; the Spend XP minus button stays a
  regular outline button. Visual checks for both standards live in
  `tests/visual/ui-standard.visual.spec.ts`.
- **Counters use the shared core `Stepper`.** Wounds, Fate Points, Fatigue,
  Insanity, Corruption and custom resources render the shared
  `Stepper`/`StepButton` (`src/components/ui/stepper.tsx`): a 24×24 visible
  square with a 16 px icon, outer hit area 24×24 on desktop and 40×40 on a
  phone, instead of 40×40 outline squares and the local `PointsStepper` copy.
  Aria labels and test ids are kept; read-only views render the value only.
  No sheet data, schema, API, export or plugin-contract changes.

## [1.44.0] - 2026-12-24

### Changed

- The carry summary, weight parser, skill-name splitter, point clamps and
  inventory item schema now live in this plugin instead of `src/games/shared`.
  No sheet data, API, schema, export or visual behaviour changes.
- The `SB`/`TB` abbreviations in the carry popover come from this plugin's
  dictionary (`carrySb`/`carryTb`) instead of a hardcoded constant; both locales
  keep the book abbreviations.

## [1.43.0] - 2026-12-23

### Changed

- **«How it works» speaks for its own edition (D100).** The popover now names
  only this edition's rounding rule; DH2 is not mentioned. The weight
  composition moved into the popover and the bottom hint is gone.
  «Modifiers» is described as a manual note that does not affect calculations.
  `carryHint` is removed; `carryHowWeight` and `carryNotesHint` are added.
  No data, schema or API changes.

## [1.42.0] - 2026-12-23

### Added

- **Carry zone load bar and breakdown (D99).** The «Load» block has a
  segmented bar for armour, equipped weapons and inventory relative to Carry,
  with a legend, Free/Overload line, marker and hatch. Armour, weapons and
  inventory weights come from `carriedWeightBreakdown` in `carry.ts`.
  `ⓘ How it works` explains the SB/TB table, the formula, overload and this
  edition's rounding rule. The hint now states the real weight composition.
  No data, schema or API changes.

## [1.41.0] - 2026-12-23

### Fixed

- **Weapon add buttons under their section headings (D98).** The Add melee and
  Add ranged weapon buttons now render beneath the Melee Weapons / Ranged
  Weapons headings instead of above them. No data, schema or API changes.

## [1.40.0] - 2026-12-23

### Changed

- Game-specific UI strings moved out of the core dictionary into the plugin
  (`dh1.*`): characteristic and stat abbreviations, wounds/fate, creation
  review, sample badge and armor types. Labels are aligned with the new core
  contract; no sheet data, schema or Plugin SDK change.
- "Information" on tablets: field values no longer break mid-word, and the
  card uses two columns on a narrow layout and three on a wide one.

## [1.39.0] - 2026-12-22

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
  vitals headings now name the edition ("Dark Heresy Vitals · 1st Edition") so
  the two editions are distinguishable. No data or schema changes.

### Fixed

- Phone touch targets: wound/fate/insanity/corruption/Influence counters, notes
  toggles, row deletion, select and input controls, and training checkboxes now
  have at least a 40×40 px hit area on `<md`; the compact upgrade dots stay
  24×24 with a documented reason. Layouts were checked across every section in
  view and edit mode.
- The second equipment and inventory visual frames now cover the states their
  names promise: Ranged Weapons/Laspistol and the Items card (no duplicate
  baselines).


## [1.38.1] - 2026-12-20

### Added

- A second skill row with the same name is rejected on save (`400
  invalid_invariant`); legacy sheets that already contain duplicates still open
  and accept unrelated edits. This uses the host `validate` hook (Plugin SDK
  1.5).

### Changed

- Creation and catalog hints no longer cite the rulebook table number:
  `dh1.sanctioningHint` just says to roll 1d100 and mark the effect. No
  mechanics, data or schemas changed.
- Page and table citations were removed from the remaining hints, effects and
  comments in the create, requisition and info files (LEGAL-4); the plugin
  README carries the local trademark disclaimer.

### Fixed

- The armor-by-hit-location block translates the canonical `Flak` value with
  the plugin's `dh1.armorType*` keys and normalizes the legacy `Flack` value
  from saved sheets, so a Russian sheet shows «Флак» instead of the raw `Flak`.
  The normalization lives in `armor-types.ts` and is shared with the equipment
  section, which keeps the select in sync with the stored value.
- The sheet's section triggers keep a visible `focus-visible` ring.
- Icon-only buttons and form fields across the sheet have accessible names;
  `PhoneSectionToggle` is a real button on phones.
- In guest shares and party read-only views, the Backstory button, the XP log
  button and the Skills/Equipment collapse toggles stay usable while editing
  controls remain blocked.

## [1.38.0] - 2026-12-20

### Changed

- The sheet has its own density scale: `SHEET_HEIGHTS` in `kit/tokens.ts`
  (`tiny 16`, `micro 20`, `compact 24`, `base 28`, `control 32`) and kit
  primitives `MicroButton` (20 px) and `TinyIcon` (16 px) composed from the
  core `Button`. Counter steppers, notes toggles and resource deletion use the
  kit instead of one-off `h-5`/`h-4` classes; the phone delete control keeps
  its `icon-xs-touch` size. No data, schema or behaviour changes.

- The inventory armor block on phones uses the kit `PhoneSectionToggle`, and
  phone row actions take the core `icon-sm-touch`/`icon-xs-touch` sizes instead
  of `max-md:h-10` overrides (the same 40 px target, no visual change). The
  fork buttons in progression and the header house-rules control stay at
  24/28 px with a documented reason. No data, schema or behaviour changes.

## [1.37.0] - 2026-12-17

### Changed

- Sheet rows — skills, talents, inventory items, weapons, custom resources and
  conditions — can be reordered only in edit mode: the grip handles and weapon
  group drop zones are hidden in the normal view, so a stray touch on a phone
  no longer rearranges the sheet. Empty weapon groups in the normal view show a
  neutral «No weapons.» note instead of a dashed drop zone. The quest journal is
  a modal editor outside the sheet edit mode and keeps its drag handles in the
  normal view.

## [1.36.0] - 2026-12-14

### Changed

- The sheet uses Plugin SDK 2.0: one edit mode and autosaving section drafts (`useSectionDraft` / `useSectionSave`) replace the per-section Edit/Save buttons; characteristics, skills and talents, equipment, progression, house rules and the built-in cards follow the host contract. Sheet rules and markup outside the edit controls are unchanged.
- View-mode controls follow the UI kit: custom-resource Add buttons use the `sm` and `icon-md`/`icon-sm` variants instead of ad-hoc heights, the inputs drop their fixed `h-8` overrides, and the new critical-condition fields are 40 px with 16 px text on phones. No data or schema changes.
- Sheet baseline is schema 11 (`migrations: []`): the v6/v7/v10 migration chain, the legacy-import converter and the `gameSystem` / `edition` alias fields are gone; old sheets are converted by the host's `data:upgrade`. DH1 rank paths are stored only in `rankChoices` (`advancedPath` / `alternatePath` removed); export is format 5.0 and writes no legacy fields.

### Removed

- Legacy and migration tests and fixtures (`legacy.test.ts`, `migration-v6/v7/v10.test.ts`, `dh1-legacy-v2.json`).

## [1.35.0] - 2026-12-14

### Changed

- Section edit/save and `saveAll` now use the host section SDK (Plugin SDK 1.10): sections register their saves in one registry instead of exposing `saveAll` refs, and the edit/save button is the shared `EditSaveBar` (the edition helper stays as a thin wrapper). Markup, `data-testid` names and behaviour are unchanged.

## [1.34.0] - 2026-12-13

### Changed

- The visit card declares health for the public screen: `partySummary.healthVitalId` marks the vital the TV draws the HP bar and token ring from (`wounds`), so `showHp` works for the edition instead of the host looking for a hard-coded `hp` id (Plugin SDK 1.9).
- Party visit cards show «Усталость» (fatigue current) instead of Insanity as the third vital, after wounds and fate; critical wounds remain, and the duplicate fatigue condition badge is gone.
- The visit card subtitle is built from translatable facts (`partySummary.subtitleParts`): the home world and rank use the edition dictionary, and an unknown value is shown as stored. Critical wounds show up to four entries plus a “+N” overflow badge whose `title` lists every hidden name.

## [1.33.0] - 2026-12-08

### Fixed

- The Excel export no longer prints the six fields that migration v6 moved to
  the «Наследие» notes tab (`traits`, `eliteAdvances`, insanity degree/trauma
  modifier, corruption degree/test); JSON already skipped them. The workspace
  field inventory now marks them `missing`.

### Changed

- The RU label «Элитные наборы» is now «Элитные улучшения» (sheet, history,
  Excel, new «Наследие» notes); old notes are not rewritten.

### Added

- Creation hint for Sanctioning Side Effects (Table 1-5, 1d100) for the
  Imperial Psyker career, with a short mechanical list of the thirteen effects.
- Edit-mode hint under `psy.testedAgainst`: the paper sheet has nine
  characteristic cells, so the single free-text line should list the used ones.
- The XP journal separates income from spending: an award row gets the soft
  success tint and a `+` amount, a purchase or a penalty gets the soft
  destructive tint and a `−` amount. The journal adapter decides by `kind`
  and the sign of `cost`.
- Conditions can be reordered by dragging the handle in the normal view, not
  only in the block's edit mode; the order is saved to the sheet at once, and
  a guest share keeps the read-only list without handles.
- Collapsed sheet blocks are remembered per browser: the skills and talents
  sections, equipment and inventory, the info sub-blocks (personal, creation,
  conditions) and the desktop panel collapse. The state lives in
  `localStorage` (`sheet-collapse:v1:<block>`), so the sheet JSON and the
  export are unchanged.

## [1.32.0] - 2026-12-06

### Added

- Warm theme tokens for the sheet: the plugin now has its own warm palette in addition to light and dark.

## [1.31.0] - 2026-12-06

### Changed

- Collapsible headers, list rows and icon toggles in the information,
  skills/talents and equipment sections are composed from the plugin's local
  kit (`src/games/dh1/kit/`). Hover and chevron behaviour is now identical
  across the three sections; no user-facing behaviour or data changes.

## [1.30.0] - 2026-12-04

### Added

- The sheet participates in the host's cross-window sync and restores unsaved
  edits after a reload.

### Changed

- Danger text and icons on the sheet use the shared
  `destructive-soft-foreground` token: readable in dark (8.87:1) and
  consistent with the core UI.
- Icon-only controls use the host's named sizes (`icon-xs`…`icon`) instead of
  ad-hoc heights.

## [1.29.0] - 2026-12-04

### Changed

- The «Requires GM approval» mark on a career node uses the shared `text-10px`
  theme token instead of a hardcoded `10px`, so «Font size» reaches it like the
  other dense labels.

## [1.28.0] - 2026-12-01

### Added

- The experience journal sorts entries by date (newest first by default) and
  lets the player edit the description of manual purchases and awards.
- Weapons and armour carry `weight`; DH1 also carries `price`. The carried
  weight now includes worn armour and equipped weapons, and the price total
  includes every weapon and armour card. The fields are additive: older
  sheets open without a migration.
- The «Personal data», «Creation» and «Conditions» blocks of «Information»
  can be collapsed; the edit action stays in the header.
- Conditions can be reordered with the grip handle in the editing list; the
  order is saved with the sheet.

### Changed

- Weapon and armour weight use the same numeric control and «Вес, кг»
  label/placeholder as the inventory, instead of a free-text field.
- The armour block on desktop is a card grid (1–3 columns) instead of a
  seven-column table, so it no longer scrolls horizontally.

### Fixed

- A short parenthesis in a skill name that is not a known characteristic
  (`Язык (Тзынч)`) no longer disappears: the display and Excel keep it in the
  name, and opening the editor no longer strips it from the saved row.
  `materializeSkills` moves a suffix into the field only for an old row
  without a characteristic.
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
- An empty basic/advanced skill category no longer reserves an empty column
  next to the other table; the grid becomes one wide column, while the add
  form of the empty category stays available in edit mode.

## [1.27.0] - 2026-12-01

### Changed

- The tab icon now sits on the product frame: the edition numeral is drawn
  on a character sheet instead of inside a ring, so the tab and the header
  read as part of one family. The tile colour is unchanged.

## [1.26.0] - 2026-11-30

### Changed

- The information section hides the backstory button when the host reports
  that the active share link does not allow backstory.

## [1.25.0] - 2026-11-29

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

## [1.24.0] - 2026-11-29

### Changed

- Russian load labels are shorter and clearer: «Общий вес» and «Ноша»
  instead of «Общий переносимый вес» (wrapped to three lines) and «Перенос».
- The characteristics column has a fixed width on desktop (256 px) instead of
  being content-sized, so the stat cells no longer change width with the
  language.
- The movement block is a 2×2 grid in every language: English used four
  columns and wrapped the labels onto two lines.

## [1.23.0] - 2026-11-29

### Added

- Custom resources are reordered with the same grip handle as inventory and
  weapons; the order is saved with the sheet.

### Changed

- Movement is derived from the effective Agility (base + 5 per advance) on every
  save and at export, so the sheet, JSON and Excel agree after characteristic
  advances. The AgB 0 row shows ½/1/2/3; the three copies of the formula are
  replaced by one helper.
- Carrying capacity is computed from the SB+TB table (DH1 Table 7-31) and the
  carried weight comes from inventory; manual carry values no longer drive the
  calculation.
- The load block moved from Info to the equipment section: carry limits and
  total weight are read-only, with an editable modifiers note. The armour-weight
  field is no longer shown on the sheet.
- **Breaking (schema 10):** the separate `equipment.armorWeight` field is
  removed. The total carried weight comes from the inventory, like weapon
  weight; the migration deletes the old value and reports a warning. Add the
  armour set to the inventory to keep counting its weight.
- Movement labels follow the books: Half/Full/Charge/Run; «Рывок» is now
  reserved for the Sprint talent, not the Charge rate.

### Fixed

- A weapon can be dragged into an empty equipped or «Not equipped» group: the
  empty group is now a dashed drop zone, so changing the equipped flag no
  longer needs another weapon in the target group. Melee and ranged share the
  fix.

## [1.22.0] - 2026-11-28

### Added

- The Adepta Sororitas as a ninth, optional career from the Inquisitor's
  Handbook: `Novice` through `Legatine`, three branches at 2000 XP and
  convergence at `Superior` 8000, with the starting package and `70+2d10`
  starting wealth. The creation form hard-locks only the gender (female) and
  filters the four native worlds (Feral, Imperial, Schola Progenium, Noble
  Born); the book's ban on Corruption and the GM permission are hints, not a
  blocked submit. Insanity is not restricted.
- The 15 alternate career ranks from the Inquisitor's Handbook (Table 2-3),
  including Black Priest of Maccabeus, Calixian Xeno-Arcanist, Metallican
  Gunslinger and Sister Oblatia. Each is offered where the book allows it, at
  its minimum rank, with a “Requires GM approval” mark. The standard rank stays
  the default and the choice is locked like any other career path. Later ranks,
  structured prerequisites and unique advances are intentionally not modelled.

### Changed

- The current rank is derived everywhere — header, dashboard card, sheet,
  JSON/Excel — from the career, spent XP and the chosen advanced/alternate
  paths instead of the snapshot stored at creation. The experience block and
  the header can no longer disagree. `schemaVersion` is now `8`: the startup
  pass recomputes stale values, leaves a `.bak` next to the sheet and appends a
  `migration` marker to its history. A sheet without a known career keeps its
  legacy rank (`Acolyte`).
- Career path choices are stored in `rankChoices` (`schemaVersion` is now `9`)
  and locked once chosen: the sheet opens a dialog when experience reaches a
  mandatory fork, keeps the previous rank until a branch is picked, and offers
  an “Alternate Rank” button where a standard path already works. The choice
  survives an experience drop and can be changed only while reviewing an
  imported sheet. Old `advancedPath`/`alternatePath` values are migrated into
  the map and stay in the document for old exports.
- Character creation no longer asks for “XP spent”: a new sheet starts at 0 and
  the field remains on the sheet, in the API and in imported sheets.
- Rank names follow the English book: `Savant Warrant`, `Preceptor-Savant`,
  `Shock Trooper` and `Storm Trooper` (Russian labels are unchanged). The
  career ladder is one generated rank graph, so mandatory forks keep the
  previous rank until a branch is picked and the Adept Chirurgeon alternate
  returns to Scholar at 3000 XP.
- The sheet's layout bands are container queries on the app shell instead of
  media queries, so «UI scale» no longer leaves the desktop grid in a narrower
  box: at 150% the sheet reflows to the tablet band. Dense labels use the shared
  `text-8px`…`text-15px` theme tokens, so «Font size» reaches them.

### Fixed

- The chosen career-path chip no longer shows a lock icon while an imported
  sheet is being reviewed: the choice is editable then, so the chip shows the
  “Change” action without the lock, and the lock returns after the review is
  confirmed.
- Deleting an experience entry no longer pushes `experience` or `totalExpSpent`
  below zero after a manual edit. The sheet used to send a negative number and
  the API rejected the save with `invalid_payload`.

## [1.18.0] - 2026-11-27

### Changed

- The sheet reads `isCompactView` (one-column layout) and `isPhoneView` (phone
  presentation) separately. A tablet or desktop compact sheet keeps every
  section, normal type and normal tables; the phone layout requires a real
  phone width.
- The experience block is called «Опыт»/«Experience» (1e used to say
  «Прогресс»), and its three actions are icon buttons with tooltips, so they
  stay on one row in a narrow panel. English labels use XP consistently.
- Skill training checkboxes («Умелый», +10, +20, +30) save without edit mode;
  unchecking a level clears it together with every higher level.

## [1.17.0] - 2026-11-25

### Changed

- Divination and role texts are replaced with invented examples. The sheet
  shows the frozen `divinationText`/`divinationEffectText` (both locales) when
  the frozen-text backfill filled them, otherwise the example with a “Sample”
  badge.
- Divination is edited as text in the sheet; the row picker stays for creation
  and import review and resets the frozen text when the row changes.
- Divination options show the d100 range (`02–03 · …`); 1e ranges come from
  table 1-18.
- Startup logs a warning when a sheet from before the frozen text still has a
  divination id without `divinationText`.

## [1.16.0] - 2026-11-25

### Added

- `divinationText` and `divinationEffectText`: optional localized (`en`/`ru`)
  copies of the phrase and effect shown in the sheet. A sheet that has them
  renders them instead of the dictionary text.

### Changed

- Sheet `schemaVersion` is now `7`. The new migration step is a no-op; older
  sheets stay valid and are migrated on first open. The bump keeps an older
  build that does not know the fields from stripping them on save.
- Portable JSON export carries the frozen text next to the divination id.

## [1.15.0] - 2026-11-25

### Added

- `Skill.characteristic` (a code from `stats`) replaces the `(Инт)` suffix in
  the name. The skill table gained a “Хар.” column, notes became an icon next
  to the name, the Excel export carries the characteristic and history shows
  its code. An old suffix is parsed for display only and moved into the field
  by the next edit.
- Weapons reorder by dragging: melee and ranged are one visible list, dropping
  onto the other group moves the weapon and flips “Equipped”, and the array
  stays grouped. In edit mode “Add weapon” sits above the list.

### Changed

- Sheet `schemaVersion` is now `6`: `migrateDh1V5toV6` moves `traits`,
  `eliteAdvances`, Insanity degree/modifier and Corruption degree/test into a
  “Наследие” notes tab (`noteTabs`, id `dh1-legacy`) and removes them from the
  sheet, the UI and the JSON export; importing an older file still accepts
  them.

## [1.14.0] - 2026-11-25

### Changed

- The armour type reads `Flak`, and a legacy `Flack` value is translated.

## [1.13.0] - 2026-11-24

### Added

- Wounds accept negative values down to `-max`.

### Changed

- Rank is readable and asks for the advanced path once in a dialog.

## [1.12.0] - 2026-11-23

### Added

- `plugin.json#shortCode` is `dh1e`, the required edition code used by the
  generated registry.

### Fixed

- A negative experience cost is accepted again: the UI stores a penalty as a
  negative `cost`, but the schema required `>= 0`, so the write failed and the
  experience did not change. The field now accepts down to `-10 000 000`.

## [1.11.0] - 2026-11-22

### Added

- A **Collect salary** button adds the monthly income to the character's
  thrones in one operation and stays hidden while the income is zero. The
  payout is additive and clamped to whole non-negative thrones below the field
  ceiling; the capital and income inputs clamp too, and the edit snapshot is
  taken from the current sheet so a save cannot roll the payout back.

## [1.10.0] - 2026-11-22

### Fixed

- On the phone the hit-location block is its own full-width card in the
  Information column instead of being squeezed inside the Info card, where its
  heading dropped to 9 px and wrapped. The compact-navigation anchor still
  points at the column, so scrolling to “Info” includes the locations.

## [1.9.0] - 2026-11-22

### Fixed

- The sheet exposes a skills/talents anchor, so compact navigation and guest
  links land on the section instead of doing nothing. The page scrolls to it
  after the layout settles and warns in development when an id does not
  resolve.

## [1.8.0] - 2026-11-21

### Added

- A gold accent palette for both modes, a matching border and focus ring, and a
  smaller radius. 1e was the last shipped game still drawn in the host indigo.
- Cormorant Garamond as the sheet typeface: two `woff2` subsets and the
  `OFL.txt` licence in `assets/`, declared with a Cyrillic `unicode-range` in
  the sheet CSS module and opted in through `ui.theme.font`.

### Changed

- Inventory totals multiply a row's weight and price by the row's quantity: the
  stored numbers are per unit. A row without a quantity reads as 1, so only
  rows already at 2 or more change their totals.
- The inventory edit fields are labelled “Qty / Weight, kg / Price, thrones”
  instead of three bare numbers.

## [1.7.0] - 2026-11-20

### Changed

- The sheet layout lives in its own CSS module inside the plugin instead of
  `globals.css`; the core keeps a gate that fails on game selectors in core
  CSS.
- Alike Dark Heresy mechanics (stat arithmetic, cumulative skill training, the
  import-review banner) are copies inside the edition instead of a shared
  layer. A parity test compares behaviour and skips when one edition is absent.

## [1.6.0] - 2026-11-20

### Added

- Inventory rows show quantity, weight and price, with totals under the
  columns, a “Lost” checkbox that greys the row out, a compact grid on mobile
  and numeric fields in edit mode. A sheet from an older version is not
  rewritten: quantity defaults to 1, weight and price read as “not set”.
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
- Armour-piercing is shown for the unequipped ranged weapon too, and weapon
  `weight` is gone from the types and forms (a legacy value is cleaned up on
  the next save).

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
- Negative conformance tests: the schema rejects out-of-range characteristics
  and an empty sheet name in a request.

## [1.3.0] - 2026-11-18

### Added

- Creation requires only the character name: home world, career and divination
  can be chosen later on the sheet.
- Current/Spent XP are editable only in Edit mode, and a negative free XP is
  highlighted.

## [1.2.0] - 2026-11-17

### Added

- Gender is stored as a canonical code (`male`, `female`, `unspecified` or
  empty for “not chosen”) instead of a localized label. Old labels in RU/EN
  are migrated on read; an unrecognized value becomes `unspecified` and the
  original text is kept in the notes as a `[gender migration] …` line.

### Changed

- Creation moves the gender select into the Details block; after creation the
  gender is read-only.
- The Info “Backstory” button uses a book icon instead of an eye.
- History labels gender values from the dictionaries instead of showing raw
  codes, and Excel exports show the localized label while portable JSON keeps
  the code.

## [1.1.0] - 2026-11-17

### Added

- First versioned 1e plugin after the Plugin SDK 1.2 migration: manifest
  version 2 and the edition code used by the generated game family.
- The Info section no longer duplicates the Notes entry; Notes open from the
  header icon or the compact navigation.
- Insanity and Corruption cards show their values without −/+ steppers; edit
  stays in the card's edit button. Characteristic checkboxes use a filled
  state without an overflowing tick.
- History entries for structured conditions are labelled instead of showing
  raw `conditions.0.*` paths.

### Fixed

- Characteristic checkbox ticks no longer look broken on mobile and desktop.