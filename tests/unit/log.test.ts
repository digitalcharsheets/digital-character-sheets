import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createRequestId,
  isValidRequestId,
  logEvent,
  safeLogPath,
} from '@/lib/log';

/**
 * ─── LANDMARK: STRUCTURED LOG ──────────────────────────────────────────────
 * Одна строка = один JSON, request id проходит только в безопасной форме,
 * секреты и email не попадают в журнал.
 */
describe('structured log', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('скрывает токены и коды приглашений в пути журнала', () => {
    expect(safeLogPath('/share/secret-token')).toBe('/share/[token]');
    expect(safeLogPath('/share/secret-token/extra')).toBe(
      '/share/[token]/extra',
    );
    expect(safeLogPath('/display/ABCDEFGHIJKLMNOP')).toBe('/display/[token]');
    expect(safeLogPath('/api/display/ABCDEFGHIJKLMNOP')).toBe(
      '/api/display/[token]',
    );
    expect(safeLogPath('/join/ABCD1234')).toBe('/join/[code]');
    expect(safeLogPath('/character/abc')).toBe('/character/abc');
    // Сами разделы без токена — не секрет.
    expect(safeLogPath('/display')).toBe('/display');
    expect(safeLogPath('/join')).toBe('/join');
  });

  it('принимает валидный request id и создаёт UUID вместо мусора', () => {
    expect(createRequestId('req-12345678')).toBe('req-12345678');
    expect(createRequestId('bad id!')).match(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(createRequestId(null)).not.toBe(createRequestId(null));
  });

  it('валидирует request id для журнала ответа без подмены', () => {
    expect(isValidRequestId('req-12345678')).toBe(true);
    expect(isValidRequestId('  req-12345678  ')).toBe(true);
    expect(isValidRequestId('short')).toBe(false);
    expect(isValidRequestId('bad id!')).toBe(false);
    expect(isValidRequestId(undefined)).toBe(false);
  });

  it('пишет JSON и редактирует секреты и email', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logEvent('info', 'test.event', {
      requestId: 'req-12345678',
      password: 'hunter2',
      email: 'user@example.org',
      nested: { token: 'abc' },
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      severity: 'info',
      event: 'test.event',
      requestId: 'req-12345678',
      password: '[redacted]',
      email: '[redacted]',
    });
    expect(line.ts).toEqual(expect.any(String));
    expect(line.nested.token).toBe('[redacted]');
  });

  it('сериализует ошибку без стека и с кодом', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logEvent('error', 'test.error', {
      error: Object.assign(new Error('boom'), { code: 'EIO' }),
    });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.error).toEqual({
      name: 'Error',
      message: 'boom',
      code: 'EIO',
    });
  });
});
