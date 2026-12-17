import { describe, expect, it } from 'vitest';

import {
  curveBoundsOfSegments,
  curveComponentsArea,
  curveLoopArea,
  curveLoopSignedArea,
  curveRegionBounds,
  loopInteriorPoint,
  pointInComponents,
  pointInContour,
  pointInLoop,
  pointInRegion,
  reverseSegment,
  type CurveComponent,
  type CurveContour,
  type ScenePoint,
} from '@/lib/scene';

import {
  arc,
  circleLoop,
  closed,
  cubic,
  holeSquareLoop,
  line,
  loop,
  p,
  rayDirection,
  regionOf,
  sampledLoopArea,
  squareLoop,
  TWO_PI,
  type Seg,
} from '@tests/support/curve-region-shapes';

/** Круг с положительной площадью (дуги по возрастанию угла). */
const circle = (cx: number, cy: number, r: number): Seg[] => [
  arc(cx, cy, r, r, 0, 0, Math.PI),
  arc(cx, cy, r, r, 0, Math.PI, TWO_PI),
];

/** «Капля» из двух кубик: выступы вверх и вниз сходятся в (0,0) и (10,0). */
const drop = (): Seg[] => [
  cubic([0, 0], [3, -6], [7, -6], [10, 0]),
  cubic([10, 0], [7, 3], [3, 3], [0, 0]),
];

describe('pointInContour / pointInLoop / pointInRegion', () => {
  it('квадрат: внутри и снаружи по всем входам', () => {
    const segments = squareLoop(0, 0, 10);
    const contour = closed(segments);
    const region = regionOf(contour);
    const inside = [p(5, 5), p(0.01, 0.01), p(9.99, 9.99), p(1, 9)];
    for (const point of inside) {
      expect(pointInContour(point, contour)).toBe(true);
      expect(pointInLoop(point, segments)).toBe(true);
      expect(pointInRegion(point, region)).toBe(true);
    }
    const outside = [p(-1, 5), p(11, 5), p(5, -1), p(5, 11), p(-0.1, -0.1)];
    for (const point of outside) {
      expect(pointInContour(point, contour)).toBe(false);
      expect(pointInLoop(point, segments)).toBe(false);
      expect(pointInRegion(point, region)).toBe(false);
    }
  });

  it('круг: внутри и снаружи', () => {
    const segments = circle(0, 0, 5);
    const inside = [
      p(0, 0),
      p(4.9, 0),
      p(-4.9, 0),
      p(0, 4.9),
      p(0, -4.9),
      p(3, 3),
    ];
    for (const point of inside) expect(pointInLoop(point, segments)).toBe(true);
    const outside = [p(5.1, 0), p(0, -5.1), p(3.6, 3.6), p(4, 4), p(-5.5, 0)];
    for (const point of outside)
      expect(pointInLoop(point, segments)).toBe(false);
  });

  it('повёрнутый эллипс: внутри и снаружи, включая точки внутри bbox', () => {
    const rotation = 0.5;
    const segments = [
      arc(20, 30, 6, 2, rotation, 0, Math.PI),
      arc(20, 30, 6, 2, rotation, Math.PI, TWO_PI),
    ];
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const local = (lx: number, ly: number): ScenePoint =>
      p(20 + lx * cos - ly * sin, 30 + lx * sin + ly * cos);
    const inside = [
      p(20, 30),
      local(5.5, 0),
      local(-5.5, 0),
      local(0, 1.8),
      local(4, 1),
    ];
    for (const point of inside) expect(pointInLoop(point, segments)).toBe(true);
    const outside = [local(6.2, 0), local(0, 2.2), local(4, 2), local(-4, -2)];
    for (const point of outside)
      expect(pointInLoop(point, segments)).toBe(false);
    // (25, 27) внутри bbox повёрнутого эллипса, но вне него: ray casting обязан
    // смотреть на кривые, а не на прямоугольник.
    expect(pointInLoop(p(25, 27), segments)).toBe(false);
  });

  it('кубическая капля: внутри и снаружи', () => {
    const segments = drop();
    const inside = [
      p(5, -2),
      p(5, 0),
      p(5, 1.5),
      p(2, -1),
      p(8, -1),
      p(1, 0.2),
    ];
    for (const point of inside) expect(pointInLoop(point, segments)).toBe(true);
    const outside = [
      p(5, -6),
      p(5, 4),
      p(-1, 0),
      p(11, 0),
      p(5, 2.5),
      p(5, -4.8),
    ];
    for (const point of outside)
      expect(pointInLoop(point, segments)).toBe(false);
  });

  it('region evenodd: дырка вырезается вторым замкнутым контуром', () => {
    const outer = closed(squareLoop(0, 0, 10));
    const hole = closed(holeSquareLoop(3, 3, 4));
    const region = regionOf(outer, hole);
    expect(pointInRegion(p(1, 1), region)).toBe(true);
    expect(pointInRegion(p(5, 1), region)).toBe(true);
    expect(pointInRegion(p(5, 5), region)).toBe(false);
    expect(pointInRegion(p(3.5, 3.5), region)).toBe(false);
    expect(pointInRegion(p(11, 5), region)).toBe(false);
    // Сам контур-дырка как замкнутый контур — обычный квадрат.
    expect(pointInContour(p(5, 5), hole)).toBe(true);
    expect(pointInContour(p(1, 1), outer)).toBe(true);
  });

  it('незамкнутые контуры не образуют регион', () => {
    const open: CurveContour = {
      closed: false,
      segments: [
        line([2, 2], [8, 2]),
        line([8, 2], [8, 8]),
        line([8, 8], [2, 8]),
        line([2, 8], [2, 2]),
      ],
    };
    expect(pointInContour(p(5, 5), open)).toBe(false);
    expect(pointInRegion(p(5, 5), regionOf(open))).toBe(false);
    expect(curveRegionBounds(regionOf(open))).toBeNull();
  });
});

