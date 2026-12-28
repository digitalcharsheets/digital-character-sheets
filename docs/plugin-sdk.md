---
title: "Plugin SDK 2.0"
description: "SDK 2.0: manifest, entry points, sheet/form, UI slots, i18n, edit mode and autosave, versioning, conformance"
---

# Plugin SDK 2.0

How to add a game or an edition to Digital Character Sheets. Everything
game-specific lives in one folder under `src/games/<id>/`; the core only talks
to the generated registry and the plugin contracts. A plugin is a folder plus a
manifest plus a rebuild — no runtime code loading (D1), no ZIP/upload (D5).

Status: **SDK 2.0**, manifest `manifestVersion: 3`, `pluginApi: ^2.0.0`.
A sheet declares its baseline `schemaVersion` with `migrations: []`; the runtime
reads only that version. The 2.0 contract (one edit mode, autosaving sections,
the frozen public surface and the 2.x versioning policy) is recorded in
[ADR 0012](adr/0012-plugin-sdk-2.md); the data baseline versions are in
[ADR 0013](adr/0013-data-baseline.md).

## Quick start (new plugin in an evening)

A complete working example ships with the app: `src/games/sandbox` (visible to
testers and admins only, `defaultStatus: "test"`) — own CSS module, scoped
theme with the full token set, all six slots, demo, export, `derive`, `import`,
history, the unified edit mode with autosave and an embedded companion. Use it
next to the scaffold when you want to see a finished plugin instead of a
template. Its [`PATTERNS.md`](../src/games/sandbox/PATTERNS.md) maps every
copyable section pattern, and its own controls follow the component scale in
[ui-contract.md](ui-contract.md) (40 px fields, `sm`/`icon`/`icon-md` buttons,
`dense` rows, shared `Stepper`/`StepButton` for numeric counters, `NoteButton`
and `AddButton` for notes and Add; no raw heights), so a new game can copy the
markup as well as the data flow.

