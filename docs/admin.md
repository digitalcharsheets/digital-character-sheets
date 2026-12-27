---
title: "Administration"
description: "/admin, roles, first administrator, profile checks, block/delete rules"
---

# Administration

The admin panel lives at **`/admin`**. It is a normal Next.js page, but every
admin API call is guarded on the server: `GET /api/admin/users` returns `401`
without a session and `403` for a non-admin. The page has the same role guard on
the client: anyone who is not an administrator (a regular user or a guest) is
redirected to `/error/403`, and the panel is not rendered. A `401` from an admin
API call (the session expired while the panel was open) sends the page to
`/login?next=…`; a `403` goes to `/error/403`. The role is read from
`users/<uid>/user.json` — the client-side copy in localStorage only controls
whether the menu item is visible.

`/error/403` is an error screen: it is not a Back target and has no header
arrow. It offers a back-like **Back to Dashboard**, and its **Back** button
appears only when there is an earlier place in the app history and steps to that
previous place; a cold 403 therefore does not leave a dead Back button.

## Tabs

The panel is split into four real URLs:

| Tab        | URL             | Contents                                                                             |
| ---------- | --------------- | ------------------------------------------------------------------------------------ |
| Overview   | `/admin`        | Active/deleted counts, sign-ins 24 h/7 d, live sessions and server load.             |
| Users      | `/admin/users`  | Search, role/status filters, sorting, pagination, create/restore, edit/block/delete. |
| Management | `/admin/manage` | Site modes, games and editions, site title.                                          |
| Mail       | `/admin/mail`   | Mail queue, pause, test letter and service campaign.                                 |

All four tabs share the `SudoProvider`, the same access panel and the same
server-side checks.

## What the panel can do

- list users with role / status / sheet count, filter by role and status, sort
  by user, role, status, sheets, creation date or last login, and page through
  results 25/50/100 at a time;
- create a user with a role, generated password and generated English recovery
  phrase (shown once, copyable);
- restore an account from the 14-day trash, with a remaining-days hint;
- manage **Games & editions** visibility (`published` / `test` / `hidden`), the
  per-edition theme/demo flags and the optional site-title override;
- edit display name and login, reset a password, promote or demote, toggle
  `mustChangePassword`;
- block or unblock — blocking invalidates existing sessions on the next request;
- delete an account into the trash (typed-login confirmation);
- open a read-only list of a user's sheets: active, archived and trashed, with
  status badges and the trash deadline.

The API behind it is documented in [api.md](api.md).

**Second factors are the owner's business.** The panel cannot enable or disable
email sign-in codes for somebody else, cannot see a code in flight and cannot
read a TOTP secret or backup code. An administrator password reset and blocking
an account do revoke outstanding sign-in codes, and a password reset also
removes TOTP: the owner must then enrol again. `/settings` shows the status of
both methods to the owner only; nothing about the second factor is exposed to
other roles through the admin API beyond the existing `totpEnabled` summary.

## Roles and guards

- `role: "admin" | "tester" | "user"` is stored in `user.json`; a missing or invalid value
  is treated as `user`.
- `requireAdmin(request)` in [`src/lib/admin-auth.ts`](../src/lib/admin-auth.ts)
  is the read-only server-side gate. It calls `getSessionUid()` (cookie, profile
  existence, block state) and then checks the role.
- `requireAdminSudo(request)` is the mutation gate: the same role check plus
  `requireSudo()` — an active 10-minute window in `sessions.json` and the
  httpOnly `__Host-dcs_sudo` cookie. The password is never read from the admin
  request body; the UI uses `sudoFetch`, gets `403 reason: sudo_required`, opens
  the shared dialog and retries once.
- Invariants enforced by [`src/lib/admin`](../src/lib/admin) (`users/` and `account/`):
  - you cannot demote or block your own account;
  - you cannot delete your own account from `/admin` (use `/settings`);
  - you cannot demote, block or delete the **last active administrator**;
  - deleting an account moves its directory and sheets to the trash for 14
    days, revokes sessions and share links, and reserves its login and verified
    e-mail until the trash is purged;
  - restoring an account returns the newest non-expired trash copy, the login
    index and the verified e-mail; guest links and sessions do not come back;
  - the reserved login/e-mail cannot be used by registration, admin creation or
    a login rename while the trash copy exists.

## Character rows in the admin dialog

