---
title: "Storage"
description: "The storage system: data ownership, write protocol, locks, one process per data dir, backup policy and who saves what"
---

# Storage

`storage` is the bottom system every other part of the app stands on. It owns
the paths inside the data directory, atomic file writes, the locks around
read-modify-write, the parsed-JSON read cache, path safety and the id
alphabet. It knows no domain, no game and no React, and it imports no other
system.

This page answers three questions: what the storage layer guarantees, which
owner writes which file, and which rules a new writer must follow.

## Overview

The data directory is still plain files with optimistic revisions and two
locks — there is no database and no multi-file transaction. What changed is
*where* the primitives live: they are one system with explicit public entries
and a gate, so a new module cannot quietly re-implement temp-file-and-rename
or bypass the cache invalidation.

- **One process per data directory.** Locks and the read cache are coordinated
  inside one Node process; a second process on the same directory would write
  from stale snapshots. Startup takes an instance lock and refuses to run when
  another live process holds the directory (see *One process per data dir*).
- **One atomic JSON writer.** `writeJsonAtomic` is the only way to replace a
  JSON file; it writes a temp file next to the target, fsyncs it, renames it,
  fsyncs the directory (best effort), drops the read-cache entry and copies the
  previous version to `<file>.bak` when asked.
- **Append-only logs are appended.** A JSONL log is not rewritten line by line;
  the ones that are compacted (`character-history`, `consents`,
  `mail/events.jsonl`) are rewritten whole through `writeTextAtomic`.
- **Domain code owns the record.** `characters` owns the sheet files and the
  change history, `parties` owns tables, documents and scenes, `identity` owns
  profiles and sessions, `mail` owns its outbox. Storage owns only *how* the
  bytes reach the disk.

## Layout

```text
src/lib/storage/
  index.ts          server entry: paths, write, locks, cache, path safety
  shared.ts         client-safe entry: entity ids, Crockford, revision helpers
  client/           client save engine: queue, SaveController, drafts
  data-dir.ts       <data-dir> layout: one helper per path
  fs-atomic.ts      writeJsonAtomic and the shared atomic writer
  text-atomic.ts    writeTextAtomic: the same contract for text files
  data-lock.ts      withDataLock (directory mutex), withSheetLock (per key)
  read-cache.ts     parsed-JSON cache with signature validation
  path-safety.ts    request-id validation and containment check
  entity-ids.ts     Crockford entity/party/scene ids
  crockford.ts      alphabet and random body
  instance-lock.ts  one-process guard: <data-dir>/.instance.lock
  backup-policy.ts  manifest: which writer gets a .bak and why
```

## Public entries

| Entry | For | Contains |
| --- | --- | --- |
| `@/lib/storage` | server code | `data-dir`, atomic writes (JSON and text), locks, read cache, path safety, instance lock, backup manifest |
| `@/lib/storage/shared` | server and client code | entity ids, Crockford alphabet, `If-Match` parser/formatter and revision helpers |
| `@/lib/storage/client` | client components | the save queue and `createSaveController` (`queue`, `autosave`, `manual` policies); no React contexts, no `node:*` |

Deep imports from another system fail `npm run systems:check`. A module of
storage imports its siblings relatively; consumers import an entry.

`shared` must stay free of `node:*` imports: it is bundled into the browser
for the scene editor, which creates ids before saving.

## Client save controller

Every client screen that writes goes through one engine in
`src/lib/storage/client/`:

- **`queue`** — sheets. `createSaveQueue` is the internal engine: one PUT in
  flight per sheet, coalesced batches, a 250 ms settle delay, retries of
  network/5xx, `__page`/`__seq` ordering and a queue snapshot for `keepalive`
  delivery. The character context keeps one queue keyed by character id.
- **`autosave`** — scenes. Manual save plus the 60-second safety save and the
  save on `pagehide`/`visibilitychange`, one PATCH in flight, edits made during
  a request immediately queued. A `409` is a `conflict`: the screen shows the
  dialog and only a person decides; `forceSave(rev)` saves over the server
  version after that choice.
- **`manual`** — table documents and journal sessions: an explicit save with
  `If-Match` and no timers.