describe('точка на луче через вершину или касание', () => {
  it('луч через угол квадрата: и изнутри, и снаружи', () => {
    const d = rayDirection(0);
    const v = p(10 * d.x, 10 * d.y);
    // Квадрат с углом в v, содержащий начало координат; луч из начала идёт в v.
    const segments = loop([
      [v.x - 10, v.y - 10],
      [v.x, v.y - 10],
      [v.x, v.y],
      [v.x - 10, v.y],
    ]);
    expect(pointInLoop(p(0, 0), segments)).toBe(true);
    // Снаружи: луч из этой точки проходит через тот же угол v.
    expect(pointInLoop(p(v.x - 12 * d.x, v.y - 12 * d.y), segments)).toBe(
      false,
    );
  });

  it('луч через шов дуг круга (вершина)', () => {
    const d = rayDirection(0);
    const seam = Math.atan2(d.y, d.x);
    // Шов дуг — ровно в точке выхода луча из круга радиуса 5.
    const segments: Seg[] = [
      arc(0, 0, 5, 5, 0, seam, seam + Math.PI),
      arc(0, 0, 5, 5, 0, seam + Math.PI, seam + TWO_PI),
    ];
    expect(pointInLoop(p(4 * d.x, 4 * d.y), segments)).toBe(true);
  });

  it('касательный луч: к шву (вершина) и к гладкой точке (crossing=false)', () => {
    const d = rayDirection(0);
    // Нормаль к лучу: касание в T = 5·n, луч идёт из T − 10·d.
    const n = p(-d.y, d.x);
    const seam = Math.atan2(n.y, n.x);
    const tangent = p(5 * n.x, 5 * n.y);
    const outside = p(tangent.x - 10 * d.x, tangent.y - 10 * d.y);
    // Шов дуг в самой точке касания T: луч задевает вершину → retry → снаружи.
    const atSeam: Seg[] = [
      arc(0, 0, 5, 5, 0, seam, seam + Math.PI),
      arc(0, 0, 5, 5, 0, seam + Math.PI, seam + TWO_PI),
    ];
    expect(pointInLoop(outside, atSeam)).toBe(false);
    // Гладкая точка касания: корень кратности 2, crossing=false — луч не считается.
    expect(pointInLoop(outside, circleLoop(0, 0, 5))).toBe(false);
    // Контроль: точка на той же нормали, но внутри круга, — внутри.
    expect(pointInLoop(p(4.5 * n.x, 4.5 * n.y), atSeam)).toBe(true);
  });
});

