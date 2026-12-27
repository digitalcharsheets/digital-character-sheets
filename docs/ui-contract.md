---
title: "UI contract: palette and statuses"
description: "Core UI palette: light/dark/warm tokens, surfaces, fields, borders and status families"
---

# UI contract: palette and statuses

This page is the implementation contract for the core UI: palette and status
families, typography, the component scale, touch targets, mobile windows,
steppers and sticky layers. Use it together with
[architecture.md](architecture.md) (shell, `PageHeader` and widths),
[ui-kit.md](ui-kit.md) (the full component inventory generated from
`kit.registry.ts`) and [testing.md](testing.md) (visual proof): a new badge,
alert, button, field or page must use these tokens, not a local colour.

The agreed board is served with the app:

- [Open the palette board](/ui/theme-palette.html)
- [PNG reference](/ui/theme-palette.png)

![Light, dark and warm themes, mobile windows, steppers and sticky rules](/ui/theme-palette.png)

## When this contract applies

- Any new page, card, dialog, alert, toast, badge, form field, table, counter,
  stepper, note icon, «Add» button, banner or sticky layer.
- Any change to `src/app/globals.css`, `tailwind.config.mts`, `Alert`, `Badge`,
  `Toast`, `Button`, `Input`, `Select`, `Card`, `Dialog`, `Checkbox`, `Switch`,
  `Stepper`/`StepButton`, `NoteButton`, `AddButton`, `PageHeader`, the dashboard
  grids or the board (`public/ui/theme-palette.{html,png}`).
- Any light/dark/warm or width change: a token change is never “just CSS” — it
  needs the three themes and the visual matrix.

A UI task is not done until the tokens below are used, the contrast test is
green, and the visual baselines are updated deliberately.

## Rules

1. **Tokens only.** No raw `bg-green-*`, `text-emerald-*`, `border-amber-*`,
   `bg-red-*` for statuses. Success/warning/info/danger are semantic families.
2. **Three themes are equal.** Every token exists in light, dark and warm; a
   component must not look “off” in any of them. The default follows the system
   light/dark preference; System resolves to one of those two, while warm is
   always an explicit choice.
3. **Soft + strong.** Alerts/toasts/badges use `*-soft` background and
   `*-soft-foreground` text; icons and emphasis use the strong `success`,
   `warning`, `info`, `destructive`.
4. **Borders are visible.** `--input` is at least 3:1 against `--card` and
   `--background`; focus uses `--ring` at least 3:1 against `--background`.
5. **Text is readable.** Normal text is at least 4.5:1; `muted-foreground` is
   for secondary text, never for the only label of a control.
6. **No colour-only meaning.** A status always carries text; an icon is added
   where the surface has room for it (alerts, toasts). A badge never encodes
   state by fill colour alone.
