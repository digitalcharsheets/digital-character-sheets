---
title: "Documentation"
description: "Map of the engineering documentation: what each page covers, page conventions and the writing rules."
---

# Documentation

Project documentation for **Digital Character Sheets**. The root
[`README.md`](../README.md) stays short: what the project is, its features, a
quick start and links. Everything that is useful while developing, testing or
deploying lives here, one topic per page.

## Map

| File                                                                         | What it covers                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)                                           | Stack, application layout, auth/session flow, startup checks, client state                                                                                                                                                                                                                                                                                 |
| [systems.md](systems.md)                                                     | The project's internal systems: responsibilities, public entries, dependency rules, owners and gates                                                                                                                                                                                                                                                       |
| [system/storage.md](system/storage.md)                                       | Storage as a system: paths, atomic writes, locks, read cache, path safety, ids and the one-process guard                                                                                                                                                                                                                                                   |
| [system/kernel.md](system/kernel.md)                                         | Kernel primitives: trash, config, ids and routes, API helpers, security foundations and i18n                                                                                                                                                                                                                                                               |
| [system/live.md](system/live.md)                                             | Shared SSE transport: server hubs, connections, invalidation events, framing, heartbeat, active-connection limits and the client EventSource manager                                                                                                                                                                                                       |
| [system/parties.md](system/parties.md)                                       | Tables as a system: records, access matrix, grants, invites, documents, journal and scene persistence                                                                                                                                                                                                                                                      |
| [system/scene.md](system/scene.md)                                           | Vector scenes: schema v12 with explicit line/area walls, per-shape wall width and flat token groups, procedural surface textures, affine matrices, world geometry, validation, adaptive LOD and label layout, vertex editing, layers, export, templates, clipboard, editor transforms, CSG/knife and one render model with flat/skew and diorama renderers |
| [system/display.md](system/display.md)                                       | The public TV screen: bearer link policy, payload allowlist, SSE invalidation stream with polling fallback, flat/skew/diorama rendering of transformed, textured and per-shape-wide scenes, rate limits and the display route                                                                                                                              |
| [system/characters.md](system/characters.md)                                 | Character sheets as a system: storage, revisions, change history, guest shares, archive and trash                                                                                                                                                                                                                                                          |
| [system/identity.md](system/identity.md)                                     | Accounts and sessions as a system: registration, sign-in, two-factor, recovery, sudo and account deletion                                                                                                                                                                                                                                                  |
| [system/mail.md](system/mail.md)                                             | The optional email channel as a system: contact address, verification, reset, queue, transport and letters                                                                                                                                                                                                                                                 |
| [system/admin.md](system/admin.md)                                           | The admin panel as a system: users and roles, site settings, the games catalog, stats and mail status                                                                                                                                                                                                                                                      |
| [system/transfer.md](system/transfer.md)                                     | Portable export and import as a system: the 5.11 envelope, wall-mode-, width-, texture-, matrix- and token-group-aware scene import, layout, location canvas and visibility, portals, the parity manifest, tables, Excel and limits                                                                                                                        |
| [ui-contract.md](ui-contract.md)                                             | Core UI palette: light/dark/warm tokens, surfaces, fields, borders and status families                                                                                                                                                                                                                                                                     |
| [ui-kit.md](ui-kit.md)                                                       | UI kit inventory generated from `kit.registry.ts`: components, size pairs and open allowances                                                                                                                                                                                                                                                              |
| [plugin-sdk.md](plugin-sdk.md)                                               | **SDK 2.0**: manifest, entry points, sheet/form, UI slots, i18n, edit mode and autosave, versioning, conformance                                                                                                                                                                                                                                           |
| [game-modules.md](game-modules.md)                                           | How a game/edition module is added, the registry contract and module layout                                                                                                                                                                                                                                                                                |
| [plugin-layout.md](plugin-layout.md)                                         | Canonical folder/file skeleton for a game plugin, naming rules for code and tests, and the automated layout gate                                                                                                                                                                                                                                           |
| [brand.md](brand.md)                                                         | The product mark, the game mark family, how every icon size is built, and the rules for using the logo                                                                                                                                                                                                                                                     |
| [data-storage.md](data-storage.md)                                           | On-disk data layout, current schema versions, the scene v12 / party v5 / export 5.11 baseline, backups and write safety                                                                                                                                                                                                                                    |
| [storage.md](storage.md)                                                     | The storage system: data ownership, write protocol, locks, one process per data dir, backup policy and who saves what                                                                                                                                                                                                                                      |
| [api.md](api.md)                                                             | HTTP API, OpenAPI/Scalar docs, auth, endpoint map                                                                                                                                                                                                                                                                                                          |
| [security.md](security.md)                                                   | Threat model, trust boundaries, session/recovery/path invariants, limits, runbook                                                                                                                                                                                                                                                                          |
| [sharing.md](sharing.md)                                                     | Read-only guest links: owner flow, token model, public page, privacy                                                                                                                                                                                                                                                                                       |
| [parties.md](parties.md)                                                     | Tables (parties), roles and grants, invites and joining, the table screen and the partySummary contract                                                                                                                                                                                                                                                    |
| [character-history.md](character-history.md)                                 | Change log: diff model, JSONL storage, history API and screen                                                                                                                                                                                                                                                                                              |
| [decisions.md](decisions.md)                                                 | Legend for the `D<n>` references in docs: the architectural decisions and where each is enforced                                                                                                                                                                                                                                                           |
| [adr/0001-credentials-and-sessions.md](adr/0001-credentials-and-sessions.md) | ADR: password/phrase hashing, sessions with `jti`, recovery tokens, password policy                                                                                                                                                                                                                                                                        |
| [adr/0003-derived-values-authority.md](adr/0003-derived-values-authority.md) | ADR: the server recomputes derived values (`derive`), the client never diverges                                                                                                                                                                                                                                                                            |
| [adr/0005-scrypt-parameters.md](adr/0005-scrypt-parameters.md)               | ADR: scrypt `N=2^15` and transparent rehashing of old hashes                                                                                                                                                                                                                                                                                               |
| [adr/0007-two-step-sign-in.md](adr/0007-two-step-sign-in.md)                 | ADR: a five-minute signed challenge between the password and the session, plus a hashed six-digit code by mail that can stand alone as the second factor                                                                                                                                                                                                   |
| [adr/0008-systems-boundaries.md](adr/0008-systems-boundaries.md)             | ADR: systems with public entries, a dependency gate and file budgets in verify; structural contracts pinned by equivalence tests                                                                                                                                                                                                                           |
| [adr/0009-scene-system.md](adr/0009-scene-system.md)                         | ADR: the scene engine with pure layers, one render model and two renderers; persistence stays with the table                                                                                                                                                                                                                                               |
| [adr/0010-wave-3-boundaries.md](adr/0010-wave-3-boundaries.md)               | ADR: five public entries, the kernel edges removed and one table data layer in wave 3                                                                                                                                                                                                                                                                      |
| [adr/0011-storage.md](adr/0011-storage.md)                                   | ADR: storage as the bottom system, one client save engine and the additive section SDK                                                                                                                                                                                                                                                                     |
| [adr/0012-plugin-sdk-2.md](adr/0012-plugin-sdk-2.md)                         | ADR: Plugin SDK 2.0 with one edit mode and autosave, the frozen public surface and the 2.x versioning policy                                                                                                                                                                                                                                               |
| [adr/0013-data-baseline.md](adr/0013-data-baseline.md)                       | ADR: the data baseline versions, export 5.11, location canvas, the offline data:upgrade and preflight, and the removal of legacy tooling                                                                                                                                                                                                                   |
| [adr/0006-mail-channel.md](adr/0006-mail-channel.md)                         | ADR: an optional mail channel keyed by contactEmail copied from the login, with a config switch and no separate email input                                                                                                                                                                                                                                |
| [admin.md](admin.md)                                                         | `/admin`, roles, first administrator, profile checks, block/delete rules                                                                                                                                                                                                                                                                                   |
| [mail.md](mail.md)                                                           | Optional email channel: contactEmail, verification, reset, security/service letters, queue and operations                                                                                                                                                                                                                                                  |
| [export-format.md](export-format.md)                                         | Portable JSON/Excel export envelope (format 5.11), tables, layout, canvas, location visibility, portals, scene v12 with explicit line/area walls, width, texture, matrix, token groups and import rules                                                                                                                                                    |
| [development.md](development.md)                                             | Local setup, npm scripts, code style, formatting, lint, typecheck                                                                                                                                                                                                                                                                                          |
| [maintainers.md](maintainers.md)                                             | Who owns which area, the pull-request checklist and the maintainer's release checklist                                                                                                                                                                                                                                                                     |
| [i18n.md](i18n.md)                                                           | Translation keys, naming conventions, RU/EN rules and i18n tests                                                                                                                                                                                                                                                                                           |
| [testing.md](testing.md)                                                     | Unit, smoke, visual regression, authoring rules and the pre-deploy gate                                                                                                                                                                                                                                                                                    |
| [deployment.md](deployment.md)                                               | Production start, environment variables, data dir, HTTPS, backups and baseline upgrades                                                                                                                                                                                                                                                                    |
| [lan.md](lan.md)                                                             | LAN mode: offline play on a trusted local network, first admin, backups, upgrades and limits                                                                                                                                                                                                                                                               |
| [go-live.md](go-live.md)                                                     | Pre-flight and post-deploy checklist for a public launch                                                                                                                                                                                                                                                                                                   |
| [operator-kit/README.md](operator-kit/README.md)                             | Operator responsibilities, limits and links to the operator guides; not legal advice.                                                                                                                                                                                                                                                                      |

