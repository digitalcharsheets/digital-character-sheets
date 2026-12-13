---
title: "ADR 0008: systems as enforced modules with public entries"
description: "ADR: systems with public entries, a dependency gate and file budgets in verify; structural contracts pinned by equivalence tests"
---

# ADR 0008: systems as enforced modules with public entries

- **Status:** accepted
- **Date:** 2026-12-13
- **Deciders:** project owner, implementation
- **Supersedes:** none

## Context

The app grew as one `src/lib` plus one `src/components` tree. `lib/parties`
(23k lines, 44 modules) had no entry point, so 77 files imported internal files
by name; `openapi.ts` (5 798) and the two i18n dictionaries (2 073/2 080) were
single hot-spots that every API or UI change touched; the legal texts and the
code that processes data could drift apart silently; and the export format had
no checklist beyond "looks complete". Comments explained some of this, but
nothing failed when a new import crossed a boundary or a file grew.

The project already had reliable gates for plugins, translations, duplication,
dead code and tests. The missing piece was the same treatment for architecture:
a written map, a machine-checked boundary and a ratchet instead of a one-time
cleanup.

## Decision

1. **Every system is one documented unit with a public entry.** The systems are
   `kernel`, `parties`, `scene`, `display`, `characters`, `identity`, `admin`,
   `mail`, `transfer`, `compliance`, `api-contract`, `ui-kit`, `games` and
   `engineering-meta`. A system has a page under `docs/system/` (or a row in
   `docs/systems.md` for the small ones), an owner, a responsibility, the
   allowed dependencies and one or more public entries. Consumers import the
   entry (`@/lib/parties`, `@/lib/scene`, `@/lib/display`, `@/lib/openapi`);
   files behind it are internal. `parties` keeps a second, client-safe entry
   (`shared.ts`) so server code never leaks `fs`/`crypto` into the browser
   bundle.
2. **`scripts/systems/` enforces the map in `npm run verify`.** `systems.json`
   declares `paths`, `publicEntries`, `mayDependOn` and `enforced`/`documented`
   for every system; `check.mjs` fails on a cross-system import that is not in
   `mayDependOn`, a deep import into another system's internals, a cycle among
   enforced systems, and a source file above its budget. The allowlist is a
   ratchet: every entry needs `max`, `reason` and `removeBy`, may only shrink,
   and disappears when the count is zero. This is stronger than a convention
   and cheaper than moving code: the current project-wide allowlist is three
   kernel wave-3 edges.
3. **Budgets are part of the map.** New source files are limited to 800 lines;
   existing violations are recorded as ratchet ceilings that may only shrink.
   The two hot-spots were resolved by splitting, not by exemptions: the OpenAPI
   document into domain modules with a document hash test, the i18n dictionaries
   into `translations/<domain>.<locale>.ts`, and `parties` into
   `index.ts`/`shared.ts` with a scene service split (`scenes.ts`,
   `scenes-store.ts`, `scenes-policy.ts`).
4. **Structural contracts get tests that pin the content.** The OpenAPI split is
   proven equivalent by `tests/unit/openapi-equivalence.test.ts` (canonical
   SHA-256 of the document); the i18n split by
   `tests/unit/i18n-split-equivalence.test.ts` (hashes of both dictionaries);
   the legal texts by `src/lib/legal/data-map.ts` +
   `tests/unit/legal-data-map.test.ts`; the export format by
   `src/lib/transfer/export-manifest.ts` +
   `tests/unit/export-completeness.test.ts`. A refactor that changes behaviour
   or contract fails a test, not a review.
5. **The map is documentation.** `docs/systems.md`, `docs/system/*`, the
   `docs/README.md` map and the generated `meta.json` files are the same source
   the gate reads; a PR template asks which system it touches, and the detailed
   stage journal lives in the project workspace outside this repository.

## Consequences

- Path of least resistance is the boundary: a new file belongs to a system, a
  new cross-import fails with a message naming the rule and the allowlist.
- Code moves are less risky: the equivalence tests prove the split did not
  change the OpenAPI document, the dictionaries, the legal texts or the export
  format; the visual `@fast` set and the existing unit suites cover behaviour.
- The next wave (characters, identity, admin, mail, transfer enforced; table
  page split; `usePartyResource` replaced by a table client layer) is explicit
  instead of implied by the allowlist.
- The gate is intentionally conservative: it does not prove good design, only
  that the documented boundaries are real.

## Alternatives considered

- **Document the boundaries and rely on review.** Rejected: the same cleanup
  was already attempted in TABLES2 comments and drifted again; a convention
  without a failing check decays.
- **A monorepo with separate packages per system.** Rejected for now: the app
  is a single Next.js build and the existing plugin/vitest/build pipeline would
  need a package split; the import gate gives most of the value at a fraction
  of the cost.
- **Auto-generate the map from imports.** Rejected: the map states intent and
  ownership (who may depend on what) and the gate compares intent with reality;
  generating it would ratify today's imports instead of constraining them.