The per-user "sheets" dialog lists generic fields only: id, name, `systemId`,
the raw sheet, the file mtime and a status (`active`,
`archived`, `trashed`). Trashed rows carry `deletedAt`/`expiresAt` from the
sheet's `meta.json`; if the whole account is in the trash, its rows are shown
as trashed with the account deadline. The label in the details column is built
by the plugin (`CardSummary` slot), so the admin panel does not know what a
level, a rank or a class is — the same rule as the rest of the core
(see [architecture.md](architecture.md)).

The top of the dialog shows counts for active, archived and trashed sheets.
The **Character sheets** card on the overview still counts active sheets only.

## Game visibility

`/admin/manage` has a **Games & editions** section backed by
`GET/PUT /api/admin/games` (admin only; `PUT` requires sudo). For every installed plugin it shows
the manifest data — version, sheet schema version, conformance tag and host API
dependency — plus independent switches stored in
`<data-dir>/settings/game-catalog.json` (v2):

The line under the version badge reads `Schema <schemaVersion> · <conformance>
· host API <pluginApi>` (labels follow the UI language): the sheet format the
plugin writes, the `tests.conformance` tag (CI/admin metadata, never executed
at runtime), and the Plugin API range from `pluginApi` that the generator
actually checks against the host. Version axes and their bump rules are in
[development.md](development.md); manifest fields are in
[plugin-sdk.md](plugin-sdk.md).

| Control              | Stored as                  | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Current visibility   | `plugins[id].visibility`   | Overrides the manifest `defaultStatus`:                                                                                                                                                                                                                                                                                                                                                                                                                |
| Enabled              | `plugins[id].enabled`      | `false` removes the plugin from creation, menus and `/demo`; existing sheets open read-only with a banner and JSON export still works (D9).                                                                                                                                                                                                                                                                                                            |
| Use the game's theme | `plugins[id].useHostTheme` | `true` replaces the plugin palette and font with the core ones on the sheet, `/share` and `/demo`; layout and CSS module stay. Default `false`. The gear button in the Settings column opens the per-edition dialog. A player can additionally opt out of game themes globally in **Settings → Interface**; there the switch is off by default, so on an owned sheet the plugin theme appears only when the admin allows it and the player enables it. |

Tags from the manifest are stored but intentionally not displayed (D15).
The visibility matrix:

| Status      | Who sees it in `/new`, `/demo` and menus |
| ----------- | ---------------------------------------- |
| `published` | everyone (including guests)              |
| `test`      | `tester` and `admin`                     |
| `hidden`    | `admin` only                             |

The same section also shows a **Demo** link for plugins whose manifest declares
a demo entry, and the **Site title** card below it.

Hiding affects **creation and menus**, not opening existing sheets: the owner
can still open sheets of a hidden edition, and `GET /api/characters` does not
filter by status. The server enforces the matrix on `POST /api/characters`
(`403 module_forbidden`) and the client only mirrors it.

The same catalog file may override the header title (`siteTitle`). Leave it
empty to return to the built-in brand.

## First administrator and startup checks

[`src/instrumentation.ts`](../src/instrumentation.ts) calls
[`src/lib/startup.ts`](../src/lib/startup.ts) once per server start (dev and
production):

1. after taking the instance lock, checks the data baseline versions
   (preflight) and refuses to start on an old, newer or unreadable profile,
   sheet, scene or party (ADR 0013);
2. normalizes current-version profiles (schema 9) and fills in missing fields
   (`role`, `isBlocked`, timestamps, …) without overwriting existing values;
3. rebuilds the derived `index/logins.json`, the email index and the account
   reservations, hashes remaining plaintext recovery phrases, sweeps expired
   trash and stale party records and prunes mail retention;
4. creates a service administrator if there is **no active one**.

The generated account:

- login — `DCS_ADMIN_USERNAME` (default `admin`; if taken, `admin-2`, `admin-3`, …);
- password — 16 random base64url characters, printed to the server console and
  written to `<data-dir>/.initial-admin.txt` (mode `0600`, no `.bak`);
- role — `admin`, plus a `mustChangePassword` flag shown on `/settings`.

The credentials file and password stay as they are on later restarts while an
active admin exists. Change the password after the first login and delete the
file. The data-dir layout is described in [data-storage.md](data-storage.md).

## Creating a user

