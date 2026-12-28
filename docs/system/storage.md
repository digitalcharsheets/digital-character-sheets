---
title: "Storage"
description: "Storage as a system: paths, atomic writes, locks, read cache, path safety, ids and the one-process guard"
---

# Storage

Storage is the bottom system of the application. It owns the paths inside the
data directory, atomic writes, locks, the parsed-JSON read cache, path safety
and the id alphabet. Every other system may import it, it imports none of them
and it knows no domain and no game. The protocol and the ownership of records
are described in [storage.md](../storage.md).

## Overview

The primitives live together in `src/lib/storage/`, with explicit public
entries and one gate, which makes the dependency direction explicit:
`storage` below everything, `kernel` and the domains above it.

## Current files

| Area              | Files                                                                                                                                                               | Responsibility                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Server entry      | [`src/lib/storage/index.ts`](../../src/lib/storage/index.ts)                                                                                                        | One named export per server primitive; the only server entry consumers may import.                                                                                                                                                                                                                                                   |
| Client entry      | [`src/lib/storage/client/index.ts`](../../src/lib/storage/client/index.ts)                                                                                          | Save queue (`queue.ts`) and `createSaveController` (`controller.ts`) for the three save policies; imported by client components only.                                                                                                                                                                                                |
| Client-safe entry | [`src/lib/storage/shared.ts`](../../src/lib/storage/shared.ts)                                                                                                      | Entity ids and the Crockford alphabet; imports no `node:*` (it is bundled for the scene editor).                                                                                                                                                                                                                                     |
| Data directory    | [`src/lib/storage/data-dir.ts`](../../src/lib/storage/data-dir.ts) (408 lines)                                                                                      | One helper per path: users, sheets, history, archive, trash, indexes, sessions, mail, settings, parties, scenes, quarantine. `DCS_DATA_DIR` or `<cwd>/data`.                                                                                                                                                                         |
| Atomic writes     | [`src/lib/storage/fs-atomic.ts`](../../src/lib/storage/fs-atomic.ts), [`src/lib/storage/text-atomic.ts`](../../src/lib/storage/text-atomic.ts)                      | One shared writer: temp file in the target directory, `fsync`, `rename`, optional single `.bak`, read-cache invalidation, best-effort directory sync, `EXDEV` fallback, optional file mode. `writeJsonAtomic` wraps it for JSON, `writeTextAtomic` for text.                                                                         |
| Append-only logs  | [`src/lib/storage/append-text.ts`](../../src/lib/storage/append-text.ts)                                                                                            | `appendText`: the only `appendFile` point in the runtime — creates the parent directory, adds no `.tmp`/`.bak`, takes no data lock, drops the read-cache key even on failure. Used by history, consents, mail events and the quarantine report.                                                                                      |
| Secret files      | [`src/lib/storage/secret-file.ts`](../../src/lib/storage/secret-file.ts)                                                                                            | `writeSecretFile`/`writeSecretFileSync`: exclusive `wx` + 0600 + fsync by default (an existing secret is never replaced; `EEXIST` reaches the caller); `overwrite: true` replaces via temp+fsync+rename. Never writes a `.bak`; removes an unfinished file on failure.                                                               |
| Move and copy     | [`src/lib/storage/path-ops.ts`](../../src/lib/storage/path-ops.ts)                                                                                                  | `movePath` (rename, `EXDEV` copy-and-delete, `EEXIST`/`ENOTEMPTY` propagated, directory never merged into an existing destination) and `copyPath` (recursive, no overwrite by default, `force: true` explicit); both invalidate the read cache for source and destination.                                                           |
| Backup manifest   | [`src/lib/storage/backup-policy.ts`](../../src/lib/storage/backup-policy.ts)                                                                                        | One entry per writer (26 writers; 9 with `.bak`, including `shares.json`; the dev mail transport writes `mail/preview/<id>.eml` through `writeTextAtomic` without a `.bak`): target, whether it gets a `.bak`, the owner and the reason; `tests/unit/backup-policy.test.ts` compares it with the real `{ backup: true }` call sites. |
| Locks             | [`src/lib/storage/data-lock.ts`](../../src/lib/storage/data-lock.ts) (217 lines)                                                                                    | `withDataLock` — global `mkdir` mutex on `<data-dir>/.lock`; `withSheetLock` — in-process queue per key.                                                                                                                                                                                                                             |
| Read cache        | [`src/lib/storage/read-cache.ts`](../../src/lib/storage/read-cache.ts) (226 lines)                                                                                  | Parsed-JSON cache: 512 entries / 16 MiB source JSON, 5-minute TTL, file signature `inode:mtime:size`, write-through invalidation, single-flight per path; missing/invalid reads are not cached.                                                                                                                                      |
| Derived caches    | [`src/lib/storage/derived-cache.ts`](../../src/lib/storage/derived-cache.ts) (151 lines)                                                                            | Bounded LRU derivative cache: entry and byte caps, TTL, single-flight `getOrLoad`, optional `cacheable`; only sizes go to health. Used by character list/summary/history/count and party scene/roster/ETag caches.                                                                                                                   |
| Path safety       | [`src/lib/storage/path-safety.ts`](../../src/lib/storage/path-safety.ts) (49 lines)                                                                                 | `isSafeId`, `resolveInside`, `resolveCharacterFile`: a request id cannot leave its directory.                                                                                                                                                                                                                                        |
| Ids               | [`src/lib/storage/entity-ids.ts`](../../src/lib/storage/entity-ids.ts) (160 lines), [`src/lib/storage/crockford.ts`](../../src/lib/storage/crockford.ts) (25 lines) | Crockford entity/party/scene ids and the random body generator shared with the browser.                                                                                                                                                                                                                                              |
| Revisions         | [`src/lib/storage/shared.ts`](../../src/lib/storage/shared.ts)                                                                                                      | `parseIfMatch`/`formatIfMatch`/`matchesIfMatch` for the strong validator, `*` and lists; `readRevisionField`/`stampRevision` for a domain's own `rev`/`grantsRev`.                                                                                                                                                                   |
| One process       | [`src/lib/storage/instance-lock.ts`](../../src/lib/storage/instance-lock.ts) (208 lines)                                                                            | `<data-dir>/.instance.lock`: PID, stale detection, fail-fast start, release on exit and signals.                                                                                                                                                                                                                                     |

