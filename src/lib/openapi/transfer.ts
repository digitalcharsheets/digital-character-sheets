import { jsonBody, jsonResponse, paramRef, ref, SYSTEM_IDS } from './helpers';

/** Фрагмент OpenAPI-документа: transfer. Собран из монолита без изменения контракта. */
export const transferPaths = {
  '/api/export': {
    get: {
      tags: ['Import/Export'],
      operationId: 'exportCharacters',
      summary: 'Export sheets or tables in the portable format',
      description:
        'Writes the current portable format (`5.11`) without legacy fields: sheets, one portable table or the owner tables. Table scenes are schema v12 (5.11): primitives keep `arc`, `path` contours (L/C/A segments, `fillRule`), `width` (0.1–2 cells on every shape), `wallMode` on closed walls (`line`/`area`), `groupId` and the scene-v8 affine `matrix` as-is, tokens keep their optional `groupId` (flat homogeneous token groups), and every scene carries its required `texture` (`off | soft | strong`). Locations carry their `cols`×`rows` canvas (5.3+); table scenes may carry `portals` (5.2): targets are scene indices, not server ids; a broken portal aborts the export with `broken_portal`.',
      parameters: [
        paramRef('CharacterIdQuery'),
        paramRef('TableIdQuery'),
        paramRef('TablesQuery'),
      ],
      responses: {
        200: jsonResponse(
          'An array (all sheets), one sheet, one portable table or the owner tables.',
          ref('ExportResponse'),
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: {
          description:
            'The caller is a member of the table but not its owner-GM (`reason: gm_required`).',
        },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/import': {
    post: {
      tags: ['Import/Export'],
      operationId: 'importExport',
      summary: 'Import a portable character, table or backup',
      description:
        'Creates new copies in the caller account: characters first, then owner tables with grants mapped to the new sheet ids. Only current-format exports of major 5 (`5.0`–`5.11`) are accepted: 5.0 (`folder` → chapters), 5.1 (chapters/locations), 5.2 (plus scene portals restored after scenes are created), 5.3 (location `cols`/`rows` canvas), 5.4 (scenes v6 with `path`/`groupId`), 5.5 (scenes v7 with `arc`, `path` contours L/C/A, `fillRule` and `groupId`), 5.6 (scenes v8 with the affine `matrix`), 5.7 (scenes v9 with `matrix` and the required `texture`), 5.8 (scenes v10 with `matrix`, the required `texture` and optional token `groupId`), 5.9 (scenes v11 with `matrix`, `texture`, optional token `groupId` and `width` (0.1–2) on every shape), 5.10 (scenes v11 plus location `visibleToPlayers`) and 5.11 (scenes v12 with closed-wall `wallMode`); files from older versions are rejected with a message to re-export. A 5.11 file keeps its v12 scene geometry and `wallMode` as written; strict v12 validation applies. A 5.10 file (v11 scenes) is upgraded to v12 by the legacy wall-mode heuristic; a 5.10 scene without `texture` or with an unknown value is `invalid_table`. A 5.9 file keeps its v11 scene geometry, `matrix`, `texture`, token groups and `width` as written (local geometry with a matrix is never snapped) and is upgraded to v12; a 5.9 scene without `texture` or with an unknown value is `invalid_table`. A 5.8 file keeps its v10 scene geometry, `matrix`, `texture` and token groups as written and is upgraded to v12 with identity `upgradeSceneV10`; `width` on rect/ellipse/polygon/closed arc did not exist in v10 and is `invalid_table`, and a 5.8 scene without `texture` or with an unknown value is `invalid_table`. A 5.7 file keeps its v9 scene geometry, `matrix` and `texture` as written and is upgraded to v12 (token `groupId` did not exist in v9 and is `invalid_table`); a 5.7 scene without `texture` or with an unknown value is `invalid_table`. A 5.6 file keeps its v8 scene geometry and `matrix` as written and is upgraded to v12 with `texture: "off"`; 5.5 scenes (v7) are upgraded to v12 without a matrix, 5.4 scenes (v6) are upgraded to v12 (`path` anchors become C-contours) and 5.0–5.3 scenes (v5) go v5→v12 on import (old scenes carry no `matrix` = identity and get `texture: "off"`). A 5.0–5.2 location without `cols`/`rows` gets the legacy canvas `max(48, bbox)` × `max(32, bbox)` by its placed scenes; a 5.3+ location without them, or a scene outside the location canvas, is `invalid_table`. Portal conflicts during import are reported as the `portal_restore_failed` warning without losing scenes. Invites, display tokens and other members are not restored. A table file is limited to 8 MiB and a backup to 20 MiB.',
      requestBody: jsonBody({
        type: 'object',
        additionalProperties: true,
      }),
      responses: {
        200: jsonResponse('Created characters and tables with warnings.', {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            kind: { type: 'string' },
            characters: { type: 'array', items: { type: 'object' } },
            tables: { type: 'array', items: { type: 'object' } },
            warnings: { type: 'array', items: { type: 'string' } },
          },
          additionalProperties: true,
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        413: {
          description:
            'A table file is over 8 MiB or a backup over 20 MiB (`reason: payload_too_large`).',
        },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
};

export const transferSchemas = {
  PortableCharacter: {
    type: 'object',
    required: ['id', 'systemId', 'schemaVersion'],
    properties: {
      id: { type: 'string' },
      systemId: {
        type: 'string',
        enum: SYSTEM_IDS,
        description: 'Machine game/edition id; discriminant of the sheet.',
      },
      schemaVersion: {
        type: 'integer',
        description:
          'Schema version of the sheet; the value is the plugin’s ' +
          '`schemaVersion` (see `Sheet_<systemId>`).',
      },
      name: { type: 'string' },
    },
    additionalProperties: true,
    description:
      'Export shape: no `userId`, no legacy fields, no migration provenance. Edition fields come from the plugin export adapter.',
  },
  PortableTable: {
    type: 'object',
    required: ['name', 'description', 'systemId', 'grants'],
    properties: {
      name: { type: 'string' },
      description: { type: 'string' },
      systemId: { type: 'string' },
      settings: { type: 'object', additionalProperties: true },
      grants: {
        type: 'array',
        description: 'Grants of the owner only; no other members appear.',
        items: {
          type: 'object',
          required: ['characterRef', 'mode', 'kind'],
          properties: {
            characterRef: {
              type: 'string',
              description: 'Source sheet id; the import maps it to a new id.',
            },
            mode: { type: 'string', enum: ['sheet', 'summary'] },
            kind: { type: 'string', enum: ['pc', 'npc'] },
            permissions: {
              type: 'object',
              additionalProperties: { type: 'boolean' },
            },
            active: { type: 'boolean' },
            visibleToPlayers: { type: 'boolean' },
          },
        },
      },
      notes: { type: 'array', items: { type: 'object' } },
      shared: { type: 'array', items: { type: 'object' } },
      journal: { type: 'array', items: { type: 'object' } },
      scenes: { type: 'array', items: { type: 'object' } },
      chapters: { type: 'array', items: { type: 'object' } },
      locations: { type: 'array', items: { type: 'object' } },
      activeSceneIndex: { type: 'integer', minimum: 0 },
      archivedAt: { type: 'string' },
    },
    additionalProperties: true,
    description:
      'Owner-only export shape of a table: settings, owner grants, GM notes, handouts and journal. No uids, members, member ids, invite hash or display token.',
  },
  ExportResponse: {
    oneOf: [
      { type: 'array', items: ref('PortableCharacter') },
      ref('PortableCharacter'),
      ref('PortableTable'),
      { type: 'array', items: ref('PortableTable') },
    ],
    description:
      'An array (all sheets), a single sheet when `characterId` is provided, a portable table when `tableId` is provided, or the owner tables when `tables=1`.',
  },
};
