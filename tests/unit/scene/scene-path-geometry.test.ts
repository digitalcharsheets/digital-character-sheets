import { describe, expect, it } from 'vitest';

import {
  catmullRomBeziers,
  makePath,
  PATH_DEFAULT_WIDTH,
  PATH_SAMPLES_PER_SEGMENT,
  pathToContours,
  pathToPolyline,
  pathToSvgD,
} from '@/lib/scene';

import {
  arcSeg,
  closedCurvePath as closedPath,
  contourOf,
  curvePathThrough as curveThrough,
  lContour,
  lPath,
  openCurvePath as openPath,
  point,
  RING_OPEN,
  RING_WITH_HOLE,
  STRAIGHT_POINTS as STRAIGHT,
} from '@tests/support/curve-render-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * v7 `path`: создание «Кривой» из опорных точек (Catmull-Rom → C-сегменты),
 * сэмплы контуров через ядро и SVG-`d` с M/L/C/A и Z. Габариты, hit-test и
 * редакторские операции — в `scene-path-hit.test.ts` и `scene-path-editor.test.ts`.
 */

describe('makePath', () => {
  it('снапит и клэмпит опорные точки, строит v7-контур из C', () => {
    const primitive = makePath(GRID, [point(1.3, 1.2), point(24, -2)], {
      role: 'wall',
      closed: false,
    });
    expect(primitive.id).toMatch(/^sp_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(primitive).toMatchObject({
      kind: 'path',
      role: 'wall',
      opacity: 1,
      fillRule: 'evenodd',
      width: PATH_DEFAULT_WIDTH,
    });
    expect(primitive).not.toHaveProperty('closed');
    expect(primitive).not.toHaveProperty('points');
    expect(primitive).not.toHaveProperty('label');
    expect(primitive).not.toHaveProperty('groupId');
    expect(primitive.contours).toHaveLength(1);
    const [contour] = primitive.contours;
    expect(contour.closed).toBe(false);
    expect(contour.start).toEqual(point(1.5, 1));
    expect(contour.segments).toHaveLength(1);
    const [segment] = contour.segments;
    expect(segment).toMatchObject({ type: 'C', x: 24, y: 0 });
    // Контрольные точки — ровно формула Catmull-Rom 1/6.
    const [expected] = catmullRomBeziers([point(1.5, 1), point(24, 0)], false);
    expect(segment).toMatchObject({
      c1x: expected.c1.x,
      c1y: expected.c1.y,
      c2x: expected.c2.x,
      c2y: expected.c2.y,
    });
  });

  it('замкнутая кривая: contour.closed, без width, последний C приходит в start', () => {
    const anchors = [point(1, 1), point(5, 1), point(5, 5), point(1, 5)];
    const primitive = makePath(GRID, anchors, {
      role: 'floor',
      closed: true,
      width: 0.8,
    });
    expect(primitive).not.toHaveProperty('width');
    expect(primitive).not.toHaveProperty('label');
    expect(primitive.contours).toHaveLength(1);
    const [contour] = primitive.contours;
    expect(contour.closed).toBe(true);
    expect(contour.start).toEqual(point(1, 1));
    expect(contour.segments).toHaveLength(4);
    expect(contour.segments.every((segment) => segment.type === 'C')).toBe(
      true,
    );
    const beziers = catmullRomBeziers(anchors, true);
    const controlPoints = contour.segments.map((segment) =>
      segment.type === 'C' ? [segment.c1x, segment.c1y] : null,
    );
    expect(controlPoints).toEqual(
      beziers.map((bezier) => [bezier.c1.x, bezier.c1.y]),
    );
    // Последний конец замкнутой кривой — ровно старт: неявной L не будет.
    expect(contour.segments[3]).toMatchObject({ x: 1, y: 1 });
  });

  it('применяет opacity/label/width с клэмпом', () => {
    const primitive = makePath(GRID, [point(1, 1), point(4, 4)], {
      role: 'door',
      closed: false,
      opacity: 0.5,
      label: '  Тропа  ',
      width: 0.37,
    });
    expect(primitive).toMatchObject({
      opacity: 0.5,
      label: 'Тропа',
      width: 0.37,
    });
    expect(
      makePath(GRID, [point(1, 1), point(4, 4)], {
        role: 'wall',
        closed: false,
        opacity: 0,
        width: 99,
        label: '   ',
      }),
    ).toMatchObject({ opacity: 0.05, width: 2 });
    expect(
      makePath(GRID, [point(1, 1), point(4, 4)], {
        role: 'wall',
        closed: false,
        label: '   ',
      }),
    ).not.toHaveProperty('label');
  });

  it('вырожденный ввод: 0 точек — пусто, 1 точка — контур без сегментов', () => {
    expect(makePath(GRID, [], { role: 'wall', closed: false })).toMatchObject({
      contours: [],
    });
    const single = makePath(GRID, [point(3, 3)], {
      role: 'wall',
      closed: false,
    });
    expect(single.contours).toEqual([
      { closed: false, start: point(3, 3), segments: [] },
    ]);
    expect(single.width).toBe(PATH_DEFAULT_WIDTH);
    const closedSingle = makePath(GRID, [point(3, 3)], {
      role: 'floor',
      closed: true,
    });
    expect(closedSingle.contours).toEqual([
      { closed: true, start: point(3, 3), segments: [] },
    ]);
  });
});

describe('pathToPolyline: сэмплы контуров через ядро', () => {
  it('открытая C-кривая: LOD-уплотнение идёт от первой опорной точки до последней', () => {
    // Без явного `samplesPerSegment` работает адаптивное уплотнение ядра с
    // допуском LOD 0.35 px: у открытой кривой вышло 21 звено (11 + 10), а не
    // фиксированные 8 на сегмент.
    const samples = pathToPolyline(openPath());
    expect(samples).toHaveLength(22);
    expect(samples[0]).toEqual(point(1, 1));
    expect(samples[11]).toEqual(point(5, 1));
    expect(samples[21]).toEqual(point(9, 5));
    // Середина первого сегмента не лежит на хорде (y=1): это кривая.
    expect(samples[5].y).toBeLessThan(0.95);
    expect(samples[5].y).toBeGreaterThan(0.5);
  });

  it('замкнутая C-кривая возвращает кольцо без дубля первой точки', () => {
    // Замкнутый контур из 4 C: по 16 звеньев на сегмент (LOD-допуск).
    const samples = pathToPolyline(closedPath());
    expect(samples).toHaveLength(64);
    expect(samples[0]).toEqual(point(1, 1));
    expect(samples[16]).toEqual(point(5, 1));
    expect(samples[32]).toEqual(point(5, 5));
    expect(samples[48]).toEqual(point(1, 5));
    expect(samples[samples.length - 1]).not.toEqual(samples[0]);
  });

  it('уважает samplesPerSegment и не ломается на двух точках', () => {
    // Явное число — прежний равномерный режим (совместимость с миграцией и
    // вызывающими, которым нужна фиксированная сетка сэмплов).
    expect(PATH_SAMPLES_PER_SEGMENT).toBe(8);
    expect(pathToPolyline(openPath(), 2)).toHaveLength(5);
    expect(pathToPolyline(openPath(), 2)[2]).toEqual(point(5, 1));
    expect(pathToPolyline(closedPath(), 2)).toHaveLength(8);
    // Прямая кубика плоская: LOD-уплотнению хватает двух концов.
    const straight = pathToPolyline(curveThrough(STRAIGHT, false));
    expect(straight).toHaveLength(2);
    expect(straight.every((sample) => sample.y === 1)).toBe(true);
    expect(straight[0]).toEqual(point(1, 1));
    expect(straight[1]).toEqual(point(9, 1));
  });

  it('L даёт только концы, A — адаптивные сэмплы по дуге, а не хорду', () => {
    const lShape = pathToPolyline(
      lPath([lContour([point(1, 1), point(4, 1), point(4, 4)], false)]),
    );
    expect(lShape).toEqual([point(1, 1), point(4, 1), point(4, 4)]);

    const quarter = pathToPolyline(
      lPath([contourOf(point(0, 0), [arcSeg(4, 4, { rx: 4, ry: 4 })])]),
    );
    expect(quarter.length).toBeGreaterThanOrEqual(9);
    // Все сэмплы лежат на окружности радиуса 4 с центром (0;4).
    for (const sample of quarter) {
      expect(Math.hypot(sample.x, sample.y - 4)).toBeCloseTo(4, 9);
    }
    // Середина дуги ушла от хорды (x=y): это дуга, а не отрезок.
    const mid = quarter[Math.floor(quarter.length / 2)];
    expect(mid.x).not.toBeCloseTo(mid.y, 2);
  });

  it('pathToContours: по кольцу на контур, дырка не смешивается с внешним', () => {
    const contours = [...RING_WITH_HOLE, RING_OPEN];
    const rings = pathToContours(lPath(contours));
    expect(rings.map((ring) => ring.length)).toEqual([4, 4, 2]);
    expect(rings[0][0]).toEqual(point(0, 0));
    expect(rings[0][rings[0].length - 1]).not.toEqual(rings[0][0]);
    expect(rings[2]).toEqual([point(12, 0), point(14, 2)]);
    expect(pathToPolyline(lPath(contours))).toHaveLength(10);
  });
});

describe('pathToSvgD: M/L/C/A и пиксели viewBox', () => {
  it('открытая C-кривая — M + C без Z', () => {
    const d = pathToSvgD(openPath());
    expect(d.startsWith('M 40 40 C ')).toBe(true);
    expect(d).not.toMatch(/Z$/u);
    expect(d.match(/C /gu)).toHaveLength(2);
    expect(d.endsWith('360 200')).toBe(true);
  });

  it('замкнутая C-кривая замыкается Z и содержит по C на сегмент', () => {
    const d = pathToSvgD(closedPath());
    expect(d.endsWith(' Z')).toBe(true);
    expect(d.match(/C /gu)).toHaveLength(4);
    expect(d).toMatch(/^M 40 40 C /u);
  });

  it('две точки дают одну C-команду, одна — только M, пустая — пусто', () => {
    expect(pathToSvgD(curveThrough([point(1, 1), point(3, 2)], false))).toMatch(
      /^M 40 40 C [-\d.]+ [-\d.]+ [-\d.]+ [-\d.]+ 120 80$/u,
    );
    expect(pathToSvgD(curveThrough([point(2, 3)], false))).toBe('M 80 120');
    expect(
      pathToSvgD(makePath(GRID, [], { role: 'wall', closed: false })),
    ).toBe('');
  });

  it('A-сегменты идут в SVG как A с радиусами, поворотом и флагами', () => {
    const rotated = lPath([
      contourOf(
        point(1, 1),
        [
          arcSeg(5, 3, {
            rx: 2,
            ry: 1,
            rotation: 30,
            largeArc: true,
            sweep: false,
          }),
        ],
        false,
      ),
    ]);
    expect(pathToSvgD(rotated)).toBe('M 40 40 A 80 40 30 1 0 200 120');
  });

  it('замкнутый контур с явной/неявной замыкающей L и Z', () => {
    // Последняя L пришла в start — дополнительной L нет.
    const explicit = lPath([
      lContour([point(0, 0), point(4, 0), point(4, 4), point(0, 0)], true),
    ]);
    expect(pathToSvgD(explicit)).toBe('M 0 0 L 160 0 L 160 160 L 0 0 Z');
    // Контур не пришёл в start — хорда L перед Z.
    const implicit = lPath([
      lContour([point(0, 0), point(4, 0), point(4, 4), point(0, 4)], true),
    ]);
    expect(pathToSvgD(implicit)).toBe(
      'M 0 0 L 160 0 L 160 160 L 0 160 L 0 0 Z',
    );
    // Несколько контуров — по M на контур.
    const multi = lPath([
      lContour([point(0, 0), point(2, 0), point(2, 2), point(0, 0)], true),
      lContour([point(3, 3), point(4, 4)], false),
    ]);
    expect(pathToSvgD(multi)).toBe(
      'M 0 0 L 80 0 L 80 80 L 0 0 Z M 120 120 L 160 160',
    );
  });
});
