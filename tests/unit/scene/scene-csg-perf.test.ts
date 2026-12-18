import { describe, expect, it } from 'vitest';

import {
  formatStage4PerfTable,
  measureStage4Perf,
  STAGE4_C1_REFERENCE_MAX_MS,
  STAGE4_C2_REFERENCE_MAX_MS,
  STAGE4_PERF_MAX_SOFT_MS,
  STAGE4_PERF_MEDIAN_SOFT_MS,
  STAGE4_PERF_REGRESSION_FACTOR,
  STAGE4_PERF_RUNS,
  summarizeStage4Perf,
} from '@tests/support/csg-stage4';

/**
 * ─── LANDMARK: CSG C4: ЗАМЕРЫ 2/5/10 ФИГУР L/A И C ─────────────────────────
 * Единая таблица C4: 18 сценариев L/A (simple / denseL / denseA × 2/5/10 ×
 * merge/subtract) и 18 сценариев C (blobChain / blobRing / sCurveChain ×
 * 2/5/10 × merge/subtract), по 4 прогона после прогрева; медиана и максимум
 * в мс. В замер входит только `booleanOperation`; strict v7 и инварианты
 * (для C — ещё подкуски de Casteljau) проверяются до/после цикла, чтобы не
 * искажать цифры.
 *
 * Пороги — только мягкие стражи зависания и деградации, не цель по
 * производительности: медиана ≤ 500 мс, максимум ≤ 1500 мс на сценарий;
 * худший максимум L/A и C сравнивается с опорными замерами C1/C2 (93.8 и
 * 33.2 мс на этом стенде) с запасом ×5. Опорные числа — не догма: при
 * превышении сначала смотрим, не шумит ли стенд, и только потом сообщаем
 * lead'у о деградации, не подгоняя тест.
 *
 * `data-testid`/мемоизация превью (панель Boolean) уже покрыты
 * `scene-boolean-feedback.test.ts`; здесь они не дублируются — замеряется
 * чистая геометрия CSG без React/превью.
 */

describe('CSG C4: замеры 2/5/10 фигур L/A и C', () => {
  it('медиана и максимум по 4 прогонам после прогрева; таблица и сверка с C1/C2', () => {
    const started = performance.now();
    const rows = measureStage4Perf(STAGE4_PERF_RUNS);
    const elapsed = performance.now() - started;
    expect(rows).toHaveLength(36);
    expect(new Set(rows.map((row) => row.id)).size).toBe(36);
    expect(rows.filter((row) => row.group === 'LA')).toHaveLength(18);
    expect(rows.filter((row) => row.group === 'C')).toHaveLength(18);
    for (const size of [2, 5, 10]) {
      expect(
        rows.filter((row) => row.size === size),
        `нет сценариев на ${size} фигур`,
      ).toHaveLength(12);
    }
    for (const kind of ['merge', 'subtract'] as const) {
      expect(rows.filter((row) => row.kind === kind)).toHaveLength(18);
    }

    for (const row of rows) {
      expect(row.median, `${row.id}: медиана`).toBeGreaterThanOrEqual(0);
      expect(
        row.max,
        `${row.id}: максимум меньше медианы`,
      ).toBeGreaterThanOrEqual(row.median);
      expect(
        row.median,
        `${row.id}: медиана ${row.median.toFixed(1)} мс — похоже на деградацию`,
      ).toBeLessThan(STAGE4_PERF_MEDIAN_SOFT_MS);
      expect(
        row.max,
        `${row.id}: максимум ${row.max.toFixed(1)} мс — похоже на зависание`,
      ).toBeLessThan(STAGE4_PERF_MAX_SOFT_MS);
    }

    const summary = summarizeStage4Perf(rows);
    expect(
      summary.laWorstMax,
      `L/A деградировали: худший максимум ${summary.laWorstMax.toFixed(1)} мс против опорных ${STAGE4_C1_REFERENCE_MAX_MS} мс`,
    ).toBeLessThanOrEqual(
      STAGE4_PERF_REGRESSION_FACTOR * STAGE4_C1_REFERENCE_MAX_MS,
    );
    expect(
      summary.cWorstMax,
      `C деградировали: худший максимум ${summary.cWorstMax.toFixed(1)} мс против опорных ${STAGE4_C2_REFERENCE_MAX_MS} мс`,
    ).toBeLessThanOrEqual(
      STAGE4_PERF_REGRESSION_FACTOR * STAGE4_C2_REFERENCE_MAX_MS,
    );
    expect(summary.overallWorstMax).toBeLessThan(STAGE4_PERF_MAX_SOFT_MS);

    const lines = [
      formatStage4PerfTable(rows, STAGE4_PERF_RUNS),
      `  L/A: худший максимум ${summary.laWorstMax.toFixed(1)} мс (опорный C1 ${STAGE4_C1_REFERENCE_MAX_MS} мс, ×${(summary.laWorstMax / STAGE4_C1_REFERENCE_MAX_MS).toFixed(2)})`,
      `  C: худший максимум ${summary.cWorstMax.toFixed(1)} мс (опорный C2 ${STAGE4_C2_REFERENCE_MAX_MS} мс, ×${(summary.cWorstMax / STAGE4_C2_REFERENCE_MAX_MS).toFixed(2)})`,
      `  худший максимум: ${summary.overallWorstMax.toFixed(1)} мс, худшая медиана: ${summary.overallWorstMedian.toFixed(1)} мс, замер: ${elapsed.toFixed(0)} мс`,
    ];
    console.log(lines.join('\n'));
  }, 180_000);
});
