import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  EnvConfigError,
  getMemoryWarnBytes,
  getMinFreeBytes,
  MIN_FREE_BYTES_DEFAULT,
  parseBooleanFlag,
  parseRuntimeEnv,
  resolveEdgeMode,
  validateRuntimeEnv,
} from '@/lib/env';

/**
 * ─── LANDMARK: RUNTIME ENV ──────────────────────────────────────────────────
 * Схема должна ловить опечатки в `DCS_*` до старта сервера, но не требовать
 * необязательные переменные и не трогать `process.env` в тестах.
 */

const base: Record<string, string | undefined> = {};

describe('runtime env', () => {
  it('пустое окружение допустимо: всё необязательное', () => {
    expect(parseRuntimeEnv(base)).toEqual({});
  });

  it('принимает валидные значения', () => {
    const env = parseRuntimeEnv({
      DCS_DATA_DIR: '/var/lib/dcs',
      DCS_HISTORY_MAX_BYTES: '1048576',
      DCS_MEMORY_WARN_BYTES: '671088640',
      DCS_MIN_FREE_BYTES: '134217728',
      DCS_COOKIE_SECURE: '1',
      DCS_PUBLIC_URL: 'https://dcs.example.org',
      DCS_ADMIN_USERNAME: 'admin',
      DCS_GIT_COMMIT: 'A1B2C3D',
      DCS_GIT_BRANCH: 'main',
      DCS_BUILD_DATE: '2026-12-05T00:00:00Z',
      DCS_CONFIG: '{"instance":{"publicUrl":"https://dcs.example.org"}}',
      DCS_CONFIG_PATH: './dcs.config.json',
      DCS_TOTP_KEY: Buffer.alloc(32, 1).toString('base64'),
      DCS_INVITE_KEY: Buffer.alloc(32, 2).toString('base64'),
    });

    expect(env.DCS_HISTORY_MAX_BYTES).toBe(1048576);
    expect(env.DCS_GIT_COMMIT).toBe('A1B2C3D');
  });

  it('пустые строки считаются незаданными', () => {
    const env = parseRuntimeEnv({
      DCS_DATA_DIR: '   ',
      DCS_HISTORY_MAX_BYTES: '',
      DCS_COOKIE_SECURE: '',
    });
    expect(env.DCS_DATA_DIR).toBeUndefined();
    expect(env.DCS_HISTORY_MAX_BYTES).toBeUndefined();
    expect(env.DCS_COOKIE_SECURE).toBeUndefined();
  });

  it('принимает DCS_LAN и DCS_EDGE в допустимых значениях', () => {
    expect(parseRuntimeEnv({ DCS_LAN: '1' }).DCS_LAN).toBe('1');
    expect(parseRuntimeEnv({ DCS_LAN: '0' }).DCS_LAN).toBe('0');
    expect(parseRuntimeEnv({ DCS_EDGE: 'local' }).DCS_EDGE).toBe('local');
    expect(parseRuntimeEnv({ DCS_EDGE: 'proxy' }).DCS_EDGE).toBe('proxy');
    expect(parseRuntimeEnv({ DCS_LAN: '1', DCS_EDGE: 'proxy' }).DCS_EDGE).toBe(
      'proxy',
    );
  });

  it('пустые DCS_LAN и DCS_EDGE считаются незаданными', () => {
    const env = parseRuntimeEnv({ DCS_LAN: '', DCS_EDGE: '   ' });
    expect(env.DCS_LAN).toBeUndefined();
    expect(env.DCS_EDGE).toBeUndefined();
  });

  it('падает на невалидных DCS_LAN и DCS_EDGE', () => {
    for (const value of ['yes', 'true', '2', '01']) {
      expect(() => parseRuntimeEnv({ DCS_LAN: value })).toThrow(EnvConfigError);
    }
    for (const value of ['direct', 'LOCAL', 'local ']) {
      expect(() => parseRuntimeEnv({ DCS_EDGE: value })).toThrow(
        EnvConfigError,
      );
    }
  });

  it('падает на нечисловом пороге watchdog памяти', () => {
    expect(() => parseRuntimeEnv({ DCS_MEMORY_WARN_BYTES: '512MB' })).toThrow(
      EnvConfigError,
    );
    expect(() => parseRuntimeEnv({ DCS_MEMORY_WARN_BYTES: '0' })).toThrow(
      EnvConfigError,
    );
  });

  it('порог watchdog по умолчанию 640 MiB и ниже MemoryHigh юнита', () => {
    const warning = getMemoryWarnBytes({});
    expect(warning).toBe(640 * 1024 * 1024);
    expect(warning).toBeLessThan(768 * 1024 * 1024);
    expect(getMemoryWarnBytes({ DCS_MEMORY_WARN_BYTES: '1048576' })).toBe(
      1048576,
    );
  });

  it('порог свободного места: дефолт 64 MiB, override и отказ на опечатке', () => {
    expect(MIN_FREE_BYTES_DEFAULT).toBe(64 * 1024 * 1024);
    expect(getMinFreeBytes({})).toBe(64 * 1024 * 1024);
    expect(getMinFreeBytes({ DCS_MIN_FREE_BYTES: '134217728' })).toBe(
      134217728,
    );
    expect(() => parseRuntimeEnv({ DCS_MIN_FREE_BYTES: '64MB' })).toThrow(
      EnvConfigError,
    );
    expect(() => parseRuntimeEnv({ DCS_MIN_FREE_BYTES: '0' })).toThrow(
      EnvConfigError,
    );
    expect(() => getMinFreeBytes({ DCS_MIN_FREE_BYTES: '-1' })).toThrow(
      EnvConfigError,
    );
  });

  it('падает на нечисловом лимите истории', () => {
    expect(() => parseRuntimeEnv({ DCS_HISTORY_MAX_BYTES: '2MB' })).toThrow(
      EnvConfigError,
    );

    try {
      parseRuntimeEnv({ DCS_HISTORY_MAX_BYTES: '2MB' });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      expect((error as EnvConfigError).issues.join('\n')).toContain(
        'DCS_HISTORY_MAX_BYTES',
      );
    }
  });

  it('падает на нечисловом лимите истории: ноль и отрицательное', () => {
    expect(() => parseRuntimeEnv({ DCS_HISTORY_MAX_BYTES: '0' })).toThrow(
      EnvConfigError,
    );
    expect(() => parseRuntimeEnv({ DCS_HISTORY_MAX_BYTES: '-1' })).toThrow(
      EnvConfigError,
    );
  });

  it('запрещает одновременно Secure и Insecure cookie', () => {
    try {
      parseRuntimeEnv({
        DCS_COOKIE_SECURE: '1',
        DCS_COOKIE_INSECURE: '1',
      });
      throw new Error('ожидалась ошибка');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      expect((error as EnvConfigError).issues.join('\n')).toContain(
        'DCS_COOKIE_INSECURE',
      );
    }
  });

  it('падает на битом TOTP-ключе', () => {
    expect(() => parseRuntimeEnv({ DCS_TOTP_KEY: 'not-base64' })).toThrow(
      EnvConfigError,
    );
    expect(() =>
      parseRuntimeEnv({ DCS_TOTP_KEY: Buffer.alloc(16).toString('base64') }),
    ).toThrow(EnvConfigError);
  });

  it('падает на битом ключе приглашений', () => {
    expect(() => parseRuntimeEnv({ DCS_INVITE_KEY: 'not-base64' })).toThrow(
      EnvConfigError,
    );
    expect(() =>
      parseRuntimeEnv({ DCS_INVITE_KEY: Buffer.alloc(16).toString('base64') }),
    ).toThrow(EnvConfigError);
  });

  it('падает на невалидном URL и JSON конфиге', () => {
    expect(() =>
      parseRuntimeEnv({ DCS_PUBLIC_URL: 'ftp://example.org' }),
    ).toThrow(EnvConfigError);
    expect(() => parseRuntimeEnv({ DCS_CONFIG: '{not-json' })).toThrow(
      EnvConfigError,
    );
  });

  it('падает на невалидном commit', () => {
    expect(() => parseRuntimeEnv({ DCS_GIT_COMMIT: 'not-a-sha' })).toThrow(
      EnvConfigError,
    );
  });

  it('запрещает LAN-режим с Secure-cookie', () => {
    try {
      parseRuntimeEnv({ DCS_LAN: '1', DCS_COOKIE_SECURE: '1' });
      throw new Error('ожидалась ошибка');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvConfigError);
      const issues = (error as EnvConfigError).issues.join('\n');
      expect(issues).toContain('DCS_LAN');
      expect(issues).toContain('DCS_COOKIE_SECURE');
      expect(issues).toContain('HTTP');
    }
  });

  it('LAN-режим совместим с DCS_COOKIE_INSECURE, а DCS_LAN=0 — с Secure', () => {
    expect(
      parseRuntimeEnv({ DCS_LAN: '1', DCS_COOKIE_INSECURE: '1' }),
    ).toMatchObject({ DCS_LAN: '1', DCS_COOKIE_INSECURE: '1' });
    expect(
      parseRuntimeEnv({ DCS_LAN: '0', DCS_COOKIE_SECURE: '1' })
        .DCS_COOKIE_SECURE,
    ).toBe('1');
  });
});

