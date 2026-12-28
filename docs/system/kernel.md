---
title: "Kernel"
description: "Kernel primitives: trash, config, ids and routes, API helpers, security foundations and i18n"
---

# Kernel

The kernel is the layer every other system stands on: it owns trash, the
instance configuration and runtime environment, ids and UI route builders, the
HTTP API helpers, the security foundations and the translation machinery; the
data directory, atomic writes, locks and the read cache live in the bottom
[storage](storage.md) system. It knows no domain and no game; it is a set of
modules under `src/lib`, not a package.

## Overview

Two rules explain most of the kernel's design. First, the application is one
Node process over one data directory: locks and caches are built around that
assumption, and a second process on the same directory is not supported.
Second, the kernel is generic: game knowledge belongs to plugins, and the
plugin gates fail a core file that reaches into a game folder or names a game
field.

The primitives fall into families: trash, instance configuration and
environment validation, identifiers and UI routes, HTTP helpers shared by route
handlers, security foundations (sessions, sudo, CSRF, hashing, rate limits) and
i18n. The data directory, atomic writes, locks, read cache and entity ids are
the bottom system [storage](storage.md), which the kernel imports.

## Current files

| Area                 | Files                                                                                                                                                                                                                                                      | Responsibility                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Trash                | [`src/lib/trash.ts`](../../src/lib/trash.ts) (410 lines)                                                                                                                                                                                                   | Three trashed kinds (character, account, party), metadata side files, retention and cleanup; moves go through `movePath`.                                                            |
| Config and env       | [`src/lib/config.ts`](../../src/lib/config.ts) (271 lines), [`src/lib/env.ts`](../../src/lib/env.ts) (135 lines)                                                                                                                                           | `dcs.config.json` and its env overrides; `DCS_*` schema validated at startup.                                                                                                        |
| Ids and helpers      | [`src/lib/ids.ts`](../../src/lib/ids.ts), [`src/lib/character-id.ts`](../../src/lib/character-id.ts), [`src/lib/utils.ts`](../../src/lib/utils.ts), [`src/lib/deep-equal.ts`](../../src/lib/deep-equal.ts), [`src/lib/routes.ts`](../../src/lib/routes.ts) | uid and login normalisation, new sheet id, `cn`, structural JSON equality, typed UI route builders.                                                                                  |
| API helpers          | [`src/lib/api/`](../../src/lib/api) (5 files, 273 lines)                                                                                                                                                                                                   | Entity tags, response envelopes, rate-limit replies, TOTP/sudo failure mapping.                                                                                                      |
| Security foundations | [`src/lib/security/`](../../src/lib/security) (21 files, 3,494 lines)                                                                                                                                                                                      | Server-side sessions with `jti`, the 10-minute sudo window, CSRF origin guard, scrypt password/phrase hashing, rate limiting, payload and path validation, tokens, TOTP, CSP.        |
| Change events        | [`src/lib/events.ts`](../../src/lib/events.ts) (73 lines)                                                                                                                                                                                                  | In-process `party`/`character`/`profile` bus on `globalThis`: subscribe, unsubscribe and error-isolated publish; identifiers only, no payload, no persistence and no domain imports. |
| i18n                 | [`src/lib/i18n/`](../../src/lib/i18n) (11 files plus 26 domain dictionaries, 4,447 lines)                                                                                                                                                                  | Typed key catalogue, lazy dictionary loading, `en`/`ru` dictionaries, interpolation and plurals.                                                                                     |

## Public entry

There is no kernel barrel and no `src/lib/index.ts`: consumers import concrete
module paths. The only existing entry of that shape is
[`src/lib/i18n/index.ts`](../../src/lib/i18n/index.ts), which exports types and
pure helpers while the dictionaries stay behind a lazy loader. The API helpers
are imported one by one.

The direction is one explicit entry per primitive family (storage, locks,
cache, configuration, ids and routes, API helpers, security, i18n), so that
consumers stop depending on internal file placement.

## Change events

[`src/lib/events.ts`](../../src/lib/events.ts) is a dependency-free in-process
bus for data-change facts. Domains publish `party`, `character` or `profile`
events after a successful write; the event carries only the identifiers needed
for matching, and a `party` event may add the changed resource topics and
revision numbers (never data). The listener set lives on `globalThis`, so route and page chunks
share it across Next's bundles and HMR; subscribers must unsubscribe when their
stream or worker closes. A throwing listener is isolated and does not fail the
writer. The bus is not a queue and does not persist: a missed event is covered
by the subscribed client's safety GET, not by replay. Live consumers subscribe
through the [live system](live.md): a hub holds one bus listener and one
heartbeat timer, the display adapter maps ids and the table adapter maps topics
and rights, and each turns matching events into invalidations; the kernel bus
itself remains free of transport and domain routing.

## Invariants

- `DCS_DATA_DIR` is read on every call; empty or missing means `<cwd>/data`.
  Nothing writes outside the resolved data directory.
- Every JSON write goes through `writeJsonAtomic` (`@/lib/storage`). The temporary file lives in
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
  on the next read, and a write in this process invalidates the key at once;
  concurrent reads of one path share a single flight. The cache, and the locks,
  are correct only with one Node process per data directory. The character-list
  cache and the other derived caches are separate bounded caches
  ([`src/lib/characters/store/read.ts`](../../src/lib/characters/store/read.ts),
  [`src/lib/storage/derived-cache.ts`](../../src/lib/storage/derived-cache.ts)).
- The uid always comes from the session, never from a query parameter or body.
  Admin authorization (`requireAdmin` in
  [`src/lib/admin-auth.ts`](../../src/lib/admin-auth.ts)) runs on the server and
  reads the role from `user.json`; the client-side role is display only.
- The session cookie is HMAC-signed and carries `jti`; live sessions are
  registered in `<data-dir>/sessions.json`, so logout and password changes
  revoke. Sudo is a signed cookie plus a server-side window of 600 seconds,
  checked against the session record. Mutations reject a foreign `Origin` /
  `Sec-Fetch-Site` pair; requests without browser headers are not blocked.
- Normalisation of a current-version record is idempotent, writes only when it
  actually changed something, and never rewrites a record whose `schemaVersion`
  is older than the baseline (the offline `data:upgrade` converts those) or
  newer than the running code.
- Trash retention is 14 days for characters, accounts and parties; record
  metadata lives in a separate file so the trashed object keeps its own schema.

## Consumers

Every other system imports the kernel directly. Parties take trash helpers
(and storage primitives from [storage](storage.md)); identity and auth take
sessions, sudo, payload validation and hashing; characters take history,
shares and trash; mail, admin and transfer take the same primitives.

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
- Part of `src/lib/security/` — sessions, recovery, second factors — is
  identity policy living in the kernel layer: `identity` composes these
  primitives into flows, and moving the account-specific modules into
  `src/lib/identity/` is a later cleanup.
- The kernel no longer owns the data directory or the write primitives; they
  live in [storage](storage.md), which also checks the one-process rule and the
  data baseline preflight at startup.

## Related

- [systems.md](../systems.md) — the systems map, dependency rules and owners.
- [architecture.md](../architecture.md) — stack, application layout, request flow.
- [data-storage.md](../data-storage.md) — the full on-disk layout and operations.
- [security.md](../security.md) — threat model, session, sudo and path rules.
- [i18n.md](../i18n.md) — translation keys, locales and dictionary tests.
- [api.md](../api.md) — the HTTP API and its helper conventions.
- [testing.md](../testing.md) — the gates that run in `npm run verify`.
- [decisions.md](../decisions.md) — the `D<n>` decisions referenced across docs.
