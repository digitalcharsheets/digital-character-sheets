import diagnosticsChannel from 'node:diagnostics_channel';

import { isValidRequestId, logEvent, safeLogPath } from './log';

/**
 * ─── LANDMARK: HTTP REQUEST LOG ─────────────────────────────────────────────
 * `http.request` пишется по завершении HTTP-ответа, а не в `proxy.ts`: прокси
 * видит только pass-through `NextResponse.next()` со статусом 200, тогда как
 * фактический статус (401/403/413/429/5xx) выставляет route handler позже.
 *
 * Источник — встроенный канал Node `http.server.response.finish`: он приходит
 * уже после отправки ответа, поэтому `response.statusCode` — настоящий. Request
 * id берём из ответа (его ставит proxy и валидирует `createRequestId`), с
 * запасным чтением заголовка запроса: Next переносит туда значение middleware.
 * Запросы без id (статика вне matcher'а proxy) и `/api/health` не логируются,
 * чтобы health-проба не засоряла журнал.
 *
 * Обработчик канала синхронный, а исключение в нём Node превращает в
 * `uncaughtException`; поэтому тело обёрнуто в try/catch — сбой логирования не
 * должен ронять запрос и процесс.
 */
const CHANNEL = 'http.server.response.finish';
const LOGGER_KEY = Symbol.for('dcs.http.response.log');

interface FinishMessage {
  request?: {
    url?: unknown;
    method?: unknown;
    headers?: Record<string, unknown>;
  };
  response?: {
    statusCode?: unknown;
    getHeader?: (name: string) => unknown;
  };
}

function headerValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : undefined;
  }
  return typeof value === 'string' ? value : undefined;
}

function pathnameOf(url: unknown): string {
  if (typeof url !== 'string' || url === '') return '/';
  try {
    return new URL(url, 'http://localhost').pathname || '/';
  } catch {
    return url.split('?')[0] || '/';
  }
}

/** Те же исключения, что у matcher'а proxy: статика и health не логируются. */
function isLoggablePath(pathname: string): boolean {
  if (pathname === '/api/health') return false;
  if (/^\/_next\/(?:static|image|data)(?:\/|$)/.test(pathname)) return false;
  return (
    pathname !== '/favicon.ico' &&
    pathname !== '/maintenance' &&
    !pathname.startsWith('/maintenance/')
  );
}

function logFinish(message: unknown): void {
  if (!message || typeof message !== 'object') return;
  const { request, response } = message as FinishMessage;
  if (!request || !response) return;

  const method = typeof request.method === 'string' ? request.method : '';
  const status = response.statusCode;
  if (!method || typeof status !== 'number' || !Number.isInteger(status)) {
    return;
  }

  const pathname = pathnameOf(request.url);
  if (!isLoggablePath(pathname)) return;

  const responseId =
    typeof response.getHeader === 'function'
      ? headerValue(response.getHeader('x-request-id'))
      : undefined;
  const requestId = [
    responseId,
    headerValue(request.headers?.['x-request-id']),
  ].find(isValidRequestId);
  if (!requestId) return;

  logEvent('info', 'http.request', {
    requestId: requestId.trim(),
    method,
    path: safeLogPath(pathname),
    status,
  });
}

/**
 * Подписаться на завершение HTTP-ответов. Повторный вызов (HMR, тесты) ничего
 * не делает; возвращённая функция снимает подписку.
 */
export function startHttpRequestLogging(): () => void {
  const globalStore = globalThis as Record<symbol, unknown>;
  if (globalStore[LOGGER_KEY]) return () => {};

  const onFinish = (message: unknown) => {
    try {
      logFinish(message);
    } catch {
      // Логирование запроса не должно влиять на ответ и ронять процесс.
    }
  };
  diagnosticsChannel.subscribe(CHANNEL, onFinish);
  globalStore[LOGGER_KEY] = onFinish;

  return () => {
    diagnosticsChannel.unsubscribe(CHANNEL, onFinish);
    if (globalStore[LOGGER_KEY] === onFinish) delete globalStore[LOGGER_KEY];
  };
}
