import { describe, expect, it } from 'vitest';

import {
  AFFINE_CSG_PERF_KINDS,
  AFFINE_CSG_PERF_RUNS,
  AFFINE_CSG_PERF_SIZES,
  expectAffinePerfRowLimits,
  formatAffineCsgPerfTable,
  measureAffineCsgPerf,
  summarizeAffineCsgPerf,
} from '@tests/support/affine-csg-perf';

/**
 * ─── LANDMARK: AFFINE CSG PERF: 2/5/10 ОПЕРАНДОВ ───────────────────────────
 * Замер мирового CSG на трансформированных кругах и замкнутых дугах:
 * 12 сценариев (2/5/10 × merge/subtract × circles/arcs), по 3 прогона после
 * прогрева; медиана и максимум — в отчёт этапа 4. Пороги только страхуют от
 * зависания/деградации: медиана ≤ 500 мс, максимум ≤ 1500 мс на сценарий.
 */

describe('мировой CSG: замер 2–10 операндов', () => {
  it('медиана и максимум по сценариям; результат каждого — strict в мире', () => {
    const started = performance.now();
    const rows = measureAffineCsgPerf(AFFINE_CSG_PERF_RUNS);
    const elapsed = performance.now() - started;

    expect(rows).toHaveLength(
      2 * AFFINE_CSG_PERF_SIZES.length * AFFINE_CSG_PERF_KINDS.length,
    );
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    for (const size of AFFINE_CSG_PERF_SIZES) {
      expect(rows.filter((row) => row.size === size)).toHaveLength(4);
    }
    for (const row of rows) {
      expectAffinePerfRowLimits(row);
      // merge обязан дать непустую область; subtract может быть пустым,
      // но площадь неотрицательна и результат уже прошёл strict-разбор.
      expect(row.area).toBeGreaterThanOrEqual(0);
      if (row.kind === 'merge') {
        expect(row.primitives, `${row.id}: пустой merge`).toBeGreaterThan(0);
        expect(row.area, `${row.id}: нулевая площадь merge`).toBeGreaterThan(0);
      }
    }

    const summary = summarizeAffineCsgPerf(rows);
    const lines = [
      formatAffineCsgPerfTable(rows, AFFINE_CSG_PERF_RUNS),
      `  худшая медиана: ${summary.worstMedian.toFixed(1)} мс, худший максимум: ${summary.worstMax.toFixed(1)} мс, весь замер: ${elapsed.toFixed(0)} мс`,
    ];
    console.log(lines.join('\n'));
  }, 180_000);
});
