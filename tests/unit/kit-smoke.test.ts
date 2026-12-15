import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import {
  buildBaseUrl,
  cookieFlagViolations,
  defaultNodePath,
  findCookiePair,
  findFreePort,
  isPortFree,
  KitSmokeError,
  parseInitialAdminPassword,
  parseKitSmokeArgs,
  parseSetCookieHeaders,
  redactSecrets,
  waitForHealth,
  waitForPortFree,
} from '../../scripts/kit-smoke.mjs';

/**
 * ─── LANDMARK: KIT SMOKE ───────────────────────────────────────────────────
 * `scripts/kit-smoke.mjs` — самодостаточный smoke L1-комплекта: только
 * `node:*`, поэтому его запускает рантайм из комплекта в CI. Здесь
 * проверяются чистые помощники без поднятия Next: разбор аргументов, URL,
 * cookie-флаги LAN, пароль из `.initial-admin.txt`, редакция секретов,
 * ожидание `/api/health` (через локальный HTTP-сервер) и проверки порта.
 *
 * Полный сценарий (лаунчер → регистрация → вход → SIGTERM) требует
 * собранного комплекта и проверяется запуском скрипта на реальном kit, а не
 * в unit-наборе.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'kit-smoke.mjs');

const temps: string[] = [];

afterAll(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix = 'dcs-kit-smoke-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function runCli(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 20_000,
  });
}

/** Локальный HTTP-сервер для проверки waitForHealth. */
function startServer(
  handler: http.RequestListener,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}

describe('kit-smoke: аргументы командной строки', () => {
  it('по умолчанию берёт cwd и runtime/node (Windows — node.exe)', () => {
    const cwd = tempDir('dcs-kit-smoke-cwd-');
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const parsed = parseKitSmokeArgs([], { cwd, platform });
      expect(parsed.help).toBe(false);
      expect(parsed.keep).toBe(false);
      expect(parsed.port).toBeNull();
      expect(parsed.appDir).toBe(path.resolve(cwd));
      expect(parsed.nodePath).toBe(
        defaultNodePath(path.resolve(cwd), platform),
      );
    }
    expect(defaultNodePath('/kits/dcs', 'win32')).toBe(
      '/kits/dcs/runtime/node.exe',
    );
    expect(defaultNodePath('/kits/dcs', 'linux')).toBe(
      '/kits/dcs/runtime/node',
    );
  });

  it('разбирает --app-dir, --node, --port, --keep и формы с =', () => {
    const cwd = tempDir('dcs-kit-smoke-cwd-');
    const parsed = parseKitSmokeArgs(
      ['--app-dir', 'kit', '--node', 'node-bin', '--port', '3456', '--keep'],
      { cwd, platform: 'linux' },
    );
    expect(parsed.appDir).toBe(path.resolve(cwd, 'kit'));
    expect(parsed.nodePath).toBe(path.resolve(cwd, 'node-bin'));
    expect(parsed.port).toBe(3456);
    expect(parsed.keep).toBe(true);

    const inline = parseKitSmokeArgs(
      ['--app-dir=kit2', '--node=/opt/node', '--port=4000'],
      { cwd, platform: 'win32' },
    );
    expect(inline.appDir).toBe(path.resolve(cwd, 'kit2'));
    expect(inline.nodePath).toBe(path.resolve('/opt/node'));
    expect(inline.port).toBe(4000);
  });

  it('--help/-h распознаются без остальных аргументов', () => {
    expect(parseKitSmokeArgs(['--help']).help).toBe(true);
    expect(parseKitSmokeArgs(['-h']).help).toBe(true);
  });

  it('неизвестный аргумент, плохой порт и флаг без значения — ошибки с подсказкой', () => {
    for (const argv of [
      ['--nope'],
      ['--port', '0'],
      ['--port', '70000'],
      ['--port', 'abc'],
      ['--port'],
      ['--app-dir'],
      ['--node', '--keep'],
    ]) {
      expect(
        () => parseKitSmokeArgs(argv, { cwd: '/tmp', platform: 'linux' }),
        argv.join(' '),
      ).toThrow(KitSmokeError);
    }
    expect(() => parseKitSmokeArgs(['--nope'])).toThrow(/неизвестный аргумент/);
    expect(() => parseKitSmokeArgs(['--port', '0'])).toThrow(/1\.\.65535/);
    expect(() => parseKitSmokeArgs(['--port'])).toThrow(
      /--port требует значение/,
    );
  });
});