describe('площади', () => {
  it('квадрат: знак ориентации и модуль', () => {
    const left = squareLoop(0, 0, 10);
    // «Интерьер слева» в экранных координатах → отрицательная площадь.
    expect(curveLoopSignedArea(left)).toBeCloseTo(-100, 9);
    expect(curveLoopArea(left)).toBeCloseTo(100, 9);
    const right = loop([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    expect(curveLoopSignedArea(right)).toBeCloseTo(100, 9);
  });

  it('круг: πr² в обе стороны', () => {
    expect(curveLoopSignedArea(circle(0, 0, 5))).toBeCloseTo(25 * Math.PI, 9);
    expect(curveLoopSignedArea(circleLoop(0, 0, 5))).toBeCloseTo(
      -25 * Math.PI,
      9,
    );
  });

  it('дуга с ненулевым центром: полукруг + диаметр, перенос не меняет площадь', () => {
    const atOrigin = [arc(0, 0, 5, 5, 0, 0, Math.PI), line([-5, 0], [5, 0])];
    expect(curveLoopSignedArea(atOrigin)).toBeCloseTo(12.5 * Math.PI, 9);
    const shifted = [
      arc(20, 30, 5, 5, 0, 0, Math.PI),
      line([15, 30], [25, 30]),
    ];
    expect(curveLoopSignedArea(shifted)).toBeCloseTo(12.5 * Math.PI, 9);
    // Обратный обход меняет знак.
    const reversed = [
      arc(20, 30, 5, 5, 0, Math.PI, 0),
      line([25, 30], [15, 30]),
    ];
    expect(curveLoopSignedArea(reversed)).toBeCloseTo(-12.5 * Math.PI, 9);
  });

  it('эллипс: π·rx·ry, поворот и центр не влияют', () => {
    const rotated = [
      arc(20, 30, 6, 2, 0.7, 0, Math.PI),
      arc(20, 30, 6, 2, 0.7, Math.PI, TWO_PI),
    ];
    expect(curveLoopArea(rotated)).toBeCloseTo(12 * Math.PI, 9);
    expect(curveLoopSignedArea(rotated)).toBeCloseTo(12 * Math.PI, 9);
    const reversed = [
      arc(20, 30, 6, 2, 0.7, TWO_PI, Math.PI),
      arc(20, 30, 6, 2, 0.7, Math.PI, 0),
    ];
    expect(curveLoopSignedArea(reversed)).toBeCloseTo(-12 * Math.PI, 9);
  });

  it('смешанная петля L+A: прямоугольник + полукруг', () => {
    const shape = [
      arc(0, 0, 5, 5, 0, 0, Math.PI),
      line([-5, 0], [-5, -5]),
      line([-5, -5], [5, -5]),
      line([5, -5], [5, 0]),
    ];
    expect(curveLoopSignedArea(shape)).toBeCloseTo(50 + 12.5 * Math.PI, 9);
  });

  it('кубическая капля: площадь по Грину совпадает с независимой выборкой', () => {
    const shape = drop();
    expect(curveLoopArea(shape)).toBeCloseTo(sampledLoopArea(shape), 2);
    expect(curveLoopArea(shape)).toBeGreaterThan(20);
    const reversed = shape.slice().reverse().map(reverseSegment);
    expect(curveLoopSignedArea(reversed)).toBeCloseTo(
      -curveLoopSignedArea(shape),
      9,
    );
    expect(curveLoopArea(reversed)).toBeCloseTo(curveLoopArea(shape), 9);
  });

  it('curveComponentsArea и pointInComponents: внешняя − дырки', () => {
    const component: CurveComponent = {
      outer: { segments: squareLoop(0, 0, 10) },
      holes: [{ segments: holeSquareLoop(3, 3, 4) }],
    };
    expect(curveComponentsArea([component])).toBeCloseTo(84, 9);
    expect(pointInComponents(p(1, 1), [component])).toBe(true);
    expect(pointInComponents(p(5, 1), [component])).toBe(true);
    expect(pointInComponents(p(5, 5), [component])).toBe(false);
    expect(pointInComponents(p(11, 1), [component])).toBe(false);
    const second: CurveComponent = {
      outer: { segments: circle(30, 30, 5) },
      holes: [],
    };
    const both = [component, second];
    expect(curveComponentsArea(both)).toBeCloseTo(84 + 25 * Math.PI, 9);
    expect(pointInComponents(p(30, 30), both)).toBe(true);
    expect(pointInComponents(p(26, 30), both)).toBe(true);
    expect(pointInComponents(p(24.5, 30), both)).toBe(false);
    expect(pointInComponents(p(5, 5), both)).toBe(false);
  });
});

describe('границы', () => {
  it('curveBoundsOfSegments: пустой набор, линия, дуга, объединение', () => {
    expect(curveBoundsOfSegments([])).toBeNull();
    expect(curveBoundsOfSegments([line([1, 2], [5, -3])])).toEqual({
      minX: 1,
      minY: -3,
      maxX: 5,
      maxY: 2,
    });
    // Полукруг [0, π] радиуса 5: x от −5 до 5, y от 0 до 5 (y вниз).
    const semi = curveBoundsOfSegments([arc(0, 0, 5, 5, 0, 0, Math.PI)]);
    expect(semi).toEqual({ minX: -5, minY: 0, maxX: 5, maxY: 5 });
    expect(curveBoundsOfSegments(circle(10, 20, 5))).toEqual({
      minX: 5,
      minY: 15,
      maxX: 15,
      maxY: 25,
    });
  });

  it('curveRegionBounds: только замкнутые контуры, пустой регион → null', () => {
    const farOpen: CurveContour = {
      closed: false,
      segments: [line([100, 100], [120, 120])],
    };
    const region = regionOf(closed(squareLoop(0, 0, 10)), farOpen);
    expect(curveRegionBounds(region)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 10,
    });
    expect(curveRegionBounds({ contours: [] })).toBeNull();
    expect(curveRegionBounds(regionOf(closed([])))).toBeNull();
  });
});

describe('loopInteriorPoint', () => {
  it('квадрат и вогнутая C-петля: точка строго внутри', () => {
    const square = squareLoop(0, 0, 10);
    const insideSquare = loopInteriorPoint(square);
    expect(insideSquare).not.toBeNull();
    expect(pointInLoop(insideSquare!, square)).toBe(true);

    const cShape = loop([
      [0, 0],
      [10, 0],
      [10, 3],
      [3, 3],
      [3, 7],
      [10, 7],
      [10, 10],
      [0, 10],
    ]);
    // Контроль формы: выемка справа не принадлежит петле, левая стойка — да.
    expect(pointInLoop(p(8, 5), cShape)).toBe(false);
    expect(pointInLoop(p(1, 5), cShape)).toBe(true);
    expect(pointInLoop(p(5, 9), cShape)).toBe(true);
    const insideC = loopInteriorPoint(cShape);
    expect(insideC).not.toBeNull();
    expect(pointInLoop(insideC!, cShape)).toBe(true);
  });

  it('тонкая петля: проба 1e-4 пробивает насквозь, спасает меньший шаг', () => {
    const thin = loop([
      [0, 0],
      [10, 0],
      [10, 5e-5],
      [0, 5e-5],
    ]);
    const inside = loopInteriorPoint(thin);
    expect(inside).not.toBeNull();
    expect(pointInLoop(inside!, thin)).toBe(true);
  });

  it('вырожденные петли → null', () => {
    expect(loopInteriorPoint([])).toBeNull();
    // Отрезок туда и обратно не ограничивает область.
    expect(
      loopInteriorPoint([line([0, 0], [10, 0]), line([10, 0], [0, 0])]),
    ).toBeNull();
  });
});
