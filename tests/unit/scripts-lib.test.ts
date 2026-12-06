import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SCRIPT LIBS ────────────────────────────────────────────────
 * `scripts/lib/*.sh` — общий слой запуска серверов и деплоя. Тесты
 * behavior-level: bash действительно запускает функции, а не читает файл.
 *
 * self-copy нужен потому, что деплой обновляет каталог, в котором лежит сам
 * скрипт: `git merge` переписывает файл, который в этот момент читает bash, и
 * выполнение обрывается на середине. wait-http не должен ждать полный
 * таймаут, если процесс сервера уже умер, — иначе деплой висит впустую.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const LIB = path.join(ROOT, 'scripts', 'lib');

const hasBash =
  spawnSync('bash', ['--version'], { stdio: 'ignore' }).status === 0;

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

const temps: string[] = [];

function tempDir(prefix = 'dcs-script-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function runBash(
  args: readonly string[],
  env: Record<string, string | undefined> = {},
  timeout = 15_000,
): RunResult {
  const result = spawnSync('bash', [...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** `bash -c <body> <lib>`: `$0` — каталог lib, `$1…` — аргументы тела. */
function runLib(
  body: string,
  args: readonly string[] = [],
  env: Record<string, string | undefined> = {},
  timeout = 15_000,
): RunResult {
  return runBash(['-c', body, LIB, ...args], env, timeout);
}

/**
 * Скрипт-фикстура ровно с тем контрактом, который `guard_self_copy`
 * ожидает от реальных `dcs-dev.sh`/`dcs-prod.sh`: APP_DIR, SCRIPT_DIR,
 * ORIG_ARGS, подключение common.sh/self-copy.sh и вызов guard в начале.
 */
function makeSelfCopyFixture(root: string): string {
  const script = path.join(root, 'scripts', 'fixture.sh');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(
    script,
    [
      '#!/usr/bin/env bash',
      'set -Eeuo pipefail',
      'APP_DIR="${APP_DIR:?}"',
      'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"',
      'ORIG_ARGS=("$@")',
      'source "$DCS_LIB_DIR/common.sh"',
      'source "$DCS_LIB_DIR/self-copy.sh"',
      'guard_self_copy "${FIXTURE_SKIP:-0}" DCS_FIXTURE_COPY dcs-fixture "DCS_FIXTURE_SELF=copy"',
      'printf "SELF=%s\\n" "${DCS_FIXTURE_SELF:-original}"',
      'printf "ARGS=%s\\n" "$*"',
      'printf "EXTRA=%s\\n" "${FIXTURE_EXTRA:-unset}"',
      'exit "${FIXTURE_EXIT:-0}"',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  return script;
}

function listen(server: net.Server, port = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function close(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

/**
 * HTTP-сервер отдельным процессом: `spawnSync` блокирует event loop
 * воркера, поэтому сервер в этом же процессе не успел бы ответить.
 */
function startHttpServer(): Promise<{ port: number; stop: () => void }> {
  const code = `
    const http = require('node:http');
    const server = http.createServer((request, response) => {
      response.writeHead(200);
      response.end('ok');
    });
    server.listen(0, '127.0.0.1', () => {
      process.stdout.write(String(server.address().port) + '\\n');
    });
    process.on('SIGTERM', () => server.close(() => process.exit(0)));
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', code], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let buffer = '';
    child.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const line = buffer.split('\n')[0];
      if (line)
        resolve({ port: Number(line), stop: () => child.kill('SIGTERM') });
    });
    child.once('error', reject);
  });
}

afterAll(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!hasBash)('scripts/lib/common.sh (нужен bash)', () => {
  it('die пишет причину в stderr и выходит с кодом 1', () => {
    const result = runLib('source "$0/common.sh"; die "нет базы"');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('нет базы');
  });

  it('need различает установленную и отсутствующую команду', () => {
    expect(runLib('source "$0/common.sh"; need node').status).toBe(0);

    const missing = runLib(
      'source "$0/common.sh"; need dcs-no-such-command-xyz "apt-get install -y foo"',
    );
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('Не найдено: dcs-no-such-command-xyz');
    expect(missing.stderr).toContain('apt-get install -y foo');
  });

  it('have возвращает 0/1 без вывода', () => {
    expect(runLib('source "$0/common.sh"; have node').status).toBe(0);
    expect(runLib('source "$0/common.sh"; have dcs-no-such-xyz').status).toBe(
      1,
    );
  });

  it('step/ok/warn/dim печатают маркеры без ANSI при NO_COLOR', () => {
    const result = runLib(
      'source "$0/common.sh"; step "шаг"; ok "готово"; dim "детали"; warn "внимание"',
      [],
      { NO_COLOR: '1' },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('▶ шаг');
    expect(result.stdout).toContain('✓ готово');
    expect(result.stdout).toContain('детали');
    expect(result.stderr).toContain('! внимание');
    expect(result.stdout).not.toContain('\u001b');
    expect(result.stderr).not.toContain('\u001b');
  });
});

describe.skipIf(!hasBash)('scripts/lib/wait-http.sh (нужен bash)', () => {
  it('free_port отдаёт свободный порт в допустимом диапазоне', async () => {
    const result = runLib(
      'source "$0/common.sh"; source "$0/wait-http.sh"; free_port',
    );
    expect(result.status).toBe(0);
    const port = Number(result.stdout.trim());
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(1024);
    expect(port).toBeLessThanOrEqual(65535);

    // Порт был свободен в момент выдачи: его ещё можно занять.
    const probe = net.createServer();
    await listen(probe, port);
    await close(probe);
  });

  it('wait_for_http дожидается живого сервера', async () => {
    const server = await startHttpServer();
    try {
      const result = runLib(
        'source "$0/common.sh"; source "$0/wait-http.sh"; SERVER_PID=""; wait_for_http "$1" 10',
        [`http://127.0.0.1:${server.port}/health`],
      );
      expect(result.status).toBe(0);
    } finally {
      server.stop();
    }
  });

  it('wait_for_http не ждёт таймаут, если процесс уже умер', async () => {
    const server = net.createServer();
    const port = await listen(server);
    await close(server);

    const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
    const started = Date.now();
    const result = runLib(
      'source "$0/common.sh"; source "$0/wait-http.sh"; SERVER_PID="$1"; wait_for_http "$2" 30',
      [String(dead.pid), `http://127.0.0.1:${port}/`],
    );
    const elapsed = Date.now() - started;

    expect(result.status).toBe(1);
    expect(elapsed).toBeLessThan(5_000);
  });

  it('kill_server гасит процесс и терпит пустой SERVER_PID', async () => {
    const child = spawn('sleep', ['30'], { stdio: 'ignore' });
    try {
      const pid = child.pid!;
      const result = runLib(
        'source "$0/common.sh"; source "$0/wait-http.sh"; SERVER_PID="$1"; kill_server; echo "rc=$?"',
        [String(pid)],
      );
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('rc=0');

      // Процесс — прямой child воркера: ждём exit, а не kill(pid, 0), иначе
      // зомби до переподхвата выглядит живым.
      const exited = await new Promise<boolean>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolve(true);
          return;
        }
        child.once('exit', () => resolve(true));
        setTimeout(() => resolve(false), 5_000);
      });
      expect(exited).toBe(true);
      expect(child.signalCode).toBe('SIGTERM');
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    }

    const empty = runLib(
      'source "$0/common.sh"; source "$0/wait-http.sh"; SERVER_PID=""; kill_server; echo "rc=$?"',
    );
    expect(empty.status).toBe(0);
    expect(empty.stdout).toContain('rc=0');
  });
});

