import { describe, expect, it } from 'vitest';

import {
  booleanCurved,
  componentsToCurveRegion,
  pointInComponents,
  pointInRegion,
  splitRegionByLine,
} from '@/lib/scene';

import {
  CASE_RUNS,
  checkComponentsStructure,
  CORPUS_CASES,
  distanceToRings,
  expectBooleanOk,
  expectSplitOk,
  flattenRegionRings,
  FUZZ_CASES,
  halfPlaneRegion,
  holesInComponents,
  oracleBoolean,
  oracleBooleanContains,
  oracleComponentsArea,
  oracleRegion,
  pointInRings,
  probePoints,
  SHAPES,
  signedDistanceToLine,
  SPLIT_CASES,
  type CaseOpName,
} from '@tests/support/curve-corpus';

/**
 * ─── LANDMARK: CURVE CORPUS SHADOW VERIFICATION ───────────────────────────
 * Теневая проверка корпуса: всё, что можно посчитать без ядра, считается без
 * него. Площади и топология — через собственное уплотнение и
 * `polygon-clipping`; членство точек — через чётность пересечений с
 * уплотнёнными кольцами; в fuzz — инварианты площадей, оракул и детерминизм.
 * Пробы удалены от границ операндов на PROBE_MARGIN, поэтому допуски ядра и
 * погрешность уплотнения не влияют на ожидаемое членство: проверяется форма
 * результата, а не пограничный шум.
 */

/** Аналитика формы против оракула: фактический максимум — 6.2e-4. */
const SHAPE_ORACLE_TOL = 2e-3;

/** Площадь результата против оракула: ошибка уплотнения, максимум 6.3e-4. */
const RESULT_ORACLE_TOL = 5e-3;

/** Площадь компонент по уплотнению против точной `result.area`: максимум 8.3e-4. */
const COMPONENT_AREA_TOL = 3e-3;

/** Сторона разреза против оракула полуплоскости: фактический максимум 9.3e-7. */
const SPLIT_ORACLE_TOL = 2e-3;

/** Дистанция пробы до границ операндов и линии реза. */
const PROBE_MARGIN = 0.06;

/** Шаг сетки проб; смещения внутри сетки не попадают на оси и рёбра корпуса. */
const PROBE_STEP = 0.6;

/** Инварианты fuzz: максимум 1.2e-9 (fuzz-16, почти касательная circle-arc). */
const FUZZ_INVARIANT_TOL = 1e-6;

/** Площадь fuzz против оракула (уплотнение + клиппинг): максимум 8.9e-4. */
const FUZZ_ORACLE_TOL = 5e-3;

/** Площадь компонент fuzz по уплотнению: фактический максимум 8.9e-4. */
const FUZZ_COMPONENT_TOL = 3e-3;

/** Щедрые бюджеты: фактические мс печатаются, порог не флейкает. */
const SHADOW_BUDGET_MS = 20_000;
const FUZZ_BUDGET_MS = 20_000;

describe('тень корпуса: формы', () => {
  it('аналитика ↔ оракул и pointInRegion на пробах', () => {
    const started = performance.now();
    let probesChecked = 0;

    for (const shape of Object.values(SHAPES)) {
      // Метаданные видов сегментов должны описывать сами контуры формы.
      const kinds = new Set(
        shape.region.contours.flatMap((contour) =>
          contour.segments.map((segment) => segment.kind),
        ),
      );
      expect(
        [...kinds].sort(),
        `${shape.id}: виды сегментов в контурах`,
      ).toEqual(shape.kinds);

      const rings = flattenRegionRings(shape.region);
      const probes = probePoints(rings, PROBE_STEP).filter(
        (point) => distanceToRings(point, rings) >= PROBE_MARGIN,
      );
      expect(probes.length, `${shape.id}: пробы`).toBeGreaterThan(0);

      let inside = 0;
      for (const point of probes) {
        const expected = pointInRings(point, rings);
        if (expected) inside += 1;
        // Публичный pointInRegion (аналитический ray casting ядра) против
        // чётности пересечений с уплотнёнными кольцами.
        expect(
          pointInRegion(point, shape.region),
          `${shape.id}: pointInRegion(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`,
        ).toBe(expected);
      }
      probesChecked += probes.length;
      // Пробы должны покрывать и внутренность, и внешность, иначе проверка пуста.
      expect(inside, `${shape.id}: пробы внутри`).toBeGreaterThan(0);
      expect(inside, `${shape.id}: пробы снаружи`).toBeLessThan(probes.length);

      if (!shape.oracle) continue;
      const oracle = oracleRegion(shape.region);
      expect(
        Math.abs(oracle.area - shape.area),
        `${shape.id}: аналитика ${shape.area} vs оракул ${oracle.area}`,
      ).toBeLessThanOrEqual(SHAPE_ORACLE_TOL);
      expect(oracle.components, `${shape.id}: компоненты`).toBe(
        shape.components,
      );
      expect(oracle.holes, `${shape.id}: дырки`).toBe(shape.holes);
    }

    console.log(
      `[curve-shadow] формы: ${Object.keys(SHAPES).length} форм, проб pointInRegion ${probesChecked} за ${(performance.now() - started).toFixed(1)} мс`,
    );
  });
});

