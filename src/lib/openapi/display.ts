import { errorResponse, jsonResponse, paramRef, ref } from './helpers';

/** Фрагмент OpenAPI-документа: display. Собран из монолита без изменения контракта. */
export const displayPaths = {
  '/api/parties/{id}/display': {
    get: {
      tags: ['Parties'],
      operationId: 'getPartyDisplayStatus',
      summary: 'Display link status',
      description:
        'GM only. Reports whether a read-only display link exists, when it was issued and when it expires, and why the screen is down when it is (`state`: `none`, `active`, `stale`, `expired`, `archived`, `blocked`). `active` is true only while the TV screen opens. The token and `path` are returned only when the current instance secret can re-derive the link (`displayable`); otherwise the link must be reissued. Readable on an archived table, where `active` is false and `state` is `archived` while the hash is kept for restore.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Display status.', ref('DisplayStatusResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    post: {
      tags: ['Parties'],
      operationId: 'issuePartyDisplay',
      summary: 'Issue or rotate the display link',
      description:
        'GM only. A new token (16 Crockford characters, 80 bits) replaces the previous hash, so the old address stops working immediately (D2, one link per table). The token is returned once. Archived parties are read-only.',
      parameters: [paramRef('PartyId')],
      requestBody: {
        required: false,
        content: {
          'application/json': { schema: ref('DisplayIssueRequest') },
        },
      },
      responses: {
        200: jsonResponse(
          'Link issued; token is shown once.',
          ref('DisplayIssueResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
    delete: {
      tags: ['Parties'],
      operationId: 'revokePartyDisplay',
      summary: 'Revoke the display link',
      description:
        'GM only. Clears the stored hash; the screen answers `404` from the next request. Repeating the call is harmless. Archived parties answer `403 party_archived`.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse('Link revoked.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/parties/{id}/display/visible': {
    get: {
      tags: ['Parties'],
      operationId: 'getMemberDisplayLink',
      summary: 'Display link for party members',
      description:
        'Any party member. Returns the shared screen path while the GM keeps the link active (not revoked, not expired, table not archived, owner not blocked). Managing the link stays GM-only.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse(
          'Member display link.',
          ref('MemberDisplayLinkResponse'),
        ),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/display/{token}': {
    get: {
      tags: ['Parties'],
      operationId: 'getDisplayPayload',
      summary: 'Read-only screen payload',
      description:
        'Public bearer endpoint for the TV screen: the `token` from the display link is the only credential. The response is an allowlist — party name/edition/last session, the active scene without hidden tokens (including its `texture`, so the TV renders the same surface texture as the GM), PC vitals from `partySummary`, visible NPC/enemy summaries only with `showHp: true` and a players-visible grant, and initiative rows of visible tokens. `ETag` is computed over the body, so polling answers `304` while nothing changed; changing `texture` changes the payload and the `ETag`. Every refusal (unknown, revoked, expired, archived, blocked owner) is the same `404`. Rate limited per IP; `no-store`, `noindex` and `no-referrer` headers.',
      parameters: [paramRef('DisplayToken')],
      responses: {
        200: jsonResponse(
          'Public display payload.',
          ref('DisplayPayloadResponse'),
        ),
        304: {
          description: 'The `If-None-Match` ETag matches; the body is empty.',
        },
        404: errorResponse(
          'Unknown, revoked, expired or archived display link (the same answer for all cases).',
        ),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
  '/api/display/{token}/events': {
    get: {
      tags: ['Parties'],
      operationId: 'streamDisplayEvents',
      summary: 'Display invalidation stream',
      description:
        'Public bearer SSE stream for the TV screen. The token from the display link is the only credential; unknown, revoked, expired, archived or blocked links answer the same `404` as the payload endpoint. The stream carries no display payload: `ready` opened the stream, `changed` asks the client to re-read `GET /api/display/{token}` with its ETag, `ping` is a heartbeat, and `gone` closes the stream after the link becomes invalid. `retry: 3000` sets the reconnect delay; the data of each event is `{}`. The stream is rate limited per IP (30/minute) and limited in concurrent connections at 4 per token, 64 per IP and 1000 per process; an over-limit open answers `429` and the client falls back to polling.',
      parameters: [paramRef('DisplayToken')],
      responses: {
        200: {
          description:
            'SSE stream. Frames use `retry: 3000` and `event: ready|changed|ping|gone` with `data: {}`.',
          content: {
            'text/event-stream': {
              schema: {
                type: 'string',
                description:
                  'Server-sent events; the stream never carries sheet or payload data.',
              },
            },
          },
        },
        404: errorResponse(
          'Unknown, revoked, expired or archived display link (the same answer for all cases).',
        ),
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
  '/api/parties/{id}/display-view': {
    get: {
      tags: ['Parties'],
      operationId: 'getPartyDisplayView',
      summary: 'GM TV-view override',
      description:
        'GM only. Returns the current in-memory TV-view override for the running session (`flat`, `skew`, `diorama`, or `null` when the TV decides). It is not stored in table data and is cleared by the GM, a restart or its TTL.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: jsonResponse(
          'Current TV-view override.',
          ref('DisplayViewOverrideResponse'),
        ),
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
    put: {
      tags: ['Parties'],
      operationId: 'setPartyDisplayView',
      summary: 'Push or clear the TV view for the run session',
      description:
        'GM only. Pushes `flat`, `skew` or `diorama` to the TV; `null` returns control to the TV (`As on TV`). The TV receives the value in the display payload (`view`) on its next poll; the value is in-memory only, belongs to the run session and is never written to `party.json`, scenes or portable tables. Archived parties are read-only.',
      parameters: [paramRef('PartyId')],
      requestBody: {
        required: true,
        content: {
          'application/json': { schema: ref('DisplayViewOverrideRequest') },
        },
      },
      responses: {
        200: jsonResponse(
          'Override updated; `view: null` means the TV decides.',
          ref('DisplayViewOverrideResponse'),
        ),
        400: errorResponse('`invalid_id` or `invalid_payload`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: errorResponse('`gm_required` or `party_archived`.'),
        404: { $ref: '#/components/responses/NotFound' },
        413: errorResponse('The request body is over 8 MiB.'),
      },
    },
  },
};

export const displaySchemas = {
  DisplayStatusView: {
    type: 'object',
    required: ['active', 'state'],
    properties: {
      active: {
        type: 'boolean',
        description:
          'The screen opens with the current link; true only for `active` and `stale`.',
      },
      state: {
        type: 'string',
        enum: ['none', 'active', 'stale', 'expired', 'archived', 'blocked'],
        description:
          'Why the screen is available or not: `none` — no link, `active` — the screen opens, `stale` — the old link still resolves by hash but the instance secret changed so the address cannot be re-derived, `expired` — the lifetime is over, `archived` — the table is archived (the hash is kept for restore), `blocked` — the owner is blocked.',
      },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: {
        oneOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }],
      },
      displayable: {
        type: 'boolean',
        description:
          'The current instance secret can reproduce the link from `createdAt`; false means the secret changed and the link must be reissued.',
      },
      token: {
        type: 'string',
        description:
          'The derived 19-character grouped display token; present only when `displayable`.',
      },
      path: {
        type: 'string',
        description: '`/display/<token>` on this instance.',
      },
    },
    additionalProperties: false,
  },
  DisplayStatusResponse: {
    type: 'object',
    required: ['success', 'display'],
    properties: {
      success: { type: 'boolean' },
      display: ref('DisplayStatusView'),
    },
    additionalProperties: false,
  },
  DisplayIssueRequest: {
    type: 'object',
    description:
      'Optional lifetime. `null` or an omitted `days` means "until revoked".',
    properties: {
      days: {
        oneOf: [
          { type: 'integer', minimum: 1, maximum: 365 },
          { type: 'null' },
        ],
      },
    },
    additionalProperties: false,
  },
  DisplayIssueResponse: {
    type: 'object',
    required: ['success', 'token', 'path', 'createdAt', 'expiresAt'],
    properties: {
      success: { type: 'boolean' },
      token: {
        type: 'string',
        description:
          'HMAC-derived token; only its SHA-256 is stored and the GM can re-derive it later.',
      },
      path: {
        type: 'string',
        description: 'Path on this instance: `/display/<token>`.',
      },
      createdAt: { type: 'string', format: 'date-time' },
      expiresAt: {
        oneOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }],
      },
    },
    additionalProperties: false,
  },
  DisplayVitalView: {
    type: 'object',
    required: ['id', 'labelKey', 'value'],
    properties: {
      id: { type: 'string' },
      labelKey: {
        type: 'string',
        description:
          'Edition dictionary key; the client translates it, the server does not know the language of the TV.',
      },
      value: { type: 'string' },
      isHealth: {
        type: 'boolean',
        description:
          'The plugin declared this vital as health (`partySummary.healthVitalId`); the screen draws the HP bar and ring from it. Set by the server, not by the client.',
      },
    },
    additionalProperties: false,
  },
  DisplayConditionView: {
    type: 'object',
    required: ['id', 'labelKey'],
    properties: {
      id: { type: 'string' },
      labelKey: { type: 'string' },
      value: { type: 'string' },
      title: {
        type: 'string',
        description:
          'Free-text tooltip from the plugin, e.g. the full list behind a “+N” overflow badge. Not translated by the host.',
      },
      tone: {
        type: 'string',
        enum: ['success', 'warning', 'destructive', 'info', 'secondary'],
      },
    },
    additionalProperties: false,
  },
  DisplayPartyCardView: {
    type: 'object',
    description:
      'One PC grant of the table (every sheet, not only the active one); the TV party panel lists them all.',
    required: [
      'memberId',
      'characterId',
      'memberName',
      'characterName',
      'vitals',
    ],
    properties: {
      memberId: {
        type: 'string',
        pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
      },
      characterId: {
        type: 'string',
        description:
          'The sheet this card stands for; a member with several sheets has several cards.',
      },
      memberName: { type: 'string' },
      color: {
        type: 'string',
        pattern: '^#[0-9A-F]{6}$',
        description: 'Avatar colour of the member.',
      },
      characterName: { type: 'string' },
      subtitleKey: { type: 'string' },
      subtitleValues: {
        type: 'object',
        additionalProperties: {
          oneOf: [{ type: 'string' }, { type: 'number' }],
        },
      },
      vitals: { type: 'array', items: ref('DisplayVitalView') },
      conditions: {
        type: 'array',
        maxItems: 5,
        items: ref('DisplayConditionView'),
      },
    },
    additionalProperties: false,
  },
  DisplayTokenView: {
    type: 'object',
    required: ['id', 'kind', 'label', 'x', 'y', 'size', 'showHp'],
    properties: {
      id: {
        type: 'string',
        pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$',
      },
      kind: { type: 'string', enum: ['pc', 'npc', 'enemy'] },
      memberId: {
        type: 'string',
        pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
        description:
          'PC token owner, so the screen can highlight the matching party card.',
      },
      color: {
        type: 'string',
        pattern: '^#[0-9A-F]{6}$',
        description:
          'PC token colour: same as the profile/member card; NPC/enemy colours come from the kind.',
      },
      label: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      size: { type: 'integer', enum: [1, 2, 3] },
      showHp: { type: 'boolean' },
      opacity: { type: 'number', minimum: 0.05, maximum: 1 },
      characterName: { type: 'string' },
      vitals: {
        type: 'array',
        items: ref('DisplayVitalView'),
        description:
          'Only with `showHp: true`: a linked PC token uses its owner’s grant (the same summary as the party card), an NPC/enemy needs a players-visible grant.',
      },
      conditions: {
        type: 'array',
        maxItems: 5,
        items: ref('DisplayConditionView'),
      },
    },
    additionalProperties: false,
  },
  DisplaySceneView: {
    type: 'object',
    description:
      'Public allowlist view of the active scene: hidden tokens are filtered server-side and `texture` is forwarded so the TV and the player views render the same surface texture as the GM. Portals and GM-only fields never appear here.',
    required: [
      'id',
      'name',
      'grid',
      'background',
      'texture',
      'primitives',
      'tokens',
      'rev',
    ],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
      primitives: {
        type: 'array',
        items: ref('ScenePrimitive'),
      },
      tokens: {
        type: 'array',
        items: ref('DisplayTokenView'),
        description:
          'Visible tokens only: hidden ones are filtered server-side.',
      },
      rev: { type: 'integer', minimum: 1 },
    },
    additionalProperties: false,
  },
  DisplayInitiativeView: {
    type: 'object',
    required: ['round', 'turnTokenId', 'entries'],
    properties: {
      round: { type: 'integer', minimum: 1 },
      turnTokenId: {
        oneOf: [
          { type: 'string', pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
      entries: {
        type: 'array',
        items: {
          type: 'object',
          required: ['tokenId', 'value'],
          properties: {
            tokenId: {
              type: 'string',
              pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$',
            },
            value: { type: 'integer' },
          },
          additionalProperties: false,
        },
        description:
          'Visible tokens only, highest value first; a hidden token never leaks through its initiative row.',
      },
    },
    additionalProperties: false,
  },
  DisplayPartyView: {
    type: 'object',
    required: ['name', 'systemId', 'lastSessionAt'],
    properties: {
      name: { type: 'string' },
      systemId: { type: 'string' },
      lastSessionAt: {
        oneOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
      },
    },
    additionalProperties: false,
  },
  DisplayPayload: {
    type: 'object',
    description:
      'Public read-only allowlist: no uid, email, GM notes, documents, full sheets, hidden tokens or `showHp: false` vitals.',
    required: ['party', 'scene', 'partyCards', 'initiative', 'view'],
    properties: {
      party: ref('DisplayPartyView'),
      scene: {
        oneOf: [ref('DisplaySceneView'), { type: 'null' }],
      },
      partyCards: {
        type: 'array',
        items: ref('DisplayPartyCardView'),
      },
      initiative: {
        oneOf: [ref('DisplayInitiativeView'), { type: 'null' }],
      },
      view: {
        oneOf: [ref('DisplayViewMode'), { type: 'null' }],
        description:
          'GM override pushed from the run screen; `null` lets the TV choose (local preference/default). Included in the ETag.',
      },
    },
    additionalProperties: false,
  },
  DisplayPayloadResponse: {
    type: 'object',
    required: ['success', 'display'],
    properties: {
      success: { type: 'boolean' },
      display: ref('DisplayPayload'),
    },
    additionalProperties: false,
  },
  DisplayViewMode: {
    type: 'string',
    enum: ['flat', 'skew', 'diorama'],
    description:
      'TV scene presentation: flat map, skewed flat map (no extruded walls) or isometric diorama.',
  },
  DisplayViewOverrideRequest: {
    type: 'object',
    required: ['view'],
    properties: {
      view: {
        oneOf: [ref('DisplayViewMode'), { type: 'null' }],
        description:
          '`flat`, `skew`, `diorama`, or `null` to return control to the TV.',
      },
    },
    additionalProperties: false,
  },
  DisplayViewOverrideResponse: {
    type: 'object',
    required: ['success', 'view'],
    properties: {
      success: { type: 'boolean' },
      view: {
        oneOf: [ref('DisplayViewMode'), { type: 'null' }],
      },
    },
    additionalProperties: false,
  },
};
