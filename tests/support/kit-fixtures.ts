import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from 'vitest';

import { validateRuntimeManifest } from '../../scripts/release/runtime.mjs';

/**
 * ─── LANDMARK: KIT TEST SUPPORT ────────────────────────────────────────────
 * Общая часть тестов `scripts/release/runtime.mjs`: фейковый L0-stage,
 * крошечные рантаймы (tar.gz/zip с поддельным `node`/`node.exe`), снимок
 * дерева для проверки неизменности stage, инспекция zip-режимов и уборка
 * временных каталогов. Вынесено из `kit-*.test.ts`, чтобы каждый файл
 * укладывался в лимит 400 строк и не дублировал фикстуры.
 *
 * Настоящий Node.js здесь не нужен: архивы собираются локально, сеть не
 * вызывается. Системные `tar` и `python3` проверяются через `hasTar`/
 * `hasPython3`, чтобы тесты могли условно пропуститься с причиной.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(HERE, '../..');
export const VERSION = '1.2.3';
export const FOLDER = `dcs-${VERSION}`;

/** NOTICE без раздела Node.js — как в L0-stage до сборки комплекта. */
export const NOTICE_FIXTURE = [
  'Digital Character Sheets',
  'Copyright (c) 2026 OtherSelf and Ruslan Komlev (ThFree)',
  '',
  'Scope',
  '-----',
  'The MIT license in LICENSE covers the source code of this repository.',
  '',
].join('\n');

const temps: string[] = [];