describe('тень корпуса: результаты булевых операций', () => {
  it('площадь/топология против оракула и членство проб', () => {
    const started = performance.now();
    let runsChecked = 0;
    let probesChecked = 0;

    for (const kase of CORPUS_CASES) {
      const ringsA = flattenRegionRings(kase.a.region);
      const ringsB = flattenRegionRings(kase.b.region);
      const probes = probePoints([...ringsA, ...ringsB], PROBE_STEP).filter(
        (point) =>
          distanceToRings(point, ringsA) >= PROBE_MARGIN &&
          distanceToRings(point, ringsB) >= PROBE_MARGIN,
      );
      expect(probes.length, `${kase.id}: пробы`).toBeGreaterThan(0);

      for (const run of CASE_RUNS) {
        const a = run.swap ? kase.b.region : kase.a.region;
        const b = run.swap ? kase.a.region : kase.b.region;
        const label = `${kase.id} ${run.name}`;
        const result = expectBooleanOk(booleanCurved(run.op, a, b));

        // 1. Оракул: приближённые многоугольники операндов + polygon-clipping.
        //    Для касаний/совпадений/самопересечения он неустойчив, поэтому
        //    сверяем только гладкие кейсы.
        if (kase.oracle) {
          const oracle = oracleBoolean(run.op, a, b);
          expect(
            Math.abs(result.area - oracle.area),
            `${label}: площадь ${result.area} vs оракул ${oracle.area}`,
          ).toBeLessThanOrEqual(RESULT_ORACLE_TOL);
          expect(
            result.components.length,
            `${label}: компоненты vs оракул`,
          ).toBe(oracle.components);
          expect(
            holesInComponents(result.components),
            `${label}: дырки vs оракул`,
          ).toBe(oracle.holes);
        }

        // 2. result.area против площади компонент, посчитанной независимым
        //    уплотнением: ловит расхождение отчёта о площади и геометрии.
        const componentArea = oracleComponentsArea(result.components);
        expect(
          Math.abs(result.area - componentArea),
          `${label}: result.area ${result.area} vs площадь компонент ${componentArea}`,
        ).toBeLessThanOrEqual(COMPONENT_AREA_TOL);

        // 3. Членство: и pointInComponents, и pointInRegion по
        //    componentsToCurveRegion должны совпасть с предикатом операции,
        //    посчитанным по независимым кольцам операндов. Для
        //    differenceReverse операнды предиката меняются местами (B−A).
        const resultRegion = componentsToCurveRegion(result.components);
        const predA = run.swap ? ringsB : ringsA;
        const predB = run.swap ? ringsA : ringsB;
        for (const point of probes) {
          const expectedInside = oracleBooleanContains(
            run.op,
            point,
            predA,
            predB,
          );
          expect(
            pointInComponents(point, result.components),
            `${label}: pointInComponents(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`,
          ).toBe(expectedInside);
          expect(
            pointInRegion(point, resultRegion),
            `${label}: pointInRegion(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`,
          ).toBe(expectedInside);
        }
        probesChecked += probes.length;
        runsChecked += 1;
      }
    }

    console.log(
      `[curve-shadow] результаты: ${runsChecked} прогонов, проб членства ${probesChecked} за ${(performance.now() - started).toFixed(1)} мс`,
    );
    expect(performance.now() - started).toBeLessThan(SHADOW_BUDGET_MS);
  });
});

describe('тень корпуса: splitRegionByLine', () => {
  it('стороны разреза совпадают с оракулом полуплоскости', () => {
    const started = performance.now();
    let probesChecked = 0;

    for (const split of SPLIT_CASES) {
      const rings = flattenRegionRings(split.region);
      const probes = probePoints(rings, PROBE_STEP).filter(
        (point) =>
          distanceToRings(point, rings) >= PROBE_MARGIN &&
          Math.abs(signedDistanceToLine(split.line, point)) >= PROBE_MARGIN,
      );
      expect(probes.length, `${split.id}: пробы`).toBeGreaterThan(0);

      const result = expectSplitOk(splitRegionByLine(split.region, split.line));

      for (const side of ['negative', 'positive'] as const) {
        const label = `${split.id} ${side}`;
        const components = result[side];
        // Сторона разреза = пересечение региона с полуплоскостью прямой.
        const oracle = oracleBoolean(
          'intersect',
          split.region,
          halfPlaneRegion(split.line, side),
        );
        expect(
          Math.abs(oracleComponentsArea(components) - oracle.area),
          `${label}: площадь компонент vs оракул стороны ${oracle.area}`,
        ).toBeLessThanOrEqual(SPLIT_ORACLE_TOL);
        expect(components.length, `${label}: компоненты vs оракул`).toBe(
          oracle.components,
        );
        expect(holesInComponents(components), `${label}: дырки vs оракул`).toBe(
          oracle.holes,
        );

        for (const point of probes) {
          const inRegion = pointInRings(point, rings);
          const signed = signedDistanceToLine(split.line, point);
          const onSide = side === 'negative' ? signed < 0 : signed > 0;
          expect(
            pointInComponents(point, components),
            `${label}: pointInComponents(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`,
          ).toBe(inRegion && onSide);
        }
        probesChecked += probes.length;
      }
    }

    console.log(
      `[curve-shadow] splitRegionByLine: ${SPLIT_CASES.length} кейсов, проб ${probesChecked} за ${(performance.now() - started).toFixed(1)} мс`,
    );
  });
});

