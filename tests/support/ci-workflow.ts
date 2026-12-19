import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ─── LANDMARK: CI WORKFLOW TEST HELPERS ────────────────────────────────────
 * Чтение workflow и выделение job по отступу: общий контракт для тестов
 * `ci-portable`, `ci-portable-mac-retry`, `ci-perf` и `l2-release`, чтобы не
 * копировать один и тот же парсер.
 */

export const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

export function readRepoFile(relative: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, ...relative.split('/')), 'utf8');
}

/** Тело job по отступу: от `  <job>:` до следующего ключа верхнего уровня. */
export function jobBlock(workflow: string, job: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `  ${job}:`);
  if (start < 0) throw new Error(`в workflow нет job «${job}»`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}[A-Za-z_][\w-]*:/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}