/** Временный каталог, который уберёт `cleanupTemps()` в `afterAll`. */
export function tempDir(prefix = 'dcs-kit-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** Убрать все временные каталоги, созданные `tempDir`. */
export function cleanupTemps(): void {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function hasCommand(
  name: string,
  args: string[] = ['--version'],
): boolean {
  return spawnSync(name, args, { stdio: 'ignore' }).status === 0;
}

export const hasTar = hasCommand('tar');
export const hasPython3 = hasCommand('python3');

export function sha256Of(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Эталонный L0-stage: обязательные файлы, docs/ops, а также `.git`, `data` и
 * устаревший `runtime/STALE.txt` — их не должно быть в комплекте.
 */
export function makeStage(): string {
  const stage = tempDir('dcs-kit-stage-');
  const files: Record<string, string> = {
    'server.js': '// fake standalone server\n',
    'package.json': `${JSON.stringify({ name: 'dcs-fake', version: VERSION })}\n`,
    'start.js': '// fake start\n',
    'launcher.mjs': '// fake launcher\n',
    'start.cmd': '@echo off\nchcp 65001 >nul\ncd /d "%~dp0"\n',
    'start.command': '#!/bin/bash\ncd "$(dirname "$0")"\n',
    'start.sh': '#!/bin/sh\ncd "$(dirname "$0")"\n',
    NOTICE: NOTICE_FIXTURE,
    'README.md': '# fake\n',
    'RUNNING.md': '# fake\n',
    'docs/lan.md': '# fake\n',
    'ops/dcs-backup.mjs': '// fake backup\n',
    '.git/config': '[core]\n',
    'data/secret.json': '{"password":"must-not-leak"}\n',
    'runtime/STALE.txt': 'stale runtime from stage\n',
    'payload/asset.txt': 'payload\n',
  };
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(stage, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  // В L0-stage обёртки могут быть 0644: 0755 им ставит сборка комплекта.
  fs.chmodSync(path.join(stage, 'start.command'), 0o644);
  fs.chmodSync(path.join(stage, 'start.sh'), 0o644);
  return stage;
}

/** Снимок содержимого и режимов дерева: stage после сборки обязан совпасть. */
export function snapshotTree(
  dir: string,
): Record<string, { sha256: string; mode: number }> {
  const result: Record<string, { sha256: string; mode: number }> = {};
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const relative = path.relative(dir, full).split(path.sep).join('/');
        result[relative] = {
          sha256: sha256Of(fs.readFileSync(full)),
          mode: fs.statSync(full).mode & 0o777,
        };
      }
    }
  };
  walk(dir);
  return result;
}

export interface FakeRuntime {
  target: string;
  archive: string;
  sha256: string;
  nodePath: string;
  bytes: Buffer;
}

type ManifestTarget = {
  target: string;
  archive: string;
  sha256: string;
  nodePath: string;
};

/** Валидированный манифест ровно с переданными target'ами. */
export function manifestFor(entries: ManifestTarget[]) {
  return validateRuntimeManifest({
    version: VERSION,
    base: 'https://nodejs.org/dist',
    targets: Object.fromEntries(
      entries.map((entry) => [
        entry.target,
        {
          archive: entry.archive,
          sha256: entry.sha256,
          nodePath: entry.nodePath,
        },
      ]),
    ),
  });
}

/** Фейковый tar.gz-рантайм: `<root>/bin/node` + `<root>/LICENSE`. */
export function makeTarRuntime(target: 'linux-x64' | 'mac-arm64'): FakeRuntime {
  const platform = target === 'linux-x64' ? 'linux' : 'darwin';
  const root = `node-v${VERSION}-${platform}-${target.split('-')[1]}`;
  const archive = `${root}.tar.gz`;
  const nodePath = `${root}/bin/node`;
  const build = tempDir('dcs-kit-runtime-');
  const nodeFile = path.join(build, nodePath);
  fs.mkdirSync(path.dirname(nodeFile), { recursive: true });
  fs.writeFileSync(nodeFile, '#!/bin/sh\necho fake-node\n');
  fs.chmodSync(nodeFile, 0o755);
  fs.writeFileSync(
    path.join(build, root, 'LICENSE'),
    `fake Node.js license for ${target}\n`,
  );
  const archivePath = path.join(build, archive);
  const result = spawnSync('tar', ['-czf', archivePath, '-C', build, root], {
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  const bytes = fs.readFileSync(archivePath);
  return { target, archive, sha256: sha256Of(bytes), nodePath, bytes };
}

/** Фейковый zip-рантайм win-x64: `<root>/node.exe` + `<root>/LICENSE`. */
export function makeZipRuntime(): FakeRuntime {
  const root = `node-v${VERSION}-win-x64`;
  const archive = `${root}.zip`;
  const nodePath = `${root}/node.exe`;
  const build = tempDir('dcs-kit-runtime-');
  const archivePath = path.join(build, archive);
  const script = [
    'import sys, zipfile',
    "with zipfile.ZipFile(sys.argv[1], 'w') as zf:",
    `    zf.writestr('${nodePath}', 'fake-exe')`,
    `    zf.writestr('${root}/LICENSE', 'fake Node.js license for win-x64')`,
  ].join('\n');
  const made = spawnSync('python3', ['-c', script, archivePath], {
    encoding: 'utf8',
  });
  expect(made.status, made.stderr).toBe(0);
  const bytes = fs.readFileSync(archivePath);
  return {
    target: 'win-x64',
    archive,
    sha256: sha256Of(bytes),
    nodePath,
    bytes,
  };
}

/** Положить архивы в кэш рантайма, чтобы `ensureRuntime` не ходил в сеть. */
export function seedCache(
  cacheDir: string,
  archives: Array<{ archive: string; bytes: Buffer }>,
): void {
  fs.mkdirSync(cacheDir, { recursive: true });
  for (const item of archives) {
    fs.writeFileSync(path.join(cacheDir, item.archive), item.bytes);
  }
}

/** `fetchImpl`, падающий при любом обращении: архив обязан браться из кэша. */
export const noNetwork = (async () => {
  throw new Error('сеть не должна вызываться: архив должен браться из кэша');
}) as unknown as typeof fetch;

export function modeOf(file: string): number {
  return fs.statSync(file).mode & 0o777;
}

/** Содержимое zip: имя, Unix-режим из external_attr и текст малых файлов. */
export function inspectZip(
  file: string,
): Array<{ name: string; mode: number; text: string | null }> {
  const script = [
    'import json, sys, zipfile',
    'zf = zipfile.ZipFile(sys.argv[1])',
    'out = []',
    'for info in zf.infolist():',
    '    if info.is_dir():',
    '        continue',
    '    text = zf.read(info).decode("utf-8", "replace") if info.file_size < 8192 else None',
    '    out.append({"name": info.filename, "mode": (info.external_attr >> 16) & 0o7777, "text": text})',
    'print(json.dumps(out))',
  ].join('\n');
  const result = spawnSync('python3', ['-c', script, file], {
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as Array<{
    name: string;
    mode: number;
    text: string | null;
  }>;
}
