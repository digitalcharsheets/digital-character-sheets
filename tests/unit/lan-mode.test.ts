import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * Предупреждение о LAN-режиме в `register()`.
 *
 * Тяжёлые шаги startup замоканы: проверяется только связка «валидация
 * окружения → одно событие `lan_mode` в журнале → запуск обслуживания», без
 * реального data-dir и файловых операций.
 */
const startupMaintenance = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock('@/lib/security/totp', () => ({ validateTotpKeyConfig: () => {} }));
vi.mock('@/lib/startup', () => ({
  runStartupMaintenance: startupMaintenance,
}));
vi.mock('@/lib/mail/worker', () => ({ startMailWorker: () => {} }));
vi.mock('@/lib/memory-watchdog', () => ({ startMemoryWatchdog: () => {} }));

let dataDir = '';

beforeEach(() => {
  dataDir = useTempDataDir();
  startupMaintenance.mockClear();
  vi.resetModules();
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('DCS_LAN', '');
  vi.stubEnv('DCS_EDGE', '');
  vi.stubEnv('DCS_COOKIE_SECURE', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

type LogEntry = Record<string, unknown>;

function parseWarnCalls(calls: unknown[][]): LogEntry[] {
  return calls
    .map(([line]) => {
      try {
        return JSON.parse(String(line)) as LogEntry;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is LogEntry => entry !== null);
}

function lanEvents(calls: unknown[][]): LogEntry[] {
  return parseWarnCalls(calls).filter((entry) => entry.event === 'lan_mode');
}

describe('register(): предупреждение о LAN-режиме', () => {
  it('DCS_LAN=1 пишет ровно одно событие lan_mode до startup', async () => {
    vi.stubEnv('DCS_LAN', '1');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = await import('@/instrumentation');

    await register();
    // Повторный вызов не должен дублировать предупреждение в журнале.
    await register();

    const events = lanEvents(warnSpy.mock.calls);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      severity: 'warn',
      event: 'lan_mode',
      edge: 'local',
      tls: 'none',
      trust: 'trusted-network-only',
    });
    // В полях нет cookie-флагов и секретов.
    expect(Object.keys(events[0]).join(' ')).not.toMatch(/cookie|secret/i);
    expect(startupMaintenance).toHaveBeenCalledTimes(2);
  });

  it('явный DCS_EDGE=proxy попадает в предупреждение при DCS_LAN=1', async () => {
    vi.stubEnv('DCS_LAN', '1');
    vi.stubEnv('DCS_EDGE', 'proxy');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = await import('@/instrumentation');

    await register();

    const events = lanEvents(warnSpy.mock.calls);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ edge: 'proxy' });
    expect(startupMaintenance).toHaveBeenCalledTimes(1);
  });

  it('без DCS_LAN предупреждения нет', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = await import('@/instrumentation');

    await register();

    expect(lanEvents(warnSpy.mock.calls)).toEqual([]);
    expect(startupMaintenance).toHaveBeenCalledTimes(1);
  });

  it('конфликт DCS_LAN и DCS_COOKIE_SECURE останавливает старт до предупреждения', async () => {
    vi.stubEnv('DCS_LAN', '1');
    vi.stubEnv('DCS_COOKIE_SECURE', '1');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { register } = await import('@/instrumentation');

    await expect(register()).rejects.toThrow(/DCS_LAN/);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(startupMaintenance).not.toHaveBeenCalled();
  });
});
