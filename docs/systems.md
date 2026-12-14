---
title: "Systems map"
description: "The project's internal systems: responsibilities, public entries, dependency rules, owners and gates"
---

# Systems map

The application is one Next.js process and one repository, but internally it is
a set of **systems**: a folder (or a small group of files) with a responsibility,
a public entry, rules for what it may import and an owner. This page is the map:
which systems exist, which entry points are public, which dependencies are
allowed, who owns what and what is enforced today.

Systems are not npm packages. There is one consumer (this application), so the
contract is an `index.ts` plus a gate, not a published package. The folder tree
is in [architecture.md](architecture.md); this page says what the folders mean.

## The systems

| System | Responsibility | Current entry points | May depend on | Status |
| --- | --- | --- | --- | --- |
| **storage** | Data directory layout, atomic JSON writes, locks, read cache, path safety, entity ids, one-process guard | `@/lib/storage` (`index.ts`), `@/lib/storage/shared`, `src/lib/storage/*` | none | enforced |
| **kernel** | Trash, config, ids, routes, API helpers, security foundations, i18n | `src/lib/{trash,config,ids,routes,utils}.ts`, `src/lib/api/`, `src/lib/security/`, `src/lib/i18n/` | storage, plugin contract modules | enforced |
| **ui-kit** | Shared UI primitives (Radix/shadcn), size pairs, kit registry | `@/components/ui/*`, `src/components/ui/kit.registry.ts` | kernel | documented |
| **games** | Game plugins: manifest, registry, sheet/form/sections, dictionaries, export adapters | `src/games/plugin-api.ts`, `src/games/plugin-host.ts`, `src/games/types.ts`, `src/games/<id>/plugin.json` | plugin API only | documented (plugin gates) |
| **characters** | Character sheets: storage, schema/versioning, revisions, history, shares, trash, Excel/JSON export | `@/lib/characters` (`index.ts`, client-safe `shared.ts`), `src/context/character-context.tsx` + `src/context/characters/`, `src/components/sheets/` | kernel, ui-kit, games (contract) | enforced |
| **parties** | Tables: membership and grants, invites, documents, journal, archive/trash, scene persistence | `@/lib/parties` (`index.ts`, client-safe `shared.ts`), `/api/parties/**`, `src/components/parties/*` | kernel, scene, characters, games (contract), ui-kit | enforced |
| **scene** | Vector scenes: document model, limits, validation, edit operations, renderer and editor panels | `@/lib/scene` (`src/lib/scene/index.ts`), `src/components/scene/`, persistence `src/lib/parties/scenes.ts` | kernel, ui-kit | enforced |
| **display** | The public TV screen: link policy, payload allowlist, rate limits, screen UI | `@/lib/display` (`src/lib/display/index.ts`), `src/components/display/`, `/display/<token>`, `/api/display/<token>` | kernel, scene, parties (read-only), games (contract) | enforced |
| **identity/auth** | Accounts, sessions, two-step sign-in, TOTP, recovery, sudo window, reservations | `@/lib/identity` (`src/lib/identity/index.ts`), `src/lib/auth/`, `src/lib/{totp-service,account-reservations,email-otp-service}.ts`, `/api/auth/**` | kernel, mail, characters, parties, compliance | enforced |
| **admin/ops** | Admin panel and API: users, roles, site settings, games catalog, mail status | `@/lib/admin` (`src/lib/admin/index.ts`), `src/lib/admin-*.ts`, `src/components/admin/`, `/admin`, `/api/admin/**` | kernel, identity, mail, characters, parties, games (contract), ui-kit | enforced |
| **mail** | Optional email channel: queue, campaigns, letters, bounce/consent rules | `@/lib/mail` (`src/lib/mail/index.ts`), `/api/auth/email*`, `/api/admin/mail/**` | kernel | enforced |
| **compliance** | Privacy/terms texts, consent gate, privacy versions, legal scan tooling | `src/lib/legal/`, `scripts/legal/`, [security.md](security.md), [go-live.md](go-live.md) | kernel | documented |
| **transfer** | Portable JSON/Excel export and import, limits and error reasons, export manifest, owner-table export | `@/lib/transfer` (`src/lib/transfer/index.ts`, client-safe `shared.ts`), `src/lib/portable-table.ts`, `src/lib/export-*.ts`, `src/components/transfer/`, `/api/export*`, `/api/import` | kernel, characters, parties, scene, games (contract), ui-kit | enforced |
| **api-contract** | OpenAPI document, API pages, Scalar docs, docs map generator | `src/lib/openapi/` (`index.ts` + домены `auth`, `characters`, `tables`, `scene`, `display`, `admin`, `transfer`, `common`), [api.md](api.md), `scripts/docs/` | kernel, games (contract) | enforced |
| **engineering-meta** | Scripts, tests, pre-deploy gate, configs, generators | `scripts/**`, `tests/{unit,integration,visual,support}`, `scripts/predeploy.sh` | — | documented |