describe('resolveEdgeMode', () => {
  it('по умолчанию proxy: без LAN и без явного DCS_EDGE', () => {
    expect(resolveEdgeMode({})).toBe('proxy');
    expect(resolveEdgeMode({ DCS_LAN: '0' })).toBe('proxy');
    expect(resolveEdgeMode({ DCS_LAN: '', DCS_EDGE: '' })).toBe('proxy');
  });

  it('DCS_LAN=1 включает local, если DCS_EDGE не задан', () => {
    expect(resolveEdgeMode({ DCS_LAN: '1' })).toBe('local');
    expect(resolveEdgeMode({ DCS_LAN: '1', DCS_EDGE: '' })).toBe('local');
  });

  it('явный DCS_EDGE важнее LAN-умолчания', () => {
    expect(resolveEdgeMode({ DCS_LAN: '1', DCS_EDGE: 'proxy' })).toBe('proxy');
    expect(resolveEdgeMode({ DCS_LAN: '1', DCS_EDGE: 'local' })).toBe('local');
    expect(resolveEdgeMode({ DCS_EDGE: 'local' })).toBe('local');
    expect(resolveEdgeMode({ DCS_EDGE: 'proxy' })).toBe('proxy');
  });

  it('невалидный DCS_EDGE не считается явным', () => {
    // На старте такое значение отсекает validateRuntimeEnv; резолвер лишь
    // не даёт ему приоритета над LAN-умолчанием.
    expect(resolveEdgeMode({ DCS_EDGE: 'direct' })).toBe('proxy');
    expect(resolveEdgeMode({ DCS_LAN: '1', DCS_EDGE: 'direct' })).toBe('local');
  });
});

