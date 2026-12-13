---
title: "Parties system"
description: "Tables as a system: records, access matrix, grants, invites, documents, journal and scene persistence"
---

# Parties system

The parties system is the server-side table layer: the campaign record, the
membership model and access matrix, sheet grants, invite codes, the GM notes
and shared handouts, the session journal, the scene files, the TV-link record
and the archive/trash lifecycle. The user-facing side — dashboard, table
screen, gallery, invites — is described in [parties.md](../parties.md); the
on-disk formats in [data-storage.md](../data-storage.md).

## Overview

A party (a "table" in the UI) is one campaign with one fixed game edition. A
member is an account plus a role; the owner is the only GM, there is no co-GM.
A grant is the sheet owner's permission for a table to see a sheet — the GM
cannot grant access to someone else's sheet. An invite is a short bearer code,
a document is a GM note, handout or journal session, a scene is a vector map in
its own file, and the display link is the TV-screen token whose policy belongs
to the display system. Archived tables stay readable in `data/parties`; deleted
ones move to the trash for 14 days.

`src/lib/parties` is 44 files / 10,918 lines, `src/components/parties` 45
files / 12,503 lines, and `src/app/api/parties` 30 route files / 48 handlers.

## Current files

| Domain | Files | Responsibility |
| --- | --- | --- |
| Record and store | [`store.ts`](../../src/lib/parties/store.ts), [`record.ts`](../../src/lib/parties/record.ts), [`types.ts`](../../src/lib/parties/types.ts), `limits.ts`, `ids.ts` | `party.json` read, normalise and write under locks; server record with uids; public types with member ids; limits and ids. |
| Access | [`access.ts`](../../src/lib/parties/access.ts), [`http.ts`](../../src/lib/parties/http.ts), [`views.ts`](../../src/lib/parties/views.ts), `membership.ts` | Access matrix, the shared route wrapper, allowlisted views, leave/remove member. |
| Grants | `grants.ts`, `grant-revoke.ts`, `grant-presets.ts`, `grant-selection.ts`, `character-parties.ts`, `party-character.ts` | Owner grant list, revocation and presets, the sheet → tables list, sheet reads through a grant. |
| Invites | `invites.ts`, `invite-code.ts`, `invite-crypto.ts`, `invite-fields.ts`, `named-invites.ts`, `crockford.ts` | Code format and HMAC, common and named invites, joining. |
| Documents and journal | [`docs.ts`](../../src/lib/parties/docs.ts), `doc-http.ts` | `notes.json`, `shared.json` and `journal.json` plus their HTTP envelope. |
| Scenes | `scenes.ts` (persistence/service), `scene-http.ts` (route wrapper), `scene-view.ts` (SVG view adapter) | Scene file persistence, save body, active-scene service and the adapters to the scene engine in `src/lib/scene/`. |
| Lifecycle | `manage.ts`, `sweep.ts`, `cascade.ts`, `trash.ts` | Details, archive/unarchive, startup sweep, account-deletion cascade, trash list/restore. |
| Views and export | `roster.ts`, [`export.ts`](../../src/lib/parties/export.ts), `table-tab.ts` | Roster cards, portable table export, `?tab=` parsing. |

## Storage

- `data/parties/<id>/party.json` — server record: `id`, `name`, `description`,
  fixed `systemId`, `ownerUid`, `rev`, `grantsRev`, `scenesRev`, optional
  `activeSceneId`/`sceneOrder`/`display`/`archivedAt`, members/grants/invite.
  Settings and uids stay server-side.
- `notes.json` (GM only), `shared.json` (handouts), `journal.json` (sessions),
  `invites.json` (named invites, v1), `scenes/<sceneId>.json` (one per scene).
- Separate files keep one document autosave from rewriting members and grants;
  every file and document has its own revision. Deleted tables live in
  `data/.trash/parties/<id>-<timestamp>/` with a `meta.json`.

Full schemas and trash lifecycle: [data-storage.md](../data-storage.md).

## Public entry

There is no `src/lib/parties/index.ts` today: 77 files in `src` import deep
paths such as `@/lib/parties/store`, including 70 imports in API route
handlers, 30 component files and 8 imports in `src/app/tables`. The shared HTTP
wrapper and the types module are the de-facto contract.

