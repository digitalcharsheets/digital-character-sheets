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

The data directory is plain files with optimistic revisions and two locks —
there is no database and no multi-file transaction. The primitives live in one
system with explicit public entries and a gate, so a new module cannot quietly
re-implement temp-file-and-rename or bypass the cache invalidation.

- **One process per data directory.** Locks and the read cache are coordinated
  inside one Node process; a second process on the same directory would write
  from stale snapshots. Startup takes an instance lock and refuses to run when
  another live process holds the directory (see _One process per data dir_).
- **One atomic JSON writer.** `writeJsonAtomic` is the only way to replace a
  JSON file; it writes a temp file next to the target, fsyncs it, renames it,
  fsyncs the directory (best effort), drops the read-cache entry and copies the
  previous version to `<file>.bak` when asked. `writeTextAtomic` is the same
  contract for text.
- **Every other write has one helper too.** `appendText` appends JSONL lines
  without temp/rename/`.bak`; `writeSecretFile`/`writeSecretFileSync` create
  one-time secrets with `wx` + 0600 (or replace them with temp+fsync+rename
  when `overwrite: true`); `movePath`/`copyPath` move and copy files or
  directories with an `EXDEV` fallback and read-cache invalidation. Outside
  `src/lib/storage/`, raw `fs` write calls are forbidden.
- **Append-only logs are appended through `appendText`.** A JSONL log is not
  rewritten line by line; the ones that are compacted (`character-history`,
  `consents`, `mail/events.jsonl`) are rewritten whole through
  `writeTextAtomic`.
- **Domain code owns the record.** `characters` owns the sheet files and the
  change history, `parties` owns tables, documents and scenes, `identity` owns
  profiles and sessions, `mail` owns its outbox. Storage owns only _how_ the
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
  append-text.ts    appendText: the only appendFile point (JSONL logs)
  secret-file.ts    writeSecretFile(Sync): wx+0600 or overwrite via rename
  path-ops.ts       movePath/copyPath: EXDEV-safe move and recursive copy
  data-lock.ts      withDataLock (directory mutex), withSheetLock (per key)
  read-cache.ts     parsed-JSON cache with signature validation
  path-safety.ts    request-id validation and containment check
  entity-ids.ts     Crockford entity/party/scene ids
  crockford.ts      alphabet and random body
  instance-lock.ts  one-process guard: <data-dir>/.instance.lock
  backup-policy.ts  manifest: which writer gets a .bak and why
