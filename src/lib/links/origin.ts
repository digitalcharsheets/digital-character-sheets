// src/lib/links/origin.ts
import { joinPath } from '@/lib/routes';

/**
 * ─── LANDMARK: LINK ORIGIN (CLIENT-SAFE) ───────────────────────────────────
 * Общая точка для ссылок приглашений, экрана и гостевого доступа. Origin
 * приходит с сервера (`PublicInstanceConfig.links.origin`,
 * `src/lib/links/server-origin.ts`): иначе мастер, открывший админку по
 * `http://localhost:3000`, рассылает игрокам `localhost`, и ссылка не
 * открывается с телефона. `window.location.origin` — только запасной вариант
 * для окружений без провайдера (тесты/изолированный рендер).
 *
 * Здесь нет `node:*` и серверных API: модуль попадает в клиентский бандл.
 */

/** Привести абсолютный http(s)-URL к origin; мусор и не-http схемы — `''`. */
export function normalizeLinkOrigin(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.origin;
  } catch {
    return '';
  }
}

/**
 * Origin для ссылок: серверный (из layout) важнее `fallbackOrigin`, затем
 * `window.location.origin` в браузере. Возвращает `''`, если ничего валидного
 * нет — вызывающий код сам решает, показать путь или пустую строку.
 */
function resolveLinkOrigin(
  configuredOrigin: string | null | undefined,
  fallbackOrigin?: string | null,
): string {
  const configured = normalizeLinkOrigin(configuredOrigin);
  if (configured) return configured;
  if (fallbackOrigin !== undefined && fallbackOrigin !== null) {
    return normalizeLinkOrigin(fallbackOrigin);
  }
  return normalizeLinkOrigin(
    typeof window === 'undefined' ? '' : window.location.origin,
  );
}

/** Ссылка приглашения: `<origin>/join/<code>`. */
export function buildInviteLink(
  configuredOrigin: string | null | undefined,
  code: string,
): string {
  if (!code) return '';
  const origin = resolveLinkOrigin(configuredOrigin);
  return origin ? `${origin}${joinPath(code)}` : joinPath(code);
}

/** Абсолютная ссылка на маршрут приложения; без origin — сам маршрут. */
function buildRouteLink(
  configuredOrigin: string | null | undefined,
  path: string | null | undefined,
): string {
  const route = (path ?? '').trim();
  if (!route) return '';
  const origin = resolveLinkOrigin(configuredOrigin);
  if (!origin) return route;
  return `${origin}${route.startsWith('/') ? route : `/${route}`}`;
}

/** Ссылка экрана стола: `<origin><path>`; пустой путь — пустая строка. */
export function buildDisplayLink(
  configuredOrigin: string | null | undefined,
  path: string | null | undefined,
): string {
  return buildRouteLink(configuredOrigin, path);
}

/** Ссылка гостевого доступа: `<origin>/share/<token>` или готовый путь. */
export function buildShareLink(
  configuredOrigin: string | null | undefined,
  path: string | null | undefined,
): string {
  return buildRouteLink(configuredOrigin, path);
}
