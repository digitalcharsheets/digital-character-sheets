import { errorResponse, paramRef } from './helpers';

/** Домен live: табличный SSE-поток и его health-счётчики. */
export const livePaths = {
  '/api/parties/{id}/events': {
    get: {
      tags: ['Parties'],
      operationId: 'streamPartyEvents',
      summary: 'Table invalidation stream',
      description:
        'Authenticated SSE invalidation stream for one table. The session cookie and membership are checked at open; a non-member gets `404`, a blocked or deleted account `401`. Frames use `retry: 3000` and `event: ready|changed|ping|gone`. `changed` carries only invalidation metadata: `{"topics":[...]}` and, where a single revision exists, `"revisions":{"<topic>":<n>}`; it never carries sheet, scene, roster, document or profile payload. Topics are `party.meta`, `party.roster`, `party.notes`, `party.handouts`, `party.journal`, `party.scenes`, `party.display` and `scene:<sceneId>`. Each connection receives only topics its viewer could read: GM notes are GM-only, handouts/journal follow the table settings, scene topics and all scene material are filtered per scene, and hidden NPC/character changes are not delivered. Membership, grants, settings and profiles are recomputed on change; loss of access, table deletion and removing the account close the stream with `gone`. One hub per table shares one change-bus listener and heartbeat; events are coalesced in a short window. Opening is rate limited per IP+user (30/minute) and active streams are limited by `DCS_LIVE_MAX_TOTAL` (1000), `DCS_LIVE_MAX_PER_IP` (64), `DCS_LIVE_MAX_PER_USER` (8) and `DCS_LIVE_MAX_PER_PARTY` (24); an over-limit open answers `429` with `Retry-After`. Archived tables remain readable; their events still stop at the archived policy.',
      parameters: [paramRef('PartyId')],
      responses: {
        200: {
          description:
            'SSE stream. `changed` data is `{"topics":[...]}` plus an optional `revisions` object; all other events carry `{}`.',
          content: {
            'text/event-stream': {
              schema: {
                type: 'string',
                description:
                  'Server-sent events with `ready`, `changed`, `ping` and `gone`; no domain payload.',
              },
            },
          },
        },
        400: errorResponse('`invalid_id`.'),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: { $ref: '#/components/responses/NotFound' },
        429: { $ref: '#/components/responses/RateLimited' },
      },
    },
  },
};

export const liveSchemas = {
  LiveHealth: {
    type: 'object',
    additionalProperties: false,
    required: ['connections', 'hubs', 'limits'],
    description:
      'Process-local live SSE diagnostics: active connection/hub counters and effective limits. No paths, users, tokens or topic names.',
    properties: {
      connections: { type: 'integer', minimum: 0 },
      hubs: { type: 'integer', minimum: 0 },
      limits: {
        type: 'object',
        additionalProperties: false,
        required: ['total', 'perIp', 'perUser', 'perParty', 'perToken'],
        properties: {
          total: { type: 'integer', minimum: 1 },
          perIp: { type: 'integer', minimum: 1 },
          perUser: { type: 'integer', minimum: 1 },
          perParty: { type: 'integer', minimum: 1 },
          perToken: { type: 'integer', minimum: 1 },
        },
      },
    },
  },
};
