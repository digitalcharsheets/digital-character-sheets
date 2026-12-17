import { describe, expect, it } from 'vitest';

import {
  csgScene,
  expectAreaNear,
  expectBooleanCase,
  expectStrictScene,
  FUZZ_CASES,
  FUZZ_COUNT,
  ORACLE_TOL,
  oracleFoldArea,
  perfScenarios,
  primitiveArea,
  primitivesArea,
  requestFor,
  summarizeRuns,
  timeBoolean,
  type FuzzCase,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1: FUZZ И ЗАМЕРЫ ────────────────────────────────
 * Fuzz: детерминированный mulberry32 (`FUZZ_SEED`), 30 кейсов из rect/
 * ellipse/circle/arc/path L/path A, 2–3 операнда, merge и subtract. Генератор
 * исключает только точное совпадение геометрии (это отдельные кейсы корпуса);
 * касания и пересечения допустимы и должны обрабатываться точно.
 *
 * Инварианты на каждом кейсе: вход и результат валидны strict v7, координаты
 * конечны, результат детерминирован (повтор без ids), дуги только с эллипсов
 * операндов, нет 32-угольной подмены; union не меньше любого операнда,
 * difference не больше базы; площадь сверяется с S0-оракулом (свёртка
 * бинарного `booleanCurved`) в допуске.
 *
 * Замеры: 2/5/10 фигур, простые и плотные L/A, merge и subtract, медиана и
 * максимум по 5 прогонам (после прогрева). Порог — только мягкий страж
 * зависания, а не цель по производительности: цифры идут в отчёт.
 */

const INVARIANT_TOL = 1e-5;

describe('CSG C1: fuzz (L/A, детерминированный PRNG)', () => {
  it('генератор даёт заявленное число детерминированных кейсов', () => {
    expect(FUZZ_CASES).toHaveLength(FUZZ_COUNT);
    expect(FUZZ_COUNT).toBeGreaterThanOrEqual(20);
    expect(FUZZ_COUNT).toBeLessThanOrEqual(40);
    for (const kase of FUZZ_CASES) {
      expect(kase.kind === 'merge' || kase.kind === 'subtract').toBe(true);
      expect(kase.shapes.length).toBeGreaterThanOrEqual(2);
      expect(kase.shapes.length).toBeLessThanOrEqual(3);
    }
    // Без Math.random: один и тот же список при повторном вызове.
    expect(FUZZ_CASES.map((kase) => kase.id)).toEqual(
      Array.from({ length: FUZZ_COUNT }, (_, index) => `fuzz-${index + 1}`),
    );
  });

  it.each(FUZZ_CASES)(
    '$id ($kind, $families): инварианты и оракул',
    (kase: FuzzCase) => {
      const scene = csgScene(kase.shapes);
      expectStrictScene(scene);
      const request = requestFor(kase.shapes, kase.kind);
      // strict v7, конечность, strict-A, детерминизм (двойной прогон без ids).
      const run = expectBooleanCase(scene, request);
      const area = primitivesArea(run.results);
      const operandAreas = kase.shapes.map((shape) => primitiveArea(shape));

      if (kase.kind === 'merge') {
        expect(
          area + INVARIANT_TOL,
          `${kase.id}: union меньше наибольшего операнда`,
        ).toBeGreaterThanOrEqual(Math.max(...operandAreas));
        expect(
          area,
          `${kase.id}: union больше суммы операндов`,
        ).toBeLessThanOrEqual(
          operandAreas.reduce((sum, value) => sum + value, 0) + INVARIANT_TOL,
        );
      } else {
        expect(area, `${kase.id}: difference больше базы`).toBeLessThanOrEqual(
          operandAreas[0] + INVARIANT_TOL,
        );
        expect(area).toBeGreaterThanOrEqual(-INVARIANT_TOL);
      }

      // S0-оракул: бинарный booleanCurved, свёрнутый по операндам (для 2 — пара).
      const oracle = oracleFoldArea(kase.kind, kase.shapes);
      expect(
        oracle.ok,
        `${kase.id}: S0-оракул не собрал пару (${oracle.ok ? '' : oracle.reason})`,
      ).toBe(true);
      if (!oracle.ok) return;
      expectAreaNear(area, oracle.area, `${kase.id} vs S0-оракул`, ORACLE_TOL);
    },
  );
});

describe('CSG C1: замеры 2/5/10 фигур', () => {
  // Мягкий страж зависания: реальные медианы — единицы-десятки мс; порог
  // намеренно щедрый, чтобы тест не был хрупким на медленном стенде.
  const SOFT_CASE_MS = 1000;
  const RUNS = 5;

  it('простые и плотные L/A: медиана и максимум по 5 прогонам', () => {
    const scenarios = perfScenarios();
    expect(scenarios).toHaveLength(18);
    const rows: string[] = [];
    let worst = 0;
    for (const scenario of scenarios) {
      const scene = csgScene(scenario.shapes);
      expectStrictScene(scene);
      const request = requestFor(scenario.shapes, scenario.kind);
      const runs = timeBoolean(scene, request, RUNS);
      expect(runs).toHaveLength(RUNS);
      const { median, max } = summarizeRuns(runs);
      expect(
        max,
        `${scenario.id}: ${max.toFixed(1)} мс — похоже на зависание`,
      ).toBeLessThan(SOFT_CASE_MS);
      worst = Math.max(worst, max);
      rows.push(
        `  ${scenario.id}: медиана ${median.toFixed(1)} мс, максимум ${max.toFixed(1)} мс`,
      );
    }
    console.log(
      `[csg-corpus] замеры CSG (${scenarios.length} сценариев × ${RUNS} прогонов):\n${rows.join('\n')}\n  худший максимум: ${worst.toFixed(1)} мс`,
    );
  }, 180_000);
});
