import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  formatError,
  formatEvent,
  formatSuccess,
  parseCommandLine,
} from '../../scripts/desktop-protocol.mjs';

/**
 * ─── LANDMARK: WINTRAY PARSER SELF-CHECK ───────────────────────────────────
 * C++-сторона трея (`json.*`, `protocol.*`, `strings.*`) переносимая: её
 * self-check собирается обычным host-g++ и гоняет те же правила, что
 * Node-агент (`scripts/desktop-protocol.mjs`). Тест дополнительно сверяет
 * обе реализации между собой: команды, собранные C++, разбирает Node-парсер,
 * а события/ответы, собранные Node-форматтером, разбирает C++-парсер.
 *
 * Нужен g++ (или WINTRAY_HOST_CXX); без него тест условно пропускается с
 * явной причиной — C++-код всё равно собирается MinGW в wintray-pe.test.ts.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');
const HOST_CXX = process.env.WINTRAY_HOST_CXX || 'g++';
const workDir = mkdtempSync(path.join(tmpdir(), 'dcs-wintray-selftest-'));
const selftestBin = path.join(workDir, 'wintray-selftest');

const probe = spawnSync(HOST_CXX, ['--version'], { encoding: 'utf8' });
const hasCompiler = probe.status === 0 && !probe.error;
let compileLog = '';
let built = false;

beforeAll(() => {
  if (!hasCompiler) return;
  const result = spawnSync(
    HOST_CXX,
    [
      '-std=c++17',
      '-O2',
      '-Wall',
      '-Wextra',
      '-I',
      WINTRAY,
      path.join(WINTRAY, 'json.cpp'),
      path.join(WINTRAY, 'protocol.cpp'),
      path.join(WINTRAY, 'strings.cpp'),
      path.join(WINTRAY, 'tests', 'selftest.cpp'),
      '-o',
      selftestBin,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    compileLog = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  } else {
    built = true;
  }
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function requireSelftest(ctx: { skip: (reason?: string) => void }): boolean {
  if (!hasCompiler) {
    ctx.skip(
      `host-компилятор ${HOST_CXX} не найден — C++ self-check пропущен (MinGW-сборка проверяется отдельно)`,
    );
    return false;
  }
  expect(
    compileLog,
    `сборка host-самопроверки не удалась:\n${compileLog}`,
  ).toBe('');
  expect(built).toBe(true);
  return true;
}

describe('wintray: host-самопроверка переносимого ядра', () => {
  it('JSON-парсер, протокол и строки проходят self-check', (ctx) => {
    if (!requireSelftest(ctx)) return;
    const run = spawnSync(selftestBin, [], { encoding: 'utf8' });
    expect(run.stderr).toBe('');
    expect(run.stdout, run.stdout).toContain('WINTRAY SELFTEST OK');
    expect(run.stdout).not.toContain('FAIL:');
    expect(run.status).toBe(0);
  });

  it('команды трея принимаются Node-парсером desktop-protocol', (ctx) => {
    if (!requireSelftest(ctx)) return;
    const run = spawnSync(selftestBin, ['--emit-commands'], {
      encoding: 'utf8',
    });
    expect(run.status).toBe(0);
    const lines = run.stdout.trim().split('\n');
    const parsed = lines.map((line) => parseCommandLine(line));
    expect(parsed).toEqual([
      { protocol: 1, id: 1, cmd: 'start' },
      { protocol: 1, id: 2, cmd: 'stop' },
      { protocol: 1, id: 3, cmd: 'restart' },
      { protocol: 1, id: 4, cmd: 'open', target: 'app' },
      { protocol: 1, id: 5, cmd: 'open', target: 'connect' },
      { protocol: 1, id: 6, cmd: 'quit' },
      { protocol: 1, id: 7, cmd: 'status' },
      { protocol: 1, id: 8, cmd: 'setPort', port: 3000 },
      { protocol: 1, id: 9, cmd: 'logTail', lines: 40 },
      {
        protocol: 1,
        id: 10,
        cmd: 'restore',
        path: 'C:\\backups\\копия "1"\\a.tar.gz',
      },
    ]);
  });

  it('события и ответы Node-форматтера разбираются C++-парсером', (ctx) => {
    if (!requireSelftest(ctx)) return;
    const version = '0.60.0-rc.1';
    const dataDir = 'C:\\Users\\Тест\\AppData\\Local\\DigitalCharsheets\\data';
    const events = [
      formatEvent('hello', {
        agent: 'dcs-desktop',
        version,
        pid: 4321,
      }),
      formatEvent('state', {
        state: 'stopped',
        port: 0,
        version,
        portSetting: 0,
        effectiveDataDir: dataDir,
        effectiveBackupDir: 'C:\\bk',
        firstRunSeen: false,
        hasCredentials: true,
      }),
      formatEvent('state', {
        state: 'running',
        port: 3000,
        version,
        url: 'http://192.168.1.20:3000',
        connectUrl: 'http://192.168.1.20:3000/connect',
        loopbackUrl: 'http://127.0.0.1:3000',
        portSetting: 0,
        effectiveDataDir: dataDir,
        effectiveBackupDir: 'C:\\bk',
        firstRunSeen: true,
        hasCredentials: false,
      }),
      formatEvent('state', {
        state: 'degraded',
        port: 3000,
        reason: 'data_dir',
        message: 'Каталог данных недоступен (checks.dataDir=error)',
        url: 'http://127.0.0.1:3000',
        version,
        effectiveDataDir: dataDir,
        effectiveBackupDir: 'C:\\bk',
        firstRunSeen: false,
        hasCredentials: false,
      }),
      formatEvent('state', {
        state: 'error',
        code: 'server_exited',
        message: 'Сервер завершился (код 1)',
        exitCode: 1,
        port: 0,
        version,
        effectiveDataDir: dataDir,
        effectiveBackupDir: 'C:\\bk',
        firstRunSeen: false,
        hasCredentials: false,
      }),
      formatEvent('operation', {
        operation: 'backup',
        phase: 'stopping',
        message: 'Останавливаю сервер',
      }),
      formatEvent('operation', {
        operation: 'backup',
        phase: 'done',
        path: 'C:\\bk\\dcs-backup.tar.gz',
      }),
      formatSuccess(7, {
        state: 'running',
        port: 3000,
        version,
        url: 'http://127.0.0.1:3000',
      }),
      formatError(9, 'port_busy', 'Порт 3000 занят другим процессом'),
      formatEvent('future_event', { x: 1 }),
    ];
    const run = spawnSync(selftestBin, ['--parse-stdin'], {
      input: `${events.join('')}{broken\n`,
      encoding: 'utf8',
    });
    expect(run.status).toBe(0);
    const rows = run.stdout
      .trim()
      .split('\n')
      .map((line) => line.split('\t'));
    expect(rows[0]).toEqual(['hello', version, '4321']);
    expect(rows[1]).toEqual([
      'state',
      'stopped',
      '0',
      version,
      '',
      dataDir,
      '',
      '',
      'false',
      'true',
      '',
    ]);
    expect(rows[2]).toEqual([
      'state',
      'running',
      '3000',
      version,
      'http://192.168.1.20:3000',
      dataDir,
      '',
      '',
      'true',
      'false',
      '',
    ]);
    expect(rows[3]).toEqual([
      'state',
      'degraded',
      '3000',
      version,
      'http://127.0.0.1:3000',
      dataDir,
      '',
      'data_dir',
      'false',
      'false',
      'Каталог данных недоступен (checks.dataDir=error)',
    ]);
    expect(rows[4]).toEqual([
      'state',
      'error',
      '0',
      version,
      '',
      dataDir,
      'server_exited',
      '',
      'false',
      'false',
      'Сервер завершился (код 1)',
    ]);
    expect(rows[5]).toEqual(['operation', 'backup', 'stopping', '', '']);
    expect(rows[6]).toEqual([
      'operation',
      'backup',
      'done',
      '',
      'C:\\bk\\dcs-backup.tar.gz',
    ]);
    expect(rows[7]).toEqual(['response', '7', 'true', '', 'running']);
    expect(rows[8]).toEqual(['response', '9', 'false', 'port_busy', '']);
    expect(rows[9]).toEqual(['unknown']);
    expect(rows[10]?.[0]).toBe('invalid');
  });
});
