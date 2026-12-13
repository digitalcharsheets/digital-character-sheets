---
title: "ADR 0010: five public entries and one table client in wave 3"
description: "ADR: five public entries, the kernel edges removed and one table data layer in wave 3"
---

# ADR 0010: five public entries and one table client in wave 3

- **Status:** accepted
- **Date:** 2026-12-13
- **Deciders:** project owner, implementation
- **Supersedes:** none (extends [ADR 0008](0008-systems-boundaries.md))

## Context

ADR 0008 turned the systems map into a gate: `scripts/systems/check.mjs` runs in
`npm run verify`, fails a forbidden or deep cross-system import, a cycle among
enforced systems and a file over budget, and keeps the remaining debt in a
ratchet allowlist. It shipped five enforced systems — `kernel`, `scene`,
`display`, `parties`, `api-contract` — and documented the other nine.

That left two kinds of debt. First, five domain systems still have no public
entry: `characters`, `identity`, `mail`, `admin` and `transfer`, so consumers
import their files by path, the kernel itself imports three of them
(`api/respond.ts` and `trash.ts` read sheet storage and history,
`api/profile-delete.ts` deletes an account through `server-auth`, and
`api/mail.ts`, `security/second-factors.ts` and `user-schema.ts` read mail
configuration and address helpers), and the allowlist can only shrink when
those entries exist. Second, the table screen keeps its own client layer: the
page (`app/tables/[id]/page.tsx`, 813 lines) holds state and requests, and each
panel polls with `usePartyResource` on its own, so one screen has many
independent refresh paths.

Two or three developers cannot keep "do not touch another system's internals"
true by convention alone. The gate needs the boundaries to exist first.

## Decision

1. **The five systems get one public entry each, and no npm packages.**
   `src/lib/characters/index.ts` (+ a client-safe `shared.ts`),
   `src/lib/identity/index.ts`, `src/lib/mail/index.ts`,
   `src/lib/admin/index.ts` and `src/lib/transfer/index.ts`, with folders split
   by domain behind them (`store/`, `history/`, `shares/`, `versions/`,
   `context/`; `login/`, `recovery/`, `sessions/`, `second-factor/`, `account/`,
   `totp/`; `users/`, `roles/`, `settings/`, `catalog/`, `stats/`,
   `bootstrap/`; `portable-table`, `export`, `import`, `manifest`,
   `party-export`). A system is a documented unit with an entry and a gate, not
   a published package: there is one consumer, and a package would only add a
   build step.
2. **The kernel stops knowing domains.** The HTTP helpers and the trash take
   the sheet lookup from the caller instead of importing the storage; account
   deletion moves to an app adapter or the identity entry; the second-factor
   code receives the mail configuration from identity instead of looking it up
   with a default parameter; the mail error mapping moves to mail. The
   project-wide allowlist ends at zero, and the ratchet is not raised for the
   new entries.
3. **Budgets shrink, they are not replaced by exemptions.** `server-storage`
   (1 076), `server-auth` (1 735), `admin-users` (1 189),
   `character-context` (1 686), `login/page` (1 394), `archive/page` (865) and
   the table page (813) are split into files of at most 800 lines; a split that
   cannot finish keeps an honest `removeBy` in `budgets.json`, never a higher
   ceiling. The five systems become `enforced`, so a new violation fails
   `npm run verify` rather than landing in the allowlist.
4. **The table gets one data layer.** `src/components/tables/data/` provides
   `use-table-data` (journal, roster, documents, invites, own sheets) and
   `use-table-resource` (a contract with errors and pause over
   `usePartyResource`, which stays an internal primitive). Panels and popovers
   consume the layer; `app/tables/[id]/page.tsx` keeps only the tab, the
   selected scene and navigation, in a `use-table-page` hook plus sections, at
   most 800 lines. The DOM, the texts and the behaviour do not change.
5. **The visual suite is part of acceptance.** The 13 known failures are
   diagnosed one by one: a changed baseline is re-shot in a separate PNG
   commit, a code defect is fixed, a plugin difference carries the plugin's
   changelog. The full run ends at zero failures; the four skipped scenarios
   stay skipped for their documented reasons, and the flaky table settings
   scenario is stabilised rather than skipped.
6. **Nothing observable changes.** API paths and status codes, the data schema,
   the 4.1 export format, `PRIVACY_VERSION`, the plugin SDK, the palette and
   the texts stay as they are. The wave ends in one release, `0.47.0`; the
   intermediate stages carry no tags.

## Consequences

- Consumers import entries; a deep import now fails `npm run verify`. Moving a
  module behind an entry no longer breaks its consumers, and the kernel can be
  tested without domain fixtures.
- The allowlist reaches zero and stays there: a new cross-system import is a
  failing check, not a row with a reason. The exception is a conscious ADR-level
  decision, not an edit in the same PR.
- The split files keep their tests: the character storage/revision/archive/share/
  history suites, the auth and security suites, the mail unit and SMTP
  integration tests, the admin tests and the export parity tests are the
  regression proof of "behaviour did not change".
- The table screen has one refresh path per data need; a panel change stops
  re-rendering the page state, and the page budget has room for the next
  feature.
- The cost is sequencing: each system needs its contract PR first and its
  implementation second, and the wave takes roughly four to five weeks for one
  author (two to three with parallel tracks after the map lands).
- A visual baseline commit is now a deliberate, explainable change with its own
  commit; "re-shoot until green" is explicitly not the process.

## Alternatives considered

- **One system at a time without a wave.** Rejected: the allowlist would stay
  at three kernel edges, the table client would keep its per-panel polling, and
  the visual debt would keep growing.
- **Move the five systems into npm packages.** Rejected: one consumer, and the
  package boundary would duplicate the gate that already exists.
- **Keep the kernel helpers as "thin integrations".** Rejected: the kernel would
  keep importing characters, identity and mail, so those systems could never be
  enforced without an allowlist entry.
- **Skip the visual suite and ship 0.47.0.** Rejected: the 13 failures are the
  evidence that the UI drifted; a release on top of an unexplained red suite
  hides them again.
- **Re-shoot the baselines first and diagnose later.** Rejected: it would hide
  real defects in the tablet editor and the plugin screens, and the plan treats
  each failure as either a defect or a content change.
