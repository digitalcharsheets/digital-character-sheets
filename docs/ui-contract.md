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
  `Toast`, `Button`, `Input`, `Card` or `PageHeader`.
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
6. **No colour-only meaning.** A status has text and an icon as well as colour.
7. **Shell and heading.** Page width and one `h1` follow
   [architecture.md](architecture.md#page-shell-and-widths); narrow columns are
   centered (D35).
8. **Change is paired.** If a value changes, update this page, the palette
   board, `globals.css` and the contrast test in the same change.

## Surfaces, fields and borders

| Role | Token | Light | Dark | Warm |
| --- | --- | --- | --- | --- |
| Page background | `--background` | `240 18% 94%` | `228 10% 11%` | `38 38% 92%` |
| Body text | `--foreground` | `228 12% 13%` | `40 8% 96%` | `28 18% 16%` |
| Card / popover | `--card` | `240 12% 96%` | `228 9% 15%` | `38 30% 95%` |
| Secondary text | `--muted-foreground` | `228 10% 42%` | `228 8% 64%` | `28 12% 38%` |
| Border | `--border` | `235 12% 78%` | `228 8% 30%` | `35 15% 72%` |
| Field border | `--input` | `235 10% 55%` | `228 8% 46%` | `35 12% 52%` |
| Primary action | `--primary` | `232 53% 50%` | `232 55% 55%` | `232 38% 42%` |
| On primary | `--primary-foreground` | `0 0% 100%` | `0 0% 100%` | `0 0% 100%` |
| Focus ring | `--ring` | `232 53% 50%` | `232 60% 66%` | `232 38% 42%` |

The palette board also shows a soft indigo “cancel” button. In the app the
neutral secondary/outline variant is `--secondary`/`--accent`; the board’s
`primary-soft` is a reference for a soft primary action, not a separate
production token. Do not invent a local indigo; use `bg-primary/10 text-primary`
if a soft primary action is genuinely needed.

## Status families

### Deltas from the board worth knowing

The board is the agreed visual reference; three role-specific values differ
from the start values:

- `muted-foreground` is slightly adjusted per theme (`228 10% 42%` light,
  `228 8% 64%` dark, `28 12% 38%` warm) to keep 4.5:1 on the real surfaces.
- `--destructive` in dark is `0 55% 48%` (filled button); the board's pale
  `danger` `0 55% 82%` is the text/icon colour and maps to
  `destructive-soft-foreground`.
- Warm `--destructive` is `8 55% 40%` for the filled button; the text colour
  on the soft surface is `8 55% 30%`.

The neutral “cancel” button is `secondary`/`outline`; the board’s
`primary-soft` is a reference for a soft primary action, not a production
token.


Each family has a strong colour for icons/emphasis, a soft surface and a text
colour for that surface.

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Success | `152 45% 22%` | `150 30% 94%` | `152 45% 22%` |
| Warning | `32 65% 22%` | `40 60% 93%` | `32 65% 22%` |
| Info | `232 50% 28%` | `230 50% 95%` | `232 50% 28%` |
| Danger | `0 60% 44%` | `0 55% 94%` | `0 60% 32%` |

Dark theme:

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Success | `152 35% 82%` | `152 25% 18%` | `152 35% 82%` |
| Warning | `40 65% 82%` | `40 30% 18%` | `40 65% 82%` |
| Info | `230 60% 85%` | `230 30% 20%` | `230 60% 85%` |
| Danger | `0 55% 48%` | `0 30% 20%` | `0 55% 82%` |

Warm theme:

| Family | Strong | Soft | On soft |
| --- | --- | --- | --- |
| Success | `145 30% 22%` | `80 25% 92%` | `145 30% 22%` |
| Warning | `32 65% 22%` | `38 55% 92%` | `32 65% 22%` |
| Info | `220 25% 30%` | `220 20% 92%` | `220 25% 30%` |
| Danger | `8 55% 40%` | `12 45% 92%` | `8 55% 30%` |

The strong dark danger is a filled-button colour; the pale dark danger is the
text/icon colour on the soft surface. Warm/dark destructive values are
deliberately role-specific: `--destructive` for a filled button,
`--destructive-soft-foreground` for text.

## Components

| Component | Contract |
| --- | --- |
| `Alert` | `variant="success" / "warning" / "info" / "destructive"`, soft surface + matching icon; text is not colour-only |
| `Badge` | same families, `soft`/outline; status badges use the family pairs, not `bg-green-100` |
| `Toast` | semantic variant, soft surface, strong icon; destructive keeps a clear action |
| `Button` | `default` = primary, `destructive` = strong danger, `outline`/`secondary` = neutral surface; no ad-hoc hex |
| `Input`/`Textarea` | `--input` border, `--ring` focus, `--background`/`--card` surface; 16px on mobile |
| `Card` | `--card` surface, `--border`; do not tint a card with a status colour except via the semantic soft surface |
| `PageHeader` | one `h1`, title/description/meta/actions; width from the shell contract |

## Drift guard

The table below is machine-readable and checked against `src/app/globals.css`
by `tests/unit/ui-contract.test.ts`. If a token changes, update this JSON and
the CSS together; the test fails on a mismatch.

<!-- ui-tokens -->
```json
{
  "light": {
    "background": "240 18% 94%",
    "foreground": "228 12% 13%",
    "card": "240 12% 96%",
    "muted-foreground": "228 10% 42%",
    "border": "235 12% 78%",
    "input": "235 10% 55%",
    "primary": "232 53% 50%",
    "primary-foreground": "0 0% 100%",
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
    "muted-foreground": "228 8% 64%",
    "border": "228 8% 30%",
    "input": "228 8% 46%",
    "primary": "232 55% 55%",
    "primary-foreground": "0 0% 100%",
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
    "muted-foreground": "28 12% 38%",
    "border": "35 15% 72%",
    "input": "35 12% 52%",
    "primary": "232 38% 42%",
    "primary-foreground": "0 0% 100%",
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

## Related

- [architecture.md](architecture.md) — shell, widths, `PageHeader`.
- [testing.md](testing.md) — visual contract and the 144 matrix.
- [decisions.md](decisions.md#related) — D35.
