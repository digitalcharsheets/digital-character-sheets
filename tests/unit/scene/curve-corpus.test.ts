import { describe, expect, it } from 'vitest';

import { booleanCurved, splitRegionByLine } from '@/lib/scene';

import {
  CASE_RUNS,
  checkComponentsStructure,
  CORPUS_CASES,
  expectBooleanOk,
  expectSplitOk,
  HALF_PLANE_TOL,
  holesInComponents,
  kindsInComponents,
  oracleComponentsArea,
  sampleSegment,
  segmentsInComponents,
  signedDistanceToLine,
  SPLIT_CASES,
  type CaseOpName,
} from '@tests/support/curve-corpus';

/**
 * ─── LANDMARK: CURVE CORPUS TESTS ─────────────────────────────────────────
 * Корпус S0-ядра кривых: булевы операции над формами из мировых сегментов и
 * разрез региона прямой. Здесь проверяются аналитические площади (замкнутые
 * формулы, не снятые с реализации), инварианты включения-исключения,
 * компоненты/дырки, строгость типов сегментов, замкнутость и ориентация
 * петель, детерминизм и время прогона.
 *
 * Независимая тень (полигональный оракул, точечные пробы, fuzz) живёт в
 * `curve-corpus-shadow.test.ts`: площадь результата сверяется там с
 * `flatten + polygon-clipping`, а не с ядром.
 */

/**
 * Допуск сверки с аналитикой. Площадь компонент ядро считает точно (интеграл
 * Грина по L/A/C), поэтому запас нужен только на численные корни пересечений.
 * Фактический максимум по корпусу — 7.1e-15 (ellipse-ellipse union).
 */
const ANALYTIC_TOL = 1e-6;

/**
 * Допуск инвариантов: несколько точных площадей складываются/вычитаются.
 * Фактический максимум — 3.6e-15 (circle-tangent-internal).
 */
const INVARIANT_TOL = 1e-6;

/**
 * Площадь компонент разреза считается по уплотнённой границе (не ядром),
 * поэтому допуск мягче: фактический максимум — 1.8e-4 (split-arc-contour).
 */
const FLATTEN_AREA_TOL = 1e-3;

/** Щедрый бюджет: не флейкать на медленной машине; фактические мс печатаем. */
const CORPUS_BUDGET_MS = 15_000;

describe('корпус кривых: булевы операции', () => {
  it('площади, компоненты, типы и инварианты на кейсах корпуса', () => {
    const started = performance.now();
    let checked = 0;

    for (const kase of CORPUS_CASES) {
      const results = new Map<CaseOpName, ReturnType<typeof expectBooleanOk>>();
      for (const run of CASE_RUNS) {
        const expected = kase.expected[run.name];
        const a = run.swap ? kase.b.region : kase.a.region;
        const b = run.swap ? kase.a.region : kase.b.region;
        const label = `${kase.id} ${run.name}`;
        const result = expectBooleanOk(booleanCurved(run.op, a, b));
        results.set(run.name, result);

        // Структура: петли замкнуты, сегменты не вырождены, ориентация
        // «интерьер слева» (внешние петли < 0, дырки > 0).
        expect(
          checkComponentsStructure(result.components),
          `${label}: структура петель`,
        ).toEqual([]);
        expect(result.components.length, `${label}: компоненты`).toBe(
          expected.components,
        );
        expect(holesInComponents(result.components), `${label}: дырки`).toBe(
          expected.holes,
        );
        // Строгость типов: дуги остаются A, кубики — C, прямые — L.
        expect(
          kindsInComponents(result.components),
          `${label}: типы сегментов`,
        ).toEqual(expected.kinds);
        expect(Number.isFinite(result.area), `${label}: площадь конечна`).toBe(
          true,
        );
        expect(
          result.area,
          `${label}: площадь неотрицательна`,
        ).toBeGreaterThanOrEqual(0);
        if (expected.area !== null) {
          expect(
            Math.abs(result.area - expected.area),
            `${label}: площадь ${result.area} vs аналитика ${expected.area}`,
          ).toBeLessThanOrEqual(ANALYTIC_TOL);
        }
        checked += 1;
      }

      const union = results.get('union')!;
      const intersect = results.get('intersect')!;
      const difference = results.get('difference')!;
      const differenceReverse = results.get('differenceReverse')!;
      const xor = results.get('xor')!;
      const areaA = kase.a.area;
      const areaB = kase.b.area;

      // Включение-исключение: соотношения площадей не зависят от того, как
      // именно ядро режет границы, поэтому ловят и ошибки пересечений, и
      // потерянные/задвоенные куски, даже там, где нет замкнутой формулы.
      expect(
        Math.abs(union.area + intersect.area - areaA - areaB),
        `${kase.id}: A∪B + A∩B (${union.area} + ${intersect.area}) vs A + B (${areaA} + ${areaB})`,
      ).toBeLessThanOrEqual(INVARIANT_TOL);
      expect(
        Math.abs(difference.area - (areaA - intersect.area)),
        `${kase.id}: A−B (${difference.area}) vs A − A∩B (${areaA} − ${intersect.area})`,
      ).toBeLessThanOrEqual(INVARIANT_TOL);
      expect(
        Math.abs(differenceReverse.area - (areaB - intersect.area)),
        `${kase.id}: B−A (${differenceReverse.area}) vs B − A∩B (${areaB} − ${intersect.area})`,
      ).toBeLessThanOrEqual(INVARIANT_TOL);
      expect(
        Math.abs(xor.area - (union.area - intersect.area)),
        `${kase.id}: xor (${xor.area}) vs A∪B − A∩B (${union.area} − ${intersect.area})`,
      ).toBeLessThanOrEqual(INVARIANT_TOL);
    }

    const elapsed = performance.now() - started;
    console.log(
      `[curve-corpus] булевы операции: ${CORPUS_CASES.length} кейсов × ${CASE_RUNS.length} = ${checked} прогонов за ${elapsed.toFixed(1)} мс`,
    );
    expect(elapsed, 'корпус должен укладываться в щедрый бюджет').toBeLessThan(
      CORPUS_BUDGET_MS,
    );
  });

  it('детерминизм: повторный вызов даёт структурно равный результат', () => {
    const started = performance.now();
    let runs = 0;
    for (const kase of CORPUS_CASES) {
      for (const run of CASE_RUNS) {
        const a = run.swap ? kase.b.region : kase.a.region;
        const b = run.swap ? kase.a.region : kase.b.region;
        const label = `${kase.id} ${run.name}`;
        const first = expectBooleanOk(booleanCurved(run.op, a, b));
        const second = expectBooleanOk(booleanCurved(run.op, a, b));
        // Сравниваем целиком: порядок компонент/сегментов и площади обязаны
        // совпадать бит-в-бит, иначе результат зависит от нестабильной
        // сортировки или скрытого состояния.
        expect(second, `${label}: повторный прогон`).toEqual(first);
        runs += 1;
      }
    }
    console.log(
      `[curve-corpus] детерминизм: ${runs} повторных прогонов за ${(performance.now() - started).toFixed(1)} мс`,
    );
  });
});

