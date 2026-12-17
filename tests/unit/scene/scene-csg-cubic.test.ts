import { describe, expect, it } from 'vitest';

import type { ScenePrimitive } from '@/lib/scene';

import {
  arc,
  csgScene,
  expectSameGeometry,
  expectStrictScene,
  primitiveArea,
  primitivesArea,
  rect,
  requestFor,
} from '@tests/support/csg-corpus';
import {
  AC_AREA,
  blob,
  BLOB_AREA,
  catmullRomPath,
  CIRCLE_APPROX_TOL,
  countCubicSegments,
  countPathSegments,
  CR_AREA,
  CR_RECT,
  CUBIC_CIRCLE_R2_AREA,
  CUBIC_CORPUS_GROUPS,
  cubicCircle,
  expectCubicCase,
  runCubicEntry,
  S_CURVE_AREA,
  v6CatmullRomScene,
  type CubicSpec,
} from '@tests/support/csg-cubic-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C2: КУБИЧЕСКИЕ КРИВЫЕ ──────────────────────────
 * Приёмочный корпус точного CSG с кубическими `path`: blob, S-полоса,
 * A+C-контур, Catmull-Rom из v6-миграции, N=3, смешанные контуры, дырки,
 * острова, касания и совпадения. Таблицы кейсов и строгий C-чекер живут в
 * `tests/support/csg-cubic-corpus.ts`; здесь — прогон таблиц и отдельные
 * сценарии: миграция v6, порядок операндов, кубический круг ≈ πr².
 *
 * В каждом успешном кейсе проверяются: strict v7, детерминизм (двойной
 * прогон без ids), площадь (аналитика/Грин и/или S0-оракул `booleanCurved`),
 * наличие C там, где граница — кубика, и точные подкуски de Casteljau
 * (хорда, 32-угольник или рефит не пройдут). Отказы и лимиты — в
 * `scene-csg-cubic-limits.test.ts`, fuzz и замеры — в `-fuzz.test.ts`.
 */

for (const group of CUBIC_CORPUS_GROUPS) {
  describe(group.title, () => {
    for (const entry of group.cases) {
      it(entry.name, () => {
        runCubicEntry(entry);
      });
    }
  });
}

describe('CSG C2: мигрированный v6-путь и Catmull-Rom', () => {
  it('upgradeSceneV6: anchors → C-контур, форма как у makePath, C в результате', () => {
    const migrated = v6CatmullRomScene();
    expectStrictScene(migrated);
    const migratedPath = migrated.primitives.find(
      (primitive) => primitive.kind === 'path',
    );
    expect(migratedPath).toBeDefined();
    if (!migratedPath || migratedPath.kind !== 'path') return;
    // Миграция и makePath используют одну формулу Catmull-Rom 1/6: контуры
    // совпадают по контрольным точкам, а не только по площади.
    const reference = catmullRomPath();
    expect(migrated.primitives).toHaveLength(2);
    expectSameGeometry([migratedPath], [reference]);
    expect(countCubicSegments([migratedPath])).toBe(6);
    expect(primitiveArea(migratedPath)).toBeCloseTo(CR_AREA, 6);
    expect(primitiveArea(reference)).toBeCloseTo(CR_AREA, 6);

    // Boolean с прямоугольником по краю: C остаётся C, площадь — S0-оракул.
    const clip = migrated.primitives.find(
      (primitive) => primitive.kind === 'rect',
    );
    expect(clip).toBeDefined();
    if (!clip) return;
    const request = { kind: 'merge' as const, ids: [migratedPath.id, clip.id] };
    const migratedRun = expectCubicCase(migrated, request, {
      kinds: ['path'],
      pathContours: [1],
      minCubes: 4,
      oracle: true,
    });
    expect(countCubicSegments(migratedRun.results)).toBeGreaterThanOrEqual(4);

    const referenceScene = csgScene([
      reference,
      rect(CR_RECT.x, CR_RECT.y, CR_RECT.w, CR_RECT.h),
    ]);
    const referenceRun = expectCubicCase(
      referenceScene,
      requestFor(referenceScene.primitives, 'merge'),
      { kinds: ['path'], pathContours: [1], minCubes: 4, oracle: true },
    );
    expectSameGeometry(migratedRun.results, referenceRun.results);
    expect(primitivesArea(migratedRun.results)).toBeCloseTo(
      primitivesArea(referenceRun.results),
      6,
    );
  });

  it('makePath (closed) ∪ и ∖ rect: строгий C и площадь S0-оракул', () => {
    const path = catmullRomPath();
    const clip = rect(CR_RECT.x, CR_RECT.y, CR_RECT.w, CR_RECT.h);
    const cases: {
      shapes: ScenePrimitive[];
      kind: 'merge' | 'subtract';
      spec: CubicSpec;
    }[] = [
      {
        shapes: [path, clip],
        kind: 'merge',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 4,
          oracle: true,
        },
      },
      {
        shapes: [path, clip],
        kind: 'subtract',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 4,
          oracle: true,
        },
      },
      {
        shapes: [clip, path],
        kind: 'subtract',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 2,
          oracle: true,
        },
      },
    ];
    for (const item of cases) {
      const run = expectCubicCase(
        csgScene(item.shapes),
        requestFor(item.shapes, item.kind),
        item.spec,
      );
      expect(countCubicSegments(run.results)).toBeGreaterThanOrEqual(
        item.spec.minCubes ?? 1,
      );
    }
  });
});

