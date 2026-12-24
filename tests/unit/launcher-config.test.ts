import { describe, expect, it } from 'vitest';

import type { Launcher } from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER CONFIG AND CLI ─────────────────────────────────────
 * Приватный пресет вместо пользовательского конфига, env сервера (LAN,
 * production, quiet-креды, конфликты), разбор флагов и текст `--help`.
 */

type Env = Record<string, string | undefined>;

const launcher = launcherRaw as unknown as Launcher;

describe('launcher: конфиг и окружение сервера', () => {
  it('подставляет приватный пресет, если пользователь не задал конфиг', () => {
    const choice = launcher.resolveConfigChoice({
      env: {},
      appDir: '/app',
      exists: () => true,
    });
    expect(choice.source).toBe('preset');
    expect(choice.envPatch).toEqual({
      DCS_CONFIG_PATH: './dcs.config.private.example.json',
    });
    expect(choice.warnings).toEqual([]);
    const missing = launcher.resolveConfigChoice({
      env: {},
      appDir: '/app',
      exists: () => false,
    });
    expect(missing.warnings.join('\n')).toContain(
      'dcs.config.private.example.json',
    );
  });

  it('не перетирает пользовательские DCS_CONFIG_PATH/DCS_CONFIG и абсолютный путь фиксирует от cwd', () => {
    const byPath = launcher.resolveConfigChoice({
      env: { DCS_CONFIG_PATH: './my.config.json' },
      appDir: '/app',
      invocationCwd: '/work',
      exists: (file) => file === '/work/my.config.json',
    });
    expect(byPath.source).toBe('user');
    expect(byPath.envPatch).toEqual({
      DCS_CONFIG_PATH: '/work/my.config.json',
    });
    expect(byPath.warnings).toEqual([]);

    const inline = launcher.resolveConfigChoice({
      env: { DCS_CONFIG: '{"instance":{"publicName":"X"}}' },
      appDir: '/app',
      exists: () => true,
    });
    expect(inline.source).toBe('user');
    expect(inline.envPatch).toEqual({});
    expect(inline.configPath).toBeNull();

    const missingPath = launcher.resolveConfigChoice({
      env: { DCS_CONFIG_PATH: '/nope.json' },
      appDir: '/app',
      exists: () => false,
    });
    expect(missingPath.warnings.join('\n')).toContain('/nope.json');
  });

  it('buildServerEnv: LAN/production/порт/данные/quiet, явные DCS_* сохраняются', () => {
    const baseEnv: Env = {
      NODE_ENV: 'development',
      PORT: '9999',
      DCS_EDGE: 'proxy',
      DCS_CONFIG_PATH: './my.config.json',
      DCS_ADMIN_USERNAME: 'boss',
      DCS_QUIET_ADMIN_CREDS: '0',
    };
    const configChoice = launcher.resolveConfigChoice({
      env: baseEnv,
      appDir: '/app',
      invocationCwd: '/work',
      exists: () => true,
    });
    const { env, warnings } = launcher.buildServerEnv({
      baseEnv,
      port: 3001,
      dataDir: '/data dir/данные',
      appDir: '/app',
      invocationCwd: '/work',
      configChoice,
    });
    expect(env).toMatchObject({
      NODE_ENV: 'production',
      HOSTNAME: '0.0.0.0',
      DCS_LAN: '1',
      DCS_EDGE: 'proxy',
      PORT: '3001',
      DCS_DATA_DIR: '/data dir/данные',
      DCS_QUIET_ADMIN_CREDS: '1',
      DCS_CONFIG_PATH: '/work/my.config.json',
      DCS_ADMIN_USERNAME: 'boss',
    });
    expect(warnings.join('\n')).toContain('DCS_EDGE=proxy');
    expect(baseEnv.NODE_ENV).toBe('development');
    expect(baseEnv.DCS_LAN).toBeUndefined();
  });

  it('buildServerEnv: без явного DCS_EDGE ставит local и приватный пресет', () => {
    const { env, warnings } = launcher.buildServerEnv({
      baseEnv: { DCS_CONFIG: '{}' },
      port: 3002,
      dataDir: '/data',
      appDir: '/app',
      invocationCwd: '/app',
    });
    expect(env.DCS_EDGE).toBe('local');
    expect(env.DCS_LAN).toBe('1');
    expect(env.DCS_CONFIG_PATH).toBeUndefined();
    expect(env.DCS_CONFIG).toBe('{}');
    expect(warnings).toEqual([]);
  });

  it('buildServerEnv: конфликт DCS_LAN=0, DCS_COOKIE_SECURE=1 и кривой DCS_EDGE — ошибка', () => {
    const base = { port: 3000, dataDir: '/data', appDir: '/app' };
    expect(() =>
      launcher.buildServerEnv({ ...base, baseEnv: { DCS_LAN: '0' } }),
    ).toThrow(/DCS_LAN=0/);
    expect(() =>
      launcher.buildServerEnv({
        ...base,
        baseEnv: { DCS_COOKIE_SECURE: '1' },
      }),
    ).toThrow(/DCS_COOKIE_SECURE=1/);
    expect(() =>
      launcher.buildServerEnv({ ...base, baseEnv: { DCS_EDGE: 'maybe' } }),
    ).toThrow(/DCS_EDGE=maybe/);
  });
});

