import { NextResponse, type NextRequest } from 'next/server';

import { createRequestId, logEvent, safeLogPath } from '@/lib/log';
import { csrfOriginRejected } from '@/lib/security/csrf';
import {
  DISPLAY_PAGE_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getSessionUid } from '@/lib/session';
import { readSiteSettingsCached } from '@/lib/site-settings';
import { readStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: PROXY (CSRF + MAINTENANCE) ──────────────────────────────────
 * Next 16 переименовал middleware в proxy; файл выполняется до route handler
 * и видит те же заголовки, поэтому проверка Origin живёт в одной точке, а не
 * копируется в каждый мутирующий роут.
 *
 * Здесь же — режим обслуживания: страницы для всех, кроме админа, уходят на
 * `/maintenance`, API отвечает 503. Вход и `/api/auth/*` остаются открытыми,
 * иначе админ не смог бы авторизоваться и включённое обслуживание запирало бы
 * сайт навсегда.
 *
 * GET/HEAD/OPTIONS не проверяются на CSRF: это чтение, CSRF для него
 * бессмыслен.
 */
const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Пути, доступные при обслуживании: вход, сам экран обслуживания и публичная
 * страница подключения `/connect`. Страница подключения статична и не ходит в
 * API; если бы maintenance уводил её на `/maintenance`, игроки не смогли бы
 * узнать LAN-адрес именно тогда, когда сервер обновляют.
 */
const MAINTENANCE_OPEN_PATHS = new Set(['/login', '/maintenance', '/connect']);

/** API, без которых не войти и не узнать версию сборки. */
const MAINTENANCE_OPEN_API = ['/api/auth/', '/api/version'];

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const requestId = createRequestId(request.headers.get('x-request-id'));
  const response = await handleRequest(request, requestId);

  response.headers.set('x-request-id', requestId);
  // Health-пробники ходят каждые несколько секунд; их шум не нужен в журнале
  // запросов, но заголовок для корреляции всё равно отдаём.
  if (request.nextUrl.pathname !== '/api/health') {
    logEvent('info', 'http.request', {
      requestId,
      method: request.method,
      path: safeLogPath(request.nextUrl.pathname),
      status: response.status,
    });
  }
  return response;
}

async function handleRequest(
  request: NextRequest,
  requestId: string,
): Promise<NextResponse> {
  if (MUTATION_METHODS.has(request.method)) {
    const rejected = guardCsrf(request);
    if (rejected) return rejected;
  }

  const maintenance = await maintenanceResponse(request, requestId);
  if (maintenance) return maintenance;

  const displayLimited = displayPageRateLimit(request);
  if (displayLimited) return displayLimited;

  return NextResponse.next({
    request: {
      headers: withRequestContext(
        request.headers,
        requestId,
        request.nextUrl.pathname,
      ),
    },
  });
}

/**
 * Страница ТВ-экрана без логина: резолв токена сканирует каталог столов, и
 * анонимный флуд по несуществующим ссылкам — это работа с диском на каждый
 * запрос. Лимит стоит в прокси, а не в самой странице: RSC-страница не умеет
 * отдать 429, а `notFound()` соврал бы про причину отказа. `Retry-After`
 * клиент-браузер уважает сам, ТВ-экран опрашивает API со своим лимитом.
 */
function displayPageRateLimit(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const { pathname } = request.nextUrl;
  if (!/^\/display\/[^/]+\/?$/.test(pathname)) return null;

  const decision = getAuthRateLimiter().check(
    rateLimitKey('display-page', request),
    DISPLAY_PAGE_RATE_LIMIT,
  );
  if (decision.allowed) return null;

  return new NextResponse('Too many requests', {
    status: 429,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'Retry-After': String(decision.retryAfterSeconds),
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function withRequestContext(
  source: Headers,
  requestId: string,
  pathname: string,
): Headers {
  const headers = new Headers(source);
  headers.set('x-request-id', requestId);
  // Root layout не получает params: путь нужен, чтобы выбрать срез словаря
  // (этап 3, Q14). Значение выставляет proxy, клиент его подменить не может.
  headers.set('x-dcs-pathname', pathname);
  return headers;
}

function guardCsrf(request: NextRequest): NextResponse | null {
  const rejected = csrfOriginRejected({
    origin: request.headers.get('origin'),
    secFetchSite: request.headers.get('sec-fetch-site'),
    host:
      request.headers.get('x-forwarded-host') ?? request.headers.get('host'),
    forwardedProto: request.headers.get('x-forwarded-proto'),
  });

  if (!rejected) return null;

  return NextResponse.json(
    {
      success: false,
      error: 'Cross-site request blocked.',
      reason: 'csrf_origin',
    },
    { status: 403, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * Экран обслуживания для всех, кроме админа. Настройки читаются с секундным
 * кэшем: при выключенном режиме (обычное состояние) это единственная работа,
 * которую делает прокси.
 */
async function maintenanceResponse(
  request: NextRequest,
  requestId: string,
): Promise<NextResponse | null> {
  const settings = await readSiteSettingsCached();
  if (!settings.access.maintenance) return null;

  const { pathname } = request.nextUrl;
  if (MAINTENANCE_OPEN_PATHS.has(pathname)) return null;
  if (MAINTENANCE_OPEN_API.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  // Админ проходит: иначе включённый режим нельзя выключить из UI.
  const uid = await getSessionUid(request);
  if (uid) {
    const user = await readStoredUser(uid);
    if (user?.role === 'admin') return null;
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      {
        success: false,
        error: 'The site is under maintenance.',
        reason: 'maintenance',
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': '120' },
      },
    );
  }

  return NextResponse.rewrite(new URL('/maintenance', request.url), {
    request: {
      headers: withRequestContext(
        request.headers,
        requestId,
        request.nextUrl.pathname,
      ),
    },
  });
}

export const config = {
  matcher: [
    '/api/:path*',
    // Страницы: мимо статики, служебных ассетов и самого экрана обслуживания.
    '/((?!_next/static|_next/image|_next/data|favicon.ico|maintenance|api/).*)',
  ],
};