describe('корпус кривых: splitRegionByLine', () => {
  it('режет круг, прямоугольник, кольцо и дуговой контур', () => {
    const started = performance.now();
    let segmentsChecked = 0;

    for (const split of SPLIT_CASES) {
      const result = expectSplitOk(splitRegionByLine(split.region, split.line));
      const sideArea = {
        negative: oracleComponentsArea(result.negative),
        positive: oracleComponentsArea(result.positive),
      };

      // Разрез не меняет площадь: сумма сторон равна площади исходного региона.
      expect(
        Math.abs(sideArea.negative + sideArea.positive - split.area),
        `${split.id}: сумма сторон (${sideArea.negative} + ${sideArea.positive}) vs ${split.area}`,
      ).toBeLessThanOrEqual(FLATTEN_AREA_TOL);

      for (const side of ['negative', 'positive'] as const) {
        const components = result[side];
        const expected = split[side];
        const label = `${split.id} ${side}`;
        expect(
          checkComponentsStructure(components),
          `${label}: структура петель`,
        ).toEqual([]);
        expect(components.length, `${label}: компоненты`).toBe(
          expected.components,
        );
        expect(holesInComponents(components), `${label}: дырки`).toBe(
          expected.holes,
        );
        expect(kindsInComponents(components), `${label}: типы`).toEqual(
          expected.kinds,
        );
        expect(
          Math.abs(sideArea[side] - expected.area),
          `${label}: площадь ${sideArea[side]} vs аналитика ${expected.area}`,
        ).toBeLessThanOrEqual(FLATTEN_AREA_TOL);

        // Каждый сегмент стороны (включая середины и концы) лежит в своей
        // полуплоскости; точки на линии реза допустимы с обеих сторон.
        for (const seg of segmentsInComponents(components)) {
          for (const point of sampleSegment(seg)) {
            const signed = signedDistanceToLine(split.line, point);
            const violation = side === 'negative' ? signed : -signed;
            expect(
              violation,
              `${label}: сегмент ${seg.kind} вышел из полуплоскости (signed=${signed})`,
            ).toBeLessThanOrEqual(HALF_PLANE_TOL);
            segmentsChecked += 1;
          }
        }
      }

      // Детерминизм разреза: тот же нож — тот же результат.
      const again = expectSplitOk(splitRegionByLine(split.region, split.line));
      expect(again, `${split.id}: повторный разрез`).toEqual(result);
    }

    console.log(
      `[curve-corpus] splitRegionByLine: ${SPLIT_CASES.length} кейсов, точек сегментов ${segmentsChecked} за ${(performance.now() - started).toFixed(1)} мс`,
    );
  });
});