7. **Shell and heading.** Page width and one `h1` follow
   [architecture.md](architecture.md#page-shell-and-widths); narrow columns are
   centered (D35).
8. **Change is paired.** If a value changes, update this page, the palette
   board (`npm run ui:palette`), `globals.css`, the kit page when the inventory
   changes (`npm run ui:kit`) and the contrast test in the same change.
9. **Danger text is not a fill.** Text and icons on any surface use
   `destructive-soft-foreground`; the strong `destructive` is a fill for
   buttons and dots. A literal `text-destructive` class is a defect — the
   color gate rejects it.
10. **Accent text on a card is soft.** Accent links, icons and text on `--card`
    / `--background` / `bg-primary/10` use `text-primary-soft-foreground`,
    never `text-primary`: `primary` on a card is only 2.78:1 in dark. The
    contrast matrix pins the `primary-soft-foreground/card` pair (9.38 / 9.54 /
    9.94 in light / dark / warm); Connect links, the Connect address and the
    «Saved» badges use it. A bare `text-primary` in core production code fails
    the Rule 10 gate (`tests/unit/ui-rule10.test.ts`), and the visual a11y suite
    covers dark and warm for `/terms`, `/privacy` and a wizard done-step; see
    [Rule 10 gate](#rule-10-gate).
11. **Help hints are popovers, not hover titles.** Long inline explanations
    that would inflate a row use `InfoTip` (see [Components](#components)):
    a native icon `Button` with `aria-label` and `aria-haspopup="dialog"` that
    opens a `role="dialog"` popover with the same accessible name; click/tap
    and Enter/Space open it, Esc and an outside click close it and return focus
    to the icon, and the text is not in the DOM until opened.
12. **Only navigation is sticky.** The app header and the legal document TOC
    are the only sticky layers; `AccessPanel` and every status banner stay in
    flow or are fixed (see
    [Banners, sticky and fixed layers](#banners-sticky-and-fixed-layers)).
13. **Counters are one component.** Numeric «−/+» controls use `Stepper` /
    `StepButton` (24 px visible square, 16 px icon, 24 px desktop hit / 40 px
    phone hit), never a capsule or a 40×40 outline square (see
    [Steppers (sheet counters)](#steppers-sheet-counters)).
14. **Phone windows are one column.** Below 768 px the dashboard tables and
    characters are one column with compact action tiles; 234 px cells and 2/3
    columns start at `md` (see
    [Mobile windows](#mobile-windows-dashboard-tables-and-characters)).
15. **Sheet notes and «Add» are one component each.** A note icon is
    `NoteButton` (transparent ghost; `muted-foreground` when empty, the game's
    `primary` when filled; row 24/hit 40 or compact 16/hit 32); an inline Add is
    `AddButton` with an explicit `editing` (view `outline`, edit `primary`),
    never `Button`/`MicroButton`/`TinyIcon`; `InfoTip` stays a separate help
    hint (see [Notes and Add on sheets](#notes-and-add-on-sheets)).

## Surfaces, fields and borders

| Role              | Token                       | Light         | Dark          | Warm          |
| ----------------- | --------------------------- | ------------- | ------------- | ------------- |
| Page background   | `--background`              | `240 18% 94%` | `228 10% 11%` | `38 38% 92%`  |
| Body text         | `--foreground`              | `228 12% 13%` | `40 8% 96%`   | `28 18% 16%`  |
| Card / popover    | `--card`                    | `240 12% 96%` | `228 9% 15%`  | `38 30% 95%`  |
| Raised list card  | `--card-raised`             | `240 16% 98%` | `228 9% 17%`  | `38 26% 96%`  |
| Secondary text    | `--muted-foreground`        | `228 10% 42%` | `228 8% 64%`  | `28 12% 38%`  |
| Border            | `--border`                  | `235 12% 78%` | `228 8% 30%`  | `35 15% 72%`  |
| Field border      | `--input`                   | `235 10% 55%` | `228 8% 46%`  | `35 12% 52%`  |
| Primary action    | `--primary`                 | `232 53% 50%` | `232 55% 55%` | `232 38% 42%` |
| On primary        | `--primary-foreground`      | `0 0% 100%`   | `0 0% 100%`   | `0 0% 100%`   |
| Secondary surface | `--secondary`               | `240 12% 91%` | `228 8% 20%`  | `38 22% 89%`  |
| On secondary      | `--secondary-foreground`    | `228 12% 13%` | `40 8% 96%`   | `28 18% 16%`  |
| Soft primary      | `--primary-soft`            | `232 53% 91%` | `232 55% 22%` | `232 30% 90%` |
| On soft primary   | `--primary-soft-foreground` | `232 45% 34%` | `232 70% 86%` | `232 35% 30%` |
| Focus ring        | `--ring`                    | `232 53% 50%` | `232 60% 66%` | `232 38% 42%` |

`primary-soft` is a real token, not a board-only reference: role badges and any
soft primary emphasis use it. Do not approximate it with `bg-primary/10` for a
status surface — the alpha mix drifts between themes and is not the soft token.
`bg-primary/10` remains a deliberate decorative fill (icon medallions, selected
rows, the scene marquee and the scene editor's «Saved» badge); text and icons on
it must use `text-primary-soft-foreground`, never `text-primary`. Over `--card`
the «Saved» composite is 8.11 / 8.77 / 8.56 in light / dark / warm (over
`--background`: 7.68 / 9.83 / 8.11), above 4.5:1 in every theme; the GM-RUN
«Saved» badge uses the regular `bg-primary-soft text-primary-soft-foreground`.

### Raised list surface

`bg-card` is only a hair lighter than `--background`, so dashboard and `/tables`
list cards read as flat strips on the page. The semantic token `--card-raised` is
4–6 lightness points above `--background` in every theme (but never
`primary-soft`, which means an action). It is opt-in: a list card sets
`data-card-surface="raised"` and `globals.css` paints the surface with the
unlayered `[data-card-surface='raised']` rule. Only the party and character
cards on `/` and `/tables` opt in. Dialogs are not cards: `DialogContent`,
`AlertDialogContent` and `SheetContent` paint on `--background` (the modal
overlay already provides the extra level), so a raised dialog surface would add
a surface level that the modal already provides.

The same attribute has a muted mode for the archive:
`data-card-surface="muted"` paints the card with `--muted`, so an archived
table does not look like a working one. Archive and trash cards on `/archive`
(shared by sheets and tables) and the read-only `/tables?archived=1` list opt
in; the colour still comes from the theme, and the component takes the mode as
a prop instead of hard-coding a colour. There is no muted dialog: a modal is
either the default surface or it does not exist.

`CharacterCard` and `PartyCard` are compositions of the shared `EntityCard`
shell (`src/components/entity-card.tsx`): the frame, surface, accent,
drag-handle, overlay link and the
badge/title/subtitle/description/footer slots live there, while each card keeps
its own role, edition, counts and actions. Both cards keep one header order:
optional top badges (role, archive or trash), the title, the two-line
game/edition `EditionBadge` in `subtitle`, the primary meta line in
`description` (counts for a table, `CardSummary` for a sheet), an optional
secondary meta line (last session or archive dates), then the action row. The
edition is never above the title, and the whole card is the link overlay when a
destination exists — there is no separate “Open table”/“View sheet” text CTA.
The visual body of a character card is `CharacterCardView`; the dashboard
wrapper and the archive/trash entries both use it, and tables reuse `PartyCard`
itself. Archive and trash cards therefore keep the main-screen look with
`surface="muted"`; the layout is not re-implemented per list.
Owner actions in both tabs use `ArchiveCardActions`
(`src/components/archive/archive-card-actions.tsx`): the same right-aligned
restore button and destructive icon in the same sizes, for sheets and tables
alike.

## Status families

### Board names and role-specific values

The board is the agreed visual reference for primitives and standards. It
shows the production token names; the UI copy sometimes says «danger» where
the token is `destructive`:

- `muted-foreground` is kept per theme (`228 10% 42%` light, `228 8% 64%`
  dark, `28 12% 38%` warm) to stay at or above 4.5:1 on the real surfaces.
- In dark, `--destructive` (`0 55% 48%`) is the filled-button colour; the
  `danger` text/icon colour on `--card` is `destructive-soft-foreground`
  (`0 55% 82%`, 8.87:1). The board's `danger/on-danger` row is
  `destructive/destructive-foreground` (the button), and `danger-text/card` is
  `destructive-soft-foreground/card`; a bare `destructive` on a card is only
  2.79:1 in dark.
- Warm `--destructive` is `8 55% 40%` for the filled button; the text colour
  on the soft surface is `8 55% 30%` (`destructive-soft-foreground`).
- `primary-soft` is a production token (the board's lavender pill); the
  neutral “cancel” button is still `secondary`/`outline`, not a soft primary.

Each family has a strong colour for icons/emphasis, a soft surface and a text
colour for that surface.

| Family  | Strong        | Soft          | On soft       |
| ------- | ------------- | ------------- | ------------- |
| Primary | `232 53% 50%` | `232 53% 91%` | `232 45% 34%` |
| Success | `152 45% 22%` | `150 30% 94%` | `152 45% 22%` |
| Warning | `32 65% 22%`  | `40 60% 93%`  | `32 65% 22%`  |
| Info    | `232 50% 28%` | `230 50% 95%` | `232 50% 28%` |
| Danger  | `0 60% 44%`   | `0 55% 94%`   | `0 60% 32%`   |

Dark theme:

| Family  | Strong        | Soft          | On soft       |
| ------- | ------------- | ------------- | ------------- |
| Primary | `232 55% 55%` | `232 55% 22%` | `232 70% 86%` |
| Success | `152 35% 82%` | `152 25% 18%` | `152 35% 82%` |
| Warning | `40 65% 82%`  | `40 30% 18%`  | `40 65% 82%`  |
| Info    | `230 60% 85%` | `230 30% 20%` | `230 60% 85%` |
| Danger  | `0 55% 48%`   | `0 30% 20%`   | `0 55% 82%`   |

Warm theme:

| Family  | Strong        | Soft          | On soft       |
| ------- | ------------- | ------------- | ------------- |
| Primary | `232 38% 42%` | `232 30% 90%` | `232 35% 30%` |
| Success | `145 30% 22%` | `80 25% 92%`  | `145 30% 22%` |
| Warning | `32 65% 22%`  | `38 55% 92%`  | `32 65% 22%`  |
| Info    | `220 25% 30%` | `220 20% 92%` | `220 25% 30%` |
| Danger  | `8 55% 40%`   | `12 45% 92%`  | `8 55% 30%`   |

The strong dark danger is a filled-button colour; the pale dark danger is the
text/icon colour on the soft surface. Warm/dark destructive values are
deliberately role-specific: `--destructive` for a filled button,
`--destructive-soft-foreground` for text.

The same split applies to plain surfaces: on the dark card `destructive` is
2.79:1, so danger text and icons use `destructive-soft-foreground` (8.87:1).
Older `text-destructive` call sites are tracked debt; new code must not copy
that pattern.

## Components

| Component                      | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Alert`                        | `role="alert"`, soft surface + 25% family border; the icon is passed by the caller (`absolute left-4 top-4`, 16 px) and the text is `AlertDescription` (14 px). The component has no built-in circle or title — a caller heading is ordinary markup (`font-medium`). Text is never colour-only                                                                                                                                                                                                                                                                                                               |
| `Badge`                        | 22 px pill (12/600 + `py-0.5` + border); soft fill only: `default` = primary-soft role, `success`/`warning`/`info`/`destructive` = status families, `secondary` = neutral, `outline` = marker such as “you”. Never `bg-primary`/`bg-destructive` on a badge                                                                                                                                                                                                                                                                                                                                                  |
| `Checkbox`                     | 16×16, radius 4, `border-primary`; checked is a `primary` fill with **no check glyph** (Radix `aria-checked` carries the state); `dot` = 12 px visible square inside a 24×24 hit area for DH characteristics                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Switch`                       | 44×24 track, 20 px thumb; `primary` when checked, `input` when off; link the row label (`label htmlFor` or a wrapping label) so the row is the hit area                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `Dialog`/`AlertDialog`/`Sheet` | `--background` surface, `--border`, `p-6`, `gap-4`, `max-w-lg`; radius 0 below 640 and 8 from `sm` (`sm:rounded-lg`); overlay `bg-black/80`; close button 40×40 below `md` and 16×16 from `md`; no muted dialog                                                                                                                                                                                                                                                                                                                                                                                              |
| `Select`                       | trigger 40 px, radius 6, `--background`, `--input` border; `bg-popover` list; 14 px at rest, 16 px on phone focus (iOS zoom guard); `Input`/`Textarea` are 16 px on phones                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Toast`                        | semantic variant, soft surface, strong icon; destructive keeps a clear action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `Button`                       | `default` = primary, `destructive` = strong danger, `outline`/`secondary` = neutral surface; no ad-hoc hex                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Input`/`Textarea`             | 40 px (Textarea `min-h-[80px]`), radius 6, `--background`, `--input` border, `--ring` focus; 16 px below `md`, 14 from `md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Card`                         | `--card` surface, radius 8, `--border`; `CardHeader`/`Content`/`Footer` are `p-6`; `CardTitle` is Inter 24/600 and `CardDescription` 14 px muted; list cards on `/` and `/tables` opt into `--card-raised` via `data-card-surface="raised"`, archive cards use `muted`; do not tint a card with a status colour except via the semantic soft surface                                                                                                                                                                                                                                                         |
| `PageHeader`                   | one `h1` (Manrope 700, 24 px → 30 px at `sm`), title/description/meta/actions; width from the shell contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Stepper`/`StepButton`         | `src/components/ui/stepper.tsx` (kit id `stepper`): `Stepper` composes `− value +` (or vertical `+ value −`) from `value`, `onDecrease`/`onIncrease`, `decreaseLabel`/`increaseLabel`, `testId` and `orientation`; `StepButton` is the standalone button (`direction`, required `label`) used around pips/dots. Visible square 24 px, icon 16 px, outer hit 24 px desktop / 40 px below `md`; ghost button with `bg-background border-input` square; no capsule. See [Steppers (sheet counters)](#steppers-sheet-counters)                                                                                   |
| `NoteButton`                   | `src/components/ui/note-button.tsx` (kit id `note-button`): sheet note icon — `Info` 16 px, ghost with **no background/border** in any state; `hasNote` false = `muted-foreground` (hover `foreground`), true = the game's `primary` (hover `primary`); required `label` (`aria-label`); `data-note-button`, `data-note-state="empty                                                                                                                                                                                                                                                                         | filled"`; `size="row"` (default) = 24×24, 40×40 phone hit (`icon-xs-touch`), `size="compact"`= 16×16, 32×32 phone hit via`::before`, `touch={false}` disables the 32 px zone. See [Notes and Add on sheets](#notes-and-add-on-sheets) |
| `AddButton`                    | `src/components/ui/add-button.tsx` (kit id `add-button`): inline «Add» on sheets; `editing={false}` (default) = `outline` (`bg-background`, `border-input`), `editing` = `primary` (`bg-primary`, `text-primary-foreground`); `data-add-button`, `data-add-state="view                                                                                                                                                                                                                                                                                                                                       | edit"`; the caller's `size`, icon, label and handlers are kept — the mode never changes geometry. See [Notes and Add on sheets](#notes-and-add-on-sheets)                                                                             |
| `InfoTip`                      | compact «i» help (`src/components/ui/info-tip.tsx`): native icon `Button` (`type="button"`, `variant="ghost"`, `size="icon-sm-touch"`) with `aria-label` and `aria-haspopup="dialog"`; opens a `PopoverContent` (`role="dialog"`, the same `aria-label`, `data-info-tip-content`) on click/tap or Enter/Space; Esc and an outside click close it and return focus to the icon; the text exists only while open; `testId` names the button and `${testId}-content`; the scene toolbar uses it for `vertexHint`/`arcHint` (`scene-vertex-hint`). This is a help hint, not a note icon — notes use `NoteButton` |

### Role and status badges

One mapping, shared by the admin user list, dialogs and plugin surfaces. A
badge carries text; colour and the hairline border only reinforce it.

| Meaning                  | Variant       | Fill               | Text                          |
| ------------------------ | ------------- | ------------------ | ----------------------------- |
| Administrator            | `default`     | `primary-soft`     | `primary-soft-foreground`     |
| Tester                   | `info`        | `info-soft`        | `info-soft-foreground`        |
| User                     | `secondary`   | `secondary`        | `secondary-foreground`        |
| You (marker)             | `outline`     | transparent        | `foreground`                  |
| Active / confirmed       | `success`     | `success-soft`     | `success-soft-foreground`     |
| Pending / test           | `warning`     | `warning-soft`     | `warning-soft-foreground`     |
| Blocked / bounced / lost | `destructive` | `destructive-soft` | `destructive-soft-foreground` |
| Hidden / archived        | `secondary`   | `secondary`        | `secondary-foreground`        |

Soft fills keep the list scannable: a solid primary or red pill is a call to
action, not a state. If a state needs stronger emphasis, add an icon or a row
marker, not a filled badge.

### Identity colours (avatars)

The profile avatar is the only element whose colour carries no status meaning:
it answers "who is this", not "what state". It therefore uses a separate
eight-value identity palette (`src/lib/avatar.ts`) instead of a status family.

- The same eight values are used in light, dark and warm: the fill must not
  change with the theme, only the surface around it.
- White initials on any of the eight stay at or above 4.5:1 (5.0:1 at the
  darkest end); `tests/unit/avatar.test.ts` enforces it over the whole palette.
- They are deliberately not tokens. A token per identity colour would triple
  the board for values that must stay identical across themes, so the palette
  board does not list them.
- `ui-kit` rejects raw literals, so every palette line in
  `src/lib/avatar.ts` carries `ui-kit: allow` with the reason.
- The colour is a secondary cue: eight buckets collide, so the initials stay
  the primary signal and nothing may encode meaning in the fill alone.

### Component scale

| Element           | Default                                                                              | Compact                                                                                  | Notes                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button (text)     | 40 px (`default`)                                                                    | 36 px (`sm`), 28 px (`xs`), 44 px (`lg`)                                                 | `dense` 44 phone → 32 from `sm`; `touch` 44 phone → 40 from `sm`; icon-only sizes are separate                                                     |
| Input / Select    | 40 px                                                                                | —                                                                                        | border `--input`, focus ring `--ring`; `Input`/`Textarea` are 16 px on phones; `Select` is 14 px at rest and 16 px on phone focus (iOS zoom guard) |
| Badge             | **22 px** pill (12/600 + `py-0.5` + border)                                          | `text-10px` override in dense sheet rows (e.g. `conditions-list`)                        | full radius, soft fill, 25% hairline border                                                                                                        |
| Table header      | 48 px (`h-12`)                                                                       | —                                                                                        | `text-muted-foreground`, left aligned, no fill                                                                                                     |
| Table row         | `p-4`                                                                                | dense sheet/game tables override cells (`px-2`/`p-1`); there is no kit `p-2` dialog size | bottom border, hover `muted/50`                                                                                                                    |
| Card              | radius 8 px, `p-6`                                                                   | `p-4` for stat cards                                                                     | surface `--card`; raised/muted opt-in; `CardTitle` Inter 24/600, `CardDescription` 14                                                              |
| Dialog            | radius 0 below 640, 8 from `sm`; `p-6`                                               | —                                                                                        | surface `--background`, overlay `bg-black/80`, `max-w-lg`; close 40 phone / 16 desktop                                                             |
| Checkbox / Switch | 16×16 (`dot` 12/24) / 44×24                                                          | —                                                                                        | see [Components](#components)                                                                                                                      |
| Stepper           | visible 24×24, icon 16                                                               | —                                                                                        | outer hit 24 desktop / 40 phone (`icon-xs-touch`); `Stepper`/`StepButton`                                                                          |
| NoteButton        | row: 24×24, icon 16                                                                  | compact: 16×16, icon 16                                                                  | transparent ghost; row hit 40 phone (`icon-xs-touch`); compact hit 32 phone (`::before`), `touch={false}` disables                                 |
| AddButton         | inherits the caller's `size` (40 `default`, 36 `sm`, 32 `icon`/`icon-md`, 28 `xs` …) | —                                                                                        | view = `outline` (`bg-background` + border), edit = `primary` (`bg-primary` + `text-primary-foreground`); mode changes tone only                   |

### Touch targets

One rule, measured on the phone (`< 768 px`: `isPhoneView` and the
`@container (max-width: 767px)` band):

- **Ordinary controls** — buttons, fields, links and icon buttons — are at
  least **32×32** on a phone: `icon-md` 32, `icon-header` 32, `dense` 32 from
  `sm`, fields 40. `Switch` (44×24) and `Checkbox` (16×16; `dot` 12×12 in a
  24×24 hit box) are compact form controls: keep their visible size and link
  the row label (`label htmlFor` or a wrapping label) so the row is the hit
  area.
- **Close, destructive and counters** — the dialog/sheet close button
  (`dialog-close`/`sheet-close`), destructive icon buttons (`touch-icon`) and
  the stepper hit area are at least **40×40** on a phone.
- **Notes and Add.** A `NoteButton` in a row is a 24×24 control whose phone hit
  area grows to 40×40 (`icon-xs-touch`); in a compact cell it is 16×16 visible
  with a 32×32 phone hit area made by `::before` (`touch={false}` where the
  «+/−» zone starts right below, DH2 Influence). `AddButton` does not change
  the size of its `Button`: `sm`/`icon`/`xs` keep their geometry in both modes.
- **Two breakpoints, not one.** `sm` = 640 px switches density: `dense` becomes
  32 and `touch` becomes 40. Phone layout and the `icon-*-touch`,
  `icon-header` and close targets follow `md` = 768 px. In the **641–767
  band** the layout is still the phone one (one column, compact cards/tiles,
  40 px icon targets, `icon-header` 32) while `dense` is already 32, `touch`
  already 40 and the dialog is already rounded 8 from `sm`. Desktop sizes stay
  on `md:`/`sm:` and are never changed for a phone fix.

### Icon-only sizes

| Variant                           | Size                         | Use                                                                                                                             |
| --------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `icon-xs`                         | 24                           | dense sheet rows, conditions, compact icon slots                                                                                |
| `icon-sm`                         | 28                           | small icon actions in lists and dialogs (chapter list, display controls, GM-RUN header), `InfoTip` on desktop; paired with `xs` |
| `icon-md`                         | 32                           | admin/archive tables, dialogs, notes, header inspiration                                                                        |
| `icon`                            | 40                           | header, toolbars, default actions; paired with `default`                                                                        |
| `icon-header`                     | 32, 36 from `md`             | header actions (32 is the ordinary phone minimum)                                                                               |
| `dense` / `dense-icon`            | 44 below `sm`, 32 from `sm`  | dense card rows; paired with each other                                                                                         |
| `touch` / `touch-icon`            | 44 below `sm`, 40 from `sm`  | card actions and any touch target                                                                                               |
| `icon-xs-touch` / `icon-sm-touch` | 24 / 28, 40 below `md` (768) | dialog/list rows, steppers and `NoteButton` row that need a phone hit area                                                      |
| `xs` (text)                       | 28                           | dense filters and list rows; paired with `icon-sm`                                                                              |
| `sm` (text)                       | 36                           | text buttons, not icon-only                                                                                                     |
| `lg` (text)                       | 44                           | prominent text buttons, not icon-only                                                                                           |

Component exceptions on top of the size variants: `NoteButton` `row` uses
`icon-xs-touch` (24/40) with a 16 px icon, and `compact` uses `icon` overridden
to a 16×16 visible square with a 32×32 phone `::before` hit area (see
[Notes and Add on sheets](#notes-and-add-on-sheets)); `AddButton` keeps the
caller's `size` untouched and only switches the tone between `outline` and
`primary`.

Sizes come in pairs: a mixed row uses `default`+`icon`, `dense`+`dense-icon`,
`touch`+`touch-icon` or `xs`+`icon-sm`; `sm` and `lg` are text-only. The base
size comes from the variant: a raw `h-6`/`h-7`/`h-8`/`h-9` on a `Button` is a
defect — density and touch targets live in the variant, and
`tests/unit/ui-kit.test.ts` fails on any height class left in `className`. The
real responsive classes are `max-md:h-10` (`icon-xs-touch`/`icon-sm-touch`),
`h-11 sm:h-8` (`dense`/`dense-icon`), `h-11 sm:h-10` (`touch`/`touch-icon`) and
`h-8 md:h-9` (`icon-header`); the old `max-sm:h-11` example was never a real
class. Until the core is migrated, the remaining height classes are listed in
the kit registry (`ALLOWANCES.buttonHeights`) with a reason and a removal
target; the gate fails both on a new one and on a stale entry, so the list can
only shrink.

### Board

The palette board is the agreed visual reference for primitives and standards:
themes and tokens, typography, sizes, anatomy, mobile windows, steppers, sheet
notes and Add, and sticky rules: [theme-palette.html](/ui/theme-palette.html).
The full inventory of primitives, size pairs and allowances lives in
[ui-kit.md](ui-kit.md), generated from `kit.registry.ts`; the board does not
draw every component.

Board-first means: a new visual primitive or layout standard is described on
the board first (anatomy, sizes, states, layout), then implemented in the kit.
A token, size or rule change updates the board (`npm run ui:palette`), this
page and `ui-kit.md` (`npm run ui:kit`) in the same change.
`tests/unit/ui-contract.test.ts` (tokens and prose) and
`tests/unit/ui-board.test.ts` (the board) check it against the documented
tokens and rules; the board carries no hardcoded app version (the source is
`package.json`) and links to the kit inventory.

## Scene map content palette

The scene map (the public TV screen, including its isometric diorama, and the
editor canvas) is content, not interface: it is drawn from
`src/lib/scene/palette.ts` with fixed colours, so the light and warm themes
change the panels around the map but not the drawn "stone", matching the agreed
mockup. The TV's diorama/flat view toggle is an ordinary 32×32 `Button` in the
display controls and uses the normal tokens; it adds no map colours and no
theme. This is the same kind of
exception as the avatar identity palette: every literal carries an explicit
`ui-kit: allow — карта: …` marker, so the colour gate sees it as intentional.
Map text keeps a dark halo (`tokenLabelHalo`): token labels have it on every
background, and zone/marker labels get the same halo (and dark leader lines) on
`paper` scenes, where the gold fills alone give only 1.65–1.95:1; on the dark
stone the zone/marker markup is unchanged. The palette covers the surface roles
(`floor|wall|door|water|hazard|decor`, schema v6, plus `path` curves and group ids) plus token/initiative/portal colours;
geometry (`rect|ellipse|polygon|polyline|label`) and opacity are data, not new
tokens. The editor canvas disables SVG pointer events and text selection, so
dragging a token never selects its label; the read-only players’ Scenes tab
reuses the same `SceneSvg` and the same palette, so an opened scene looks
identical to the GM editor and the TV screen. Editor-only chrome — the context
menu, the `⋯` button and the polygon/line Done button — uses the standard
popover/card/primary tokens and adds no map colours. Panels, badges and
controls around the map use the normal tokens; there is no TV-specific theme —
the screen switches the same global light/dark/warm.

## Drift guard

The table below is machine-readable and checked against `src/app/globals.css`
by `tests/unit/ui-contract.test.ts` and `tests/unit/ui-board.test.ts`. If a
token changes, update this JSON, the CSS and the board together; the tests fail
on a mismatch. The two files split the guard: `ui-contract.test.ts` checks the
tokens and the prose ratios, `ui-board.test.ts` checks the board.

`tests/unit/ui-contract.test.ts` checks this page:

- every documented token (26 per theme, including `secondary`,
  `secondary-foreground` and `primary-foreground`) equals `globals.css`, and
  the JSON lists all 26 roles;
- the contrast ratios quoted in prose here — `primary-soft-foreground/card` and
  the «Saved» alpha composite over `--card` / `--background` — are recomputed in
  light / dark / warm order, so the text cannot drift from the tokens;
- the mobile-windows, steppers, notes/Add, banners/sticky and Rule 10 sections
  are present, and the a11y/Rule 10 gate references are in place.

`tests/unit/ui-board.test.ts` checks the board:

- every documented token is rendered on the board and equals this JSON and
  `globals.css`; the board and this JSON must list the same token set;
- every contrast number printed on the board (`data-contrast`, 8 pairs per
  theme) is recomputed from `globals.css` and must match the rounded value and
  the documented minimum;
- the board keeps its standards (mobile windows, steppers with 24 px visual /
  16 px icon / 40 px phone hit, notes/Add states and sizes, sticky and banner
  rules, anatomy), links to this page and `ui-kit.md`, carries no hardcoded app
  version (the source is `package.json`) and does not reintroduce the stale
  `max-sm:h-11` example.

Other gates keep the direction:

- `tests/unit/theme-contrast.test.ts` checks text and border contrast in all
  three themes, the soft foreground on every surface it appears on and the
  `bg-primary/5|10|15` alpha composites.
- `tests/unit/ui-kit.test.ts` rejects raw palette classes, literal
  `hex`/`rgb()`/`hsl()` colours, the strong `text-destructive`, raw height
  classes on `Button` and raw controls in the core. The colour scan walks all of
  `src/`, including `src/games/**` (standalone files and an explicit
  `ui-kit: allow — <reason>` marker are the only exceptions), while the height,
  raw-control and registry checks stop at the core.
- `tests/unit/ui-rule10.test.ts` rejects bare `text-primary` (not
  `-soft`/`-foreground`) in core production files and kit primitives; its single
  allowance is `src/components/ui/note-button.tsx`, the note icon (game accent,
  not text — see [Rule 10 gate](#rule-10-gate)). Game-sheet **text** accent uses
  are a documented follow-up, not covered by this gate.
- `tests/unit/sheet-action-buttons.test.ts` pins `NoteButton`/`AddButton`
  (classes, states, sizes, prop pass-through); `tests/unit/games-ui-standards.test.ts`
  is the static gate over game and shared sheet sources plus the icon contrast
  check (≥ 3:1; min `primary` 4.11:1, `muted-foreground` ≥ 4.98:1), and
  `tests/visual/sheet-ui-standard.ts` provides the live geometry/colour checks
  used by the game specs (see [Notes and Add on sheets](#notes-and-add-on-sheets)).
- `node scripts/ui/kit-doc.mjs --check` (in `npm run verify`) keeps
  `docs/ui-kit.md` in sync with `kit.registry.ts`.
- `npm run ui:palette` rewrites the board PNG; it is a manual step and is not
  part of `verify` or CI (see [testing.md](testing.md)).
- `tests/visual/a11y.spec.ts` runs axe on `/`, `/terms`, `/privacy`, `/login`,
  `/reset-password` and both wizard done-steps (`/new?game=dnd`,
  `/tables/new?game=dnd`) in dark and warm, in addition to the light page
  matrix, so the accent-text failures that motivated Rule 10 are covered
  visually (see [Rule 10 gate](#rule-10-gate)).

<!-- ui-tokens -->

```json
{
  "light": {
    "background": "240 18% 94%",
    "foreground": "228 12% 13%",
    "card": "240 12% 96%",
    "card-raised": "240 16% 98%",
    "muted-foreground": "228 10% 42%",
    "border": "235 12% 78%",
    "input": "235 10% 55%",
    "primary": "232 53% 50%",
    "primary-foreground": "0 0% 100%",
    "primary-soft": "232 53% 91%",
    "primary-soft-foreground": "232 45% 34%",
    "secondary": "240 12% 91%",
    "secondary-foreground": "228 12% 13%",
    "ring": "232 53% 50%",
    "success": "152 45% 22%",
    "success-soft": "150 30% 94%",
    "success-soft-foreground": "152 45% 22%",
    "warning": "32 65% 22%",
    "warning-soft": "40 60% 93%",
    "warning-soft-foreground": "32 65% 22%",
    "info": "232 50% 28%",
    "info-soft": "230 50% 95%",
    "info-soft-foreground": "232 50% 28%",
    "destructive": "0 60% 44%",
    "destructive-soft": "0 55% 94%",
    "destructive-soft-foreground": "0 60% 32%"
  },
  "dark": {
    "background": "228 10% 11%",
    "foreground": "40 8% 96%",
    "card": "228 9% 15%",
    "card-raised": "228 9% 17%",
    "muted-foreground": "228 8% 64%",
    "border": "228 8% 30%",
    "input": "228 8% 46%",
    "primary": "232 55% 55%",
    "primary-foreground": "0 0% 100%",
    "primary-soft": "232 55% 22%",
    "primary-soft-foreground": "232 70% 86%",
    "secondary": "228 8% 20%",
    "secondary-foreground": "40 8% 96%",
    "ring": "232 60% 66%",
    "success": "152 35% 82%",
    "success-soft": "152 25% 18%",
    "success-soft-foreground": "152 35% 82%",
    "warning": "40 65% 82%",
    "warning-soft": "40 30% 18%",
    "warning-soft-foreground": "40 65% 82%",
    "info": "230 60% 85%",
    "info-soft": "230 30% 20%",
    "info-soft-foreground": "230 60% 85%",
    "destructive": "0 55% 48%",
    "destructive-soft": "0 30% 20%",
    "destructive-soft-foreground": "0 55% 82%"
  },
  "warm": {
    "background": "38 38% 92%",
    "foreground": "28 18% 16%",
    "card": "38 30% 95%",
    "card-raised": "38 26% 96%",
    "muted-foreground": "28 12% 38%",
    "border": "35 15% 72%",
    "input": "35 12% 52%",
    "primary": "232 38% 42%",
    "primary-foreground": "0 0% 100%",
    "primary-soft": "232 30% 90%",
    "primary-soft-foreground": "232 35% 30%",
    "secondary": "38 22% 89%",
    "secondary-foreground": "28 18% 16%",
    "ring": "232 38% 42%",
    "success": "145 30% 22%",
    "success-soft": "80 25% 92%",
    "success-soft-foreground": "145 30% 22%",
    "warning": "32 65% 22%",
    "warning-soft": "38 55% 92%",
    "warning-soft-foreground": "32 65% 22%",
    "info": "220 25% 30%",
    "info-soft": "220 20% 92%",
    "info-soft-foreground": "220 25% 30%",
    "destructive": "8 55% 40%",
    "destructive-soft": "12 45% 92%",
    "destructive-soft-foreground": "8 55% 30%"
  }
}
```

<!-- /ui-tokens -->

## Freshness states

The sheet-freshness UI introduces no new colours or tokens. The **Refresh**
item reuses the existing dropdown item, the maintenance **Check status**
button is `Button variant="outline"` with a 32 px target, and the unsaved
indicator/restore banner use `bg-card`, the standard border and
`text-muted-foreground` only. The palette board and the contrast matrix are
unchanged. The restore banner's «Применить» merges the old patch field-by-field
over the current sheet (server-changed fields stay; a toast
`common.unsavedPartialApply` reports skipped fields) and its description says
so — no visual change beyond the copy (D93).

## Tables and creation wizards

The tables layer (dashboard "My Games", `/tables`, the table screen, invites and
`/join`) reuses the existing components — `Card`, `Button`, `Badge`, `Alert`,
`Dialog`, `Popover`, `Tabs`, `Input`, `Textarea` and `Switch` — and adds only the
raised list surface described above. Party cards on the dashboard and `/tables`
get the edition accent from the same `gameAccentCss`/`data-card-accent`
mechanism as character cards; without the theme flags they stay neutral on
`--card-raised`. Role badges follow the existing mapping (GM is the soft primary
`default`, player is `secondary`); condition badges use the semantic soft
families. The QR image is a locally generated SVG in a fixed high-contrast
palette, so it is readable in all three themes and is not a status colour.

The two creation wizards — a character (`/new`) and a table (`/tables/new`) —
share one pattern: a `CreateStepHeader` with the step title, its explanation and
the **Back** button on the right, then the content card. Steps are addressable
in both wizards (`?game=…`, `&edition=…`, canonicalized to the visible
catalog), so reload and deep links open the same step. Step transitions and
in-step **Back** use `replace`, not `push`; the first step's Back and the Cancel
actions are back-like to `/` (the table wizard: `/tables`). The wizard occupies
one history entry, browser **Back** leaves the wizard to where it was opened,
and the header arrow is hidden on wizard steps, so there is exactly one Back
(the step header). The created-table screen keeps the details URL and shows
the header arrow to the origin, or to `/tables` on a cold entry; the character
wizard replaces to the new sheet (on a cold entry with `?from=/` as the explicit
fallback), so the wizard and `?panel=notes` never become Back targets. The table
list header keeps **Create table** and **Join by code** when active tables
exist, while the dashboard **My tables** card header keeps only **All tables**;
join remains available in the empty states. The primary submit
(`Create character` / `Create table`) sits bottom-right in `CardFooter`, with an
optional **Cancel** to its left as an `outline` button; the wizard never puts a
second back button next to the submit. This keeps the two flows learnable: a
new step or a new host must reuse the component, not copy the markup.

On the dashboard the dashed **Create table** and **Create character** tiles are
`CreateCardTile`: one border/hover/icon/height recipe and parallel labels. The
game/edition chip is one `EditionBadge` for a table card and a character card —
the same pair of names must not get two different frames in neighbouring
sections.

## Mobile windows: dashboard tables and characters

The dashboard has one phone rule for both grids. The threshold is the phone
breakpoint `< 768 px` (`isPhoneView` / `useViewportFlags` and the
`@container (max-width: 767px)` rules in `globals.css`), not `sm` = 640.

- **Phone (`< 768`):** **My tables** and **My characters** are both one
  column. Action tiles are compact: a 20 px icon plus the label, with the
  description hidden; the tile is at least 64 px high and renders at 64–72 px.
  The table card (`PartyCard`) keeps its 234 px height (min-height; 220–250 px
  in the visual guard), the character card uses the compact phone layout
  (`compact-mobile-card p-2`, min-height 218 px), and the import tile stays
  80 px (`h-20`). There is no 234 px auto-row on the phone, so switching tabs
  no longer fixes the section height; tiles stay compact and equal in every
  tab.
- **Tablet/desktop (`md` = 768 and up):** the tables grid is
  `grid gap-3 md:auto-rows-[minmax(234px,auto)] md:grid-cols-2 lg:grid-cols-3`
  — two columns from 768, three from 1024, and every cell 234 px high, so a
  card and a tile are equal and switching tabs does not change the section
  height. `CreateCardTile` switches to `md:min-h-[200px]`, a 32 px icon and a
  visible description; the 234 px row stretches it to the cell height. An
  empty tab keeps the create and join tiles equal.
- **The 641–767 band is still the phone.** `CreateCardTile` and the table grid
  use `md:`, not `sm:`, so 641–767 gets one column and compact tiles; only
  density (`dense` 32, `touch` 40) and dialog rounding switch at `sm` 640.
- **Other hosts.** `CreateCardTile` is also used by scenes and locations, so
  its `md:` switch applies there too: below 768 those tiles are compact as
  well, while their grids are unchanged. The character grid on `md+` keeps
  `repeat(auto-fill, minmax(18rem, 1fr))` (16rem in compact view).

The board block «Мобильные окна» shows both phone windows and the `md+` grid;
`tests/visual/pages.spec.ts` (phone one column, compact tiles, card 220–250,
desktop equality) and `tests/visual/mid-band.spec.ts` (390/641/767/768) pin it.

## Steppers (sheet counters)

One counter standard for DH1, DH2, D&D 5e and the core: `Stepper` and
`StepButton` in `src/components/ui/stepper.tsx`, registered as `stepper` in
`kit.registry.ts` and generated into [ui-kit.md](ui-kit.md). It replaces the
40×40 outline squares, `MicroButton` counters and per-edition `PointsStepper`
copies; `MicroButton` remains for removal and icon actions, not for counters.
Sheet notes use `NoteButton` and inline Add uses `AddButton` (see
[Notes and Add on sheets](#notes-and-add-on-sheets)).

- **Visible square 24 px, icon 16 px.** The inner square is 24×24 (`h-6 w-6`,
  radius 6, `bg-background`, border `--input`; hover/focus `bg-accent`) with a
  `Minus`/`Plus` icon rendered at 16 px (the `Button` base sets
  `[&_svg]:size-4`). The same visible square is used on desktop and phone, so
  counters no longer grow into 40×40 boxes.
- **Hit area: 24 desktop / 40 phone.** The outer `StepButton` is `ghost` and
  `icon-xs-touch`: 24×24 at `md+`, 40×40 below `md` (768) via `max-md:h-10`.
  Only the transparent hit area grows on the phone. There is no capsule and no
  segmented `[−][value][+]` pill.
- **Composition.** `Stepper` takes `value`, `onDecrease`/`onIncrease`,
  `decreaseLabel`/`increaseLabel`, optional `decreaseDisabled`/
  `increaseDisabled`, `readOnly`, `testId`, `orientation` (`horizontal` =
  `− value +`, `vertical` = `+ value −` for the narrow Influence cell),
  `groupLabel` and `valueClassName`; the buttons get `${testId}-decrease` /
  `${testId}-increase`, the value gets `${testId}-value` and
  `data-stepper-value`, and the group carries `data-stepper`. `readOnly` renders
  the value alone (DH1); DH2 keeps its counter buttons under the shared
  read-only guard. `StepButton` is the standalone button (`direction`, required
  `label`) used where dots or pips sit between the buttons (death saves, spell
  slots).
- **Where.** Wounds, Fate, Fatigue, Insanity and Corruption in DH1/DH2;
  Influence in DH2; death saves, exhaustion, hit dice, resources and spell
  slots in D&D 5e. New core counters use the same component. Keep existing
  aria-labels and test ids; edit-mode inputs stay.
- **Accessibility.** Every icon-only button keeps its `aria-label` (the old
  labels and test ids are preserved), disabled buttons stay disabled, and the
  hit area still passes the 40 px phone target tests.

The board block «Счётчики» shows horizontal, phone-hit and vertical/`StepButton`
forms with the size table; `tests/unit/stepper.test.ts` pins the component,
DH/D&D specs pin the rendered 24 px square inside the 40 px phone button.

## Notes and Add on sheets

Two sheet-level primitives in the core kit: `NoteButton`
(`src/components/ui/note-button.tsx`, kit id `note-button`) and `AddButton`
(`src/components/ui/add-button.tsx`, kit id `add-button`), both generated into
[ui-kit.md](ui-kit.md). They replace the per-edition note triggers
(`Button`/`MicroButton`/`TinyIcon` with `secondary` backgrounds) and the mixed
Add buttons (filled accent next to outline). `ConditionsList`, `NotesSheet` and
`QuestJournalDialog` are migrated; DH1, DH2, D&D 5e and sandbox follow in the
same change-set (per-edition notes live in the game changelogs).

### NoteButton

The note icon is the same «i» everywhere; only its state changes:

- **No background.** `NoteButton` is a `ghost` `Button` with
  `hover:bg-transparent`, no border and no rounded plate in any state; the
  `Info` icon is 16 px. State is only the icon colour: `hasNote={false}` →
  `muted-foreground` (hover `foreground`), `hasNote` → the game's `primary`
  (hover `primary`). No `secondary` pill, no `text-primary` workaround on a
  `Button`.
- **States are data hooks.** `data-note-button` marks the component and
  `data-note-state="empty|filled"` follows `hasNote`; `aria-label` (`label`
  prop) is required, and `data-testid`, `title`, `onClick` and `className` pass
  through.
- **Two densities.** `size="row"` (default) is a 24×24 visible control, 16 px
  icon, 40×40 phone hit area via `icon-xs-touch` — for lists, rows, forms and
  `MetricBox`. `size="compact"` is a 16×16 visible control (the `icon` size
  overridden with `h-4 w-4`) with the same 16 px icon and a 32×32 phone hit area
  drawn by `::before` (`max-md:before:h-8 w-8`) — for characteristic cards, the
  compact strip and compact resource cells. `touch={false}` removes the 32 px
  zone where the «+/−» stepper starts immediately below (DH2 Influence).
- **Scope.** All note triggers in games and shared sheet sections are
  `NoteButton`; the games-ui-standards gate requires a `PopoverTrigger asChild`
  note trigger to contain `<NoteButton>` and every `<NoteButton>` to pass an
  explicit `hasNote`. `InfoTip` remains a separate help hint (a dialog popover
  with `data-info-tip-content`), not a note icon.

### AddButton

The inline «Add» is one component with two tones driven by the sheet mode:

- **View vs edit.** `editing={false}` (default) renders `Button` `outline` —
  `bg-background` with the `--input` border; `editing` renders `default` —
  `bg-primary` with `text-primary-foreground`. `data-add-button` and
  `data-add-state="view|edit"` expose the same state to tests and visual
  checks. `AddButton` accepts `size`, icons, label, `onClick`, `disabled`,
  `type`, `className` and test ids from the caller; the mode never changes the
  geometry.
- **Which `editing` to pass.** A button visible in both modes uses
  `editing={editMode}`; an edit-only branch uses `editing`; a modal editor or
  dialog uses `editing` (true); a view-only branch uses `editing={false}`. The
  static gate requires an explicit `editing` prop on every `<AddButton>`.
- **Exceptions.** The D&D 5e inspiration «+» in the sheet header is a counter,
  not an Add, and stays a `Button`; the sandbox «Spend XP» button is an expense
  (`Button variant="outline"`), not an Add. Both are exempted in the gate by
  file and call shape; nothing else may stay a raw Add.

### Gates and contrast

- `tests/unit/sheet-action-buttons.test.ts` (7) pins the two component
  contracts: ghost/no-background and state classes, row 24/40 and compact 16/32
  classes, `data-note-state`, `data-add-state`, view/edit classes,
  disabled/type/size and prop pass-through.
- `tests/unit/games-ui-standards.test.ts` (2) is the static gate over
  `src/games/**` and `src/components/sheets/**` (only `NoteButton` note
  triggers and `AddButton` Adds; explicit `hasNote`/`editing`) plus the icon
  contrast check: `primary` and `muted-foreground` on `card` and `background`
  across every game and all three themes must be at least **3:1** (the WCAG
  non-text threshold for icons). The measured minimum is **4.11:1** for
  `primary` (D&D 5e dark on `card`); `muted-foreground` is **≥ 4.98:1**
  everywhere.
- `tests/visual/sheet-ui-standard.ts` provides `expectNoteButtonStandard` and
  `expectAddButtonStandard` for the game specs: computed transparent background
  and zero border; icon colour equals the nearest `[data-system]` token; row
  24/40 or compact 16; view = `background` + border, edit = `primary` +
  `primary-foreground`.
- **Rule 10 stays core-only for text.** `NoteButton`'s filled icon uses the
  game's `primary` on purpose — it is an icon, not text — so it is the single
  allowance in `tests/unit/ui-rule10.test.ts` (the game accent is ≥ 3:1,
  minimum 4.11:1; in the core dark theme the icon is 3.12:1 on `--background`,
  above the 3:1 icon threshold but below the 4.5:1 text threshold). Text on
  cards/background still uses `text-primary-soft-foreground`; the game sheet
  text accents remain the documented follow-up.

The board block «Заметки и „Добавить“» shows empty/filled, row/compact and
view/edit samples with the size rules; the game specs pin the live geometry and
colours.

## Banners, sticky and fixed layers

Only navigation is sticky. The allowlist is two entries:

- the app header (`src/components/header.tsx`): `sticky top-0 z-50`;
- the legal document TOC (`src/components/legal/legal-document.tsx`):
  `sticky top-24` in the desktop gutter; below 1024 it is a `<details>` block in
  flow.

Everything else is in flow or fixed:

- **Access panel.** `AccessPanel` (`src/components/settings/access-panel.tsx`)
  is the same in-flow banner on `/settings` and `/admin`: `mb-6 rounded-lg
border p-3 shadow-sm`, warning-soft when locked and success-soft when
  unlocked, with icon, title, badge/countdown and action. It has no `sticky`
  prop and no `z-20`/`sticky top-0`; scrolling moves it away so it never covers
  cards or the TOTP QR. `tests/visual/pages.spec.ts` asserts it is out of the
  viewport after scrolling on `/settings` and `/admin` (and that its computed
  position is not `sticky`).
- **Fixed banners.** `update-banner` (`fixed bottom-4 z-40`) and
  `unsaved-indicator` (`fixed bottom-20 z-40`) are `bg-card` + border, and stay
  at `z-40` below Radix dialogs (`z-50`), so a modal never sits under them.
  `unsaved-restore-banner` is `fixed top-4 z-40`; it must clear the header
  (`sticky top-0 z-50`) rather than hide under it. The current `top-4 z-40`
  position is a known observation to verify in the browser and lift below the
  header; it is not changed here.
- **Meaning.** Banners use the semantic soft family or `bg-card` with the
  standard border; no new colours. Toasts and fixed banners never become
  sticky and never cover dialogs.

The board block «Баннеры и залипание» shows the in-flow access panel and a
fixed banner; [parties.md](parties.md), [architecture.md](architecture.md) and
`AGENTS.md §9` repeat the rule.

## Accent text, InfoTip and map labels

### Rule 10 gate

Bare `text-primary` (not `-soft`/`-foreground`) is rejected in core production
files and kit primitives by `tests/unit/ui-rule10.test.ts`. Its single allowance
is `src/components/ui/note-button.tsx`: the note icon, not text — it uses the
game's `primary` accent on purpose (verified ≥ 3:1, minimum 4.11:1; in the core
dark theme 3.12:1 on `--background`, above the 3:1 icon threshold but below the
4.5:1 text threshold), while text still uses `text-primary-soft-foreground`.
The Rule 10 check covers the core and kit primitives only: game-sheet **text**
accents are not part of this batch and remain a documented follow-up (about 60
bare `text-primary` occurrences, mostly large values and accents, not yet
re-audited for contrast), even though they use the same core `--primary` token.
Game `primary`/`muted-foreground` accents on `card`/`background` are verified
separately by `tests/unit/games-ui-standards.test.ts` (icon threshold 3:1; min
4.11:1 for `primary`, `muted-foreground` ≥ 4.98:1; see
[Notes and Add on sheets](#notes-and-add-on-sheets)). The palette/hex scan still
walks all of `src/`, including `src/games/**`. `tests/visual/a11y.spec.ts` runs
axe on `/`, `/terms`,
`/privacy`, `/login`, `/reset-password` and both wizard done-steps
(`/new?game=dnd`, `/tables/new?game=dnd`) in dark and warm, in addition to the
light page matrix, so the dark-theme links and done-step chips that motivated
the rule are covered visually.

- **Accent links and «Saved».** Connect links/address (`connect-view.tsx`), the
  «Saved» badges (`scene-editor.tsx`, `gm-run-header.tsx`) and other accent
  text on `--card` use `text-primary-soft-foreground` (Rule 10). The contrast
  matrix in `tests/unit/theme-contrast.test.ts` includes the
  `primary-soft-foreground/card` pair: 9.38 / 9.54 / 9.94 in light / dark /
  warm. The scene editor's «Saved» badge keeps `bg-primary/10` with that text
  token; the alpha composite is 8.11 / 8.77 / 8.56 over `--card` and
  7.68 / 9.83 / 8.11 over `--background` (light / dark / warm), above 4.5:1 in
  every theme. `bg-primary/10` is a decorative fill, not a substitute for
  `primary-soft`: icons and text on it use `primary-soft-foreground`, and
  status badges still use the soft tokens. `tests/unit/connect-view.test.ts`
  pins the Connect link class; the scene-toolbar tests pin the InfoTip.
- **InfoTip (scene toolbar).** The tooltip pattern from Rule 11 is implemented
  once as `src/components/ui/info-tip.tsx` (registered in the UI-kit registry;
  `tests/unit/info-tip.test.ts` covers the accessible name, `aria-haspopup`,
  the closed DOM, click, Esc with focus return and outside click; the live
  keyboard path (Enter, Esc with focus return, the toolbar row ≤ 60 px) is in
  `expectVertexHint` in `tests/visual/scene-vertex-edit-helpers.ts`, used by
  the vertex-edit and CSG tablet specs). The scene
  toolbar shows `vertexHint`/`arcHint` in `InfoTip` for a single polygon, path,
  polyline or arc instead of a nine-line hint row; the open popover carries
  `data-info-tip-content` so the editor shortcuts pause while it is open.
- **Map labels on paper.** Token labels always carry the dark
  `tokenLabelHalo`; zone/marker labels and markers get the same halo plus dark
  leader lines on `paper` scenes (1.65–1.95:1 without it), while the dark stone
  keeps the previous markup. `tests/unit/scene/scene-label-contrast.test.ts`
  and the `scene-texture` spec pin it; see [Scene map content palette](#scene-map-content-palette).

## Carry zone: own edition and clear texts (D100)

- **Own edition only.** The «How it works» popover no longer names the other
  Dark Heresy edition: DH1 says only that Lift/Push are rounded up to whole
  kilograms, DH2 says only that they are exactly ×2 and ×4 of Carry. The shared
  overload/cap sentence stays. The per-edition visual specs
  (`src/games/dh{1,2}/tests/visual/carry.visual.spec.ts`) assert that the other
  edition's name is absent from the popover.
- **Weight composition in the popover.** The bottom hint under the block is
  gone; the full sentence (inventory rows: weight × quantity, «lost» excluded;
  all filled armour slots; equipped weapons; empty weight = 0) now opens first
  in `ⓘ How it works`, so the calculation is explained in one place.
- **«Modifiers» is a note.** The field stays where it was, now with the line
  «Ручная заметка; на расчёт не влияет» / “Manual note; does not affect
  calculations.” It stores `carry.notes` (history/export keep it); no number is
  derived from it. See D100.

## Carry zone: load bar, breakdown and «How it works» (D99)

- **DH1/DH2 «Груз».** The current header, four cards (`Total carried weight`,
  `Carry`, `Lift`, `Push`), `Modifiers` notes and hint stay. Above the cards
  sits a segmented load bar whose length is Carry: armour (steel/teal),
  weapons (terracotta) and inventory (ochre) in proportion; the rest of the
  track is free. On overload the scale stretches to the total weight, a marker
  stands on Carry and the excess is hatched. One legend line under the bar
  gives the three weights and `Free N` / `Overload +N`; the `Encumbered` badge
  is unchanged and still appears only on overload. An `ⓘ How it works` button
  opens a compact popover with the SB/TB table formula (bonus = tens digit,
  live Strength/Toughness examples, Carry/Lift/Push, overload and the DH1/DH2
  rounding difference); the weight composition (inventory + armour + equipped
  weapons, empty weight = 0) opens first in that popover; the separate hint
  under the block was dropped in D100. No duplicated breakdown table, hero
  total, percentages or extra limit cells. Colours come from `--carry-*` tokens
  per theme; the hatch uses `--destructive` and the marker `--foreground`.
  See D99 and the per-edition components:
  [`src/games/dh1/sections/carry-summary.tsx`](../src/games/dh1/sections/carry-summary.tsx)
  and
  [`src/games/dh2/sections/carry-summary.tsx`](../src/games/dh2/sections/carry-summary.tsx).

## Viewer shell, Markdown and player locations

- **One viewer shell.** `ViewerShell`/`ViewerZoomControls`
  (`src/components/scene/viewer-shell.tsx`) own the dark full-screen shell
  (`#15171d`, header with title/actions/close, body, zoom footer) and the
  dialog lifecycle (`useViewerDialog`: focus trap, Escape, scroll lock, focus
  return). The scene viewer, the GM location viewer and the player location
  viewer all use it; the location viewer gets the same header and zoom footer
  instead of the floating `LocationMap` zoom. The overview and editor keep
  `LocationMap`. See D89.
- **Markdown cards and dialog.** `NarrativeMarkdown` moved to the UI kit
  (`components/ui/narrative-markdown.tsx`, registered in
  `src/components/ui/kit.registry.ts`, documented in `docs/ui-kit.md`); note
  and handout cards render it, the card's View action opens `DocViewDialog`
  with the same Markdown and an Edit button, and the edit form's Preview
  toggle renders Markdown under the textarea. `text-muted-foreground` wraps
  the card body; raw HTML is shown as text (no `rehype-raw`). See D90.
- **Player views never show tokens.** Player scene cards count shapes only;
  the player scene viewer and location viewer render the flat map without
  tokens, HP, portals, initiative, Live or overview. Player handouts show the
  neutral “You have access” badge (no audience count/names); the GM sees
  “All” / “Selected (N)”. See D87/D88.
- **One gallery card for scenes and locations.** Both `SceneCard` and
  `LocationCard` use the shared `GalleryCard`: one 16:10 preview with the same
  hover gradient and drag handle, a title, two meta lines (counts; grid size,
  cell step and background), and a full-width «Open» button. The GM gets the
  edit pencil, the scene activation circle and one overflow menu for order/
  move and delete; the player gets none of those and keeps the same card.
  In the GM library both sections use the same 16rem grid and the same dashed
  `GalleryEmpty` placeholder when empty; the player's location grid uses the
  same track width. The location card itself never gets a live ring: the
  active scene is marked on its mini-map. Player cards keep
  `player-location-card`/`player-location-preview`/`player-location-open`
  test ids plus `data-audience="player"`.
- **Table screen block on every tab (D92).** `DisplayLinkBox` sits once under
  the table tab strip and stays on every tab (and inside the location
  overview), with the same layout for the GM and a player. The GM always gets
  the block: «Create link» when there is no/expired link; «Reissue link»,
  «Revoke», copy and open while active; on an archived table and on a phone
  the management buttons are disabled and the block is a status. The player
  gets the block only while the link is active, with copy/open and no
  management controls; without an active link it is absent entirely. The
  scene editor overlay never renders the block a second time.
- **Air toggle (D91).** One badge controls the broadcast of the current scene
  in the GM-RUN header («Live»/«Not live», green/grey), on the editor Scene
  tab and as the circular button on library cards; it turns the scene on air
  or takes it off air (`activeSceneId: null`). There is no separate «Show
  live» button in GM-RUN or on the editor Scene/Initiative tabs; the reason
  of an inactive TV link stays in `title`. With nothing on air the TV shows
  the `display-empty` placeholder with a message instead of an empty frame.
- **GM-RUN on a tablet.** The right panel collapses from a labelled button
  (default collapsed, `localStorage`; always open ≥1300 px, absent on phones),
  has Tokens/Initiative tabs, and the scene tree collapses chapters and
  locations with the current path expanded. The table page Scenes tab wraps
  its four header buttons under the title on 768–834 px and never overflows
  horizontally. See D89.

## Boot screen: the no-CSS exception

`src/components/boot/boot-screen.tsx` is the one surface that may not use
Tailwind classes. It is painted into the first frame, when the CSS chunks may
still be missing, and an unstyled loader is a blank white page with a stray
arc in the corner. So the component carries its own geometry as inline
styles, and its keyframes plus the three theme backgrounds in an inline
`<style>` that ships inside the HTML.

Colours still come from the tokens (`--background`, `--foreground`, `--card`,
`--border`, `--primary`, `--muted`) with the light-theme values baked into
`var()` fallbacks; the `dark`/`warm` overrides keyed on `<html>` cover the case
where the theme script ran but the stylesheet did not.

Rules for editing it:

- No images, no font files, no imports from `globals.css`: the mark is inline
  SVG and the family is `system-ui`.
- The screen appears in stages — mark at 400 ms, title at 700 ms, steps at
  900 ms — so a fast load never flashes the brand.
- The "taking too long" message is not a modal: it replaces the hint under the
  checklist, so the steps and the spinner stay visible and the screen never
  turns from "loading" into "broken". It has two modes. Without JS it is
  revealed by `animation-delay` (12 s, neutral copy, reload link only): with JS
  dead there is no timer, and that is exactly the case it exists for. With JS
  it appears when the steps have not moved for `stallDelayMs()` — 8/15/25 s
  depending on `navigator.connection`, so a slow network is not mistaken for an
  outdated page.
- Its only action is `<a href={pathname}>`: a `button` without JS is dead.
- Timings live in `src/lib/boot-timing.ts`; the steps are computed by
  `src/lib/boot-phases.ts`.
- `?boot=<ms>` in dev shortens the watchdog, so the card can be inspected
  without DevTools throttling.
- The regression test is `tests/visual/boot-screen.spec.ts`: it opens the page
  with JavaScript off and every `.css` request aborted.

## Related

- [architecture.md](architecture.md) — shell, widths, `PageHeader`.
- [ui-kit.md](ui-kit.md) — component inventory, size pairs and open allowances.
- [testing.md](testing.md) — visual contract and the 144 matrix.
- [decisions.md](decisions.md#related) — D35.
