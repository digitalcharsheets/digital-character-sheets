import { describe, expect, it } from 'vitest';

import {
  booleanCurved,
  componentsToCurveRegion,
  curveComponentsArea,
  curveLoopSignedArea,
  pointInRegion,
  segmentEnd,
  segmentStart,
  splitRegionByLine,
  type CurveLine,
  type CurveRegion,
} from '@/lib/scene';

import {
  bowtie,
  circle,
  donut,
  EMPTY,
  expectClose,
  expectComponentShape,
  expectInHalf,
  ok,
  okSplit,
  rect,
  regionOf,
  segmentsOf,
  sideOf,
} from '@tests/support/curve-test-shapes';

/**
 * Разрез региона бесконечной прямой (полу-плоскости negative/positive):
 * площади сторон сверяются с аналитикой и обязаны складываться в площадь
 * исходного региона. Вспомогательные функции boundary.ts — в
 * `curve-boundary.test.ts`.
 */

function cut(
  region: CurveRegion,
  a: CurveLine['a'],
  b: CurveLine['b'],
): ReturnType<typeof okSplit> {
  return okSplit(splitRegionByLine(region, { kind: 'L', a, b }));
}

// ─── Круг ───────────────────────────────────────────────────────────────────

describe('splitRegionByLine: круг', () => {
  const region = circle(0, 0, 4);
  const area = 16 * Math.PI;

  it('прямая через центр: два полукруга, сумма площадей равна исходной', () => {
    const lineA = { x: -5, y: 0 };
    const lineB = { x: 5, y: 0 };
    const split = cut(region, lineA, lineB);
    // side = 10·y: negative — верхняя половина (y<0), positive — нижняя.
    expectComponentShape('negative', split.negative, [1, 0, 'AL']);
    expectComponentShape('positive', split.positive, [1, 0, 'AL']);
    expectClose(curveComponentsArea(split.negative), area / 2, 1e-6);
    expectClose(curveComponentsArea(split.positive), area / 2, 1e-6);
    expectClose(
      curveComponentsArea(split.negative) + curveComponentsArea(split.positive),
      area,
      1e-6,
    );
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });

  it('касательная и внешняя прямая: фигура целиком на одной стороне', () => {
    const tangentA = { x: -5, y: 4 };
    const tangentB = { x: 5, y: 4 };
    // y=4 — касательная сверху: side=10·(y−4) ≤ 0, круг целиком в negative.
    const tangent = cut(region, tangentA, tangentB);
    // Касание не добавляет отрезков: граница — только дуги круга.
    expectComponentShape('negative', tangent.negative, [1, 0, 'A']);
    expect(tangent.positive).toEqual([]);
    expectClose(curveComponentsArea(tangent.negative), area, 1e-6);
    expectInHalf(tangent.negative, tangentA, tangentB, 'negative');

    // y=6 — прямая вне круга: side=10·(y−6) < 0, снова только negative.
    const outside = cut(region, { x: -5, y: 6 }, { x: 5, y: 6 });
    expectComponentShape('negative', outside.negative, [1, 0, 'A']);
    expect(outside.positive).toEqual([]);
    expectClose(curveComponentsArea(outside.negative), area, 1e-6);

    // y=−4 — касательная снизу: круг целиком в positive.
    const below = cut(region, { x: -5, y: -4 }, { x: 5, y: -4 });
    expect(below.negative).toEqual([]);
    expectComponentShape('positive', below.positive, [1, 0, 'A']);
    expectClose(curveComponentsArea(below.positive), area, 1e-6);
  });

  it('хорда не через центр: малый сегмент и остаток', () => {
    const lineA = { x: -5, y: 2 };
    const lineB = { x: 5, y: 2 };
    const split = cut(region, lineA, lineB);
    // side = 10·(y−2): positive — малый капс y>2: R²·acos(d/R) − d·√(R²−d²), R=4, d=2.
    const cap = 16 * Math.acos(0.5) - 2 * Math.sqrt(12);
    expectComponentShape('negative', split.negative, [1, 0, 'AL']);
    expectComponentShape('positive', split.positive, [1, 0, 'AL']);
    expectClose(curveComponentsArea(split.positive), cap, 1e-6);
    expectClose(curveComponentsArea(split.negative), area - cap, 1e-6);
    expectClose(
      curveComponentsArea(split.negative) + curveComponentsArea(split.positive),
      area,
      1e-6,
    );
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });
});

// ─── Квадрат ────────────────────────────────────────────────────────────────