## Public entry

- `@/lib/storage` — server entry. Consumers import everything server-side from
  it, never from a file inside `src/lib/storage/`.
- `@/lib/storage/shared` — client-safe entry: entity ids, Crockford, revision
  helpers.
- `@/lib/storage/client` — client save engine: the queue and the save controller
  (no React context, no `node:*`).

The three entries are listed in
`scripts/systems/systems.json#systems[storage].publicEntries`, so a deep import
(`@/lib/storage/data-dir` from another system) fails `npm run systems:check`.

## Invariants

- `DCS_DATA_DIR` is read on every call; empty or missing means `<cwd>/data`.
  Nothing writes outside the resolved data directory.
- Every JSON write goes through `writeJsonAtomic`. The temp file lives in the
  target directory, the rename is atomic on one filesystem, and an `EXDEV`
  answer degrades to a direct write: atomicity is lost, the data is kept.
- Every other write has a named helper in storage: `appendText` for JSONL
  appends, `writeSecretFile(Sync)` for one-time secrets, `movePath`/`copyPath`
  for moves and copies, `writeTextAtomic` for whole-file text. Raw `fs` write
  calls outside `src/lib/storage/` are forbidden.
- Profile and login-index mutations, account and party deletion and session
  registry writes run under `withDataLock`. The mutex is the directory
  `<data-dir>/.lock`; a lock older than 30 seconds is treated as abandoned and
  the wait is capped at 2 seconds.
- A single sheet, party or document file is written under `withSheetLock` with
  a namespaced key (`sheet:<uid>/<id>`, `party:<id>`, `party-docs:<id>:<kind>`).
  Different keys run in parallel; the same key runs strictly in order.
