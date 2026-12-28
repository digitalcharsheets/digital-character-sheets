#!/usr/bin/env node
/**
 * Синтаксическая проверка Windows resource script (tray.rc) через windres.
 *
 * Форматтера для .rc с каноническим стилем нет, поэтому файл проверяется
 * компилятором ресурсов MinGW: это ловит ошибки #include, макросов, диалогов
 * и VERSIONINFO. При отсутствии windres шаг явно пропускается.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { collectFiles, ROOT } from './lib/files.mjs';

function findWindres() {
  const candidates = [
    process.env.MINGW_WINDRES,
    'x86_64-w64-mingw32-windres',
    'windres',
  ].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { stdio: 'ignore' });
    if (!probe.error) return candidate;
  }
  return null;
}

const windres = findWindres();
if (!windres) {
  console.warn(
    '! windres не найден — проверка .rc пропущена (нужен MinGW-w64)',
  );
  process.exit(0);
}

function collect() {
  return collectFiles(ROOT, ['.rc']);
}

const files = collect();

if (files.length === 0) {
  console.log('check-wintray-rc: .rc-файлов нет');
  process.exit(0);
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version).split(/[.-]/).map(Number);
const tmp = mkdtempSync(join(os.tmpdir(), 'dcs-rc-'));
try {
  writeFileSync(
    join(tmp, 'tray-version.h'),
    [
      '#pragma once',
      `#define DCS_VERSION_MAJOR ${version[0] || 0}`,
      `#define DCS_VERSION_MINOR ${version[1] || 0}`,
      `#define DCS_VERSION_PATCH ${version[2] || 0}`,
      `#define DCS_VERSION_STRING "${pkg.version}"`,
      `#define DCS_PUBLISHER "${pkg.author || 'Digital Character Sheets'}"`,
      '#define DCS_PRODUCT_NAME "Digital Character Sheets"',
      '#define DCS_FILE_DESCRIPTION "Digital Character Sheets Tray"',
      '',
    ].join('\n'),
    'utf8',
  );
  for (const file of files) {
    const absolute = resolve(ROOT, file);
    const output = join(tmp, `${file.replace(/[\\/]/g, '_')}.o`);
    const result = spawnSync(
      windres,
      [
        '-I',
        dirname(absolute),
        '-I',
        tmp,
        '-i',
        absolute,
        '-o',
        output,
        '-O',
        'coff',
      ],
      { cwd: ROOT, encoding: 'utf8' },
    );
    if (result.error || result.status !== 0) {
      console.error(
        `check-wintray-rc: ${file}: ${result.error?.message ?? result.stderr ?? result.stdout}`.trim(),
      );
      process.exit(1);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`check-wintray-rc: проверено файлов: ${files.length}`);
