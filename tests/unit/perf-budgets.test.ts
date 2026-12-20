import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  BUDGETS_PATH,
  budgetsDocsBlock,
  loadThresholds,
  readBudgets,
  validateBudgets,
} from '../../scripts/lib/perf-budgets.mjs';

/**
 * ─── LANDMARK: PERF BUDGETS MANIFEST ────────────────────────────────────────
 * `perf/budgets.json` — единственный источник чисел для `@perf`,
 * `test:load` и `bench` (PERF3, D3). Тест держит схему, полноту сценариев,
 * отсутствие копий чисел в спеках/скриптах и совпадение таблиц в
 * `docs/testing.md` с манифестом.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const read = (relative: string) =>
  fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');

const EXPECTED_SCENARIOS = [
  'read-list',
  'save-own',
  'save-parallel',
  'mixed',
  'login-storm',
  'share-page',
] as const;

describe('perf/budgets.json: схема и полнота', () => {
  it('манифест валиден и читается без ошибок', () => {
    const budgets = readBudgets();
    expect(validateBudgets(budgets)).toEqual([]);
    expect(budgets.version).toBe(1);
    expect(budgets.stand).toMatch(/^p4-4vcpu-/);
    expect(budgets.policy.runs).toBe(3);
  });

  it('пороги нагрузки покрывают все шесть сценариев одним источником', () => {
    const thresholds = loadThresholds();
    expect(Object.keys(thresholds).sort()).toEqual(
      [...EXPECTED_SCENARIOS].sort(),
    );
    for (const scenario of EXPECTED_SCENARIOS) {
      expect(
        Object.keys(thresholds[scenario]).length,
        `у ${scenario} должен быть хотя бы один порог`,
      ).toBeGreaterThan(0);
    }
    // `share-page` держит и rps, и p95, и loop: дубль ключа больше не
    // перекрывает часть гейта. Пороги перекалиброваны на 0.56.1-rc.1
    // (медиана 3 прогонов 49.2 rps / p95 2245 мс / loop 195 мс; rps/p95 ±15 %,
    // loop +33 % — запас как у PERF2, чтобы одиночный шумный прогон не красил
    // ночь).
    expect(thresholds['share-page']).toEqual({
      rps: 42,
      p95Ms: 2600,
      loopP99Ms: 260,
    });
    expect(thresholds['login-storm']).toEqual({ p95Ms: 2600, loopP99Ms: 75 });
  });

  it('web-бюджеты покрывают /login, /demo, /character и /share', () => {
    const { web } = readBudgets();
    expect(Object.keys(web.routes).sort()).toEqual([
      '/character/<id>',
      '/demo',
      '/login',
      '/share/<token>',
    ]);
    const routes = web.routes as Record<
      string,
      {
        jsBaselineBytes: number;
        jsBudgetBytes: number;
        htmlBaselineBytes?: number;
        htmlBudgetBytes?: number;
        rscBaselineBytes?: number;
        rscBudgetBytes?: number;
      }
    >;
    for (const [route, entry] of Object.entries(routes)) {
      expect(entry.jsBaselineBytes, `${route}: baseline`).toBeGreaterThan(0);
      expect(entry.jsBudgetBytes, `${route}: бюджет`).toBeGreaterThanOrEqual(
        Math.round(entry.jsBaselineBytes * (1 + 0.1)),
      );
    }
    // /share дополнительно держит HTML и RSC-поток.
    const share = routes['/share/<token>'];
    for (const [baseline, budget] of [
      [share.htmlBaselineBytes, share.htmlBudgetBytes],
      [share.rscBaselineBytes, share.rscBudgetBytes],
    ]) {
      expect(baseline).toBeGreaterThan(0);
      expect(budget).toBeGreaterThanOrEqual(Math.round((baseline ?? 0) * 1.1));
    }
    expect(web.character.inpMs).toBe(200);
    expect(web.character.commitsMax).toBe(2);
    expect(web.excel.longTaskMs).toBe(50);
    expect(web.vendor.miniMinBytes).toBeLessThan(web.vendor.miniMaxBytes);
  });

  it('bench-бенчмарки уникальны и имеют baseline + warn/fail пороги', () => {
    const { bench } = readBudgets();
    const entries = bench.entries as Array<{
      id: string;
      bench?: string;
      benchPrefix?: string;
      baselineHz: number;
    }>;
    const ids = entries.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(bench.failRatio).toBeLessThan(bench.warnRatio);
    for (const entry of entries) {
      expect(entry.baselineHz).toBeGreaterThan(0);
      expect(Boolean(entry.bench || entry.benchPrefix)).toBe(true);
    }
    expect(ids).toContain('sessions-10000');
    expect(ids).toContain('diorama-projection');
  });
});

describe('perf/budgets.json: ошибки вместо молчаливых дефолтов', () => {
  it('пустой/битый манифест не проходит валидацию', () => {
    const errors = validateBudgets({ version: 1 });
    expect(errors.length).toBeGreaterThan(3);
    expect(errors.join('\n')).toMatch(/policy|web|load|bench/);
  });

  it('отсутствующий или невалидный JSON — понятная ошибка запуска', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-perf-budgets-'));
    try {
      expect(() => readBudgets(path.join(dir, 'missing.json'))).toThrow(
        /Не прочитан манифест бюджетов/,
      );
      const broken = path.join(dir, 'broken.json');
      fs.writeFileSync(broken, '{not json');
      expect(() => readBudgets(broken)).toThrow(/невалидный JSON/);
      const invalid = path.join(dir, 'invalid.json');
      fs.writeFileSync(invalid, JSON.stringify({ version: 1 }));
      expect(() => readBudgets(invalid)).toThrow(/не прошёл проверку/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('readBudgets по умолчанию читает perf/budgets.json в корне', () => {
    expect(BUDGETS_PATH.endsWith(path.join('perf', 'budgets.json'))).toBe(true);
    expect(fs.existsSync(BUDGETS_PATH)).toBe(true);
  });
});

describe('docs и спеки читают манифест, а не копии чисел', () => {
  it('таблицы docs/testing.md совпадают с генерацией из манифеста', () => {
    const docs = read('docs/testing.md');
    const start = docs.indexOf('<!-- PERF_BUDGETS:START -->');
    const end = docs.indexOf('<!-- PERF_BUDGETS:END -->');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const actual = docs.slice(start, end + '<!-- PERF_BUDGETS:END -->'.length);
    expect(actual.trim()).toBe(budgetsDocsBlock(readBudgets()).trim());
    expect(docs).toContain('perf/budgets.json');
    expect(docs).toContain('Drift policy and trend');
  });

  it('в web-vitals.spec.ts нет захардкоженных JS-бюджетов и коммитов', () => {
    const spec = read('tests/perf/web-vitals.spec.ts');
    expect(spec).toContain('perf/budgets.json');
    expect(spec).not.toMatch(/2_?300_?000|2_?760_?000/);
    expect(spec).not.toMatch(/JS_BUDGETS[\s\S]{0,120}'\/login'/);
    expect(spec).not.toMatch(/CHARACTER_COMMITS_MAX\s*=\s*\d/);
  });

  it('load.mjs не держит собственный THRESHOLDS и дубль share-page', () => {
    const load = read('scripts/load.mjs');
    expect(load).toContain("from './lib/perf-budgets.mjs'");
    expect(load).not.toMatch(/const THRESHOLDS\s*=\s*\{/);
    expect(load).not.toMatch(/'share-page'\s*:\s*\{/);
    expect(load).toContain('loadThresholds()');
  });
});
