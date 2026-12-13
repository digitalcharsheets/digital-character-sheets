---
title: "Kernel"
description: "Kernel primitives: atomic storage, locks, read cache, config, ids, routes, API helpers, security and i18n"
---

# Kernel

The kernel is the layer every other system stands on: it locates the data
directory, writes JSON safely, serialises writes, caches reads, owns the
instance configuration and runtime environment, supplies ids and UI route
builders, the HTTP API helpers, the security foundations and the translation
machinery. It knows no domain and no game; it is a set of modules under
`src/lib`, not a package.

## Overview

Two rules explain most of the kernel's design. First, the application is one
Node process over one data directory: locks and caches are built around that
assumption, and a second process on the same directory is not supported.
Second, the kernel is generic: game knowledge belongs to plugins, and the
plugin gates fail a core file that reaches into a game folder or names a game
field.

The primitives fall into families: on-disk storage (paths, atomic writes,
trash), concurrency (locks and the read cache), instance configuration and
environment validation, identifiers and UI routes, HTTP helpers shared by route
handlers, security foundations (sessions, sudo, CSRF, hashing, rate limits) and
i18n.

## Current files

| Area | Files | Responsibility |
| --- | --- | --- |
| Data directory | [`src/lib/data-dir.ts`](../../src/lib/data-dir.ts) (408 lines) | One path per on-disk object: users, characters, history, archive, trash, indexes, sessions, mail, settings, parties, scenes, quarantine. `DCS_DATA_DIR` or `<cwd>/data`. |
| Atomic writes | [`src/lib/fs-atomic.ts`](../../src/lib/fs-atomic.ts) (131 lines) | `writeJsonAtomic`: temporary file in the target directory, `fsync`, `rename`, optional single `.bak`, read-cache invalidation, best-effort directory sync. |
| Locks | [`src/lib/data-lock.ts`](../../src/lib/data-lock.ts) (217 lines) | `withDataLock` — global `mkdir` mutex on `<data-dir>/.lock`; `withSheetLock` — in-process queue per key. |
| Read cache | [`src/lib/read-cache.ts`](../../src/lib/read-cache.ts) (145 lines) | Parsed-JSON cache: 512 entries, 5-minute TTL, file signature `inode:mtime:size`, write-through invalidation. |
| Trash | [`src/lib/trash.ts`](../../src/lib/trash.ts) (428 lines) | Three trashed kinds (character, account, party), metadata side files, retention and cleanup. |
| Config and env | [`src/lib/config.ts`](../../src/lib/config.ts) (271 lines), [`src/lib/env.ts`](../../src/lib/env.ts) (135 lines) | `dcs.config.json` and its env overrides; `DCS_*` schema validated at startup. |
| Ids and helpers | [`src/lib/ids.ts`](../../src/lib/ids.ts), [`src/lib/entity-ids.ts`](../../src/lib/entity-ids.ts), [`src/lib/crockford.ts`](../../src/lib/crockford.ts), [`src/lib/character-id.ts`](../../src/lib/character-id.ts), [`src/lib/utils.ts`](../../src/lib/utils.ts), [`src/lib/deep-equal.ts`](../../src/lib/deep-equal.ts), [`src/lib/routes.ts`](../../src/lib/routes.ts) | uid and login normalisation, Crockford entity/party/scene ids shared by kernel and domain code, new sheet id, `cn`, structural JSON equality, typed UI route builders. |
| API helpers | [`src/lib/api/`](../../src/lib/api) (7 files, 408 lines) | Entity tags, response envelopes, rate-limit replies, TOTP/sudo/mail failure mapping and own-account deletion. |
| Security foundations | [`src/lib/security/`](../../src/lib/security) (22 files, 3,538 lines) | Server-side sessions with `jti`, the 10-minute sudo window, CSRF origin guard, scrypt password/phrase hashing, rate limiting, payload and path validation, tokens, TOTP, CSP. |
| i18n | [`src/lib/i18n/`](../../src/lib/i18n) (11 files, 4,369 lines) | Typed key catalogue, lazy dictionary loading, `en`/`ru` dictionaries (2,073 and 2,080 lines), interpolation and plurals. |

## Public entry

There is no kernel barrel and no `src/lib/index.ts`: consumers import concrete
module paths. The only existing entry of that shape is
[`src/lib/i18n/index.ts`](../../src/lib/i18n/index.ts), which exports types and
pure helpers while the dictionaries stay behind a lazy loader. The API helpers
are imported one by one.

The direction is one explicit entry per primitive family (storage, locks,
cache, configuration, ids and routes, API helpers, security, i18n), so that
consumers stop depending on internal file placement.

## Invariants

- `DCS_DATA_DIR` is read on every call; empty or missing means `<cwd>/data`.
  Nothing writes outside the resolved data directory.
