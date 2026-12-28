#!/usr/bin/env node
/**
 * Форматирование NSIS-скриптов через @nsis/dent.
 *
 *   node scripts/quality/format-nsis.mjs --check
 *   node scripts/quality/format-nsis.mjs --write
 *
 * Шаблон installer.nsi содержит самостоятельные плейсхолдеры вида
 * `{{NAME}}` (их подставляет scripts/l2/build-windows-installer.mjs).
 * Dent не разбирает такую строку как инструкцию, поэтому на время разбора
 * она заменяется служебным комментарием и возвращается после форматирования.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFormatter } from '@nsis/dent';

import { collectFiles, ROOT } from './lib/files.mjs';

const CHECK = process.argv.includes('--check');
const WRITE = process.argv.includes('--write');

if (CHECK === WRITE) {
  console.error(
    'Использование: node scripts/quality/format-nsis.mjs --check|--write',
  );
  process.exit(2);
}

const PLACEHOLDER_LINE = /^[ \t]*\{\{([A-Z0-9_]+)\}\}[ \t]*$/gm;
const RESTORED_PLACEHOLDER =
  /^[ \t]*;[ \t]*__DCS_NSIS_PLACEHOLDER__([A-Z0-9_]+)[ \t]*$/gm;
const SENTINEL = '; __DCS_NSIS_PLACEHOLDER__$1';

function prepare(source) {
  return source.replace(PLACEHOLDER_LINE, SENTINEL);
}

function restore(source) {
  return source.replace(RESTORED_PLACEHOLDER, '{{$1}}');
}

function collect() {
  return collectFiles(ROOT, ['.nsi']);
}

const files = collect();
if (files.length === 0) {
  console.log('format-nsis: NSIS-файлов нет');
  process.exit(0);
}

const { format } = createFormatter({
  commentStyle: undefined,
  endOfLine: 'lf',
  indentSize: 2,
  printWidth: 0,
  singleQuote: false,
  trimEmptyLines: true,
  useTabs: false,
});

const changed = [];
for (const file of files) {
  const absolute = join(ROOT, file);
  const source = readFileSync(absolute, 'utf8');
  let formatted;
  try {
    formatted = restore(format(prepare(source)));
  } catch (error) {
    console.error(
      `format-nsis: не удалось разобрать ${file}: ${error.message}`,
    );
    process.exit(1);
  }
  if (formatted === source) continue;
  changed.push(file);
  if (WRITE) writeFileSync(absolute, formatted, 'utf8');
}

if (CHECK) {
  if (changed.length > 0) {
    console.error(
      `Формат NSIS нарушен (${changed.length}):\n${changed.map((file) => `  ${file}`).join('\n')}\n` +
        'Запустите: npm run format:nsis (или npm run format)',
    );
    process.exit(1);
  }
  console.log(`format-nsis: проверено файлов: ${files.length}`);
} else {
  console.log(
    `format-nsis: отформатировано файлов: ${changed.length} из ${files.length}`,
  );
}
