import {
  errorResponse,
  etagJsonResponse,
  jsonBody,
  jsonResponse,
  notModifiedResponse,
  paramRef,
  ref,
} from './helpers';

/** Домен tables: paths; собран из монолита без изменения контракта. */
export const tablesPaths = {
  '/api/parties': {
    get: {
      tags: ['Parties'],
      operationId: 'listParties',
      summary: 'My parties',
      description:
        'Parties where the caller is a member. Active parties by default; `?archived=1` returns archived (read-only) parties. `PartyView` carries the caller role and counts, never uid. The response carries a strong `ETag` and `Cache-Control: private, no-cache`; unchanged party records and journals answer `304` before cards are assembled.',
      parameters: [
        {
          name: 'archived',
          in: 'query',
          required: false,
          description:
            'Set to `1` to list archived parties instead of active ones.',
          schema: { type: 'string', enum: ['1'] },
        },
      ],
      responses: {
        200: etagJsonResponse(
          'Parties of the caller.',
          ref('PartyListResponse'),
        ),
        304: notModifiedResponse,
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createParty',
      summary: 'Create a party',
      description:
        'Creates a party for the current user and returns a fresh invite code once. The game edition is checked against module access (disabled/hidden editions are refused) and cannot be changed later. Limits: 20 owned parties and 50 memberships per user.',
      requestBody: jsonBody(ref('PartyCreateRequest')),
      responses: {
        201: jsonResponse(
          'Party created; invite code shown once.',
          ref('PartyCreateResponse'),
        ),
        400: errorResponse(
          'Invalid name/description/settings (`invalid_name`, `invalid_description`, `invalid_settings`) or unknown system (`unknown_system`).',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'The edition is not available to the role (`module_forbidden`) or disabled (`module_disabled`).',
        ),
        409: errorResponse(
          'Party or membership limit reached (`quota_exceeded`, `limit: parties | memberships`).',
        ),
        413: errorResponse('The request body is over 8 MiB.'),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
  '/api/parties/archive': {
    delete: {
      tags: ['Parties'],
      operationId: 'clearPartyArchive',
      summary: 'Move the owner archive to trash',
      description:
        'Moves every archived party owned by the caller to the 14-day trash. Active parties, foreign parties and archived parties where the caller is only a player stay in place. The trash is cleared separately.',
      responses: {
        200: jsonResponse('Archive moved to trash.', ref('SimpleSuccess')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/parties/{id}': {
    get: {
      tags: ['Parties'],
      operationId: 'getParty',
      summary: 'Party card, roster and grants',
      description:
        'Members only (no membership answers `404`, not `403`). The GM receives every member and grant; a player receives the roster only when `playersSeeRoster` is on and only their own grants. The response carries a strong `ETag` and `Cache-Control: private, no-cache`; when the party record, visible profiles and journal did not change, a matching `If-None-Match` answers `304` without assembling the card.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: etagJsonResponse('Party detail.', ref('PartyDetailView')),
        304: notModifiedResponse,
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    patch: {
      tags: ['Parties'],
      operationId: 'updateParty',
      summary: 'Edit party name, description or settings',
      description:
        'GM only; an archived party is read-only. `systemId` is immutable: sending another edition answers `400 system_immutable`. Grants are changed by their own endpoint, so `grantsRev` does not move here.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartyPatchRequest')),
      responses: {
        200: jsonResponse('Party updated.', ref('PartyResponse')),
        400: errorResponse(
          'Invalid field (`invalid_name`, `invalid_description`, `invalid_settings`, `invalid_payload`) or an attempt to change the edition (`system_immutable`).',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can edit (`gm_required`); archived parties are read-only (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deleteParty',
      summary: 'Move a party to the trash',
      description:
        'Owner only. The whole `data/parties/<id>` directory moves to `.trash/parties/<id>-<timestamp>` with metadata for 14 days; members lose access immediately. The owner restores it with `POST /api/parties/trash/{id}/restore` until the entry expires.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse(
          'Party moved to the trash.',
          ref('PartyDeleteResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Only the owner can delete (`gm_required`).'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/trash': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyTrash',
      summary: "List the owner's trashed parties",
      description:
        "Returns only the caller's own deleted parties (`ownerUid` in the trash metadata) that have not expired. Each entry carries `deletedAt`/`expiresAt` plus `systemId`, `memberCount` and `grantCount` read from the trashed `party.json`, so the Trash tab can reuse the full `PartyCard`. The retention window is 14 days; expired entries are removed by the lazy trash cleanup.",
      responses: {
        200: jsonResponse('Trashed parties.', ref('PartyTrashListResponse')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'purgePartyTrash',
      summary: "Purge the owner's party trash permanently",
      description:
        'Deletes every trashed party owned by the caller, its directory and its metadata, without waiting for the retention period. Foreign trash entries stay untouched.',
      responses: {
        200: jsonResponse('Party trash purged.', ref('SimpleSuccess')),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/api/parties/trash/{id}': {
    delete: {
      tags: ['Parties'],
      operationId: 'purgePartyTrashEntry',
      summary: 'Purge one trashed party permanently',
      description:
        "Deletes the caller's trashed party entry immediately. A foreign, expired or already removed id answers 404.",
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Party trash entry purged.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/trash/{id}/restore': {
    post: {
      tags: ['Parties'],
      operationId: 'restorePartyFromTrash',
      summary: 'Restore a party from the trash',
      description:
        'Owner only. Moves `.trash/parties/<id>-<timestamp>` back to `data/parties/<id>`, removes the trash metadata and makes the party available to its members again. `409 party_exists` if an active party with this id already exists; expired or foreign entries answer `404`.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse(
          'Party restored from the trash.',
          ref('PartyTrashRestoreResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          'An active party with this id already exists (`party_exists`).',
        ),
      },
    },
  },
  '/api/parties/{id}/archive': {
    post: {
      tags: ['Parties'],
      operationId: 'archiveParty',
      summary: 'Archive a party',
      description:
        'Owner only. Sets `archivedAt` and the server-only `archivedBy` on the record; the directory stays in `data/parties`, members keep read access, and writes answer `403 party_archived` until it is restored. Already archived answers `409 party_already_archived`. Archiving is not deleting: `DELETE /api/parties/{id}` moves the party to the 14-day trash.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Party archived.', ref('PartyResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the owner-GM can archive the party (`gm_required`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          'The party is already archived (`party_already_archived`).',
        ),
      },
    },
  },
  '/api/parties/{id}/restore': {
    post: {
      tags: ['Parties'],
      operationId: 'restoreParty',
      summary: 'Restore a party from the archive',
      description:
        'Owner only. Clears `archivedAt` and the server-only `archivedBy`; grants, notes and invites stay intact and become writable again. The restore bumps `rev` like any write. Not the trash restore: a deleted party directory is restored by its owner with `POST /api/parties/trash/{id}/restore` while the entry is live.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Party restored.', ref('PartyResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the owner-GM can restore the party (`gm_required`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('The party is not archived (`party_not_archived`).'),
      },
    },
  },
  '/api/parties/{id}/invite': {
    post: {
      tags: ['Parties'],
      operationId: 'issuePartyInvite',
      summary: 'Issue or rotate the invite code',
      description:
        'GM only. The previous code dies immediately; the new one is shown once and survives only as an HMAC. Optional body controls the lifetime (days) and the number of joins (maxUses); empty body uses 7 days and 50 uses.',
      parameters: [paramRef('PartyId')],
      requestBody: {
        required: false,
        content: {
          'application/json': { schema: ref('PartyInviteRequest') },
        },
      },
      responses: {
        200: jsonResponse('New invite code.', ref('PartyInviteResponse')),
        400: errorResponse(
          '`invalid_lifetime` or `invalid_max_uses` outside the allowed range.',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can invite (`gm_required`); archived parties cannot be invited to (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
    get: {
      tags: ['Parties'],
      operationId: 'getPartyInvite',
      summary: 'Invite status and the active code',
      description:
        'GM only. Returns `active: false` when there is no code or it expired/was exhausted. The common code is derived from the party id and the issue moment, so an active code comes back as `{displayable: true, code}` only while the stored hash matches that derivation. If it does not match (for example after an instance secret change, or for an old non-derived code), the answer is `displayable: false` without `code`; such a code is not accepted at join and rotating is the only way to get a working one.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Invite status.', ref('PartyInviteStatus')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can read the invite status (`gm_required`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'revokePartyInvite',
      summary: 'Revoke the invite code',
      description:
        'GM only; idempotent. Existing members keep access; new joins are refused until a code is issued again. An archived party is read-only, so its invite cannot be revoked (`403 party_archived`); the status stays readable and never returns the code.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Invite revoked (or already absent).', {
          type: 'object',
          required: ['success', 'revoked'],
          properties: {
            success: { type: 'boolean' },
            revoked: { type: 'boolean' },
          },
          additionalProperties: false,
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can revoke the invite (`gm_required`); archived parties are read-only (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/invites': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyNamedInvites',
      summary: 'List named invites',
      description:
        'GM only. Returns the named invites with `status: pending|accepted|expired|revoked`, `uses`, `maxUses` and timestamps; the code and its hash are never returned.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Named invites.', ref('PartyNamedInviteList')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Only the GM can read them (`gm_required`).'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createPartyNamedInvite',
      summary: 'Create a named invite',
      description:
        'GM only. A one-time code for a specific player: `label` 1–40 characters, optional `days` (1–30, default 7) and `maxUses` (1–50, default 1). The code is returned once; only its HMAC is stored. At most 20 active named invites per party (`409 invite_limit`). Archived parties are read-only.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartyNamedInviteRequest')),
      responses: {
        201: jsonResponse(
          'Named invite created.',
          ref('PartyNamedInviteCreated'),
        ),
        400: errorResponse(
          '`invalid_label`, `invalid_lifetime` or `invalid_max_uses`.',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can invite (`gm_required`); archived parties cannot be invited to (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`invite_limit`: too many active named invites.'),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
  '/api/parties/{id}/invites/{inviteId}': {
    delete: {
      tags: ['Parties'],
      operationId: 'revokePartyNamedInvite',
      summary: 'Revoke a named invite',
      description:
        'GM only; idempotent. The code stops joining; already joined members keep access. An archived party is read-only (`403 party_archived`).',
      parameters: [paramRef('PartyId'), paramRef('PartyInviteId')],
      responses: {
        200: jsonResponse('Named invite revoked (or already absent).', {
          type: 'object',
          required: ['success', 'revoked'],
          properties: {
            success: { type: 'boolean' },
            revoked: { type: 'boolean' },
          },
          additionalProperties: false,
        }),
        400: errorResponse('`invalid_id`: the invite id has the wrong shape.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Only the GM can revoke it (`gm_required`); archived party (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/leave': {
    post: {
      tags: ['Parties'],
      operationId: 'leaveParty',
      summary: 'Leave a party',
      description:
        "A player leaves the table: the membership and that member's grants are removed; the sheets stay with their owner. Works on an archived table — read-only covers the content, not the membership. The owner-GM cannot leave (`403 owner_cannot_leave`).",
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Left the party.', {
          type: 'object',
          required: ['success'],
          properties: { success: { type: 'boolean' } },
          additionalProperties: false,
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`owner_cannot_leave`: the GM owns the table.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/members/{memberId}': {
    delete: {
      tags: ['Parties'],
      operationId: 'removePartyMember',
      summary: 'Remove a member',
      description:
        'Owner-GM only: remove a player with the same effect as leaving. The GM cannot be removed (`403 cannot_remove_gm`); a non-member or a foreign member answers `404`. Works on an archived table.',
      parameters: [paramRef('PartyId'), paramRef('PartyMemberId')],
      responses: {
        200: jsonResponse('Member removed.', {
          type: 'object',
          required: ['success'],
          properties: { success: { type: 'boolean' } },
          additionalProperties: false,
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `cannot_remove_gm`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/grants': {
    put: {
      tags: ['Parties'],
      operationId: 'replacePartyGrants',
      summary: 'Replace my grants',
      description:
        'A player replaces their own PC grants with a full list. `If-Match: <grantsRev>` is required (`428` without it); a mismatch answers `409 grants_conflict` with the current revision and writes nothing. Each sheet must belong to the caller and match the party edition; a sheet can be attached to at most 10 tables (`409 grant_limit`).',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartyGrantsRequest')),
      responses: {
        200: jsonResponse('Grants replaced.', ref('PartyGrantsResponse')),
        400: errorResponse(
          'Invalid grants (`invalid_payload`), another edition (`system_mismatch`) or bad If-Match (`invalid_if_match`).',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Not the sheet owner (`not_character_owner`), the GM cannot use this endpoint (`gm_grants_forbidden`), archived party (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          '`grants_conflict`, `grant_exists`, `grant_limit` or `too_many_grants`.',
        ),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse(
          '`if_match_required`: replacing grants needs the current `grantsRev`.',
        ),
      },
    },
  },
  '/api/parties/{id}/npcs': {
    put: {
      tags: ['Parties'],
      operationId: 'replacePartyNpcs',
      summary: 'Replace the GM NPC sheets',
      description:
        'The owner-GM replaces their own NPC sheets with a full list. `If-Match: <grantsRev>` is required (`428` without it); a mismatch answers `409 grants_conflict` with the current revision and writes nothing. Each sheet must belong to the GM and match the party edition; `visibleToPlayers` controls whether players see the NPC. Player grants are not touched.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartyNpcsRequest')),
      responses: {
        200: jsonResponse('NPC grants replaced.', ref('PartyGrantsResponse')),
        400: errorResponse(
          'Invalid NPCs (`invalid_payload`), another edition (`system_mismatch`) or bad If-Match (`invalid_if_match`).',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse(
          'Not the sheet owner (`not_character_owner`), not the owner-GM (`gm_required`), archived party (`party_archived`).',
        ),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse(
          '`grants_conflict`, `grant_exists` or `too_many_grants`.',
        ),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse(
          '`if_match_required`: replacing NPCs needs the current `grantsRev`.',
        ),
      },
    },
  },
  '/api/parties/{id}/characters': {
    get: {
      tags: ['Parties'],
      operationId: 'getPartyRoster',
      summary: 'Party roster (cards only)',
      description:
        'Members only. Returns member views and character cards without full sheets. The GM sees every grant; a player sees only their own grants plus NPCs with `visibleToPlayers`, and the member list only while `playersSeeRoster` is on. `available: false` marks a deleted/archived sheet or a blocked owner. The response carries a strong `ETag` and `Cache-Control: private, no-cache`; unchanged party, profile and sheet inputs answer `304` before summaries are built, while the viewer/role is checked on every request.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: etagJsonResponse('Roster.', ref('PartyRosterResponse')),
        304: notModifiedResponse,
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/characters/{memberId}/{characterId}': {
    get: {
      tags: ['Parties'],
      operationId: 'getPartyCharacter',
      summary: 'Read a sheet through a grant',
      description:
        'Read-only: the grant decides access (`canReadCharacter`), `mode: summary` answers `403 summary_only`, a blocked owner answers `403 owner_unavailable`. A player opens only their own sheet: any other grant (another player’s PC or a players-visible NPC) answers `403 summary_only` for the full sheet and stays a card in the roster; the GM reads grantees’ sheets by grant. The response is sanitized by the grant permissions: `userId`, `__*` and closed sections never leave the server.',
      parameters: [
        paramRef('PartyId'),
        paramRef('PartyMemberId'),
        paramRef('PartyCharacterId'),
      ],
      responses: {
        200: jsonResponse('Sanitized sheet.', ref('PartyCharacterResponse')),
        400: errorResponse(
          'Invalid party, member or character id (`invalid_id`).',
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`summary_only` or `owner_unavailable`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/notes': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyNotes',
      summary: 'GM notes',
      description:
        'GM only. Notes live in their own `notes.json`; a player never receives them, not even an empty list (`403 gm_required`). The response carries a strong `ETag` and `Cache-Control: private, no-cache`; an unchanged file answers `304` before the list is read, but the GM check still runs first.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: etagJsonResponse('GM notes.', ref('PartyNoteListResponse')),
        304: notModifiedResponse,
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('Only the GM can read notes (`gm_required`).'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createPartyNote',
      summary: 'Create a GM note',
      description:
        'GM only; archived parties are read-only. Limits: 100 documents per file, 50 000 characters per body, 2 MiB per file (count and bytes are checked together).',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartyNoteCreateRequest')),
      responses: {
        201: jsonResponse('Note created.', ref('PartyNoteResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`quota_exceeded` (`limit: documents | bytes`).'),
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
  '/api/parties/{id}/notes/{docId}': {
    put: {
      tags: ['Parties'],
      operationId: 'updatePartyNote',
      summary: 'Update a GM note',
      description:
        'GM only. Requires `If-Match: <doc.rev>`; a mismatch answers `409 rev_mismatch` with the current revision. Omitted fields keep their values.',
      parameters: [paramRef('PartyId'), paramRef('PartyNoteId')],
      requestBody: jsonBody(ref('PartyNoteCreateRequest')),
      responses: {
        200: jsonResponse('Note updated.', ref('PartyNoteResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`rev_mismatch` or `quota_exceeded`.'),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse('`if_match_required`.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartyNote',
      summary: 'Delete a GM note',
      description: 'GM only; idempotent delete of one note.',
      parameters: [paramRef('PartyId'), paramRef('PartyNoteId')],
      responses: {
        200: jsonResponse('Note deleted.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/shared': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyShared',
      summary: 'Shared notes and handouts',
      description:
        'Members only. The GM sees every shared document; a player sees documents where `visibility` is `all` or lists their `memberId`. Filtering happens before the response is built. When `settings.playersSeeHandouts` is off, a player gets `403 handouts_disabled`. The response carries a strong `ETag` and `Cache-Control: private, no-cache`; the viewer role/member and the file are part of the validator, so different viewers never share a body and an unchanged access scope answers `304`.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: etagJsonResponse(
          'Visible documents.',
          ref('PartyNoteListResponse'),
        ),
        304: notModifiedResponse,
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createPartyShared',
      summary: 'Create a shared note or handout',
      description:
        'GM only. `visibility` is `all` or a non-empty list of member ids that belong to the party; the same document/byte limits as notes apply.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartySharedCreateRequest')),
      responses: {
        201: jsonResponse('Document created.', ref('PartyNoteResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`quota_exceeded` (`limit: documents | bytes`).'),
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
  '/api/parties/{id}/shared/{docId}': {
    put: {
      tags: ['Parties'],
      operationId: 'updatePartyShared',
      summary: 'Update a shared document',
      description:
        'GM only. Requires `If-Match: <doc.rev>`; `visibility` can change without rotating ids, so an already shared document keeps its address.',
      parameters: [paramRef('PartyId'), paramRef('PartyDocId')],
      requestBody: jsonBody(ref('PartySharedCreateRequest')),
      responses: {
        200: jsonResponse('Document updated.', ref('PartyNoteResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`rev_mismatch` or `quota_exceeded`.'),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse('`if_match_required`.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartyShared',
      summary: 'Delete a shared document',
      description: 'GM only; idempotent delete of one document.',
      parameters: [paramRef('PartyId'), paramRef('PartyDocId')],
      responses: {
        200: jsonResponse('Document deleted.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/journal': {
    get: {
      tags: ['Parties'],
      operationId: 'listPartyJournal',
      summary: 'Journal sessions',
      description:
        'Members only. The GM receives `gmNotes`; a player receives the same session without that key. `attendance` holds member ids, never uids. When `settings.playersSeeJournal` is off, a player gets `403 journal_disabled`. The response carries a strong `ETag` and `Cache-Control: private, no-cache`; role, the table setting and the journal file are part of the validator, so an unchanged response answers `304` before the list is read.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: etagJsonResponse('Sessions.', ref('PartyJournalResponse')),
        304: notModifiedResponse,
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'createPartySession',
      summary: 'Create a journal session',
      description:
        'GM only. Limits: 200 sessions, 2 MiB per file, 50 000 characters per text field; `attendance` must reference party members.',
      parameters: [paramRef('PartyId')],
      requestBody: jsonBody(ref('PartySessionCreateRequest')),
      responses: {
        201: jsonResponse('Session created.', ref('PartySessionResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`quota_exceeded` (`limit: sessions | bytes`).'),
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
  '/api/parties/{id}/journal/{sessionId}': {
    put: {
      tags: ['Parties'],
      operationId: 'updatePartySession',
      summary: 'Update a journal session',
      description:
        'GM only. Requires `If-Match: <session.rev>`; a mismatch answers `409 rev_mismatch` with the current revision. Omitted fields keep their values; `gmNotes: ""` clears the note.',
      parameters: [paramRef('PartyId'), paramRef('PartySessionId')],
      requestBody: jsonBody(ref('PartySessionCreateRequest')),
      responses: {
        200: jsonResponse('Session updated.', ref('PartySessionResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        409: errorResponse('`rev_mismatch` or `quota_exceeded`.'),
        413: errorResponse('The request body is over 8 MiB.'),
        428: errorResponse('`if_match_required`.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'deletePartySession',
      summary: 'Delete a journal session',
      description: 'GM only; deletes one session and leaves the rest intact.',
      parameters: [paramRef('PartyId'), paramRef('PartySessionId')],
      responses: {
        200: jsonResponse('Session deleted.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/join': {
    get: {
      tags: ['Parties'],
      operationId: 'previewPartyInvite',
      summary: 'Preview a party by invite code',
      description:
        'Non-mutating preview for the `/join/<code>` confirmation page: the code is not consumed and no membership is created. A wrong, expired or exhausted code answers the same `404 not_found`; party members and uids are never returned.',
      parameters: [
        {
          name: 'code',
          in: 'query',
          required: true,
          schema: { type: 'string' },
        },
      ],
      responses: {
        200: jsonResponse('Party preview for the confirmation page.', {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            name: { type: 'string' },
            description: { type: 'string' },
            systemId: { type: 'string' },
            alreadyMember: { type: 'boolean' },
            defaultGrant: ref('PartyDefaultGrant'),
          },
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse(
          'The code is unknown, expired or exhausted (the same answer for all three).',
        ),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'joinParty',
      summary: 'Join a party by invite code',
      description:
        'The only invite mutation: a wrong, expired or exhausted code answers the same `404 not_found`. An existing member gets an idempotent `200` and the code is not consumed again. `GET ?code=` is a read-only preview and never joins the caller.',
      requestBody: jsonBody(ref('PartyJoinRequest')),
      responses: {
        200: jsonResponse(
          'Joined (or already a member).',
          ref('PartyJoinResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse(
          'The code is unknown, expired or exhausted (the same answer for all three).',
        ),
        409: errorResponse(
          'The party is full (`party_full`) or the account joined too many parties (`quota_exceeded`).',
        ),
        413: errorResponse('The request body is over 16 KiB.'),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
};