describe('тень корпуса: fuzz', () => {
  it('случайные формы: инварианты площадей, оракул и детерминизм', () => {
    const started = performance.now();
    let maxInvariant = 0;
    let maxOracle = 0;
    let maxComponent = 0;
    let runs = 0;

    for (const fcase of FUZZ_CASES) {
      // Операнды: аналитическая площадь (замкнутая формула / масштаб базовой
      // формы) должна совпасть с оракулом; форма простая (1 компонента).
      for (const shape of [fcase.a, fcase.b]) {
        const oracle = oracleRegion(shape.region);
        expect(
          Math.abs(oracle.area - shape.area),
          `${fcase.id} ${shape.kind}: аналитика ${shape.area} vs оракул ${oracle.area}`,
        ).toBeLessThanOrEqual(SHAPE_ORACLE_TOL);
        expect(oracle.components, `${fcase.id} ${shape.kind}: компоненты`).toBe(
          1,
        );
        expect(oracle.holes, `${fcase.id} ${shape.kind}: дырки`).toBe(0);
      }

      const areaA = fcase.a.area;
      const areaB = fcase.b.area;
      const areas = new Map<CaseOpName, number>();

      for (const run of CASE_RUNS) {
        const a = run.swap ? fcase.b.region : fcase.a.region;
        const b = run.swap ? fcase.a.region : fcase.b.region;
        const label = `${fcase.id} ${run.name}`;
        const result = expectBooleanOk(booleanCurved(run.op, a, b));

        expect(
          checkComponentsStructure(result.components),
          `${label}: структура петель`,
        ).toEqual([]);
        expect(Number.isFinite(result.area), `${label}: площадь конечна`).toBe(
          true,
        );
        expect(
          result.area,
          `${label}: площадь неотрицательна`,
        ).toBeGreaterThanOrEqual(0);

        const componentError = Math.abs(
          result.area - oracleComponentsArea(result.components),
        );
        if (componentError > maxComponent) maxComponent = componentError;
        expect(
          componentError,
          `${label}: result.area ${result.area} vs площадь компонент`,
        ).toBeLessThanOrEqual(FUZZ_COMPONENT_TOL);

        const oracle = oracleBoolean(run.op, a, b);
        const oracleError = Math.abs(result.area - oracle.area);
        if (oracleError > maxOracle) maxOracle = oracleError;
        expect(
          oracleError,
          `${label}: площадь ${result.area} vs оракул ${oracle.area}`,
        ).toBeLessThanOrEqual(FUZZ_ORACLE_TOL);
        expect(result.components.length, `${label}: компоненты vs оракул`).toBe(
          oracle.components,
        );
        expect(
          holesInComponents(result.components),
          `${label}: дырки vs оракул`,
        ).toBe(oracle.holes);

        // Детерминизм: тот же seed и те же операнды — тот же результат.
        const again = expectBooleanOk(booleanCurved(run.op, a, b));
        expect(again, `${label}: детерминизм`).toEqual(result);

        areas.set(run.name, result.area);
        runs += 1;
      }

      const union = areas.get('union')!;
      const intersect = areas.get('intersect')!;
      const difference = areas.get('difference')!;
      const differenceReverse = areas.get('differenceReverse')!;
      const xor = areas.get('xor')!;
      const invariantErrors = [
        Math.abs(union + intersect - areaA - areaB),
        Math.abs(difference - (areaA - intersect)),
        Math.abs(differenceReverse - (areaB - intersect)),
        Math.abs(xor - (union - intersect)),
      ];
      const worst = Math.max(...invariantErrors);
      if (worst > maxInvariant) maxInvariant = worst;
      expect(
        worst,
        `${fcase.id}: инварианты (union=${union}, inter=${intersect}, diff=${difference}, diffRev=${differenceReverse}, xor=${xor}, A=${areaA}, B=${areaB})`,
      ).toBeLessThanOrEqual(FUZZ_INVARIANT_TOL);
    }

    const elapsed = performance.now() - started;
    console.log(
      `[curve-shadow] fuzz: ${FUZZ_CASES.length} кейсов × ${CASE_RUNS.length} = ${runs} прогонов за ${elapsed.toFixed(1)} мс; max инвариант=${maxInvariant.toExponential(2)}, max оракул=${maxOracle.toExponential(2)}, max компоненты=${maxComponent.toExponential(2)}`,
    );
    expect(elapsed, 'fuzz должен укладываться в щедрый бюджет').toBeLessThan(
      FUZZ_BUDGET_MS,
    );
  });
});