```

## Public entries

| Entry                  | For                    | Contains                                                                                                                                    |
| ---------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `@/lib/storage`        | server code            | `data-dir`, atomic writes (JSON and text), append/secrets/move/copy helpers, locks, read cache, path safety, instance lock, backup manifest |
| `@/lib/storage/shared` | server and client code | entity ids, Crockford alphabet, `If-Match` parser/formatter and revision helpers                                                            |
| `@/lib/storage/client` | client components      | the save queue and `createSaveController` (`queue`, `autosave`, `manual` policies); no React contexts, no `node:*`                          |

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
patch drafts (`src/lib/unsaved-store.ts`: fields + their `base` values, base
`rev`, TTL 24 h; `mergeRestoredPatch` applies an old patch field-by-field over
a newer sheet, keeping server-changed fields — D93) and the toast.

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
store use these helpers. A `409 rev_mismatch` / `grants_conflict` is unchanged.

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
   (one copy per file, see _Backups_).

`rename` failing with `EXDEV` (exotic mounts) degrades to a direct write: the
data is kept, atomicity is lost. The helper logs nothing for that case; it is
covered by tests.

`EBUSY` and `EPERM` from `rename` are retried twice more (25 ms and 50 ms): on
Windows an antivirus, indexer or another reader can hold the target briefly.
Other errors fail on the first attempt, and the temp file is always removed.

The read cache keys on the file signature `inode:mtime:size` and a 5-minute
TTL, so an external edit is visible on the next read; a write in this process
invalidates the entry immediately.

### Append-only logs

Not everything is a rewrite. These writes are append-only and go through
`appendText` (the only `appendFile` call in the runtime), not through the atomic
writer; no `.tmp`, `rename` or `.bak` is involved and `appendText` takes no
data lock (history compaction takes `withDataLock` itself):

- `users/<uid>/history/<id>.jsonl` — the sheet change log;
- `consents.jsonl` — proof of policy/terms acceptance (created with 0600);
- `mail/events.jsonl` — delivery audit without addresses or bodies;
- `.quarantine/report.jsonl` — one line per quarantined file.

A compaction pass may still rewrite a whole JSONL file (the history compaction
and the erased-account consent cleanup do); that rewrite goes through
`writeTextAtomic`, not an append.

### Other write helpers

- `writeSecretFile`/`writeSecretFileSync` — one-time secrets
  (`.session-secret`, `.totp-key`, `.initial-admin.txt`). The default is
  exclusive creation (`wx`) with mode 0600 and fsync, so an existing key is
  never replaced; a concurrent or repeated call gets `EEXIST` and reads the
  existing file. `overwrite: true` (the admin bootstrap file) uses
  temp+fsync+rename with mode 0600. Neither mode creates a `.bak`: a copy next
  to a secret would leak the previous password/key. A failed write removes the
  unfinished file; `fsync` is best effort, as in `fs-atomic`.
- `movePath`/`copyPath` — moving and copying files or directories (trash,
  account restore, mail queues, party trash, quarantine copies). `movePath`
  uses `rename`; on `EXDEV` it copies and removes the source only after a
  successful copy. A file replacement follows `rename` (overwrites the
  destination), a directory is never merged into an existing destination:
  `EEXIST` is propagated and callers (party trash) retry with a new suffix.
  `copyPath` does not overwrite by default (`force: true` is explicit) and
  copies directories recursively. Both drop the read-cache keys of source and
  destination; callers that know a child file (or the whole account) still
  clear it themselves. Neither creates `.bak`.

### Raw writes

There are no raw writes outside `src/lib/storage/` in the runtime: the allowlist
`scripts/quality/raw-write-allowlist.json` is empty (`entries: []`), and the
gate `scripts/quality/check-raw-writes.mjs` (`npm run raw-writes:check`, a step
of `npm run verify`) fails on a new one. The gate scans runtime
`.ts/.tsx/.mjs/.js` in `src` outside `src/lib/storage/`, tests and the plugin
data generators (`src/games/<id>/scripts/`), and catches:

- `writeFile`, `appendFile`, `rename`, `copyFile`, `cp`, `write`, `writev`,
  `createWriteStream` and their `*Sync` variants (namespace, named import,
  `fs.promises.*`, `import { promises as fsp }`);
- `open`/`openSync` with a string write flag (`w`, `a`, `x`, `+`), and
  `write`/`writeFile`/`appendFile`/`writev` on a handle returned by such an
  `open`; `open(path, 'r')` is reading and is not flagged;
- dynamic `import('fs…')` and `require('fs…')`.

The former exceptions are covered by the helpers: the quarantine report and
consents use `appendText`, the dev `.eml` preview uses `writeTextAtomic`, the
secret files use `writeSecretFile(Sync)`, trash/queues use `movePath` and the
quarantine copy uses `copyPath`.

## Locks

- `withDataLock(fn)` — global `mkdir` mutex on `<data-dir>/.lock`, a local
  FIFO queue in front of it, stale locks older than 30 seconds removed, wait
  capped at 2 seconds. It waits for active keyed operations and blocks new
  ones.
- `withSheetLock(key, fn)` — per-key serialization inside the process. Keys
  are namespaced (`sheet:<uid>/<id>`, `party:<id>`, `party-docs:<id>:<kind>`,
  and so on); the same key runs strictly in order, different keys in parallel.
- `afterDataLock(fn)` — run a callback after the global mutex is released.
  Inside the lock it queues, outside it runs immediately; domain writes publish
  change events through it, so subscribers never read while the data lock is
  held.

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
  (26 entries: 9 with `.bak`, 17 without) with `backup: true|false`, the
  target, the owner and the reason, and `tests/unit/backup-policy.test.ts`
  compares the manifest with the real `{ backup: true }` call sites. A new
  writer without an entry fails the test. Secrets, append-only logs, mail and
  sessions never get a `.bak`. A scene PATCH from the GM run screen may skip
  the previous-version copy with `X-DCS-Scene-Save: runtime`; the scene file
  itself is still atomic and durable, while an authoring PATCH without the
  header keeps the `.bak`.
- **`shares.json.bak`** — the share registry is written with `{ backup: true }`:
  one copy of the previous registry, replaced on each write. Reissuing a link
  changes its token, so a mistaken overwrite must not force every guest link to
  be reissued. The backup contains only SHA-256 hashes, not bearer tokens; the
  app never reads it, and manually restoring it could bring back a just-revoked
  hash until it expires or is revoked again, so restoring the `.bak` is an
  operator decision.
- **Operator backup** — `scripts/dcs-backup.sh` tars the whole data directory
  with a SHA-256 and rotation; `scripts/dcs-restore-test.sh` proves a restore.
  The `.bak` copy is not a backup: it is one version, for a mistaken or
  interrupted write. The offline `data:upgrade --apply` takes its own tar
  backup outside the data directory before writing
  ([data-storage.md](data-storage.md#data-baseline-and-the-offline-upgrade)).
- **Trash** — deleted sheets, accounts and tables live in `.trash/` for 14
  days; `.quarantine/` keeps a copy of a file that could not be parsed.

## Who saves what

| Owner               | Files                                                                                                           | Lock                                                                      | Audit/history                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| characters          | `users/<uid>/characters/<id>.json`, `archive/`, `trash/`, `history/<id>.jsonl`                                  | `withSheetLock('sheet:<uid>/<id>')`                                       | history JSONL, `.bak`                                                            |
| characters (share)  | `shares.json`                                                                                                   | `withDataLock`                                                            | `.bak` (one copy, hashes only)                                                   |
| parties             | `parties/<id>/party.json`, `notes.json`, `shared.json`, `journal.json`, `invites.json`                          | `withSheetLock('party:<id>')` / `withSheetLock('party-docs:<id>:<kind>')` | `rev`/`grantsRev` per record or document, `.bak`                                 |
| parties (scenes)    | `parties/<id>/scenes/<sceneId>.json`                                                                            | `withSheetLock('party:<id>')` with `keepRevision`                         | per-scene `rev`, `.bak`                                                          |
| identity            | `users/<uid>/user.json`, `sessions.json`, `tokens.json`, `email-tokens.json`, `index/*.json`, `security/*.json` | `withDataLock` for multi-file changes                                     | `.bak` on the profile and login index; other indexes are derived                 |
| mail                | `mail/<state>/**`, `mail/events.jsonl`, dev `mail/preview/<id>.eml`                                             | `withDataLock` / per-file                                                 | — (no `.bak`; `events.jsonl` is append-only, the preview uses `writeTextAtomic`) |
| compliance          | `consents.jsonl`                                                                                                | append + `withDataLock` for compaction                                    | append-only                                                                      |
| admin/ops           | `settings/game-catalog.json`, `site-settings.json`                                                              | `withDataLock`                                                            | — (no `.bak`; both are runtime switches)                                         |
| kernel (trash)      | `.trash/**`, `.quarantine/**`                                                                                   | with the triggering operation                                             | — (moves use `movePath`; quarantine copies use `copyPath`)                       |
| kernel (rate limit) | `.state/rate-limit.json`                                                                                        | no global lock (debounced snapshot)                                       | —                                                                                |

The full on-disk layout and every record schema live in
[data-storage.md](data-storage.md).

## Related

- [system/storage.md](system/storage.md) — the system contract: files, public
  entries, dependencies, gates.
- [data-storage.md](data-storage.md) — the on-disk layout, record schemas and
  write safety.
- [systems.md](systems.md) — the systems map and dependency rules.
- [architecture.md](architecture.md) — where storage sits in the request flow.
- [`src/lib/storage/`](../src/lib/storage) — the code.
