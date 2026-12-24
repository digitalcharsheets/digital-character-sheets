---
title: "UI contract: palette and statuses"
description: "Core UI palette: light/dark/warm tokens, surfaces, fields, borders and status families"
---

# UI contract: palette and statuses

This page is the implementation contract for the core UI. Use it together with
[architecture.md](architecture.md) (shell and `PageHeader`) and
[testing.md](testing.md) (visual proof): a new badge, alert, button, field or
page must use these tokens, not a local colour.

The agreed board is served with the app:

- [Open the palette board](/ui/theme-palette.html)
- [PNG reference](/ui/theme-palette.png)

![Light, dark and warm themes](/ui/theme-palette.png)

## When this contract applies

- Any new page, card, dialog, alert, toast, badge, form field or table.
- Any change to `src/app/globals.css`, `tailwind.config.mts`, `Alert`, `Badge`,
  `Toast`, `Button`, `Input`, `Card`, `PageHeader` or the board
  (`public/ui/theme-palette.{html,png}`).
- Any light/dark/warm or width change: a token change is never “just CSS” — it
  needs the three themes and the visual matrix.

A UI task is not done until the tokens below are used, the contrast test is
green, and the visual baselines are updated deliberately.

## Rules

1. **Tokens only.** No raw `bg-green-*`, `text-emerald-*`, `border-amber-*`,
   `bg-red-*` for statuses. Success/warning/info/danger are semantic families.
2. **Three themes are equal.** Every token exists in light, dark and warm; a
   component must not look “off” in any of them.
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
   board (`npm run ui:palette`), `globals.css` and the contrast test in the
   same change.
9. **Danger text is not a fill.** Text and icons on any surface use
   `destructive-soft-foreground`; the strong `destructive` is a fill for
   buttons and dots. A literal `text-destructive` class is a defect — the
   color gate rejects it.
10. **Accent text on a card is soft.** Accent links and badges on `--card` /
    `--background` use `text-primary-soft-foreground`, never `text-primary`:
    `primary` on a card is only 2.78:1 in dark. The contrast matrix pins the
    `primary-soft-foreground/card` pair (9.38 / 9.94 / 9.54 in light / dark /
    warm); Connect links, the Connect address and the «Saved» badges use it.