The target contract is one `src/lib/parties/index.ts` with internals split by
domain: `store/`, `access/`, `grants/`, `docs/`, `journal/`, `scenes/`. Scene
persistence (`scenes.ts`) stays here as storage and service, split into
storage, query and policy; handlers stay thin adapters. On the client, hooks
(`use-scene-editor-data`, `use-scene-mutations`, `use-roster`) replace direct
`fetch`; today only `use-scene-save.ts` and `use-party-resource` exist.

## Invariants

- Every route starts with the session, then membership, then role or grant.
  Missing membership is `404`, never `403`, so an id cannot confirm a table.
- Grants belong to the sheet owner: the owner replaces their own list with
  `PUT /api/parties/[id]/grants` and `If-Match: <grantsRev>` (`428` without it,
  `409` on conflict); one active grant per member, 10 tables per sheet.
- Responses carry member ids, never uid: views and the display payload are
  allowlists over the server record, which keeps `ownerUid` and member uids.
- A scene edit moves `scenesRev`, not the party `rev` (`keepRevision`);
  `scenesRev`, `activeSceneId` and `sceneOrder` live in `party.json`. Scene
  writes use `withSheetLock('party:<id>')` and a per-scene `If-Match` (D40).
- An invite is 8 Crockford characters (no I, L, O, U), stored only as
  HMAC-SHA256; wrong, expired and exhausted codes return one `404`;
  `GET /join/<code>` previews, only the POST creates membership (D38).
- Documents and the journal are separate files, not fields of `party.json`;
  player payloads are allowlists and GM notes never leave the server.
- The display link is stored as a SHA-256 hash, one per table; issue, rotate and
  revoke are GM-only, members read the active link through `/display/visible`;
  screen policy belongs to the display system (D39, D44).
- An archived table is read-only for content (`403 party_archived`), membership
  changes still pass; a deleted table is listed and restored by its owner
  through `/api/parties/trash`.
- Limits are checked before writing: 20 owned parties and 50 memberships per
  user, 50 members and 100 grants per party; document quantity and bytes count
  together.
- A broken `party.json` is quarantined and the table skipped; records are
  rebuilt through an allowlist, so hand-added fields never reach a response.

## Consumers

- Pages: `src/app/tables/**` (list, wizard, table screen, sheet through a
  grant), `/archive` and the home dashboard.
- API: `src/app/api/parties/**` — 30 route files, 48 thin handlers around
  `store`, `grants`, `docs` and `scenes`.
- Components: `src/components/parties/*` — dashboard, table sections, panels,
  scenes gallery/editor/viewer and display UI.
- Other systems: display reads party data read-only and owns the screen policy,
  transfer exports owner tables, characters exposes the reverse grant list, and
  account deletion runs the party cascade.

## Gates

- `npm run systems:check` (`scripts/systems/`) enforces the parties boundary:
  the system is `enforced` in `systems.json` with `mayDependOn` equal to kernel,
  scene, characters, the plugin contract and the UI kit. A `deep` import from
  another system into party internals, the `parties → transfer` edge and the
  `parties → display-view` helper are currently in `allowlist.json` with a
  ceiling and a removal deadline.
- Unit tests (`tests/unit/api/parties-*.test.ts`, the party support builders) and
  visual regression cover behaviour; `plugins:imports` and `plugins:purity` keep
  the kernel free of game knowledge; `npm run verify` runs lint, typecheck, unit
  and layout.

## Known debt

- No `index.ts`: the contract is implicit, and every consumer names an internal
  file.
- Scene persistence and the SVG view adapter live in `src/lib/parties` by design
  (the data owner keeps files, locks and `requireGm`), while the engine itself is
  the `src/lib/scene` system. The boundary is enforced by `systems:check`.
- Scene UI moved out: the table keeps only the thin
  [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view (481)
  and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
  panel switcher (102); panels and controller live in `src/components/scene/`.
- Client data is scattered: nine direct `fetch` calls in `scene-editor.tsx`,
  lazy per-card preview fetches in the gallery, `usePartyResource` per panel and
  polling on the TV screen.

## Related

- [parties.md](../parties.md) — user-facing tables, dashboard, invites, screen.
- [data-storage.md](../data-storage.md) — party files, schemas, trash.
- [security.md](../security.md) · [api.md](../api.md) — threats and endpoints.
- [decisions.md](../decisions.md) — D37–D44 explain the invariants above.
- [systems.md](../systems.md) · [architecture.md](../architecture.md) ·
  [testing.md](../testing.md) — map, stack and gates.
