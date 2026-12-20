import { channel } from 'node:diagnostics_channel';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startHttpRequestLogging } from '@/lib/http-request-log';

/**
 * ─── LANDMARK: HTTP REQUEST LOG ────────────────────────────────────────────
 * `http.request` пишется по завершении ответа и несёт фактический статус
 * route handler'а (401/429/413/5xx), а не pass-through 200 прокси. Проверяем
 * подписку на канал Node, фильтры (health/статика), редакцию токенов в пути и
 * устойчивость к битому сообщению.
 */

const CHANNEL = 'http.server.response.finish';
const REQUEST_ID = 'req-12345678';

interface FakeRequest {
  url?: unknown;
  method?: unknown;
  headers?: Record<string, unknown>;
}

interface FakeResponse {
  statusCode?: unknown;
  getHeader?: (name: string) => unknown;
}

function emit(request: FakeRequest, response: FakeResponse): void {
  channel(CHANNEL).publish({ request, response });
}

function responseWith(
  statusCode: number,
  requestId?: string,
  getHeader?: (name: string) => unknown,
): FakeResponse {
  return {
    statusCode,
    getHeader:
      getHeader ??
      ((name: string) =>
        name.toLowerCase() === 'x-request-id' ? requestId : undefined),
  };
}

type LogSpy = { mock: { calls: unknown[][] } };

function loggedLines(spy: LogSpy): Array<Record<string, unknown>> {
  return spy.mock.calls.map(
    (call) => JSON.parse(call[0] as string) as Record<string, unknown>,
  );
}

describe('журнал http.request по завершении ответа', () => {
  let stop: (() => void) | undefined;
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    stop = startHttpRequestLogging();
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    vi.restoreAllMocks();
  });

  it('пишет фактический статус API: 401/429/413/500, а не pass-through 200', () => {
    const cases = [
      ['/api/auth', 'POST', 401],
      ['/api/auth', 'POST', 429],
      ['/api/characters', 'POST', 413],
      ['/api/characters', 'GET', 500],
    ] as const;
    for (const [url, method, status] of cases) {
      emit({ url, method, headers: {} }, responseWith(status, REQUEST_ID));
    }

    const lines = loggedLines(log);
    expect(lines).toHaveLength(cases.length);
    expect(lines.map((line) => [line.method, line.path, line.status])).toEqual(
      cases.map(([url, method, status]) => [method, url, status]),
    );
    for (const line of lines) {
      expect(line).toMatchObject({
        severity: 'info',
        event: 'http.request',
        requestId: REQUEST_ID,
      });
    }
  });

  it('не логирует health, статику и служебный /maintenance', () => {
    for (const url of [
      '/api/health',
      '/api/health?full=1',
      '/_next/static/chunks/app.js',
      '/_next/image?url=%2Ficon.png',
      '/_next/data/build/page.json',
      '/favicon.ico',
      '/maintenance',
      '/maintenance/anything',
    ]) {
      emit({ url, method: 'GET', headers: {} }, responseWith(200, REQUEST_ID));
    }

    expect(log).not.toHaveBeenCalled();
  });

  it('редактирует токены в пути и отбрасывает query', () => {
    for (const url of [
      '/display/SECRET-TOKEN?x=1',
      '/share/SECRET-TOKEN',
      '/join/ABCD1234',
      '/character/abc?tab=stats',
    ]) {
      emit({ url, method: 'GET', headers: {} }, responseWith(200, REQUEST_ID));
    }

    expect(loggedLines(log).map((line) => line.path)).toEqual([
      '/display/[token]',
      '/share/[token]',
      '/join/[code]',
      '/character/abc',
    ]);
  });

  it('берёт id из ответа, с запасным чтением заголовка запроса', () => {
    emit(
      { url: '/api/version', method: 'GET', headers: {} },
      responseWith(200, REQUEST_ID),
    );
    emit(
      {
        url: '/api/version',
        method: 'GET',
        headers: { 'x-request-id': 'req-from-request' },
      },
      { statusCode: 200 },
    );
    emit(
      {
        url: '/api/version',
        method: 'GET',
        headers: { 'x-request-id': 'req-from-request' },
      },
      responseWith(200, 'bad id!'),
    );

    expect(loggedLines(log).map((line) => line.requestId)).toEqual([
      REQUEST_ID,
      'req-from-request',
      'req-from-request',
    ]);
  });

  it('пропускает запросы без валидного request id и битые сообщения', () => {
    emit(
      { url: '/api/version', method: 'GET', headers: {} },
      responseWith(200),
    );
    emit(
      {
        url: '/api/version',
        method: 'GET',
        headers: { 'x-request-id': 'bad id!' },
      },
      { statusCode: 200 },
    );
    for (const message of [
      null,
      {},
      { request: {}, response: {} },
      {
        request: { url: '/api/version' },
        response: responseWith(200, REQUEST_ID),
      },
      {
        request: { url: '/api/version', method: 'GET' },
        response: { statusCode: '200', getHeader: () => REQUEST_ID },
      },
      {
        request: { url: '/api/version', method: 'GET' },
        response: {
          statusCode: 200,
          getHeader: () => {
            throw new Error('boom');
          },
        },
      },
    ]) {
      expect(() => channel(CHANNEL).publish(message)).not.toThrow();
    }

    expect(log).not.toHaveBeenCalled();
  });

  it('повторный запуск не дублирует подписку, остановка снимает её', () => {
    const secondStop = startHttpRequestLogging();
    emit(
      { url: '/api/version', method: 'GET', headers: {} },
      responseWith(200, REQUEST_ID),
    );
    expect(loggedLines(log)).toHaveLength(1);

    secondStop();
    emit(
      { url: '/api/version', method: 'GET', headers: {} },
      responseWith(200, REQUEST_ID),
    );
    expect(loggedLines(log)).toHaveLength(2);

    stop?.();
    stop = undefined;
    emit(
      { url: '/api/version', method: 'GET', headers: {} },
      responseWith(200, REQUEST_ID),
    );
    expect(loggedLines(log)).toHaveLength(2);
  });
});
