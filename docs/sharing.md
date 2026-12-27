---
title: "Sharing a character sheet"
description: "Read-only guest links: owner flow, token model, public page, privacy"
---

# Sharing a character sheet

A read-only guest link lets a game master, another player or a friend open one
sheet without an account. Link management is part of the core, not a game
module: every edition uses the same `/share/<token>` page and the same
`/api/characters/{id}/share` endpoints. The owner decides which optional
sections the guest may see.

## Overview

- One active link per sheet. Creating a new link revokes the previous one.
- The token is a bearer credential: anyone with the URL can view the sheet.
- The token is 32 random bytes (43 base64url characters). Only its SHA-256 is
  stored in `<data-dir>/shares.json` (schema v1; the reader requires
  `version: 1`). The registry is written with `{ backup: true }`, so one
  `shares.json.bak` copy of the previous registry (hashes only) is kept; the
  app never reads it, and restoring it manually can revive a just-revoked hash
  until it expires or is revoked again.
- The token is returned **once** by `POST /api/characters/{id}/share`. It cannot
  be recovered later; if it is lost, issue a new link (the old one stops
  working).
- Lifetime: 7, 30 or 90 days, or “until revoked”. The default is 30 days.
- The base sheet is always visible. The owner can switch off four optional
  sections per link — notes, inline notes on the sheet, backstory and the quest
  journal — and change that selection later without rotating the token.
- A denied section is removed from the server payload before rendering; the
  guest never receives the data, so hiding a control in CSS is not the only
  protection.

## Content permissions

Each link stores a `permissions` object:

| Key          | What it controls                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `notes`      | The Notes dialog: the main notes field and every extra note tab.                                                                                                                                                         |
| `sheetNotes` | Inline notes inside sheet entries: `notes` in items, resources, stats, conditions and similar fields, plus the dedicated `statNotes`, `hitPointsNotes` and `hpTracking` fields. Quest notes are not part of this switch. |
| `backstory`  | The backstory text and the control that opens it (DH button, D&D accordion).                                                                                                                                             |
| `quests`     | The read-only quest journal with objectives, rewards, locations, NPCs and the notes inside each quest.                                                                                                                   |

All four default to `true`, which matches links issued before this selection
existed. The base sheet (characteristics, combat, inventory, spells, skills and
other edition fields) is not optional: the link is still a sheet link.

The server filters the sheet in one pass: top-level `notes`/`noteTabs`,
`backstory` and `questLog` are dropped when their permission is off, and inline
note fields are dropped when `sheetNotes` is off — nested `notes`, plus
`statNotes`, `hitPointsNotes` and `hpTracking` at the root and inside nested
entities (for example a D&D companion). Quest notes stay while `quests` is on.
Game modules then hide the matching controls through the `shareAccess` field of
the character context, so a guest does not see a button that would open an
empty section. The rules are game-agnostic: a plugin opts in by reading
`shareAccess`, the core never checks a concrete edition id.

## Owner flow

1. Open a sheet and press the share button.
2. Choose a lifetime and the sections the guest may see.
3. Create the link and copy the shown URL. It is displayed only in this dialog
   session.
4. Later the same dialog shows whether a link is active, when it was created
   and when it expires, and lets the owner adjust the sections with
   **Save access**. The URL stays the same.
5. “Issue a new link” rotates the token; “Revoke link” removes it immediately.

The API:

