import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { collectOutput } from '@tests/support/launcher';

/**
 * ─── LANDMARK: ARCHIVE START SCRIPT ────────────────────────────────────────
 * `start.js` генерируется release.mjs и живёт только в архиве. Его preflight
 * должен падать с понятной ошибкой на Node < 22.12 до `require('next/...')`
 * и `require('./server.js')`, а на 22.12+ — пускать сервер; иначе оператор
 * видит невнятную ошибку внутри next вместо требования обновить Node.
 *
 * Шаблон извлекается из исходника release.mjs (сам release без standalone не
 * запустить), подставляются коммит/дата, затем скрипт проверяется `node
 * --check` и запускается в дочернем процессе с подменённой
 * `process.versions.node`: рядом лежат заглушки server.js и next/start-server.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const RELEASE = {
  commit: '0123456789abcdef0123456789abcdef01234567',
  buildDate: '2026-12-15T12:00:00.000Z',
};

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function readStartTemplate(): string {
  const source = fs.readFileSync(
    path.join(ROOT, 'scripts', 'release.mjs'),
    'utf8',
  );
  const marker = 'const START_SCRIPT_TEMPLATE = `';
  const start = source.indexOf(marker);
  expect(start, 'START_SCRIPT_TEMPLATE в release.mjs').toBeGreaterThan(-1);
  const bodyStart = start + marker.length;
  const end = source.indexOf('`;', bodyStart);
  expect(end).toBeGreaterThan(bodyStart);
  return source.slice(bodyStart, end);
}

function renderStartScript(): string {
  const template = readStartTemplate();
  // Шаблон хранится обычным template literal: обратных кавычек внутри быть
  // не должно, иначе извлечение из исходника станет неоднозначным.
  expect(template).not.toContain('`');
  return template
    .replace('__DCS_GIT_COMMIT__', () => JSON.stringify(RELEASE.commit))
    .replace('__DCS_BUILD_DATE__', () => JSON.stringify(RELEASE.buildDate));
}

function makeRuntimeDir(script: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-start-'));
  tempDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'start.js'), script);
  fs.writeFileSync(path.join(dir, 'lan-edge-shim.cjs'), '// shim stub\n');
  fs.writeFileSync(
    path.join(dir, 'server.js'),
    "console.log('SERVER_LOADED');\n",
  );
  const opsDir = path.join(dir, 'ops');
  fs.mkdirSync(opsDir, { recursive: true });
  fs.writeFileSync(
    path.join(opsDir, 'data-upgrade.mjs'),
    "process.stdout.write('UPGRADE_RAN\\n');\nprocess.exit(Number(process.env.UPGRADE_EXIT || 0));\n",
  );
  const nextLib = path.join(
    dir,
    'node_modules',
    'next',
    'dist',
    'server',
    'lib',
  );
  fs.mkdirSync(nextLib, { recursive: true });
  fs.writeFileSync(
    path.join(nextLib, 'start-server.js'),
    'module.exports = { startServer: async () => ({}) };\n',
  );
  // process.versions.node — configurable: подменяем версию до запуска start.js.
  fs.writeFileSync(
    path.join(dir, 'preload.cjs'),
    "Object.defineProperty(process.versions, 'node', { value: process.env.FAKE_NODE_VERSION || '20.0.0' });\n",
  );
  return dir;
}

function runStart(
  version: string,
  extraEnv: Record<string, string | undefined> = {},
) {
  const dir = makeRuntimeDir(renderStartScript());
  const env: NodeJS.ProcessEnv = { ...process.env, FAKE_NODE_VERSION: version };
  delete env.DCS_AUTO_UPGRADE;
  for (const [key, value] of Object.entries(extraEnv)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return spawnSync(
    process.execPath,
    ['--require', path.join(dir, 'preload.cjs'), 'start.js'],
    {
      cwd: dir,
      encoding: 'utf8',
      env,
    },
  );
}

describe('start.js архива: шаблон и синтаксис', () => {
  it('извлекается из release.mjs, подставляет коммит и дату', () => {
    const script = renderStartScript();
    expect(script).not.toContain('__DCS_GIT_COMMIT__');
    expect(script).not.toContain('__DCS_BUILD_DATE__');
    expect(script).toContain(
      `process.env.DCS_GIT_COMMIT ||= ${JSON.stringify(RELEASE.commit)};`,
    );
    expect(script).toContain(
      `process.env.DCS_BUILD_DATE ||= ${JSON.stringify(RELEASE.buildDate)};`,
    );

    const dir = makeRuntimeDir(script);
    const check = spawnSync(
      process.execPath,
      ['--check', path.join(dir, 'start.js')],
      { encoding: 'utf8' },
    );
    expect(check.status, check.stderr).toBe(0);
  });

  it('preflight стоит до require next/server и до require shim', () => {
    const script = renderStartScript();
    const preflight = script.indexOf('MIN_NODE_VERSION');
    const nextRequire = script.indexOf(
      "require('next/dist/server/lib/start-server')",
    );
    const shimRequire = script.indexOf("require('./lan-edge-shim.cjs')");
    const serverRequire = script.indexOf("require('./server.js')");

    expect(preflight).toBeGreaterThan(-1);
    expect(preflight).toBeLessThan(nextRequire);
    expect(nextRequire).toBeLessThan(serverRequire);
    expect(shimRequire).toBeGreaterThan(-1);
    expect(shimRequire).toBeLessThan(serverRequire);

    expect(script).toContain("const MIN_NODE_VERSION = '22.12';");
    expect(script).toContain("event: 'start.node_version'");
    expect(script).toContain('process.versions.node');
    expect(script).toContain('process.exit(1)');
  });

  it('сохраняет shim, severity и SIGTERM-остановку', () => {
    const script = renderStartScript();
    expect(script).toContain("process.on('SIGTERM'");
    expect(script).toContain("process.on('SIGINT'");
    expect(script).toContain("process.on('message'");
    expect(script).toContain("message.type === 'shutdown'");
    expect(script).toContain("shutdown('ipc')");
    expect(script).toContain("process.on('disconnect'");
    expect(script).toContain("shutdown('ipc-disconnect')");
    expect(script).toContain("event: 'shutdown.start'");
    expect(script).toContain("event: 'shutdown.done'");
    expect(script).toContain("event: 'shutdown.timeout'");
    expect(script).toContain("severity: 'info'");
    expect(script).toContain("severity: 'error'");
    expect(script).not.toMatch(/\blevel:/);
    expect(script).toContain("require('./lan-edge-shim.cjs');");
    expect(script).toContain("require('./server.js');");
  });
});

/** Runtime с настоящим http-сервером: shutdown закрывает его и выходит 0. */
function makeIpcRuntimeDir(): string {
  const dir = makeRuntimeDir(renderStartScript());
  fs.writeFileSync(
    path.join(dir, 'server.js'),
    [
      "const http = require('node:http');",
      'const server = http.createServer((req, res) => {',
      '  res.writeHead(200);',
      "  res.end('ok');",
      '});',
      "server.listen(0, '127.0.0.1', () => console.log('SERVER_LISTENING'));",
    ].join('\n'),
  );
  return dir;
}

