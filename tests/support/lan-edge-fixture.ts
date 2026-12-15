import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ─── LANDMARK: LAN EDGE FIXTURE ────────────────────────────────────────────
 * Фикстура для `scripts/lan-edge-shim.cjs`: шим патчит глобальный `http`,
 * поэтому сценарии идут в дочернем процессе `node --require` с HTTP-сервером,
 * который возвращает увиденные заголовки. Здесь же запуск `node -e` без
 * preload — для проверки экспортов и того, что proxy-режим ничего не патчит.
 *
 * Хелперы вынесены из `*.test.ts`: на тесты действует лимит 400 строк, а
 * сценарии local/proxy остаются в `tests/unit/lan-edge-shim.test.ts`.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SHIM = path.join(ROOT, 'scripts', 'lan-edge-shim.cjs');

const FIXTURE_SOURCE = `'use strict';
const http = require('node:http');

const shimPath = process.env.DCS_LAN_EDGE_SHIM;
const { normalizeRemoteAddress } = require(shimPath);

let createServerReused = null;
if (process.env.DCS_FIXTURE_REQUIRE_TWICE === '1') {
  const before = http.createServer;
  delete require.cache[require.resolve(shimPath)];
  require(shimPath);
  createServerReused = before === http.createServer;
}

function handler(req, res) {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({
    xRealIp: req.headers['x-real-ip'] ?? null,
    forwardedFor: req.headers['x-forwarded-for'] ?? null,
    custom: req.headers['x-custom'] ?? null,
    remotePort: req.socket.remotePort ?? null,
    normalizedRemote: normalizeRemoteAddress(req.socket.remoteAddress),
    createServerReused,
  }));
}

const server = process.env.DCS_FIXTURE_OPTIONS === '1'
  ? http.createServer({ keepAlive: true }, handler)
  : http.createServer(handler);

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(String(server.address().port) + '\\n');
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
`;

let fixtureDir: string | null = null;
let fixturePath: string | null = null;

function ensureFixture(): string {
  if (fixturePath) return fixturePath;
  fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-lan-edge-'));
  fixturePath = path.join(fixtureDir, 'server-fixture.cjs');
  fs.writeFileSync(fixturePath, FIXTURE_SOURCE, 'utf8');
  return fixturePath;
}

export interface ProbeBody {
  xRealIp: string | null;
  forwardedFor: string | null;
  custom: string | null;
  remotePort: number | null;
  normalizedRemote: string;
  createServerReused: boolean | null;
}

export interface Fixture {
  port: number;
  stop: () => Promise<void>;
}

const running = new Set<ChildProcess>();

/** Окружение сценария: DCS_LAN/DCS_EDGE задаёт только сам тест. */
function buildEnv(
  overrides: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '' };
  for (const key of [
    'DCS_LAN',
    'DCS_EDGE',
    'DCS_FIXTURE_OPTIONS',
    'DCS_FIXTURE_REQUIRE_TWICE',
  ]) {
    delete env[key];
  }
  env.DCS_LAN_EDGE_SHIM = SHIM;
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

function stopChild(child: ChildProcess): Promise<void> {
  running.delete(child);
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  child.kill('SIGTERM');
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      resolve();
    }, 3_000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Поднять фикстуру с preload шима; env задаёт режим edge. */
export async function startFixture(
  overrides: Record<string, string | undefined>,
): Promise<Fixture> {
  const child = spawn(process.execPath, ['--require', SHIM, ensureFixture()], {
    cwd: ROOT,
    env: buildEnv(overrides),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.add(child);
  let stderr = '';
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    stderr += chunk;
  });

  const port = await new Promise<number>((resolve, reject) => {
    let stdout = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`фикстура не подняла сервер: ${stderr}`));
    }, 10_000);
    const onData = (chunk: string) => {
      stdout += chunk;
      const line = stdout.split('\n')[0]?.trim() ?? '';
      if (!line) return;
      const parsed = Number(line);
      if (!Number.isInteger(parsed) || parsed <= 0) return;
      settled = true;
      clearTimeout(timer);
      child.stdout?.off('data', onData);
      resolve(parsed);
    };
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', onData);
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(
          `фикстура вышла до listen: code=${code} signal=${signal} ${stderr}`,
        ),
      );
    });
  });

  return { port, stop: () => stopChild(child) };
}

/** GET /probe с заданными заголовками; agent нужен для одного сокета. */
export function probe(
  port: number,
  headers: Record<string, string>,
  agent: http.Agent | false = false,
): Promise<ProbeBody> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/probe',
        method: 'GET',
        headers,
        agent,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`неожиданный статус ${res.statusCode}: ${raw}`));
            return;
          }
          resolve(JSON.parse(raw) as ProbeBody);
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Отдельный процесс без preload: проверка экспортов и факта патча. */
export function runScript(
  script: string,
  overrides: Record<string, string | undefined> = {},
): unknown {
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: buildEnv(overrides),
    timeout: 15_000,
  });
  if (result.status !== 0) {
    throw new Error(
      `node -e завершился с ${result.status}: ${result.stderr || result.stdout}`,
    );
  }
  return JSON.parse(result.stdout);
}

/** Погасить фикстуры, не дошедшие до своего stop() (после упавшего теста). */
export async function stopRunningFixtures(): Promise<void> {
  for (const child of [...running]) await stopChild(child);
}

/** Удалить временный каталог фикстуры (afterAll). */
export function cleanupLanEdgeFixture(): void {
  if (!fixtureDir) return;
  fs.rmSync(fixtureDir, { recursive: true, force: true });
  fixtureDir = null;
  fixturePath = null;
}
