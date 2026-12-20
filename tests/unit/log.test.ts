import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createRequestId,
  isValidRequestId,
  logConsole,
  logError,
  logEvent,
  logFailure,
  logInfo,
  logWarn,
  safeLogPath,
  writeHuman,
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

  it('logInfo/logWarn/logError пишут JSON в свой поток', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    logInfo('test.info', { total: 2 });
    logWarn('test.warn', { total: 3 });
    logError('test.error', { total: 4 });

    expect(JSON.parse(log.mock.calls[0][0] as string)).toMatchObject({
      severity: 'info',
      event: 'test.info',
      total: 2,
    });
    expect(JSON.parse(warn.mock.calls[0][0] as string)).toMatchObject({
      severity: 'warn',
      event: 'test.warn',
      total: 3,
    });
    expect(JSON.parse(error.mock.calls[0][0] as string)).toMatchObject({
      severity: 'error',
      event: 'test.error',
      total: 4,
    });
  });

  it('logFailure кладёт ошибку в поле error и не даёт перекрыть её', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logFailure(
      'test.failed',
      Object.assign(new Error('boom'), { code: 'EIO' }),
      { uid: 'user-1', token: 'secret', error: 'not-an-error' },
    );
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      severity: 'error',
      event: 'test.failed',
      uid: 'user-1',
      token: '[redacted]',
      error: { name: 'Error', message: 'boom', code: 'EIO' },
    });
  });

  it('logConsole раскладывает message/error/details и редактирует вложенные поля', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    logConsole('error', 'test.console', 'boom:', new Error('cause'), {
      token: 'abc',
    });
    logConsole('warn', 'test.console.extra', 'msg', 42);
    logConsole('info', 'test.console.error_only', new Error('only'));
    logConsole('info', 'test.console.bare');

    expect(JSON.parse(errorSpy.mock.calls[0][0] as string)).toMatchObject({
      severity: 'error',
      event: 'test.console',
      message: 'boom:',
      error: { name: 'Error', message: 'cause' },
      details: [{ token: '[redacted]' }],
    });
    expect(JSON.parse(warnSpy.mock.calls[0][0] as string)).toMatchObject({
      severity: 'warn',
      event: 'test.console.extra',
      message: 'msg',
      details: [42],
    });
    expect(JSON.parse(logSpy.mock.calls[0][0] as string)).toMatchObject({
      severity: 'info',
      event: 'test.console.error_only',
      error: { name: 'Error', message: 'only' },
    });
    expect(JSON.parse(logSpy.mock.calls[1][0] as string)).toEqual({
      ts: expect.any(String),
      severity: 'info',
      event: 'test.console.bare',
    });
  });

  it('поля события не переопределяют ts/severity/event', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    logEvent('info', 'test.meta', {
      ts: 'fake',
      severity: 'error',
      event: 'fake.event',
      nested: { ok: true },
    });
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      severity: 'info',
      event: 'test.meta',
      nested: { ok: true },
    });
    expect(line.ts).not.toBe('fake');
  });

  it('сериализует Date/BigInt/функции/циклы и ловит исключение геттера', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const shared = { id: 'same' };
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic.self = cyclic;
    const arrayCycle: unknown[] = [];
    arrayCycle.push(arrayCycle);
    const bad = {
      get explode(): string {
        throw new Error('getter failed');
      },
    };
    const withToJSON = {
      toJSON() {
        throw new Error('toJSON must not run');
      },
    };
    const withProto = JSON.parse(
      '{"__proto__":{"polluted":true},"safe":1}',
    ) as Record<string, unknown>;

    logEvent('info', 'test.exotic', {
      at: new Date('2026-12-20T10:00:00.000Z'),
      big: BigInt(42),
      fn: function sample() {},
      cyclic,
      arrayCycle,
      first: shared,
      second: shared,
      bad,
      withToJSON,
      withProto,
      accounts: [{ email: 'user@example.org', token: 'abc' }],
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line.at).toBe('2026-12-20T10:00:00.000Z');
    expect(line.big).toBe('42');
    expect(line.fn).toBe('[function sample]');
    expect(line.cyclic).toEqual({ name: 'root', self: '[circular]' });
    expect(line.arrayCycle).toEqual(['[circular]']);
    // Одинаковый объект в соседних полях — не цикл: сериализуется дважды.
    expect(line.first).toEqual({ id: 'same' });
    expect(line.second).toEqual({ id: 'same' });
    expect(line.bad).toEqual({ explode: '[unserializable]' });
    expect(line.withToJSON).toEqual({ toJSON: '[function toJSON]' });
    // Ключ `__proto__` из данных остаётся полем и не загрязняет прототип.
    expect(JSON.stringify(line.withProto)).toBe(
      '{"__proto__":{"polluted":true},"safe":1}',
    );
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(line.accounts).toEqual([
      { email: '[redacted]', token: '[redacted]' },
    ]);
  });

  it('падение сериализации не роняет запись: fallback остаётся валидным JSON', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('no keys');
        },
      },
    ) as Record<string, unknown>;

    expect(() => logEvent('error', 'test.fallback', hostile)).not.toThrow();
    const line = JSON.parse(spy.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      severity: 'error',
      event: 'test.fallback',
      serializationError: '[unserializable]',
    });
    expect(line.ts).toEqual(expect.any(String));
  });

  it('writeHuman пишет человекочитаемый текст в stdout, а не JSON', () => {
    const write = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    writeHuman('┌ banner');
    writeHuman('line\n');

    expect(write.mock.calls.map((call) => String(call[0]))).toEqual([
      '┌ banner\n',
      'line\n',
    ]);
    expect(log).not.toHaveBeenCalled();
  });

  it('writeHuman без process.stdout откатывается на console', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('process', undefined);
    try {
      writeHuman('fallback');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(log).toHaveBeenCalledWith('fallback');
  });
});