describe('логические флаги', () => {
  it('DCS_SERVER_DERIVE принимает boolean-формы и отвергает мусор', () => {
    for (const value of ['1', 'true', 'TRUE', 'on', 'yes', ' true ']) {
      expect(
        parseRuntimeEnv({ DCS_SERVER_DERIVE: value }).DCS_SERVER_DERIVE,
        value,
      ).toBe(true);
    }
    for (const value of ['0', 'false', 'FALSE', 'off', 'no', ' off ']) {
      expect(
        parseRuntimeEnv({ DCS_SERVER_DERIVE: value }).DCS_SERVER_DERIVE,
        value,
      ).toBe(false);
    }
    expect(
      parseRuntimeEnv({ DCS_SERVER_DERIVE: '   ' }).DCS_SERVER_DERIVE,
    ).toBeUndefined();
    for (const value of ['maybe', '2', 'enabled']) {
      expect(
        () => parseRuntimeEnv({ DCS_SERVER_DERIVE: value }),
        value,
      ).toThrow(EnvConfigError);
    }
  });

  it('DCS_QUIET_ADMIN_CREDS и DCS_CONNECT_URL входят в схему', () => {
    expect(
      parseRuntimeEnv({ DCS_QUIET_ADMIN_CREDS: 'true' }).DCS_QUIET_ADMIN_CREDS,
    ).toBe(true);
    expect(
      parseRuntimeEnv({ DCS_QUIET_ADMIN_CREDS: 'off' }).DCS_QUIET_ADMIN_CREDS,
    ).toBe(false);
    expect(() =>
      parseRuntimeEnv({ DCS_QUIET_ADMIN_CREDS: 'sometimes' }),
    ).toThrow(EnvConfigError);
    expect(
      parseRuntimeEnv({ DCS_CONNECT_URL: 'http://192.168.1.20:3000' })
        .DCS_CONNECT_URL,
    ).toBe('http://192.168.1.20:3000');
  });

  it('parseBooleanFlag: неизвестное значение даёт fallback', () => {
    expect(parseBooleanFlag(undefined, true)).toBe(true);
    expect(parseBooleanFlag('', false)).toBe(false);
    expect(parseBooleanFlag(' off ', true)).toBe(false);
    expect(parseBooleanFlag('YES', false)).toBe(true);
    expect(parseBooleanFlag('maybe', true)).toBe(true);
    expect(parseBooleanFlag('maybe', false)).toBe(false);
  });
});

describe('неизвестные DCS_*', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('опечатка в имени не игнорируется молча: предупреждение на старте', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() =>
      validateRuntimeEnv({
        DCS_DATA_DIR: '/tmp/dcs',
        DCS_DATA_DIRR: '/tmp/other',
        DCS_BACKUP_DIR: '/backup',
        DCS_APP_DIR: '/app',
        DCS_STAND_URL: 'http://stand',
      }),
    ).not.toThrow();

    expect(warn).toHaveBeenCalledTimes(1);
    const entry = JSON.parse(String(warn.mock.calls[0]?.[0])) as {
      event?: string;
      names?: string[];
    };
    expect(entry.event).toBe('env.unknown_dcs');
    // Известные переменные схемы, скриптов и стендов в список не попадают.
    expect(entry.names).toEqual(['DCS_DATA_DIRR']);
  });

  it('переменные скриптов, стендов и схемы предупреждения не дают', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    validateRuntimeEnv({
      DCS_DATA_DIR: '/tmp/dcs',
      DCS_BACKUP_DIR: '/backups',
      DCS_PROD_DIR: '/opt/dcs',
      DCS_STAND_URL: 'http://stand',
      DCS_APP_DIR: '/app',
      DCS_MAKENSIS: '/usr/bin/makensis',
      DCS_SIGN_CMD: 'signtool sign',
      DCS_CONNECT_URL: 'http://192.168.1.20:3000',
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