**External authors.** A new game is contributed as a pull request to this
repository: fork, branch, scaffold, PR. There is no runtime loading, upload or
marketplace (D1, D5); a game reaches operators with the next app release. Open
a New game issue first and follow
[Adding a new game](../CONTRIBUTING.md#adding-a-new-game); the
[content policy](../CONTENT-POLICY.md) applies (names, ids, numbers and short
mechanical statements are fine; rulebook prose, copied tables, flavour text and
artwork are not). Iterate with `plugins:check`, `test:plugin -- <id>` and the
affected visual spec; before the PR run `npm run verify` (about 7–9 minutes) and
the affected visual tests. Add an `[Unreleased]` plugin CHANGELOG entry in the
PR; version bump, dated release entry, root release notes, tag and Release are
the maintainer's step.

1. **Copy a template.** The smallest complete plugin is the conformance fixture
   [`tests/fixtures/example-plugin/`](../tests/fixtures/example-plugin): types,
   zod schema, defaults, demo, export/Excel, JSON dictionaries, a custom React
   sheet and form, UI slots and `plugin.json`. The scaffold copies this fixture
   (not the sandbox) and omits its `tests/` directory: real plugin tests live in
   `src/games/<id>/tests/`.
2. **Create the folder** `src/games/<id>/` (the folder name must equal `plugin.json#id`).
3. **Write `plugin.json`** (see [Manifest](#manifest)): `id`, `gameId`,
   `shortCode`, `version`, `order`, `name`/`description` (at least one of
   `en`/`ru`), `schemaVersion`, the family block `game`, entry points, `sheet`,
   `i18n`, `demo`, `export`, `migrations` (empty at the baseline).
4. **Implement the module** in `index.ts` and export it from the `entry.module`
   point: `index.ts#<id>Module`. Export the other entry points the manifest
   references (`createDemo`, `toPortableJson`, `buildExcelSections`, …).
5. **UI**: `sheet.tsx` and `create-form.tsx`; optional `ui.ts` with the UI slots.
6. **Dictionaries**: `i18n/<locale>.json` for every declared locale (at least
   one of `en`/`ru`) with the same key set, keys namespaced `<id>.*`. Extra
   locales are allowed but only `en`/`ru` are shown by the site. Family
   metadata (`game.*`) comes from the manifest, not from these dictionaries.
7. **Generate and check**:
   ```bash
   npm run plugins:generate             # registry/i18n/games.generated.ts
   npm run plugins:check                # manifests ↔ registry
   npm run plugins:boundaries           # import rules
   npm run plugins:conformance          # plugin contract (unit set)
   npm run test:plugin -- mygame        # edition unit tests, section-sdk and sdk-render
   npm run test:visual:plugin -- mygame # affected visual spec and baselines
   npm run verify                       # everything together, before the PR
   ```
   The plugin appears in `/new`, `/demo`, `/admin` (per catalog/F) and its
   sheets open via `/api/...` and `/<characterId>`.
8. **Do not edit the core.** If the plugin needs a new host capability, add it
   to `src/games/plugin-api.ts` + `types.ts` and to the docs here; otherwise
   only the plugin folder changes.

## Renaming the template

Copying the fixture is half the job: the fields below are part of the contract,
not styling. `npm run plugins:scaffold -- <id>` performs exactly these
replacements (the same `scripts/plugins/rename-plugin.mjs` drives the
`plugin-template` gate), so a manual copy has a checklist instead of a guess.

```bash
npm run plugins:scaffold -- mygame # folder + rename + plugins:generate
npm run plugins:scaffold -- mygame --game myFamily --order 60 --title "My Game"
```

| Where                                                | Fixture value                    | Becomes                                                                                                  |
| ---------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Folder                                               | `tests/fixtures/example-plugin/` | `src/games/<id>/` (the name must equal `plugin.json#id`)                                                 |
| `plugin.json#id`, module `id`, draft `systemId`      | `example`                        | `<id>` (one constant, not three literals)                                                                |
| `plugin.json#gameId`, `game.id`, module `gameId`     | `exampleGame`                    | the family id (`<id>Game` for a new family)                                                              |
| `plugin.json#game.name` / `game.description`         | `Example Game`                   | your family text, both `en` and `ru`                                                                     |
| `plugin.json#order`, `game.order`                    | `90`                             | unique across plugins (the generator rejects a duplicate)                                                |
| `plugin.json#defaultStatus`                          | `hidden`                         | `published`, `test` or `hidden`                                                                          |
| `plugin.json#version`                                | `0.2.0`                          | `0.1.0` for a new plugin                                                                                 |
| `entry.module` and the export in `index.ts`          | `index.ts#exampleModule`         | `index.ts#<id>Module`                                                                                    |
| `nameKey`, `descriptionKey`                          | `example.name`                   | `<id>.name`                                                                                              |
| Dictionary keys and every `t('…')`                   | `example.*`                      | `<id>.*` (full namespace, no bare keys)                                                                  |
| `shortCode`                                          | `example`                        | `<id>` (unique, lowercase)                                                                               |
| `author`, `tags`                                     | `tests`, `example`               | yours                                                                                                    |
| `schemaVersion` + `schema-version.ts` + `migrations` | `2`, `[]`                        | your baseline version with an empty chain; a future chain starts at `schemaVersion` minus its step count |

After renaming run `npm run plugins:generate`, `npm run plugins:check` and
`npm run verify`; the fixture gate (`tests/unit/plugin-template.test.ts`) does
the same on a renamed copy, so a rename that misses a field fails CI.

Five values are declared **twice** — in the manifest and in the module object —
and the generator plus `plugins-registry.test.ts` / `plugin-conformance.test.ts`
compare them field by field: `id`, `gameId` (and `game.id`), `shortCode`,
`order`, `defaultStatus`. Change both, or the contract fails with
`expected 'published' to be 'hidden'`. `schemaVersion` is the same story
(`plugin.json` and the module). `shortCode` is also unique across plugins, so
two editions cannot share an admin badge.

Display names and descriptions must be genuinely translated: the i18n suite
fails on a `ru` value that is byte-identical to `en` (`ZZ Probe` works as a
placeholder, but not as a translation).

If you edited `plugin.json` (or any file) by hand, run `npm run format` before
`verify`: the gate starts with `prettier --check`, and formatting is not a
contract change. `plugins:scaffold` formats its output itself.

## Folder layout

```text
src/games/<id>/
  plugin.json          manifest (source of truth for metadata)
  index.ts             GameModule + named entry points (manifest `entry`)
  types.ts             sheet type (extends CharacterRecord)
  schema.ts            zod schema (schemaVersion matches the manifest)
  schema-version.ts    one version literal shared by module and defaults
  defaults.ts          createDefaults() (no id)
  demo.ts              createDemo() (no id)
  export.ts            toPortableJson() fields for export 5.2
  excel.ts             buildExcelSections()
  normalize.ts         normalize/validate the current sheet → your type, required
  merge.ts             import merge (partial patch over an existing sheet), required
  create-form.tsx      custom creation form
  sheet.tsx            custom sheet, forwardRef<SheetHandle>; saveAll = registry flush
  sheet.module.css     layout, responsive rules and @font-face
  ui.ts                optional UI slots (manifest `ui.entry`)
  slots/*.tsx          slot components/functions imported by ui.ts
  sections/*.tsx       sheet sections and dialogs (editMode + useSectionDraft)
  kit/index.ts         local sheet primitives (for example `SectionCard`); the only entry sections import
  assets/*             icon master (`favicon.svg`), fonts and images imported by the plugin
  bulk-editor.ts       tables for /stats-editor (ui.BulkEditor)
  fonts.ts             PluginFont for ui.theme.font
  i18n/en.json, ru.json
  tests/unit/*.test.ts plugin contract, section conformance and mechanics tests
  tests/visual/*       optional Playwright specs and fixtures
```

The full skeleton, required files and naming rules are in
[plugin-layout.md](plugin-layout.md); `npm run plugins:layout` checks them.

Rules summary: keep everything game-specific inside the folder; do not import
`next/*`, `@/app`, `@/lib/*` (except `@/lib/utils`, `@/lib/i18n`, `@/lib/form-validation`), `fs` or
`child_process`; resolve host services through `@/games/plugin-api` (types) and
`@/games/plugin-host` (hooks) and the UI kit. `npm run plugins:boundaries`
enforces this and the `legacy` allowlist is now **empty** (see
[game-modules.md](game-modules.md) § Import boundaries).

## Host API (runtime hooks)

`@/games/plugin-host` (`'use client'`) is the only allowed way to reach host
state from a plugin component:

| Export                                                                   | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useCharacterContext()`                                                  | read/update sheets (`getCharacter`, `updateCharacter`, `addCharacter`, `deleteCharacter`, `hideNotes`, `shareAccess`, `isCompactView`, `isPhoneView`, `toast`, …). `editMode`/`setEditMode` are the sheet-wide edit switch: `editMode` defaults to `false` (view), is always `false` for a guest share (`readOnly: true`, no-op setter), and the toggle is hidden when the header is read-only (guest or a disabled plugin); the mode is not remembered between visits, and `hasUnsavedChanges` is driven by the save registry, not by sections |
| `useSectionDraft({ source, syncKey, save, syncOnSource?, autoSaveMs? })` | section draft with autosave and registration in the sheet registry: syncs from a stable `source` while clean, resets when `syncKey` (the sheet id) changes, saves after a pause (`autoSaveMs`, default `700` ms; `0` leaves only `flush` and focusout), returns `{ draft, setDraft, setPatch, dirty, flush, reset }`; `save` returning `false` keeps the draft dirty, `flush()` sends it now and returns that result, `reset()` returns to the last `source`                                                                                    |
| `useSectionSave(active, save)`                                           | registers an aggregate or special-case save callback in the sheet's `saveAll` while `active` is true (for example several drafts combined into one patch); the callback always sees the latest closure                                                                                                                                                                                                                                                                                                                                          |
| `useSheetSaveRegistry()`                                                 | the sheet's registry `{ register, saveAll, discardAll, hasDirty }`; `register(key, { save, discard?, isDirty? })` keeps mount order; `saveAll()` runs registered saves in mount order and stops on `false`; `discardAll()` resets every draft; `hasDirty()` is true when at least one draft is unsent; requires `SheetSaveRegistryProvider` and throws without it                                                                                                                                                                               |
| `SheetSaveRegistryProvider`                                              | the host provider around a sheet (`CharacterProvider` for the owner, `SharedCharacterProvider` for a guest; also passed `onDirtyChange` for `hasUnsavedChanges`); listens to document `focusout` and flushes dirty drafts, and suspends autosave while the exit dialog is open                                                                                                                                                                                                                                                                  |
| `useTranslation()`                                                       | `t(key, vars?)` for the current language (always full `ns.key`; keys are plugin-owned and untyped on purpose, literal keys are checked by `translations.test.ts`; `vars` interpolates `{name}`/`{count}`)                                                                                                                                                                                                                                                                                                                                       |
| `useToast()`                                                             | host toasts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `NarrativeSheet`                                                         | right-hand Sheet for `notes`/`backstory`: markdown view, smart mode (empty opens in edit), Edit/Save/Cancel inside the Sheet (a modal editor, outside the sheet edit mode)                                                                                                                                                                                                                                                                                                                                                                      |
| `useSheetCollapse(blockId, defaultOpen?)`                                | open/closed preference of a sheet block, remembered in `localStorage` (`sheet-collapse:v1:<blockId>`); the first frame is expanded, the stored value is applied after mount                                                                                                                                                                                                                                                                                                                                                                     |
| `ConditionsList`                                                         | structured conditions list (kind/name/severity/effect/notes/source) with add/remove; **Add** works in view (the click enters edit mode and creates a draft row) as well as in edit mode; reordering is available only in edit mode (rows are static in view); guest shares get no drag handles or Add; labels come from the plugin dictionary, the shapes live in the edition types                                                                                                                                                             |
| `ExperienceLogSheet`                                                     | right-hand XP journal Sheet: rows are prepared by the plugin adapter (`label/cost/createdAt`, optional `kind` and `direction`), deletion is delegated to the plugin callback; `direction` (`award`/`spend`) adds the soft status tint and the signed amount, rows without it stay neutral                                                                                                                                                                                                                                                       |
| `SortableRows`, `SortableRow`, `SortableItem`, `SortableDropZone`        | host drag-and-drop wrappers for sheet rows (sensors, keyboard, announcements, grip handle); the plugin owns the row markup and the array it reorders. The grip is shown only in `editMode` (never in view or a guest share); host-side modal editors that stay editable outside the sheet switch opt in internally (the quest journal)                                                                                                                                                                                                          |

`shareAccess` is `undefined` on the owner's sheet. On `/share/<token>` it is a
`{ notes, sheetNotes, backstory, quests }` object; the server has already
removed denied data, so a plugin should use it to hide the matching control
(a backstory button, an inline notes popover) instead of rendering an empty
section. Inline notes in DH/D&D already follow `hideNotes`, which the guest
context sets from `sheetNotes`.

The module re-exports the host hooks and the shared sheet components (`NarrativeSheet`,
`ConditionsList`, `ExperienceLogSheet`), so plugin internals stay decoupled from
`@/context/*` / `@/hooks/*` and the boundary test keeps zero legacy entries.
Types come from `@/games/types` / `@/games/plugin-api`; only the plugin's own
`types.ts` describes the sheet shape.

### Section SDK (2.0)

The sheet has one edit mode (`editMode` in `CharacterContext`) and sections
autosave their drafts; there is no `EditSaveBar`, no `EditSaveButton` and no
`showEditButtons`. The sheet opens in view mode, the single toggle in the header
(desktop/tablet) or the compact rail (phone) switches every section and the
companion at once, and the mode is not remembered between visits.

A section:

- reads `editMode`/`setEditMode`/`readOnly` from `useCharacterContext()` and
  renders its editable fields only in edit mode; view mode shows the values.
  Add buttons stay visible in view (unless `readOnly`): a click in view turns
  edit mode on and adds a draft row instead of writing to the sheet. Quick
  actions in view (HP ±, attunement, resource ±) still write to the sheet
  directly; in edit mode the same handlers update the draft;
- keeps its editable snapshot in `useSectionDraft`, which registers its `flush`
  in the sheet's registry on mount (registration does not depend on `draft`, so
  `saveAll` keeps the mount order);
- filters untouched new rows in `save` (an empty Add never reaches the sheet)
  and calls `flush()` after an Add when the row would otherwise stay dirty;
  leaving edit mode with "Discard" or with no dirty drafts calls `discardAll()`,
  which resets drafts to `source` and removes the empty rows;
- lets the host handle the rest: `SheetHandle.saveAll()` and the exit dialog
  call `saveAll()`, "Discard" calls `discardAll()`, and `hasDirty()` decides
  whether leaving edit mode needs the Save/Discard/Stay dialog.

Saving rules:

- Changing a draft schedules `save` after `autoSaveMs` (default 700 ms); a
  series of edits coalesces into one save. `autoSaveMs: 0` disables the timer
  and leaves only `flush()` and `focusout`.
- The provider listens to `focusout` on the document and flushes dirty drafts
  (including fields in portals such as popovers and sheets). It does **not**
  run aggregate `useSectionSave` callbacks — those run on `saveAll()`.
- `dirty` means "a local draft has not been handed to `save` yet". `save`
  returning `false` (validation refused, conflict) keeps the draft dirty and
  `flush()` returns `false`; retries and the queue are the job of
  `hasPendingSaves`/`UnsavedIndicator`, not of drafts.
- `syncKey` (the sheet id) resetting a draft clears its timer and dirty flag;
  `source` updates are adopted only while the draft is clean (`syncOnSource`,
  default `true`), and `reset()` always returns to the latest `source`.
- While the exit dialog is open the registry suspends autosave
  (`suspendAutoSave`/`resumeAutoSave`), so a timer or a blur cannot write the
  draft before "Discard" is chosen; "Stay" resumes the pause for dirty drafts.
  The registry also exposes `flushDirty()` (focusout) for the provider; these
  three methods are host-internal, the public plugin facade is
  `{ register, saveAll, discardAll, hasDirty }`.
- `saveAll()` walks registered entries in mount order and stops at the first
  `save` that returns `false`; `discardAll()` calls every `discard` and resets
  `dirty`. `useSectionSave(active, save)` stays for aggregates and special
  cases (sheet-level D&D/DH drafts, the companion) that need one callback for
  several fields. The registry calls that callback only on `saveAll()`, not on
  `focusout`, so the owner also commits its pending aggregate on autosave/blur
  (the D&D sheet queues one aggregate patch and flushes it on a microtask).
- `SheetSaveRegistryProvider` is mounted by the host in `CharacterProvider`
  (owner) and `SharedCharacterProvider` (guest, with `readOnly: true` and
  `editMode: false`); calling `useSheetSaveRegistry`/`useSectionSave` without it
  fails fast.
- The exit dialog is the host `SheetUnsavedDialog` (Save / Discard / Stay,
  Escape = Stay). It is raised when the toggle leaves edit mode, when the
  compact rail switches sections on a phone, and on a guarded leave (Notes,
  Journal, Share, History); after `saveAll()`, a still-dirty registry keeps edit
  mode open so no input is lost. Leave guards in the page and context also call
  `SheetHandle.saveAll()` before opening modal editors or `flushSaves()` before
  navigation. The toggle logic lives in the host-internal
  `useEditModeControl()` (`sheet-edit-mode.tsx`), used by both the header and
  the compact rail; it is not part of the plugin surface. Modal editors
  (`NotesSheet`, `QuestJournalSheet`, `HouseRulesDialog`, `NarrativeSheet`) and
  scene/table/creation screens keep their own Save/Cancel controls and are
  outside the sheet edit mode.

#### Example section

```tsx
"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  useCharacterContext,
  useSectionDraft,
  useTranslation,
} from "@/games/plugin-host";

import { SectionCard } from "../kit";
import type { MyItem, MySheetCharacter } from "../types";

export function ItemsSection({ character }: { character: MySheetCharacter }) {
  const { updateCharacter, editMode, setEditMode, readOnly } =
    useCharacterContext();
  const { t } = useTranslation();
  const { draft, setDraft, flush } = useSectionDraft({
    source: character.items,
    syncKey: character.id,
    save: (items) => {
      // An untouched Add row is not a sheet item.
      const meaningful = items.filter((item) => item.name.trim() !== "");
      if (sameItems(meaningful, character.items)) return;
      updateCharacter(character.id, { items: meaningful });
    },
  });

  const addRow = () => {
    if (!editMode) setEditMode(true);
    setDraft((current) => [
      ...current,
      { id: newId(), name: "", qty: 1 } satisfies MyItem,
    ]);
    // The row is empty: flush filters it and clears dirty instead of
    // leaving an unsaved draft behind.
    flush();
  };

  const rows = editMode ? draft : character.items;
  return (
    <SectionCard title={t("mygame.items")} testId="mygame-items">
      {rows.map((item) => (
        <div key={item.id} className="grid gap-2 sm:grid-cols-3">
          <Input
            aria-label={t("common.name")}
            value={item.name}
            readOnly={!editMode}
            onChange={(event) =>
              setDraft((current) =>
                current.map((row) =>
                  row.id === item.id
                    ? { ...row, name: event.target.value }
                    : row,
                ),
              )
            }
          />
        </div>
      ))}
      {!readOnly && (
        <Button variant="outline" onClick={addRow}>
          {t("mygame.addItem")}
        </Button>
      )}
    </SectionCard>
  );
}
```

`SectionCard` here is the plugin's local kit (`kit/ui-helpers.tsx` in the
sandbox): a card wrapper with a title and `data-testid`, **without** edit or
save buttons — edit mode is global, so per-block pencils and floppies are gone.
A new game copies the sandbox `kit/` and `sections/` shape rather than the
3,000-line sheet of an older edition.

#### Conformance template

An edition keeps two guards next to its other tests (the sandbox is the
reference implementation):

- `tests/unit/section-sdk.test.ts` — a static scan of `sections/*.tsx`,
  `sheet.tsx` and `kit/*`:

  ```ts
  const allFiles = [...sectionFiles().map(read), read("sheet.tsx")];
  it("does not contain the removed per-block API", () => {
    for (const text of allFiles) {
      expect(text).not.toMatch(/\bEditSaveBar\b/);
      expect(text).not.toMatch(/\buseSheetSave\b/); // 2.0 uses useSheetSaveRegistry
      expect(text).not.toContain("showEditButtons");
      expect(text).not.toContain("onEditingChange");
      expect(text).not.toContain("setHasUnsavedChanges");
      expect(text).not.toMatch(/\bis[A-Z]\w*Editing\b/);
      expect(text).not.toContain("edit-button");
      expect(text).not.toContain("save-button");
    }
  });
  it("editable sections read editMode and the sheet saves through the registry", () => {
    for (const name of editableSections) {
      expect(read(`sections/${name}`), name).toContain("editMode");
    }
    expect(read("sheet.tsx")).toContain("useSheetSaveRegistry");
    expect(read("sheet.tsx")).toContain("saveAll()");
  });
  ```

  It also asserts that Add buttons are hidden only by `readOnly` (not by
  `editMode`) and that modal editors stay outside the rule.

- `tests/unit/sdk-render.test.ts` — a behavioural test on jsdom + RTL
  (`// @vitest-environment jsdom`): mount the section under the real
  `CharacterContext`, `SheetSaveRegistryProvider` and `LanguageProvider`, then
  check view mode has no editable fields, a quick action writes immediately in
  view, Add in view turns edit mode on and creates a row, the autosave pause
  writes once, `saveAll()`/`discardAll()` send or reset, and `readOnly` hides
  Add. The shared harness is `@tests/support/sdk-dom`:

  ```ts
  // @vitest-environment jsdom
  import { act, cleanup, renderHook } from "@testing-library/react";
  import { afterEach, describe, expect, it, vi } from "vitest";

  import { useSectionDraft } from "@/hooks/use-section-draft";

  import { registryWrapper } from "@tests/support/sdk-dom";

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("saves after the pause and clears dirty", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const save = vi.fn();
    const { result } = renderHook(
      () => useSectionDraft({ source: "a", syncKey: "s1", save }),
      { wrapper: registryWrapper() },
    );
    act(() => result.current.setDraft("b"));
    expect(result.current.dirty).toBe(true);
    act(() => vi.advanceTimersByTime(700));
    expect(save).toHaveBeenCalledWith("b");
    expect(result.current.dirty).toBe(false);
  });
  ```

Host tests for the same contract live in `tests/unit/sdk-*.test.ts` and
`tests/unit/plugin-sdk-surface.test.ts`; see [testing.md](testing.md).

## Manifest

Authoritative JSON Schema: [`src/games/plugin.schema.json`](../src/games/plugin.schema.json).
Validated by `scripts/plugins/generate.mjs` (Ajv) on every generation/verify.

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
  "ui": {
    "slots": [
      "HeaderActions",
      "HeaderSubtitle",
      "CompactNav",
      "BulkEditor",
      "CardSummary",
      "HouseRulesDialog"
    ],
    "entry": "ui.ts"
  },
  "derive": { "entry": "index.ts#deriveCharacter" },
  "derived": ["skills[].training.skilled", "skills[].training.plus10"],
  "migrations": [],
  "tests": { "conformance": ">=1" }
}
```

Rules:

- `manifestVersion` is the manifest format understood by the host (`3`,
  `PLUGIN_MANIFEST_VERSION`); any other value fails generation with
  `manifestVersion N: хост понимает 3`.
- `id` equals the folder and the sheet `systemId`; `version` is semver.
- `order` is the display position of an edition and must be **unique across all
  plugins**; a duplicate fails the generator (`validateCollection`), not just
  the sort. The family order lives in `game.order` and is unique per family.
- `name`/`description` are the display source (admin, wizard); they declare at
  least one of `en`/`ru` and may carry extra locales. Other strings live in
  `i18n/<locale>.json`. `tags` are stored but not shown in UI (D15).
- `game` is the family block (D17): every edition of one `gameId` declares the
  same `id`/`order`/`name`/`description`; the generator fails on mismatch.
  These fields are the only source of the game list and of its UI labels.
- Entry points are `<file>#<export>`. `entry.module` points at the module
  object; `demo`/`export`/`derive` and migration steps at functions. The
  generator checks the files, the conformance test checks the exports against
  the module namespace.
- Exports are checked by `npm run deadcode:check`: an export that nothing
  references (and that `plugin.json` does not name) fails the gate. The public
  surface of a plugin is its manifest entry points plus what host code imports;
  everything else stays private.
- `derive` and `derived` come in pairs: a declared entry point without a field
  list (or the other way round) fails the generator. Paths use `[]` for array
  items (`skills[].value`); every declared path must exist in the sheet.
- `sheet.mode` is currently `"custom"` only; the plugin owns its React sheet and
  form (D3).
- `schema.ts` is the only description of sheet fields the host has (OpenAPI is
  generated from it), so numeric and text domains must be **bounded in zod**
  (`min`/`max`/`length`): the negative conformance check
  (`plugin-conformance.test.ts`) saves an out-of-range value and expects the
  schema to reject it. A schema without bounds accepts `stats.might: 999`.
  The top-level object must be **`z.looseObject`**: the host stores service
  fields (`userId`, timestamps) that are not part of your type, and a strict
  `z.object` strips them when the sheet is written.
- `i18n` is a locale map (`"en": "i18n/en.json"`): declare at least one of
  `en`/`ru`, extra locale codes are validated. It may point at `.json`
  (preferred, D13) or `.ts` (legacy). Every declared locale must expose the same
  key set.
- `ui.entry` is a module exporting `uiSlots: GameUiSlots`; it is loaded lazily
  (dynamic import) so React components never enter the shared bundle.
- `systemId` is the only sheet discriminant. `aliases` and the
  `gameSystem`/`edition` resolver are removed: a sheet without `systemId`, or
  with an unknown id, opens read-only with the `plugin_missing` banner and is
  never guessed from a game name (ADR 0013, D52).
- `pluginApi` is the Plugin API range checked by the generator;
  `dependencies.host` mirrors it for older manifests/UI and is kept in sync.
  `dependencies.plugins` is reserved (D14).
- `migrations` is the apply order of **future** steps. An empty chain
  (`migrations: []`) is the baseline: `schemaVersion` is the minimum the runtime
  reads, and no sheet is migrated on read or at startup. A non-empty chain
  starts at `schemaVersion` minus its step count, runs consecutively by one and
  ends at `schemaVersion`; the generator enforces it. A step points at a
  function in the module and may declare `removes: [...]` — the top-level fields
  it deletes on purpose. The baseline itself was reached by the offline
  `data:upgrade` ([ADR 0013](adr/0013-data-baseline.md)).
- `tests.conformance` is metadata for CI/admin, never executed at runtime (D7).

## Game families and the generated list

- A game family is defined **only** by the `game` blocks of manifests. The
  generator emits three files: `registry.generated.ts` (editions),
  `i18n.generated.ts` (module dictionaries plus `games.generated.<id>.*`
  labels) and `games.generated.ts` (family list). Core has no hand-written
  list of games.
- Adding or removing a game/edition = add/remove the folder + `plugin.json`,
  run `npm run plugins:generate`, then `npm run verify` and rebuild. No core
  edits are needed; `npm run plugins:check` (part of verify) fails on drift.
- The registry is **build-time** (D1): `npm start` serves the compiled `.next`
  output, so regenerate before the build, not at server start. The same applies
  to dictionaries and the family list.
- The registry has two layers (PERF2, transition period): synchronous manifests
  (`listPluginManifests`, `getPluginManifest`) and the lazy engine
  (`generatedPluginLoaders` → `loadGameModule`/`getGameModuleAsync`), which
  loads the module, schema and derive chunk on demand. Sync `getGameModule` is
  valid only after the engine was loaded in the same server request; pages and
  API routes that need the engine should await the async loader.

## Module contract

`GameModule<TCharacter>` ([`src/games/types.ts`](../src/games/types.ts)) — see
[game-modules.md](game-modules.md#contract) for the field table. Key points:

- `createDefaults()` / `createDemo()` return drafts without `id`.
- `normalize(raw, options)` — **required.** Idempotent normalization of the
  current sheet (coerces types, keeps values); with `options.applyDefaults` it
  also fills missing structures (import path). Every registered plugin must
  expose it as a function (`plugins-registry.test.ts`). It does not migrate
  older schema versions: the runtime reads the baseline only, and old files are
  converted offline by `npm run data:upgrade`
  ([data-storage.md](data-storage.md#data-baseline)).
- `merge(target, source, config)` — **required.** Import merge; the host only
  checks that both sides are the same edition. Same gate as `normalize`.
- `validate(character, issues)` — **optional.** Cross-field game invariants that
  the zod schema cannot express (for example, one skill must not occupy two
  rows). The host calls it after `schema`/`normalize`/`derive` on creation and
  save; a violation answers `400 invalid_invariant` with `{ path, message }`
  entries. Only new violations are rejected: a sheet that already breaks the
  rule still saves as long as the patch does not worsen it.
- `derive` — optional pure function that recomputes derivative fields from the
  primary ones (`index.ts#deriveCharacter`). It is declared in the manifest as
  an entry point plus an explicit `derived` list of field paths, and the host
  calls it when a sheet is written, so a document saved by any client stays
  consistent (`level: 5` always comes with `proficiencyBonus: 3`). The same
  function is what the plugin itself calls on the client: formulas live in one
  place. Requirements: no input mutation, idempotent, no `schemaVersion`
  change, no fields added or removed at the top level, no dependence on key
  order. `tests/unit/plugins-derive.test.ts` enforces all of them for every
  discovered plugin.
- `findEmbedded` / `updateEmbedded` — optional nested entities (D&D companions)
  addressed by a virtual id (`companion-*`); the core only knows the id format.
- `partySummary(character)` (SDK 1.7, extended in 1.8 and 1.9, optional) — the
  table showcase: up to three vitals (`{ id, labelKey, value }`) and up to five
  conditions (`{ id, labelKey, value?, tone?, title? }`). `healthVitalId` (SDK
  1.9) names the vital the host treats as health: the public screen draws its
  HP bar and token ring from it (`hp` for D&D, `wounds` for Dark Heresy). For the subtitle use
  `subtitleParts` (SDK 1.8) — an array of translatable facts
  (`{ labelKey?, valueKey?, value? }`) joined with `·` by the host, e.g.
  `Адептус Механикус · Мудрец`; the older `subtitleKey`/`subtitleValues` pair
  stays for plain templates. Labels are keys of the plugin dictionary; the
  host translates them with `tUnsafe`. `title` on a condition is free text for
  the tooltip (for example, the full list behind a “+N” overflow badge). The contract has no
  `initiative` field (turn order belongs to the display phase). The table's
  roster endpoint calls it server-side from the sheet it already reads, so a
  plugin without the hook still renders the visit card. Gate:
  `tests/unit/parties-party-summary.test.ts`.
- `ui` is not set on the module object anymore — slots live in `ui.ts`.
- `history` (SDK 1.1, optional) — `labels` (`path → i18n key`), `collections`
  (array path → title key), `itemLabelFields` (item fields used as the history
  label and when rendering an object value), `valueLabels` (code → key), an
  optional `formatValue(path, value, t)` for values that need a parser (arrays
  of ids, nested objects, enums) and `tokens` (yes/no, quest/item status keys).
  All keys must live in the module dictionary; shared sheet/quest fields may
  use the documented `HISTORY_SHARED_KEYS` allowlist. Unknown paths fall back
  to a humanised path; unknown values fall back to a readable representation.

## UI slots

The host renders a slot when it is present and a neutral fallback otherwise, so
no branching on a game name is needed in the core (D11).

| Slot               | Shape                                                 | Host place      |
| ------------------ | ----------------------------------------------------- | --------------- |
| `HeaderActions`    | component `{ character, isCompactView, isPhoneView }` | sheet header    |
| `HeaderSubtitle`   | `(character, t) => string`                            | header subtitle |
| `CompactNav`       | `(character) => { id, labelKey, icon }[]`             | mobile sidebar  |
| `BulkEditor`       | `BulkEditorTable[]` (data, see below)                 | `/stats-editor` |
| `CardSummary`      | `(character, t) => { text, badgeVariant? }`           | dashboard card  |
| `HouseRulesDialog` | component `{ characterId, open, onOpenChange }`       | rules dialog    |

The sheet itself is loaded lazily (`components.loadSheet` = dynamic import) and
wrapped in `Suspense` + `ErrorBoundary`: a render error shows the _sheet
unavailable_ card, while the header, dialogs and JSON export keep working. The
sheet receives `ref: SheetHandle` and must implement `saveAll()` as a flush of
its save registry: `saveAll: () => registry.saveAll()`. The host calls it before
modal editors (Notes, Journal), before guarded navigation (History, Share), and
on a save from the exit dialog.

### Bulk editor (`/stats-editor`)

`ui.BulkEditor` is an array of tables; the host owns the page, tabs, edit state
and save buttons:

```ts
interface BulkEditorTable<T> {
  id: string;
  tab: {
    id;
    labelKey;
    order;
    showCount?;
    saveAllLabelKey;
    saveAllDoneKey;
    emptyKey?;
  };
  order: number; // card order inside the tab
  titleKey: string;
  descriptionKey: string;
  editionNameKey?: string; // «Dark Heresy · 1st Edition (3)»
  minWidth: number;
  gridTemplate?: string;
  gap?: 1 | 2;
  saveOneKey: string;
  columns: { key; labelKey; type?; min?; max?; value(character) }[];
  apply(character, values): Partial<T>;
}
```

`stats` is a shared tab; vitals tabs are per game/edition. Values are unioned
across columns for the save patch — the host never inspects game mechanics.

## Sheet and form

`sheet.tsx` — a client component with the props of `GameSheetProps<T>` and a
`ref` to `SheetHandle`:

```tsx
export const MySheet = React.forwardRef<
  SheetHandle,
  GameSheetProps<MyCharacter>
>(({ character, isCompactView, isPhoneView, activeCompactSection }, ref) => {
  // The sheet's saveAll is a flush of the registry: sections register their
  // drafts and aggregates there; the host calls it on exits and modal opens.
  const registry = useSheetSaveRegistry();
  React.useImperativeHandle(ref, () => ({
    saveAll: () => registry.saveAll(),
  }));

  // `isCompactView` — one column toggled from the header: panels stack,
  // type and spacing stay normal. `isPhoneView` — the phone presentation:
  // rail, one section per screen, pinned bands. Hide sibling sections only
  // by `isPhoneView`; hiding by `isCompactView` would hide half the sheet in
  // the tablet/desktop compact view.
  return (
    <div className={isCompactView ? "is-compact" : undefined}>
      <div hidden={isPhoneView && activeCompactSection !== "info-section"}>
        <InfoSection character={character} />
      </div>
    </div>
  );
});
```

Sections (`sections/*.tsx`) and accordions are ordinary React; use the host UI
kit (`@/components/ui/*`), `useTranslation()`, `editMode` from the context and
the autosaving hooks above. A section never keeps its own `saveAll` or
imperative handle: the registry is the single list of dirty drafts.

### Local kit

When several sections repeat the same row, field, collapsible header or
sheet-specific control, keep them in `kit/` next to the sheet. `kit/index.ts`
is the only entry sections import from; when a primitive needs the sheet's
density scale (for example `tiny 16 / micro 20 / compact 24 / base 28 /
control 32`, exported as `SHEET_HEIGHTS` by the DH and D&D kits), it moves into
a `kit/tokens.ts` file that the primitive actually imports. The kit composes
the host components and `ui.theme` tokens; it must not fork them, add its own
colour variables or import another game.

**Counters are not a local kit primitive.** Numeric ± counters use the shared
core `Stepper`/`StepButton` (`src/components/ui/stepper.tsx`, kit id `stepper`:
24 px visible square, 16 px icon, 24 px desktop / 40 px phone hit) through
`@/components/ui/stepper`, not a per-game `PointsStepper` or `MicroButton`.
`MicroButton` stays for removal and icon actions. `ui-contract.md` («Steppers
(sheet counters)») is the standard; `tests/unit/kit-parity.test.ts` keeps the
DH1/DH2 kits aligned.

**Notes and Add are shared too.** Sheet note icons use `NoteButton`
(`src/components/ui/note-button.tsx`, kit id `note-button`: transparent ghost,
`muted-foreground` when empty → the game's `primary` when filled, row 24/40 or
compact 16/32, `data-note-state`) and inline Add uses `AddButton`
(`add-button.tsx`: `editing={false}` outline, `editing` primary,
`data-add-state`), not local copies. The static
`tests/unit/games-ui-standards.test.ts` gate scans `src/games/**` and shared
sheet sections; its icon contrast check covers game `primary`/`muted-foreground`
on `card`/`background` (≥ 3:1; min 4.11:1 for `primary`, `muted-foreground`
≥ 4.98:1). `ui-contract.md` («Notes and Add on sheets») is the standard;
`InfoTip` stays a separate help hint.

The third copy of another pattern moves into the kit — this is guidance, not a
gate for sheet layout. The palette scan in `tests/unit/ui-kit.test.ts` does
walk all of `src/`, including `src/games/**`: raw palette classes,
`hex`/`rgb()`/`hsl()` literals and strong `text-destructive` are rejected there
too, with explicit `ui-kit: allow — <reason>` markers as the only exception.
The height-class, raw-control and kit-registry gates stop at the core, so a
game's own layout sizes are not checked by them; the Rule 10 `text-primary`
gate is core-only as well — its single allowance is the game-themed
`NoteButton` icon (not text; ≥ 3:1, min 4.11:1), while game-sheet text accent
uses are not part of this batch and remain a documented follow-up (about 60
occurrences, mostly large values), even though they use the same core
`--primary` token. The `sandbox` plugin is the reference sample: its `kit/` is
small on purpose and shows the shape a new game should copy. Layout bands in
`sheet.module.css` must be **container queries** (`@container`), not `@media`:
the host shell is laid out in `100/scale vw`, and only the container sees how
much room the sheet actually has at «Масштаб интерфейса» ≠ 100%. If a section is
part of the compact navigation, its `id` must match the `CompactNav` item id: the page
scrolls `main` to exactly that element. The rule is enforced, not assumed — the
mobile scenario `контракт CompactNav` in `tests/visual/basic-pages.spec.ts`
walks the rail buttons (`data-section-id`), checks that every id resolves to a
non-empty element and that it lands in the frame, so a new edition is covered
without test edits.

`create-form.tsx` — receives two optional props: `onCreated(characterId,
completion?)` and `onCancel()`. It reads `useCharacterContext()` (addCharacter),
calls `createDefaults()` and calls `onCreated` after the server created the
sheet. The form renders its own **Cancel** (outline, next to the primary submit)
only when the host passes `onCancel`, as the host wizard does. Navigation
belongs to the host: `onCancel` leaves the wizard without creating a sheet,
`onCreated` replaces to the new sheet, and the header Back arrow is owned by the
host — plugins never import `next/navigation`, draw their own header or register
routes/pages.

`completion` is an optional `CreateFormCompletion` (any game may use it):
`openNotes: true` asks the host to open the new sheet's Notes panel once. The
host removes `?panel=notes` from the URL after opening, so a refresh does not
reopen the panel; that transient parameter is not a Back target — after creation
Back returns to the origin of the wizard (or `/` on a cold entry), not to the
wizard or to the notes query. Core does not inspect game data to decide this —
the plugin knows whether it wrote something worth showing.

The only shared piece of this flow is `@/games/shared/creation-review` (allowed
by the import boundaries): a tab-scoped store of sheets being reviewed after
import, written by the core's import dialog. The banner itself is the edition's
own `creation-review-banner.tsx` — UI and rules are not shared between editions
(D10). Both are opt-in: the plugin decides which fields are required and
supplies the translated strings; a plugin that never calls the helper renders as
before.

## Pattern cookbook (`sandbox`)

The shipped reference plugin is also a starter catalog:
[`src/games/sandbox/PATTERNS.md`](../src/games/sandbox/PATTERNS.md) lists twelve
runnable patterns — sortable collection, one edit mode and section autosave
with `saveAll`/`discardAll` (including empty Add rows), nested entity, derived
values with a manual override, progression journal, structured conditions, note
tabs, create form, creation locks and import review, history labels, JSON/Excel
export, mobile sheet. Each row names the file, the SDK capability it
demonstrates, the test that guards it and how to remove it.

A pattern is one section file (or one small module) behind a flag in
`capabilities.ts`, so a new game copies the folder and deletes what it does not
need instead of cutting code out of a three-thousand-line section. The index is
code: `tests/unit/patterns.test.ts` fails when a row points at a missing file or
a section is absent from the table. `tests/visual.json` declares the sections
the screenshot suite must cover, so the catalog cannot silently lose a pattern's
picture either. `SectionCard` in the sandbox kit is deliberately button-free:
the edit toggle lives in the header, and the card has no per-block pencils or
save floppies.

## i18n

- Dictionaries live in `i18n/<locale>.json` (JSON, D13). A plugin may ship only
  one of the site languages, and may add extra locales.
- All **declared** locales must have the same key set; keys are namespaced
  `<id>.*`. `name`/`description` of the plugin come from the manifest.
- The host merges dictionaries in `src/lib/i18n` from the generated
  `i18n.generated.ts` (dictionaries only — no React/registry imports there).
  For each site language it takes that dictionary, or the other site language
  when the first is not declared; extra locales are stored but not shown.
  Duplicate keys across layers are a startup error.
- `t()` never guesses: a missing key renders as the key itself, so always pass
  the full `namespace.key`.
- Every dictionary key must be referenced by code: each edition's
  `tests/unit/i18n-labels.test.ts` scans static literal keys and template
  prefixes and fails on an unused key. Keys built at runtime are declared
  explicitly in that test's `DYNAMIC_PREFIXES`, so a new dynamic family is
  added together with the code that needs it.

## Tests (conformance)

There is no separate package yet; the conformance set runs in Vitest:

```bash
npm run plugins:conformance
```

`npm run plugins:conformance` runs **only**
`tests/unit/plugin-conformance.test.ts`. The contract is split across several
host suites, and each line below names the file that actually checks it:

| Check                                                                                                                                                                                                                                                    | Where                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated `registry.generated.ts`, `i18n.generated.ts`, `games.generated.ts` match the manifests byte-for-byte                                                                                                                                           | `npm run plugins:check` (`generate.mjs --check`) after generation; the unit suite re-renders `registry.generated.ts`                                                                                                                                                                     |
| Generator output is prettier-clean for any plugin id                                                                                                                                                                                                     | `tests/unit/plugins-generator.test.ts`                                                                                                                                                                                                                                                   |
| Manifest ↔ module: id/gameId/shortCode/order/defaultStatus/schemaVersion, entry points as real named exports, baseline chain semantics                                                                                                                   | `tests/unit/plugins-registry.test.ts`, `tests/unit/plugin-conformance.test.ts`                                                                                                                                                                                                           |
| Defaults and demo pass the module's zod schema; en/ru dictionaries have the same keys; declared UI slots are implemented and non-empty; out-of-range data is rejected (negative TCK); portable JSON round-trip                                           | `tests/unit/plugin-conformance.test.ts`                                                                                                                                                                                                                                                  |
| UI slots are exactly the declared set (no extras), load lazily, `CompactNav` items carry `icon` and full i18n keys                                                                                                                                       | `tests/unit/plugin-slots.test.ts`                                                                                                                                                                                                                                                        |
| Every plugin declares `BulkEditor`; the `stats` tab comes first; table ids are unique and prefixed with the plugin id; every label key exists in both languages; the save patch does not mutate the sheet                                                | `tests/unit/bulk-editor.test.ts`                                                                                                                                                                                                                                                         |
| A copy of the reference fixture under another id passes the folder, collection, registry and module contract (the "folder + manifest is enough" promise)                                                                                                 | `tests/unit/plugin-template.test.ts`                                                                                                                                                                                                                                                     |
| The reference fixture itself implements the module contract                                                                                                                                                                                              | `tests/unit/example-plugin.test.ts`                                                                                                                                                                                                                                                      |
| Manifest examples in `docs/plugin-sdk.md` and `docs/game-modules.md` are schema-valid and follow the baseline chain rule                                                                                                                                 | `tests/unit/docs-manifest-examples.test.ts`                                                                                                                                                                                                                                              |
| The public surface is frozen: runtime/type exports of `plugin-host`/`plugin-api`/`types`, key interface members (`CharacterContextType`, `SectionDraft`, `SectionDraftOptions`, `SheetSaveRegistry`), `PLUGIN_API_VERSION`, schema and boundaries hashes | `tests/unit/plugin-sdk-surface.test.ts` + `tests/unit/fixtures/plugin-sdk-surface.json`                                                                                                                                                                                                  |
| Section SDK conformance per edition: no removed per-block API, sections read `editMode`, Add is gated only by `readOnly`, the sheet saves through the registry, modal editors are exempt                                                                 | `src/games/<id>/tests/unit/section-sdk.test.ts`                                                                                                                                                                                                                                          |
| Behaviour of the SDK hooks/components: autosave pause, `flush`/`reset`, `save → false`, focusout, `saveAll` order and stop-on-false, `discardAll`, `hasDirty`, provider throw, `editMode` defaults/readOnly, exit dialog Save/Discard/Stay               | `tests/unit/sdk-use-section-draft.test.ts`, `sdk-use-section-save.test.ts`, `sdk-registry-provider.test.ts`, `sdk-section-draft-focusout.test.ts`, `sdk-edit-mode.test.ts`, `sdk-character-context.test.ts`; render checks per edition in `src/games/<id>/tests/unit/sdk-render.test.ts` |

### Public surface snapshot

`tests/unit/plugin-sdk-surface.test.ts` compares the live contract with the
committed snapshot [`tests/unit/fixtures/plugin-sdk-surface.json`](../tests/unit/fixtures/plugin-sdk-surface.json):

| Frozen item                                                          | Snapshot key                                                     | Count / value                                                      |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| Runtime exports of `@/games/plugin-host`                             | `hostRuntime`                                                    | 15                                                                 |
| Runtime exports of `@/games/plugin-api`                              | `apiRuntime`                                                     | 12                                                                 |
| Export names of `plugin-host.ts` (values + types)                    | `hostExports`                                                    | 20                                                                 |
| Export names of `plugin-api.ts` (values + types)                     | `apiExports`                                                     | 54                                                                 |
| Export names of `types.ts`                                           | `typesExports`                                                   | 48                                                                 |
| Export names of `plugin-api.constants.mjs`                           | `constantsExports`                                               | 5                                                                  |
| `CharacterContextType` fields                                        | `contextFields`                                                  | 35                                                                 |
| `SectionDraft` / `SectionDraftOptions` / `SheetSaveRegistry` members | `sectionDraftFields` / `sectionDraftOptions` / `registryMethods` | 6 / 5 / 4                                                          |
| `PLUGIN_API_VERSION`                                                 | assertion                                                        | `2.0.0`                                                            |
| SHA-256 of `src/games/plugin.schema.json`                            | `schemaSha256`                                                   | `229cb42a804240f777832a715ed2a3d08c86cda4a3b25f8052607893383c1520` |
| SHA-256 of `scripts/plugins/boundaries.json`                         | `boundariesSha256`                                               | `8e6e741ee51149807980ec77b273ad7591e8e35da8f879e39d2810f08a5ddf76` |

The test also asserts that removed 2.0 names (`EditSaveBar`, `useSheetSave`,
`showEditButtons`, `setShowEditButtons`, `setHasUnsavedChanges`) did not come
back. A failure is a signal to check whether the public contract really changed:
an addition is an intentional snapshot update in the same commit, a removal or
rename is a major change that needs the owner's decision (see
[Versioning](#versioning)).

Host-side behaviour is covered by `tests/unit/game-catalog.test.ts`
(visibility/enabled), `games-api.test.ts` (role matrix, disabled plugin,
admin metadata), `character-system.test.ts` (`systemId`, read-only state) and
the Playwright visual suite.

## Runtime states (catalog)

State is stored in `<data-dir>/settings/game-catalog.json` (v2, D6/D16):

- `visibility` (`published|test|hidden`) — who sees the plugin in creation,
  menus and `/demo`;
- `enabled` — whether it can be used to create new sheets. `false` → hidden
  from creation/menus/demo, existing sheets open **read-only** with a banner,
  JSON export still works (D9). A plugin removed from the build renders as raw
  JSON with export.

`/api/games` exposes the per-role catalog plus a `disabled` id list; the sheet
page uses it to switch to read-only mode.

## API schema

The plugin's `schema` (zod) is the only description of sheet fields the host
has, so the OpenAPI document is generated from it: `Sheet_<systemId>` is the
stored shape, `SheetInput_<systemId>` the request shape, and the `schemaVersion`
in each component description comes from your manifest. Changing `schema.ts`
without bumping `schemaVersion` is therefore visible in `/api/docs`, and
`tests/unit/openapi.test.ts` fails if a demo sheet stops matching the published
schema.

## Troubleshooting

The generator prints Russian diagnostics (repository convention; the code, test
names and tool messages are Russian, these pages are English). The most common
ones:

| Message                                                                                            | Cause                                                     | Fix                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `id "x" не совпадает с именем папки "y"`                                                           | The folder name and `plugin.json#id` differ               | Rename the folder or the manifest `id`; they are one `systemId`                                                                 |
| `i18n: нужна хотя бы одна из локалей en или ru (SDK 1.3)`                                          | The `i18n` map declares only extra locales                | Declare `en` and/or `ru`; extra locales are allowed on top                                                                      |
| `manifestVersion 2: хост понимает 3`                                                               | The manifest still declares the 1.x format                | Set `manifestVersion: 3`; see [Migration from 1.x to 2.0](#migration-from-1x-to-20)                                             |
| `pluginApi ^1.0.0: хост предоставляет 2.0.0`                                                       | The declared range does not include the host's Plugin API | Use `^2.0.0` (or another supported 2.x form); update `dependencies.host` as well                                                |
| `Неподдерживаемый диапазон pluginApi: "…"`                                                         | An unsupported range form                                 | Use `*`, `2.0.0`, `^2.0.0`, `~2.0.0` or `>=2.0.0`; `^0.x` is rejected                                                           |
| `migrations: N шагов не помещаются в schemaVersion M — первый шаг должен начинаться с версии >= 1` | A non-empty chain is longer than the declared version     | A baseline has `migrations: []`; a future chain starts at a version >= 1, so either drop the steps or raise `schemaVersion`     |
| `migrations: ожидался шаг с N, найден с M`                                                         | A gap in a non-empty chain                                | The chain starts at `schemaVersion` minus the step count; the first `from` is that baseline                                     |
| `migrations: шаг N должен вести в N+1, а не в M`                                                   | A jump (`4 → 6`)                                          | Split the step; each one moves exactly one version                                                                              |
| `migrations: цепочка заканчивается на N, а schemaVersion = M`                                      | The chain and the manifest disagree                       | The last `to` must equal `schemaVersion`                                                                                        |
| `migrations: ...` on a plugin with `migrations: []`                                                | —                                                         | An empty chain is the normal 2.0 baseline and never triggers these errors; only a non-empty chain is validated                  |
| `дублирующийся id` / `дублирующийся order`                                                         | Two plugins share an id or the display order              | Make `order` unique across plugins                                                                                              |
| `блок game отличается`                                                                             | Editions of one `gameId` declare different `game` blocks  | Copy the same `id/order/name/description` into every edition                                                                    |
| `<field>: файл не найден (path#export)`                                                            | An entry point points at a missing file                   | Fix the path; it must stay inside the plugin folder                                                                             |
| `entry.module должен содержать имя экспорта`                                                       | `entry.module` is a bare file                             | Write `index.ts#<id>Module`                                                                                                     |
| `✗ src/games/registry.generated.ts устарел`                                                        | A manifest changed without regeneration                   | Run `npm run plugins:generate`; the files are generated on `npm ci`, `predev`, `prebuild`, `pretest` and are not tracked in git |
| `prettier --check` warns about a generated file                                                    | A generator bug, not a formatting nit                     | Do not hand-format: fix `renderRegistry` and add the case to `plugins-generator.test.ts`                                        |

## Theming (`ui.theme`)

1.4 lets a plugin give its own sheet a restrained theme without touching the
core. It is data in the manifest, not code and not selectors:

```json
"ui": {
  "slots": ["HeaderActions"],
  "entry": "ui.ts",
  "theme": {
    "tokens": {
      "light": { "primary": "18 62% 40%", "radius": "0.25rem" },
      "dark": { "primary": "18 62% 58%" },
      "warm": { "primary": "18 64% 38%", "background": "32 30% 93%" }
    },
    "font": "fonts.ts#pluginFont"
  }
}
```

- The token list belongs to the host: `background`, `foreground`, `card`,
  `card-foreground`, `primary`, `primary-foreground`, `accent`,
  `accent-foreground`, `muted`, `border`, `ring`, `radius`
  (`GAME_THEME_TOKENS` in `src/games/types.ts`, mirrored by
  `plugin.schema.json`). An unknown token fails generation.
- Colour values are HSL triplets (`8 70% 45%`), exactly like `globals.css`;
  `radius` is a length (`0.25rem`, `4px`, `0`).
- Declare `ring` in every mode that declares `primary`: the focus ring is part
  of the edition palette, otherwise inputs on the sheet and in the overlays keep
  the host blue. `tests/unit/game-theme.test.ts` enforces it for every shipped
  plugin (DH1, DH2, D&D and sandbox all pass).
- `tokens.light`, `tokens.dark` and `tokens.warm` are independent: the host
  renders `[data-system="<id>"]` for the light set, `html.dark
[data-system="<id>"]` for the dark one and `html.warm
[data-system="<id>"]` for the warm one (`src/lib/game-theme.ts`). A missing
  set or token keeps the host value in that mode. `warm` is optional: without
  it the light set keeps applying in the warm mode, so old manifests do not
  change. Declare all three if the sheet should look themed everywhere.
- The scope is the sheet page: header plus `<main>` (and the shared, read-only
  page). Overlays opened from the sheet — dialogs, sheets, popovers, selects and
  tooltips, including plugin dialogs composed from the host kit — get the same
  `data-system` through a host context, so the palette applies there as well.
  The dashboard, settings, admin and overlays opened from them never see the
  tokens. Without a theme the host renders the page exactly as before.
- `font` (optional, 1.4) is an entry point exporting a `PluginFont` — the
  shape `next/font/local` returns (`variable`, `className`), or just
  `{ className }`. The generator emits a lazy loader in
  `generatedFontLoaders`; the host applies the returned class on the same
  wrapper and sets `data-font-ready` once it is applied. If the chunk fails,
  the wrapper keeps the host fonts. Titles of overlays opened from the sheet
  also carry the host `font-headline` class, so one rule in the plugin CSS —
  `[data-system='<id>'] .font-headline { font-family: '…' }` — styles both the
  sheet headings and the dialogs/sheets.

A static `woff2` is not an npm dependency: keep the used subsets and the
`OFL.txt` license in the plugin's `assets/`. Declare both subsets in the game's
CSS module with one family; the Cyrillic face is limited by `unicode-range`, so
the files load with the sheet chunk, not with every page:

```css
/* src/games/<id>/sheet.module.css */
@font-face {
  font-family: "<PluginFont>";
  src: url("./assets/<font>-latin.woff2") format("woff2");
  font-weight: 600;
  font-display: swap;
}
@font-face {
  font-family: "<PluginFont>";
  src: url("./assets/<font>-cyrillic.woff2") format("woff2");
  font-weight: 600;
  font-display: swap;
  unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
}
```

```ts
// src/games/<id>/fonts.ts
import type { PluginFont } from "@/games/plugin-api";

export const pluginFont: PluginFont = { className: "<id>-theme-font" };
```

- The class must be non-empty: the host marks the wrapper with
  `data-font-expected` from the manifest and with `data-font-ready` once the
  class is applied; the plugin's CSS decides where the family applies.
- Two subsets, one family: a Latin-only file silently falls back to the host
  face in Cyrillic, so both `en` and `ru` need a face with Cyrillic coverage.
- `next/font/local` is allowed by `scripts/plugins/boundaries.json` (the rest of
  `next/*` is not), but Turbopack hoists the CSS and preload links of a font
  module imported from a lazy chunk into every page. Prefer `@font-face` in the
  game's CSS module when the font belongs to the sheet only.
- Visual tests wait for `data-font-expected` → `data-font-ready` **and**
  `document.fonts.ready`: the ready attribute arrives when the chunk is
  applied, the `woff2` may still load, and a screenshot taken earlier keeps the
  host face.
- DH1, DH2, D&D 5e and sandbox are the shipped games that declare `font`;
  `tests/fixtures/example-plugin` still covers the object shape on its own.

The core cannot be reached from a theme: there is no way to pass CSS, class
names or selectors. `tests/unit/game-theme.test.ts` checks the CSS generator
and that the schema token list matches the types.

## Versioning

There are five separate axes; a bump on one does not move the others.

| Axis            | Where it lives                                                                                         | Current value                                              | When it changes                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| App             | `package.json#version`                                                                                 | `0.60.0`                                                   | Owner's release rules in [development.md](development.md#versions-and-changelog)               |
| Plugin API      | `PLUGIN_API_VERSION` in `src/games/plugin-api.constants.mjs`; `plugin.json#pluginApi` declares a range | `2.0.0` / `^2.0.0`                                         | Additive export → minor; deprecation warns ≥ 1 minor; removal/rename → major (D56)             |
| Manifest format | `PLUGIN_MANIFEST_VERSION` + `plugin.schema.json`                                                       | `3`                                                        | A breaking manifest schema change increments the integer                                       |
| Sheet format    | `plugin.json#schemaVersion` + `schema-version.ts`                                                      | baseline `4` (dnd5e), `11` (dh1), `9` (dh2), `5` (sandbox) | Only when the stored shape changes; `migrations: []` means the new version is the new baseline |
| Plugin          | `plugin.json#version`                                                                                  | each plugin's own semver                                   | Any change inside `src/games/<id>/`; one minor per release                                     |

- `pluginApi` accepts only these range forms: `*`, exact `2.0.0`, `^2.0.0`,
  `~2.0.0`, `>=2.0.0`. Anything else (`>2.0.0`, `<2.0.0`, `<=3.0.0`, `=2.0.0`,
  `2.x`, `>=2.0 <3`, `^0.x.y`) fails generation with an explicit error instead
  of being silently reinterpreted; `^` is defined for major >= 1 only, because
  npm's `0.x` caret means something else. The check runs at generation time
  (`npm run plugins:check`), so an unsupported range cannot reach a build.
  `dependencies.host` mirrors `pluginApi`; the generator compares both.
- `schemaVersion` is the baseline minimum the runtime reads. The baseline was
  reached by the offline `npm run data:upgrade` ([ADR 0013](adr/0013-data-baseline.md));
  the runtime does not migrate sheets on read or at startup. Future steps,
  if a plugin declares them, start at `schemaVersion` minus the step count, run
  consecutively by one and end at `schemaVersion`; an empty `migrations` chain
  is the normal baseline and is not an error.
- `version` is the plugin's own semver, shown in admin. Keep the plugin's own
  `CHANGELOG.md` next to `plugin.json`; the root changelog is for the app and
  the Plugin SDK. See [development.md](development.md#versions-and-changelog).

### Version and deprecation policy (2.x)

- **2.x is additive only.** Adding an export, an optional manifest field or an
  optional hook is a minor (`2.1.0`); a new required field or changed semantics
  is a major.
- **Deprecate before removing.** A deprecated export or field keeps working,
  carries a warning in the docs and `@deprecated` in its JSDoc, and stays for at
  least one minor release before it is removed in the next major. The root
  `CHANGELOG.md` records the deprecation and the removal.
- **Removing, renaming or changing the semantics of a public export** requires
  a major version and the owner's explicit decision — this is the same 2.0
  freeze that created the snapshot. External games did not exist at 2.0, so
  the four shipped editions and the fixture migrated in the same wave.
- **The snapshot moves in the same commit as the contract.** Adding to the
  public surface updates `tests/unit/fixtures/plugin-sdk-surface.json`
  deliberately; a failing `plugin-sdk-surface.test.ts` is a stop signal, never
  something to "fix" by weakening the assertion.
- **The Plugin API is not the app version.** `PLUGIN_API_VERSION` is `2.0.0`
  and moves independently of the app version; a 2.1 SDK release may ship in any
  app release. Plugin versions are a third, independent axis.

### Migration from 1.x to 2.0

The 2.0 wave replaced per-block editing and the 1.x legacy data surface. Only
the current contract is accepted; nothing below keeps a compatibility shim.

| 1.x                                                                                                                       | 2.0                                                                                                        | What to do                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `manifestVersion: 2`, `pluginApi: ^1.0.0`                                                                                 | `manifestVersion: 3`, `pluginApi: ^2.0.0`                                                                  | Update both the manifest and `dependencies.host`                                                                                      |
| `plugin.json#aliases`, `gameSystem`/`edition` resolver                                                                    | `systemId` is the only discriminant                                                                        | Drop `aliases` and the legacy fields; old sheets are converted by `data:upgrade`                                                      |
| `migrations: [{from: 1, to: 2, …}, …]` to the old schema                                                                  | `migrations: []` at the baseline; `schemaVersion` is the baseline minimum                                  | Delete the old chain and set `schemaVersion` to the new baseline; the offline script converts old files                               |
| `matchesLegacyImport` / `legacyImportName` / `convertLegacyImport`, `LegacyImportContext`                                 | removed                                                                                                    | Remove the legacy-import entry and context; `normalize` handles the current sheet and import shape only                               |
| `showEditButtons` / `setShowEditButtons`                                                                                  | `editMode` / `setEditMode`                                                                                 | Read `editMode` from `useCharacterContext()`; the default is `false`; a guest share is always `readOnly: true` with `editMode: false` |
| `EditSaveBar` / `EditSaveBarProps`                                                                                        | removed; one host toggle + `SheetUnsavedDialog`                                                            | Delete per-block edit/save bars; sections read `editMode` and save through the draft hooks                                            |
| `useSheetSave`                                                                                                            | `useSectionSave(active, save)` for aggregates; `useSectionDraft` for a single draft                        | Move each draft to `useSectionDraft`; keep an aggregate callback only where one patch combines several drafts                         |
| `useSectionDraft`: `saving`, `autoRegister` options/fields                                                                | `{source, syncKey, save, syncOnSource?, autoSaveMs?}` → `{draft, setDraft, setPatch, dirty, flush, reset}` | Registration is automatic; `autoSaveMs` defaults to `700`; `save` returning `false` keeps dirty                                       |
| `useSheetSaveRegistry`: old `{register, saveAll}`                                                                         | `{register, saveAll, discardAll, hasDirty}`                                                                | `SheetHandle.saveAll()` calls `saveAll()`; `discardAll()` resets drafts and empty Add rows; `hasDirty()` drives the exit dialog       |
| `onEditingChange`, `setHasUnsavedChanges`, local `is*Editing`                                                             | `editMode` + registry `hasDirty`                                                                           | Delete the local edit flags and callbacks; `hasUnsavedChanges` is derived from the registry                                           |
| section-local `SectionHandle` / `EditSaveButton`                                                                          | removed (section 1.15 already dropped them)                                                                | The sheet holds the only `SheetHandle`; sections hold no ref                                                                          |
| `ConditionsList` add only in block edit                                                                                   | Add works in view and edit (hidden for `readOnly`)                                                         | Keep the plugin dictionary labels; the host component owns Add/Remove                                                                 |
| legacy sheet fields (`gameSystem`, DH1 `advancedPath`/`alternatePath`, `migratedFrom*`, `originalFirebaseId`, `email`, …) | removed from types, schemas, export and portable JSON                                                      | Move data into the baseline shape (`rankChoices` for DH1); export is `5.0` only                                                       |

Steps for a plugin author:

1. Update the manifest (`manifestVersion: 3`, `pluginApi: ^2.0.0`,
   `migrations: []`, baseline `schemaVersion`; delete `aliases`).
2. Remove legacy-import exports/context, legacy fields and old normalization
   branches; keep `normalize`/`merge` for the current shape.
3. Replace `showEditButtons`/`EditSaveBar`/`useSheetSave`/local `is*Editing` in
   sections and the sheet with `editMode` + `useSectionDraft`; register
   aggregates with `useSectionSave`.
4. Make `SheetHandle.saveAll()` call `registry.saveAll()`; move Add buttons out
   of the edit gate (hide only for `readOnly`) and filter empty rows in `save`.
5. Update the section conformance test (`section-sdk.test.ts`), the behavioural
   test (`sdk-render.test.ts`) and the SDK snapshot if a public export changed.
6. Bump the plugin's own version and add a dated entry to its `CHANGELOG.md`.

The four shipped editions (`dh1`, `dh2`, `dnd5e`, `sandbox`) and
`tests/fixtures/example-plugin` are the worked examples: see their
`section-sdk.test.ts` / `sdk-render.test.ts` and the fixture's `sheet.tsx`.