`createSaveController` owns the status (`clean`, `dirty`, `saving`, `saved`,
`error`, `conflict`), the current revision and the `If-Match` header; the
adapter owns only transport and response parsing. The scene hook also keeps the
draft in `sessionStorage` and the unload warning; the sheet pipeline keeps the
patch drafts (`src/lib/unsaved-store.ts`) and the toast.

## Revisions and `If-Match`

Every mutable record carries its own revision field and keeps its own meaning:
a sheet has `rev`, a table `rev` with a separate `grantsRev` for grants, a
document and a journal session `rev`, a scene `rev`. Counting and conflict
behaviour did not change. What is shared is the header and the counters:

- `parseIfMatch(header)` — strong validator `"7"`, `*` or a comma list; weak
  `W/"7"` and mixed values are rejected (`400 invalid_if_match`);
- `formatIfMatch(revision)` — `"7"`, or `*` when there is no revision yet;
- `matchesIfMatch(value, revision)` — does the header accept this revision;
- `readRevisionField(record, field)` and `stampRevision(record, field)` — read a
  tag as a finite non-negative integer (anything else is 0, so an old file
  opens without a migration) and produce the next record with the counter +1.

`character-conflict.ts`, `scene/save-body.ts`, `parties/http.ts` and the table
store use these helpers; the old character export names stay as re-exports for
the rest of the wave. A `409 rev_mismatch` / `grants_conflict` is unchanged.

## Write protocol

Every overwriting write follows the same steps:

1. Serialize under the right lock: `withDataLock` for an operation that
   touches several files (registration, login rename, account deletion,
   catalog updates, catalog of games), `withSheetLock('<kind>:<id>')` for one
   sheet, table, document or scene file. The global lock excludes every keyed
   operation.
2. Write to a temp file in the target directory, fsync it, then rename it over
   the target. A reader sees the old complete file or the new complete file.
3. Best-effort fsync of the directory after the rename; an error there does not
   fail a write that already happened.
4. Drop the read-cache entry for that path.
5. Optionally copy the previous version to `<file>.bak` before the rename
   (one copy per file, see *Backups*).

`rename` failing with `EXDEV` (exotic mounts) degrades to a direct write: the
data is kept, atomicity is lost. The helper logs nothing for that case; it is
covered by tests.

The read cache keys on the file signature `inode:mtime:size` and a 5-minute
TTL, so an external edit is visible on the next read; a write in this process
invalidates the entry immediately.

### Append-only exceptions

Not everything is a rewrite. These writes are append-only and stay `appendFile`
rather than going through the atomic writer:

- `users/<uid>/history/<id>.jsonl` — the sheet change log;
- `consents.jsonl` — proof of policy/terms acceptance;
- `mail/events.jsonl` — delivery audit without addresses or bodies;
- `.quarantine/report.jsonl` — one line per quarantined file.

A compaction pass may still rewrite a whole JSONL file (the history compaction
and the erased-account consent cleanup do); that rewrite goes through
`writeTextAtomic`, not an append.

### Raw writes

Everything else that is not a whole-file rewrite or an append is a raw call
(`writeFile`, `appendFile`, `rename`, `copyFile`) outside storage, and the gate
`scripts/quality/check-raw-writes.mjs` (`npm run raw-writes:check`, a step of
`npm run verify`) fails on a new one. The allowlist
`scripts/quality/raw-write-allowlist.json` keeps the remaining calls with a
per-file ceiling, a reason and a `removeBy`. Today they are:

| Call | Why it stays |
| --- | --- |
| `appendFile` in `character-quarantine`, `legal/consents`, `mail/outbox` | append-only logs and the quarantine report |
| `writeFile` in `mail/transport` | the dev `file` transport writes a preview `.eml` outside production |
| `writeFile`/`writeFileSync` in `session`, `security/totp`, `admin-bootstrap` | one-time secret files created with the exclusive `wx` flag and mode 0600; `rename` cannot express "do not overwrite" |
| `rename`/`copyFile` in `trash`, `parties/manage`, `mail/outbox` | moving a file or directory between queues and into the trash, not rewriting JSON |
| `copyFile` in `character-quarantine` | byte copy of an unreadable file kept as evidence |

## Locks

- `withDataLock(fn)` — global `mkdir` mutex on `<data-dir>/.lock`, a local
  FIFO queue in front of it, stale locks older than 30 seconds removed, wait
  capped at 2 seconds. It waits for active keyed operations and blocks new
  ones.