11. **Help hints are popovers, not hover titles.** Long inline explanations
    that would inflate a row use `InfoTip` (see [Components](#components)):
    a native icon `Button` with `aria-label` and `aria-haspopup="dialog"` that
    opens a `role="dialog"` popover with the same accessible name; click/tap
    and Enter/Space open it, Esc and an outside click close it and return focus
    to the icon, and the text is not in the DOM until opened.

## Surfaces, fields and borders

| Role | Token | Light | Dark | Warm |
| --- | --- | --- | --- | --- |
| Page background | `--background` | `240 18% 94%` | `228 10% 11%` | `38 38% 92%` |
| Body text | `--foreground` | `228 12% 13%` | `40 8% 96%` | `28 18% 16%` |
| Card / popover | `--card` | `240 12% 96%` | `228 9% 15%` | `38 30% 95%` |
| Raised list card | `--card-raised` | `240 16% 98%` | `228 9% 17%` | `38 26% 96%` |
| Secondary text | `--muted-foreground` | `228 10% 42%` | `228 8% 64%` | `28 12% 38%` |
| Border | `--border` | `235 12% 78%` | `228 8% 30%` | `35 15% 72%` |
| Field border | `--input` | `235 10% 55%` | `228 8% 46%` | `35 12% 52%` |
| Primary action | `--primary` | `232 53% 50%` | `232 55% 55%` | `232 38% 42%` |
| On primary | `--primary-foreground` | `0 0% 100%` | `0 0% 100%` | `0 0% 100%` |
| Soft primary | `--primary-soft` | `232 53% 91%` | `232 55% 22%` | `232 30% 90%` |
| On soft primary | `--primary-soft-foreground` | `232 45% 34%` | `232 70% 86%` | `232 35% 30%` |
| Focus ring | `--ring` | `232 53% 50%` | `232 60% 66%` | `232 38% 42%` |

`primary-soft` is a real token, not a board-only reference: role badges and any
soft primary emphasis use it. Do not approximate it with `bg-primary/10` — the
alpha mix drifts between themes and fails the contrast test in dark. The one
deliberate exception is the scene editor's «Saved» badge, which keeps the light
`bg-primary/10` fill with `text-primary-soft-foreground` (7.68 / 8.11 / 9.83 in
light / dark / warm, above 4.5:1 in every theme); the GM-RUN «Saved» badge uses
the regular `bg-primary-soft text-primary-soft-foreground`.

### Raised list surface

`bg-card` is only a hair lighter than `--background`, so dashboard and `/tables`
list cards read as flat strips on the page. The semantic token `--card-raised` is
4–6 lightness points above `--background` in every theme (but never
`primary-soft`, which means an action). It is opt-in: a list card sets
`data-card-surface="raised"` and `globals.css` paints the surface with the
unlayered `[data-card-surface='raised']` rule. Only the party and character
cards on `/` and `/tables` opt in. Dialogs keep the default `Card` on `--card`:
a raised dialog surface would add a surface level that the modal already
provides.

The same attribute has a muted mode for the archive:
`data-card-surface="muted"` paints the card with `--muted`, so an archived
table does not look like a working one. Archive and trash cards on `/archive`
(shared by sheets and tables) and the read-only `/tables?archived=1` list opt
in; the colour still comes from the theme, and the component takes the mode as
a prop instead of hard-coding a colour. There is no muted dialog: a modal is
either the default surface or it does not exist.

`CharacterCard` and `PartyCard` are compositions of the shared `EntityCard`
shell (`src/components/entity-card.tsx`): the frame, surface, accent,
drag-handle, corner action, overlay link and the badge/title/description/footer
slots live there, while each card keeps its own role, edition, counts and
actions. The visual body of a character card is `CharacterCardView`; the
dashboard wrapper and the archive/trash entries both use it, and tables reuse
`PartyCard` itself. Archive and trash cards therefore keep the main-screen
look with `surface="muted"`; the layout is not re-implemented per list.
Owner actions in both tabs use `ArchiveCardActions`
(`src/components/archive/archive-card-actions.tsx`): the same right-aligned
restore button and destructive icon in the same sizes, for sheets and tables
alike.

## Status families

### Deltas from the board worth knowing

The board is the agreed visual reference; a few role-specific values differ
from the start values:

- `muted-foreground` is slightly adjusted per theme (`228 10% 42%` light,
  `228 8% 64%` dark, `28 12% 38%` warm) to keep 4.5:1 on the real surfaces.
- `--destructive` in dark is `0 55% 48%` (filled button); the board's pale
  `danger` `0 55% 82%` is the text/icon colour and maps to
  `destructive-soft-foreground`.
- Warm `--destructive` is `8 55% 40%` for the filled button; the text colour
  on the soft surface is `8 55% 30%`.
- `primary-soft` is a production token (the board's lavender pill); the
  neutral “cancel” button is still `secondary`/`outline`, not a soft primary.

Each family has a strong colour for icons/emphasis, a soft surface and a text
colour for that surface.

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Primary | `232 53% 50%` | `232 53% 91%` | `232 45% 34%` |
| Success | `152 45% 22%` | `150 30% 94%` | `152 45% 22%` |
| Warning | `32 65% 22%` | `40 60% 93%` | `32 65% 22%` |
| Info | `232 50% 28%` | `230 50% 95%` | `232 50% 28%` |
| Danger | `0 60% 44%` | `0 55% 94%` | `0 60% 32%` |

Dark theme:

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Primary | `232 55% 55%` | `232 55% 22%` | `232 70% 86%` |
| Success | `152 35% 82%` | `152 25% 18%` | `152 35% 82%` |
| Warning | `40 65% 82%` | `40 30% 18%` | `40 65% 82%` |
| Info | `230 60% 85%` | `230 30% 20%` | `230 60% 85%` |
| Danger | `0 55% 48%` | `0 30% 20%` | `0 55% 82%` |

Warm theme:

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Primary | `232 38% 42%` | `232 30% 90%` | `232 35% 30%` |
| Success | `145 30% 22%` | `80 25% 92%` | `145 30% 22%` |
| Warning | `32 65% 22%` | `38 55% 92%` | `32 65% 22%` |
| Info | `220 25% 30%` | `220 20% 92%` | `220 25% 30%` |
| Danger | `8 55% 40%` | `12 45% 92%` | `8 55% 30%` |

The strong dark danger is a filled-button colour; the pale dark danger is the
text/icon colour on the soft surface. Warm/dark destructive values are
deliberately role-specific: `--destructive` for a filled button,
`--destructive-soft-foreground` for text.

The same split applies to plain surfaces: on the dark card `destructive` is
2.79:1, so danger text and icons use `destructive-soft-foreground` (8.87:1).
Older `text-destructive` call sites are tracked debt; new code must not copy
that pattern.

## Components

| Component | Contract |
| --- | --- |
| `Alert` | `variant="success" / "warning" / "info" / "destructive"`, soft surface + matching icon; text is not colour-only |
| `Badge` | soft fill only: `default` = primary-soft role, `success`/`warning`/`info`/`destructive` = status families, `secondary` = neutral, `outline` = marker such as “you”. Never `bg-primary`/`bg-destructive` on a badge |
| `Toast` | semantic variant, soft surface, strong icon; destructive keeps a clear action |
| `Button` | `default` = primary, `destructive` = strong danger, `outline`/`secondary` = neutral surface; no ad-hoc hex |
| `Input`/`Textarea` | `--input` border, `--ring` focus, `--background`/`--card` surface; 16px on mobile |
| `Card` | `--card` surface, `--border`; list cards on `/` and `/tables` opt into `--card-raised` via `data-card-surface="raised"`, dialogs stay on `--card`; do not tint a card with a status colour except via the semantic soft surface |
| `PageHeader` | one `h1`, title/description/meta/actions; width from the shell contract |
| `InfoTip` | compact «i» help (`src/components/ui/info-tip.tsx`): native icon `Button` (`type="button"`, `variant="ghost"`, `size="icon-sm-touch"`) with `aria-label` and `aria-haspopup="dialog"`; opens a `PopoverContent` (`role="dialog"`, the same `aria-label`, `data-info-tip-content`) on click/tap or Enter/Space; Esc and an outside click close it and return focus to the icon; the text exists only while open; `testId` names the button and `${testId}-content`; the scene toolbar uses it for `vertexHint`/`arcHint` (`scene-vertex-hint`) |

### Role and status badges

One mapping, shared by the admin user list, dialogs and plugin surfaces. A
badge carries text; colour and the hairline border only reinforce it.

| Meaning | Variant | Fill | Text |
| --- | --- | --- | --- |
| Administrator | `default` | `primary-soft` | `primary-soft-foreground` |
| Tester | `info` | `info-soft` | `info-soft-foreground` |
| User | `secondary` | `secondary` | `secondary-foreground` |
| You (marker) | `outline` | transparent | `foreground` |
| Active / confirmed | `success` | `success-soft` | `success-soft-foreground` |
| Pending / test | `warning` | `warning-soft` | `warning-soft-foreground` |
| Blocked / bounced / lost | `destructive` | `destructive-soft` | `destructive-soft-foreground` |
| Hidden / archived | `secondary` | `secondary` | `secondary-foreground` |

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

| Element | Default | Compact | Notes |
| --- | --- | --- | --- |
| Button | 40px (`h-10`) | 36px (`size="sm"`) for text; 32px (`dense`) in dense rows | icon-only sizes are separate; phone touch target ≥40px |
| Input / Select | 40px | — | border `--input`, focus ring `--ring`, 16px font on phones |
| Badge | 20px pill | `text-10px` for dense sheet rows | full radius, soft fill, 25% hairline border |
| Table header | 48px (`h-12`) | — | `text-muted-foreground`, left aligned, no fill |
| Table row | `p-4` | `p-2` in sheet dialogs | bottom border, hover `muted/50` |
| Card | radius 8px, `p-6` | `p-4` for stat cards | surface `--card`, border `--border` |

### Icon-only sizes

| Variant | Size | Use |
| --- | --- | --- |
| `icon-xs` | 24 | dense sheet rows, counters, conditions |
| `icon-sm` | 28 | DH equipment/skills, dense dnd5e steppers |
| `icon-md` | 32 | admin/archive tables, dialogs, notes |
| `icon` | 40 | header, toolbars, default actions |
| `sm` (text) | 36 | text buttons, not icon-only |
| `dense` / `dense-icon` | 32 (44 on phones) | dense card rows; paired with each other |
| `touch` / `touch-icon` | 44 on phones, 40 above | card actions and any touch target |
| `xs` (text) | 28 | dense filters and list rows; paired with `icon-sm` |
| `icon-header` | 32, 36 from `md` | header actions |
| `icon-xs-touch` / `icon-sm-touch` | 24 / 28, 40 below `md` | dialog and list rows that need a phone touch target |

Sizes come in pairs: a mixed row uses `default`+`icon`, `dense`+`dense-icon`,
`touch`+`touch-icon` or `xs`+`icon-sm`. The base size comes from the variant: a
raw `h-6`/`h-7`/`h-8`/`h-9` on a `Button` is a defect — density and touch
targets live in the variant, and `tests/unit/ui-kit.test.ts` fails on any
height class left in `className`. Until the core is migrated, the remaining
height classes are listed in the kit registry (`ALLOWANCES.buttonHeights`) with
a reason and a removal target; the gate fails both on a new one and on a stale
entry, so the list can only shrink.

### Board

The palette board mirrors this page and the tokens above; open it
when building a new screen, and copy the component anatomy rather than a
one-off class: [theme-palette.html](/ui/theme-palette.html).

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
by `tests/unit/ui-contract.test.ts`. If a token changes, update this JSON and
the CSS together; the test fails on a mismatch.

Two more gates keep the direction:
`tests/unit/theme-contrast.test.ts` checks text and border contrast in all
three themes, and `tests/unit/ui-kit.test.ts` rejects raw palette
classes, literal `hex`/`rgb()`/`hsl()` colours and the strong
`text-destructive` in production `src/` (standalone files and an explicit
`ui-kit: allow — <reason>` line are the only exceptions).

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

## Accent text, InfoTip and map labels

- **Accent links and «Saved».** Connect links/address (`connect-view.tsx`), the
  «Saved» badges (`scene-editor.tsx`, `gm-run-header.tsx`) and other accent
  text on `--card` use `text-primary-soft-foreground` (Rule 10). The contrast
  matrix in `tests/unit/theme-contrast.test.ts` includes the
  `primary-soft-foreground/card` pair: 9.38 / 9.94 / 9.54 in light / dark /
  warm. The scene editor's «Saved» badge is the documented exception that keeps
  `bg-primary/10` with that text token (7.68 / 8.11 / 9.83); the soft-fill rule
  in Rule 3 still applies to every other badge. `tests/unit/connect-view.test.ts`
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
- **One card template for GM and player (D96).** Player scene and location
  cards reuse the GM card templates (`SceneCard` and `LocationCard` with
  `audience="player"`): the same 16:10 preview, title, counters and «Open
  location»/«Open» buttons. The player's location preview is the token-free
  composite map from the allowlist detail (empty locations show the same empty
  state); the player gets no GM menu/edit/delete controls, no tokens or
  portals, and keeps `player-location-card`/`player-location-preview`/
  `player-location-open` test ids plus `data-audience="player"`.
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