function startStartWithIpc(dir: string) {
  const child = spawn(process.execPath, ['start.js'], {
    cwd: dir,
    env: { ...process.env, DCS_AUTO_UPGRADE: '0' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const output = collectOutput(child);
  const exited = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const waitFor = async (needle: string): Promise<void> => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (output.stdout().includes(needle)) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(
      `timeout waiting ${needle}; out=${output.stdout()} err=${output.stderr()}`,
    );
  };
  return { child, exited, waitFor, out: output.stdout };
}

describe('start.js архива: штатная остановка по IPC', () => {
  it('команда shutdown закрывает сервер и пишет shutdown.start/done', async () => {
    const dir = makeIpcRuntimeDir();
    const proc = startStartWithIpc(dir);
    try {
      await proc.waitFor('SERVER_LISTENING');
      proc.child.send({ type: 'shutdown' });
      const { code, signal } = await proc.exited;
      expect(signal).toBeNull();
      expect(code).toBe(0);
      expect(proc.out()).toContain('"event":"shutdown.start"');
      expect(proc.out()).toContain('"signal":"ipc"');
      expect(proc.out()).toContain('"event":"shutdown.done"');
      expect(proc.out()).not.toContain('shutdown.timeout');
    } finally {
      proc.child.kill('SIGKILL');
    }
  });

  it('обрыв канала (смерть родителя) тоже гасит сервер, а не оставляет сироту', async () => {
    const dir = makeIpcRuntimeDir();
    const proc = startStartWithIpc(dir);
    try {
      await proc.waitFor('SERVER_LISTENING');
      proc.child.disconnect();
      const { code, signal } = await proc.exited;
      expect(signal).toBeNull();
      expect(code).toBe(0);
      expect(proc.out()).toContain('"event":"shutdown.start"');
      expect(proc.out()).toContain('"signal":"ipc-disconnect"');
      expect(proc.out()).toContain('"event":"shutdown.done"');
    } finally {
      proc.child.kill('SIGKILL');
    }
  }, 10_000);
});

describe('start.js архива: preflight Node >= 22.12', () => {
  it.each(['20.0.0', '21.7.3', '22.11.0', '22.11.9'])(
    'падает до загрузки server на Node %s',
    (version) => {
      const result = runStart(version);

      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain('SERVER_LOADED');
      expect(result.stderr).toContain(
        'Digital Character Sheets требует Node.js >= 22.12',
      );
      expect(result.stderr).toContain(`v${version}`);
      expect(result.stderr).toContain('"event":"start.node_version"');
      expect(result.stderr).toContain('"required":">=22.12"');
    },
  );

  it.each(['22.12.0', '22.12.1', '23.0.0', '24.24.0'])(
    'пропускает preflight на Node %s и загружает server',
    (version) => {
      const result = runStart(version);

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('SERVER_LOADED');
      expect(result.stderr).not.toContain('требует Node.js');
      expect(result.stderr).not.toContain('start.node_version');
    },
  );

  it('release.mjs пишет start.js из шаблона в stage', () => {
    const source = fs.readFileSync(
      path.join(ROOT, 'scripts', 'release.mjs'),
      'utf8',
    );
    expect(source).toContain('const START_SCRIPT_TEMPLATE = `');
    expect(source).toContain(
      "writeFileSync(join(stageDir, 'start.js'), startScript);",
    );
    expect(source).toContain('START_SCRIPT_TEMPLATE.replace(');
    expect(source).toContain("'__DCS_GIT_COMMIT__'");
    expect(source).toContain('JSON.stringify(releaseCommit)');
    expect(source).toContain("'__DCS_BUILD_DATE__'");
    expect(source).toContain('JSON.stringify(buildDate)');
  });
});

describe('start.js архива: автоматический data-upgrade', () => {
  it('запускает ops/data-upgrade.mjs --auto до загрузки server', () => {
    const result = runStart('22.12.0');

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('UPGRADE_RAN');
    expect(result.stdout).toContain('SERVER_LOADED');
    expect(result.stdout.indexOf('UPGRADE_RAN')).toBeLessThan(
      result.stdout.indexOf('SERVER_LOADED'),
    );
  });

  it('ошибка конвертера останавливает старт до server', () => {
    const result = runStart('22.12.0', { UPGRADE_EXIT: '1' });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('UPGRADE_RAN');
    expect(result.stdout).not.toContain('SERVER_LOADED');
    expect(result.stderr).toContain('"event":"start.data_upgrade"');
    expect(result.stderr).toContain('data-upgrade --auto завершился с ошибкой');
  });

  it('DCS_AUTO_UPGRADE=0 пропускает конвертер, сервер стартует', () => {
    const result = runStart('22.12.0', { DCS_AUTO_UPGRADE: '0' });

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain('UPGRADE_RAN');
    expect(result.stdout).toContain('SERVER_LOADED');
  });
});