describe('splitRegionByLine: квадрат', () => {
  const region = rect(0, 0, 4, 4);

  it('диагональ через вершины: два треугольника по 8', () => {
    const lineA = { x: 0, y: 0 };
    const lineB = { x: 4, y: 4 };
    const split = cut(region, lineA, lineB);
    // side = 4·(y−x): negative — y<x, positive — y>x.
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 8, 1e-6);
    expectClose(curveComponentsArea(split.positive), 8, 1e-6);
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });

  it('off-grid прямая через центр: половинки по 8, разрез лежит на прямой', () => {
    const lineA = { x: -1, y: 0 };
    const lineB = { x: 5, y: 4 };
    const split = cut(region, lineA, lineB);
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 8, 1e-6);
    expectClose(curveComponentsArea(split.positive), 8, 1e-6);
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
    // Кандидаты-отрезки прямой: в каждой стороне есть L, лежащий на прямой (разрез).
    for (const components of [split.negative, split.positive]) {
      const onLine = segmentsOf(components).filter(
        (segment) =>
          segment.kind === 'L' &&
          Math.abs(sideOf(lineA, lineB, segmentStart(segment))) <= 1e-6 &&
          Math.abs(sideOf(lineA, lineB, segmentEnd(segment))) <= 1e-6,
      );
      expect(onLine.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('прямая вдоль ребра: одна сторона пуста, вторая — весь квадрат', () => {
    const topA = { x: 0, y: 0 };
    const topB = { x: 4, y: 0 };
    // side = 4·y ≥ 0: квадрат в positive, прямая совпадает с верхним ребром.
    const top = cut(region, topA, topB);
    expect(top.negative).toEqual([]);
    expectComponentShape('positive', top.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(top.positive), 16, 1e-6);
    expectInHalf(top.positive, topA, topB, 'positive');

    // y=4: side = 4·(y−4) ≤ 0, квадрат в negative.
    const bottom = cut(region, { x: 0, y: 4 }, { x: 4, y: 4 });
    expect(bottom.positive).toEqual([]);
    expectComponentShape('negative', bottom.negative, [1, 0, 'L']);
    expectClose(curveComponentsArea(bottom.negative), 16, 1e-6);

    // x=0: side = −4·x ≤ 0, квадрат в negative; прямая вдоль левого ребра.
    const left = cut(region, { x: 0, y: 0 }, { x: 0, y: 4 });
    expect(left.positive).toEqual([]);
    expectComponentShape('negative', left.negative, [1, 0, 'L']);
    expectClose(curveComponentsArea(left.negative), 16, 1e-6);
  });

  it('прямая через вершину: касание угла и разрез через вершину', () => {
    // Прямая y=−x проходит только через угол (0,0): side = −2·(x+y) ≤ 0.
    const touch = cut(region, { x: 0, y: 0 }, { x: -2, y: 2 });
    expect(touch.positive).toEqual([]);
    expectComponentShape('negative', touch.negative, [1, 0, 'L']);
    expectClose(curveComponentsArea(touch.negative), 16, 1e-6);

    // Прямая y=2x через угол (0,0) и (2,4): negative — y<2x (площадь 12),
    // positive — треугольник (0,0),(0,4),(2,4) (площадь 4).
    const cutA = { x: 0, y: 0 };
    const cutB = { x: 2, y: 4 };
    const split = cut(region, cutA, cutB);
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 12, 1e-6);
    expectClose(curveComponentsArea(split.positive), 4, 1e-6);
    expectInHalf(split.negative, cutA, cutB, 'negative');
    expectInHalf(split.positive, cutA, cutB, 'positive');
  });

  it('прямая вне фигуры: фигура целиком в одной полуплоскости', () => {
    // y=−2: side = 8·(y+2) > 0.
    const above = cut(region, { x: -2, y: -2 }, { x: 6, y: -2 });
    expect(above.negative).toEqual([]);
    expectComponentShape('positive', above.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(above.positive), 16, 1e-6);

    // x=10: side = 6·(10−x) > 0.
    const right = cut(region, { x: 10, y: -1 }, { x: 10, y: 5 });
    expect(right.negative).toEqual([]);
    expectComponentShape('positive', right.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(right.positive), 16, 1e-6);
  });
});

// ─── Кольцо ─────────────────────────────────────────────────────────────────

describe('splitRegionByLine: кольцо', () => {
  const region = donut();

  it('прямая через центр: кольцо делится на две равные половины', () => {
    const lineA = { x: 5, y: 11 };
    const lineB = { x: 5, y: -1 };
    const split = cut(region, lineA, lineB);
    // side = 12·(x−5): negative — левая половина, positive — правая.
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 42, 1e-6);
    expectClose(curveComponentsArea(split.positive), 42, 1e-6);
    expectClose(
      curveComponentsArea(split.negative) + curveComponentsArea(split.positive),
      84,
      1e-6,
    );
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });

  it('прямая выше дырки: полоса и кольцо с сохранённой дыркой', () => {
    const lineA = { x: -1, y: 2 };
    const lineB = { x: 11, y: 2 };
    const split = cut(region, lineA, lineB);
    // side = 12·(y−2): negative — полоса y<2 (площадь 20), positive — остаток с дыркой (64).
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 1, 'L']);
    expectClose(curveComponentsArea(split.negative), 20, 1e-6);
    expectClose(curveComponentsArea(split.positive), 64, 1e-6);
    expectClose(
      curveComponentsArea(split.negative) + curveComponentsArea(split.positive),
      84,
      1e-6,
    );
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });
});