- `withSheetLock(key, fn)` — per-key serialization inside the process. Keys
  are namespaced (`sheet:<uid>/<id>`, `party:<id>`, `party-docs:<id>:<kind>`,
  and so on); the same key runs strictly in order, different keys in parallel.

Functions called while the global lock is already held take `{ locked: true }`
where the domain passes that flag, so they do not deadlock.

## One process per data dir

Startup maintenance (`runStartupMaintenance` in `src/lib/startup.ts`, called
from `register()` in `src/instrumentation.ts`) calls `holdInstanceLock()`
before it touches a file. The guard writes `<data-dir>/.instance.lock` with
the PID and the acquisition time:

- another live PID holds the file → `InstanceLockError`, the process logs it
  and exits before it serves anything or writes a byte;
- the PID is gone, or the file is unreadable → the lock is treated as stale,
  removed and taken over;
- the lock is released on normal exit and on `SIGINT`/`SIGTERM` (the handler
  re-raises the signal when no other handler owns shutdown).

The lock is a separate file, not `<data-dir>/.lock/instance`: `.lock` is the
global mutex directory and is removed with `rmdir` after every operation, so a
file inside it would leave the mutex behind.

Multi-process storage (external locks, a database) is out of scope: this guard
only stops a second instance from corrupting one directory by accident.

## Backups

- **`<file>.bak`** — one copy per file, written by a backed-up write. The next
  backed-up write replaces it; a brand-new file gets none. Which files are
  backed up is a decision, not a default: `backup-policy.ts` lists every writer
  with `backup: true|false`, the target, the owner and the reason, and
  `tests/unit/backup-policy.test.ts` compares the manifest with the real
  `{ backup: true }` call sites. A new writer without an entry fails the test.
  Which files are
- **Operator backup** — `scripts/dcs-backup.sh` tars the whole data directory
  with a SHA-256 and rotation; `scripts/dcs-restore-test.sh` proves a restore.
  The `.bak` copy is not a backup: it is one version, for a mistaken or
  interrupted write. The restore test and the operator scripts are unchanged
  by the storage work.
- **Trash** — deleted sheets, accounts and tables live in `.trash/` for 14
  days; `.quarantine/` keeps a copy of a file that could not be parsed.

## Who saves what

| Owner | Files | Lock | Audit/history |
| --- | --- | --- | --- |
| characters | `users/<uid>/characters/<id>.json`, `archive/`, `trash/`, `history/<id>.jsonl` | `withSheetLock('sheet:<uid>/<id>')` | history JSONL, `.bak` |
| characters (share) | `shares.json` | `withDataLock` | — |
| parties | `parties/<id>/party.json`, `notes.json`, `shared.json`, `journal.json`, `notes/`, `shared/` documents | `withSheetLock('party:<id>')` / `withSheetLock('party-docs:<id>:<kind>')` | `rev`/`grantsRev` per record or document, `.bak` |
| parties (scenes) | `parties/<id>/scenes/<sceneId>.json` | `withSheetLock('party:<id>')` with `keepRevision` | per-scene `rev`, `.bak` |
| identity | `users/<uid>/user.json`, `sessions.json`, `tokens.json`, `email-tokens.json`, `index/*.json`, `security/*.json` | `withDataLock` for multi-file changes | `.bak` on the profile and indexes |
| mail | `mail/<state>/**`, `mail/events.jsonl` | `withDataLock` / per-file | — |
| compliance | `consents.jsonl` | append + `withDataLock` for compaction | append-only |
| admin/ops | `settings/game-catalog.json`, `site-settings.json` | `withDataLock` | `.bak` |
| kernel (trash) | `.trash/**`, `.quarantine/**` | with the triggering operation | — |
| kernel (rate limit) | `.state/rate-limit.json` | no global lock (debounced snapshot) | — |

The full on-disk layout and every record schema live in
[data-storage.md](data-storage.md).

## Related

- [system/storage.md](system/storage.md) — the system contract: files, public
  entries, dependencies, gates.
- [data-storage.md](data-storage.md) — the on-disk layout, record schemas and
  write safety.
- [systems.md](systems.md) — the systems map and dependency rules.
- [system/storage.md](system/storage.md) — the system contract.
- [architecture.md](architecture.md) — where storage sits in the request flow.
- [`src/lib/storage/`](../src/lib/storage) — the code.
