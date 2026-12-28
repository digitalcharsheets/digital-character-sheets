import { API_VERSION } from '@/lib/api-version';

import { adminPaths, adminSchemas } from './admin';
import { authPaths } from './auth-paths';
import { authSchemas } from './auth-schemas';
import { charactersPaths, charactersSchemas } from './characters';
import { commonParameters, commonPaths, commonSchemas } from './common';
import { displayPaths, displaySchemas } from './display';
import { errorResponse, GAME_TITLES, jsonContent, ref } from './helpers';
import { layoutPaths, layoutSchemas } from './layout';
import { livePaths, liveSchemas } from './live';
import { scenePaths, sceneSchemas } from './scene';
import { tablesPaths } from './tables-paths';
import { tablesSchemas } from './tables-schemas';
import { transferPaths, transferSchemas } from './transfer';

/**
 * ─── LANDMARK: OPENAPI DOCUMENT ────────────────────────────────────────────
 * Источник истины для /api/docs и /api/openapi.json. Документ разрезан по
 * доменам: meta и общие части — здесь, пути и схемы доменов — в
 * `./{auth,characters,tables,scene,display,admin,transfer}.ts`.
 * tests/unit/openapi-equivalence.test.ts держит канонический хэш документа,
 * поэтому сборка не может молча потерять домен или изменить контракт.
 */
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
        'Portable JSON export in the current format and import of current-format exports. Legacy Firestore data and old export formats are not accepted by the runtime API.',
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
  servers: [{ url: '/', description: 'Same origin (relative URLs)' }],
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
    parameters: commonParameters,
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
      ...commonSchemas,
      ...authSchemas,
      ...charactersSchemas,
      ...tablesSchemas,
      ...sceneSchemas,
      ...layoutSchemas,
      ...liveSchemas,
      ...displaySchemas,
      ...adminSchemas,
      ...transferSchemas,
    },
  },
  paths: {
    ...commonPaths,
    ...authPaths,
    ...charactersPaths,
    ...tablesPaths,
    ...scenePaths,
    ...layoutPaths,
    ...livePaths,
    ...displayPaths,
    ...adminPaths,
    ...transferPaths,
  },
};
