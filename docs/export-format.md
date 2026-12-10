---
title: "Export format"
description: "Portable JSON/Excel export envelope and import rules"
---

# Export format

Digital Character Sheets uses one portable envelope for single-character and
full-backup JSON exports. The user-facing import accepts only this format. The
legacy Firestore migration lives offline — the former `GET /api/import`
endpoint is gone (see [api.md](api.md)).

## JSON envelope

Both JSON exports (one character and the full backup) use the same envelope:

```json
{
  "metadata": {
    "appName": "Digital Character Sheets",
    "format": "dcs-export",
    "version": "3.0",
    "kind": "character",
    "exportDate": "2026-11-08T21:32:41.717Z",
    "characterCount": 1,
    "config": { "...": "..." }
  },
  "character": {
    "id": "…",
    "systemId": "dnd5e",
    "schemaVersion": 2,
    "gameSystem": "Dungeons & Dragons",
    "name": "…"
  }
}
```

A full backup uses `"kind": "backup"`, `"characters": [...]` and
`"account": "<login>"`.

Import accepts older `appName` values (`DigitalCharsheets-qwen`) because the
application name is not part of the format version: backups made before the
rename must keep opening. New exports always write `Digital Character Sheets`.

## File names

- Single character: `dcs_character_<name>_<YYYY-MM-DD>.json`
- Full backup: `dcs_characters_all_<login>_<YYYY-MM-DD>.json`
- Excel: `dcs_character_<name>_<YYYY-MM-DD>.xlsx`

## Excel export

The Excel file follows the same base name and starts with the same technical
block before the human-readable sections:

`App`, `Format`, `Format version` (`3.0`), `Kind`, `Export date`,
`Character ID`, `Character`, `Game system`.

The human-readable section titles and row labels live in the module adapter
(`src/games/<id>/excel.ts`) and are resolved through i18n (`io.excel.*`) in the
site language at export time. The core only writes the technical block and
concatenates the module sections, so a new game does not touch
`export-utils.ts`.

The sheet is named after the character.

## Import rules

The user-facing import accepts only the `dcs-export` format and validates
`appName`, `format`, version, `kind`, character fields and `characterCount`.

The server-owned `rev` counter of a sheet is not exported and is ignored on
import: the revision belongs to one file on one server, and a sheet written into
another account starts its own count.

Exports always use format **3.0**. Each character has a machine `systemId`
(`dnd5e`, `dh1`, `dh2`), the module `schemaVersion` (`3` for `dnd5e`, `10` for
`dh1`, `8` for `dh2`), and the legacy `gameSystem` mirror
that is kept for consumers still being migrated. Dark Heresy divination fields
are stable IDs (`"divination": "mutationWithout"`,
`"divinationEffect": "minorMutation"`), and the gender is the canonical code
(`male`, `female`, `unspecified` or `""`), not the displayed label. DH1 `rank`
and `characterClass` are computed from the career and spent XP at export time,
so the JSON cannot carry a stale rank snapshot; the chosen career paths travel
in the additive `rankChoices` map next to the legacy
`advancedPath`/`alternatePath` fields. DH1 and DH2 `movement` is recomputed from
the sheet's characteristics at export time for the same reason, so a creation
snapshot cannot survive characteristic advances. The `carry` limits and total weight are recomputed the same way, from the
sheet's SB+TB and inventory.

Import accepts:

Dark Heresy 3.0 exports also carry `conditions` (the structured disorder/
defilement/mutation/rudiment list) in JSON; the Excel section shows them as a
small `name`/`kind`/`effect`/`source` table. Older exports without the field
import fine and get an empty list.

- **3.0** natively;
- **2.0 / 2.1** with migration to the v2 sheet (edition split, `systemId`,
  sentence divinations);
- older or foreign envelopes are rejected with a "re-export" message
  (bare arrays, bare characters, v1 envelopes, other apps).

The portable shape drops migration provenance and the owner id; the owner is
taken from the current session on import.

The portable shape intentionally drops migration provenance and the owner id;
the owner is taken from the current session on import (the legacy Firestore
import creates local accounts separately and runs the same character
normalizer).

## Lazy SheetJS and the Excel worker

The Excel writer is `xlsx` (SheetJS). It never enters the initial client graph:
`exportCharacterToExcel` validates the sheet and builds the row arrays in the
main thread, then hands them to a classic Web Worker. The worker loads the
generated `public/vendor/xlsx/xlsx.mini.min.js` (from the pinned npm package) with `importScripts`, serializes
the workbook off the main thread and returns an `ArrayBuffer`; the page turns it
into a `Blob` download. On a 1000 × 4 sheet `XLSX.write` takes ~16 ms (bench),
and that work no longer blocks typing or scrolling.

If a Worker cannot be created (old browser, Node tests), the function falls
back to the previous dynamic `import('xlsx')` + `writeFile` path, so the public
behaviour and file format do not change. The vendored bundle is served from our
own origin, so the CSP (`script-src 'self'`) needs no exception. Measured on
`next build`: the initial chunk set for `/` and `/admin` shrank from 2947 KB to
2578 KB; SheetJS is a worker/vendor asset fetched only on export.

## Where the code lives

- [`src/lib/export-utils.ts`](../src/lib/export-utils.ts) — envelope, import
  parsing/merging, file names and the Excel workbook writer.
- [`src/games/dnd5e/export.ts`](../src/games/dnd5e/export.ts),
  [`src/games/dh1/export.ts`](../src/games/dh1/export.ts),
  [`src/games/dh2/export.ts`](../src/games/dh2/export.ts) — JSON field
  selection per module.
- [`src/games/dnd5e/excel.ts`](../src/games/dnd5e/excel.ts),
  [`src/games/dh1/excel.ts`](../src/games/dh1/excel.ts),
  [`src/games/dh2/excel.ts`](../src/games/dh2/excel.ts) — Excel sections per
  module; generic section writer in
  [`src/games/shared/excel.ts`](../src/games/shared/excel.ts).
- [`src/lib/character-portable.ts`](../src/lib/character-portable.ts) — removes
  migration/Firestore/`userId` fields for the portable shape.
- [`src/app/api/export/route.ts`](../src/app/api/export/route.ts) — HTTP export.
- [`src/components/export-import-dialog.tsx`](../src/components/export-import-dialog.tsx)
  and [`src/components/import-character-dialog.tsx`](../src/components/import-character-dialog.tsx)
  — UI.

## Related

- [api.md](api.md) — `GET /api/export` and the legacy import endpoint
- [data-storage.md](data-storage.md) — on-disk character format
