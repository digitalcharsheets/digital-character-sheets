import { describe, expect, it } from 'vitest';

import {
  splitClosedPrimitivesByLine,
  type ScenePrimitive,
  type SceneRecord,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import {
  createdPaths,
  expectKnifeOk,
  knifeScene,
  rotationAbout,
} from '@tests/support/affine-knife';
import { ellipsePrimitive } from '@tests/support/scene-affine-fixtures';
import { point } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE AFFINE KNIFE: MEASURE 2/5/10 OPERANDS ────────────────
 * Замер 2/5/10 трансформированных операндов (эллипсы r=2×1.5 под поворотом
 * 30° вокруг собственного центра вдоль горизонтали y=8) для Split и Window
 * стен/заливок. В замер входит только вызов `splitClosedPrimitivesByLine`
 * (включая strict-валидацию мирового результата); прогрев — один прогон,
 * затем 3 замера, медиана и максимум. Пороги — мягкие стражи зависания и
 * деградации (медиана ≤ 500 мс, максимум ≤ 1500 мс на сценарий), не цель по
 * производительности; цифры печатаются таблицей и попадают в отчёт.
 */

const RUNS = 3;
const MEDIAN_SOFT_MS = 500;
const MAX_SOFT_MS = 1500;
const CENTERS = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21];
const SIZES = [2, 5, 10] as const;

type ScenarioId = 'split-fill' | 'split-wall' | 'window-fill' | 'window-wall';

interface Scenario {
  id: ScenarioId;
  label: string;
  role: 'water' | 'wall';
  window: boolean;
}

const SCENARIOS: readonly Scenario[] = [
  { id: 'split-fill', label: 'Split заливок', role: 'water', window: false },
  { id: 'split-wall', label: 'Split стен', role: 'wall', window: false },
  { id: 'window-fill', label: 'Window заливок', role: 'water', window: true },
  { id: 'window-wall', label: 'Window стен', role: 'wall', window: true },
];

function operands(size: number, role: 'water' | 'wall'): ScenePrimitive[] {
  return CENTERS.slice(0, size).map((cx, index) =>
    ellipsePrimitive({
      id: `sp_00000000${String(index + 1).padStart(2, '0')}`,
      cx,
      cy: 8,
      rx: 2,
      ry: 1.5,
      role,
      ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
      matrix: rotationAbout(30, cx, 8),
    }),
  );
}

interface Row {
  id: ScenarioId;
  label: string;
  size: number;
  median: number;
  max: number;
}

function runScenario(
  scenario: Scenario,
  size: number,
): SplitClosedPrimitivesResult | null {
  const primitives = operands(size, scenario.role);
  const scene: SceneRecord = knifeScene(...primitives);
  return splitClosedPrimitivesByLine(
    scene,
    primitives.map((primitive) => primitive.id),
    point(0, 8),
    point(24, 8),
    scenario.window ? { mode: 'window', windowSize: 1 } : {},
  );
}

function measure(
  scenario: Scenario,
  size: number,
): { row: Row; result: SplitClosedPrimitivesResult | null } {
  // Прогрев: JIT/ленивые модули не должны попасть в первый замер.
  const warm = runScenario(scenario, size);
  const times: number[] = [];
  let last = warm;
  for (let run = 0; run < RUNS; run += 1) {
    const started = performance.now();
    last = runScenario(scenario, size);
    times.push(performance.now() - started);
  }
  times.sort((left, right) => left - right);
  return {
    row: {
      id: scenario.id,
      label: scenario.label,
      size,
      median: times[Math.floor(RUNS / 2)],
      max: times[RUNS - 1],
    },
    result: last,
  };
}

describe('Аффинный нож: замер 2/5/10 операндов', () => {
  it('медиана/максимум по 4 сценариям × 2/5/10 операндов; таблица и мягкие пороги', () => {
    const rows: Row[] = [];
    for (const scenario of SCENARIOS) {
      for (const size of SIZES) {
        const { row, result } = measure(scenario, size);
        rows.push(row);
        // Геометрия и strict-валидация реально отработали, а не отменились.
        const parts = expectKnifeOk(result);
        expect(parts, `${row.id} n=${size}`).toHaveLength(size * 2);
        expect(
          result!.createdIds.length,
          `${row.id} n=${size}: создано частей`,
        ).toBe(size * 2);
        // Стены — открытые части, заливки — замкнутые; форма строгая (дуги).
        for (const part of createdPaths(result!)) {
          expect(part.contours[0].closed).toBe(scenario.role === 'water');
          expect(
            part.contours[0].segments.some((seg) => seg.type === 'A'),
          ).toBe(true);
        }
      }
    }
    expect(rows).toHaveLength(SCENARIOS.length * SIZES.length);
    expect(new Set(rows.map((row) => `${row.id}:${row.size}`)).size).toBe(
      rows.length,
    );
    for (const row of rows) {
      expect(
        row.median,
        `${row.id} n=${row.size}: медиана`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        row.max,
        `${row.id} n=${row.size}: максимум`,
      ).toBeGreaterThanOrEqual(row.median);
      expect(
        row.median,
        `${row.id} n=${row.size}: медиана ${row.median.toFixed(1)} мс — похоже на деградацию`,
      ).toBeLessThan(MEDIAN_SOFT_MS);
      expect(
        row.max,
        `${row.id} n=${row.size}: максимум ${row.max.toFixed(1)} мс — похоже на зависание`,
      ).toBeLessThan(MAX_SOFT_MS);
    }
    const table = rows
      .map(
        (row) =>
          `[knife-affine] ${row.label} n=${row.size}: медиана ${row.median.toFixed(1)} мс, максимум ${row.max.toFixed(1)} мс`,
      )
      .join('\n');
    console.log(table);
  });
});
