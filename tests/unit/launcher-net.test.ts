import { describe, expect, it } from 'vitest';

import type { Launcher } from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER NETWORK AND CREDENTIALS ────────────────────────────
 * LAN-адреса (без loopback/link-local), URL для браузера, выбор команды
 * открытия по ОС, разбор `.initial-admin.txt`, redaction и `launcher.json`.
 */

const launcher = launcherRaw as unknown as Launcher;

describe('launcher: LAN-адреса и браузер', () => {
  it('оставляет частные IPv4 первыми, исключает loopback/link-local/internal/IPv6', () => {
    const addresses = launcher.collectLanAddresses({
      lo: [
        { address: '127.0.0.1', family: 'IPv4', internal: true },
        { address: '::1', family: 'IPv6', internal: true },
      ],
      eth0: [
        { address: '10.0.0.5', family: 'IPv4', internal: false },
        { address: 'fe80::1', family: 'IPv6', internal: false },
      ],
      wlan0: [{ address: '192.168.1.20', family: 4, internal: false }],
      link: [{ address: '169.254.10.1', family: 'IPv4', internal: false }],
      tailscale: [{ address: '100.64.0.7', family: 'IPv4', internal: false }],
      docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
      dup: [{ address: '192.168.1.20', family: 'IPv4', internal: false }],
      ext: [{ address: '203.0.113.5', family: 'IPv4', internal: false }],
    });
    expect(addresses).toEqual([
      '10.0.0.5',
      '192.168.1.20',
      '172.17.0.1',
      '100.64.0.7',
      '203.0.113.5',
    ]);
  });

  it('buildAccessUrls: браузер получает LAN-адрес, loopback — запасной', () => {
    const withLan = launcher.buildAccessUrls({
      addresses: ['192.168.1.20', '10.0.0.5'],
      port: 3001,
    });
    expect(withLan).toEqual({
      lan: ['http://192.168.1.20:3001', 'http://10.0.0.5:3001'],
      loopback: 'http://127.0.0.1:3001',
      primary: 'http://192.168.1.20:3001',
      all: [
        'http://192.168.1.20:3001',
        'http://10.0.0.5:3001',
        'http://127.0.0.1:3001',
      ],
    });
    expect(withLan.primary).not.toContain('localhost');
    const noLan = launcher.buildAccessUrls({ addresses: [], port: 3002 });
    expect(noLan.primary).toBe('http://127.0.0.1:3002');
    expect(noLan.lan).toEqual([]);
  });

  it('браузер и папка открываются по ОС: xdg-open/open/start', () => {
    expect(launcher.browserCommand('linux', 'http://192.168.1.2:3000')).toEqual(
      {
        command: 'xdg-open',
        args: ['http://192.168.1.2:3000'],
      },
    );
    expect(
      launcher.browserCommand('darwin', 'http://192.168.1.2:3000'),
    ).toEqual({ command: 'open', args: ['http://192.168.1.2:3000'] });
    expect(launcher.browserCommand('win32', 'http://192.168.1.2:3000')).toEqual(
      {
        command: 'cmd',
        args: ['/c', 'start', '', 'http://192.168.1.2:3000'],
      },
    );
    expect(launcher.folderOpenCommand('linux', '/data')).toEqual({
      command: 'xdg-open',
      args: ['/data'],
    });
    expect(launcher.folderOpenCommand('win32', 'C:\\data').command).toBe(
      'explorer',
    );
  });

  it('shouldOpenBrowser: не открывает при --headless/--no-open/--connect и без TTY', () => {
    expect(launcher.shouldOpenBrowser({ interactive: true })).toBe(true);
    for (const options of [
      { interactive: true, headless: true },
      { interactive: true, noOpen: true },
      { interactive: true, connect: true },
      { interactive: false },
    ]) {
      expect(launcher.shouldOpenBrowser(options), JSON.stringify(options)).toBe(
        false,
      );
    }
  });
});

