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
| Table client | [`src/components/tables/data/`](../../src/components/tables/data) — `use-table-resource.ts` (27), `use-table-data.ts` (84) | The one client data layer of the table screen: a typed resource over `usePartyResource` (the internal primitive) and the page-level aggregate (detail, roster, journal). |
| Table screen | `src/app/tables/[id]/page.tsx` (328), [`src/components/tables/`](../../src/components/tables) — `use-table-page.ts` (184) + section components (29–173) | Tabs, access derivation and URL state in the hook; overview, roster, notes, journal, scenes, members, settings and dialogs in sections. |

## Storage

- `data/parties/<id>/party.json` — server record (schema 2): `id`, `name`,
  `description`, fixed `systemId`, `ownerUid`, `rev`, `grantsRev`, `scenesRev`,
  optional `activeSceneId`/`sceneOrder`/`display`/`archivedAt`,
  members/grants/invite; there is no `initiative` field. Settings and uids stay
  server-side.
- `notes.json` (GM only), `shared.json` (handouts), `journal.json` (sessions),
  `invites.json` (named invites, v1), `scenes/<sceneId>.json` (one per scene,
  schema 3).
- Separate files keep one document autosave from rewriting members and grants;
  every file and document has its own revision. Deleted tables live in
  `data/.trash/parties/<id>-<timestamp>/` with a `meta.json`.

Full schemas and trash lifecycle: [data-storage.md](../data-storage.md).

## Public entry

[`index.ts`](../../src/lib/parties/index.ts) is the server public entry and
[`shared.ts`](../../src/lib/parties/shared.ts) is the client-safe one (view
types, grant presets, invite-code format, table tab, scene view adapters);
every server consumer imports `@/lib/parties`, client components import
`@/lib/parties/shared`, and the module files behind them are internal (`store`, `access`, grants, invites, docs, journal,
scene persistence, archive/trash). The HTTP wrapper and the types module are
re-exported from the entry, so route handlers stay thin adapters without naming
internal files.

Scene persistence is split: `scenes.ts` keeps the public service (list, read,
create, update, delete, reorder, active scene — 546 lines), `scenes-store.ts`
owns the file layer (read/write/quarantine, 176) and `scenes-policy.ts` owns
GM/archived/member checks (32); the engine itself is `src/lib/scene`.

Client data for the scenes tab lives in one layer:
[`scene-client.ts`](../../src/components/scene/scene-client.ts) (list, one
scene, preview, roster, create, folder PATCH with `If-Match`, order, delete,
active scene) plus the hooks `use-scene-data` (list/folders/roster),
`use-scene-save` (PATCH queue) and the controller; `scene-editor.tsx` and the
gallery contain no direct `fetch`.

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
  HMAC-SHA256; the common code is derived from the party id, issue time and
  invite key, and only a code whose re-derivation matches the stored hash is
  accepted (old random codes are rejected and cleared by the offline upgrade,
  D52); wrong, expired and exhausted codes return one `404`; `GET /join/<code>`
  previews, only the POST creates membership (D38).
- Documents and the journal are separate files, not fields of `party.json`;
  player payloads are allowlists and GM notes never leave the server.
- The display link is a 16-character HMAC-derived token stored as a SHA-256
  hash, one per table; old 43-character links are not accepted. Issue, rotate
  and revoke are GM-only, members read the active link through
  `/display/visible`; screen policy belongs to the display system (D39, D44).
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
  scene, characters, the plugin contract and the UI kit; `index.ts` and
  `shared.ts` are the only public entries and the system has **no allowlist
  entries**: the former deep `display-panels → summary-subtitle` import is gone
  (the component moved to the UI kit), and so are the `parties → display` and
  `parties → transfer` edges. Only the kernel's wave-3 edges (characters,
  identity, mail) remain in `allowlist.json` project-wide.
- Unit tests (`tests/unit/api/parties-*.test.ts`, the party support builders) and
  visual regression cover behaviour; `plugins:imports` and `plugins:purity` keep
  the kernel free of game knowledge; `npm run verify` runs lint, typecheck, unit
  and layout.

## Known debt

- Scene persistence and the SVG view adapter live in `src/lib/parties` by design
  (the data owner keeps files, locks and `requireGm`), while the engine itself is
  the `src/lib/scene` system. The boundary is enforced by `systems:check`.
- Scene UI moved out: the table keeps only the thin
  [`scene-editor.tsx`](../../src/components/parties/scene-editor.tsx) view (481)
  and [`scene-inspector.tsx`](../../src/components/parties/scene-inspector.tsx)
  panel switcher (102); panels and controller live in `src/components/scene/`.
- The table screen has one data layer now: panels use `useTableResource` and
  the page uses `useTableData`; `usePartyResource` stays the internal polling
  primitive. The page is 328 lines and its sections live in
  `src/components/tables/`.
- The panel hooks still name their URLs themselves (`journal`, `docs`,
  `invites`); a later change can move the URL map into `use-table-data` when a
  second screen needs the same resources.
- `DisplayLinkBox` stays in `src/components/parties/` by design: issuing and
  rotating the link is table settings, not part of the public screen.
- Export code no longer belongs to parties: the owner-table builder
  (`src/lib/transfer/party-export.ts`) and the export dialog
  (`src/components/transfer/table-export-dialog.tsx`) live in the transfer
  system, which may depend on parties.

## Related

- [parties.md](../parties.md) — user-facing tables, dashboard, invites, screen.
- [data-storage.md](../data-storage.md) — party files, schemas, trash.
- [security.md](../security.md) · [api.md](../api.md) — threats and endpoints.
- [decisions.md](../decisions.md) — D37–D44 explain the invariants above.
- [systems.md](../systems.md) · [architecture.md](../architecture.md) ·
  [testing.md](../testing.md) — map, stack and gates.
