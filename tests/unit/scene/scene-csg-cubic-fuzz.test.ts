import { describe, expect, it } from 'vitest';

import {
  CUBIC_FUZZ_CASES,
  CUBIC_FUZZ_COUNT,
  CUBIC_PERF_SOFT_MS,
  expectCubicFuzzCase,
  generateCubicFuzzCases,
  measureCubicScenarios,
} from '@tests/support/csg-cubic-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C2: FUZZ И ЗАМЕРЫ ────────────────────────────────
 * Fuzz: детерминированный mulberry32 (`CUBIC_FUZZ_SEED`), 24 кейса с C:
 * якорь — kappa-blob или S-полоса (первый операнд, для subtract — база),
 * остальные 1–2 фигуры из rect/ellipse/arc/L-path/C-blob/C-S с перекрытием
 * якоря. Маленькие клипы не накрывают якорь целиком, поэтому C-граница
 * видна в каждом результате (`minCubes: 1`), а не только в части кейсов.
 *
 * Инварианты на каждом кейсе: вход strict v7, результат strict v7 и
 * детерминирован (двойной прогон без ids), C результата — подкуски de
 * Casteljau операндов (не хорды/32-угольник), площадь совпадает с
 * S0-оракулом `booleanCurved`, union не меньше любого операнда и не больше
 * их суммы, difference не больше базы.
 *
 * Замеры: 2/5/10 фигур, три семейства (blob+rect+ellipse цепочкой,
 * blob+ellipse+rect кольцом, S-полосы+эллипсы), merge и subtract; медиана и
 * максимум по 3 прогонам после прогрева. Порог — только мягкий страж
 * зависания; цифры идут в отчёт.
 */

describe('CSG C2: fuzz (C, детерминированный PRNG)', () => {
  it('генератор даёт заявленное число детерминированных кейсов с C', () => {
    expect(CUBIC_FUZZ_CASES).toHaveLength(CUBIC_FUZZ_COUNT);
    expect(CUBIC_FUZZ_COUNT).toBeGreaterThanOrEqual(20);
    expect(CUBIC_FUZZ_COUNT).toBeLessThanOrEqual(30);
    for (const kase of CUBIC_FUZZ_CASES) {
      expect(kase.kind === 'merge' || kase.kind === 'subtract').toBe(true);
      expect(kase.shapes.length).toBeGreaterThanOrEqual(2);
      expect(kase.shapes.length).toBeLessThanOrEqual(3);
      // Якорь — всегда C-фигура: в каждом кейсе есть что проверять на C.
      expect(['cubicBlob', 'cubicS']).toContain(kase.families[0]);
    }
    // Без Math.random: повторный вызов с тем же seed даёт тот же список.
    expect(generateCubicFuzzCases().map((kase) => kase.id)).toEqual(
      CUBIC_FUZZ_CASES.map((kase) => kase.id),
    );
    expect(CUBIC_FUZZ_CASES.map((kase) => kase.id)).toEqual(
      Array.from(
        { length: CUBIC_FUZZ_COUNT },
        (_, index) => `cubic-fuzz-${index + 1}`,
      ),
    );
    // Покрыты все семейства: rect/ellipse/arc/L-path/C-blob/C-S.
    const families = new Set(CUBIC_FUZZ_CASES.flatMap((kase) => kase.families));
    for (const family of [
      'rect',
      'ellipse',
      'arc',
      'pathL',
      'cubicBlob',
      'cubicS',
    ]) {
      expect(families.has(family), `нет семейства ${family}`).toBe(true);
    }
  });

  it.each(CUBIC_FUZZ_CASES)(
    '$id ($kind): инварианты, S0-оракул и строгий C',
    (kase) => {
      expectCubicFuzzCase(kase);
    },
  );
});

describe('CSG C2: замеры 2/5/10 фигур', () => {
  const RUNS = 3;

  it('blob/S-curve + rect/ellipse: медиана и максимум по 3 прогонам', () => {
    const rows = measureCubicScenarios(RUNS);
    expect(rows).toHaveLength(18);
    const worst = rows.reduce((max, row) => Math.max(max, row.max), 0);
    for (const row of rows) {
      expect(row.median).toBeGreaterThanOrEqual(0);
      expect(
        row.max,
        `${row.id}: ${row.max.toFixed(1)} мс — похоже на зависание`,
      ).toBeLessThan(CUBIC_PERF_SOFT_MS);
    }
    const lines = rows.map(
      (row) =>
        `  ${row.id}: медиана ${row.median.toFixed(1)} мс, максимум ${row.max.toFixed(1)} мс`,
    );
    console.log(
      `[csg-cubic] замеры C (${rows.length} сценариев × ${RUNS} прогонов):\n${lines.join('\n')}\n  худший максимум: ${worst.toFixed(1)} мс`,
    );
  }, 180_000);
});