describe('kit-smoke: CLI без запуска сервера', () => {
  it('--help печатает справку, флаги и отличие Windows', () => {
    const result = runCli(['--help']);
    expect(result.status).toBe(0);
    for (const token of [
      '--app-dir',
      '--node',
      '--port',
      '--keep',
      '--help',
      '/api/health',
      'taskkill',
      'SIGTERM',
      'exit 0',
    ]) {
      expect(result.stdout, token).toContain(token);
    }
  });

  it('неизвестный аргумент и не-комплект в --app-dir дают exit 1 и понятный текст', () => {
    const unknown = runCli(['--nope']);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('неизвестный аргумент: --nope');

    const empty = tempDir('dcs-kit-smoke-empty-');
    const notKit = runCli(['--app-dir', empty, '--port', '34567']);
    expect(notKit.status).toBe(1);
    expect(notKit.stderr).toContain('launcher.mjs');
    expect(notKit.stderr).toContain('--app-dir');
  });
});

describe('kit-smoke: URL и cookie', () => {
  it('buildBaseUrl: только loopback и валидный порт', () => {
    expect(buildBaseUrl(3456)).toBe('http://127.0.0.1:3456');
    expect(buildBaseUrl('3000')).toBe('http://127.0.0.1:3000');
    for (const bad of [0, 70000, 1.5, Number.NaN]) {
      expect(() => buildBaseUrl(bad)).toThrow(KitSmokeError);
    }
  });

  it('parseSetCookieHeaders: имя, значение и атрибуты', () => {
    const parsed = parseSetCookieHeaders([
      'dcs_session=abc.def; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600',
      'dcs_language=ru; Path=/; SameSite=Lax',
      '',
      'garbage-without-equals',
    ]);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      name: 'dcs_session',
      value: 'abc.def',
      attributes: ['Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=1209600'],
    });
    expect(parsed[1].name).toBe('dcs_language');
  });

  it('cookieFlagViolations: LAN-cookie без Secure/__Host- проходит', () => {
    const lan = [
      'dcs_session=abc.def; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600',
      'dcs_language=ru; Path=/; SameSite=Lax',
    ];
    expect(cookieFlagViolations(lan)).toEqual([]);
    // Слово Secure в значении — не атрибут и нарушением не считается.
    expect(cookieFlagViolations('dcs_session=SecureValue; Path=/')).toEqual([]);
  });

  it('cookieFlagViolations: ловит Secure и префиксы __Host-/__Secure-', () => {
    const secure = cookieFlagViolations(
      'dcs_session=abc; Path=/; HttpOnly; Secure',
    );
    expect(secure).toHaveLength(1);
    expect(secure[0]).toContain('dcs_session');
    expect(secure[0]).toContain('Secure');

    const host = cookieFlagViolations(
      '__Host-dcs_session=abc; Path=/; HttpOnly; Secure',
    );
    expect(host.join(' ')).toContain('__Host-');
    expect(host.join(' ')).toContain('Secure');

    expect(
      cookieFlagViolations('__Secure-dcs_session=abc; Path=/; Secure').join(
        ' ',
      ),
    ).toContain('__Secure-');
  });

  it('findCookiePair: берёт только точное имя dcs_session', () => {
    const headers = [
      'dcs_language=ru; Path=/; SameSite=Lax',
      'dcs_session=abc.def; Path=/; HttpOnly; SameSite=Lax',
    ];
    expect(findCookiePair(headers)).toBe('dcs_session=abc.def');
    expect(findCookiePair(headers, 'dcs_language')).toBe('dcs_language=ru');
    expect(findCookiePair('__Host-dcs_session=abc; Path=/; Secure')).toBeNull();
    expect(findCookiePair([])).toBeNull();
  });
});

