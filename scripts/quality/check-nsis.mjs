#!/usr/bin/env node
/**
 * Синтаксическая проверка NSIS через makensis -PPO.
 *
 * Форматтер @nsis/dent проверяет грамматику инструкций; makensis дополнительно
 * разворачивает !include/!macro и !if-ветви. Самостоятельные плейсхолдеры
 * installer.nsi на время проверки заменяются комментарием; файлы payload
 * при -PPO не читаются. Нет makensis — шаг явно пропускается.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';

import { collectFiles, ROOT } from './lib/files.mjs';

const binary = process.env.DCS_MAKENSIS || 'makensis';
const probe = spawnSync(binary, ['/VERSION'], { stdio: 'ignore' });
if (probe.error) {
  console.warn(
    '! makensis не найден — проверка NSIS пропущена (CI: apt-get install nsis)',
  );
  process.exit(0);
}

function collect() {
  return collectFiles(ROOT, ['.nsi']);
}

const files = collect();

if (files.length === 0) {
  console.log('check-nsis: NSIS-файлов нет');
  process.exit(0);
}

const PLACEHOLDER_LINE = /^[ \t]*\{\{[A-Z0-9_]+\}\}[ \t]*$/gm;
const tmp = mkdtempSync(join(os.tmpdir(), 'dcs-nsis-'));
try {
  for (const file of files) {
    const source = readFileSync(resolve(ROOT, file), 'utf8');
    const prepared = source.replace(
      PLACEHOLDER_LINE,
      '; __DCS_NSIS_PLACEHOLDER__',
    );
    const target = join(tmp, `${file.replace(/[\\/]/g, '_')}.nsi`);
    writeFileSync(target, prepared, 'utf8');
    const result = spawnSync(binary, ['-PPO', target], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.error || result.status !== 0) {
      console.error(
        `check-nsis: ${file}: ${result.error?.message ?? result.stderr ?? result.stdout}`.trim(),
      );
      process.exit(1);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`check-nsis: проверено файлов: ${files.length}`);