## What belongs where

- **`README.md`** — product-facing only: what the app is, feature bullets, quick
  start, production one-liner and links. No process details, no test recipes, no
  code-style rules.
- **`docs/`** — engineering details: architecture, storage, API, admin,
  development, testing, deployment, formats. This is the place for "how it
  works" and "how to work on it".
- **Plugin documentation** — an edition's rules, data packs and test list live
  next to its code, in `src/games/<id>/README.md`; it travels with the plugin
  folder and is not a page of `/docs`. The map only points to it from
  [game-modules.md](game-modules.md).
- **Do not** put transient status, progress logs, audit dumps or a backlog here.
  Those belong in issues / the external backlog. Docs describe the current
  state, not the history of getting there.
- **No secrets.** Never paste tokens, passwords, session values, real user data
  or production hostnames into docs.
- **One topic per file**, kebab-case filename (`data-storage.md`, not
  `DataStorageFinal.md`). Add every new page to the map above.
- **Link to code** with relative paths, e.g.
  [`src/lib/session.ts`](../src/lib/session.ts). Prefer linking a file over
  pasting large code blocks; keep only small, illustrative snippets.
- **Keep it in sync.** If a change alters behaviour, update the relevant page in
  the same change. If a page becomes obsolete, remove it or mark it historical.
