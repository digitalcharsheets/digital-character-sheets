---
title: "ADR 0011: storage as the bottom system, one save engine, a section SDK"
description: "ADR: storage as the bottom system, one client save engine and the additive section SDK"
---

# ADR 0011: storage as the bottom system, one save engine, a section SDK

- **Status:** accepted
- **Date:** 2026-12-14
- **Deciders:** project owner, implementation
- **Supersedes:** none (extends [ADR 0008](0008-systems-boundaries.md) and [ADR 0010](0010-wave-3-boundaries.md))
- **Superseded in part by:** [ADR 0012](0012-plugin-sdk-2.md) — item 6 (the additive section SDK 1.10) and the section-SDK debt below; and by D57 in [decisions.md](../decisions.md) — the raw-write allowlist exceptions described in item 2 and the one-time secret debt below are closed by the `appendText`, `writeSecretFile` and `movePath`/`copyPath` helpers, leaving the allowlist empty

## Context

The primitives for writing files were already shared: `writeJsonAtomic` wrote a
temp file, fsynced it, renamed it, kept one `.bak` and dropped the read-cache
entry, and the locks serialised read-modify-write. What was not shared was the
**protocol** around them:

- the data directory, atomic writes, locks, read cache, path safety and entity
  ids were loose kernel files, imported by ~150 modules by exact path, so the
  kernel was both the primitive layer and the domain layer and no gate could
  tell a new copy of "temp + rename" from the real helper;
- two modules still wrote text with their own temp file (`character-history`)
  or a direct `fs.writeFile` (`consents` compaction), losing fsync, the cache
  invalidation and the `.bak` decision;
- which files get a `.bak` was a flag at each of 26 call sites and nothing
  checked the list;
- `If-Match` had three parsers and `rev` fields were read by hand;
- the client had three save protocols (sheet queue, scene hook, manual
  documents), and games had 22 sections with their own `saveAll` and 12 copies
  of the edit/save button;
- nothing stopped a second Node process from starting on the same data
  directory, although locks and the read cache are only correct with one.

## Decision

1. **`storage` is the bottom system.** It owns `<data-dir>` paths, atomic JSON
   and text writes, both locks, the read cache, path safety, entity ids, the
   instance lock and the backup manifest. It imports no other system and no
   domain; its client-safe entry imports no `node:*`. The old paths were
   removed in the same change (no re-export shims) and every consumer imports
   one of the three entries: `@/lib/storage`, `@/lib/storage/shared`,
   `@/lib/storage/client`. `systems:check` enforces the direction and the deep
   import rule.
2. **Text has the same atomic contract as JSON.** `writeTextAtomic` shares the
   writer with `writeJsonAtomic` (temp in the target directory, fsync, rename,
   directory fsync, cache invalidation, optional one `.bak`, optional `mode`).
   History and consent compaction use it; append-only JSONL logs stay
   `appendFile`. A raw write outside `storage` (`writeFile`, `appendFile`,
   `rename`, `copyFile`) fails `npm run raw-writes:check` unless it is in the
   allowlist with a per-file ceiling, a reason and a `removeBy` — the remaining
   ones are append-only logs, dev-only preview files, one-time `wx` secrets and
   moves between queues/directories.
3. **The backup policy is a manifest.** `backup-policy.ts` lists every writer
   with its target, whether it gets a `.bak`, the owner and the reason; a test
   compares it with the real `{ backup: true }` call sites. A new writer cannot
   skip the decision, and `.bak` stays one copy per file (the operator tar
   backup remains the deep backup).
4. **Revision helpers are shared, domain fields are not merged.**
   `parseIfMatch`/`formatIfMatch`/`matchesIfMatch` and
   `readRevisionField`/`stampRevision` live in `storage/shared`; sheets, tables,
   grants, documents and scenes keep their own `rev`/`grantsRev` and their
   `409` contracts.
5. **One client save engine, three policies.** `createSaveController` owns the
   status (`clean/dirty/saving/saved/error/conflict`), the current revision and
   the `If-Match` header; adapters own transport. Sheets keep the queue engine
   (coalescing, retries, `__page`/`__seq`, keepalive snapshot), scenes use the
   `autosave` policy (manual save, 60-second safety save, save on hide, `409`
   dialog, draft in `sessionStorage`), documents and journal sessions use
   `manual` (explicit save with `If-Match`, no timers). Behaviour and UI do not
   change; the save queue module moved to `storage/client` and is the internal
   engine of the `queue` policy.
6. **A section SDK for games (Plugin API 1.10, additive).** The host exports
   `useSectionDraft`, `useSheetSave`, `useSheetSaveRegistry` (backed by a
   registry provider around every sheet) and `EditSaveBar`. Four editions use
   them: `SheetHandle.saveAll()` walks the registry instead of a list of refs,
   sections no longer expose `useImperativeHandle`, and the edit/save button is
   one component whose two visual variants (DH/sandbox and D&D 5e) are props.
   Existing `saveAll` and old plugin sheets keep working. Each edition has a
   conformance test in `src/games/<id>/tests/unit/`.
7. **One process per data directory is checked.** Startup takes
   `<data-dir>/.instance.lock` with the PID; a live foreign PID makes the
   process log a fatal error and exit before serving or writing; a dead or
   unreadable lock is taken over; the lock is released on exit and on
   `SIGINT`/`SIGTERM`. The lock is a separate file, not `.lock/instance`,
   because `.lock` is the short-lived `mkdir` mutex that is removed after every
   operation. Multi-process storage remains out of scope.

No JSON schema, export format, API path or UI baseline changed; the wave ends
in one release, `0.48.0`.

## Consequences

- A new module cannot quietly re-implement the writer, the cache invalidation
  or the `.bak` flag: `systems:check`, `raw-writes:check` and the backup-policy
  test fail instead.
- A second process on the same directory is stopped at startup instead of
  corrupting the cache or the lock.
- `storage` has a clear owner and three entries; a move inside it no longer
  touches consumers.
- Sections share a draft/save contract and the conformance test keeps the
  editions there; the visual baselines did not change.
- The cost is the wide mechanical import move and one more system in the map.
  The remaining debt is explicit: parts of `src/lib/security/` still belong to
  a future identity subsystem, complex multi-field sections (DH equipment and
  skills, D&D combat and companion) still keep their local draft state and
  register through `useSheetSave` instead of `useSectionDraft`, and the
  one-time secret files are still in the raw-write allowlist because atomic
  rename cannot express the exclusive `wx` flag.

## Alternatives considered

- **Keep the primitives in the kernel.** Rejected: the kernel stays both the
  primitive and the domain layer, and the import direction cannot be enforced
  without a cycle.
- **A new npm package.** Rejected: one consumer; a package adds build and
  release machinery for the same gate.
- **Re-export shims on the old paths.** Rejected: the dead-code gate fails on
  files nobody imports, and two names for the primitives are exactly the
  drift the change removes.
- **A single `/api/save` endpoint.** Rejected for now: it would mix rights,
  validation and audit across unrelated resources; adapters keep calling the
  existing endpoints.
- **Migrate one section or one edition as a pilot.** Rejected: the others would
  keep diverging; the SDK is additive, so all four could move in one step with
  the same markup.
