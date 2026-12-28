#!/usr/bin/env node
/**
 * Статический анализ shell-скриптов через ShellCheck.
 *
 * ShellCheck — системный инструмент (GPL, в npm-зависимости не входит).
 * Если его нет, шаг явно пропускается: CI ставит пакет shellcheck.
 * Проверяются предупреждения и ошибки; информационные/style-подсказки не шумят.
 */
import { spawnSync } from 'node:child_process';

import { collectFiles, ROOT } from './lib/files.mjs';

const binary = process.env.DCS_SHELLCHECK || 'shellcheck';

const probe = spawnSync(binary, ['--version'], { stdio: 'ignore' });
if (probe.error) {
  console.warn(
    '! shellcheck не найден — анализ shell пропущен (CI: apt-get install shellcheck)',
  );
  process.exit(0);
}

function collect() {
  return collectFiles(ROOT, ['.sh']);
}

const files = collect();

if (files.length === 0) {
  console.log('lint-shell: shell-скриптов нет');
  process.exit(0);
}

const result = spawnSync(binary, ['-S', 'warning', ...files], {
  cwd: ROOT,
  stdio: 'inherit',
});
if (result.error) {
  console.error(`lint-shell: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('lint-shell: ShellCheck нашёл замечания (см. вывод выше)');
  process.exit(result.status ?? 1);
}
console.log(`lint-shell: проверено файлов: ${files.length}`);
