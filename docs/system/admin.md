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

| Area | Files | Responsibility |
| --- | --- | --- |
| Users and roles | [`src/lib/admin-users.ts`](../../src/lib/admin-users.ts) (1 189 lines) | List, filter, create, edit, promote/demote, reset password, block, delete into trash, restore, per-user sheet list; also reads mail contact status. |
| Guards | [`src/lib/admin-auth.ts`](../../src/lib/admin-auth.ts) (89) | `requireAdmin` and `requireAdminSudo`-style server checks; role normalisation. |
| Types and bootstrap | [`src/lib/admin-types.ts`](../../src/lib/admin-types.ts) (137), [`src/lib/admin-bootstrap.ts`](../../src/lib/admin-bootstrap.ts) (123) | Shared admin DTOs and the first-administrator bootstrap. |
| Stats and settings | [`src/lib/admin-stats.ts`](../../src/lib/admin-stats.ts) (74) | Overview counters (active/deleted users, sign-ins, live sessions, load). |
| UI | [`src/components/admin/`](../../src/components/admin) (16 files, 3 465 lines) | Shell, tabs, overview, users table and dialogs, roles, site settings, games catalog, mail section, helpers. |
| Routes | `src/app/api/admin/**` (14 handlers), `src/app/admin/**` (4 pages) | Users and per-user actions, restore, sheet list, settings, games, stats, mail queue. |

## Public entry

There is no admin entry yet: routes and components import `@/lib/admin-users`
and the small `admin-*` modules directly. The target is `src/lib/admin/index.ts`
with `users`, `roles`, `settings`, `catalog`, `stats` and `bootstrap` behind it;
`admin-users.ts` is split by those domains, and `components/admin` keeps the
screens.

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

The allowed dependencies are `kernel`, `identity`, `mail` and `games` (the
plugin catalog contract). Today `admin-users.ts` also imports `characters`
(share revocation and sheet list helpers) and `parties`, which are recorded as
debt: the per-user sheet list can go through the characters entry, and the
party cascade through the identity deletion flow. `components/admin` may use
`lib/admin`, the kernel and the UI kit.

## Gates and tests

- `npm run systems:check` lists admin in `scripts/systems/systems.json`
  (`documented` today, `enforced` after wave 3); new files stay within the
  800-line budget.
- Unit tests: `tests/unit/admin/api.test.ts`, `bootstrap.test.ts`,
  `games.test.ts`, `games-demo.test.ts`, `reservations.test.ts`,
  `users.test.ts`, plus `tests/unit/admin-helpers.test.ts`.
- Visual specs cover the admin dashboard, users, management and mail screens on
  desktop, mobile and tablet.
- The smoke suite exercises the admin API guards through HTTP.

## Known debt

- `admin-users.ts` (1 189) mixes users, roles, password reset, blocking,
  trash-based deletion and restore, plus contact-email state.
- No public entry, and `components/admin` still reaches into the same module
  from every screen.
- `admin → characters` and `admin → parties` imports are outside the allowed
  dependency list.
- Without an entry every screen and route resolves `admin-*` paths itself, so
  moving a module touches the panel in many places.

## Related

- [systems.md](../systems.md) — the map, dependency rules and owners.
- [admin.md](../admin.md) — the panel in user-facing detail.
- [api.md](../api.md) — the admin endpoints.
- [game-modules.md](../game-modules.md) — the catalog and its manifest rules.
- [security.md](../security.md) — roles, sudo and the block rules.
