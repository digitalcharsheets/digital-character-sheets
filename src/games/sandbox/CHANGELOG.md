# Changelog — Sandbox Test Game

Player-facing, operator-facing and plugin-contract changes to the `sandbox`
reference plugin. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0) and
[Semantic Versioning](https://semver.org/); the released version is
`plugin.json#version`, independent of the app version in the
[root changelog](../../../CHANGELOG.md). A sheet `schemaVersion` changes only
when the stored character format changes; the version is the minimum readable
baseline, and old sheets are converted by the host's `data:upgrade`.

## [1.19.0] - 2026-12-25

### Changed

- **Add buttons use the shared core `AddButton`.** The item, companion and
  note-tab adds in the sandbox sections render `AddButton`
  (`src/components/ui/add-button.tsx`) with `editing={editMode}`: outline in
  view and the game accent in edit mode, with `data-add-button`/`data-add-state`
  for the UI-standard gates. The companion add is only rendered in view (edit
  mode shows the form), so it uses the view tone and switches to edit on click.
  `Spend XP` stays an outline `Button` because it spends rather than adds. No
  sheet data, schema, API, export or plugin-contract changes.

## [1.18.0] - 2026-12-22

### Added

- Empty item names, empty purchase labels and duplicate ids in
  `items`/`purchases`/`conditions` are rejected on save (`400
  invalid_invariant`); legacy sheets with a violation remain editable when
  another field changes. This uses the host `validate` hook (Plugin SDK 1.5).

### Changed

- Section card headings of the reference sheet now use the display font
  (`font-headline`, DHForum), matching the sandbox README and pattern
  description; EN and RU frames and the section test were updated. No data,
  schema or SDK changes.

### Fixed

- In guest shares and party read-only views, the notes tabs and Journal stay
  usable while editing controls remain blocked.


## [1.17.0] - 2026-12-17

### Changed

- The reference sheet now follows the UI-kit component scale throughout: the
  Items, Stats and Experience fields are 40 px instead of dense 32/36 px
  overrides, row actions use the 40 px `icon` button, read-only values align to
  the same height, the header Boost action uses the `icon-header` variant, and
  the house-rules dialog uses the neutral outline Close button. No data, schema
  or SDK behaviour changes.

### Added

- `README.md` documents how to start a new game from the sandbox (scaffold the
  minimal fixture, copy only the needed patterns and tests, keep the edit
  contract and the UI-kit scale); `PATTERNS.md` indexes the six UI slots (P13)
  and states the control rules; `section-sdk.test.ts` guards the sandbox
  controls against raw height classes in `className`.

## [1.16.0] - 2026-12-14

### Changed

- The reference plugin moved to Plugin SDK 2.0: `SectionCard` no longer draws Edit/Save pencils; sections autosave through `useSectionDraft`, and the kit exposes only the card and helpers. `README.md` and `PATTERNS.md` describe the 2.0 pattern.
- The reference sheet's controls follow the UI-kit scale: item, derived and progression inputs drop ad-hoc heights, read-only values align to 40 px rows, row actions use the `icon` button, and the House Rules dialog uses the outline Close button. No data or schema changes.
- Sheet baseline is schema 5 (`migrations: []`): migration v4 and legacy-import are removed; export is 5.0 without legacy fields.

### Added

- `embedded.test.ts` (nested entity) and `sdk-render.test.ts` (view/edit/Add/readOnly behaviour).

### Removed

- `legacy.test.ts`, `migration-v4.test.ts`.

## [1.15.0] - 2026-12-14

### Changed

- The section save pattern now demonstrates the host section SDK (Plugin SDK 1.10): `useSectionDraft` for drafts, `useSheetSaveRegistry` for `saveAll`, `EditSaveBar` for the edit/save button. `SectionHandle` and the local `EditSaveButton` are gone from the kit.

## [1.14.0] - 2026-12-06

### Added

- Warm theme tokens for the sheet: the reference plugin now shows the same three-theme shape a new game should copy.

## [1.13.0] - 2026-12-06

### Changed

- The sheet helpers (`SectionCard`, `EditSaveButton`, section prop and handle
  types) moved to `kit/`, the single entry sections import from. The reference
  plugin now shows the same local-kit shape a new game should copy; behaviour
  is unchanged.

## [1.12.0] - 2026-12-04

### Changed

- Danger text and icons on the sheet use the shared
  `destructive-soft-foreground` token: readable in dark (8.87:1) and
  consistent with the core UI.
- Icon-only controls use the host's named sizes (`icon-xs`…`icon`) instead of
  ad-hoc heights.

## [1.11.0] - 2026-12-02

### Changed

- The experience journal uses the host's new labels: rows are sorted by date,
  and the description of a player-entered purchase can be edited in place. The
  sandbox marks its purchase rows as editable, so the reference plugin covers
  the callback the host added.

## [1.10.0] - 2026-12-01

### Changed

- The tab icon now sits on the product frame: the flask is drawn on a
  character sheet instead of a bare tile, so the tab and the header read as
  part of one family. The tile colour is unchanged.

## [1.9.0] - 2026-11-30

### Added

- Sheet format v4: items, purchases, structured conditions, an experience
  journal and a manual total correction. `carryWeight` and `xpFree` are
  derived next to `total`; `migrateV3toV4` fills the new structures without
  dropping any field.
- Portable JSON and Excel export the new structures per `GameExportConfig`:
  items and carried weight, purchases and experience, conditions, note tabs.
  Codes stay codes in JSON and are labelled through one `labels.ts` layer in
  Excel and history.
- A dictionary usage guard keeps `sandbox.*` free of dead keys.
- The creation form follows the SDK contract: zod bounds from `FIELD_LIMITS`,
  React Hook Form, `noValidate`, a toast plus focus on the first invalid field,
  and a live total before the sheet exists. The same `createSandboxDefaults`
  factory builds the draft for the form and for import.
- Origin and role are locked once filled at creation; an imported sheet opens
  in review, lifts the locks until confirmation and blocks confirmation while a
  required field is empty.
- Experience journal: a purchase adds a row and writes off its cost in one
  patch; deleting the row returns exactly that cost. Short experience shows a
  reason but does not forbid the purchase.
- Structured conditions use the host `ConditionsList` with edition-owned kinds
  and sources, so history and export show a labelled record instead of text.
- Notes are tabs: the first one stays `notes`, the rest live in `noteTabs`;
  editing opens the host `NarrativeSheet` with markdown preview.
- Items collection: add, confirm-remove, quantity/weight, carried-only weight
  and drag reordering through the host `SortableRows`. The companion is edited
  through its virtual `companion-*` id, so the nested-entity path is exercised
  by the sheet, not only by tests.
- `rules.ts` keeps the three formulas (`total`, carried weight, free
  experience) in one place, so defaults, `derive`, `normalize` and the
  migration cannot drift apart.

### Changed

- The sheet is a composition of sections with their own Edit/Save and one
  `saveAll`: the header button persists every open editor and the page reports
  unsaved changes while a section is being edited.
- Stats and the total are read-only in view mode; the manual correction is a
  separate field with a reset-to-formula button. Bulk editor gained a `vitals`
  tab whose patch recomputes `total` and `xpFree` next to the stats tab.
- Mobile rail items point at `SANDBOX_SECTION_IDS`, so the anchor in the sheet
  and the button in the rail cannot drift apart.
- The reference sheet uses the host's `shareAccess` value: the notes card and
  companion notes are not rendered when the active share link hides them.

## [1.8.0] - 2026-11-29

### Changed

- The tab icon is no longer a UI slot: the plugin ships an SVG master at
  `assets/favicon.svg` and the host renders the raster during the build, so
  `GameUiSlots.favicon` is gone from `ui.ts`.

## [1.7.0] - 2026-11-28

### Changed

- The sheet's layout bands are container queries on the app shell instead of
  media queries, so «UI scale» no longer leaves the reference sheet in a
  narrower box: at 150% it reflows to the tablet band.

## [1.6.0] - 2026-11-27

### Changed

- The sheet reads `isCompactView` (one-column layout) and `isPhoneView` (phone
  presentation) separately, like every shipped edition.
- The demo sheet collapses to one column in the compact view instead of
  switching to the phone presentation.

## [1.5.0] - 2026-11-25

### Changed

- Kept in sync with the host card, theme and typed-i18n changes. No
  player-facing sandbox behavior changed and the sheet format stayed `3`.

## [1.4.0] - 2026-11-24

### Added

- The sandbox schema accepts the additive `noteTabs` field (up to 10), and the
  notes sheet, JSON/Excel export and history cover it.

## [1.3.0] - 2026-11-23

### Added

- `plugin.json#shortCode` is `sandbox`, the required edition code used by the
  generated registry.

### Fixed

- On a phone `#info-section` exists, so the compact-navigation item lands on
  the section instead of a `console.warn`.
- Rank and notes are read-only outside edit mode like the real editions, the
  rank field has a label, and stat values carry hover titles.

## [1.2.0] - 2026-11-22

### Added

- The sandbox became the full SDK reference: `schemaVersion` `3` with a 2→3
  migration, `import`/`derive`/`derived`, all six UI slots, the complete theme
  token set, a derived total, a nested companion entity, history, a legacy
  import, a house-rules dialog and `CreateFormCompletion.openNotes`.

## [1.1.0] - 2026-11-21

### Added

- Forum as the sheet typeface: two `woff2` subsets and the `OFL.txt` licence in
  `assets/`, declared with a Cyrillic `unicode-range` in the sheet CSS module
  and opted in through `ui.theme.font`.

## [1.0.0] - 2026-11-20

### Added

- The permanent test game “Sandbox” (`defaultStatus: test`): a real plugin in
  the shipped build with its own schema, defaults, demo, export/Excel,
  migration, dictionaries, UI slots, scoped green theme and favicon. Testers
  and admins see it, regular users do not by default, and its visibility is
  managed like any game.
- `schemaVersion` `2` and the first `plugin.json#version`.