- **Don't keep standalone historical dumps.** If old data still matters (removed
  formats, pre-baseline schemas), describe the part the code still handles in the
  page that owns the current behaviour — for example the data baseline section of
  `data-storage.md` and [ADR 0013](adr/0013-data-baseline.md).

## Page template

```markdown
---
title: Title
description: One line: what this page covers, matching its row in the map.
---

# Title

One or two sentences: what this page answers and who it is for.

## Overview

Short context, key terms, the main idea.

## Details

The actual behaviour, rules, formats, tables.

## Examples

Commands, payloads or a minimal walkthrough.

## Related

- [Other page](other-page.md)
- [`src/path/to/file.ts`](../src/path/to/file.ts)
```

## Conventions

- **Frontmatter is required.** Every page starts with `title` and `description`.
  `title` repeats the `# H1` below it byte for byte, `description` repeats the
  page's row in the map. The app renders the page title from the `# H1`, so the
  heading stays in the body and GitHub keeps showing it too; a mismatch fails
  `npm run docs:check` (and therefore `npm run verify`).
- **Order comes from the map.** `docs/meta.json` and `docs/adr/meta.json` are
  generated from the map by `npm run docs:generate` and are never edited by hand.
  A page that is not in the map fails `npm run docs:check`; after adding a page,
  regenerate the metadata.
- Language: **English**, matching the README. Code identifiers, file names and
  API fields stay as-is. The code itself, test names and tool diagnostics are
  Russian (that is the repository convention); this page set stays English.
- Commands go in fenced `bash` blocks; environment variables and paths go in
  backticks.
- Dates use ISO 8601 (`2026-01-01T00:00:00.000Z`).
- Tables are fine for schemas and endpoint maps; keep the columns short.
- When in doubt, prefer a smaller page with links over one giant document.

## Reading docs in the app

The same pages are served by the app at `/docs` — no sign-in, static HTML, no
external assets. The sidebar order comes from the map above: `docs/meta.json`
and `docs/adr/meta.json` are generated by `npm run docs:generate` from the map
and checked by `npm run docs:check` (a step of `npm run verify`). Search over
these pages is served by `/api/search` on the same origin.

Adding a page:

1. create `docs/<topic>.md` with `title`/`description` frontmatter and a `# H1`;
2. add the row to the map above (the map is the only source of order);
3. run `npm run docs:generate` and commit the regenerated meta files.

Links keep working in both views. In the app, `[api.md](api.md)` becomes
`/docs/api`, `[data-storage.md](../data-storage.md)` from an ADR becomes
`/docs/data-storage`, and paths to code such as `../src/lib/session.ts` render
as inline code instead of a dead link. The page title in the app is the page's
own `# H1`; the frontmatter `title` must match it.