describe('splitRegionByLine: общая сторона двух контуров', () => {
  it('прямая по общей стороне смежных квадратов: по квадрату на сторону', () => {
    // Регион evenodd из двух смежных квадратов; прямая идёт по их общей стороне.
    const region = regionOf(
      ...rect(0, 0, 4, 4).contours,
      ...rect(4, 0, 4, 4).contours,
    );
    const lineA = { x: 4, y: -1 };
    const lineB = { x: 4, y: 5 };
    const split = cut(region, lineA, lineB);
    // side = 6·(4−x): negative — правый квадрат (x>4), positive — левый.
    expectComponentShape('negative', split.negative, [1, 0, 'L']);
    expectComponentShape('positive', split.positive, [1, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 16, 1e-6);
    expectClose(curveComponentsArea(split.positive), 16, 1e-6);
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });
});

// ─── Самопересечение и отказы ───────────────────────────────────────────────

describe('splitRegionByLine: самопересечение и отказы', () => {
  it('прямая через узел бабочки делит evenodd-область на четыре треугольника', () => {
    const lineA = { x: -1, y: 2 };
    const lineB = { x: 5, y: 2 };
    const split = cut(bowtie(), lineA, lineB);
    // side = 6·(y−2): negative — верхние половины (y<2), positive — нижние.
    expectComponentShape('negative', split.negative, [2, 0, 'L']);
    expectComponentShape('positive', split.positive, [2, 0, 'L']);
    expectClose(curveComponentsArea(split.negative), 4, 1e-6);
    expectClose(curveComponentsArea(split.positive), 4, 1e-6);
    expectInHalf(split.negative, lineA, lineB, 'negative');
    expectInHalf(split.positive, lineA, lineB, 'positive');
  });

  it('вырожденная прямая и нечисловая геометрия — отказ без исключений', () => {
    const region = rect(0, 0, 4, 4);
    expect(
      splitRegionByLine(region, {
        kind: 'L',
        a: { x: 1, y: 1 },
        b: { x: 1, y: 1 },
      }),
    ).toMatchObject({ ok: false, reason: 'numeric' });
    const broken: CurveRegion = {
      contours: [
        {
          closed: true,
          segments: [
            { kind: 'L', a: { x: 0, y: Number.NaN }, b: { x: 1, y: 0 } },
          ],
        },
      ],
    };
    const horizontal = { x: 0, y: 0 };
    const horizontalEnd = { x: 1, y: 0 };
    expect(
      splitRegionByLine(broken, { kind: 'L', a: horizontal, b: horizontalEnd }),
    ).toMatchObject({ ok: false, reason: 'numeric' });
    expect(
      splitRegionByLine(region, {
        kind: 'L',
        a: { x: Number.NaN, y: 0 },
        b: horizontalEnd,
      }),
    ).toMatchObject({ ok: false, reason: 'numeric' });
    expect(
      okSplit(
        splitRegionByLine(EMPTY, {
          kind: 'L',
          a: horizontal,
          b: horizontalEnd,
        }),
      ),
    ).toEqual({ ok: true, negative: [], positive: [] });
  });
});

// ─── componentsToCurveRegion ────────────────────────────────────────────────

describe('componentsToCurveRegion', () => {
  it('компоненты → замкнутые контуры; ориентация петель и дырка сохраняются', () => {
    const comps = ok(booleanCurved('union', donut(), EMPTY)).components;
    expect(comps).toHaveLength(1);
    expect(comps[0].holes).toHaveLength(1);
    // Внешняя петля «интерьер слева» (signed area < 0), дырка — > 0.
    expect(curveLoopSignedArea(comps[0].outer.segments)).toBeLessThan(0);
    expect(curveLoopSignedArea(comps[0].holes[0].segments)).toBeGreaterThan(0);

    const region = componentsToCurveRegion(comps);
    expect(region.contours).toHaveLength(2);
    expect(region.contours.every((contour) => contour.closed)).toBe(true);
    expect(pointInRegion({ x: 1, y: 1 }, region)).toBe(true);
    expect(pointInRegion({ x: 5, y: 5 }, region)).toBe(false);
    const again = ok(booleanCurved('union', region, EMPTY));
    expectClose(again.area, 84, 1e-6);
  });
});
