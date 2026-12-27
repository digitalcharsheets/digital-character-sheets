#!/usr/bin/env node
/**
 * Форматирование C++/заголовков нативного трея (`scripts/wintray`) через
 * clang-format. Список файлов и стиль (`.clang-format` в корне) — единые для
 * локального прохода и шага `npm run verify`.
 *
 *   node scripts/quality/format-wintray.mjs --check
 *   node scripts/quality/format-wintray.mjs --write
 *
 * Почему отдельный скрипт, а не glob в npm-скрипте: нужен один и тот же
 * список файлов на Linux/Windows, исключение каталога `build` с
 * сгенерированным `tray-version.h` и явная ошибка, если бинарник
 * clang-format недоступен. Пакет `clang-format` — dev-зависимость, поэтому
 * находится даже на чистом `npm ci`.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import clangFormat from 'clang-format';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WINTRAY = join(ROOT, 'scripts', 'wintray');
const SOURCE_EXTENSIONS = /\.(cpp|cc|h|hpp)$/;

const check = process.argv.includes('--check');
const write = process.argv.includes('--write');

if (check === write) {
  console.error(
    'Использование: node scripts/quality/format-wintray.mjs --check|--write',
  );
  process.exit(2);
}

function collect(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'build') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collect(full));
    } else if (SOURCE_EXTENSIONS.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const files = collect(WINTRAY).sort();
if (files.length === 0) {
  console.error(`format-wintray: в ${WINTRAY} не найдены C++/заголовки`);
  process.exit(1);
}

let binary;
try {
  binary = clangFormat.getNativeBinary();
} catch (error) {
  console.error(`format-wintray: ${error.message}`);
  console.error('Установите dev-зависимости: npm ci');
  process.exit(1);
}

const args = [
  '--style=file',
  ...(check ? ['--dry-run', '--Werror'] : ['-i']),
  ...files,
];
const result = spawnSync(binary, args, { cwd: ROOT, stdio: 'inherit' });

if (result.error) {
  console.error(`format-wintray: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  if (check) {
    console.error(
      'Формат C++ нарушен. Запустите: npm run format:cpp (или npm run format)',
    );
  }
  process.exit(result.status ?? 1);
}

if (write)
  console.log(`format-wintray: отформатировано файлов: ${files.length}`);