| Method   | Path                         | Purpose                                                                                                                                                |
| -------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/characters/{id}/share` | Status without the token (`active`, `createdAt`, `expiresAt`, `includeHistory`, `permissions`).                                                        |
| `POST`   | `/api/characters/{id}/share` | Create or rotate. Body `{ "expiresInDays": 7 \| 30 \| 90 \| null, "includeHistory": false, "permissions": { … } }`.                                    |
| `PATCH`  | `/api/characters/{id}/share` | Update the active link's `permissions` and/or `includeHistory` without rotating the token. Permission keys that are omitted keep their current values. |
| `DELETE` | `/api/characters/{id}/share` | Revoke; idempotent.                                                                                                                                    |

All four require the owner's session. The uid comes from the signed cookie and
the sheet id is validated before any disk access. `PATCH` answers
`404 reason: share_not_found` when the link expired or was revoked, so the
client does not report a saved setting that no longer applies.

## Public page

`GET /share/<token>` is a server component:

1. validate the token shape;
2. hash it and find the record in `shares.json`;
3. check the expiry, that the owner profile exists and is not blocked, and that
   the sheet still exists;
4. read and normalize the sheet through its edition plugin;
5. strip content denied by the link's `permissions`;
6. strip `userId` and every `__*` key recursively;
7. render the same sheet dispatcher as `/character/<id>`, but read-only.

The page is `force-dynamic`: revoking a link or changing its permissions takes
effect on the next request, there is no page cache. Invalid, expired, revoked or
otherwise unusable tokens all render the same “link is invalid” screen, so the
URL cannot be used to confirm that a link once existed. Next may answer `200`
for that screen because the root loading boundary streams the shell before the
page resolves; the response contains no sheet data, no uid and the
`noindex`/`no-store` headers.

Read-only is enforced at two levels:

- UI: a dedicated character context with `readOnly`, `shareAccess` and no-op
  mutations; form controls are read-only, narrative/experience sheets open in
  view mode without edit/delete, and the notes and quest dialogs are the
  read-only variants. Collapsibles, info popovers and the history tab keep
  working;
- server: there is no public mutation API, and every owner endpoint requires the
  session cookie.

On a phone the guest gets the same compact section rail as the owner, but only
with the sections allowed by the link: the Notes and Quest Journal rail items
appear only when `permissions.notes` or `permissions.quests` is on. On `md+` the
header exposes the same two tools when they are allowed.

## Optional history

The owner can tick **Show the change history**; the flag is off by default. It
is stored as `includeHistory` in `shares.json`, and rotating the link copies the
current choice. It can also be changed on an active link with `PATCH`.

The guest gets a second tab with the same timeline: sessions, old/new values,
added/removed entries and plugin labels. The link carries only the latest
**20 sessions / ~500 changes**; there is no “Show more”, no clear button and no
link back to the owner's account. Values are sanitized like the sheet
(`userId`/`__*` removed, including inside truncated JSON previews), so the guest
never receives the owner's uid.

History is filtered by the same content permissions: changes to notes,
`noteTabs`, backstory or the quest journal are dropped when that section is off,
and inline note values (`notes`, `statNotes`, `hitPointsNotes`, `hpTracking`)
are stripped when `sheetNotes` is off. Inline note fields are also redacted in
truncated JSON previews of added/removed entries. Enabling the
flag still exposes **old values** of the sections that remain allowed,
including text removed from the current sheet. Revoking the link or deleting the
sheet removes access; the owner still controls the log from
`/character/<id>/history`.

## Privacy and security notes

- The token is in the URL: it may appear in browser history, proxy access logs
  and bookmarks. Treat `/share/*` logs like the data directory.
- `/share/*` responses carry `X-Robots-Tag: noindex, nofollow, noarchive`,
  `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- The owner's uid, login and email are not rendered; only the sheet data and
  the character name in the page title.
- A blocked owner invalidates the link while the block is active; after an
  unblock it works again unless it expired or was revoked. Deleting the account
  or the sheet revokes it permanently.
- There is no password on the link and no view counter.
- Change history is opt-in per link (see below); by default the guest sees only
  the current sheet.

## Related

- [api.md](api.md) — endpoint table and status codes
- [data-storage.md](data-storage.md) — `shares.json`, its `.bak` and cleanup
  rules
- [storage.md](storage.md#backups) — backup policy and the `.bak` manifest
- [security.md](security.md) — threat model and invariants
- [`src/lib/shares.ts`](../src/lib/shares.ts) — token store
- [`src/lib/share-permissions.ts`](../src/lib/share-permissions.ts) — permission keys and defaults
- [`src/app/share/[token]/page.tsx`](../src/app/share/[token]/page.tsx) — public page