`POST /api/admin/users` (sudo) creates the account immediately, bypassing the
public registration switch. The dialog offers a 20-character CSPRNG password
and an 8-word English recovery phrase from a built-in 256-word list; both are
shown once with copy buttons. The password is validated by the same 12–128
policy, the phrase by the same “6 words or 24 characters” policy. By default
the account gets `mustChangePassword`; an explicit checkbox can turn it off.
The client generates the values, the server re-validates them and stores only
password/phrase hashes.

## Trash and restore

Deleting an account moves `users/<uid>` to `.trash/users/<uid>-<timestamp>`,
writes `meta.json` and reserves the login and verified `contactEmail` in
`index/reservations.json`. The row stays in the users table with status
`Deleted`, a remaining-days hint and a **Restore** action; edit/block/delete
actions are hidden. Restore returns the newest non-expired copy, drops
`meta.json`, restores the login and verified e-mail indexes and removes the
reservation. Guest links and sessions are revoked on delete and are not
restored.

The reservation is live only while the trash directory exists: after
`cleanupExpiredTrash` removes it, the login and e-mail become free even if the
derived reservation file has not been rebuilt yet. A login/email conflict on
restore is an explicit `409`, not a silent rename.

## Blocking

**Block** sets `isBlocked` in `user.json`. The next request from any existing
cookie fails (`401`), so the user is effectively signed out everywhere. The
mutation requires sudo.

## Email contact and verification

The user edit dialog shows the account's mail contact, its verification badge
and a `bounced` badge when the provider rejected the address. While the mail
channel is enabled and configured, an unverified address gets a «send again»
button; it queues the same single-use letter the user can request in
`/settings`. With mail disabled or not configured the endpoint answers `503`
and the panel keeps working.

An administrator cannot set an arbitrary verified address: verification only
happens through a token sent to that address. The unique verified-email index
is updated by the confirmation flow, not by the admin panel. Changing a login
to or from an email follows the same rules as the user's own change: the new
address waits in `pendingContactEmail`, the old contact gets an `email_changed`
notice, and password/block changes send their security notices — all only while
the mail channel is enabled and configured.

## Overview

`GET /api/admin/stats` (admin, read-only) returns active/deleted counts,
active-only sheet count, sign-ins in the last 24 hours/7 days (based on
`lastLoginAt`), live sessions and sessions created in the last hour (based on
`sessions.json`), plus uptime, load average, RSS memory and free disk
space. There is no per-user activity log: “sessions in the last hour” is a
login-based approximation, not per-action analytics.

## Mail page (`/admin/mail`)

The page shows whether mail is enabled and configured, whether the queue is
paused, the outbox/sending/sent/failed counters, the audience size and the last
worker error. Actions:

- **Pause / resume** — writes `mail.paused` into the runtime site settings; the
  worker stops taking new letters immediately and finishes the claimed ones.
- **Test to me** — queues one letter to the administrator's own verified
  address; a missing or unverified contact answers `400 no_verified_email`.
- **Service campaign** — bilingual subject/text, plain-text preview, audience
  count and an explicit confirmation. The audience is every confirmed,
  non-blocked address with `contactEmailStatus: "ok"`; no opt-in, unsubscribe
  or product letters. Deduplication uses `campaignId + uid`.
- **Reset bounce** — in the user dialog, after the address was fixed or
  changed, an administrator can clear `contactEmailStatus: "bounced"`.
- **Clear** — remove the unsent queue, the failed list, or reset the
  statistics. Resetting statistics deletes the `sent/` metadata (the «sent»
  counter becomes 0) and the state counters/last error; idempotency keys are
  kept; clearing cannot be undone.

The API re-checks the administrator role and mail readiness on every action; a
disabled or incomplete channel answers `503` and the page renders it as a
status, not an error.

## Admin screenshot tests

[`tests/visual/admin.spec.ts`](../tests/visual/admin.spec.ts) covers the user
list (en/ru), edit dialog, character-sheet list, block dialog and delete dialog
on desktop and mobile. The fixtures are three deterministic `visual-admin-*`
accounts with fixed dates/roles/blocks, seeded by `scripts/visual.sh` into the
temporary data directory. When visual tests run against an external server
(`--base-url`) there is no data directory to seed, so only the admin tests are
skipped. See [testing.md](testing.md) for the commands.

## Related

- [api.md](api.md) — admin endpoints and status codes
- [data-storage.md](data-storage.md) — `user.json` fields and the login index
- [`src/lib/admin`](../src/lib/admin) (`index.ts`, `users/`, `account/`),
  [`src/lib/admin-bootstrap.ts`](../src/lib/admin-bootstrap.ts)