describe('CSG C2: порядок операндов и ids', () => {
  it('порядок сцены и ids не влияет на геометрию (union и difference с baseId)', () => {
    const scenarios: {
      shapes: ScenePrimitive[];
      kind: 'merge' | 'subtract';
      baseIndex?: number;
      spec: CubicSpec;
    }[] = [
      {
        shapes: [blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
        kind: 'merge',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 4,
          oracle: true,
        },
      },
      {
        shapes: [blob(8, 8, 3, 2), blob(11, 8, 3, 2)],
        kind: 'merge',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 6,
          oracle: true,
        },
      },
      {
        shapes: [
          arc(8, 8, 2.5, 2.5, 0, 180),
          blob(8, 8, 3, 2),
          rect(9, 5, 4, 6),
        ],
        kind: 'subtract',
        baseIndex: 1,
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 3,
          oracle: true,
        },
      },
      {
        shapes: [blob(8, 8, 3, 2), blob(11, 8, 3, 2), blob(9.5, 8, 3, 2)],
        kind: 'merge',
        spec: {
          kinds: ['path'],
          pathContours: [1],
          minCubes: 6,
          oracle: true,
        },
      },
    ];
    for (const scenario of scenarios) {
      const baseId =
        scenario.baseIndex === undefined
          ? undefined
          : scenario.shapes[scenario.baseIndex].id;
      const forward = csgScene(scenario.shapes);
      const forwardRun = expectCubicCase(
        forward,
        requestFor(scenario.shapes, scenario.kind, baseId),
        scenario.spec,
      );
      const reversedShapes = [...scenario.shapes].reverse();
      const reversed = csgScene(reversedShapes);
      const reversedRun = expectCubicCase(
        reversed,
        {
          kind: scenario.kind,
          ids: reversedShapes.map((item) => item.id),
          ...(baseId === undefined ? {} : { baseId }),
        },
        scenario.spec,
      );
      expectSameGeometry(forwardRun.results, reversedRun.results);
      expect(primitivesArea(reversedRun.results)).toBeCloseTo(
        primitivesArea(forwardRun.results),
        6,
      );
    }
  });
});

describe('CSG C2: строгий C и кубический круг', () => {
  it('кубический круг r=2: 4 C, площадь ≈ πr² и точный интеграл Грина', () => {
    const first = cubicCircle(8, 8, 2);
    const second = cubicCircle(8, 8, 2);
    const run = expectCubicCase(
      csgScene([first, second]),
      requestFor([first, second], 'merge'),
      {
        area: CUBIC_CIRCLE_R2_AREA,
        kinds: ['path'],
        pathContours: [1],
        cubes: 4,
        minCubes: 4,
        oracle: true,
      },
    );
    const measured = primitivesArea(run.results);
    // Kappa-приближение отличается от πr² на ~0.028%: допуск 0.01 при
    // πr² ≈ 12.57; 32-угольник дал бы ~12.49 и не прошёл бы ни эту
    // проверку, ни оракул, ни подкуски de Casteljau.
    expect(Math.abs(measured - 4 * Math.PI)).toBeLessThanOrEqual(
      CIRCLE_APPROX_TOL,
    );
    expect(Math.abs(CUBIC_CIRCLE_R2_AREA - 4 * Math.PI)).toBeLessThanOrEqual(
      CIRCLE_APPROX_TOL,
    );
    expect(countCubicSegments(run.results)).toBe(4);
    expect(countPathSegments(run.results)).toBe(4);
    expect(run.results.every((primitive) => primitive.kind === 'path')).toBe(
      true,
    );
  });

  it('кубический круг ∪ и ∖ прямоугольник: C не подменяется 32-угольником', () => {
    const shape = cubicCircle(8, 8, 2);
    const clip = rect(9, 5, 4, 6);
    const merged = expectCubicCase(
      csgScene([shape, clip]),
      requestFor([shape, clip], 'merge'),
      {
        kinds: ['path'],
        pathContours: [1],
        cubes: 4,
        minCubes: 4,
        oracle: true,
      },
    );
    const cut = expectCubicCase(
      csgScene([shape, clip]),
      requestFor([shape, clip], 'subtract'),
      {
        kinds: ['path'],
        pathContours: [1],
        cubes: 4,
        minCubes: 4,
        oracle: true,
      },
    );
    for (const run of [merged, cut]) {
      expect(
        run.results.some((primitive) => primitive.kind === 'polygon'),
      ).toBe(false);
      expect(countCubicSegments(run.results)).toBeGreaterThanOrEqual(4);
    }
    // Круг r=2 ≈ 12.57: замена C хордами дала бы квадрат 8, 32-угольник —
    // ~12.49; оракул и подкуски de Casteljau отсекают обе подмены.
    expect(primitivesArea(merged.results)).toBeGreaterThan(12.5);
    expect(primitivesArea(cut.results)).toBeGreaterThan(8);
  });

  it('константы площадей: интеграл Грина совпадает с аналитикой', () => {
    expect(S_CURVE_AREA).toBeCloseTo(12, 9);
    expect(CR_AREA).toBeCloseTo(21.15, 9);
    expect(AC_AREA).toBeCloseTo(4.5 * Math.PI + 19.8, 12);
    expect(Math.abs(BLOB_AREA - 6 * Math.PI)).toBeLessThanOrEqual(
      CIRCLE_APPROX_TOL,
    );
    expect(Math.abs(CUBIC_CIRCLE_R2_AREA - 4 * Math.PI)).toBeLessThanOrEqual(
      CIRCLE_APPROX_TOL,
    );
  });
});
