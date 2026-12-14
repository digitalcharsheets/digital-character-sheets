---
title: "ADR 0012: Plugin SDK 2.0, one edit mode, autosave and the 2.x policy"
description: "ADR: Plugin SDK 2.0 with one edit mode and autosave, the frozen public surface and the 2.x versioning policy"
---

# ADR 0012: Plugin SDK 2.0, one edit mode, autosave and the 2.x policy

- **Status:** accepted
- **Date:** 2026-12-14
- **Deciders:** project owner, implementation
- **Supersedes:** none (extends [ADR 0008](0008-systems-boundaries.md) and [ADR 0011](0011-storage.md); replaces item 6 of ADR 0011, the additive section SDK 1.10)

## Context

The section SDK shipped in Plugin API 1.10 was additive: it gave sections
`useSectionDraft`, `useSheetSave`, `useSheetSaveRegistry` and `EditSaveBar`
while the old per-section `saveAll` and imperative handles kept working. That
kept the host stable but left the sheet with two editing models:

- every section had its own Edit and Save buttons, so a sheet showed a row of
  pencils; the whole sheet could not be in edit mode;
- `EditSaveBar` was rendered by each section with a pair of visual variants
  passed as props, and `showEditButtons` lived in `CharacterContext`;
- `useSectionDraft` synced and registered a draft, but the section decided when
  to call `save`; the registry could not flush or discard a pending draft, and
  `saving` was a flag some sections passed and others ignored; the order of
  `saveAll` depended on registration as sections mounted;
- complex multi-field sections (DH equipment and skills, D&D combat and
  companion) kept local drafts and registered through `useSheetSave`, so the
  auto-register branch of the old hook was never fully removed;
- the public surface had no guard against accidental changes: an export could
  be renamed or dropped in a refactor without a failing test, and
  `plugin.schema.json` could change without an explicit acknowledgement.

The plugin API version had also never had a written deprecation rule. The 1.x
line grew by additive minors (`history`, `partySummary`, `useSheetCollapse`,
`validate`, the section SDK), and it was not stated how a 2.x change should be
introduced or removed.

## Decision

1. **One public surface, frozen for 2.0.** `@/games/plugin-host`,
   `@/games/plugin-api`, `types.ts`, `plugin.schema.json`, the UI slots and the
   conformance checks are one contract. The 2.0 line may rename, remove or
   change semantics by decision (the audit list is the scope); after 2.0, a
   2.x minor is additive only. The public surface is pinned by a snapshot test
   (runtime exports of `plugin-host` and `plugin-api`, the exported names of
   `types` and `plugin-api`, the key context and hook types) and by the SHA-256
   of `plugin.schema.json` and `scripts/plugins/boundaries.json`; a deliberate
   change updates the snapshot in the same commit, an accidental one fails the
   test. The snapshot also asserts that the removed 2.0 names do not come back.
2. **A single edit mode replaces per-section editing.** `CharacterContext`
   exposes `editMode` and `setEditMode` (default `false`; a guest share and
   `/share` always get `false`). `showEditButtons`/`setShowEditButtons` are
   removed. The sheet opens in view mode; one pencil toggle in the desktop and
   tablet header and in the mobile rail switches the whole sheet (the main
   sheet and its companion) to edit mode. Per-block Edit/Save buttons and
   `EditSaveBar` are removed, `SectionCard` in the sandbox is simplified, and
   no `is*Editing`/`onEditingChange` state remains in a section. Modal editors,
   scenes, tables, statistics and creation flows keep their own controls. The
   mode is not remembered across visits.
3. **Sections autosave.** `useSectionDraft` keeps the editable snapshot and
   returns `{ draft, setDraft, setPatch, dirty, flush, reset }`; options are
   `source`, `syncKey`, `save`, `syncOnSource?` and `autoSaveMs?` (default
   700 ms; `0` leaves only explicit flush and focusout). `saving` and
   `autoRegister` are removed. `useSheetSave` becomes `useSectionSave(active,
   save)` for aggregates and special cases. The registry is
   `{ register, saveAll, discardAll, hasDirty }`; `register(key, { save,
   discard?, isDirty?, suspend?, resume? })` keeps a stable mount order;
   `saveAll` walks the registered callbacks in that order and stops on `false`;
   `suspend`/`resume` pause and resume a pending debounce while the leave dialog
   is open. `SheetHandle.saveAll()` is kept and calls the registry; the
   sheet-level dirty flag comes from the registry. `SheetSaveRegistryProvider`
   is exported and mounted by the host (it also forwards the dirty state through
   `onDirtyChange`); the provider's `focusout` listener flushes dirty drafts
   unless autosave is suspended, and using `useSheetSaveRegistry` without the
   provider fails fast.
