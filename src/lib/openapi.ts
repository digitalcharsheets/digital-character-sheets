/**
 * ─── LANDMARK: OPENAPI DOCUMENT ────────────────────────────────────────────
 * Источник истины для /api/docs (Scalar) и /api/openapi.json.
 *
 * Спека написана вручную: API-роуты используют обычные NextResponse и
 * серверные функции, а не zod-схемы, поэтому генерация «из кода» дала бы
 * больше магии, чем пользы. Зато tests/unit/openapi.test.ts сверяет спеку с
 * реальными route.ts: если добавить/удалить метод и забыть доку, тест упадёт.
 *
 * Cookie-сессия описана как apiKey в cookie: Swagger/Scalar показывают замок,
 * но HttpOnly-cookie выставляется только после логина, вручную её не ввести.
 */
import { z } from 'zod';

import type { GeneratedPluginRegistration } from '@/games/plugin-api';
import { listGameModules, listGamePlugins } from '@/games/registry';

import { API_VERSION } from './api-version';

/**
 * ─── LANDMARK: SHEET SCHEMAS FROM PLUGINS ──────────────────────────────────
 * Поля листа описывает плагин (`GameModule.schema`, zod), поэтому спека
 * собирается из тех же схем, а не из ручного списка: раньше `Character`
 * требовал `gameSystem`/`characterClass`/`backstory`/`notes`/`questLog`, хотя
 * `POST {systemId, name}` возвращал `201`.
 *
 * `io: 'output'` — документ на диске (сервер заполнил всё), `io: 'input'` —
 * форма запроса (только то, что клиент обязан прислать).
 */
function sheetSchemaFromPlugin(
  plugin: GeneratedPluginRegistration,
  io: 'input' | 'output',
): Record<string, unknown> {
  const generated = z.toJSONSchema(plugin.module.schema, { io }) as Record<
    string,
    unknown
  >;
  // `$schema` внутри компонента ломает ссылки документа: версия черновика
  // объявлена один раз на весь документ.
  delete generated.$schema;
  return {
    ...generated,
    title: `${plugin.manifest.id} sheet (${io})`,
    description:
      `Sheet of ${plugin.manifest.id}, schemaVersion ` +
      `${plugin.manifest.schemaVersion}. Source: plugin.json + schema.ts.`,
  };
}

const sheetSchemas = listGamePlugins().map((plugin) => ({
  id: plugin.manifest.id,
  outputRef: `Sheet_${plugin.manifest.id}`,
  inputRef: `SheetInput_${plugin.manifest.id}`,
  output: sheetSchemaFromPlugin(plugin, 'output'),
  input: sheetSchemaFromPlugin(plugin, 'input'),
}));

const sheetSchemaComponents = Object.fromEntries(
  sheetSchemas.flatMap((entry) => [
    [entry.outputRef, entry.output],
    [entry.inputRef, entry.input],
  ]),
);

