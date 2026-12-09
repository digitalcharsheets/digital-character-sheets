---
title: "Tables: dashboard, invites and the table screen"
description: "Tables (parties), roles and grants, invites and joining, the table screen and the partySummary contract"
---

# Tables: dashboard, invites and the table screen

This page describes the user-facing tables layer built on top of the party API:
the dashboard, the table list, creation, invites, joining, the table screen and
the `partySummary` contract. The server model (records, access matrix, grants,
invites, documents) is described in [api.md](api.md) and
[data-storage.md](data-storage.md).

## Terms

- A **table** (UI) is a party/campaign with one game edition. "Scene" and the TV
  display are a separate phase; they are not part of this layer.
- A **member** is an account in a table. The role belongs to the membership, not
  to the account: the same user can be a GM at one table and a player at another.
- A **grant** lets a table see a sheet. It belongs to the sheet owner; the GM
  never grants access to someone else's sheet.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | "My Games": tables above characters, role filter, first-run tracks |
| `/tables` | Full list: active and archived tables, create and join |
| `/tables/new` | Game → edition → details; the edition is fixed on creation |
| `/tables/[id]` | Table screen, role-aware |
| `/tables/[id]/character/[memberId]/[characterId]` | Read-only sheet through a grant |
| `/join/[code]` | Join confirmation; the membership is created only by `POST` |

The dashboard, `/tables`, `/tables/[id]` and `/settings` use the standard content
width; the creation wizard uses the wide column and the join confirmation the
auth column ([architecture.md](architecture.md#page-shell-and-widths)).

## First run and dashboard

An empty account (`tables = 0`, `characters = 0`, welcome not dismissed) sees
two tracks instead of the dashboard: "I run a game" → `/tables/new` and "I play"
→ `/new` or the invite dialog. The choice does not fix a role; dismissing the
screen stores `welcome-dismissed` in `localStorage` and shows the normal
dashboard. The screen disappears on its own once a table or a sheet exists.

The dashboard shows up to three recent tables above the character cards. The
role filter counts "All / Running / Playing"; the cards show the edition, the
member and character counts and the latest journal date. `lastSessionAt` comes
from the journal, not from the table's `updatedAt`: renaming a table must not
look like a played session.

## Invites and joining

A code is eight Crockford base32 characters. Only its HMAC is stored, so the
code is shown once; issuing a new code revokes the previous one. The invite
dialog shows the code, a link, a locally generated QR and what a player gets by
default (full sheet with the allowed sections, or a summary only).

`/join/[code]` is a confirmation screen: `GET` renders it and never mutates.
Membership is created by `POST /api/parties/join` with the code in the body, so
a link preview or a click does not add a member. Unknown, expired and exhausted
codes share one `404`; an existing member gets an idempotent `200`.

## The table screen

The tab set depends on the role:

- **Overview** — roster preview, latest session, members.
- **Characters** — roster cards with a search field. A player's own active PC
  card leads to the editable sheet; other cards open the read-only sheet. A
  `summary` grant shows only the card and explains why the sheet is closed.
- **Notes** — GM only; players never receive the payload.
- **Handouts** — members see documents allowed by `visibility`; the GM edits.
- **Journal** — sessions with date, recap, XP and loot; `gmNotes` exists only in
  the GM payload.
- **Members** — the roster and the default access settings (who sees the roster,
  full sheet or summary, which sections are allowed). Settings apply to new
  grants, not to already issued ones.

The page polls the table card with an `ETag` every 30 seconds and the document
panels on the same interval; a stale `304` costs no render, and a background
error never replaces data that is already visible. Edits use `If-Match` with the
document revision (`428` without it, `409` on a mismatch).

Archived tables open read-only: actions are hidden, fields are disabled, and
restoring belongs to the archive phase.

## Multi-table warning

One sheet can be active in up to ten tables of the same edition. The sheet data
is shared: HP, inventory and notes change everywhere at once. The "Tables (N)"
popover in the sheet header warns about this and links to the tables; attaching a
sheet is done from the table, never from the sheet. The character-to-tables list
is owner-only: a GM reading the sheet through a grant does not receive it.

## partySummary

The table screen shows a compact sheet summary. It is an optional plugin
contract (`GameModule#partySummary`): the plugin returns a subtitle, up to three
vitals and up to five conditions as dictionary keys and values. The host does
not know where a particular edition keeps HP, wounds or conditions, and the
contract has no `initiative` field — turn order belongs to the display phase.

The roster endpoint computes the summary server-side from the sheet it already
reads for the visit card, so the UI does not issue one extra request per member.
A plugin without the method simply shows the name and the edition.

## Related

- [api.md](api.md) — party, grant, invite, document and journal endpoints.
- [data-storage.md](data-storage.md) — `data/parties/<id>/` layout and limits.
- [security.md](security.md) — access matrix, IDOR and invite invariants.
- [i18n.md](i18n.md) — `dashboard.*`, `parties.*` and `tables.*` domains.
- [architecture.md](architecture.md) — shell and content widths.
- [`src/lib/parties/types.ts`](../src/lib/parties/types.ts),
  [`src/app/tables/[id]/page.tsx`](../src/app/tables/[id]/page.tsx),
  [`src/components/parties/`](../src/components/parties/).
