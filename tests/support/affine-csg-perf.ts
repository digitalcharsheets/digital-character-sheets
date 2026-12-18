import { expect } from 'vitest';

import {
  booleanOperation,
  parseSceneValue,
  type CsgKind,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  operandCircle,
  operandClosedArc,
  resultArea,
  sceneOf,
} from './affine-csg';
import { ROTATE_30 } from './scene-affine-fixtures';

/**
 * ─── LANDMARK: AFFINE CSG PERF ────────────────────────────────────────────
 * Замер мирового CSG на 2/5/10 трансформированных операндах (круги и
 * замкнутые дуги под `ROTATE_30`): merge и subtract, по 3 прогона после
 * прогрева, медиана и максимум в мс. Меряется только `booleanOperation`;
 * strict-разбор результата — после замера, чтобы не искажать цифры.
 *
 * Пороги — мягкие стражи зависания, а не цель: медиана ≤ 500 мс, максимум
 * ≤ 1500 мс на сценарий (как у `csg-stage4`); при превышении сначала смотрим
 * на шум стенда, потом на деградацию.
 *
 * Только тесты: рантайм и корпус сюда не импортируют.
 */

export const AFFINE_CSG_PERF_RUNS = 3;
export const AFFINE_CSG_PERF_MEDIAN_SOFT_MS = 500;
export const AFFINE_CSG_PERF_MAX_SOFT_MS = 1500;

export type AffinePerfFamily = 'circles' | 'arcs';
export const AFFINE_CSG_PERF_SIZES = [2, 5, 10] as const;
export const AFFINE_CSG_PERF_KINDS: readonly CsgKind[] = ['merge', 'subtract'];

export interface AffinePerfRow {
  id: string;
  family: AffinePerfFamily;
  size: number;
  kind: CsgKind;
  /** Медиана и максимум по прогонам, мс. */
  median: number;
  max: number;
  /** Примитивов и площадь результата (валидность проверена strict-разбором). */
  primitives: number;
  area: number;
}

function operandId(index: number): string {
  return `sp_${String(index).padStart(10, '0')}`;
}

/**
 * Операнды сценария: `circles` — база r=2.2 в (8, 8) и меньшие круги r=1.4
 * на орбите 1.8; `arcs` — закрытые дуги rx=2.8/ry=1.8 (база) и rx=2/ry=1.2
 * на орбите 1.0. Все под `ROTATE_30` (мир off-grid → маппинг в path A).
 */
export function buildAffinePerfOperands(
  family: AffinePerfFamily,
  size: number,
): ScenePrimitive[] {
  const operands: ScenePrimitive[] = [];
  for (let index = 0; index < size; index += 1) {
    const angle = (2 * Math.PI * index) / size;
    const orbit = index === 0 ? 0 : family === 'circles' ? 1.8 : 1.0;
    const cx = 8 + orbit * Math.cos(angle);
    const cy = 8 + orbit * Math.sin(angle);
    if (family === 'circles') {
      operands.push(
        operandCircle(operandId(index), ROTATE_30, {
          cx,
          cy,
          r: index === 0 ? 2.2 : 1.4,
        }),
      );
    } else {
      operands.push(
        operandClosedArc(operandId(index), ROTATE_30, {
          cx,
          cy,
          rx: index === 0 ? 2.8 : 2,
          ry: index === 0 ? 1.8 : 1.2,
          start: 0,
          end: 220,
        }),
      );
    }
  }
  return operands;
}

/** Один прогон сценария: операция + strict-разбор результата. */
function runScenario(
  family: AffinePerfFamily,
  size: number,
  kind: CsgKind,
): { primitives: number; area: number } {
  const operands = buildAffinePerfOperands(family, size);
  const result = booleanOperation(sceneOf(...operands), {
    kind,
    ids: operands.map((operand) => operand.id),
  });
  if (!result.ok) {
    throw new Error(`замер ${family}/${size}/${kind}: отказ ${result.reason}`);
  }
  parseSceneValue(result.scene, null, false);
  return {
    primitives: result.scene.primitives.length,
    area: resultArea(result.scene.primitives),
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

/** Замер всех сценариев: прогрев, затем `runs` прогонов каждого. */
export function measureAffineCsgPerf(
  runs = AFFINE_CSG_PERF_RUNS,
): AffinePerfRow[] {
  const rows: AffinePerfRow[] = [];
  for (const family of ['circles', 'arcs'] as const) {
    for (const size of AFFINE_CSG_PERF_SIZES) {
      for (const kind of AFFINE_CSG_PERF_KINDS) {
        runScenario(family, size, kind);
        const times: number[] = [];
        let last = { primitives: 0, area: 0 };
        for (let run = 0; run < runs; run += 1) {
          const started = performance.now();
          last = runScenario(family, size, kind);
          times.push(performance.now() - started);
        }
        rows.push({
          id: `${family}/${size}/${kind}`,
          family,
          size,
          kind,
          median: median(times),
          max: Math.max(...times),
          primitives: last.primitives,
          area: last.area,
        });
      }
    }
  }
  return rows;
}

export function formatAffineCsgPerfTable(
  rows: readonly AffinePerfRow[],
  runs = AFFINE_CSG_PERF_RUNS,
): string {
  const lines = [
    `Мировой CSG: ${rows.length} сценариев, ${runs} прогона после прогрева (мс)`,
    '  сценарий                 медиана   макс   частей   площадь',
  ];
  for (const row of rows) {
    lines.push(
      `  ${row.id.padEnd(24)} ${row.median.toFixed(1).padStart(7)} ${row.max
        .toFixed(1)
        .padStart(7)} ${String(row.primitives).padStart(8)} ${row.area
        .toFixed(1)
        .padStart(10)}`,
    );
  }
  return lines.join('\n');
}

/**
 * Мягкие пороги строки замера: медиана ≤ `AFFINE_CSG_PERF_MEDIAN_SOFT_MS`,
 * максимум ≤ `AFFINE_CSG_PERF_MAX_SOFT_MS`; максимум не меньше медианы.
 * Вынесено в support, чтобы тест и отчёт делили один набор правил.
 */
export function expectAffinePerfRowLimits(row: AffinePerfRow): void {
  expect(row.median, `${row.id}: медиана`).toBeGreaterThanOrEqual(0);
  expect(row.max, `${row.id}: максимум меньше медианы`).toBeGreaterThanOrEqual(
    row.median,
  );
  expect(
    row.median,
    `${row.id}: медиана ${row.median.toFixed(1)} мс — деградация`,
  ).toBeLessThan(AFFINE_CSG_PERF_MEDIAN_SOFT_MS);
  expect(
    row.max,
    `${row.id}: максимум ${row.max.toFixed(1)} мс — зависание`,
  ).toBeLessThan(AFFINE_CSG_PERF_MAX_SOFT_MS);
}

/** Сводка: худшие медиана/максимум по всем сценариям. */
export function summarizeAffineCsgPerf(rows: readonly AffinePerfRow[]): {
  worstMedian: number;
  worstMax: number;
} {
  return {
    worstMedian: Math.max(...rows.map((row) => row.median)),
    worstMax: Math.max(...rows.map((row) => row.max)),
  };
}