const jsonContent = (schema: unknown) => ({
  'application/json': { schema },
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const paramRef = (name: string) => ({
  $ref: `#/components/parameters/${name}`,
});

const errorResponse = (description: string) => ({
  description,
  content: jsonContent(ref('ErrorResponse')),
});

const jsonResponse = (description: string, schema: unknown) => ({
  description,
  content: jsonContent(schema),
});

const jsonBody = (schema: unknown, required = true) => ({
  required,
  content: jsonContent(schema),
});

/**
 * Значения для схем берутся из реестра и манифестов (этап 2): новая игра
 * появляется в OpenAPI без правок этого файла, а legacy-имена `gameSystem` —
 * из `plugin.json#aliases`.
 */
const SYSTEM_IDS = listGameModules().map((gameModule) => gameModule.id);
const GAME_SYSTEM_NAMES = [
  ...new Set(
    listGamePlugins().flatMap((plugin) =>
      (plugin.manifest.aliases ?? [])
        .map((alias) => alias.gameSystem)
        .filter((value): value is string => Boolean(value)),
    ),
  ),
];
const GAME_TITLES = [
  ...new Map(
    listGamePlugins().map((plugin) => [
      plugin.manifest.game.id,
      plugin.manifest.game.name.en,
    ]),
  ).values(),
];

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Digital Character Sheets API',
    version: API_VERSION,
    description: [
      `REST API for Digital Character Sheets — ${GAME_TITLES.join(' and ')} sheets.`,
      '',
      'Authentication uses the HttpOnly `__Host-dcs_session` cookie in production (`dcs_session` is still accepted for 14 days after the transition). Obtain it via',
      '`POST /api/auth` (login) or `POST /api/auth/register`, then send it with',
      '`credentials: include` / the browser cookie jar.',
      '',
      'Every response carries the `X-API-Version` header with the same version as',
      '`info.version`; it changes with the public contract, not with the package.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Same origin (relative URLs)' }],
  tags: [
    {
      name: 'Authentication',
      description: 'Login, registration, sessions and account recovery.',
    },
    {
      name: 'Characters',
      description: 'Character sheet CRUD for the signed-in user.',
    },
    {
      name: 'Import/Export',
      description:
        'Portable JSON export. The legacy Firestore import is an offline migration and is not part of the runtime API.',
    },
    {
      name: 'Admin',
      description: 'User management. Requires an active administrator.',
    },
    {
      name: 'Parties',
      description:
        'Game tables: membership, invites and per-sheet grants. Part of the P1 server foundation; UI follows in P2.',
    },
    {
      name: 'System',
      description: 'Health and build information (public, no authentication).',
    },
  ],
  security: [{ cookieAuth: [] }],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: '__Host-dcs_session',
        description:
          'Signed HttpOnly session cookie `<uid>.<exp>.<jti>.<hmac>`, 14 days, `Secure` in production. Production uses the `__Host-` prefix; the legacy `dcs_session` name is accepted for 14 days after the transition. Set only by /api/auth and /api/auth/register; revocation is server-side (logout, credential change, administrator action).',
      },
    },
    parameters: {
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
          'Read-only display token: 16 Crockford characters in four groups, e.g. `ABCD-EFGH-JKMN-PQRS` (80 bits). Old 43-character base64url links keep resolving by hash until reissued. A wrong, revoked, expired or archived link answers the same `404`.',
        schema: {
          type: 'string',
          pattern:
            '^(?:[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}|[A-Za-z0-9_-]{43})$',
        },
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
        description:
          'Party member id (`m_` plus 10 Crockford base32 characters).',
        schema: {
          type: 'string',
          pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
        },
      },
      PartyInviteId: {
        name: 'inviteId',
        in: 'path',
        required: true,
        description:
          'Named invite id (`i_` plus 10 Crockford base32 characters).',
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
    },
    responses: {
      BadRequest: errorResponse(
        'Invalid input, malformed JSON or failed server-side validation.',
      ),
      Unauthorized: errorResponse(
        'No valid session: missing/expired cookie, deleted account or blocked account.',
      ),
      Forbidden: errorResponse(
        'Session is valid, but the account has no administrator role.',
      ),
      NotFound: errorResponse('The requested resource was not found.'),
      Conflict: errorResponse(
        'The requested change conflicts with the current state (taken login, last administrator, etc.).',
      ),
      ServerError: errorResponse('Unexpected server error.'),
      RateLimited: {
        description:
          "Too many attempts for this IP/login pair. The body carries a machine-readable `reason: 'rate_limited'`; wait for the number of seconds in `Retry-After`.",
        headers: {
          'Retry-After': {
            description: 'Seconds to wait before the next attempt.',
            schema: { type: 'integer' },
          },
        },
        content: jsonContent(ref('ErrorResponse')),
      },
    },
    schemas: {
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
      AuthUser: {
        type: 'object',
        required: [
          'uid',
          'username',
          'displayName',
          'hasRecoveryPhrase',
          'role',
          'isBlocked',
          'mustChangePassword',
        ],
        properties: {
          uid: { type: 'string', format: 'uuid' },
          username: { type: 'string', description: 'Normalized login.' },
          displayName: { type: 'string' },
          hasRecoveryPhrase: { type: 'boolean' },
          role: { type: 'string', enum: ['user', 'tester', 'admin'] },
          isBlocked: { type: 'boolean' },
          mustChangePassword: {
            type: 'boolean',
            description:
              'True for the generated bootstrap administrator until the password is changed.',
          },
          language: {
            type: 'string',
            enum: ['en', 'ru'],
            description:
              'Chosen UI language. Absent when the account never picked one; the first document then follows the `dcs_language` cookie or `Accept-Language`.',
          },
          contactEmail: {
            type: 'string',
            description:
              'Optional normalized mail contact copied from an email login. Never used for authentication.',
          },
          contactEmailVerifiedAt: { type: 'string', format: 'date-time' },
          contactEmailStatus: {
            type: 'string',
            enum: ['ok', 'bounced'],
          },
          pendingContactEmail: {
            type: 'string',
            description:
              'Candidate address while an email login change is being confirmed; only exposed when mail is enabled.',
          },
          mailEnabled: {
            type: 'boolean',
            description:
              'Whether the instance config enables the mail channel.',
          },
          mailAvailable: {
            type: 'boolean',
            description:
              'Whether the enabled mail channel has a complete configuration.',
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
      LoginRequest: {
        type: 'object',
        required: ['username', 'password'],
        properties: {
          username: {
            type: 'string',
            description: 'Login (case-insensitive).',
          },
          password: {
            type: 'string',
            description:
              'Not length-checked on login: accounts created before the 12-character policy must still be able to sign in.',
          },
          displayName: {
            type: 'string',
            description: 'Optional, only used if the account is created.',
          },
          totpCode: {
            type: 'string',
            description:
              'TOTP code or one-time backup code, sent inline for the one-step flow. Without it an account with a second factor gets `200 twoFactorRequired` plus the `dcs_2fa` challenge cookie instead of a session; a wrong code answers `401 totp_invalid`.',
          },
          consent: {
            type: 'boolean',
            description:
              'Acceptance of the current privacy policy. Needed only when the account has not accepted it yet: without it the login answers `403 privacy_consent_required` and no session cookie is set.',
          },
          privacyVersion: {
            type: 'string',
            description:
              'Version being accepted, compared with the server constant. A stale version answers `400 privacy_version_mismatch`.',
          },
          termsVersion: {
            type: 'string',
            description:
              'Version of the terms of use being accepted, when the instance has them enabled. A stale or missing version answers `400 terms_version_mismatch`.',
          },
        },
        additionalProperties: false,
      },
      TwoFactorCodeRequest: {
        type: 'object',
        properties: {
          method: {
            type: 'string',
            enum: ['email'],
            description: 'Only email delivers a code; TOTP needs no request.',
          },
        },
        additionalProperties: false,
      },
      TwoFactorCodeSentResponse: {
        type: 'object',
        required: ['success', 'method', 'sentTo', 'expiresAt'],
        properties: {
          success: { type: 'boolean' },
          method: { type: 'string', enum: ['email'] },
          sentTo: {
            type: 'string',
            description: 'Masked address, e.g. `a***@example.com`.',
          },
          expiresAt: { type: 'string', format: 'date-time' },
          codeLength: { type: 'integer', enum: [6] },
          retryAfterSeconds: {
            type: 'integer',
            description: 'How long the resend button stays disabled.',
          },
        },
        additionalProperties: false,
      },
      TwoFactorVerifyRequest: {
        type: 'object',
        required: ['method', 'code'],
        properties: {
          method: { type: 'string', enum: ['totp', 'email'] },
          code: {
            type: 'string',
            description:
              'Six digits for email, six digits or a backup code for TOTP.',
          },
        },
        additionalProperties: false,
      },
      EmailOtpToggleRequest: {
        type: 'object',
        required: ['currentPassword'],
        properties: {
          currentPassword: { type: 'string' },
          code: {
            type: 'string',
            description:
              'Current TOTP or backup code; required only when TOTP is enabled.',
          },
        },
        additionalProperties: false,
      },
      TotpSetupRequest: {
        type: 'object',
        required: ['currentPassword'],
        properties: { currentPassword: { type: 'string' } },
        additionalProperties: false,
      },
      TotpSetupResponse: {
        type: 'object',
        required: ['success', 'secret', 'otpauthUri', 'qrDataUrl'],
        properties: {
          success: { type: 'boolean' },
          secret: {
            type: 'string',
            description: 'Base32 secret, shown exactly once.',
          },
          otpauthUri: { type: 'string' },
          qrDataUrl: {
            type: 'string',
            description:
              'SVG QR code for `otpauthUri` as a data URL; generated locally, never sent to a third party.',
          },
        },
        additionalProperties: false,
      },
      TotpCodeRequest: {
        type: 'object',
        required: ['code'],
        properties: {
          code: { type: 'string', description: '6-digit TOTP code.' },
        },
        additionalProperties: false,
      },
      TotpDisableRequest: {
        type: 'object',
        required: ['currentPassword', 'code'],
        properties: {
          currentPassword: { type: 'string' },
          code: {
            type: 'string',
            description: 'Current TOTP code or a backup code.',
          },
        },
        additionalProperties: false,
      },
      TotpBackupCodesRequest: {
        type: 'object',
        required: ['currentPassword'],
        properties: { currentPassword: { type: 'string' } },
        additionalProperties: false,
      },
      TotpBackupCodesResponse: {
        type: 'object',
        required: ['success', 'backupCodes'],
        properties: {
          success: { type: 'boolean' },
          backupCodes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ten one-time codes, shown exactly once.',
          },
        },
        additionalProperties: false,
      },
      RegisterRequest: {
        type: 'object',
        required: ['username', 'password', 'displayName', 'recoveryPhrase'],
        properties: {
          username: { type: 'string' },
          password: {
            type: 'string',
            minLength: 12,
            maxLength: 128,
            description:
              'Password policy: at least 12 characters. Stored as a salted scrypt hash.',
          },
          displayName: { type: 'string' },
          recoveryPhrase: ref('RecoveryPhrase'),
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
      AuthSessionResponse: {
        type: 'object',
        required: ['success', 'user'],
        properties: {
          success: { type: 'boolean' },
          isNewUser: { type: 'boolean' },
          user: ref('AuthUser'),
        },
        additionalProperties: false,
      },
      AuthUserResponse: {
        type: 'object',
        required: ['success', 'user'],
        properties: {
          success: { type: 'boolean' },
          user: ref('AuthUser'),
        },
        additionalProperties: false,
      },
      SimpleSuccess: {
        type: 'object',
        required: ['success'],
        properties: { success: { type: 'boolean' } },
        additionalProperties: true,
      },
      EmailVerifyQueued: {
        type: 'object',
        required: ['success', 'expiresAt'],
        properties: {
          success: { type: 'boolean' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: true,
      },
      EmailVerifyConfirmRequest: {
        type: 'object',
        required: ['token'],
        properties: {
          token: {
            type: 'string',
            description:
              'Single-use token from the fragment of the email link.',
          },
        },
      },
      EmailRemoveRequest: {
        type: 'object',
        required: ['currentPassword'],
        properties: {
          currentPassword: { type: 'string' },
          code: {
            type: 'string',
            description:
              'Current TOTP or backup code, required when two-factor authentication is enabled.',
          },
        },
      },
      EmailStatusResponse: {
        type: 'object',
        required: ['success', 'enabled', 'available'],
        properties: {
          success: { type: 'boolean' },
          enabled: { type: 'boolean' },
          available: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      EmailAddRequest: {
        type: 'object',
        required: ['email', 'currentPassword'],
        properties: {
          email: { type: 'string', format: 'email' },
          currentPassword: { type: 'string' },
          code: {
            type: 'string',
            description:
              'Current TOTP or backup code, required when two-factor authentication is enabled.',
          },
        },
      },
      EmailResetRequest: {
        type: 'object',
        required: ['identifier'],
        properties: {
          identifier: {
            type: 'string',
            description: 'Login or confirmed email address.',
          },
        },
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
      EmailResetConfirmRequest: {
        type: 'object',
        required: ['token', 'newPassword'],
        properties: {
          token: { type: 'string' },
          newPassword: { type: 'string', minLength: 12, maxLength: 128 },
        },
      },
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
        required: ['status', 'version', 'uptime', 'timestamp', 'checks'],
        properties: {
          status: {
            type: 'string',
            enum: ['ok', 'degraded'],
            description: '`degraded` is returned with HTTP 503.',
          },
          version: { type: 'string', description: 'Application version.' },
          uptime: {
            type: 'integer',
            description: 'Process uptime in seconds.',
          },
          timestamp: { type: 'string', format: 'date-time' },
          checks: {
            type: 'object',
            required: ['dataDir'],
            additionalProperties: false,
            properties: {
              dataDir: {
                type: 'string',
                enum: ['ok', 'error'],
                description:
                  'Whether the data directory exists and is writable. No path is exposed.',
              },
            },
          },
        },
        additionalProperties: false,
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
      RecoveryPhrase: {
        type: 'string',
        maxLength: 256,
        anyOf: [{ minLength: 24 }, { pattern: '^\\s*\\S+(\\s+\\S+){5,}\\s*$' }],
        description:
          'At least 6 words or 24 characters (normalized: case and extra spaces ignored), at most 256 characters.',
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
      RecoveryToken: {
        type: 'string',
        description:
          'Single-use token from POST /api/auth/recover/verify. Valid for 15 minutes, burned on a successful exchange, and never returned as a session cookie.',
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
      RecoveryRequest: {
        type: 'object',
        required: ['token', 'newPassword'],
        properties: {
          token: ref('RecoveryToken'),
          newPassword: { type: 'string', minLength: 12, maxLength: 128 },
          newRecoveryPhrase: {
            ...ref('RecoveryPhrase'),
            description:
              'Optional; when omitted the current phrase is kept. When present, must satisfy the phrase policy.',
          },
        },
        additionalProperties: false,
      },
      RecoveryVerifyRequest: {
        type: 'object',
        required: ['username', 'recoveryPhrase'],
        properties: {
          username: { type: 'string' },
          recoveryPhrase: {
            type: 'string',
            description:
              'The whole phrase. Case and extra spaces are ignored; the set and order of words are not.',
          },
        },
        additionalProperties: false,
      },
      RecoveryVerifyResponse: {
        type: 'object',
        required: ['success', 'token', 'expiresAt'],
        properties: {
          success: { type: 'boolean' },
          token: ref('RecoveryToken'),
          expiresAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      RecoveryUpdateRequest: {
        type: 'object',
        required: ['token', 'newPassword'],
        properties: {
          token: ref('RecoveryToken'),
          newPassword: { type: 'string', minLength: 12, maxLength: 128 },
          newRecoveryPhrase: ref('RecoveryPhrase'),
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
            description: 'Machine edition id, or null for a legacy sheet.',
          },
          updatedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            description: 'File mtime; null if it could not be read.',
          },
        },
        additionalProperties: false,
      },
      CharacterPartyLink: {
        type: 'object',
        required: [
          'id',
          'name',
          'systemId',
          'role',
          'archivedAt',
          'active',
          'mode',
          'kind',
        ],
        properties: {
          id: {
            type: 'string',
            description: 'Party id (`p_` and Crockford base32).',
          },
          name: { type: 'string' },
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
      PartyDefaultGrant: {
        type: 'object',
        required: ['mode', 'permissions'],
        properties: {
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          permissions: ref('SharePermissions'),
        },
        additionalProperties: false,
      },
      PartySettings: {
        type: 'object',
        required: [
          'playersSeeRoster',
          'playersSeeOtherCharacters',
          'playersSeeHandouts',
          'playersSeeJournal',
          'defaultGrant',
        ],
        properties: {
          playersSeeRoster: { type: 'boolean' },
          playersSeeOtherCharacters: { type: 'boolean' },
          playersSeeHandouts: { type: 'boolean' },
          playersSeeJournal: { type: 'boolean' },
          defaultGrant: ref('PartyDefaultGrant'),
        },
        additionalProperties: false,
      },
      PartyNamedInvite: {
        type: 'object',
        required: [
          'id',
          'label',
          'status',
          'createdAt',
          'expiresAt',
          'maxUses',
          'uses',
        ],
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          status: {
            type: 'string',
            enum: ['pending', 'accepted', 'expired', 'revoked'],
          },
          createdAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: 'string', format: 'date-time' },
          maxUses: { type: 'integer' },
          uses: { type: 'integer' },
          acceptedAt: { type: 'string', format: 'date-time' },
          revokedAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      PartyNamedInviteList: {
        type: 'object',
        required: ['success', 'invites', 'limit'],
        properties: {
          success: { type: 'boolean' },
          invites: {
            type: 'array',
            items: ref('PartyNamedInvite'),
          },
          limit: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyNamedInviteRequest: {
        type: 'object',
        required: ['label'],
        properties: {
          label: { type: 'string', minLength: 1, maxLength: 40 },
          days: { type: 'integer', minimum: 1, maximum: 30 },
          maxUses: { type: 'integer', minimum: 1, maximum: 50 },
        },
        additionalProperties: false,
      },
      PartyNamedInviteCreated: {
        type: 'object',
        required: ['success', 'code', 'invite'],
        properties: {
          success: { type: 'boolean' },
          code: { type: 'string' },
          invite: ref('PartyNamedInvite'),
        },
        additionalProperties: false,
      },
      PartyView: {
        type: 'object',
        required: [
          'id',
          'name',
          'description',
          'systemId',
          'role',
          'createdAt',
          'updatedAt',
          'rev',
          'grantsRev',
          'archivedAt',
          'memberCount',
          'grantCount',
          'activeGrantCount',
          'lastSessionAt',
          'settings',
        ],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          systemId: { type: 'string' },
          role: { type: 'string', enum: ['gm', 'player'] },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          rev: { type: 'integer' },
          grantsRev: { type: 'integer' },
          archivedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
          },
          memberCount: {
            type: 'integer',
            description:
              'Members the caller can see: everyone for the GM; for a player everyone only with `playersSeeRoster`, otherwise just themselves.',
          },
          grantCount: {
            type: 'integer',
            description:
              'Sheets the caller can see: all for the GM; a player gets their own grants, visible NPCs and, with both roster settings on, other players’ cards.',
          },
          activeGrantCount: {
            type: 'integer',
            description:
              'The same visible set as `grantCount`, counting grants the server marks active. The marker is internal (one active PC grant per member) and the UI does not show it.',
          },
          lastSessionAt: {
            type: 'string',
            format: 'date',
            nullable: true,
            description:
              'Date of the latest journal session (`YYYY-MM-DD`), or null when the journal is empty.',
          },
          settings: ref('PartySettings'),
        },
        additionalProperties: false,
      },
      PartyMemberView: {
        type: 'object',
        required: ['id', 'displayName', 'color', 'role', 'joinedAt', 'self'],
        properties: {
          id: { type: 'string' },
          displayName: { type: 'string' },
          color: {
            type: 'string',
            pattern: '^#[0-9A-F]{6}$',
            description:
              'Avatar colour derived from the member login on the server, so profile, members, TV card and PC token match.',
          },
          role: { type: 'string', enum: ['gm', 'player'] },
          joinedAt: { type: 'string', format: 'date-time' },
          self: {
            type: 'boolean',
            description:
              'True when this member is the caller; lets the UI offer "My character" without exposing uid.',
          },
        },
        additionalProperties: false,
      },
      PartyGrantView: {
        type: 'object',
        required: [
          'id',
          'memberId',
          'characterId',
          'mode',
          'permissions',
          'kind',
          'active',
          'visibleToPlayers',
          'updatedAt',
        ],
        properties: {
          id: { type: 'string' },
          memberId: { type: 'string' },
          characterId: { type: 'string' },
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          permissions: ref('SharePermissions'),
          kind: { type: 'string', enum: ['pc', 'npc'] },
          active: { type: 'boolean' },
          visibleToPlayers: { type: 'boolean' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      PartyListResponse: {
        type: 'object',
        required: ['success', 'parties'],
        properties: {
          success: { type: 'boolean' },
          parties: { type: 'array', items: ref('PartyView') },
        },
        additionalProperties: false,
      },
      PartyDetailView: {
        type: 'object',
        required: ['success', 'party', 'members', 'grants'],
        properties: {
          success: { type: 'boolean' },
          party: ref('PartyView'),
          members: { type: 'array', items: ref('PartyMemberView') },
          grants: { type: 'array', items: ref('PartyGrantView') },
        },
        additionalProperties: false,
      },
      PartyCreateRequest: {
        type: 'object',
        required: ['name', 'systemId'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          description: { type: 'string', maxLength: 500 },
          systemId: {
            type: 'string',
            description: 'Registered game edition; immutable after creation.',
          },
          settings: ref('PartySettings'),
        },
        additionalProperties: false,
      },
      PartyInviteView: {
        type: 'object',
        required: ['code', 'expiresAt', 'maxUses'],
        properties: {
          code: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
          maxUses: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyCreateResponse: {
        type: 'object',
        required: ['success', 'party', 'invite'],
        properties: {
          success: { type: 'boolean' },
          party: ref('PartyView'),
          invite: {
            oneOf: [ref('PartyInviteView'), { type: 'null' }],
            description: 'Shown once; the file stores only the HMAC.',
          },
        },
        additionalProperties: false,
      },
      PartyResponse: {
        type: 'object',
        required: ['success', 'party'],
        properties: {
          success: { type: 'boolean' },
          party: ref('PartyView'),
        },
        additionalProperties: false,
      },
      PartyDeleteResponse: {
        type: 'object',
        required: ['success', 'deletedAt', 'restoreDays'],
        properties: {
          success: { type: 'boolean' },
          deletedAt: { type: 'string', format: 'date-time' },
          restoreDays: {
            type: 'integer',
            description:
              'Days the operator can restore the party from `.trash/parties`.',
          },
        },
        additionalProperties: false,
      },
      PartyTrashEntry: {
        type: 'object',
        required: ['partyId', 'name', 'deletedAt', 'expiresAt'],
        properties: {
          partyId: { type: 'string' },
          name: { type: 'string' },
          deletedAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      PartyTrashListResponse: {
        type: 'object',
        required: ['success', 'parties', 'retentionDays'],
        properties: {
          success: { type: 'boolean' },
          parties: { type: 'array', items: ref('PartyTrashEntry') },
          retentionDays: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyTrashRestoreResponse: {
        type: 'object',
        required: ['success', 'party'],
        properties: {
          success: { type: 'boolean' },
          party: ref('PartyTrashEntry'),
        },
        additionalProperties: false,
      },
      PartyPatchRequest: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          description: { type: 'string', maxLength: 500 },
          settings: ref('PartySettings'),
          systemId: {
            type: 'string',
            description:
              'Accepted only when it equals the current edition; any other value is `400 system_immutable`.',
          },
        },
        additionalProperties: false,
      },
      PartyInviteRequest: {
        type: 'object',
        properties: {
          days: { type: 'integer', minimum: 1, maximum: 30 },
          maxUses: { type: 'integer', minimum: 1, maximum: 50 },
        },
        additionalProperties: false,
      },
      PartyInviteResponse: {
        type: 'object',
        required: ['success', 'code', 'expiresAt', 'maxUses'],
        properties: {
          success: { type: 'boolean' },
          code: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
          maxUses: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyInviteStatus: {
        type: 'object',
        required: ['success', 'active'],
        properties: {
          success: { type: 'boolean' },
          active: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
          expiresAt: { type: 'string', format: 'date-time' },
          uses: { type: 'integer' },
          maxUses: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyGrantsInput: {
        type: 'object',
        required: ['characterId'],
        properties: {
          characterId: { type: 'string' },
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          permissions: ref('SharePermissions'),
        },
        additionalProperties: false,
      },
      PartyNpcInput: {
        type: 'object',
        required: ['characterId'],
        properties: {
          characterId: { type: 'string' },
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          permissions: ref('SharePermissions'),
          visibleToPlayers: { type: 'boolean' },
        },
        additionalProperties: false,
      },
      PartyNpcsRequest: {
        type: 'object',
        required: ['npcs'],
        properties: {
          npcs: { type: 'array', items: ref('PartyNpcInput') },
        },
        additionalProperties: false,
      },
      PartyGrantsRequest: {
        type: 'object',
        required: ['grants'],
        properties: {
          grants: { type: 'array', items: ref('PartyGrantsInput') },
        },
        additionalProperties: false,
      },
      PartyGrantsResponse: {
        type: 'object',
        required: ['success', 'grantsRev', 'grants'],
        properties: {
          success: { type: 'boolean' },
          grantsRev: { type: 'integer' },
          grants: { type: 'array', items: ref('PartyGrantView') },
        },
        additionalProperties: false,
      },
      RosterEntryView: {
        type: 'object',
        required: [
          'memberId',
          'memberColor',
          'memberName',
          'characterId',
          'characterName',
          'systemId',
          'mode',
          'kind',
          'active',
          'available',
          'updatedAt',
        ],
        properties: {
          memberId: { type: 'string' },
          memberColor: {
            type: 'string',
            pattern: '^#[0-9A-F]{6}$',
            description: 'Member avatar colour for PC tokens in the editor.',
          },
          memberName: { type: 'string' },
          characterId: { type: 'string' },
          characterName: { type: 'string', nullable: true },
          systemId: { type: 'string' },
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          kind: { type: 'string', enum: ['pc', 'npc'] },
          active: { type: 'boolean' },
          available: { type: 'boolean' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      PartyRosterResponse: {
        type: 'object',
        required: ['success', 'members', 'characters'],
        properties: {
          success: { type: 'boolean' },
          members: { type: 'array', items: ref('PartyMemberView') },
          characters: { type: 'array', items: ref('RosterEntryView') },
        },
        additionalProperties: false,
      },
      PartyCharacterResponse: {
        type: 'object',
        required: ['success', 'character', 'mode', 'permissions'],
        properties: {
          success: { type: 'boolean' },
          character: ref('Character'),
          mode: { type: 'string', enum: ['sheet', 'summary'] },
          permissions: ref('SharePermissions'),
        },
        additionalProperties: false,
      },
      PartyNoteDoc: {
        type: 'object',
        required: [
          'id',
          'title',
          'body',
          'kind',
          'createdAt',
          'updatedAt',
          'rev',
        ],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          body: { type: 'string' },
          kind: { type: 'string', enum: ['note', 'handout'] },
          tag: {
            type: 'string',
            enum: ['prep', 'npc', 'location', 'secret', 'other'],
          },
          visibility: {
            oneOf: [
              { type: 'string', enum: ['all'] },
              { type: 'array', items: { type: 'string' } },
            ],
            description:
              'Present on shared documents only; member ids or `all`.',
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          rev: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyNoteListResponse: {
        type: 'object',
        required: ['success', 'docs'],
        properties: {
          success: { type: 'boolean' },
          docs: { type: 'array', items: ref('PartyNoteDoc') },
        },
        additionalProperties: false,
      },
      PartyNoteResponse: {
        type: 'object',
        required: ['success', 'doc'],
        properties: {
          success: { type: 'boolean' },
          doc: ref('PartyNoteDoc'),
        },
        additionalProperties: false,
      },
      PartyNoteCreateRequest: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120 },
          body: { type: 'string', maxLength: 50000 },
          tag: {
            type: 'string',
            enum: ['prep', 'npc', 'location', 'secret', 'other'],
          },
        },
        additionalProperties: false,
      },
      PartySharedCreateRequest: {
        type: 'object',
        required: ['title', 'kind', 'visibility'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120 },
          body: { type: 'string', maxLength: 50000 },
          kind: { type: 'string', enum: ['note', 'handout'] },
          visibility: {
            oneOf: [
              { type: 'string', enum: ['all'] },
              { type: 'array', items: { type: 'string' }, minItems: 1 },
            ],
          },
          tag: {
            type: 'string',
            enum: ['prep', 'npc', 'location', 'secret', 'other'],
          },
        },
        additionalProperties: false,
      },
      PartySessionView: {
        type: 'object',
        required: [
          'id',
          'title',
          'date',
          'recap',
          'attendance',
          'updatedAt',
          'rev',
        ],
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          date: { type: 'string', format: 'date' },
          recap: { type: 'string' },
          gmNotes: {
            type: 'string',
            description: 'GM payload only; absent from the player response.',
          },
          attendance: { type: 'array', items: { type: 'string' } },
          xp: { type: 'integer', minimum: 0 },
          loot: { type: 'string' },
          updatedAt: { type: 'string', format: 'date-time' },
          rev: { type: 'integer' },
        },
        additionalProperties: false,
      },
      PartyJournalResponse: {
        type: 'object',
        required: ['success', 'sessions'],
        properties: {
          success: { type: 'boolean' },
          sessions: { type: 'array', items: ref('PartySessionView') },
        },
        additionalProperties: false,
      },
      PartySessionResponse: {
        type: 'object',
        required: ['success', 'session'],
        properties: {
          success: { type: 'boolean' },
          session: ref('PartySessionView'),
        },
        additionalProperties: false,
      },
      PartySessionCreateRequest: {
        type: 'object',
        required: ['title', 'date'],
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 120 },
          date: { type: 'string', format: 'date' },
          recap: { type: 'string', maxLength: 50000 },
          gmNotes: { type: 'string', maxLength: 50000 },
          attendance: { type: 'array', items: { type: 'string' } },
          xp: { type: 'integer', minimum: 0 },
          loot: { type: 'string', maxLength: 50000 },
        },
        additionalProperties: false,
      },
      SceneGrid: {
        type: 'object',
        required: ['cols', 'rows', 'unit', 'size'],
        description:
          'Abstract grid. `size` is the cell size in `unit` (5 ft, 2 m); v1 caps the grid at 24×16 cells.',
        properties: {
          cols: { type: 'integer', minimum: 4, maximum: 24 },
          rows: { type: 'integer', minimum: 4, maximum: 16 },
          unit: { type: 'string', enum: ['ft', 'm'] },
          size: { type: 'integer', minimum: 1, maximum: 100 },
        },
        additionalProperties: false,
      },
      ScenePoint: {
        type: 'object',
        required: ['x', 'y'],
        description:
          'Point in cells. Coordinates snap to 0.5 and stay inside the grid.',
        properties: {
          x: { type: 'number', minimum: 0 },
          y: { type: 'number', minimum: 0 },
        },
        additionalProperties: false,
      },
      ScenePrimitive: {
        description:
          'A vector primitive (schema v2). Geometry is `rect | ellipse | polygon | polyline`; `role` is the surface meaning (`floor|wall|door|water|hazard|decor`). `opacity` is 0.05–1. Labels are a separate geometry `kind: "label"` with text. Arrays are rendered bottom-up, so their order is the z-order.',
        oneOf: [
          {
            type: 'object',
            required: ['id', 'kind', 'role', 'opacity', 'x', 'y', 'w', 'h'],
            properties: {
              id: {
                type: 'string',
                pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
              },
              kind: { type: 'string', enum: ['rect'] },
              role: ref('ScenePrimitiveRole'),
              opacity: { type: 'number', minimum: 0.05, maximum: 1 },
              x: { type: 'number', minimum: 0 },
              y: { type: 'number', minimum: 0 },
              w: { type: 'number', minimum: 0.5 },
              h: { type: 'number', minimum: 0.5 },
              label: { type: 'string', maxLength: 80 },
              dash: {
                type: 'boolean',
                description: 'Dashed contour (any shape, not only polylines).',
              },
              dashSpacing: {
                type: 'number',
                minimum: 1,
                maximum: 10,
                description: 'Dash gap in line widths; default 2.',
              },
            },
            additionalProperties: false,
          },
          {
            type: 'object',
            required: ['id', 'kind', 'role', 'opacity', 'cx', 'cy', 'rx', 'ry'],
            properties: {
              id: {
                type: 'string',
                pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
              },
              kind: { type: 'string', enum: ['ellipse'] },
              role: ref('ScenePrimitiveRole'),
              opacity: { type: 'number', minimum: 0.05, maximum: 1 },
              cx: { type: 'number', minimum: 0 },
              cy: { type: 'number', minimum: 0 },
              rx: { type: 'number', minimum: 0.5 },
              ry: { type: 'number', minimum: 0.5 },
              label: { type: 'string', maxLength: 80 },
              dash: {
                type: 'boolean',
                description: 'Dashed contour (any shape, not only polylines).',
              },
              dashSpacing: {
                type: 'number',
                minimum: 1,
                maximum: 10,
                description: 'Dash gap in line widths; default 2.',
              },
            },
            additionalProperties: false,
          },
          {
            type: 'object',
            required: ['id', 'kind', 'role', 'opacity', 'points'],
            properties: {
              id: {
                type: 'string',
                pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
              },
              kind: { type: 'string', enum: ['polygon', 'polyline'] },
              role: ref('ScenePrimitiveRole'),
              opacity: { type: 'number', minimum: 0.05, maximum: 1 },
              points: {
                type: 'array',
                minItems: 2,
                maxItems: 64,
                items: ref('ScenePoint'),
              },
              holes: {
                type: 'array',
                description:
                  'Inner rings kept by Merge/Subtract; rendered with fill-rule evenodd.',
                maxItems: 64,
                items: {
                  type: 'array',
                  minItems: 3,
                  maxItems: 64,
                  items: ref('ScenePoint'),
                },
              },
              label: { type: 'string', maxLength: 80 },
              width: {
                type: 'number',
                minimum: 0.1,
                maximum: 2,
                description: 'Polyline stroke width in cells; default 0.24.',
              },
              dash: {
                type: 'boolean',
                description: 'Dashed contour (any shape, not only polylines).',
              },
              dashSpacing: {
                type: 'number',
                minimum: 1,
                maximum: 10,
                description: 'Dash gap in line widths; default 2.',
              },
            },
            additionalProperties: false,
          },
          {
            type: 'object',
            required: ['id', 'kind', 'x', 'y', 'text', 'opacity'],
            properties: {
              id: {
                type: 'string',
                pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
              },
              kind: { type: 'string', enum: ['label'] },
              x: { type: 'number', minimum: 0 },
              y: { type: 'number', minimum: 0 },
              text: { type: 'string', minLength: 1, maxLength: 80 },
              opacity: { type: 'number', minimum: 0.05, maximum: 1 },
              size: {
                type: 'number',
                minimum: 0.5,
                maximum: 3,
                description: 'Label text scale; default 1.',
              },
            },
            additionalProperties: false,
          },
        ],
      },
      ScenePrimitiveRole: {
        type: 'string',
        enum: ['floor', 'wall', 'door', 'water', 'hazard', 'decor'],
      },
      SceneToken: {
        type: 'object',
        required: [
          'id',
          'kind',
          'label',
          'x',
          'y',
          'size',
          'visible',
          'showHp',
        ],
        description:
          'A token on the map. `visible: false` keeps it in the GM editor only; the display payload filters it out on the server. `showHp` defaults to true for PC and false for NPC/enemy.',
        properties: {
          id: {
            type: 'string',
            pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$',
          },
          kind: { type: 'string', enum: ['pc', 'npc', 'enemy'] },
          memberId: {
            type: 'string',
            pattern: '^m_[0-9A-HJKMNP-TV-Z]{10}$',
            description: 'PC token owner; must belong to the party.',
          },
          characterId: {
            type: 'string',
            pattern: '^[A-Za-z0-9_-]{1,64}$',
            description:
              'Sheet id; the display payload returns a summary, never the full sheet.',
          },
          label: { type: 'string', minLength: 1, maxLength: 80 },
          x: { type: 'number', minimum: 0 },
          y: { type: 'number', minimum: 0 },
          size: { type: 'integer', enum: [1, 2, 3] },
          visible: { type: 'boolean' },
          showHp: { type: 'boolean' },
          opacity: { type: 'number', minimum: 0.05, maximum: 1 },
        },
        additionalProperties: false,
      },
      SceneInitiativeEntry: {
        type: 'object',
        required: ['tokenId', 'value'],
        properties: {
          tokenId: { type: 'string', pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$' },
          value: { type: 'integer', minimum: -999, maximum: 999 },
        },
        additionalProperties: false,
      },
      SceneInitiative: {
        type: 'object',
        required: ['enabled', 'round', 'turnTokenId', 'entries'],
        description:
          'Per-scene turn tracker. `enabled: false` hides it on the TV without losing values; entries reference tokens of this scene and are filtered to visible tokens by the public payload.',
        properties: {
          enabled: { type: 'boolean' },
          round: { type: 'integer', minimum: 1, maximum: 999 },
          turnTokenId: {
            oneOf: [
              { type: 'string', pattern: '^tk_[0-9A-HJKMNP-TV-Z]{10}$' },
              { type: 'null' },
            ],
          },
          entries: {
            type: 'array',
            maxItems: 64,
            items: ref('SceneInitiativeEntry'),
          },
        },
        additionalProperties: false,
      },
      SceneView: {
        type: 'object',
        required: [
          'v',
          'id',
          'name',
          'grid',
          'background',
          'primitives',
          'tokens',
          'visibleToPlayers',
          'rev',
          'createdAt',
          'updatedAt',
        ],
        properties: {
          v: { type: 'integer', enum: [2] },
          id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          name: { type: 'string', minLength: 1, maxLength: 80 },
          grid: ref('SceneGrid'),
          background: {
            type: 'string',
            enum: ['stone-dark', 'paper', 'none'],
          },
          primitives: {
            type: 'array',
            maxItems: 300,
            items: ref('ScenePrimitive'),
          },
          tokens: {
            type: 'array',
            maxItems: 64,
            items: ref('SceneToken'),
          },
          visibleToPlayers: {
            type: 'boolean',
            description:
              'Whether the players’ Scenes tab lists this scene (default false).',
          },
          folder: {
            type: 'string',
            maxLength: 40,
            description: 'Optional folder for grouping scenes in the GM list.',
          },
          initiative: ref('SceneInitiative'),
          rev: { type: 'integer', minimum: 1 },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
        additionalProperties: false,
      },
      SceneSummaryView: {
        type: 'object',
        required: [
          'id',
          'name',
          'grid',
          'background',
          'rev',
          'createdAt',
          'updatedAt',
          'primitiveCount',
          'tokenCount',
          'visibleTokenCount',
          'active',
          'visibleToPlayers',
        ],
        properties: {
          id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          name: { type: 'string' },
          grid: ref('SceneGrid'),
          background: {
            type: 'string',
            enum: ['stone-dark', 'paper', 'none'],
          },
          rev: { type: 'integer', minimum: 1 },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          primitiveCount: { type: 'integer', minimum: 0 },
          tokenCount: { type: 'integer', minimum: 0 },
          visibleTokenCount: { type: 'integer', minimum: 0 },
          active: {
            type: 'boolean',
            description: 'This scene is the one shown on the TV screen.',
          },
          visibleToPlayers: {
            type: 'boolean',
            description: 'The scene is listed in the players’ Scenes tab.',
          },
          folder: {
            type: 'string',
            maxLength: 40,
            description: 'Optional folder for grouping in the GM list.',
          },
        },
        additionalProperties: false,
      },
      PlayerSceneSummaryView: {
        type: 'object',
        required: [
          'id',
          'name',
          'grid',
          'background',
          'createdAt',
          'updatedAt',
          'primitiveCount',
          'tokenCount',
        ],
        properties: {
          id: { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
          name: { type: 'string' },
          grid: ref('SceneGrid'),
          background: {
            type: 'string',
            enum: ['stone-dark', 'paper', 'none'],
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
          primitiveCount: { type: 'integer', minimum: 0 },
          tokenCount: {
            type: 'integer',
            minimum: 0,
            description:
              'Visible tokens only: hidden tokens are never counted for players.',
          },
          folder: {
            type: 'string',
            maxLength: 40,
            description:
              'Optional folder for grouping in the players’ gallery.',
          },
        },
        additionalProperties: false,
      },
      PlayerSceneListResponse: {
        type: 'object',
        required: ['success', 'scenes', 'activeSceneId'],
        properties: {
          success: { type: 'boolean' },
          scenes: {
            type: 'array',
            items: ref('PlayerSceneSummaryView'),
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
      SceneListResponse: {
        type: 'object',
        required: ['success', 'scenes', 'activeSceneId', 'scenesRev'],
        properties: {
          success: { type: 'boolean' },
          scenes: { type: 'array', items: ref('SceneSummaryView') },
          activeSceneId: {
            oneOf: [
              { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
              { type: 'null' },
            ],
          },
          scenesRev: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      SceneResponse: {
        type: 'object',
        required: ['success', 'scene'],
        properties: {
          success: { type: 'boolean' },
          scene: ref('SceneView'),
        },
        additionalProperties: false,
      },
      SceneCreateRequest: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          grid: ref('SceneGrid'),
          background: {
            type: 'string',
            enum: ['stone-dark', 'paper', 'none'],
          },
        },
        additionalProperties: false,
      },
      ScenePatchRequest: {
        type: 'object',
        description:
          'Omitted fields keep their values; `primitives` and `tokens` replace the whole list. Requires `If-Match: <scene.rev>`.',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          grid: ref('SceneGrid'),
          background: {
            type: 'string',
            enum: ['stone-dark', 'paper', 'none'],
          },
          primitives: {
            type: 'array',
            maxItems: 300,
            items: ref('ScenePrimitive'),
          },
          tokens: {
            type: 'array',
            maxItems: 64,
            items: ref('SceneToken'),
          },
          visibleToPlayers: { type: 'boolean' },
          folder: {
            oneOf: [{ type: 'string', maxLength: 40 }, { type: 'null' }],
            description: '`null` or an empty string clears the folder.',
          },
          initiative: ref('SceneInitiative'),
        },
        additionalProperties: false,
      },
      SceneActiveRequest: {
        type: 'object',
        required: ['sceneId'],
        description:
          'The scene shown on the display; `null` leaves the screen empty.',
        properties: {
          sceneId: {
            oneOf: [
              { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
              { type: 'null' },
            ],
          },
        },
        additionalProperties: false,
      },
      SceneActiveStateResponse: {
        type: 'object',
        required: ['success', 'activeSceneId', 'scenesRev'],
        properties: {
          success: { type: 'boolean' },
          activeSceneId: {
            oneOf: [
              { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
              { type: 'null' },
            ],
          },
          scenesRev: {
            type: 'integer',
            minimum: 0,
            description:
              'Counter the display polls for; scene edits do not move the party `rev`.',
          },
        },
        additionalProperties: false,
      },
      SceneDeleteResponse: {
        type: 'object',
        required: ['success', 'activeSceneId', 'scenesRev'],
        properties: {
          success: { type: 'boolean' },
          activeSceneId: {
            oneOf: [
              { type: 'string', pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$' },
              { type: 'null' },
            ],
          },
          scenesRev: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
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
      MemberDisplayLinkView: {
        type: 'object',
        required: ['active'],
        description:
          'Display link as seen by a party member: the players’ Scenes tab uses it to open the shared screen while the GM keeps the link active.',
        properties: {
          active: { type: 'boolean' },
          displayable: { type: 'boolean' },
          path: {
            type: 'string',
            description: '`/display/<token>` when derivable.',
          },
          expiresAt: {
            oneOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }],
          },
        },
        additionalProperties: false,
      },
      MemberDisplayLinkResponse: {
        type: 'object',
        required: ['success', 'display'],
        properties: {
          success: { type: 'boolean' },
          display: ref('MemberDisplayLinkView'),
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
        required: [
          'id',
          'name',
          'grid',
          'background',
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
        required: ['party', 'scene', 'partyCards', 'initiative'],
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
      PartyJoinRequest: {
        type: 'object',
        required: ['code'],
        properties: {
          code: {
            type: 'string',
            minLength: 8,
            maxLength: 12,
            description:
              'Invite code (8 Crockford base32 characters). Case, dashes, spaces and O/I/L substitutions are normalized; the code is never put in the URL.',
          },
        },
        additionalProperties: false,
      },
      PartyJoinResponse: {
        type: 'object',
        required: ['success', 'partyId', 'alreadyMember'],
        properties: {
          success: { type: 'boolean' },
          partyId: {
            type: 'string',
            description: 'Party id (`p_` and Crockford base32).',
          },
          alreadyMember: {
            type: 'boolean',
            description:
              'True when the caller was already a member; uses is not incremented.',
          },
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
          '`rev` is the content counter: 0 for a legacy file, +1 for every accepted ' +
          'write; clients never send it.',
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
      CharacterInput: {
        type: 'object',
        description:
          'Validated against the edition schema (`module.schema`). Server-owned fields (`id`, `userId`, `systemId`) and fields outside the schema are ignored, missing fields are filled from the edition defaults, so only `systemId` (or a legacy alias) and `name` are effectively required; a payload that does not match the schema is rejected with `400` and a list of `issues`. Per-edition field sets: `SheetInput_<systemId>`. Maximum body size: 1 MiB (`413`).',
        properties: {
          systemId: {
            type: 'string',
            enum: SYSTEM_IDS,
            description: 'Machine game/edition id; discriminant of the sheet.',
          },
          gameSystem: {
            type: 'string',
            enum: GAME_SYSTEM_NAMES,
            description: 'Legacy mirror of systemId; `systemId` is preferred.',
          },
          name: { type: 'string', minLength: 1 },
        },
        additionalProperties: true,
      },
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
          gameSystem: {
            type: 'string',
            enum: GAME_SYSTEM_NAMES,
            description: 'Legacy mirror of systemId.',
          },
          name: { type: 'string' },
        },
        additionalProperties: true,
        description:
          'Export shape: no `userId`, no migration provenance, no Firestore leftovers. Edition fields come from the plugin export adapter.',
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
                  description:
                    'Source sheet id; the import maps it to a new id.',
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
            description:
              'Deletion moment; null for active and blocked accounts.',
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
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['System'],
        operationId: 'health',
        summary: 'Service health',
        description:
          'Liveness/readiness probe for Docker, reverse proxies and monitoring. No authentication. Returns 200 when the data directory is writable, otherwise 503 with `status: degraded`. Does not expose paths or secrets.',
        security: [],
        responses: {
          200: jsonResponse('Healthy.', ref('HealthResponse')),
          503: jsonResponse(
            'Degraded: the data directory is missing or not writable.',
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
    '/api/auth': {
      post: {
        tags: ['Authentication'],
        operationId: 'login',
        summary: 'Log in',
        description:
          'Checks the password and sets the session cookie (`__Host-dcs_session` in production). Does not create accounts: unknown login returns 404.',
        security: [],
        requestBody: jsonBody(ref('LoginRequest')),
        responses: {
          200: {
            ...jsonResponse('Session cookie set.', ref('AuthSessionResponse')),
            headers: {
              'Set-Cookie': {
                description:
                  '`__Host-dcs_session=<uid>.<exp>.<jti>.<hmac>` in production (legacy `dcs_session` accepted during the transition).',
                schema: { type: 'string' },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse(
            'Account is blocked by an administrator, or the current privacy policy has not been accepted (`reason: privacy_consent_required`); no cookie is set in both cases.',
          ),
          404: errorResponse('No account with this login.'),
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/pre-consent': {
      post: {
        tags: ['Authentication'],
        operationId: 'preConsentDataRights',
        summary: 'Export or delete before accepting the policy',
        description:
          'Data-subject rights do not depend on accepting a new policy version. Checks the password (and TOTP when enabled) without issuing a session: `action: "export"` returns a backup file, `action: "delete"` deletes the account. Available only while the account has not accepted the current version — otherwise `409 consent_not_required`.',
        security: [],
        requestBody: jsonBody(ref('PreConsentRequest')),
        responses: {
          200: {
            description:
              'Backup file (`application/json` with `Content-Disposition`) or `{ success, deleted }` for the delete action.',
            content: {
              'application/json': {
                schema: { type: 'object', additionalProperties: true },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('The account is blocked.'),
          409: errorResponse(
            'The current policy version is already accepted: use the regular sign-in and export.',
          ),
          429: errorResponse('Too many attempts.'),
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Authentication'],
        operationId: 'register',
        summary: 'Create an account',
        description:
          'Creates a new account with a recovery phrase and immediately signs it in. The password policy (12–128 characters) is enforced here; registrations are limited to 10 per 10 minutes per IP + login.',
        security: [],
        requestBody: jsonBody(ref('RegisterRequest')),
        responses: {
          200: {
            ...jsonResponse(
              'Account created, cookie set.',
              ref('AuthSessionResponse'),
            ),
            headers: {
              'Set-Cookie': { schema: { type: 'string' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          409: errorResponse('This login is already registered.'),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/exists': {
      post: {
        tags: ['Authentication'],
        operationId: 'accountExists',
        summary: 'Check whether a login is taken',
        description:
          'An enumeration oracle, so it is rate limited: 20 checks per 10 minutes per IP + login, then `429` with `Retry-After`.',
        security: [],
        requestBody: jsonBody(ref('ExistsRequest')),
        responses: {
          200: jsonResponse('Check result.', ref('ExistsResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/re-auth': {
      get: {
        tags: ['Authentication'],
        operationId: 'getReauthState',
        summary: 'Sudo window state',
        description:
          'Returns whether the current session has an active 10-minute sudo window and when it ends. The sudo cookie is httpOnly and is not readable by page scripts; this endpoint is the only state source for the settings access panel. `Cache-Control: no-store`.',
        responses: {
          200: jsonResponse('Sudo state.', {
            type: 'object',
            required: ['success', 'active', 'expiresAt'],
            properties: {
              success: { type: 'boolean' },
              active: { type: 'boolean' },
              expiresAt: {
                type: ['string', 'null'],
                format: 'date-time',
                description: 'End of the window, or null when inactive.',
              },
            },
          }),
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Authentication'],
        operationId: 'createReauth',
        summary: 'Confirm identity for 10 minutes',
        description:
          'Checks the current password and, when TOTP is enabled, a current code or backup code, then sets the httpOnly sudo cookie (`__Host-dcs_sudo` in production) and writes `sudoUntil` to the session record. The window is fixed at 10 minutes and is not extended by actions; no automatic sudo after login. Rate limited 10/10 min per account and IP.',
        requestBody: jsonBody({
          type: 'object',
          required: ['currentPassword'],
          properties: {
            currentPassword: { type: 'string' },
            code: {
              type: 'string',
              description:
                'TOTP or backup code; required when TOTP is enabled.',
            },
          },
        }),
        responses: {
          200: {
            ...jsonResponse('Sudo window opened.', {
              type: 'object',
              required: ['success', 'active', 'expiresAt'],
              properties: {
                success: { type: 'boolean' },
                active: { type: 'boolean' },
                expiresAt: { type: 'string', format: 'date-time' },
              },
            }),
            headers: {
              'Set-Cookie': {
                description:
                  '`__Host-dcs_sudo=<uid>.<exp>.<jti>.<hmac>` in production (dev `dcs_sudo`); HttpOnly, SameSite=Lax, Max-Age=600.',
                schema: { type: 'string' },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse(
            'Wrong password or TOTP code (`reason: invalid_password`, `totp_invalid`), or confirmation is required (`reason: sudo_required`).',
          ),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse(
            'TOTP is configured but unavailable (`reason: totp_unavailable`); the password alone does not open the window.',
          ),
        },
      },
      delete: {
        tags: ['Authentication'],
        operationId: 'deleteReauth',
        summary: 'Lock the sudo window',
        description:
          'Clears `sudoUntil` for the current session and erases both sudo cookie names. The session itself stays alive.',
        responses: {
          200: jsonResponse('Sudo window closed.', ref('SimpleSuccess')),
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/auth/session': {
      get: {
        tags: ['Authentication'],
        operationId: 'currentSession',
        summary: 'Current profile snapshot',
        description:
          'Returns the actual role/username/block state for the session cookie.',
        responses: {
          200: jsonResponse('Current user.', ref('AuthUserResponse')),
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Authentication'],
        operationId: 'logout',
        summary: 'Log out',
        description:
          'Deletes the server-side session record for the current `jti` and clears the cookie, so a copied cookie stops working immediately. Body `{ "all": true }` ends every session of the account («sign out everywhere»).',
        security: [],
        requestBody: {
          required: false,
          content: jsonContent(ref('LogoutRequest')),
        },
        responses: {
          200: jsonResponse(
            'Cookie cleared, session revoked.',
            ref('SimpleSuccess'),
          ),
        },
      },
    },
    '/api/auth/profile': {
      put: {
        tags: ['Authentication'],
        operationId: 'updateProfile',
        summary: 'Update own profile',
        description:
          'Changes login, display name, password and/or recovery phrase. A blank `newPassword` keeps the current password; a new password must satisfy the 12–128 character policy. `currentPassword` is required when the password or the recovery phrase changes, and also when the old or the new login is an email address — together with `totpCode` when two-factor authentication is enabled. A new email address goes to `pendingContactEmail` and is usable only after confirmation. Limited to 10 changes per 10 minutes.',
        requestBody: jsonBody(ref('ProfileUpdateRequest')),
        responses: {
          200: jsonResponse('Updated profile.', ref('AuthUserResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Current password is incorrect.'),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/profile/delete': {
      post: {
        tags: ['Authentication'],
        operationId: 'deleteProfilePost',
        summary: 'Delete own account',
        description:
          'Irreversibly removes the profile, all character sheets and the login index entry. Requires the current password and, when two-factor authentication is enabled, a code. The session and sudo cookies are cleared in the same response.',
        requestBody: jsonBody(ref('DeleteAccountRequest')),
        responses: {
          200: jsonResponse('Account deleted.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Incorrect password.'),
          404: { $ref: '#/components/responses/NotFound' },
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/phrase': {
      post: {
        tags: ['Authentication'],
        operationId: 'setRecoveryPhrase',
        summary: 'Set own recovery phrase',
        description:
          'Sets the recovery phrase for the session owner. Requires the current account password: a stolen session cookie alone must not grant permanent account takeover through the recovery flow. Other sessions of the account are revoked; the current one stays.',
        requestBody: jsonBody(ref('PhraseRequest')),
        responses: {
          200: jsonResponse('Phrase saved.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Current password is incorrect.'),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/preferences': {
      put: {
        tags: ['Authentication'],
        operationId: 'updatePreferences',
        summary: 'Save own interface language',
        description:
          'Stores the chosen UI language in the session owner profile and repeats it in the `dcs_language` cookie, so the next document (including a fresh device after login) is rendered in it. Requires a session; rate-limited like other auth mutations.',
        requestBody: jsonBody(ref('LanguagePreference')),
        responses: {
          200: jsonResponse('Language saved.', ref('LanguagePreferenceResult')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          404: errorResponse('User not found.'),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/totp/setup': {
      post: {
        tags: ['Authentication'],
        operationId: 'setupTotp',
        summary: 'Start TOTP enrollment',
        description:
          'Requires the current password and returns the base32 secret and `otpauth://` URI exactly once. Answers `503 totp_unavailable` when `DCS_TOTP_KEY` is not configured.',
        requestBody: jsonBody(ref('TotpSetupRequest')),
        responses: {
          200: jsonResponse('Secret generated.', ref('TotpSetupResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Current password is incorrect.'),
          409: errorResponse('Two-factor authentication is already enabled.'),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('DCS_TOTP_KEY is not configured.'),
        },
      },
    },
    '/api/auth/totp/enable': {
      post: {
        tags: ['Authentication'],
        operationId: 'enableTotp',
        summary: 'Confirm TOTP and get backup codes',
        description:
          'Verifies the current code, enables the second factor and returns ten one-time backup codes exactly once. Other sessions are revoked.',
        requestBody: jsonBody(ref('TotpCodeRequest')),
        responses: {
          200: jsonResponse(
            'Two-factor authentication enabled.',
            ref('TotpBackupCodesResponse'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Invalid two-factor code.'),
          409: errorResponse('Start the setup first.'),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('DCS_TOTP_KEY is not configured.'),
        },
      },
    },
    '/api/auth/totp/disable': {
      post: {
        tags: ['Authentication'],
        operationId: 'disableTotp',
        summary: 'Disable TOTP',
        description:
          'Requires the current password and a valid TOTP or backup code; revokes other sessions.',
        requestBody: jsonBody(ref('TotpDisableRequest')),
        responses: {
          200: jsonResponse(
            'Two-factor authentication disabled.',
            ref('SimpleSuccess'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Invalid password or two-factor code.'),
          409: errorResponse('Two-factor authentication is not enabled.'),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('DCS_TOTP_KEY is not configured.'),
        },
      },
    },
    '/api/auth/totp/backup-codes': {
      post: {
        tags: ['Authentication'],
        operationId: 'regenerateTotpBackupCodes',
        summary: 'Regenerate backup codes',
        description:
          'Requires the current password and replaces all existing backup codes.',
        requestBody: jsonBody(ref('TotpBackupCodesRequest')),
        responses: {
          200: jsonResponse(
            'New backup codes.',
            ref('TotpBackupCodesResponse'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Current password is incorrect.'),
          409: errorResponse('Two-factor authentication is not enabled.'),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('DCS_TOTP_KEY is not configured.'),
        },
      },
    },
    '/api/auth/2fa/request': {
      post: {
        tags: ['Authentication'],
        operationId: 'requestSecondFactorCode',
        summary: 'Send a sign-in code by email',
        description:
          'Second step of the two-factor sign-in. Requires the `dcs_2fa` challenge cookie issued by `POST /api/auth` after a correct password; the uid comes only from that cookie. Sends a six-digit code that lives 10 minutes, works once and is stored only as an HMAC hash. Rate limited: one send per 60 seconds, 5 per 15 minutes and 5 per day per account, 20 per hour per IP. The full address never leaves the server — the response names `a***@domain`.',
        security: [],
        requestBody: jsonBody(ref('TwoFactorCodeRequest')),
        responses: {
          200: jsonResponse(
            'Code queued for delivery.',
            ref('TwoFactorCodeSentResponse'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: errorResponse(
            'No live challenge: sign in with the password again (`reason: challenge_required`).',
          ),
          403: errorResponse(
            'Account is blocked, or email sign-in is not enabled (`reason: method_unavailable`).',
          ),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse(
            'The mail channel is not available (`reason: mail_unavailable`).',
          ),
        },
      },
    },
    '/api/auth/2fa/verify': {
      post: {
        tags: ['Authentication'],
        operationId: 'verifySecondFactor',
        summary: 'Finish the two-factor sign-in',
        description:
          'Second step: checks the TOTP or email code against the uid from the `dcs_2fa` challenge cookie and only then sets the session cookie. The challenge is single-use and lives five minutes; a successful code is consumed. An email code can be tried five times, then it is deleted. Rate limited to 10 attempts per 15 minutes per account and 30 per IP.',
        security: [],
        requestBody: jsonBody(ref('TwoFactorVerifyRequest')),
        responses: {
          200: {
            ...jsonResponse('Session cookie set.', ref('AuthSessionResponse')),
            headers: {
              'Set-Cookie': {
                description:
                  '`__Host-dcs_session` in production; the `dcs_2fa` challenge cookie is cleared in the same response.',
                schema: { type: 'string' },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: errorResponse(
            'No live challenge, a wrong code (`totp_invalid`, `email_otp_invalid`) or an expired code (`email_otp_expired`).',
          ),
          403: errorResponse(
            'Method unavailable, account blocked, or the current privacy policy has not been accepted (`privacy_consent_required`).',
          ),
          429: errorResponse(
            'Too many attempts, or the code was deleted after five wrong ones (`email_otp_too_many_attempts`).',
          ),
          503: errorResponse('`DCS_TOTP_KEY` is not configured.'),
        },
      },
    },
    '/api/auth/email-otp': {
      post: {
        tags: ['Authentication'],
        operationId: 'enableEmailOtp',
        summary: 'Enable sign-in codes by email',
        description:
          'Requires the current password and, when TOTP is enabled, a valid TOTP or backup code. Needs a verified contact address that is not bounced, no pending address change, and a ready mail channel. Enabling alone is enough: TOTP is not a precondition, but losing the mailbox may then require the recovery phrase. Other sessions are revoked; the owner receives a security notice.',
        requestBody: jsonBody(ref('EmailOtpToggleRequest')),
        responses: {
          200: jsonResponse(
            'Email sign-in codes enabled.',
            ref('SimpleSuccess'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse(
            'Wrong password or code, no verified address, the address bounced, or the mail channel is off (`mail_unavailable`).',
          ),
          409: errorResponse('Already enabled.'),
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('Mail channel is not available.'),
        },
      },
      delete: {
        tags: ['Authentication'],
        operationId: 'disableEmailOtp',
        summary: 'Disable sign-in codes by email',
        description:
          'Requires the current password and, when TOTP is enabled, a valid code. Pending sign-in codes are revoked and other sessions are ended; TOTP and backup codes keep working.',
        requestBody: jsonBody(ref('EmailOtpToggleRequest')),
        responses: {
          200: jsonResponse(
            'Email sign-in codes disabled.',
            ref('SimpleSuccess'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('Wrong password or code.'),
          409: errorResponse('Not enabled.'),
          429: { $ref: '#/components/responses/RateLimited' },
        },
      },
    },
    '/api/auth/recover': {
      post: {
        tags: ['Authentication'],
        operationId: 'recoverPassword',
        summary: 'Reset a password with a recovery token',
        description:
          'Legacy alias of POST /api/auth/recover/update: a single-use token from POST /api/auth/recover/verify is required. The old `username` + three-word contract is gone — words from character sheets do not prove account ownership.',
        security: [],
        requestBody: jsonBody(ref('RecoveryRequest')),
        responses: {
          200: jsonResponse('Password reset.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: errorResponse(
            'Missing, expired or already used recovery token.',
          ),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/recover/verify': {
      post: {
        tags: ['Authentication'],
        operationId: 'verifyRecovery',
        summary: 'Verify the recovery phrase and get a single-use token',
        description:
          'Compares the whole phrase (case and extra spaces ignored, word order enforced) and returns a single-use token. No session cookie is set: only POST /api/auth/recover/update can change the credentials. Failures share one status and text so the response does not reveal whether the account exists.',
        security: [],
        requestBody: jsonBody(ref('RecoveryVerifyRequest')),
        responses: {
          200: jsonResponse(
            'Phrase accepted, token issued.',
            ref('RecoveryVerifyResponse'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/recover/update': {
      post: {
        tags: ['Authentication'],
        operationId: 'updateRecoveryCredentials',
        summary: 'Set a new password and recovery phrase with a token',
        security: [],
        requestBody: jsonBody(ref('RecoveryUpdateRequest')),
        responses: {
          200: jsonResponse('Credentials updated.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: errorResponse(
            'Missing, expired or already used recovery token.',
          ),
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/email/status': {
      get: {
        tags: ['Authentication'],
        operationId: 'emailStatus',
        summary: 'Public mail-channel status',
        description:
          'Two flags for the sign-in page: whether mail is enabled in the instance config and whether its configuration is complete. No addresses or secrets.',
        security: [],
        responses: {
          200: jsonResponse('Mail channel status.', ref('EmailStatusResponse')),
        },
      },
    },
    '/api/auth/recover/email/request': {
      post: {
        tags: ['Authentication'],
        operationId: 'requestEmailPasswordReset',
        summary: 'Request a password reset by email',
        description:
          'Finds the account by login, then by the verified email index, and queues a single-use 30-minute reset link when the account is not blocked and its address is verified. The answer is always the same. Limited to 3 requests per hour per identifier hash and 10 per hour per IP; 503 when mail is off.',
        security: [],
        requestBody: jsonBody(ref('EmailResetRequest')),
        responses: {
          200: jsonResponse('Neutral acknowledgement.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('Mail is disabled or not configured.'),
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/recover/email/confirm': {
      post: {
        tags: ['Authentication'],
        operationId: 'confirmEmailPasswordReset',
        summary: 'Set a new password with an email reset token',
        description:
          'Exchanges the single-use token for a new password, removes TOTP and backup codes, revokes every session and recovery/email token, and does not create a session. The answer is 400 `invalid_token` for missing, expired or used links.',
        security: [],
        requestBody: jsonBody(ref('EmailResetConfirmRequest')),
        responses: {
          200: jsonResponse('Password changed.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('Mail is disabled or not configured.'),
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/email/verify/request': {
      post: {
        tags: ['Authentication'],
        operationId: 'requestEmailVerification',
        summary: 'Send an address verification email',
        description:
          'Sends a single-use link to `pendingContactEmail` or `contactEmail`. One letter per 60 seconds, five per 15 minutes and five per day per account, twenty per hour per IP; a new request revokes the previous token. Answers 503 `mail_disabled` / `mail_unavailable` when the channel is off.',
        responses: {
          200: jsonResponse(
            'Verification email queued.',
            ref('EmailVerifyQueued'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('Mail is disabled or not configured.'),
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/email/verify/confirm': {
      post: {
        tags: ['Authentication'],
        operationId: 'confirmEmailVerification',
        summary: 'Confirm an address with a single-use token',
        description:
          'Exchanges the token for a verified `contactEmail` and updates the unique email index. The token is burned; a link whose address changed no longer works. No session is created.',
        security: [],
        requestBody: jsonBody(ref('EmailVerifyConfirmRequest')),
        responses: {
          200: jsonResponse('Address confirmed.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          409: { $ref: '#/components/responses/Conflict' },
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/email/add': {
      post: {
        tags: ['Authentication'],
        operationId: 'addEmail',
        summary: 'Add a mail contact without changing the login',
        description:
          'Puts an address into `pendingContactEmail` and sends the verification link; the login and sign-in do not change. Requires the current password and, when enabled, a two-factor code. A verified address of another account answers `409 email_unavailable`; an account that already has a contact answers `409 email_exists`. The same 60-second / 5-per-15-minutes / 5-per-day limits as the verification request apply.',
        requestBody: jsonBody(ref('EmailAddRequest')),
        responses: {
          200: jsonResponse(
            'Verification email queued.',
            ref('EmailVerifyQueued'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          409: { $ref: '#/components/responses/Conflict' },
          429: { $ref: '#/components/responses/RateLimited' },
          503: errorResponse('Mail is disabled or not configured.'),
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/auth/email/remove': {
      post: {
        tags: ['Authentication'],
        operationId: 'removeEmail',
        summary: 'Remove the mail contact',
        description:
          'Clears `contactEmail`, pending fields, the email index, tokens and queued letters. Requires the current password and, when enabled, a current two-factor code. Works even when mail is disabled: this is a data-deletion right.',
        requestBody: jsonBody(ref('EmailRemoveRequest')),
        responses: {
          200: jsonResponse('Email removed.', ref('SimpleSuccess')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          429: { $ref: '#/components/responses/RateLimited' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/characters': {
      get: {
        tags: ['Characters'],
        operationId: 'listCharacters',
        summary: 'List own character sheets',
        description:
          'With `view=summary` returns only card fields (`id`, `name`, `systemId`, `updatedAt`); without it the full sheets are returned, including the server-owned `rev` (`0` for a legacy file). The list follows the order saved by `PUT /api/characters/order`; with no saved order, the most recently modified sheet comes first. The response carries an `ETag` and `Cache-Control: private, no-cache`: a repeated GET with a matching `If-None-Match` answers `304` without a body.',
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
          'Returns the stored sheet, including the server-owned `rev` (`0` for a legacy file without the field). The `ETag` hashes the body **without** `rev`, so a manual file edit or a restore from a backup changes the validator even when the counter did not move. `Cache-Control: private, no-cache`; a matching `If-None-Match` answers `304` without a body. Sub-paths (`/history`, `/share`, `/archive`) stay `no-store`.',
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
          'Returns summaries for both tabs of `/archive`: `archive` (manual) and `trash` (deleted, with `deletedAt`/`expiresAt`). Expired trash entries are cleaned lazily at most once an hour.',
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
    '/api/parties': {
      get: {
        tags: ['Parties'],
        operationId: 'listParties',
        summary: 'My parties',
        description:
          'Parties where the caller is a member. Active parties by default; `?archived=1` returns archived (read-only) parties. `PartyView` carries the caller role and counts, never uid.',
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
          200: jsonResponse('Parties of the caller.', ref('PartyListResponse')),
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
    '/api/parties/{id}': {
      get: {
        tags: ['Parties'],
        operationId: 'getParty',
        summary: 'Party card, roster and grants',
        description:
          'Members only (no membership answers `404`, not `403`). The GM receives every member and grant; a player receives the roster only when `playersSeeRoster` is on and only their own grants.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Party detail.', ref('PartyDetailView')),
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
          "Returns only the caller's own deleted parties (`ownerUid` in the trash metadata) that have not expired. The retention window is 14 days; expired entries are removed by the lazy trash cleanup.",
        responses: {
          200: jsonResponse('Trashed parties.', ref('PartyTrashListResponse')),
          401: { $ref: '#/components/responses/Unauthorized' },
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
          'Owner only. Clears `archivedAt` and the server-only `archivedBy`; grants, notes and invites stay intact and become writable again. The restore bumps `rev` like any write. Not the trash restore: a deleted party directory is restored by the operator.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Party restored.', ref('PartyResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse(
            'Only the owner-GM can restore the party (`gm_required`).',
          ),
          404: { $ref: '#/components/responses/NotFound' },
          409: errorResponse(
            'The party is not archived (`party_not_archived`).',
          ),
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
          'GM only. Returns `active: false` when there is no code or it expired/was exhausted. The common code is derived from the party id and the issue moment, so an active code comes back as `{displayable: true, code}`; a legacy code stays valid but answers `displayable: false` without `code`, and rotating is the only way to see it again.',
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
          400: errorResponse(
            '`invalid_id`: the invite id has the wrong shape.',
          ),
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
          'Members only. Returns member views and character cards without full sheets. The GM sees every grant; a player sees only their own grants plus NPCs with `visibleToPlayers`, and the member list only while `playersSeeRoster` is on. `available: false` marks a deleted/archived sheet or a blocked owner.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Roster.', ref('PartyRosterResponse')),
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
          'GM only. Notes live in their own `notes.json`; a player never receives them, not even an empty list (`403 gm_required`).',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('GM notes.', ref('PartyNoteListResponse')),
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
          'Members only. The GM sees every shared document; a player sees documents where `visibility` is `all` or lists their `memberId`. Filtering happens before the response is built. When `settings.playersSeeHandouts` is off, a player gets `403 handouts_disabled`.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Visible documents.', ref('PartyNoteListResponse')),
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
          'Members only. The GM receives `gmNotes`; a player receives the same session without that key. `attendance` holds member ids, never uids. When `settings.playersSeeJournal` is off, a player gets `403 journal_disabled`.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Sessions.', ref('PartyJournalResponse')),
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
    '/api/parties/{id}/scenes': {
      get: {
        tags: ['Parties'],
        operationId: 'listPartyScenes',
        summary: 'Scenes of a table',
        description:
          'GM only. Returns summaries (no primitives/tokens) ordered by `sceneOrder` (creation time for the rest) plus `activeSceneId` and `scenesRev`. A broken scene file is quarantined and skipped; a newer version is left untouched. Archived parties stay readable.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Scenes.', ref('SceneListResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required`.'),
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
      post: {
        tags: ['Parties'],
        operationId: 'createPartyScene',
        summary: 'Create a scene',
        description:
          'GM only. Defaults: 24×16 grid, 1 m cells, `stone-dark` background, empty primitives and tokens. The first scene — or one replacing a vanished active scene — becomes active. Limits: 50 scenes per table, 300 primitives, 64 tokens, 64 points per primitive, 600 points per scene, 1 MiB per scene file.',
        parameters: [paramRef('PartyId')],
        requestBody: jsonBody(ref('SceneCreateRequest')),
        responses: {
          201: jsonResponse('Scene created.', ref('SceneResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required` or `party_archived`.'),
          404: { $ref: '#/components/responses/NotFound' },
          409: errorResponse('`quota_exceeded` (`limit: scenes | bytes`).'),
          413: errorResponse('The request body is over 8 MiB.'),
        },
      },
    },
    '/api/parties/{id}/scenes/order': {
      put: {
        tags: ['Parties'],
        operationId: 'reorderPartyScenes',
        summary: 'Reorder scenes',
        description:
          'GM only. Persists the scene order used by the GM list (drag and drop). `ids` must contain every scene exactly once; a stale set answers `409 rev_mismatch`. Bumps `scenesRev`.',
        parameters: [paramRef('PartyId')],
        requestBody: jsonBody({
          type: 'object',
          required: ['ids'],
          additionalProperties: false,
          properties: {
            ids: {
              type: 'array',
              maxItems: 50,
              items: {
                type: 'string',
                pattern: '^sc_[0-9A-HJKMNP-TV-Z]{10}$',
              },
            },
          },
        }),
        responses: {
          200: jsonResponse('New order.', ref('SceneListResponse')),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required` or `party_archived`.'),
          404: { $ref: '#/components/responses/NotFound' },
          409: errorResponse('`rev_mismatch` — the scene set changed.'),
        },
      },
    },
    '/api/parties/{id}/scenes/{sceneId}': {
      get: {
        tags: ['Parties'],
        operationId: 'getPartyScene',
        summary: 'One scene, for the GM editor',
        description:
          'GM only. Returns the full scene, including hidden tokens: the display payload is a separate server-side allowlist and never reuses this response.',
        parameters: [paramRef('PartyId'), paramRef('SceneId')],
        responses: {
          200: jsonResponse('Scene.', ref('SceneResponse')),
          400: errorResponse('`invalid_id`.'),
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required`.'),
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        tags: ['Parties'],
        operationId: 'updatePartyScene',
        summary: 'Update a scene',
        description:
          'GM only. Requires `If-Match: <scene.rev>`; a mismatch answers `409 rev_mismatch` with the current revision. Omitted fields keep their values, `primitives`/`tokens` replace the whole list, and the merged scene is validated as a whole (a smaller grid cannot leave tokens outside).',
        parameters: [paramRef('PartyId'), paramRef('SceneId')],
        requestBody: jsonBody(ref('ScenePatchRequest')),
        responses: {
          200: jsonResponse('Scene updated.', ref('SceneResponse')),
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
        operationId: 'deletePartyScene',
        summary: 'Delete a scene',
        description:
          'GM only. Removing the active scene moves the display to the oldest remaining scene, or clears it when none is left.',
        parameters: [paramRef('PartyId'), paramRef('SceneId')],
        responses: {
          200: jsonResponse(
            'Scene deleted; active scene state returned.',
            ref('SceneDeleteResponse'),
          ),
          400: errorResponse('`invalid_id`.'),
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required` or `party_archived`.'),
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/parties/{id}/scenes/visible': {
      get: {
        tags: ['Parties'],
        operationId: 'listPlayerVisibleScenes',
        summary: 'Scenes the GM opened to players',
        description:
          'Any party member. Returns only scenes with `visibleToPlayers: true`, with the folder, the counts of visible shapes/tokens and the active scene id when the on-screen scene is opened; hidden tokens are neither returned nor counted — the players’ Scenes tab is a read-only gallery, not the GM editor.',
        parameters: [paramRef('PartyId')],
        responses: {
          200: jsonResponse('Visible scenes.', ref('PlayerSceneListResponse')),
          400: errorResponse('`invalid_id`.'),
          401: { $ref: '#/components/responses/Unauthorized' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/parties/{id}/scenes/visible/{sceneId}': {
      get: {
        tags: ['Parties'],
        operationId: 'getPlayerVisibleScene',
        summary: 'One scene opened to players',
        description:
          'Any party member. Answers with the public allowlist view of the scene: hidden tokens and NPC/enemy vitals without `showHp` are filtered server-side; no uids, notes or full sheets. An unopened, unknown or foreign scene answers the same `404`.',
        parameters: [paramRef('PartyId'), paramRef('SceneId')],
        responses: {
          200: jsonResponse('Visible scene.', ref('PlayerSceneResponse')),
          400: errorResponse('`invalid_id`.'),
          401: { $ref: '#/components/responses/Unauthorized' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/parties/{id}/active-scene': {
      put: {
        tags: ['Parties'],
        operationId: 'setPartyActiveScene',
        summary: 'Choose the scene on the display',
        description:
          'GM only. Sets `activeSceneId` (or clears it with `null`) and bumps `scenesRev`, which the TV polls; the party `rev`/`updatedAt` do not move, so scene switching does not reorder the table list or break an unrelated `If-Match`.',
        parameters: [paramRef('PartyId')],
        requestBody: jsonBody(ref('SceneActiveRequest')),
        responses: {
          200: jsonResponse(
            'Active scene state.',
            ref('SceneActiveStateResponse'),
          ),
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: errorResponse('`gm_required` or `party_archived`.'),
          404: { $ref: '#/components/responses/NotFound' },
          413: errorResponse('The request body is over 8 MiB.'),
        },
      },
    },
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
          'Public bearer endpoint for the TV screen: the `token` from the display link is the only credential. The response is an allowlist — party name/edition/last session, the active scene without hidden tokens, PC vitals from `partySummary`, visible NPC/enemy summaries only with `showHp: true` and a players-visible grant, and initiative rows of visible tokens. `ETag` is computed over the body, so polling answers `304` while nothing changed; every refusal (unknown, revoked, expired, archived, blocked owner) is the same `404`. Rate limited per IP; `no-store`, `noindex` and `no-referrer` headers.',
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
    '/api/export': {
      get: {
        tags: ['Import/Export'],
        operationId: 'exportCharacters',
        summary: 'Export sheets or tables in the portable format',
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
          'Creates new copies in the caller account: characters first, then owner tables with grants mapped to the new sheet ids. 3.0 files are still accepted; invites, display tokens and other members are not restored. A table file is limited to 8 MiB and a backup to 20 MiB.',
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
          200: jsonResponse(
            'Overview aggregates.',
            ref('AdminOverviewResponse'),
          ),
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
  },
};