describe('launcher: креды и launcher.json', () => {
  it('разбирает .initial-admin.txt (включая CRLF и кириллические метки)', () => {
    const created = '2026-12-15T10:00:00.000Z';
    const parsed = launcher.parseInitialAdminCredentials(
      [
        'Digital Character Sheets — initial administrator',
        '',
        'Admin panel: /admin',
        'Login:       admin',
        'Password:    Pass-123_abc',
        `Created:     ${created}`,
        '',
        'Change this password after the first login and delete this file.',
        '',
      ].join('\r\n'),
    );
    expect(parsed).toEqual({
      username: 'admin',
      password: 'Pass-123_abc',
      created,
    });
    expect(
      launcher.parseInitialAdminCredentials(
        'Логин: admin-2\nПароль:  секрет-42 \n',
      ),
    ).toMatchObject({ username: 'admin-2', password: 'секрет-42' });
  });

  it('возвращает null на файле без логина/пароля', () => {
    expect(launcher.parseInitialAdminCredentials('')).toBeNull();
    expect(launcher.parseInitialAdminCredentials('Login: admin\n')).toBeNull();
    expect(
      launcher.parseInitialAdminCredentials('Password: only-pass\n'),
    ).toBeNull();
    expect(
      launcher.parseInitialAdminCredentials('Login:   \nPassword: x\n'),
    ).toBeNull();
  });

  it('redactSecrets скрывает пароль, включая спецсимволы, и не трогает пустые', () => {
    const secret = 'a.b*c?d$e';
    expect(
      launcher.redactSecrets(`[dcs] Пароль: ${secret} и снова ${secret}`, [
        secret,
        '',
        'admin',
      ]),
    ).toBe('[dcs] Пароль: *** и снова ***');
    expect(launcher.redactSecrets('обычный текст', [])).toBe('обычный текст');
    expect(launcher.redactSecrets('x', ['x'])).toBe('***');
  });

  it('launcher.json: port/version/updatedAt + backup, без секретов; битый файл — null', () => {
    const state = launcher.buildLauncherState({
      port: 3003,
      version: '0.49.0',
      now: new Date('2026-12-15T12:00:00.000Z'),
      backup: { launches: 3, lastBackupAt: '2026-12-01T00:00:00.000Z' },
    });
    expect(Object.keys(state)).toEqual([
      'port',
      'version',
      'updatedAt',
      'backup',
    ]);
    expect(state).toEqual({
      port: 3003,
      version: '0.49.0',
      updatedAt: '2026-12-15T12:00:00.000Z',
      backup: { launches: 3, lastBackupAt: '2026-12-01T00:00:00.000Z' },
    });
    const serialized = launcher.serializeLauncherState(state);
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('Password');
    // parse нормализует необязательные даты в null, форма остаётся прежней.
    expect(launcher.parseLauncherState(serialized)).toEqual({
      port: 3003,
      version: '0.49.0',
      updatedAt: '2026-12-15T12:00:00.000Z',
      backup: {
        launches: 3,
        lastReminderAt: null,
        lastBackupAt: '2026-12-01T00:00:00.000Z',
      },
    });
    expect(launcher.parseLauncherState('{oops')).toBeNull();
    expect(launcher.parseLauncherState('[]')).toBeNull();
    expect(
      launcher.parseLauncherState(JSON.stringify({ port: 70000 })),
    ).toMatchObject({ port: null });
    expect(() => launcher.buildLauncherState({ port: 0 })).toThrow(
      /недопустимый порт/,
    );
  });

  it('старый launcher.json без backup читается с нулями; мусорный backup не ломает чтение', () => {
    const old = launcher.parseLauncherState(
      JSON.stringify({
        port: 3000,
        version: '0.48.0',
        updatedAt: '2026-11-01T00:00:00.000Z',
      }),
    );
    expect(old).toEqual({
      port: 3000,
      version: '0.48.0',
      updatedAt: '2026-11-01T00:00:00.000Z',
      backup: { launches: 0, lastReminderAt: null, lastBackupAt: null },
    });
    for (const backup of [
      undefined,
      null,
      'oops',
      [],
      { launches: -3, lastBackupAt: 'not-a-date' },
    ]) {
      expect(launcher.parseBackupState(backup), JSON.stringify(backup)).toEqual(
        {
          launches: 0,
          lastReminderAt: null,
          lastBackupAt: null,
        },
      );
    }
    expect(
      launcher.parseBackupState({
        launches: 7,
        lastBackupAt: '2026-12-01T00:00:00Z',
      }),
    ).toEqual({
      launches: 7,
      lastReminderAt: null,
      lastBackupAt: '2026-12-01T00:00:00.000Z',
    });
  });
});
