import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: LAUNCHER WRAPPERS ───────────────────────────────────────────
 * `scripts/launcher/start.cmd`, `start.command`, `start.sh` — тонкие обёртки
 * архива: выбирают `runtime/node` или системный `node`, переходят в свою
 * папку и передают аргументы `launcher.mjs`. Бизнес-логики в них нет.
 * Проверяются LF, режим 0644 в репозитории (0755 ставит release при сборке
 * архива), обязательные элементы, синтаксис shell и
 * фактический выбор runtime (через подставной `runtime/node`).
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WRAPPERS = path.join(ROOT, 'scripts', 'launcher');
const LAUNCHER = path.join(ROOT, 'scripts', 'launcher.mjs');
const START_SH = path.join(WRAPPERS, 'start.sh');
const START_COMMAND = path.join(WRAPPERS, 'start.command');
const START_CMD = path.join(WRAPPERS, 'start.cmd');

const read = (file: string): string => fs.readFileSync(file, 'utf8');

const hasCommand = (name: string): boolean =>
  spawnSync(name, ['--version'], { stdio: 'ignore' }).status === 0 ||
  spawnSync(name, ['-c', 'true'], { stdio: 'ignore' }).status === 0;

const hasSh = fs.existsSync('/bin/sh');
const hasBash = process.platform !== 'win32' && hasCommand('bash');

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix = 'dcs wrappers-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function archiveLikeDir(): string {
  const dir = tempDir();
  fs.copyFileSync(LAUNCHER, path.join(dir, 'launcher.mjs'));
  fs.copyFileSync(START_SH, path.join(dir, 'start.sh'));
  fs.copyFileSync(START_COMMAND, path.join(dir, 'start.command'));
  fs.chmodSync(path.join(dir, 'start.sh'), 0o755);
  fs.chmodSync(path.join(dir, 'start.command'), 0o755);
  return dir;
}

function nodeEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const nodeDir = path.dirname(process.execPath);
  return {
    ...process.env,
    PATH: `${nodeDir}${path.delimiter}${process.env.PATH ?? ''}`,
    ...extra,
  };
}

describe('launcher: обёртки запуска (статические требования)', () => {
  it('все три файла на LF, без CRLF и с финальным переводом строки', () => {
    for (const file of [START_CMD, START_SH, START_COMMAND]) {
      const text = read(file);
      expect(text, path.basename(file)).not.toContain('\r');
      expect(text.endsWith('\n'), path.basename(file)).toBe(true);
    }
  });

  it('start.cmd: chcp 65001, cd /d %~dp0, runtime\\node.exe или node, pause при ошибке', () => {
    const cmd = read(START_CMD);
    for (const token of [
      'chcp 65001',
      'cd /d "%~dp0"',
      'runtime\\node.exe',
      'set "DCS_NODE=node"',
      'launcher.mjs',
      '"%DCS_NODE%"',
      '%*',
      'if errorlevel 1 pause',
    ]) {
      expect(cmd, token).toContain(token);
    }
    // cmd.exe с LF ломается на метках и многострочных блоках — их быть не должно.
    expect(cmd).not.toContain('goto');
    expect(cmd).not.toContain('(\r');
    expect(/^[\x00-\x7F]*$/.test(cmd)).toBe(true);
  });

  it('start.sh/start.command: shebang, cd к себе, exec runtime/node или node, "$@"', () => {
    for (const [file, shebang] of [
      [START_SH, '#!/bin/sh'],
      [START_COMMAND, '#!/bin/bash'],
    ] as const) {
      const text = read(file);
      expect(text.startsWith(`${shebang}\n`), path.basename(file)).toBe(true);
      for (const token of [
        'cd "$(dirname "$0")"',
        'runtime/node',
        'exec ./runtime/node "$LAUNCHER" "$@"',
        'exec node "$LAUNCHER" "$@"',
        'launcher.mjs',
        'Node.js не найден',
      ]) {
        expect(text, `${path.basename(file)}: ${token}`).toContain(token);
      }
    }
  });

  it('start.sh/start.command в репозитории 0644 (0755 ставит release) и проходят проверку синтаксиса', () => {
    if (process.platform !== 'win32') {
      for (const file of [START_SH, START_COMMAND]) {
        expect(fs.statSync(file).mode & 0o777, path.basename(file)).toBe(0o644);
      }
    }
    if (hasSh) {
      const check = spawnSync('/bin/sh', ['-n', START_SH], {
        encoding: 'utf8',
      });
      expect(check.status, check.stderr).toBe(0);
    }
    if (hasBash) {
      const check = spawnSync('bash', ['-n', START_COMMAND], {
        encoding: 'utf8',
      });
      expect(check.status, check.stderr).toBe(0);
    }
  });
});

describe('launcher: обёртки (запуск)', () => {
  it('из чекаута start.sh/start.command находят ../launcher.mjs и печатают --help', () => {
    if (!hasSh) return;
    const runs: Array<[string, string[]]> = [['/bin/sh', [START_SH, '--help']]];
    if (hasBash) runs.push(['bash', [START_COMMAND, '--help']]);
    for (const [shell, args] of runs) {
      const result = spawnSync(shell, args, {
        cwd: ROOT,
        env: nodeEnv(),
        encoding: 'utf8',
        timeout: 20_000,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('--headless');
      expect(result.stdout).toContain('DCS_DATA_DIR');
    }
  });

  it('в архиве предпочитают runtime/node системному node и передают аргументы', () => {
    if (!hasSh) return;
    const dir = archiveLikeDir();
    const runtimeDir = path.join(dir, 'runtime');
    fs.mkdirSync(runtimeDir);
    const runtime = path.join(runtimeDir, 'node');
    fs.writeFileSync(
      runtime,
      '#!/bin/sh\necho runtime-used > "$RUNTIME_MARKER"\nexec "$REAL_NODE" "$@"\n',
    );
    fs.chmodSync(runtime, 0o755);

    const runs: Array<[string, string]> = [['/bin/sh', 'start.sh']];
    if (hasBash) runs.push(['bash', 'start.command']);
    runs.forEach(([shell, wrapper], index) => {
      const marker = path.join(dir, `runtime-${index}.used`);
      const result = spawnSync(shell, [path.join(dir, wrapper), '--help'], {
        cwd: dir,
        env: nodeEnv({
          RUNTIME_MARKER: marker,
          REAL_NODE: process.execPath,
        }),
        encoding: 'utf8',
        timeout: 20_000,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('--headless');
      expect(fs.existsSync(marker), wrapper).toBe(true);
    });
  });

  it('без runtime/ использует системный node, а без node — понятная ошибка', () => {
    if (!hasSh) return;
    const dir = archiveLikeDir();
    const ok = spawnSync('/bin/sh', [path.join(dir, 'start.sh'), '--help'], {
      cwd: dir,
      env: nodeEnv(),
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toContain('--headless');

    // PATH только с dirname: node не находится, обёртка обязана объяснить, что делать.
    const dirnameBinary = ['/usr/bin/dirname', '/bin/dirname'].find((file) =>
      fs.existsSync(file),
    );
    if (!dirnameBinary) return;
    const bin = path.join(dir, 'empty-bin');
    fs.mkdirSync(bin);
    fs.symlinkSync(dirnameBinary, path.join(bin, 'dirname'));
    const missing = spawnSync(
      '/bin/sh',
      [path.join(dir, 'start.sh'), '--help'],
      {
        cwd: dir,
        env: { ...process.env, PATH: bin },
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('Node.js не найден');
    expect(missing.stderr).toContain('runtime/');
  });
});
