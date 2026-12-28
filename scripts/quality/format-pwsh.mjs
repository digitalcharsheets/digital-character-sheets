#!/usr/bin/env node
/**
 * Форматирование PowerShell-скриптов через pwsh-formatter.
 *
 *   node scripts/quality/format-pwsh.mjs --check
 *   node scripts/quality/format-pwsh.mjs --write
 *
 * Форматтер не зависит от установленного PowerShell. BOM сохраняется:
 * win11-common.ps1 обязан читаться Windows PowerShell 5.1 с кириллицей.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { format } from 'pwsh-formatter';

import { collectFiles, ROOT } from './lib/files.mjs';

const CHECK = process.argv.includes('--check');
const WRITE = process.argv.includes('--write');

if (CHECK === WRITE) {
  console.error(
    'Использование: node scripts/quality/format-pwsh.mjs --check|--write',
  );
  process.exit(2);
}

function collect() {
  return collectFiles(ROOT, ['.ps1', '.psm1', '.psd1']);
}

const files = collect();
if (files.length === 0) {
  console.log('format-pwsh: PowerShell-файлов нет');
  process.exit(0);
}

const options = {
  branchKeywordPlacement: 'cuddled',
  endOfLine: 'lf',
  ignoreOneLineBlock: true,
  indentWidth: 4,
  useTabs: false,
};

const changed = [];
for (const file of files) {
  const absolute = join(ROOT, file);
  const source = readFileSync(absolute, 'utf8');
  const bom = source.charCodeAt(0) === 0xfeff;
  const body = bom ? source.slice(1) : source;
  const result = await format(body, options);
  if (!result.formatted) {
    const diagnostics = result.diagnostics
      .map(
        (item) => `  ${item.line}:${item.column} ${item.code}: ${item.message}`,
      )
      .join('\n');
    console.error(
      `format-pwsh: не удалось отформатировать ${file}` +
        (diagnostics ? `\n${diagnostics}` : ''),
    );
    process.exit(1);
  }
  const formatted = (bom ? '\uFEFF' : '') + result.text;
  if (formatted === source) continue;
  changed.push(file);
  if (WRITE) writeFileSync(absolute, formatted, 'utf8');
}

if (CHECK) {
  if (changed.length > 0) {
    console.error(
      `Формат PowerShell нарушен (${changed.length}):\n${changed.map((file) => `  ${file}`).join('\n')}\n` +
        'Запустите: npm run format:pwsh (или npm run format)',
    );
    process.exit(1);
  }
  console.log(`format-pwsh: проверено файлов: ${files.length}`);
} else {
  console.log(
    `format-pwsh: отформатировано файлов: ${changed.length} из ${files.length}`,
  );
}