describe('kit-smoke: секреты и лог', () => {
  it('parseInitialAdminPassword: извлекает Password из .initial-admin.txt', () => {
    const text = [
      'Digital Character Sheets — initial administrator',
      '',
      'Admin panel: /admin',
      'Login:       admin',
      'Password:    AbCdEf1234567890',
      'Created:     2026-12-15T12:00:00.000Z',
      '',
    ].join('\n');
    expect(parseInitialAdminPassword(text)).toBe('AbCdEf1234567890');
    expect(parseInitialAdminPassword('Login: admin\n')).toBeNull();
    expect(parseInitialAdminPassword('')).toBeNull();
    expect(parseInitialAdminPassword(null)).toBeNull();
  });

  it('redactSecrets: пароли, URL-кодирование и dcs_session не печатаются', () => {
    const secret = 'Smoke-abc+def/ghi==';
    const text = [
      `password=${secret}`,
      `encoded=${encodeURIComponent(secret)}`,
      'Cookie: dcs_session=abc.def.ghi; Path=/',
      'обычная строка остаётся',
    ].join('\n');
    const safe = redactSecrets(text, [secret]);
    expect(safe).not.toContain(secret);
    expect(safe).not.toContain(encodeURIComponent(secret));
    expect(safe).not.toContain('abc.def.ghi');
    expect(safe).toContain('dcs_session=[redacted]');
    expect(safe).toContain('обычная строка остаётся');
    // Короткие строки не считаем секретом.
    expect(redactSecrets('abc', ['abc'])).toBe('abc');
    expect(redactSecrets(null, ['secret'])).toBe('');
  });
});

describe('kit-smoke: порт', () => {
  it('findFreePort отдаёт свободный порт, isPortFree ловит занятый', async () => {
    const port = await findFreePort();
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(0);
    expect(port).toBeLessThanOrEqual(65535);
    expect(await isPortFree(port)).toBe(true);

    const server = net.createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolve());
    });
    try {
      expect(await isPortFree(port)).toBe(false);
      expect(await waitForPortFree(port, 120, 20)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    expect(await waitForPortFree(port, 2000, 25)).toBe(true);
  });
});

describe('kit-smoke: waitForHealth', () => {
  it('ждёт 200 со status=ok, переживая 503/degraded', async () => {
    let calls = 0;
    const server = await startServer((_request, response) => {
      calls += 1;
      if (calls === 1) {
        response.writeHead(503, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({ status: 'degraded', checks: { dataDir: 'error' } }),
        );
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ status: 'ok', checks: { dataDir: 'ok' } }));
    });
    try {
      const result = await waitForHealth({
        baseUrl: server.url,
        timeoutMs: 3000,
        intervalMs: 10,
      });
      expect(result.status).toBe(200);
      expect(result.body.status).toBe('ok');
      expect(calls).toBeGreaterThanOrEqual(2);
    } finally {
      await server.close();
    }
  });

  it('по таймауту падает с последней причиной (503)', async () => {
    const server = await startServer((_request, response) => {
      response.writeHead(503, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({ status: 'degraded', checks: { dataDir: 'error' } }),
      );
    });
    try {
      await expect(
        waitForHealth({ baseUrl: server.url, timeoutMs: 120, intervalMs: 10 }),
      ).rejects.toThrow(/health.*HTTP 503.*dataDir=error/);
    } finally {
      await server.close();
    }
  });

  it('shouldAbort прерывает ожидание сразу (лаунчер завершился)', async () => {
    const started = Date.now();
    await expect(
      waitForHealth({
        baseUrl: 'http://127.0.0.1:1',
        timeoutMs: 5000,
        intervalMs: 10,
        shouldAbort: () => 'лаунчер завершился до готовности (code=1)',
      }),
    ).rejects.toThrow(/лаунчер завершился до готовности/);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('сетевые ошибки не роняют ожидание до таймаута, а попадают в причину', async () => {
    const failingFetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(
      waitForHealth({
        baseUrl: 'http://127.0.0.1:1',
        timeoutMs: 80,
        intervalMs: 10,
        fetchImpl: failingFetch,
      }),
    ).rejects.toThrow(/health.*fetch failed/);
  });
});