describe('launcher: флаги и справка', () => {
  it('parseArgs разбирает все флаги, включая --port= и --data-dir=', () => {
    expect(launcher.parseArgs([])).toEqual({
      port: null,
      portable: false,
      dataDir: null,
      noOpen: false,
      headless: false,
      connect: false,
      openConnect: false,
      desktopAgent: false,
      help: false,
    });
    expect(
      launcher.parseArgs([
        '--port',
        '3010',
        '--portable',
        '--no-open',
        '--headless',
        '--connect',
        '--open-connect',
      ]),
    ).toMatchObject({
      port: 3010,
      portable: true,
      noOpen: true,
      headless: true,
      connect: true,
      openConnect: true,
      help: false,
    });
    expect(
      launcher.parseArgs(['--port=3005', '--data-dir=/tmp/данные']),
    ).toMatchObject({ port: 3005, dataDir: '/tmp/данные' });
    expect(launcher.parseArgs(['-h']).help).toBe(true);
  });

  it('parseArgs: неизвестный флаг, плохой порт и пустой --data-dir — ошибки с подсказкой', () => {
    expect(() => launcher.parseArgs(['--nope'])).toThrow(
      /неизвестный аргумент: --nope.*--help/,
    );
    expect(() => launcher.parseArgs(['--port', '0'])).toThrow(
      /--port требует целое число 1\.\.65535/,
    );
    expect(() => launcher.parseArgs(['--port'])).toThrow(/--port требует/);
    expect(() => launcher.parseArgs(['--data-dir'])).toThrow(
      /--data-dir требует путь/,
    );
    expect(() => launcher.parseArgs(['--data-dir', '--headless'])).toThrow(
      /--data-dir требует путь/,
    );
  });

  it('--help перечисляет флаги, окружение, пути, меню, бэкап и предупреждения', () => {
    const help = launcher.buildHelpText();
    const required = [
      '--port',
      '--portable',
      '--data-dir',
      '--no-open',
      '--headless',
      '--connect',
      '--open-connect',
      '/connect',
      '--help',
      'DCS_DATA_DIR',
      'DCS_CONFIG_PATH',
      'DCS_QUIET_ADMIN_CREDS',
      'DCS_BACKUP_DIR',
      'DCS_BACKUP_KEEP',
      '%LOCALAPPDATA%',
      'Library/Application Support',
      'XDG_DATA_HOME',
      'launcher.json',
      'backup',
      'lastBackupAt',
      'Напоминание о бэкапе',
      'logs/server.log',
      '.initial-admin.txt',
      'backups',
      '.before-restore',
      'Запустить',
      'Остановить',
      'Перезапустить',
      'Бэкап',
      'Восстановить',
      'Показать логи',
      'Открыть папку данных',
      'Выход',
      'доверенная сеть',
      'HTTP',
      'Firewall',
      'OneDrive',
      'открытым текстом',
      'tar',
    ];
    for (const token of required) {
      expect(help, token).toContain(token);
    }
    expect(help).not.toContain('DCS_SESSION_SECRET=');
  });
});