- Reads go through the read cache. The signature makes an external edit visible
  on the next read, and a write in this process invalidates the key at once.
  Concurrent reads of one path share a single flight; an invalidation detaches
  it so a reader after the write cannot receive or cache the old value. The
  cache, and the locks, are correct only with one Node process per data
  directory; startup enforces that with the instance lock.
- Derived caches (scene summaries, `partySummary`, roster/TV cards, conditional
  ETag tags, character list/summary/history/count) are keyed by file signatures
  or sheet revisions, have entry/byte/TTL bounds and never replace an
  authorization check; a missing or broken file is not stored as a successful
  value.
- Path safety is applied before any id becomes a path: the id must match the
  safe alphabet and the resolved path must stay inside its base directory.
- `shared` imports no `node:*` module; `storage` imports no other system.

## Consumers

Every enabled system imports storage: `kernel` (API helpers, security, i18n),
`characters` (sheet files, history, shares), `parties` (tables, documents,
scenes), `identity` (profiles, sessions, indexes), `mail` (outbox, tokens),
`admin` (site settings, catalog), `transfer` (export/import), `compliance`
(consent journal), `scene` and `display` (ids and paths). The `mayDependOn`
list in `scripts/systems/systems.json` names `storage` for each of them;
`kernel` lists it first.

Games do not import storage at runtime: a plugin reads and writes only through
the host API (`docs/plugin-sdk.md`).

## Gates

- `npm run raw-writes:check` — a raw write outside `src/lib/storage` fails the
  step (also a step of `npm run verify`); the allowlist is empty. The gate
  catches `writeFile`/`appendFile`/`rename`/`copyFile`/`cp`/`write`/`writev`/
  `createWriteStream` and their `*Sync` variants through namespace, named,
  `fs.promises.*` and `promises as` imports, `open`/`openSync` with a write
  flag, handle writes on such an `open`, and dynamic `import`/`require` of fs
  modules. Scope: runtime `.ts/.tsx/.mjs/.js` in `src` outside storage, tests
  and `src/games/<id>/scripts/` generators.
- `npm run systems:check` — `storage` is an `enforced` system with
  `mayDependOn: []`; a system that imports it without naming it in
  `mayDependOn`, a deep import inside storage, a cycle or an over-budget file
  fails the step.
- `npm run verify` — ESLint and typecheck cover the folder like any other
  source; unit tests cover the write, append, secret, move/copy, lock, cache,
  path-safety, instance-lock and backup-policy primitives
  (`tests/unit/append-text.test.ts`, `secret-file.test.ts`, `path-ops.test.ts`,
  `backup-policy.test.ts`, `shares-backup.test.ts`, `raw-writes-check.test.ts`
  and the storage suites).
- The one-process rule is further checked by the instance-lock unit test; the
  operator note is in [storage.md](../storage.md).

## Known debt

- Multi-process access remains unsupported; the instance lock only prevents a
  second instance from starting, it is not a distributed lock.
- The gate does not see `fs` calls reached through a re-export/wrapper,
  `require` aliases, numeric `open` flags or `truncate`/`ftruncate`, and handle
  write tracking is name-based (not a full scope analysis); these are
  documented limits of the static scan, not exceptions in the runtime.
- The gate scans the runtime under `src` only. Operator tooling in `scripts/`
  (`data-upgrade.mjs`, `trash.mjs`, `dcs-backup.sh`, release tooling) writes
  with its own small atomic helpers and is deliberately outside the runtime
  boundary; the offline upgrade keeps a frozen copy of the write protocol so it
  stays standalone.
- `.bak` for `shares.json` is a single previous copy and is not read by the
  app; restoring it manually can revive a revoked hash until it expires or is
  revoked again.

## Related

- [storage.md](../storage.md) — write protocol, ownership table, locks, backup
  policy, one process per data dir.
- [systems.md](../systems.md) — the systems map, dependency rules and owners.
- [kernel.md](kernel.md) — the kernel that now imports storage.
- [data-storage.md](../data-storage.md) — the full on-disk layout.
- [architecture.md](../architecture.md) — stack, layout and request flow.
- [decisions.md](../decisions.md) — the decisions behind the system map.