4. **Leaving edit mode is safe.** A dirty draft saves after the debounce, on
   focusout/blur, and on `flush` when edit mode is left; `saveAll` flushes every
   registered draft. The exit does not wait for the network (writes stay
   queued), the existing unsaved indicator shows pending writes. Leaving with
   unsent local drafts opens one dialog — Save / Discard / Stay — backed by
   `saveAll`, `discardAll` and a suspended autosave while the dialog is open.
   An untouched Add row is discarded on exit and is not saved. `discardAll`
   resets drafts to their last saved source.
5. **Drafts are cut over completely.** Every editable section, the sheet-level
   D&D and DH aggregates and the companion use the autosaving hooks; local
   `is*Editing`, `onEditingChange` and `useImperativeHandle` in sections are
   removed. `hasUnsavedChanges` is derived from the registry instead of being a
   setter on the context.
6. **2.x versioning and deprecation.** The Plugin API version is its own axis
   (`PLUGIN_API_VERSION` in `src/games/plugin-api.constants.mjs`), separate
   from the application version. A 2.x minor is additive; a deprecation is
   announced with a warning and stays available for at least one minor; removal
   happens only in a major and with an explicit decision. Every SDK change is
   recorded in the root `CHANGELOG.md`; the snapshot and the schema hash are
   updated only when the contract actually changes.
7. **Tests and examples follow the contract.** Every shipped edition and
   `tests/fixtures/example-plugin` pass the same conformance set
   (`plugins:conformance`, the layout gate and the per-edition section tests),
   and the host test suite covers the hooks, the registry and the edit-mode
   context with component tests in jsdom (`@testing-library/react`) enabled per
   file with `// @vitest-environment jsdom`: `tests/support/sdk-dom.ts` is the
   shared harness, the host tests cover `useSectionDraft`, focusout,
   `useSectionSave`, the registry/provider, `useEditModeControl`, the leave
   dialog and both character providers, and each edition has a render test
   `src/games/<id>/tests/unit/sdk-render.test.ts`. The reference fixture and the
   sandbox demonstrate the 2.0 contract only.

The data formats, versions and the offline data upgrade are a separate decision
([ADR 0013](0013-data-baseline.md)).

## Consequences

- A plugin author has one editing model to implement: read `editMode`, put the
  editable fields in `useSectionDraft`, call `flush`/`saveAll` when leaving.
  The per-section `showEditButtons`/`EditSaveBar` contract and `useSheetSave`
  are gone; the 1.x → 2.0 migration is a breaking change for a plugin sheet.
- The sheet writes less often (one debounce per dirty section) and a single
  exit dialog replaces per-block Save/Cancel; a section no longer decides when
  its data reaches the server.
- Autosave can lose a draft that never left the tab. Focusout, exit flush, the
  leave dialog and the existing queued-write indicator cover the normal paths;
  a crash or a closed tab before the debounce is the residual risk.
- The snapshot makes contract drift a test failure instead of a review
  question, at the price of an explicit snapshot update on every intentional
  API change.
- All four shipped editions are migrated in the same wave, so `EditSaveBar`
  and `showEditButtons` are not kept as a compatibility bridge. Visual
  baselines change wherever a pencil row or a toggle appears; the layout,
  palette and widths outside the edit controls do not.
- The 2.x policy gives plugin authors a stable target without forbidding
  future SDK growth.

## Alternatives considered

- **Keep the add-only 1.x section SDK and add a global edit mode on top.**
  Rejected: two editing models in one sheet and `EditSaveBar`/`showEditButtons`
  would stay forever; the audit showed sections using them inconsistently.
- **Keep manual Save/Cancel per section and add autosave only as an option.**
  Rejected: the user-facing problem is the per-block button clutter and lost
  drafts on navigation; an optional path would leave both behaviours to test
  and document.
- **Autosave on every keystroke.** Rejected: one write per keystroke multiplies
  revisions and history rows; a short debounce plus focusout and explicit flush
  is the compromise.
- **Persist edit mode in localStorage.** Rejected: a sheet that opens in edit
  mode surprises a guest or a returning user and would need migration of the
  stored preference; the sheet opens in view mode every time.
- **Release the new contract as 1.11 additive and defer breaking changes.**
  Rejected: there are no external games yet; four first-party editions can be
  migrated in one wave, and the old API would otherwise accumulate a second
  deprecation cycle.
- **Drop the snapshot and rely on conformance tests alone.** Rejected: the
  conformance set checks behaviour but would not notice a removed export; the
  snapshot is the contract's diff guard.
