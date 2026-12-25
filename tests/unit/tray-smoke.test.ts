import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  buildTraySmokeEnv,
  classifyTrayProcesses,
  parseTraySmokeArgs,
  seedTraySmokeSettings,
  TraySmokeError,
} from '../../scripts/tray-smoke.mjs';

/**
 * ─── LANDMARK: TRAY SMOKE HELPERS ──────────────────────────────────────────
 * `scripts/tray-smoke.mjs` запускается на Windows в CI и проверяет реальный
 * dcs-tray.exe из kit: --background, второй экземпляр, --shutdown. Здесь —
 * чистые помощники, которые можно проверить на Linux: разбор аргументов,
 * изоляция LOCALAPPDATA/APPDATA и классификация процессов дерева.
 */

const ROOT = path.resolve(import.meta.dirname, '../..');

describe('tray-smoke: аргументы', () => {
  it('по умолчанию appDir = cwd; разбирает --app-dir, --app-dir= и --keep', () => {
    expect(parseTraySmokeArgs([], { cwd: '/work' })).toEqual({
      appDir: '/work',
      keep: false,
      help: false,
    });
    expect(
      parseTraySmokeArgs(['--app-dir', 'kit', '--keep'], { cwd: '/work' }),
    ).toEqual({
      appDir: '/work/kit',
      keep: true,
      help: false,
    });
    expect(parseTraySmokeArgs(['--app-dir=kit'], { cwd: '/work' }).appDir).toBe(
      '/work/kit',
    );
    expect(parseTraySmokeArgs(['--help'], { cwd: '/work' }).help).toBe(true);
    expect(parseTraySmokeArgs(['-h'], { cwd: '/work' }).help).toBe(true);
  });

  it('неизвестный аргумент и --app-dir без значения — ошибка', () => {
    expect(() => parseTraySmokeArgs(['--nope'])).toThrowError(TraySmokeError);
    expect(() => parseTraySmokeArgs(['--app-dir'])).toThrowError(/--app-dir/);
    expect(() => parseTraySmokeArgs(['--app-dir', '--keep'])).toThrowError(
      /--app-dir/,
    );
  });
});

describe('tray-smoke: изоляция окружения', () => {
  it('убирает DCS_*/PORT и перенаправляет LOCALAPPDATA/APPDATA во временный каталог', () => {
    const env = buildTraySmokeEnv(
      {
        PATH: '/usr/bin',
        DCS_DATA_DIR: '/real/data',
        DCS_BACKUP_DIR: '/real/backups',
        DCS_LAN: '0',
        DCS_AUTO_UPGRADE: '0',
        PORT: '3000',
        DCS_FOO: 'keep',
      },
      '/tmp/work',
    );
    expect(env).toMatchObject({
      PATH: '/usr/bin',
      DCS_FOO: 'keep',
      LOCALAPPDATA: '/tmp/work/LocalAppData',
      APPDATA: '/tmp/work/AppData/Roaming',
    });
    for (const key of [
      'DCS_DATA_DIR',
      'DCS_BACKUP_DIR',
      'DCS_LAN',
      'DCS_AUTO_UPGRADE',
      'PORT',
    ]) {
      expect(env[key], key).toBeUndefined();
    }
  });
});

describe('tray-smoke: классификация процессов дерева', () => {
  const appDir = 'C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\app';
  const proc = (
    name: string,
    cmd: string,
    window = 0,
    exePath = `${appDir}\\${name}`,
  ) => ({ pid: 1, name, path: exePath, cmd, window });

  it('находит трей, агента и сервер; прочие процессы — в others', () => {
    const result = classifyTrayProcesses([
      proc('dcs-tray.exe', `"${appDir}\\dcs-tray.exe" --background`),
      proc(
        'node.exe',
        `"${appDir}\\runtime\\node.exe" "${appDir}\\launcher.mjs" --desktop-agent`,
        0,
        `${appDir}\\runtime\\node.exe`,
      ),
      proc(
        'node.exe',
        `"${appDir}\\runtime\\node.exe" "${appDir}\\start.js"`,
        0,
        `${appDir}\\runtime\\node.exe`,
      ),
      proc('setup.exe', `"${appDir}\\setup.exe"`, 0),
      proc('weird.exe', `"${appDir}\\weird.exe"`, 0),
    ]);
    expect(result.tray).toHaveLength(1);
    expect(result.agents).toHaveLength(1);
    expect(result.servers).toHaveLength(1);
    expect(result.others.map((p) => p.name)).toEqual(['weird.exe']);
  });

  it('видимое окно трея не теряется в классификации', () => {
    const result = classifyTrayProcesses([
      proc('dcs-tray.exe', 'dcs-tray.exe', 12345),
    ]);
    expect(result.tray[0].window).toBe(12345);
  });
});

describe('tray-smoke: CLI', () => {
  it('--help печатает контракт и выходит 0 без Windows', () => {
    const result = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'tray-smoke.mjs'), '--help'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    for (const token of [
      '--app-dir',
      '--keep',
      '--background',
      '--shutdown',
      'health 200',
      'tray-smoke',
    ]) {
      expect(result.stdout, token).toContain(token);
    }
  });
});

describe('tray-smoke: профиль', () => {
  it('seedTraySmokeSettings пишет firstRunSeen=true, чтобы диалог первого входа не блокировал smoke', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-tray-smoke-test-'));
    try {
      const file = seedTraySmokeSettings(path.join(root, 'LocalAppData'));
      expect(file).toBe(
        path.join(root, 'LocalAppData', 'DigitalCharsheets', 'desktop.json'),
      );
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      expect(data).toEqual({ version: 1, firstRunSeen: true });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
