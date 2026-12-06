import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SCRIPT LAUNCHERS ───────────────────────────────────────────
 * Точки входа `scripts/dcs-dev.mjs` и `scripts/dcs-dev.bat` — единственный
 * способ поднять дев-сервер на Windows. Поведение проверяется запуском
 * процессов: ошибка разбора аргументов или пути, посчитанного до `-p`,
 * иначе осталась бы незамеченной до ручного запуска.
 *
 * Лончер `.bat` обязан быть одной LF-строкой: cmd.exe разбирает
 * многострочный файл с LF со сдвигом и выполняет обрывки строк.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'dcs-dev.mjs');
const BAT = path.join(ROOT, 'scripts', 'dcs-dev.bat');

const hasBash =
  spawnSync('bash', ['--version'], { stdio: 'ignore' }).status === 0;

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

const temps: string[] = [];

function tempDir(prefix = 'dcs-launcher-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function runNode(
  args: readonly string[],
  env: Record<string, string | undefined> = {},
): RunResult {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 30_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** Свободный порт: закрываем сокет до запуска скрипта, чтобы он не был занят. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

afterAll(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

describe('scripts/dcs-dev.mjs: справка и аргументы', () => {
  it('--help перечисляет команды, флаги и переменные окружения', () => {
    const result = runNode(['--help']);
    expect(result.status).toBe(0);
    for (const token of [
      'start',
      'stop',
      'restart',
      'status',
      'logs',
      'open',
      '--port',
      '--host',
      '--timeout',
      '--fresh',
      'DCS_PORT',
      'DCS_DATA_DIR',
    ]) {
      expect(result.stdout).toContain(token);
    }
  });

  it('команда help делает то же, что --help', () => {
    expect(runNode(['help']).status).toBe(0);
  });

  it('неизвестный аргумент — понятная ошибка, а не старт сервера', () => {
    const result = runNode(['--nope']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('неизвестный аргумент: --nope');
    expect(result.stderr).toContain('--help');
    expect(result.stdout).not.toContain('запускаю npm run dev');
  });

  it('порт вне 1..65535 и не-число отвергаются', () => {
    for (const value of ['0', '70000', 'abc']) {
      const result = runNode(['-p', value]);
      expect(result.status, `порт ${value}`).toBe(1);
      expect(result.stderr).toContain('порт должен быть числом 1..65535');
    }
  });

  it('таймаут и -H без значения отвергаются', () => {
    const timeout = runNode(['--timeout', '0']);
    expect(timeout.status).toBe(1);
    expect(timeout.stderr).toContain('--timeout должен быть числом секунд');

    const host = runNode(['-H']);
    expect(host.status).toBe(1);
    expect(host.stderr).toContain('-H требует значение');
  });
});

describe('scripts/dcs-dev.mjs: пути зависят от разобранного порта', () => {
  it('status берёт порт из -p, а не из значения по умолчанию', async () => {
    const port = await freePort();
    const logs = tempDir();
    const result = runNode(['status', '-p', String(port)], {
      DCS_LOG_DIR: logs,
      DCS_DATA_DIR: path.join(logs, 'data'),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Порт    : ${port}`);
    expect(result.stdout).toContain(`http://127.0.0.1:${port}/api/health`);
    expect(result.stdout).toContain(`dcs-dev-${port}.log`);
    // status только читает: каталог данных не создаётся.
    expect(fs.existsSync(path.join(logs, 'data'))).toBe(false);
  });

  it('bind на 0.0.0.0 проверяется через loopback', async () => {
    const port = await freePort();
    const result = runNode(['status', '-p', String(port), '-H', '0.0.0.0'], {
      DCS_LOG_DIR: tempDir(),
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`http://127.0.0.1:${port}/api/health`);
  });

  it('logs без лога падает с путём, содержащим порт', async () => {
    const port = await freePort();
    const result = runNode(['logs', '-p', String(port)], {
      DCS_LOG_DIR: tempDir(),
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('лога ещё нет');
    expect(result.stderr).toContain(`dcs-dev-${port}.log`);
  });

  it('stop на свободном порту ничего не делает и не пишет файлы', async () => {
    const port = await freePort();
    const logs = tempDir();
    const result = runNode(['stop', '-p', String(port)], {
      DCS_LOG_DIR: logs,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('останавливать нечего');
    expect(fs.readdirSync(logs)).toEqual([]);
  });
});

describe('scripts/dcs-dev.bat: однострочный Windows-лончер', () => {
  const bat = fs.readFileSync(BAT, 'utf8');

  it('ровно одна LF-строка без CRLF', () => {
    expect(bat).not.toContain('\r');
    const lines = bat.split('\n');
    expect(lines.filter((line) => line.trim() !== '')).toHaveLength(1);
    expect(lines[0]).toBe('@node "%~dp0dcs-dev.mjs" %*');
  });

  it('запускает .mjs рядом с собой и передаёт все аргументы', () => {
    expect(bat).toContain('%~dp0dcs-dev.mjs');
    expect(bat.trimEnd().endsWith('%*')).toBe(true);
    expect(fs.existsSync(SCRIPT)).toBe(true);
  });
});

describe.skipIf(!hasBash)(
  'scripts/dcs-dev.sh / dcs-prod.sh (нужен bash)',
  () => {
    function runBash(
      args: readonly string[],
      env: Record<string, string | undefined> = {},
    ): RunResult {
      const result = spawnSync('bash', [...args], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, ...env },
        timeout: 20_000,
      });
      return {
        status: result.status,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
      };
    }

    it('dcs-dev.sh --dir выбирает каталог и порт, а не значения по умолчанию', async () => {
      const app = tempDir('dcs-dev-dir-');
      const port = await freePort();
      const result = runBash([
        'scripts/dcs-dev.sh',
        'status',
        '--dir',
        app,
        '--port',
        String(port),
      ]);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`Каталог:   ${app}`);
      expect(result.stdout).toContain(`Порт:      ${port}`);
      expect(result.stdout).toContain(path.join(app, '..', 'dcs-dev-logs'));
      expect(result.stdout).toContain(`dcs-dev-${port}.log`);
      expect(result.stdout).toContain(`нет репозитория в ${app}`);
    });

    it('dcs-dev.sh отказывает на неизвестной команде', () => {
      const result = runBash(['scripts/dcs-dev.sh', 'nope']);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Неизвестная команда: nope');
    });

    it('dcs-prod.sh --dir и --no-health не трогают боевой стенд', () => {
      const app = tempDir('dcs-prod-dir-');
      fs.mkdirSync(path.join(app, '.git'));
      const result = runBash([
        'scripts/dcs-prod.sh',
        'status',
        '--dir',
        app,
        '--no-health',
      ]);

      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`Каталог : ${app}`);
      expect(result.stdout).toContain('Сервис  : dcs-prod');
    });

    it('справки обеих обёрток перечисляют --dir', () => {
      const dev = runBash(['scripts/dcs-dev.sh', '--help']);
      expect(dev.status).toBe(0);
      expect(dev.stdout).toContain('--dir');

      const prod = runBash(['scripts/dcs-prod.sh', '--help']);
      expect(prod.status).toBe(0);
      expect(prod.stdout).toContain('--dir');
      expect(prod.stdout).toContain('--skip-pull');
    });
  },
);
