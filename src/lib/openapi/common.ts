import { jsonResponse, ref, sheetSchemaComponents } from './helpers';
import { locationCanvasSize, locationGrid, locationIdPattern } from './layout';

/** Фрагмент OpenAPI-документа: common. Собран из монолита без изменения контракта. */
export const commonPaths = {
  '/api/health': {
    get: {
      tags: ['System'],
      operationId: 'health',
      summary: 'Service health',
      description:
        'Liveness/readiness probe for Docker, reverse proxies and monitoring. No authentication. Returns 200 when the data directory is writable and free space is at or above `DCS_MIN_FREE_BYTES` (default 64 MiB); returns 503 with `status: degraded` when the data directory is missing or read-only, or when free space is below the threshold (`checks.disk: "low"`). A failed `statfs` (platform or filesystem without free-space reporting) is reported as `checks.disk: "error"` with `freeBytes`/`totalBytes: null` and does not fail readiness. Does not expose paths or secrets; `Cache-Control: no-store`.',
      security: [],
      responses: {
        200: jsonResponse(
          'Healthy: the data directory is writable and free space is sufficient (or could not be measured: `checks.disk: "error"`).',
          ref('HealthResponse'),
        ),
        503: jsonResponse(
          'Degraded: the data directory is missing or not writable, or free space is below `DCS_MIN_FREE_BYTES`.',
          ref('HealthResponse'),
        ),
      },
    },
  },
  '/api/version': {
    get: {
      tags: ['System'],
      operationId: 'version',
      summary: 'Application version and build info',
      description:
        'Application name, version, commit/build date (from environment, otherwise null), a 7-character `commitShort` for UI badges, and the Node runtime version. No authentication and no dependency list.',
      security: [],
      responses: {
        200: jsonResponse('Build information.', ref('VersionResponse')),
      },
    },
  },
  '/api/games': {
    get: {
      tags: ['Games'],
      operationId: 'listGames',
      summary: 'Visible games and editions',
      description:
        'Public catalog filtered by the role from the session cookie: published for guests/user, plus test for tester, plus hidden for admin. Also returns the optional site title override.',
      security: [],
      responses: {
        200: jsonResponse('Visible games and current settings.', {
          type: 'object',
          additionalProperties: true,
        }),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
};

export const commonSchemas = {
  ...sheetSchemaComponents,
  ErrorResponse: {
    type: 'object',
    required: ['error'],
    properties: {
      success: {
        type: 'boolean',
        description: 'Always `false` when present.',
      },
      error: { type: 'string' },
      reason: {
        type: 'string',
        description:
          'Machine-readable reason, e.g. `no_account`, `invalid_password`, `blocked`, `exists`, `invalid_input`, `last_admin`, `username_taken`, `self`.',
      },
    },
    additionalProperties: true,
  },
  SiteSettings: {
    type: 'object',
    required: ['registration', 'access'],
    properties: {
      registration: {
        type: 'object',
        required: ['open'],
        properties: {
          open: {
            type: 'boolean',
            description:
              'Public registration. Off: the API answers `403 registration_closed` and the form hides the button.',
          },
        },
        additionalProperties: false,
      },
      access: {
        type: 'object',
        required: ['loginRestrictedToStaff', 'maintenance'],
        properties: {
          loginRestrictedToStaff: {
            type: 'boolean',
            description:
              'Sign-in for admins and testers only; other accounts get `403 login_restricted`.',
          },
          maintenance: {
            type: 'boolean',
            description:
              'Pages are rewritten to `/maintenance` and the API answers `503` for everyone except admins; `/login` and `/api/auth/*` stay open.',
          },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  PreConsentRequest: {
    type: 'object',
    required: ['action', 'username', 'password'],
    properties: {
      action: { type: 'string', enum: ['export', 'delete'] },
      username: { type: 'string' },
      password: { type: 'string' },
      totpCode: {
        type: 'string',
        description:
          'Required when the account has two-factor authentication enabled.',
      },
    },
    additionalProperties: false,
  },
  ExistsRequest: {
    type: 'object',
    required: ['username'],
    properties: { username: { type: 'string' } },
    additionalProperties: false,
  },
  ExistsResponse: {
    type: 'object',
    required: ['success', 'exists'],
    properties: {
      success: { type: 'boolean' },
      exists: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  SimpleSuccess: {
    type: 'object',
    required: ['success'],
    properties: { success: { type: 'boolean' } },
    additionalProperties: true,
  },
  MailCampaignRequest: {
    type: 'object',
    required: ['subjectEn', 'subjectRu', 'textEn', 'textRu'],
    properties: {
      subjectEn: { type: 'string', maxLength: 200 },
      subjectRu: { type: 'string', maxLength: 200 },
      textEn: { type: 'string', maxLength: 20000 },
      textRu: { type: 'string', maxLength: 20000 },
    },
  },
  MailClearRequest: {
    type: 'object',
    required: ['scope'],
    properties: {
      scope: {
        type: 'string',
        enum: ['queue', 'failed', 'stats'],
        description:
          'queue — drop unsent letters; failed — drop the failed list; stats — reset counters and the last error.',
      },
    },
  },
  MailPauseRequest: {
    type: 'object',
    required: ['paused'],
    properties: { paused: { type: 'boolean' } },
  },
  MailStatusResponse: {
    type: 'object',
    required: [
      'success',
      'enabled',
      'available',
      'paused',
      'queue',
      'audience',
    ],
    properties: {
      success: { type: 'boolean' },
      enabled: { type: 'boolean' },
      available: { type: 'boolean' },
      paused: { type: 'boolean' },
      queue: {
        type: 'object',
        properties: {
          outbox: { type: 'integer' },
          sending: { type: 'integer' },
          sent: { type: 'integer' },
          failed: { type: 'integer' },
        },
      },
      audience: { type: 'integer' },
      lastError: { type: ['string', 'null'] },
    },
  },
  MessageResponse: {
    type: 'object',
    required: ['success', 'message'],
    properties: {
      success: { type: 'boolean' },
      message: { type: 'string' },
    },
    additionalProperties: false,
  },
  HealthResponse: {
    type: 'object',
    required: [
      'status',
      'version',
      'uptime',
      'timestamp',
      'checks',
      'disk',
      'cache',
      'live',
    ],
    properties: {
      status: {
        type: 'string',
        enum: ['ok', 'degraded'],
        description:
          '`degraded` is returned with HTTP 503 when the data directory is unavailable or free space is below the minimum; `checks.disk: "error"` alone does not degrade the response.',
      },
      version: { type: 'string', description: 'Application version.' },
      uptime: {
        type: 'integer',
        description: 'Process uptime in seconds.',
      },
      timestamp: { type: 'string', format: 'date-time' },
      checks: {
        type: 'object',
        required: ['dataDir', 'disk'],
        additionalProperties: false,
        properties: {
          dataDir: {
            type: 'string',
            enum: ['ok', 'error'],
            description:
              'Whether the data directory exists and is writable. No path is exposed.',
          },
          disk: {
            type: 'string',
            enum: ['ok', 'low', 'error'],
            description:
              '`low` means fewer bytes are available to the process than `disk.minFreeBytes` (HTTP 503); `error` means free space could not be measured (`statfs` unsupported or failed) and does not fail readiness.',
          },
        },
      },
      disk: {
        type: 'object',
        required: ['freeBytes', 'totalBytes', 'minFreeBytes'],
        additionalProperties: false,
        description:
          'Free-space check of the data directory filesystem. Bytes only: no paths or filesystem names.',
        properties: {
          freeBytes: {
            type: ['integer', 'null'],
            description:
              'Bytes available to the process (`bavail × bsize`), or `null` when `checks.disk` is `error`.',
          },
          totalBytes: {
            type: ['integer', 'null'],
            description:
              'Filesystem size (`blocks × bsize`), or `null` when `checks.disk` is `error`.',
          },
          minFreeBytes: {
            type: 'integer',
            description:
              'Effective threshold from `DCS_MIN_FREE_BYTES` (default 64 MiB).',
          },
        },
      },
      live: ref('LiveHealth'),
      cache: {
        type: 'object',
        additionalProperties: false,
        required: ['read', 'lists', 'derived'],
        description:
          'Process-local cache sizes: entry counts, byte usage and caps only — no keys, paths or uids. Diagnostics for logs and monitoring, not a contract between instances.',
        properties: {
          read: ref('CacheStats'),
          lists: ref('CacheStats'),
          derived: {
            type: 'object',
            additionalProperties: false,
            required: [
              'characterSummaries',
              'characterHistory',
              'sceneSummaries',
              'partySummaries',
              'rosterCards',
              'conditionalTags',
            ],
            properties: {
              characterSummaries: ref('CacheStats'),
              characterHistory: ref('CacheStats'),
              sceneSummaries: ref('CacheStats'),
              partySummaries: ref('CacheStats'),
              rosterCards: ref('CacheStats'),
              conditionalTags: ref('CacheStats'),
            },
          },
        },
      },
    },
    additionalProperties: false,
  },
  CacheStats: {
    type: 'object',
    required: ['entries', 'max', 'bytes', 'maxBytes'],
    additionalProperties: false,
    description:
      'Process-local derived/read cache bounds: current entries and bytes against their caps. Sizes only; no keys, paths or uids.',
    properties: {
      entries: { type: 'integer' },
      max: { type: 'integer' },
      bytes: { type: 'integer' },
      maxBytes: { type: 'integer' },
    },
  },
  VersionResponse: {
    type: 'object',
    required: [
      'name',
      'version',
      'commit',
      'commitShort',
      'branch',
      'buildDate',
      'buildId',
      'runtime',
    ],
    properties: {
      name: { type: 'string' },
      version: { type: 'string' },
      commit: {
        type: ['string', 'null'],
        description:
          'Commit SHA from DCS_GIT_COMMIT / GIT_COMMIT / VERCEL_GIT_COMMIT_SHA, otherwise read from the local `.git` checkout (HEAD). `null` in an image without `.git` and without env.',
      },
      commitShort: {
        type: ['string', 'null'],
        description:
          'First 7 characters of `commit`, lowercased — the form shown in the UI. `null` when `commit` is `null`.',
      },
      branch: {
        type: ['string', 'null'],
        description:
          'Branch name from DCS_GIT_BRANCH / GIT_BRANCH / VERCEL_GIT_COMMIT_REF, otherwise the HEAD branch of the local checkout. `null` for a detached HEAD, an image without `.git` or env without a branch. Shown only in the version tooltip.',
      },
      buildDate: {
        type: ['string', 'null'],
        format: 'date-time',
        description: 'Build date from DCS_BUILD_DATE.',
      },
      buildId: {
        type: 'string',
        description:
          'Identifier of the running build, compared by the client with the one it loaded to detect a redeploy. In production it is the Next `deploymentId` (commit SHA), or `.next/BUILD_ID` when no deployment id is configured; in development it is a random id generated once per server process.',
      },
      runtime: {
        type: 'object',
        required: ['node'],
        additionalProperties: false,
        properties: {
          node: { type: 'string' },
        },
      },
    },
    additionalProperties: false,
  },
  LogoutRequest: {
    type: 'object',
    properties: {
      all: {
        type: 'boolean',
        description:
          'Revoke every session of the account, not only the current one.',
      },
    },
    additionalProperties: false,
  },
  ProfileUpdateRequest: {
    type: 'object',
    required: ['newUsername', 'newDisplayName'],
    properties: {
      newUsername: { type: 'string' },
      newDisplayName: { type: 'string' },
      newPassword: {
        type: 'string',
        minLength: 12,
        maxLength: 128,
        description:
          'Password policy: at least 12 characters. Omit or send an empty string to keep the current password.',
      },
      newRecoveryPhrase: {
        anyOf: [ref('RecoveryPhrase'), { const: '' }],
        description:
          'New phrase (at least 6 words or 24 characters, max 256). An empty string removes the phrase; both require `currentPassword`.',
      },
      currentPassword: {
        type: 'string',
        description:
          'Required when `newPassword` or `newRecoveryPhrase` is present (including an empty phrase that removes it): re-authentication before rotating account secrets.',
      },
      totpCode: {
        type: 'string',
        description:
          'Current TOTP or backup code. Required for a login change where the old or the new login is an email address and two-factor authentication is enabled.',
      },
    },
    additionalProperties: false,
  },
  DeleteAccountRequest: {
    type: 'object',
    required: ['password'],
    properties: { password: { type: 'string' } },
    additionalProperties: false,
  },
  PhraseRequest: {
    type: 'object',
    required: ['phrase', 'currentPassword'],
    properties: {
      phrase: ref('RecoveryPhrase'),
      currentPassword: {
        type: 'string',
        description:
          'Current account password. One live session is not enough to rotate the recovery phrase.',
      },
    },
    additionalProperties: false,
  },
  LanguagePreference: {
    type: 'object',
    required: ['language'],
    properties: {
      language: {
        type: 'string',
        enum: ['en', 'ru'],
        description:
          'Site language: `en` or `ru`. The same value is repeated by the `dcs_language` cookie so the next HTML is rendered in it.',
      },
    },
    additionalProperties: false,
  },
  LanguagePreferenceResult: {
    type: 'object',
    required: ['success', 'language'],
    properties: {
      success: { type: 'boolean' },
      language: { type: 'string', enum: ['en', 'ru'] },
    },
    additionalProperties: false,
  },
  Quest: {
    type: 'object',
    required: [
      'id',
      'title',
      'status',
      'description',
      'createdAt',
      'updatedAt',
    ],
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      status: { type: 'string', enum: ['active', 'completed'] },
      description: { type: 'string' },
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
    },
    additionalProperties: true,
  },
  PlayerSceneSummaryView: {
    type: 'object',
    description:
      'Player-facing summary of a scene opened with `visibleToPlayers: true`: same shape as the GM summary without GM-only fields and without token counts (player views never show tokens), plus `texture` so the players’ Scenes tab matches the TV.',
    required: [
      'id',
      'name',
      'grid',
      'background',
      'texture',
      'createdAt',
      'updatedAt',
      'primitiveCount',
    ],
    properties: {
      id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      name: { type: 'string' },
      grid: ref('SceneGrid'),
      background: {
        type: 'string',
        enum: ['stone-dark', 'paper', 'none'],
      },
      texture: ref('SceneTexture'),
      createdAt: { type: 'string', format: 'date-time' },
      updatedAt: { type: 'string', format: 'date-time' },
      primitiveCount: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  PlayerLocationSummaryView: {
    type: 'object',
    description:
      'Location opened to players (`visibleToPlayers: true`, party v5): summary for the players’ Scenes tab; the full composite map is loaded per location and contains no tokens or portals.',
    required: [
      'id',
      'name',
      'cols',
      'rows',
      'grid',
      'background',
      'sceneCount',
    ],
    properties: {
      id: { type: 'string', pattern: locationIdPattern },
      name: { type: 'string' },
      cols: locationCanvasSize,
      rows: locationCanvasSize,
      grid: locationGrid,
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      sceneCount: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  PlayerLocationSceneView: {
    type: 'object',
    description:
      'One scene of a composite location map: primitives and placement only; tokens, portals and initiative are never included.',
    required: [
      'id',
      'name',
      'x',
      'y',
      'grid',
      'background',
      'texture',
      'primitives',
    ],
    properties: {
      id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
      name: { type: 'string' },
      x: { type: 'integer', minimum: 0 },
      y: { type: 'integer', minimum: 0 },
      grid: ref('SceneGrid'),
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      texture: ref('SceneTexture'),
      primitives: { type: 'array', items: ref('ScenePrimitive') },
    },
    additionalProperties: false,
  },
  PlayerLocationView: {
    type: 'object',
    description:
      'Composite map of an open location: all its scenes (even those hidden individually) on the location canvas, without tokens, portals or service fields.',
    required: ['id', 'name', 'cols', 'rows', 'grid', 'background', 'scenes'],
    properties: {
      id: { type: 'string', pattern: locationIdPattern },
      name: { type: 'string' },
      cols: locationCanvasSize,
      rows: locationCanvasSize,
      grid: locationGrid,
      background: { type: 'string', enum: ['stone-dark', 'paper', 'none'] },
      scenes: {
        type: 'array',
        items: ref('PlayerLocationSceneView'),
      },
    },
    additionalProperties: false,
  },
  PlayerLocationResponse: {
    type: 'object',
    required: ['success', 'location'],
    properties: {
      success: { type: 'boolean' },
      location: ref('PlayerLocationView'),
    },
    additionalProperties: false,
  },
  PlayerSceneListResponse: {
    type: 'object',
    required: ['success', 'scenes', 'locations', 'activeSceneId'],
    properties: {
      success: { type: 'boolean' },
      scenes: {
        type: 'array',
        items: ref('PlayerSceneSummaryView'),
      },
      locations: {
        type: 'array',
        items: ref('PlayerLocationSummaryView'),
      },
      activeSceneId: {
        description:
          'The scene on the TV screen, returned only when the GM opened it to players; `null` otherwise.',
        oneOf: [
          { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          { type: 'null' },
        ],
      },
    },
    additionalProperties: false,
  },
  PlayerSceneResponse: {
    type: 'object',
    required: ['success', 'scene'],
    properties: {
      success: { type: 'boolean' },
      scene: ref('DisplaySceneView'),
    },
    additionalProperties: false,
  },
  RevisionConflict: {
    type: 'object',
    required: ['success', 'error', 'reason', 'rev', 'character'],
    properties: {
      success: { type: 'boolean', enum: [false] },
      error: { type: 'string' },
      reason: { type: 'string', enum: ['rev_mismatch'] },
      rev: {
        type: 'integer',
        minimum: 0,
        description: 'Current revision stored on the server.',
      },
      character: ref('Character'),
    },
    additionalProperties: false,
  },
};

/** Общие параметры путей (`{id}`, `{uid}`, `{token}`). */
export const commonParameters = {
  CharacterId: {
    name: 'id',
    in: 'path',
    required: true,
    description:
      'Character sheet id (the file name without `.json`). Must match `^[A-Za-z0-9_-]{1,64}$`; anything else is rejected with `400` before touching the disk.',
    schema: {
      type: 'string',
      pattern: '^[A-Za-z0-9_-]{1,64}$',
      maxLength: 64,
    },
  },
  CharacterIdQuery: {
    name: 'characterId',
    in: 'query',
    required: false,
    description:
      'Return a single sheet. Without it the export contains an array of all sheets.',
    schema: { type: 'string' },
  },
  TableIdQuery: {
    name: 'tableId',
    in: 'query',
    required: false,
    description:
      'Return one portable table. Owner-GM only: a member gets `403 gm_required`, a non-member `404`.',
    schema: { type: 'string' },
  },
  TablesQuery: {
    name: 'tables',
    in: 'query',
    required: false,
    description:
      'With `1`, return an array of all portable tables owned by the caller (empty for a player). Used to build the full backup.',
    schema: { type: 'string', enum: ['1'] },
  },
  PartyId: {
    name: 'id',
    in: 'path',
    required: true,
    description:
      'Party id (`p_` plus 10 Crockford base32 characters). Any other value is rejected with `400 invalid_id` before touching the disk.',
    schema: {
      type: 'string',
      pattern: '^p_[0-9A-HJKMNP-TV-Z]{10}$',
    },
  },
  PartyDocId: {
    name: 'docId',
    in: 'path',
    required: true,
    description:
      'Shared document id (`s_` plus 10 Crockford base32 characters).',
    schema: { type: 'string', pattern: '^s_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  PartyNoteId: {
    name: 'docId',
    in: 'path',
    required: true,
    description: 'GM note id (`n_` plus 10 Crockford base32 characters).',
    schema: { type: 'string', pattern: '^n_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  PartySessionId: {
    name: 'sessionId',
    in: 'path',
    required: true,
    description:
      'Journal session id (`s_` plus 10 Crockford base32 characters).',
    schema: { type: 'string', pattern: '^s_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  DisplayToken: {
    name: 'token',
    in: 'path',
    required: true,
    description:
      'Read-only display token: 16 Crockford characters in four groups, e.g. `ABCD-EFGH-JKMN-PQRS` (80 bits); case and dashes are normalized. Old 43-character base64url links are invalid. A wrong, revoked, expired or archived link answers the same `404`.',
    schema: {
      type: 'string',
      pattern: '^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}$',
    },
  },
  ChapterId: {
    name: 'chapterId',
    in: 'path',
    required: true,
    description:
      'Chapter id (`ch_` plus 10 Crockford base32 characters). Checked before use.',
    schema: { type: 'string', pattern: '^ch_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  LocationId: {
    name: 'locationId',
    in: 'path',
    required: true,
    description:
      'Location id (`loc_` plus 10 Crockford base32 characters). Checked before use.',
    schema: { type: 'string', pattern: '^loc_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  SceneId: {
    name: 'sceneId',
    in: 'path',
    required: true,
    description:
      'Scene id (`sc_` plus 10 Crockford base32 characters). Checked before the file path is built.',
    schema: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
  },
  PartyMemberId: {
    name: 'memberId',
    in: 'path',
    required: true,
    description: 'Party member id (`m_` plus 10 Crockford base32 characters).',
    schema: {
      type: 'string',
      pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
    },
  },
  PartyInviteId: {
    name: 'inviteId',
    in: 'path',
    required: true,
    description: 'Named invite id (`i_` plus 10 Crockford base32 characters).',
    schema: {
      type: 'string',
      pattern: '^i_[0-9A-HJKMNP-TV-Z]{10}$',
    },
  },
  PartyCharacterId: {
    name: 'characterId',
    in: 'path',
    required: true,
    description: 'Character sheet id (the file name without `.json`).',
    schema: {
      type: 'string',
      pattern: '^[A-Za-z0-9_-]{1,64}$',
      maxLength: 64,
    },
  },
  UserUid: {
    name: 'uid',
    in: 'path',
    required: true,
    description: 'Immutable user id (UUID).',
    schema: { type: 'string', format: 'uuid' },
  },
};
