import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { jobBlock } from '../support/ci-workflow';

/**
 * ─── LANDMARK: PERF CI CONTRACT ─────────────────────────────────────────────
 * Один источник расписания ночного `@perf` — `perf.yml`; в `ci.yml`
 * дублирующего perf-job нет. PR получает быстрый браузерный набор ≤5–7 мин
 * (`test:perf:pr`), нагрузка и bench остаются на стенде/ночью.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const read = (relative: string) =>
  fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');

const ci = read('.github/workflows/ci.yml');
const perf = read('.github/workflows/perf.yml');
const pkg = JSON.parse(read('package.json')) as {
  scripts: Record<string, string>;
};
const testing = read('docs/testing.md');
const development = read('docs/development.md');

describe('один источник расписания ночного @perf', () => {
  it('в ci.yml нет perf-job и вызовов test:perf', () => {
    expect(ci).not.toMatch(/^ {2}perf:/m);
    expect(ci).not.toContain('test:perf');
    expect(ci).not.toContain('perf-results');
  });

  it('ночной @perf — только perf.yml, с cron, dispatch и полным прогоном через run.mjs', () => {
    expect(perf).toMatch(/^on:\n/m);
    expect(perf).toContain('  schedule:');
    expect(perf).toMatch(/cron: '0 3 \* \* \*'/);
    expect(perf).toContain('  workflow_dispatch:');
    expect(perf).toMatch(/permissions:\n\s+contents: read/);
    expect(perf).not.toMatch(/\bsecrets\./);

    const nightly = jobBlock(perf, 'perf');
    expect(nightly).toMatch(
      /if: github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'/,
    );
    expect(nightly).toContain('node scripts/perf/run.mjs web --assert');
    expect(nightly).toContain('actions/upload-artifact@');
    expect(nightly).not.toContain('test:load');
    expect(nightly).not.toContain('test:bench');
  });
});

describe('PR-перф-гейт: быстрый браузерный набор ≤5–7 мин', () => {
  it('perf.yml запускает PR-job только на pull_request и зовёт test:perf:pr', () => {
    expect(perf).toContain('  pull_request:');
    const pr = jobBlock(perf, 'perf-pr');
    expect(pr).toContain("if: github.event_name == 'pull_request'");
    expect(pr).toContain('npm run test:perf:pr');
    expect(pr).toContain('npx playwright install --with-deps chromium');
    expect(pr).toContain('npm run build');
    expect(pr).toContain('timeout-minutes: 20');
    expect(pr).toContain('actions/upload-artifact@');
    expect(pr).not.toContain('test:load');
    expect(pr).not.toContain('test:bench');
  });

  it('test:perf:pr — подмножество @perf для /login, /character и /share с --assert', () => {
    const script = pkg.scripts['test:perf:pr'] ?? '';
    expect(script).toContain('scripts/perf-web.mjs');
    expect(script).toContain('--assert');
    expect(script).toContain('--grep');
    expect(script).toContain('@perf (/login|/character|/share)');
    expect(pkg.scripts['test:perf']).toContain('scripts/perf-web.mjs');
    expect(pkg.scripts['test:load']).toContain('scripts/load.mjs');
  });

  it('политика, PR-подмножество и тренд описаны в docs/testing.md', () => {
    expect(testing).toContain('perf/budgets.json');
    expect(testing).toContain('Drift policy and trend');
    expect(testing).toContain('PR');
    expect(testing).toMatch(/≤5–7 мин|5–7 min/);
    expect(testing).toContain('test:perf:pr');
    expect(testing).toContain('.github/workflows/perf.yml');
    expect(testing).toMatch(/Trend \(7\/30/);
    expect(development).toContain('test:perf:pr');
    expect(development).toContain('perf/budgets.json');
  });
});

describe('артефакты ночного прогона и стенд', () => {
  it('run.mjs и ночной скрипт стенда на месте', () => {
    const run = read('scripts/perf/run.mjs');
    expect(run).toContain("'web'");
    expect(run).toContain("'load'");
    expect(run).toContain("'bench'");
    expect(run).toContain('summary.md');
    expect(run).toContain('--compare');
    const nightly = read('scripts/perf/stand-nightly.sh');
    expect(nightly).toContain('--big-share');
    expect(nightly).toContain('--runs 3');
    expect(nightly).toContain('--scenarios party-idle,party-active');
    expect(nightly).toContain('--duration 20');
    expect(nightly).toContain('--assert');
    expect(nightly).toContain('PARTY_EXIT');
    expect(nightly).toContain('cron/systemd');
    expect(nightly).toMatch(/mtime \+30/);
  });
});