`Status` — what is enforced **today**: `enforced` means a gate in
`npm run verify` fails a violation. The games have had hard gates since the
plugin isolation work; `kernel`, `scene`, `display`, `parties` and
`api-contract` are checked by `npm run systems:check` (import direction, cycles,
file budgets, allowlist ratchet). `documented` systems are described here but
their imports are not enforced yet: the five wave-3 systems get their public
entries and `enforced` status one by one (characters, identity, mail, admin,
transfer), and the rest stay documented.

## Dependency rules

- `app/**` — thin adapters: pages and route handlers call public entries of
  systems and their API, never the internals of another system.
- `components/<system>` may import `lib/<system>`, `kernel` and `ui-kit`; a
  component of one system imports another system only through its public entry.
- `storage` is the bottom system: it imports nothing (no system and no
  `node:*` in its client-safe entry), and every system may name it in
  `mayDependOn`. It owns the data directory, atomic writes, locks, the read
  cache, path safety and entity ids. The protocol is in [storage.md](storage.md).
- `lib/<system>` may import `kernel` and the domain dependencies listed above.
  It must not import `@/components`, `@/app`, `next/*` or `node:*` outside the
  kernel (explicit exceptions live in the boundary allowlist).
- `scene` depends on `kernel` only: it must not import `parties`, `display`,
  `@/games`, `next/*` or `node:*`.
- `display` depends on `kernel`, `scene` and read-only parties data;
  `parties` depends on `kernel` and `scene`.
- `api-contract` may import domain types (`import type`) or keep its own
  schemas; it has no runtime imports from `app/` or `components/`.
