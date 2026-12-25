import {
  errorResponse,
  jsonBody,
  jsonResponse,
  paramRef,
  ref,
  sheetSchemas,
  SYSTEM_IDS,
} from './helpers';

/** Фрагмент OpenAPI-документа: characters. Собран из монолита без изменения контракта. */
export const charactersPaths = {
  '/api/characters': {
    get: {
      tags: ['Characters'],
      operationId: 'listCharacters',
      summary: 'List own character sheets',
      description:
        'With `view=summary` returns only card fields (`id`, `name`, `systemId`, `updatedAt`, `cardSummary`); without it the full sheets are returned, including the server-owned `rev` (`0` for a file without the field). The list follows the order saved by `PUT /api/characters/order`; with no saved order, the most recently modified sheet comes first. The response carries an `ETag` and `Cache-Control: private, no-cache`: a repeated GET with a matching `If-None-Match` answers `304` without a body. The summary `cardSummary` subtitle is localized from the request language (`dcs_language` cookie or `Accept-Language`), so for `view=summary` the language is part of the `ETag` and the response carries `Vary: Cookie, Accept-Language`.',
      parameters: [
        {
          name: 'view',
          in: 'query',
          required: false,
          description: '`summary` — cards instead of full sheets.',
          schema: { type: 'string', enum: ['summary'] },
        },
      ],
      responses: {
        200: {
          description: 'Array of full sheets or summaries.',
          headers: {
            ETag: {
              description: 'Opaque validator of the response body.',
              schema: { type: 'string' },
            },
          },
          content: {
            'application/json': {
              schema: {
                type: 'array',
                items: {
                  oneOf: [ref('Character'), ref('CharacterSummary')],
                },
              },
            },
          },
        },
        304: {
          description: 'Not modified: the client ETag still matches.',
          headers: {
            ETag: {
              description: 'Same validator as the 200 response.',
              schema: { type: 'string' },
            },
          },
        },
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    post: {
      tags: ['Characters'],
      operationId: 'createCharacter',
      summary: 'Create a character sheet',
      description:
        'The server assigns `id` and `userId`. The payload is validated by the edition schema: unknown fields are dropped, missing ones are filled from the edition defaults, and invalid structures are rejected.',
      requestBody: jsonBody(ref('CharacterInput')),
      responses: {
        201: jsonResponse('Created sheet.', ref('Character')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        409: errorResponse(
          'Account quota exceeded: 100 sheets or 50 MiB of data.',
        ),
        413: errorResponse('Request body exceeds 1 MiB.'),
      },
    },
  },
  '/api/characters/order': {
    put: {
      tags: ['Characters'],
      operationId: 'saveCharacterOrder',
      summary: 'Save the order of character cards',
      description:
        'Stores the dashboard order in the profile (`user.json#characterOrder`). The body is a list of sheet ids: unknown or deleted ids are ignored, duplicates are dropped, and the list is capped at 500. The next `GET /api/characters` (both views) returns sheets in this order; sheets not mentioned keep their place at the end. Ordering never rewrites sheet files.',
      requestBody: jsonBody(ref('CharacterOrderInput')),
      responses: {
        200: jsonResponse('Order saved.', ref('CharacterOrderResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        429: errorResponse('Too many order updates. Try again later.'),
      },
    },
  },
  '/api/characters/{id}': {
    get: {
      tags: ['Characters'],
      operationId: 'getCharacter',
      summary: 'Read one character sheet',
      description:
        'Returns the stored sheet, including the server-owned `rev` (`0` for a file without the field). The `ETag` hashes the body **without** `rev`, so a manual file edit or a restore from a backup changes the validator even when the counter did not move. `Cache-Control: private, no-cache`; a matching `If-None-Match` answers `304` without a body. Sub-paths (`/history`, `/share`, `/archive`) stay `no-store`.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('The stored sheet.', ref('Character')),
        304: {
          description:
            'The sheet did not change since the `ETag` in `If-None-Match`.',
          headers: { ETag: { schema: { type: 'string' } } },
        },
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    put: {
      tags: ['Characters'],
      operationId: 'updateCharacter',
      summary: 'Update a character sheet',
      description:
        'Partial update, validated against the edition schema on top of the current sheet: unknown fields and `id`/`userId` are dropped, an invalid structure is rejected with `400` and `issues`. Optional `__page`/`__seq` fields let the server discard a late write. `If-Match` is required and carries the revision the patch is based on: missing answers `428 if_match_required`, malformed answers `400 invalid_if_match`, a mismatch answers `409 rev_mismatch` with the current `rev` and sheet and writes nothing (no history entry).',
      parameters: [
        paramRef('CharacterId'),
        {
          name: 'If-Match',
          in: 'header',
          required: true,
          description:
            'Revision the patch is based on, as a quoted integer (`"7"`), or `*` for any existing sheet. A missing header answers `428 if_match_required`.',
          schema: { type: 'string', example: '"7"' },
        },
      ],
      requestBody: jsonBody(
        {
          type: 'object',
          additionalProperties: true,
          properties: {
            __page: { type: 'string' },
            __seq: { type: 'integer' },
          },
        },
        true,
      ),
      responses: {
        200: jsonResponse('Updated sheet.', ref('Character')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        428: errorResponse(
          'A partial update without `If-Match`; nothing is written.',
        ),
        409: jsonResponse(
          'Either the revision in `If-Match` no longer matches (`rev_mismatch`, with the current `rev` and sheet) or the account quota is exceeded (`quota_exceeded`). Nothing is written.',
          {
            oneOf: [ref('RevisionConflict'), ref('ErrorResponse')],
          },
        ),
        413: errorResponse('Request body exceeds 1 MiB.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'deleteCharacter',
      summary: 'Move a character sheet to trash',
      description:
        'Moves an active or archived sheet to `trash/` for 14 days instead of deleting it. Repeated calls are idempotent and return the same `expiresAt`; permanent removal is `DELETE /api/characters/trash/{id}`.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Moved to trash.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/characters/{id}/archive': {
    post: {
      tags: ['Characters'],
      operationId: 'archiveCharacter',
      summary: 'Move a sheet to the archive',
      description:
        'Moves the file from `characters/` to `archive/` and revokes its share link. Archived sheets are not in the active list and do not count toward the sheet limit.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Archived.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'unarchiveCharacter',
      summary: 'Restore a sheet from the archive',
      description:
        'Moves the file back to `characters/`. The sheet limit is checked again; a full account gets `409 quota_exceeded`.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Restored.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          'Account quota exceeded: 100 sheets or 50 MiB of data.',
        ),
      },
    },
  },
  '/api/characters/{id}/restore': {
    post: {
      tags: ['Characters'],
      operationId: 'restoreCharacter',
      summary: 'Restore a sheet from trash',
      description:
        'Restores a deleted sheet if the 14-day retention window has not expired and the sheet limit allows it. An expired entry answers `404` and is cleaned up.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Restored.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          'Account quota exceeded: 100 sheets or 50 MiB of data.',
        ),
      },
    },
  },
  '/api/characters/archive': {
    get: {
      tags: ['Characters'],
      operationId: 'listArchive',
      summary: 'List archived and deleted sheets',
      description:
        'Returns summaries for both tabs of `/archive`: `archive` (manual) and `trash` (deleted, with `deletedAt`/`expiresAt`). Each entry carries `cardSummary` — the localized subtitle from the plugin `CardSummary` slot, computed for the request language, so archive cards keep the dashboard look. Expired trash entries are cleaned lazily at most once an hour.',
      responses: {
        200: jsonResponse('Archive and trash summaries.', {
          type: 'object',
          required: ['success', 'archive', 'trash', 'retentionDays'],
          properties: {
            success: { type: 'boolean' },
            archive: { type: 'array', items: ref('CharacterSummary') },
            trash: { type: 'array', items: ref('CharacterSummary') },
            retentionDays: { type: 'integer' },
          },
        }),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'clearArchive',
      summary: 'Move the archive to trash',
      description:
        'Moves every archived sheet to the trash for 14 days instead of deleting it; history is kept. The trash is cleared separately.',
      responses: {
        200: jsonResponse('Archive moved to trash.', ref('SimpleSuccess')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/characters/trash': {
    get: {
      tags: ['Characters'],
      operationId: 'listTrash',
      summary: 'List deleted sheets',
      responses: {
        200: jsonResponse('Trash summaries.', {
          type: 'object',
          required: ['success', 'trash', 'retentionDays'],
          properties: {
            success: { type: 'boolean' },
            trash: { type: 'array', items: ref('CharacterSummary') },
            retentionDays: { type: 'integer' },
          },
        }),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'purgeTrash',
      summary: 'Purge the trash permanently',
      description:
        'Deletes every trashed sheet, its metadata and its history, without waiting for the retention period.',
      responses: {
        200: jsonResponse('Trash purged.', ref('SimpleSuccess')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/characters/trash/{id}': {
    delete: {
      tags: ['Characters'],
      operationId: 'purgeTrashEntry',
      summary: 'Purge one trashed sheet',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Trash entry purged.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/characters/{id}/parties': {
    get: {
      tags: ['Characters'],
      operationId: 'getCharacterParties',
      summary: 'Parties the sheet is linked to',
      description:
        'Owner-only list of parties where this sheet has a grant: name, edition, role, archivedAt and the multi-table counts. The GM of a party never receives this list, and no uid is returned.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse(
          'Parties linked to the sheet.',
          ref('CharacterPartiesView'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/characters/{id}/share': {
    get: {
      tags: ['Characters'],
      operationId: 'getCharacterShare',
      summary: 'Current read-only link for a sheet',
      description:
        'Returns link metadata without the token: the token is stored only as a hash and is shown once by POST. A missing or expired link answers `200 { active: false }`.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Link status.', ref('ShareStatus')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    post: {
      tags: ['Characters'],
      operationId: 'createCharacterShare',
      summary: 'Create or rotate a read-only link',
      description:
        'Creates one active link per sheet and revokes the previous one. The token is returned exactly once; only its SHA-256 is stored. The link grants read-only access to the sheet without a session.',
      parameters: [paramRef('CharacterId')],
      requestBody: jsonBody(ref('ShareCreateRequest')),
      responses: {
        201: jsonResponse('Link created; copy it now.', ref('ShareCreated')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('Request body exceeds 1 MiB.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    patch: {
      tags: ['Characters'],
      operationId: 'updateCharacterShare',
      summary: 'Update an active read-only link without rotating it',
      description:
        'Changes the content permissions and/or the history flag of the active link. The token and expiry stay the same, so a URL already sent to a guest keeps working. Returns `404 reason: share_not_found` when there is no active link.',
      parameters: [paramRef('CharacterId')],
      requestBody: jsonBody(ref('ShareUpdateRequest')),
      responses: {
        200: jsonResponse('Link settings updated.', ref('ShareStatus')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('Request body exceeds 1 MiB.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'deleteCharacterShare',
      summary: 'Revoke the read-only link',
      description:
        'Idempotent: succeeds even when the link is already gone or the sheet was deleted.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('Link revoked.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/characters/{id}/history': {
    get: {
      tags: ['Characters'],
      operationId: 'getCharacterHistory',
      summary: 'Read the character change history',
      description:
        'Owner-only. Returns sessions grouped by a 30-minute gap, newest first, with a `before` cursor for the next page. The response is capped at 50 sessions and about 2000 changes.',
      parameters: [
        paramRef('CharacterId'),
        {
          name: 'limit',
          in: 'query',
          required: false,
          description: 'Sessions per page, 1…100.',
          schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        },
        {
          name: 'before',
          in: 'query',
          required: false,
          description:
            'ISO timestamp of the oldest session on the previous page.',
          schema: { type: 'string', format: 'date-time' },
        },
      ],
      responses: {
        200: jsonResponse('History page.', ref('HistoryPage')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    delete: {
      tags: ['Characters'],
      operationId: 'deleteCharacterHistory',
      summary: 'Clear the character change history',
      description:
        'Owner-only and irreversible: removes the JSONL log, not the sheet. Idempotent when the log is already gone.',
      parameters: [paramRef('CharacterId')],
      responses: {
        200: jsonResponse('History cleared.', ref('HistoryClearResult')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
};

export const charactersSchemas = {
  SharePermissions: {
    type: 'object',
    description:
      'Optional sheet sections the guest may see. The base sheet is always visible. On creation missing keys default to `true`; on PATCH omitted keys keep their current values. Unknown keys and non-boolean values are rejected with `400 reason: invalid_permissions`.',
    properties: {
      notes: {
        type: 'boolean',
        description: 'The Notes dialog and every extra note tab.',
      },
      sheetNotes: {
        type: 'boolean',
        description:
          'Inline notes on items, resources, stats and other sheet entries.',
      },
      backstory: {
        type: 'boolean',
        description: 'The backstory text and its view control.',
      },
      quests: {
        type: 'boolean',
        description: 'The read-only quest journal.',
      },
    },
    additionalProperties: false,
  },
  ShareCreateRequest: {
    type: 'object',
    properties: {
      expiresInDays: {
        type: ['integer', 'null'],
        enum: [7, 30, 90, null],
        default: 30,
        description:
          'Lifetime in days, or `null` for a link that lives until revoked. Unsupported values are rejected with `400 reason: invalid_expiry`.',
      },
      includeHistory: {
        type: 'boolean',
        default: false,
        description:
          'Show the read-only change history to the guest. The API copies no owner identifiers; unsupported values are rejected with `400 reason: invalid_include_history`.',
      },
      permissions: { $ref: '#/components/schemas/SharePermissions' },
    },
    additionalProperties: false,
  },
  ShareUpdateRequest: {
    type: 'object',
    description:
      'Partial update of an active link. The token and expiry stay the same. Omitted permission keys keep their current values; at least one field is required.',
    properties: {
      includeHistory: { type: 'boolean' },
      permissions: { $ref: '#/components/schemas/SharePermissions' },
    },
    additionalProperties: false,
  },
  ShareStatus: {
    type: 'object',
    required: ['success', 'active'],
    properties: {
      success: { type: 'boolean' },
      active: {
        type: 'boolean',
        description:
          'Whether an unexpired link exists. The token itself is never returned here — only the POST response shows it once.',
      },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: {
        type: ['string', 'null'],
        format: 'date-time',
        description: '`null` means the link lives until revoked.',
      },
      includeHistory: {
        type: 'boolean',
        description:
          'Whether the shared page shows the read-only change history. Off by default.',
      },
      permissions: { $ref: '#/components/schemas/SharePermissions' },
    },
    additionalProperties: false,
  },
  ShareCreated: {
    type: 'object',
    required: ['success', 'token', 'path', 'createdAt', 'expiresAt'],
    properties: {
      success: { type: 'boolean' },
      token: {
        type: 'string',
        pattern: '^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$',
        description:
          'Bearer token for `/share/<token>`. Shown only once; only its SHA-256 is stored.',
      },
      path: {
        type: 'string',
        description: 'Relative share URL, e.g. `/share/<token>`.',
      },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
      includeHistory: { type: 'boolean' },
      permissions: { $ref: '#/components/schemas/SharePermissions' },
    },
    additionalProperties: false,
  },
  HistoryChange: {
    type: 'object',
    required: ['kind', 'path'],
    properties: {
      kind: {
        type: 'string',
        enum: [
          'changed',
          'added',
          'removed',
          'array-add',
          'array-remove',
          'bulk',
        ],
      },
      path: {
        type: 'string',
        description:
          'Field path (`stats.strength`) or collection path for a keyed item.',
      },
      key: { type: 'string' },
      label: { type: 'string' },
      field: { type: 'string' },
      before: { type: 'object', additionalProperties: true },
      after: { type: 'object', additionalProperties: true },
      values: { type: 'array', items: { type: 'object' } },
      beforeCount: { type: 'integer' },
      afterCount: { type: 'integer' },
      count: { type: 'integer' },
    },
    additionalProperties: true,
  },
  HistorySession: {
    type: 'object',
    required: [
      'id',
      'startedAt',
      'endedAt',
      'revisionCount',
      'changes',
      'markers',
      'truncated',
    ],
    properties: {
      id: { type: 'string' },
      startedAt: { type: 'string', format: 'date-time' },
      endedAt: { type: 'string', format: 'date-time' },
      revisionCount: { type: 'integer' },
      changes: {
        type: 'array',
        items: ref('HistoryChange'),
      },
      markers: {
        type: 'array',
        items: {
          type: 'object',
          required: ['source', 'at'],
          properties: {
            source: { type: 'string', enum: ['create', 'migration'] },
            at: { type: 'string', format: 'date-time' },
          },
          additionalProperties: false,
        },
      },
      truncated: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  HistoryPage: {
    type: 'object',
    required: [
      'sessions',
      'nextCursor',
      'totalSessions',
      'totalRevisions',
      'storage',
    ],
    properties: {
      sessions: {
        type: 'array',
        items: ref('HistorySession'),
      },
      nextCursor: { type: ['string', 'null'] },
      totalSessions: { type: 'integer' },
      totalRevisions: { type: 'integer' },
      storage: {
        type: 'object',
        required: ['bytes', 'truncated', 'oldestAt'],
        properties: {
          bytes: { type: 'integer' },
          truncated: { type: 'boolean' },
          oldestAt: { type: ['string', 'null'], format: 'date-time' },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  HistoryClearResult: {
    type: 'object',
    required: ['success', 'deleted'],
    properties: {
      success: { type: 'boolean' },
      deleted: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  CharacterSummary: {
    type: 'object',
    required: ['id', 'name', 'systemId', 'updatedAt'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      systemId: {
        type: 'string',
        enum: SYSTEM_IDS,
        nullable: true,
        description:
          'Machine edition id, or null when the plugin is not installed or `systemId` is missing.',
      },
      updatedAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
        description: 'File mtime; null if it could not be read.',
      },
      archivedAt: {
        type: 'string',
        format: 'date-time',
        description: 'Archive timestamp; present in the archive list.',
      },
      deletedAt: {
        type: 'string',
        format: 'date-time',
        description: 'Trash deletion timestamp; present in the trash list.',
      },
      expiresAt: {
        type: 'string',
        format: 'date-time',
        description: 'Trash retention deadline; present in the trash list.',
      },
      cardSummary: {
        type: 'object',
        nullable: true,
        description:
          'Localized card subtitle built by the plugin `CardSummary` slot; present in `GET /api/characters?view=summary` and in the archive/trash lists of `GET /api/characters/archive` so the card matches the dashboard without loading the full sheet.',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          badgeVariant: {
            type: 'string',
            enum: ['default', 'secondary', 'outline', 'destructive'],
          },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  CharacterPartyLink: {
    type: 'object',
    required: [
      'id',
      'name',
      'description',
      'systemId',
      'role',
      'archivedAt',
      'active',
      'mode',
      'kind',
    ],
    properties: {
      id: { type: 'string', description: 'Party id (p_ + Crockford base32).' },
      name: { type: 'string' },
      description: { type: 'string' },
      systemId: { type: 'string', enum: SYSTEM_IDS },
      role: { type: 'string', enum: ['gm', 'player'] },
      archivedAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
        description: 'Set while the party is archived; null means active.',
      },
      active: {
        type: 'boolean',
        description:
          'Internal marker: the server keeps one active PC grant per member (the roster and the access dialog do not show it).',
      },
      mode: { type: 'string', enum: ['sheet', 'summary'] },
      kind: { type: 'string', enum: ['pc', 'npc'] },
    },
    additionalProperties: false,
  },
  CharacterPartiesView: {
    type: 'object',
    required: ['success', 'parties', 'activeCount', 'limit'],
    properties: {
      success: { type: 'boolean' },
      parties: {
        type: 'array',
        items: ref('CharacterPartyLink'),
      },
      activeCount: {
        type: 'integer',
        description:
          'How many of these parties mark the grant as active (an internal marker, not shown in the UI).',
      },
      limit: {
        type: 'integer',
        description:
          'Maximum tables one sheet can be attached to (multi-table warning).',
      },
    },
    additionalProperties: false,
  },
  CharacterOrderInput: {
    type: 'object',
    required: ['order'],
    additionalProperties: false,
    properties: {
      order: {
        type: 'array',
        maxItems: 500,
        items: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        description:
          'Sheet ids in display order. Unknown ids are ignored; omitted sheets go last.',
      },
    },
  },
  CharacterOrderResponse: {
    type: 'object',
    required: ['success', 'order'],
    additionalProperties: false,
    properties: {
      success: { type: 'boolean', enum: [true] },
      order: {
        type: 'array',
        items: { type: 'string' },
        description: 'Normalized order actually stored in the profile.',
      },
    },
  },
  Character: {
    description:
      'A character sheet. Fields depend on the game/edition: the schema is ' +
      '`Sheet_<systemId>` (zod schema of the plugin, converted to JSON Schema), ' +
      'and `schemaVersion` belongs to that plugin. Server-owned `id`/`userId`/' +
      '`rev` are allowed in addition because plugin schemas are loose objects. ' +
      '`rev` is the content counter: 0 for a file without it, +1 for every ' +
      'accepted write; clients never send it.',
    properties: {
      rev: {
        type: 'integer',
        minimum: 0,
        description:
          'Server-owned content revision. Not exported and not accepted from request bodies.',
      },
    },
    anyOf: sheetSchemas.map((entry) => ref(entry.outputRef)),
  },
  CharacterInput: {
    type: 'object',
    description:
      'Validated against the edition schema (`module.schema`). Server-owned fields (`id`, `userId`, `systemId`) and fields outside the schema are ignored, missing fields are filled from the edition defaults, so only `systemId` and `name` are effectively required; a payload that does not match the schema is rejected with `400` and a list of `issues`. Per-edition field sets: `SheetInput_<systemId>`. Maximum body size: 1 MiB (`413`).',
    properties: {
      systemId: {
        type: 'string',
        enum: SYSTEM_IDS,
        description: 'Machine game/edition id; discriminant of the sheet.',
      },
      name: { type: 'string', minLength: 1 },
    },
    additionalProperties: true,
  },
};