- Every JSON write goes through `writeJsonAtomic`. The temporary file lives in
  the target directory, the rename is atomic on one filesystem, and an `EXDEV`
  answer degrades to a direct write: atomicity is lost, the data is kept.
- Profile and login-index mutations, account and party deletion and session
  registry writes run under `withDataLock`. The mutex is the directory
  `<data-dir>/.lock`; a lock older than 30 seconds is treated as abandoned and
  the wait is capped at 2 seconds. The global lock excludes all keyed writes.
- A single sheet, party or document file is written under `withSheetLock` with
  a namespaced key (`sheet:<uid>/<id>`, `party:<id>`, `party-docs:<id>:<kind>`).
  Different keys run in parallel; the same key runs strictly in order.
- Reads go through the read cache. The signature makes an external edit visible
  on the next read, and a write in this process invalidates the key at once.
  The cache, and the locks, are correct only with one Node process per data
  directory. The character-list cache is a separate 64-entry / 60-second cache
  in [`src/lib/characters/store/read.ts`](../../src/lib/characters/store/read.ts).
- The uid always comes from the session, never from a query parameter or body.
  Admin authorization (`requireAdmin` in
  [`src/lib/admin-auth.ts`](../../src/lib/admin-auth.ts)) runs on the server and
  reads the role from `user.json`; the client-side role is display only.
- The session cookie is HMAC-signed and carries `jti`; live sessions are
  registered in `<data-dir>/sessions.json`, so logout and password changes
  revoke. Sudo is a signed cookie plus a server-side window of 600 seconds,
  checked against the session record. Mutations reject a foreign `Origin` /
  `Sec-Fetch-Site` pair; requests without browser headers are not blocked.
- Migrations are idempotent, write only when normalisation actually changed
  something, and never touch a record whose `schemaVersion` is newer than the
  running code.
- Trash retention is 14 days for characters, accounts and parties; record
  metadata lives in a separate file so the trashed object keeps its own schema.

## Consumers

Every other system imports the kernel directly. Parties take the data
directory, atomic writes, both locks, the read cache and trash helpers;
identity and auth take sessions, sudo, payload validation and hashing;
characters take storage, history, shares and trash; mail, admin and transfer
take the same primitives. At the time of writing 37 files use `withDataLock`,
23 import `writeJsonAtomic` and 7 use `withSheetLock`.

Pages and route handlers consume it too: API routes import the HTTP helpers;
components share `routes.ts`, `utils.ts`, `deep-equal.ts` and `i18n`.

## Gates

- `npm run plugins:imports` runs
  [`scripts/plugins/check-core-imports.mjs`](../../scripts/plugins/check-core-imports.mjs):
  core directories may import contract modules of `src/games` but never a
  plugin folder, including relative paths that resolve into one.
- `npm run plugins:purity` runs
  [`scripts/plugins/check-core-purity.mjs`](../../scripts/plugins/check-core-purity.mjs):
  core code, including its CSS, may not contain game names or curated game
  fields; the remaining CSS selectors are a ratchet.
- `npm run lint` (ESLint) and `npm run typecheck`, both steps of
  `npm run verify`, cover the kernel like any other source.
- `npm run systems:check` marks the kernel as an enforced system in
  `scripts/systems/systems.json`: it may import the plugin contract modules of
  `src/games` but no other system, and its files follow the size budgets. The
  project-wide allowlist is empty: the last legacy `kernel → mail` edge is
  gone (the mail error mapping moved to mail, the TOTP failure type and the
  address normaliser live in the kernel).

## Known debt

- No single public entry: every consumer depends on a concrete file path, and
  moving a module is a repository-wide search.
- `src/lib/api/` is grouped by request concern, not by meaning. Response
  envelopes and entity tags sit next to a domain operation (deleting one's own
  account) and next to integrations (mail, TOTP, sudo).
- Part of `src/lib/security/` — sessions, recovery, second factors — belongs to
  a future identity subsystem, which blurs the infrastructure/account line.
- The one-process-per-data-directory requirement is an operating rule, not
  something the code checks or enforces.

## Related

- [systems.md](../systems.md) — the systems map, dependency rules and owners.
- [architecture.md](../architecture.md) — stack, application layout, request flow.
- [data-storage.md](../data-storage.md) — the full on-disk layout and operations.
- [security.md](../security.md) — threat model, session, sudo and path rules.
- [i18n.md](../i18n.md) — translation keys, locales and dictionary tests.
- [api.md](../api.md) — the HTTP API and its helper conventions.
- [testing.md](../testing.md) — the gates that run in `npm run verify`.
- [decisions.md](../decisions.md) — the `D<n>` decisions referenced across docs.
