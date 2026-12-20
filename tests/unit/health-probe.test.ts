import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

/**
 * ─── LANDMARK: HEALTH PROBE ─────────────────────────────────────────────────
 * `scripts/dcs-health-probe.sh`: внешний пробник `/api/health` без jq
 * (curl + node). Проверяем поведение, а не текст: локальный HTTP-сервер
 * отдаёт health и принимает вебхук, скрипт запускается настоящим bash.
 *
 * Порог по умолчанию — три неуспеха подряд: до него exit 0, на нём exit 1 и
 * POST JSON в `DCS_ALERT_WEBHOOK` (URL вебхука с токеном не должен попасть в
 * лог). Счётчик живёт в файле состояния между запусками таймера.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'dcs-health-probe.sh');

const hasBash =
  spawnSync('bash', ['--version'], { stdio: 'ignore' }).status === 0;
const hasCurl =
  spawnSync('curl', ['--version'], { stdio: 'ignore' }).status === 0;
const SECRET = 'WEBHOOK-SECRET-TOKEN-6f2a';
const CLEAN = [
  'DCS_HEALTH_URL',
  'DCS_HEALTH_TIMEOUT',
  'DCS_HEALTH_FAILURE_THRESHOLD',
  'DCS_PROBE_STATE_FILE',
  'DCS_ALERT_WEBHOOK',
];

const HEALTHY_BODY = JSON.stringify({
  status: 'ok',
  version: '0.57.0-rc.1',
  uptime: 42,
  timestamp: '2026-12-20T12:00:00.000Z',
  checks: { dataDir: 'ok', disk: 'ok' },
  disk: {
    freeBytes: 512 * 1024 * 1024,
    totalBytes: 1024 * 1024 * 1024,
    minFreeBytes: 64 * 1024 * 1024,
  },
  cache: { read: { entries: 1, max: 512 }, lists: { entries: 1, max: 64 } },
});
const LOW_BODY = JSON.stringify({
  status: 'degraded',
  uptime: 42,
  checks: { dataDir: 'ok', disk: 'low' },
  disk: {
    freeBytes: 1024,
    totalBytes: 1024 * 1024 * 1024,
    minFreeBytes: 64 * 1024 * 1024,
  },
});

interface Scenario {
  status: number;
  body: string;
  delayMs?: number;
}

interface Received {
  url: string;
  body: Record<string, unknown>;
}

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

describe.skipIf(!hasBash || !hasCurl)('scripts/dcs-health-probe.sh', () => {
  let server: http.Server;
  let baseUrl = '';
  let health: Scenario = { status: 200, body: HEALTHY_BODY };
  const received: Received[] = [];
  let tmpDir = '';
  let stateFile = '';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('error', () => undefined);
      res.on('error', () => undefined);
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        if (req.url?.startsWith('/webhook')) {
          received.push({
            url: req.url,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
              string,
              unknown
            >,
          });
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{"ok":true}');
          return;
        }
        const scenario = health;
        const timer = setTimeout(() => {
          res.writeHead(scenario.status, {
            'content-type': 'application/json',
          });
          res.end(scenario.body);
        }, scenario.delayMs ?? 0);
        if (scenario.delayMs) timer.unref();
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', () => resolve()),
    );
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-probe-'));
    stateFile = path.join(tmpDir, 'state', 'consecutive-failures');
    health = { status: 200, body: HEALTHY_BODY };
    received.length = 0;
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function runProbe(
    args: string[],
    env: Record<string, string | undefined> = {},
  ): Promise<RunResult> {
    const full: NodeJS.ProcessEnv = { ...process.env };
    for (const key of CLEAN) delete full[key];
    for (const [key, value] of Object.entries(env)) {
      if (value !== undefined) full[key] = value;
    }
    return new Promise((resolve, reject) => {
      const child = spawn('bash', [SCRIPT, ...args], { cwd: ROOT, env: full });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (data: string) => (stdout += data));
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (data: string) => (stderr += data));
      child.on('error', reject);
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
  }

  function env(
    extra: Record<string, string | undefined> = {},
  ): Record<string, string | undefined> {
    return {
      DCS_PROBE_STATE_FILE: stateFile,
      DCS_HEALTH_TIMEOUT: '3',
      ...extra,
    };
  }

  function state(): string {
    return fs.readFileSync(stateFile, 'utf8').trim();
  }

  it('bash -n проходит; --help перечисляет env и дефолтный URL', async () => {
    const syntax = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
    expect(syntax.status, syntax.stderr).toBe(0);

    const help = await runProbe(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('DCS_ALERT_WEBHOOK');
    expect(help.stdout).toContain('DCS_PROBE_STATE_FILE');
    expect(help.stdout).toContain('http://127.0.0.1:3000/api/health');
  });

  it('200 + status=ok + dataDir=ok: exit 0, поля ответа в логе, счётчик 0', async () => {
    const res = await runProbe(
      [],
      env({ DCS_HEALTH_URL: `${baseUrl}/api/health` }),
    );
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain(
      'OK status=ok dataDir=ok disk=ok freeBytes=536870912 totalBytes=1073741824 uptime=42',
    );
    expect(state()).toBe('0');
    expect(received).toHaveLength(0);
  });

  it('три неуспеха подряд без вебхука: до порога exit 0, на пороге exit 1 и ALERT', async () => {
    health = { status: 503, body: LOW_BODY };
    const args = ['--url', `${baseUrl}/api/health`];

    const first = await runProbe(args, env());
    expect(first.status).toBe(0);
    expect(first.stdout).toContain('FAIL status=degraded dataDir=ok disk=low');
    expect(first.stdout).toContain('http=503');
    expect(first.stdout).toContain('consecutive=1/3');
    expect(state()).toBe('1');

    const second = await runProbe(args, env());
    expect(second.status).toBe(0);
    expect(second.stdout).not.toContain('ALERT');
    expect(state()).toBe('2');

    const third = await runProbe(args, env());
    expect(third.status).toBe(1);
    expect(third.stdout).toContain(
      'ALERT consecutive=3/3 webhook=not-configured',
    );
    expect(state()).toBe('3');
    expect(received).toHaveLength(0);
  });

  it('с вебхуком: POST JSON на 3-й неудаче, повтор на 6-й, токен вебхука не в логе', async () => {
    health = { status: 503, body: LOW_BODY };
    const webhook = `${baseUrl}/webhook?token=${SECRET}`;
    const args = ['--url', `${baseUrl}/api/health`];
    const alertEnv = env({ DCS_ALERT_WEBHOOK: webhook });

    const runs: RunResult[] = [];
    for (let i = 0; i < 3; i += 1) {
      runs.push(await runProbe(args, alertEnv));
    }
    expect(runs.map((run) => run.status)).toEqual([0, 0, 1]);
    expect(runs[2].stdout).toContain('ALERT consecutive=3/3 webhook=delivered');
    expect(received).toHaveLength(1);
    expect(received[0].url).toContain('/webhook');
    expect(received[0].body).toMatchObject({
      source: 'dcs-health-probe',
      event: 'health_alert',
      service: 'Digital Character Sheets',
      url: `${baseUrl}/api/health`,
      httpStatus: 503,
      health: { status: 'degraded', dataDir: 'ok', disk: 'low', uptime: 42 },
      consecutiveFailures: 3,
      threshold: 3,
    });
    expect(typeof received[0].body.checkedAt).toBe('string');

    // 4-я и 5-я неудачи: exit 1, но нового POST нет; 6-я — повторный алерт.
    const fourth = await runProbe(args, alertEnv);
    expect(fourth.status).toBe(1);
    expect(fourth.stdout).not.toContain('ALERT');
    const fifth = await runProbe(args, alertEnv);
    expect(fifth.status).toBe(1);
    expect(received).toHaveLength(1);
    const sixth = await runProbe(args, alertEnv);
    expect(sixth.status).toBe(1);
    expect(sixth.stdout).toContain('ALERT consecutive=6/3');
    expect(received).toHaveLength(2);
    expect(state()).toBe('6');

    for (const run of [...runs, fourth, fifth, sixth]) {
      expect(run.stdout + run.stderr).not.toContain(SECRET);
      expect(run.stdout + run.stderr).not.toContain('/webhook');
    }
  });

  it('успех после неудач сбрасывает счётчик и логирует восстановление', async () => {
    health = { status: 503, body: LOW_BODY };
    const args = ['--url', `${baseUrl}/api/health`];
    expect((await runProbe(args, env())).status).toBe(0);
    expect((await runProbe(args, env())).status).toBe(0);
    expect(state()).toBe('2');

    health = { status: 200, body: HEALTHY_BODY };
    const recovered = await runProbe(args, env());
    expect(recovered.status).toBe(0);
    expect(recovered.stdout).toContain('recoveredAfter=2');
    expect(state()).toBe('0');

    health = { status: 503, body: LOW_BODY };
    expect((await runProbe(args, env())).status).toBe(0);
    expect(state()).toBe('1');
  });

  it('битый файл состояния считается нулём, а не падением пробы', async () => {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, 'not-a-number\n');
    health = { status: 503, body: LOW_BODY };
    const res = await runProbe(
      ['--url', `${baseUrl}/api/health`],
      env({ DCS_HEALTH_FAILURE_THRESHOLD: '3' }),
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('consecutive=1/3');
    expect(state()).toBe('1');
  });

  it('неуспехом считаются HTTP != 200, чужой или битый JSON и status != ok', async () => {
    const cases: { name: string; scenario: Scenario }[] = [
      { name: 'HTTP 500', scenario: { status: 500, body: HEALTHY_BODY } },
      {
        name: '200 + degraded',
        scenario: {
          status: 200,
          body: JSON.stringify({
            status: 'degraded',
            checks: { dataDir: 'ok', disk: 'ok' },
          }),
        },
      },
      {
        name: '200 + не JSON',
        scenario: { status: 200, body: '<html>ok</html>' },
      },
      {
        name: '200 + нет checks',
        scenario: { status: 200, body: JSON.stringify({ status: 'ok' }) },
      },
      {
        name: '200 + dataDir=error',
        scenario: {
          status: 200,
          body: JSON.stringify({
            status: 'ok',
            checks: { dataDir: 'error' },
          }),
        },
      },
      {
        name: '200 + ok, но disk=low',
        scenario: {
          status: 200,
          body: JSON.stringify({
            status: 'ok',
            checks: { dataDir: 'ok', disk: 'low' },
          }),
        },
      },
    ];
    for (const item of cases) {
      health = item.scenario;
      fs.rmSync(stateFile, { force: true });
      const res = await runProbe(
        ['--url', `${baseUrl}/api/health`],
        env({ DCS_HEALTH_FAILURE_THRESHOLD: '1' }),
      );
      expect(res.status, item.name).toBe(1);
      expect(res.stdout, item.name).toContain('FAIL');
      expect(res.stdout, item.name).toContain('ALERT consecutive=1/1');
    }
  });

  it('таймаут запроса — неуспех (curl exit 28), а не зависание', async () => {
    health = { status: 200, body: HEALTHY_BODY, delayMs: 1500 };
    const res = await runProbe(
      ['--url', `${baseUrl}/api/health`],
      env({ DCS_HEALTH_TIMEOUT: '1', DCS_HEALTH_FAILURE_THRESHOLD: '1' }),
    );
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('FAIL');
    expect(res.stdout).toContain('curlExit=28');
    expect(res.stdout).toContain('http=000');
  });

  it('без DCS_PROBE_STATE_FILE счётчик лежит в XDG_STATE_HOME/dcs-health-probe', async () => {
    const xdg = path.join(tmpDir, 'xdg');
    const res = await runProbe([], {
      DCS_HEALTH_URL: `${baseUrl}/api/health`,
      HOME: path.join(tmpDir, 'home'),
      XDG_STATE_HOME: xdg,
    });
    expect(res.status, res.stderr).toBe(0);
    expect(
      fs
        .readFileSync(
          path.join(xdg, 'dcs-health-probe', 'consecutive-failures'),
          'utf8',
        )
        .trim(),
    ).toBe('0');
  });

  it('ошибка конфигурации: неизвестный флаг, не-http URL и пустой --url — exit 2', async () => {
    expect((await runProbe(['--nope'])).status).toBe(2);
    expect((await runProbe(['ftp://example.org/health'])).status).toBe(2);
    expect((await runProbe(['--url'])).status).toBe(2);
  });
});