- `characters` depends on `kernel`, `ui-kit` and the plugin contract; it owns
  shares (guest sheets) and history. `identity` depends on `kernel`, `mail`,
  `characters` and `parties` (account deletion revokes share links and cascades
  the owner's tables) and on `compliance` (the consent journal); `mail` on
  `kernel` only (the profile reader and the address normaliser are kernel
  modules), `admin` on `kernel`, `identity`, `mail`, `characters`, `parties` and the games
  catalog, and `transfer` on `kernel`, `characters`, `parties`, `scene`, the
  games contract and `ui-kit`.
- `games` talks to the host only through the plugin API (the existing plugin
  gates enforce the list in `scripts/plugins/boundaries.json`); the core never
  imports a plugin folder.
- Cycles between systems are errors. No system imports `app/`.

A deep import (`@/lib/parties/scenes` from another system) is a violation even
when it compiles; the public entry is the only allowed path.

## Target entry points

The systems that this architecture work owns get a single public entry and a
folder split by domain, without new packages:

```text
src/lib/scene/{index.ts, model/, ops/, render-model.ts, limits.ts, validation/}
src/lib/display/{index.ts, link.ts, payload.ts, policy.ts}
src/lib/parties/{index.ts, store/, access/, grants/, docs/, journal/, scenes/}
src/lib/characters/{index.ts, shared.ts, store/, history/, shares/, versions/, context/}
src/lib/identity/{index.ts, login/, recovery/, sessions/, second-factor/, account/, totp/}
src/lib/mail/{index.ts, config, outbox, transport, worker, templates/}
src/lib/admin/{index.ts, users/, roles/, settings/, catalog/, stats/, bootstrap/}
src/lib/transfer/{index.ts, portable-table, export, import, manifest, party-export}
src/components/scene/{scene-svg, scene-canvas, scene-viewer, toolbar/, properties/}
src/components/display/{display-screen, display-panels, display-controls, display-unavailable}
src/components/tables/data/{use-table-data, use-table-resource}
```

Persistence stays with the data owner: `parties` keeps `scenes.ts` (fs, locks,
`requireGm`), HTTP handlers stay thin adapters, and UI orchestration of the
table keeps living in `components/parties`. The render engine receives an
authorised render model, not a party record. The table client layer
(`components/tables/data/`) is part of `parties`: one hook per data need on top
of the client-safe entry, so panels stop polling on their own.

## Where boundaries are enforced

- **Games** — `scripts/plugins/check-boundaries.mjs` (import allowlist),
  `check-core-imports.mjs` (core never imports a plugin folder),
  `check-core-purity.mjs` (core does not know game ids/fields), plugin layout and
  conformance. The allowlist files carry a reason and a removal deadline.
- **Storage** — `storage` is below everything; it must stay free of imports
  into other systems and of domain knowledge. The protocol and the ownership
  table are in [storage.md](storage.md).
- **Core systems** — `npm run systems:check` (`scripts/systems/check.mjs`)
  reads `scripts/systems/systems.json` (paths, `mayDependOn`, `publicEntries`)
  and fails on a forbidden import, a deep import into another system, a cycle
  between enforced systems and an over-budget file. Legacy violations live in
  `scripts/systems/allowlist.json` with `max`, `reason` and `removeBy`; the
  ratchet only goes down and an unused entry is itself an error.
- **File budgets** — new application files stay ≤ 800 lines; the existing large
  files in `scripts/systems/budgets.json` may only shrink (the ceiling is the
  current size). Tests keep their own 400-line cap in `npm run test:layout`. A
  budget increase needs a decision and the owner's approval.
- **Other checks** — unit tests, `docs:check`, `plugins:imports`, ESLint and the
  legal/licence steps still cover behaviour and documentation.

## Owners

CODEOWNERS is deliberately not used: for two or three people a table is enough,
and GitHub handles would only block small PRs. The **role** is the contract; the
name is filled in as the team grows.

| System | Owner (role) | Wave |
| --- | --- | --- |
| storage | core maintainer (to be named) | shipped |
| kernel | core maintainer (to be named) | shipped |
| ui-kit | UI maintainer (to be named) | — |
| games | games maintainer (to be named) | — |
| characters | core maintainer (to be named) | wave 3 |
| parties | tables maintainer (to be named) | shipped |
| scene | tables maintainer (to be named) | shipped |
| display | tables maintainer (to be named) | shipped |
| identity/auth | core maintainer (to be named) | wave 3 |
| admin/ops | core maintainer (to be named) | wave 3 |
| mail | core maintainer (to be named) | wave 3 |
| compliance | product/legal owner (to be named) | — |
| transfer | core maintainer (to be named) | wave 3 |
| api-contract | core maintainer (to be named) | shipped |
| engineering-meta | core maintainer (to be named) | — |

`Wave` names the architecture wave that gives the system its public entry and
`enforced` status; a dash means the system has no upcoming boundary change.

## How two or three developers work

- **Branch per task → PR into `thfree-dev` → review by a second person → merge.**
  CI runs on PR and push; `main`/`dev` are fast-forward only and protected.
- **One active change per system.** While a system is being changed, one author
  owns it until the PR is merged; the others take other systems. This is not a
  feature freeze — it is a rule for "who is writing into this folder right now".
- **Small PRs.** One system per PR; a diff touching three or more systems is
  split. A contract change is a PR with the `index.ts` first, implementation
  after.
- **Hot files.** The OpenAPI document and the i18n dictionaries are split by
  domain, so a change touches only its domain file (an i18n string goes to the
  file of its domain, both locales in one change);
  `scripts/plugins/*.generated.ts` and `src/games/*.generated.ts` are never
  edited by hand; `CHANGELOG.md` gets one bullet in its own subsection; PNG
  baselines go in a separate commit; `docs/api.md` gets one line per endpoint.
- **Gate before merge.** `npm run verify` is green; UI changes also run the
  targeted visual specs and the `@fast` set. Never weaken a check to make it
  pass (see `AGENTS.md` §1).
- **Release.** One release at a time by the release playbook
  (`_RELEASE_RULES.md` in the workspace, outside the app repository); the
  version and the changelog are part of the release commit only.

## Enforcement snapshot (2026-12-13)

Eleven systems are `enforced` today: `storage`, `kernel`, `scene`, `display`,
`parties`, `characters`, `identity`, `mail`, `admin`, `transfer` and
`api-contract`. Four stay `documented`: `ui-kit`, `games`, `compliance` and
`engineering-meta`.

The project-wide allowlist is **empty**. Every violation found so far is fixed:
`parties`, `display`, `characters`, `identity` and `mail` have no entries, the
display/parties cycle is gone, the scene adapter lives in the scene engine, and
the table export moved to the transfer system. Budget exceptions are 6, all
ratchet ceilings that may only shrink.

## Related

- [architecture.md](architecture.md) — stack, layout, request flow, client state.
- [storage.md](storage.md) — the write protocol, ownership, locks, instance guard
  and backup policy.
- [system/storage.md](system/storage.md) — the storage system contract.
- [system/kernel.md](system/kernel.md) — trash, config, security, ids and the API layer.
- [system/parties.md](system/parties.md) — tables, grants, invites and scenes.
- [system/scene.md](system/scene.md) — the scene document and the renderer.
- [system/display.md](system/display.md) — the public screen and its policy.
- [system/characters.md](system/characters.md) — sheet storage, revisions,
  history, shares, archive and trash.
- [system/identity.md](system/identity.md) — accounts, sessions, second factors,
  recovery and sudo.
- [system/mail.md](system/mail.md) — the optional email channel and its queue.
- [system/admin.md](system/admin.md) — the operator panel, roles and settings.
- [system/transfer.md](system/transfer.md) — the portable envelope, manifest and
  import rules.
- [testing.md](testing.md) — the gates in `npm run verify`.
- [development.md](development.md) — scripts, style and remote gates.
- [decisions.md](decisions.md) — the architectural decisions behind these rules.
- [`AGENTS.md`](../AGENTS.md) — the stop-list and architectural invariants.
