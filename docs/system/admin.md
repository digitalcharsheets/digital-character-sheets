---
title: "Admin and ops"
description: "The admin panel as a system: users and roles, site settings, the games catalog, stats and mail status"
---

# Admin and ops

The admin system is the operator's surface: list and edit users, create and
restore accounts, block and delete, set roles, switch site modes, manage the
games catalog and read the mail queue. It is a normal Next.js page and a set of
route handlers, but every admin call is authorised on the server — a hidden
menu item is a convenience, not a guard.

## Overview

The panel is four real URLs (`/admin`, `/admin/users`, `/admin/manage`,
`/admin/mail`) that share the sudo provider and the same server-side checks.
`requireAdmin` reads the role from `users/<uid>/user.json`; a missing or invalid
role is `user`, and without a session the API answers `401`, for a non-admin
`403`. The client-side role copy in localStorage only decides whether the menu
item is rendered.

Two kinds of state are edited here. **Accounts** — role, login, display name,
password reset, `mustChangePassword`, block/unblock, delete into the 14-day
trash and restore from it. **Instance settings** — the runtime toggles in
`<data-dir>/site-settings.json` (registration, staff-only sign-in, maintenance)
and the games catalog (`published`/`test`/`hidden`, theme and demo flags, the
optional site title). Static instance parameters stay in `dcs.config.json`;
the panel never becomes a third way to set them.

## Current files

| Area                | Files                                                                                                                                                            | Responsibility                                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry               | [`src/lib/admin/index.ts`](../../src/lib/admin/index.ts)                                                                                                         | One public entry: the 6 actions and 4 types the admin routes and components use.                                                                                       |
| Users               | [`src/lib/admin/users/`](../../src/lib/admin/users) — `list.ts` (62), `filters.ts` (108), `summary.ts` (41), `create.ts` (86), `patch.ts` (308), `types.ts` (31) | List, filter, sort, page, create, and the one transactional patch (name, login change, password reset, role, block/unblock) with the post-lock session/OTP revocation. |
| Account lifecycle   | [`src/lib/admin/account/`](../../src/lib/admin/account) — `delete.ts` (159), `restore.ts` (188), `characters.ts` (129)                                           | Delete into the 14-day trash (with the party cascade, login/email index updates and the reservation), restore, and the per-user sheet list (active/archive/trash).     |
| Shared and roles    | [`src/lib/admin/internal.ts`](../../src/lib/admin/internal.ts) (135), `roles.ts` (17), `stats/index.ts` (23)                                                     | Directory helpers, `hasOtherActiveAdmin` (the last-admin invariant) and the list counters.                                                                             |
| Guards              | [`src/lib/admin-auth.ts`](../../src/lib/admin-auth.ts) (89)                                                                                                      | `requireAdmin` and `requireAdminSudo`-style server checks; role normalisation.                                                                                         |
| Types and bootstrap | [`src/lib/admin-types.ts`](../../src/lib/admin-types.ts) (137), [`src/lib/admin-bootstrap.ts`](../../src/lib/admin-bootstrap.ts) (123)                           | Shared admin DTOs and the first-administrator bootstrap.                                                                                                               |
| Stats and settings  | [`src/lib/admin-stats.ts`](../../src/lib/admin-stats.ts) (74)                                                                                                    | Overview counters (active/deleted users, sign-ins, live sessions, load).                                                                                               |
| UI                  | [`src/components/admin/`](../../src/components/admin) (16 files, 3 465 lines)                                                                                    | Shell, tabs, overview, users table and dialogs, roles, site settings, games catalog, mail section, helpers.                                                            |
| Routes              | `src/app/api/admin/**` (14 handlers), `src/app/admin/**` (4 pages)                                                                                               | Users and per-user actions, restore, sheet list, settings, games, stats, mail queue.                                                                                   |

## Public entry

[`src/lib/admin/index.ts`](../../src/lib/admin/index.ts) is the only import
path for the admin routes and components; a deep import into `src/lib/admin/**`
fails `npm run systems:check`. `admin-users.ts` no longer exists: the user and
account domains live in `admin/users/` and `admin/account/`, while the small
`admin-*.ts` modules (auth, types, bootstrap, stats) stay next to them.

The system imports `@/lib/identity` for account creation and reservations and
`@/lib/mail` for the contact status; the account-deletion flow additionally
cascades the user's tables through `@/lib/parties` and revokes the guest share
links through `@/lib/characters` — both inside the same deletion, which is why
those dependencies are allowed.

## Invariants

- Authorisation is server-side only: `requireAdmin` resolves the uid from the
  session and the role from `user.json`. A client-side role never authorises
  anything.
- The uid is never taken from a query or body; the target account comes from
  the path and is validated.
- Blocking an account revokes its sessions on the next request, a password
  reset also removes TOTP, and account deletion always requires the typed login
  (and goes to the trash, not to an immediate erase).
- Protected settings changes use the 10-minute sudo window; the panel does not
  bypass it.
- Second factors are the owner's business: the panel cannot enable or disable
  someone else's email code or TOTP, cannot read a code in flight, a TOTP
  secret or a backup code. Only the existing `totpEnabled` summary is exposed.
- Runtime toggles live in `<data-dir>/site-settings.json`; static parameters
  live in `dcs.config.json`. The panel does not create a third way.
- The games catalog is data, not a build step: enabling or hiding a plugin
  never changes the build, and a hidden/disabled plugin leaves existing sheets
  read-only.
- Stats and mail status are read-only projections; the mail section controls
  only the queue (pause, test, campaign), never the SMTP configuration.

## Consumers and dependencies

The allowed dependencies are `storage`, `kernel`, `identity`, `mail`,
`characters`, `parties`, `games` (the plugin catalog contract) and `ui-kit`
(the screens).
The account-deletion flow deliberately cascades the user's tables through the
parties entry and revokes the guest share links through the characters entry
inside the same lock; that duplication of the identity deletion flow is
recorded as debt above. `components/admin` uses the `@/lib/admin` entry, the
kernel and the UI kit.

## Gates and tests

- `npm run systems:check` lists admin as `enforced`: imports only within the
  allowed list, no deep imports into its folder, new files at most 800 lines.
- Unit tests: `tests/unit/admin/api.test.ts`, `bootstrap.test.ts`,
  `games.test.ts`, `games-demo.test.ts`, `reservations.test.ts`,
  `users.test.ts`, plus `tests/unit/admin-helpers.test.ts`.
- Visual specs cover the admin dashboard, users, management and mail screens on
  desktop, mobile and tablet.
- The smoke suite exercises the admin API guards through HTTP.

## Known debt

- The account-deletion cascade duplicates part of the identity deletion flow
  (trash move, party cascade, share revocation). It works and is tested, but a
  later change should move the whole orchestration into identity and leave the
  admin module as the API surface.
- `updateUserByAdmin` (308) is a single transactional patch with five branches;
  splitting it further would change locking, so it stays one function.
- The overview counters (`admin-stats.ts`) and the list counters
  (`admin/stats/`) are two modules with similar names; naming is a candidate
  for a cleanup.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [admin.md](../admin.md) — the panel in user-facing detail.
- [api.md](../api.md) — the admin endpoints.
- [game-modules.md](../game-modules.md) — the catalog and its manifest rules.
- [security.md](../security.md) — roles, sudo and the block rules.
