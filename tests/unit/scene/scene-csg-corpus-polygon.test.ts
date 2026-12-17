import { describe, expect, it } from 'vitest';

import {
  arc,
  circle,
  csgScene,
  defineCaseTable,
  expectBooleanCase,
  expectPolygonShape,
  halfDiskArcSpec,
  lPath,
  polygonWithHole,
  primitivesArea,
  rect,
  requestFor,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1 (L/A): ПОЛИГОН С ДЫРКАМИ И РОЛИ ───────────────
 * Вложенность: дырка сохраняется/вырезается/заполняется, остров в дырке
 * (глубина 2) — отдельный примитив; круг−полигон с дыркой даёт кольцо и
 * остров. Роли wall/door — контур как область, стиль результата — с верхнего
 * операнда.
 */

const PI = Math.PI;

describe('CSG C1: полигон с дырками', () => {
  describe('CSG C1: полигон с дырками', () => {
    defineCaseTable([
      {
        name: 'полигон с дыркой ∪ круг, закрывающий дырку → polygon без дырки',
        shapes: [polygonWithHole(), circle(6, 6, 3)],
        spec: {
          area: 64,
          kinds: ['polygon'],
          polygon: { points: 4, holes: 0 },
          arcs: 0,
          lines: 0,
        },
      },
      {
        name: 'полигон с дыркой − прямоугольник, задевающий дырку → polygon с вырезом',
        shapes: [polygonWithHole(), rect(6, 4, 6, 4)],
        kind: 'subtract',
        spec: {
          area: 40,
          kinds: ['polygon'],
          polygon: { points: 8, holes: 0 },
        },
      },
      {
        name: 'полигон с дыркой − круг в области → path с двумя дырками',
        shapes: [polygonWithHole(), circle(9, 9, 0.5)],
        kind: 'subtract',
        spec: {
          area: 48 - PI / 4,
          kinds: ['path'],
          pathContours: [3],
          arcs: 2,
          lines: 8,
        },
      },
      {
        name: 'полигон с дыркой − прямоугольник внутри дырки → без изменений',
        shapes: [polygonWithHole(), rect(5, 5, 2, 2)],
        kind: 'subtract',
        spec: {
          area: 48,
          kinds: ['polygon'],
          polygon: { points: 4, holes: 1 },
        },
      },
      {
        name: 'полигон с дыркой ∪ прямоугольник внутри дырки → polygon с дыркой + остров',
        shapes: [polygonWithHole(), rect(5, 5, 2, 2)],
        spec: {
          area: 52,
          kinds: ['polygon', 'polygon'],
          polygonPrimitives: 2,
          arcs: 0,
          lines: 0,
        },
      },
      {
        name: 'полигон с дыркой ∪ круг внутри дырки → polygon с дыркой + ellipse-остров',
        shapes: [polygonWithHole(), circle(6, 6, 1)],
        spec: {
          area: 48 + PI,
          kinds: ['polygon', 'ellipse'],
          ellipses: [{ cx: 6, cy: 6, rx: 1, ry: 1 }],
          polygon: { points: 4, holes: 1 },
        },
      },
      {
        name: 'круг − полигон с дыркой → кольцо с квадратной дыркой + остров в дырке',
        shapes: [circle(6, 6, 6), polygonWithHole()],
        kind: 'subtract',
        spec: {
          area: 36 * PI - 48,
          kinds: ['path', 'polygon'],
          pathContours: [2],
          arcs: 2,
          lines: 4,
          polygon: { points: 4, holes: 0 },
        },
      },
    ]);

    it('остров в дырке: отдельный polygon последним, дырка сохраняется', () => {
      const ring = polygonWithHole();
      const island = rect(5, 5, 2, 2);
      const run = expectBooleanCase(
        csgScene([ring, island]),
        requestFor([ring, island], 'merge'),
        {
          area: 52,
          kinds: ['polygon', 'polygon'],
          pathContours: [],
          arcs: 0,
          lines: 0,
        },
      );
      const parent = expectPolygonShape(run.results[0], {
        points: 4,
        holes: 1,
      });
      expect(parent.holes).toHaveLength(1);
      const child = expectPolygonShape(run.results[1], {
        points: 4,
        holes: 0,
      });
      expect(child.holes ?? []).toHaveLength(0);
      expect(primitivesArea([run.results[0]])).toBeCloseTo(48, 6);
      expect(primitivesArea([run.results[1]])).toBeCloseTo(4, 6);
    });
  });
});

describe('CSG C1: роли wall/door как область', () => {
  defineCaseTable([
    {
      name: 'стена-прямоугольник ∪ дверь-эллипс внутри → polygon, стиль с верхней двери',
      shapes: [
        rect(4, 5, 8, 6, { role: 'wall' }),
        circle(8, 8, 2, { role: 'door' }),
      ],
      spec: {
        area: 48,
        kinds: ['polygon'],
        polygon: { points: 4, holes: 0 },
      },
    },
    {
      name: 'замкнутый path-стена участвует как область (как прямоугольник)',
      shapes: [
        lPath(
          [
            [8, 6],
            [12, 6],
            [12, 10],
            [8, 10],
          ],
          { role: 'wall' },
        ),
        circle(8, 8, 2, { role: 'door' }),
      ],
      spec: {
        area: 16 + 2 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 3,
      },
    },
  ]);

  it('роль результата — с верхнего операнда (стена/дверь)', () => {
    const wall = rect(4, 5, 8, 6, { role: 'wall' });
    const door = circle(8, 8, 2, { role: 'door' });
    const run = expectBooleanCase(
      csgScene([wall, door]),
      requestFor([wall, door], 'merge'),
      { area: 48, kinds: ['polygon'], polygon: { points: 4, holes: 0 } },
    );
    expect(run.results[0].role).toBe('door');
  });

  it('замкнутая дуга-стена участвует как область; роль результата — с верхней дуги', () => {
    const inner = rect(7, 8.5, 2, 1);
    const wallArc = arc(8, 8, 2, 2, 0, 180, { role: 'wall' });
    const run = expectBooleanCase(
      csgScene([inner, wallArc]),
      requestFor([inner, wallArc], 'merge'),
      halfDiskArcSpec(0, 180),
    );
    expect(run.results[0].role).toBe('wall');
  });
});
