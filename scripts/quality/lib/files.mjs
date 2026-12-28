/**
 * Сбор файлов для format/lint-скриптов без зависимости от git.
 * Раннеры собирают рабочую копию без .git, поэтому обход файловой системы
 * обязателен; служебные и генерируемые каталоги пропускаются.
 */
import { readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Корень приложения; scripts/quality/lib/files.mjs → ../../.. */
export const ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

const SKIP_DIRS = new Set([
  '.git',
  '.next',
  '.cache',
  '.temp',
  '.perf-results',
  '.source',
  '.vercel',
  '.playwright-browsers',
  '.npm-cache',
  '.chromium-deps',
  'node_modules',
  'test-results',
  'playwright-report',
  'blob-report',
  'coverage',
  'out',
  'build',
  'dist',
  'data',
  'backups',
  'vendor',
]);

export function collectFiles(root, extensions) {
  const files = [];
  const wanted = new Set(extensions);
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name));
      } else if (wanted.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
        files.push(relative(root, join(dir, entry.name)));
      }
    }
  };
  walk(root);
  return files.sort();
}
