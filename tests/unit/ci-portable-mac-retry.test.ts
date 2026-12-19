import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: PORTABLE KIT MACOS RETRY TESTS ──────────────────────────────
 * Повторный macOS smoke и alert в `portable.yml`: macos-15-раннеры иногда
 * отменяют job после 15+ минут очереди, поэтому после failure/cancelled
 * основного smoke запускается один retry-job с отдельным алертом.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const portable = fs.readFileSync(
  path.join(ROOT, '.github', 'workflows', 'portable.yml'),
  'utf8',
);
const testing = fs.readFileSync(path.join(ROOT, 'docs', 'testing.md'), 'utf8');

/** Тело job по отступу: от `  <job>:` до следующего ключа верхнего уровня. */
function jobBlock(workflow: string, job: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `  ${job}:`);
  expect(start, `в workflow нет job «${job}»`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}[A-Za-z_][\w-]*:/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}

describe('portable.yml: macOS smoke retry и alert', () => {
  const retry = jobBlock(portable, 'smoke-mac-retry');

  it('запускается после failure/cancelled основного smoke на macos-15', () => {
    expect(retry).toContain('needs: [build, smoke]');
    expect(retry).toContain('always()');
    expect(retry).toContain("needs.build.result == 'success'");
    expect(retry).toMatch(
      /needs\.smoke\.result == 'failure' \|\| needs\.smoke\.result == 'cancelled'/,
    );
    expect(retry).toContain('runs-on: macos-15');
    expect(retry).toMatch(/timeout-minutes: \d+/);
  });

  it('повторяет ровно mac-arm64 smoke из portable-kits через runtime комплекта', () => {
    expect(retry).toContain('actions/checkout@');
    expect(retry).toContain('actions/download-artifact@');
    expect(retry).toContain('name: portable-kits');
    expect(retry).toContain('unzip -q');
    expect(retry).toContain('mac-arm64.zip');
    expect(retry).toContain('scripts/kit-smoke.mjs');
    expect(retry).toContain('--app-dir');
    expect(retry).toContain('--node');
    expect(retry).not.toMatch(/\bnpm\b/);
  });

  it('алертит при провале retry и фиксирует успешное восстановление', () => {
    expect(retry).toContain('Alert on failed retry');
    expect(retry).toContain('::error::macOS smoke');
    expect(retry).toContain('GITHUB_STEP_SUMMARY');
    expect(retry).toContain('Report recovered run');
    expect(retry).toContain(
      '::warning::macOS smoke прошёл только со второй попытки',
    );
    expect(retry).toContain('kit-smoke-mac-arm64-retry');
    expect(retry).toContain('if: failure()');
  });

  it('docs/testing.md описывает retry и alert', () => {
    expect(testing).toContain('smoke-mac-retry');
    expect(testing).toContain('kit-smoke-mac-arm64-retry');
    expect(testing).toContain('macos-15');
  });
});