describe.skipIf(!hasBash)('scripts/lib/self-copy.sh (нужен bash)', () => {
  it('перезапускает скрипт из копии, если он лежит внутри APP_DIR', () => {
    const app = tempDir('dcs-self-copy-app-');
    const script = makeSelfCopyFixture(app);
    const tmp = tempDir('dcs-self-copy-tmp-');

    const result = runBash([script, 'alpha', 'two words'], {
      APP_DIR: app,
      DCS_LIB_DIR: LIB,
      TMPDIR: tmp,
      FIXTURE_EXIT: '7',
      FIXTURE_EXTRA: 'value',
    });

    // Код возврата копии — код возврата родителя.
    expect(result.status).toBe(7);
    // Работала копия, а не исходный файл: иначе git merge оборвал бы выполнение.
    expect(result.stdout).toContain('SELF=copy');
    expect(result.stdout).not.toContain('SELF=original');
    // Аргументы и окружение доехали до копии без потерь.
    expect(result.stdout).toContain('ARGS=alpha two words');
    expect(result.stdout).toContain('EXTRA=value');
    // Временная копия убрана даже при ненулевом коде возврата.
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it('работает на месте, если скрипт лежит вне APP_DIR', () => {
    const app = tempDir('dcs-self-copy-app-');
    const outside = tempDir('dcs-self-copy-out-');
    const script = makeSelfCopyFixture(outside);
    const tmp = tempDir('dcs-self-copy-tmp-');

    const result = runBash([script, 'beta'], {
      APP_DIR: app,
      DCS_LIB_DIR: LIB,
      TMPDIR: tmp,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('SELF=original');
    expect(result.stdout).toContain('ARGS=beta');
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it('не копирует при --no-update (skip=1)', () => {
    const app = tempDir('dcs-self-copy-app-');
    const script = makeSelfCopyFixture(app);
    const tmp = tempDir('dcs-self-copy-tmp-');

    const result = runBash([script], {
      APP_DIR: app,
      DCS_LIB_DIR: LIB,
      TMPDIR: tmp,
      FIXTURE_SKIP: '1',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('SELF=original');
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it('не рекурсирует, когда маркер копии уже установлен', () => {
    const app = tempDir('dcs-self-copy-app-');
    const script = makeSelfCopyFixture(app);
    const tmp = tempDir('dcs-self-copy-tmp-');

    const result = runBash([script], {
      APP_DIR: app,
      DCS_LIB_DIR: LIB,
      TMPDIR: tmp,
      DCS_FIXTURE_COPY: '1',
      DCS_FIXTURE_SELF: 'already-copy',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('SELF=already-copy');
    expect(fs.readdirSync(tmp)).toEqual([]);
  });
});
