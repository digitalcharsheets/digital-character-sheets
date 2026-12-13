import {
  errorResponse,
  jsonBody,
  jsonResponse,
  paramRef,
  ref,
  SYSTEM_IDS,
} from './helpers';

/** Фрагмент OpenAPI-документа: admin. Собран из монолита без изменения контракта. */
export const adminPaths = {
  '/api/admin/settings': {
    get: {
      tags: ['Admin'],
      operationId: 'adminGetSiteSettings',
      summary: 'Site modes (admin)',
      description:
        'Runtime switches stored in `<data-dir>/site-settings.json`: public registration, sign-in limited to admins and testers, maintenance mode. Read on every request by the proxy.',
      responses: {
        200: jsonResponse('Current settings.', ref('SiteSettings')),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
    put: {
      tags: ['Admin'],
      operationId: 'adminUpdateSiteSettings',
      summary: 'Update site modes (admin)',
      description:
        'Replaces the whole settings object: a partial body is rejected instead of silently keeping the old switches.',
      requestBody: jsonBody(ref('SiteSettings')),
      responses: {
        200: jsonResponse('Saved settings.', ref('SiteSettings')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
  '/api/admin/games': {
    get: {
      tags: ['Admin'],
      operationId: 'adminListGames',
      summary: 'Game catalog (admin)',
      description:
        'Every module from the registry with its default and current visibility status, plus the site title override.',
      responses: {
        200: jsonResponse('Game catalog.', {
          type: 'object',
          additionalProperties: true,
        }),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
    put: {
      tags: ['Admin'],
      operationId: 'adminUpdateGames',
      summary: 'Update visibility or site title (admin)',
      description:
        'Changes the status of one edition (`published`, `test`, `hidden`), its demo visibility and/or the optional site title. Hiding affects creation and menus, not opening existing sheets.',
      requestBody: jsonBody({
        type: 'object',
        properties: {
          systemId: {
            type: 'string',
            enum: SYSTEM_IDS,
          },
          status: {
            type: 'string',
            enum: ['published', 'test', 'hidden'],
          },
          siteTitle: {
            type: ['string', 'null'],
            maxLength: 80,
          },
          showOnDemo: {
            type: 'boolean',
            description:
              'Show the edition on the demo landing. Only published, enabled editions appear there, at most three (`DEMO_MAX`), regardless of the caller role.',
          },
        },
        additionalProperties: false,
      }),
      responses: {
        200: jsonResponse('Updated catalog.', {
          type: 'object',
          additionalProperties: true,
        }),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/stats': {
    get: {
      tags: ['Admin'],
      operationId: 'adminStats',
      summary: 'Admin overview aggregates',
      description:
        'Counts, sign-ins in the last 24 hours/7 days, live sessions and server load. Aggregates only: no uid, login, IP or per-user activity.',
      responses: {
        200: jsonResponse('Overview aggregates.', ref('AdminOverviewResponse')),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
  '/api/admin/users': {
    get: {
      tags: ['Admin'],
      operationId: 'adminListUsers',
      summary: 'List users (admin)',
      description:
        'Returns active, blocked and trashed profiles. Filters, sorting and pagination are server-side; without `page`/`pageSize` the whole filtered list is returned for backward compatibility. Totals in `stats` count active accounts only.',
      parameters: [
        {
          name: 'page',
          in: 'query',
          schema: { type: 'integer', minimum: 1, default: 1 },
        },
        {
          name: 'pageSize',
          in: 'query',
          schema: { type: 'integer', enum: [25, 50, 100], default: 25 },
        },
        { name: 'q', in: 'query', schema: { type: 'string' } },
        {
          name: 'role',
          in: 'query',
          schema: { type: 'string', enum: ['user', 'tester', 'admin'] },
        },
        {
          name: 'status',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['all', 'active', 'blocked', 'deleted'],
          },
        },
        {
          name: 'sort',
          in: 'query',
          schema: {
            type: 'string',
            enum: ['user', 'role', 'status', 'sheets', 'created', 'login'],
          },
        },
        {
          name: 'order',
          in: 'query',
          schema: { type: 'string', enum: ['asc', 'desc'] },
        },
      ],
      responses: {
        200: jsonResponse(
          'Users page and aggregate stats.',
          ref('AdminUsersResponse'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
    post: {
      tags: ['Admin'],
      operationId: 'adminCreateUser',
      summary: 'Create a user (admin)',
      description:
        'Creates an account immediately, even when public registration is closed. Requires an active sudo window; the login and verified e-mail of a trashed account are rejected.',
      requestBody: jsonBody(ref('AdminUserCreate')),
      responses: {
        200: jsonResponse('Created user.', ref('AdminUserResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: {
          description:
            'Not an administrator, or no active sudo window (`reason: sudo_required`).',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
        409: { $ref: '#/components/responses/Conflict' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/users/{uid}': {
    patch: {
      tags: ['Admin'],
      operationId: 'adminUpdateUser',
      summary: 'Update a user (admin)',
      description:
        'Updates profile fields, password, role or block state. Self-demotion/block and removal of the last active administrator are rejected.',
      parameters: [paramRef('UserUid')],
      requestBody: jsonBody(ref('AdminUserPatch')),
      responses: {
        200: jsonResponse('Updated user.', ref('AdminUserResponse')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: { $ref: '#/components/responses/NotFound' },
        409: { $ref: '#/components/responses/Conflict' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
    delete: {
      tags: ['Admin'],
      operationId: 'adminDeleteUser',
      summary: 'Delete a user (admin)',
      description:
        'Moves the profile and its sheets to the trash for 14 days, revokes sessions and share links, and reserves the login/e-mail until the trash copy is purged. You cannot delete yourself or the last active administrator. Requires sudo.',
      parameters: [paramRef('UserUid')],
      responses: {
        200: jsonResponse('User deleted.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: { $ref: '#/components/responses/NotFound' },
        409: { $ref: '#/components/responses/Conflict' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/users/{uid}/restore': {
    post: {
      tags: ['Admin'],
      operationId: 'adminRestoreUser',
      summary: 'Restore a trashed user (admin)',
      description:
        'Moves the newest non-expired trash copy back, removes the service metadata and restores login/e-mail indexes. Guest links and sessions are not restored. Requires sudo.',
      parameters: [paramRef('UserUid')],
      responses: {
        200: jsonResponse('Restored user.', ref('AdminUserResponse')),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: errorResponse('Trash entry not found or already expired.'),
        409: errorResponse(
          'Login or verified e-mail is taken (reason `username_taken`/`email_unavailable`).',
        ),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/mail/status': {
    get: {
      tags: ['Admin'],
      operationId: 'adminMailStatus',
      summary: 'Mail queue status (admin)',
      description:
        'Enabled/available/paused flags, queue counters, audience size and the last worker error.',
      responses: {
        200: jsonResponse('Mail status.', ref('MailStatusResponse')),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
  '/api/admin/mail/test': {
    post: {
      tags: ['Admin'],
      operationId: 'adminMailTest',
      summary: 'Send a test letter to yourself (admin)',
      description:
        "Queues one test letter to the administrator's own verified address. Requires a confirmed contact; 400 `no_verified_email` otherwise.",
      responses: {
        200: jsonResponse('Test letter queued.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        409: { $ref: '#/components/responses/Conflict' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/mail/clear': {
    post: {
      tags: ['Admin'],
      operationId: 'adminMailClear',
      summary: 'Clear queue, failed letters or counters (admin)',
      description:
        'queue removes unsent outbox/sending letters, failed removes the failed list, stats deletes the `sent/` metadata and resets the counters and the last error. Idempotency keys are kept.',
      requestBody: jsonBody(ref('MailClearRequest')),
      responses: {
        200: jsonResponse('Cleared.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/mail/pause': {
    post: {
      tags: ['Admin'],
      operationId: 'adminMailPause',
      summary: 'Pause or resume the mail queue',
      description:
        'Stores `mail.paused` in the runtime site settings; the worker stops taking new letters immediately and finishes the claimed ones.',
      requestBody: jsonBody(ref('MailPauseRequest')),
      responses: {
        200: jsonResponse('Pause state saved.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/mail/campaigns': {
    post: {
      tags: ['Admin'],
      operationId: 'adminMailCampaign',
      summary: 'Send a service campaign now',
      description:
        'Queues a bilingual service letter to every confirmed, non-blocked address with status `ok`. No opt-in, unsubscribe or product letters; deduplicated by campaign id and uid. Returns the audience size and how many letters were queued.',
      requestBody: jsonBody(ref('MailCampaignRequest')),
      responses: {
        200: jsonResponse('Campaign queued.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/users/{uid}/email/reset-bounce': {
    post: {
      tags: ['Admin'],
      operationId: 'adminResetEmailBounce',
      summary: 'Clear the bounced status of an address (admin)',
      description:
        'Sets `contactEmailStatus` back to `ok` after the address was fixed or changed, so mail can be sent again.',
      parameters: [paramRef('UserUid')],
      responses: {
        200: jsonResponse('Status cleared.', ref('SimpleSuccess')),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
  '/api/admin/users/{uid}/email/resend': {
    post: {
      tags: ['Admin'],
      operationId: 'adminResendEmailVerification',
      summary: 'Resend address verification (admin)',
      description:
        'Queues the same verification letter for a user address. Only when the mail channel is enabled and configured; no target password is required.',
      parameters: [paramRef('UserUid')],
      responses: {
        200: jsonResponse(
          'Verification email queued.',
          ref('EmailVerifyQueued'),
        ),
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: { $ref: '#/components/responses/NotFound' },
        503: errorResponse('Mail is disabled or not configured.'),
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  },
  '/api/admin/users/{uid}/characters': {
    get: {
      tags: ['Admin'],
      operationId: 'adminListUserCharacters',
      summary: "List a user's sheets (admin, read-only)",
      parameters: [paramRef('UserUid')],
      responses: {
        200: jsonResponse(
          'Sheet summaries (no content editing).',
          ref('AdminCharactersResponse'),
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: { $ref: '#/components/responses/NotFound' },
      },
    },
  },
};

export const adminSchemas = {
  AdminUser: {
    type: 'object',
    required: [
      'uid',
      'username',
      'displayName',
      'role',
      'isBlocked',
      'status',
      'deletedAt',
      'expiresAt',
      'characterCount',
      'hasRecoveryPhrase',
      'mustChangePassword',
    ],
    properties: {
      uid: { type: 'string', format: 'uuid' },
      username: { type: 'string' },
      displayName: { type: 'string' },
      role: { type: 'string', enum: ['user', 'tester', 'admin'] },
      isBlocked: { type: 'boolean' },
      status: {
        type: 'string',
        enum: ['active', 'blocked', 'deleted'],
        description: 'Deleted wins over blocked for a trashed account.',
      },
      deletedAt: {
        type: ['string', 'null'],
        format: 'date-time',
        description: 'Deletion moment; null for active and blocked accounts.',
      },
      expiresAt: {
        type: ['string', 'null'],
        format: 'date-time',
        description: 'Trash retention end; restore is impossible after it.',
      },
      createdAt: { type: ['string', 'null'], format: 'date-time' },
      updatedAt: { type: ['string', 'null'], format: 'date-time' },
      lastLoginAt: { type: ['string', 'null'], format: 'date-time' },
      characterCount: { type: 'integer' },
      hasRecoveryPhrase: { type: 'boolean' },
      mustChangePassword: { type: 'boolean' },
    },
    additionalProperties: false,
  },
  AdminStats: {
    type: 'object',
    required: [
      'totalUsers',
      'admins',
      'blocked',
      'deletedUsers',
      'totalCharacters',
    ],
    properties: {
      totalUsers: {
        type: 'integer',
        description: 'Active profiles only; trashed accounts are excluded.',
      },
      admins: { type: 'integer' },
      blocked: { type: 'integer' },
      deletedUsers: {
        type: 'integer',
        description: 'Accounts in the trash; not included in totalUsers.',
      },
      totalCharacters: {
        type: 'integer',
        description: 'Active sheets of active accounts only.',
      },
    },
    additionalProperties: false,
  },
  AdminUsersResponse: {
    type: 'object',
    required: ['success', 'users', 'stats'],
    properties: {
      success: { type: 'boolean' },
      users: { type: 'array', items: ref('AdminUser') },
      stats: ref('AdminStats'),
      total: {
        type: 'integer',
        description: 'Rows after filters; omitted by older clients only.',
      },
      page: { type: 'integer', minimum: 1 },
      pageSize: { type: 'integer', enum: [25, 50, 100] },
    },
    additionalProperties: false,
  },
  AdminUserResponse: {
    type: 'object',
    required: ['success', 'user'],
    properties: {
      success: { type: 'boolean' },
      user: ref('AdminUser'),
    },
    additionalProperties: false,
  },
  AdminUserPatch: {
    type: 'object',
    minProperties: 1,
    properties: {
      displayName: { type: 'string' },
      username: { type: 'string' },
      password: { type: 'string', minLength: 12, maxLength: 128 },
      role: { type: 'string', enum: ['user', 'tester', 'admin'] },
      isBlocked: { type: 'boolean' },
      mustChangePassword: { type: 'boolean' },
    },
    additionalProperties: false,
    description:
      'At least one field. You cannot demote/block yourself or remove the last active administrator. Mutations require an active 10-minute sudo window.',
  },
  AdminUserCreate: {
    type: 'object',
    required: ['username', 'password', 'recoveryPhrase'],
    properties: {
      username: { type: 'string' },
      displayName: { type: 'string' },
      role: { type: 'string', enum: ['user', 'tester', 'admin'] },
      password: { type: 'string', minLength: 12, maxLength: 128 },
      recoveryPhrase: { type: 'string' },
      mustChangePassword: { type: 'boolean' },
    },
    additionalProperties: false,
    description:
      'Admin-only creation. The login and verified e-mail of a trashed account are reserved and rejected.',
  },
  AdminOverviewResponse: {
    type: 'object',
    required: ['success', 'stats', 'activity', 'server'],
    properties: {
      success: { type: 'boolean' },
      stats: ref('AdminStats'),
      activity: {
        type: 'object',
        required: [
          'logins24h',
          'logins7d',
          'sessionsActive',
          'sessionsLastHour',
          'uniqueUsersLastHour',
        ],
        properties: {
          logins24h: { type: 'integer' },
          logins7d: { type: 'integer' },
          sessionsActive: { type: 'integer' },
          sessionsLastHour: { type: 'integer' },
          uniqueUsersLastHour: { type: 'integer' },
        },
        additionalProperties: false,
      },
      server: {
        type: 'object',
        required: [
          'uptimeSeconds',
          'load1',
          'load5',
          'load15',
          'cpuCount',
          'memoryRss',
          'heapUsed',
          'diskTotal',
          'diskFree',
        ],
        properties: {
          uptimeSeconds: { type: 'integer' },
          load1: { type: 'number' },
          load5: { type: 'number' },
          load15: { type: 'number' },
          cpuCount: { type: 'integer' },
          memoryRss: { type: 'integer' },
          heapUsed: { type: 'integer' },
          diskTotal: { type: 'integer' },
          diskFree: { type: 'integer' },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  AdminCharacterSummary: {
    type: 'object',
    required: [
      'id',
      'name',
      'status',
      'gameSystem',
      'sheet',
      'updatedAt',
      'deletedAt',
      'expiresAt',
    ],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      status: {
        type: 'string',
        enum: ['active', 'archived', 'trashed'],
      },
      systemId: { type: ['string', 'null'] },
      gameSystem: { type: 'string' },
      sheet: {
        type: 'object',
        additionalProperties: true,
        description:
          'Raw sheet. The core does not read its fields: the row label is built by the plugin (`CardSummary` slot).',
      },
      updatedAt: { type: ['string', 'null'], format: 'date-time' },
      deletedAt: { type: ['string', 'null'], format: 'date-time' },
      expiresAt: { type: ['string', 'null'], format: 'date-time' },
    },
    additionalProperties: false,
    description:
      'Admin list row: generic metadata plus the raw sheet; no game-specific columns. Trashed rows carry the trash retention dates.',
  },
  AdminCharactersResponse: {
    type: 'object',
    required: ['success', 'uid', 'characters'],
    properties: {
      success: { type: 'boolean' },
      uid: { type: 'string', format: 'uuid' },
      characters: {
        type: 'array',
        items: ref('AdminCharacterSummary'),
      },
    },
    additionalProperties: false,
  },
};
