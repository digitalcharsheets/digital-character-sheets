import { describe, expect, it } from 'vitest';

import { type ScenePrimitive } from '@/lib/scene';

import {
  circle,
  csgScene,
  defineCaseTable,
  ellipse,
  expectSameGeometry,
  primitivesArea,
  rect,
  requestFor,
  runBooleanOk,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1 (L/A): N ОПЕРАНДОВ И СОВПАДЕНИЯ ──────────────
 * 3–5 операндов: union и difference (база + 2–4 вычитаемых, `baseId`),
 * z-order частей по площади; соседние прямоугольники (общая сторона), Г-образное
 * объединение, одинаковые фигуры (union → одна, difference → пусто). Отдельный
 * тест — инвариантность геометрии к порядку сцены и `ids` (сравнение петель с
 * каноническим стартом, допуск на шум плавающей точки).
 */

const PI = Math.PI;

describe('CSG C1: N операндов', () => {
  defineCaseTable([
    {
      name: 'N=5 union: прямоугольник + два круга + два эллипса, части по площади',
      shapes: [
        rect(8, 4, 4, 4),
        circle(8, 6, 2),
        circle(15, 6, 2),
        rect(3, 11, 3, 3),
        ellipse(19, 12, 2, 1),
      ],
      spec: {
        area: 25 + 8 * PI,
        kinds: ['path', 'ellipse', 'polygon', 'ellipse'],
        pathContours: [1],
        arcs: 1,
        lines: 3,
        ellipsePrimitives: 2,
        polygonPrimitives: 1,
        polygon: { points: 4, holes: 0 },
        ellipses: [
          { cx: 15, cy: 6, rx: 2, ry: 2 },
          { cx: 19, cy: 12, rx: 2, ry: 1 },
        ],
      },
    },
    {
      name: 'N=3 union: два круга по краям прямоугольника, дуги с обеих сторон',
      shapes: [rect(8, 4, 4, 4), circle(8, 6, 2), circle(12, 6, 1)],
      spec: {
        area: 16 + 2.5 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 4,
      },
    },
    {
      name: 'N=5 difference: база — верхний прямоугольник (baseId), 4 круглые дырки',
      shapes: [
        circle(4, 4, 1.5),
        circle(10, 4, 1.5),
        circle(4, 10, 1.5),
        circle(10, 10, 1.5),
        rect(1, 1, 16, 12),
      ],
      kind: 'subtract',
      base: 'last',
      spec: {
        area: 192 - 9 * PI,
        kinds: ['path'],
        pathContours: [5],
        arcs: 8,
        lines: 4,
        cubes: 0,
      },
    },
    {
      name: 'N=3 difference: эллипс − два круга (база — нижняя выбранная)',
      shapes: [ellipse(8, 8, 4, 3), circle(6, 8, 1), circle(10, 8, 1)],
      kind: 'subtract',
      spec: {
        area: 10 * PI,
        kinds: ['path'],
        pathContours: [3],
        arcs: 6,
        lines: 0,
      },
    },
  ]);
});

describe('CSG C1: совпадения и порядок', () => {
  defineCaseTable([
    {
      name: 'совпадение: соседние прямоугольники с общей стороной → polygon из 4 вершин',
      shapes: [rect(2, 3, 4, 4), rect(6, 3, 4, 4)],
      spec: {
        area: 32,
        kinds: ['polygon'],
        polygon: { points: 4, holes: 0 },
      },
    },
    {
      name: 'совпадение: соседние прямоугольники с частичной общей стороной → polygon из 8 вершин',
      shapes: [rect(2, 3, 4, 4), rect(6, 4, 4, 4)],
      spec: {
        area: 32,
        kinds: ['polygon'],
        polygon: { points: 8, holes: 0 },
      },
    },
    {
      name: 'перекрывающиеся прямоугольники: Г-образный union → polygon из 8 вершин',
      shapes: [rect(4, 4, 4, 4), rect(6, 6, 4, 4)],
      spec: {
        area: 28,
        kinds: ['polygon'],
        polygon: { points: 8, holes: 0 },
      },
    },
    {
      name: 'одинаковые прямоугольники: union → один polygon',
      shapes: [rect(4, 4, 4, 4), rect(4, 4, 4, 4)],
      spec: {
        area: 16,
        kinds: ['polygon'],
        polygon: { points: 4, holes: 0 },
      },
    },
    {
      name: 'одинаковые прямоугольники: difference → пусто',
      shapes: [rect(4, 4, 4, 4), rect(4, 4, 4, 4)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
  ]);

  it('порядок сцены и ids не влияет на геометрию (union и difference с baseId)', () => {
    const scenarios: {
      shapes: ScenePrimitive[];
      kind: 'merge' | 'subtract';
      baseIndex?: number;
    }[] = [
      {
        shapes: [
          rect(8, 4, 4, 4),
          circle(8, 6, 2),
          circle(15, 6, 2),
          rect(3, 11, 3, 3),
          ellipse(19, 12, 2, 1),
        ],
        kind: 'merge',
      },
      {
        shapes: [
          circle(4, 4, 1.5),
          circle(10, 4, 1.5),
          circle(4, 10, 1.5),
          circle(10, 10, 1.5),
          rect(1, 1, 16, 12),
        ],
        kind: 'subtract',
        baseIndex: 4,
      },
      {
        shapes: [ellipse(8, 8, 4, 3), circle(6, 8, 1), circle(10, 8, 1)],
        kind: 'subtract',
        baseIndex: 0,
      },
    ];
    for (const scenario of scenarios) {
      const forward = csgScene(scenario.shapes);
      const baseId =
        scenario.baseIndex === undefined
          ? undefined
          : scenario.shapes[scenario.baseIndex].id;
      const forwardRun = runBooleanOk(
        forward,
        requestFor(scenario.shapes, scenario.kind, baseId),
      );
      const reversedShapes = [...scenario.shapes].reverse();
      const reversed = csgScene(reversedShapes);
      const reversedRun = runBooleanOk(reversed, {
        kind: scenario.kind,
        ids: reversedShapes.map((item) => item.id),
        ...(baseId === undefined ? {} : { baseId }),
      });
      expectSameGeometry(forwardRun.results, reversedRun.results);
      expect(primitivesArea(reversedRun.results)).toBeCloseTo(
        primitivesArea(forwardRun.results),
        6,
      );
    }
  });
});
