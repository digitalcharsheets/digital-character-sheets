import { describe, it } from 'vitest';

import {
  circle,
  circlePath,
  csgScene,
  defineCaseTable,
  expectBooleanCase,
  expectOffGrid,
  LENS_R2_D3,
  rect,
  requestFor,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1 (L/A): КРУГИ И ПРЯМОУГОЛЬНИКИ ────────────────
 * Аналитическая часть приёмочного корпуса точного CSG: круг−прямоугольник,
 * круг∪/круг−круг (линза, касания, совпадения), off-grid полный круг.
 * Площади — замкнутые формулы; форму результата (path с A, arc, ellipse,
 * polygon на 0.5), strict v7, строгий A и детерминизм проверяет
 * `expectBooleanCase`. Продолжение — в `scene-csg-corpus-curves.test.ts`
 * (эллипсы и дуги), `-polygon`, `-n`, `-mapping`, `-limits`, `-fuzz`.
 */

const PI = Math.PI;

describe('CSG C1: круг и прямоугольник', () => {
  defineCaseTable([
    {
      name: 'круг ∪ прямоугольник: центр круга на стороне → path с одной A и тремя L',
      shapes: [circle(8, 8, 2), rect(8, 6, 4, 4)],
      spec: {
        area: 16 + 2 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 3,
        cubes: 0,
      },
    },
    {
      name: 'круг − прямоугольник: остаётся левая половина → arc 90…270',
      shapes: [circle(8, 8, 2), rect(8, 6, 4, 4)],
      kind: 'subtract',
      spec: {
        area: 2 * PI,
        kinds: ['arc'],
        arc: { cx: 8, cy: 8, rx: 2, ry: 2, start: 90, end: 270 },
      },
    },
    {
      name: 'прямоугольник − круг: вырез полукруга → path с A и тремя L',
      shapes: [rect(8, 6, 4, 4), circle(8, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 16 - 2 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 1,
        lines: 3,
        cubes: 0,
      },
    },
    {
      name: 'круг в прямоугольнике: union → polygon на 0.5 (кривая внутри)',
      shapes: [rect(4, 5, 8, 6), circle(8, 8, 2)],
      spec: {
        area: 48,
        kinds: ['polygon'],
        polygon: { points: 4, holes: 0 },
        arcs: 0,
        lines: 0,
      },
    },
    {
      name: 'прямоугольник − круг внутри: круглая дырка → path из двух контуров',
      shapes: [rect(4, 5, 8, 6), circle(8, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 48 - 4 * PI,
        kinds: ['path'],
        pathContours: [2],
        arcs: 2,
        lines: 4,
      },
    },
    {
      name: 'круг в прямоугольнике: круг − прямоугольник → пусто',
      shapes: [circle(8, 8, 2), rect(4, 5, 8, 6)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'прямоугольник в круге: union → ellipse на 0.5',
      shapes: [circle(8, 8, 3), rect(7, 7, 2, 2)],
      spec: {
        area: 9 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 3 }],
        arcs: 0,
      },
    },
    {
      name: 'круг − прямоугольник внутри: кольцо с квадратной дыркой → path',
      shapes: [circle(8, 8, 3), rect(7, 7, 2, 2)],
      kind: 'subtract',
      spec: {
        area: 9 * PI - 4,
        kinds: ['path'],
        pathContours: [2],
        arcs: 2,
        lines: 4,
      },
    },
    {
      name: 'прямоугольник в круге: прямоугольник − круг → пусто',
      shapes: [rect(7, 7, 2, 2), circle(8, 8, 3)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
  ]);
});

describe('CSG C1: круг и круг', () => {
  defineCaseTable([
    {
      name: 'непересекающиеся: union → две ellipse, z-order слева направо при равной площади',
      shapes: [circle(5, 8, 2), circle(16, 8, 2)],
      spec: {
        area: 8 * PI,
        kinds: ['ellipse', 'ellipse'],
        ellipses: [
          { cx: 5, cy: 8, rx: 2, ry: 2 },
          { cx: 16, cy: 8, rx: 2, ry: 2 },
        ],
      },
    },
    {
      name: 'непересекающиеся: разность → база без изменений',
      shapes: [circle(5, 8, 2), circle(16, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 5, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'пересекающиеся (линза): union → path из двух A, площадь 8π − линза',
      shapes: [circle(7, 8, 2), circle(10, 8, 2)],
      spec: {
        area: 8 * PI - LENS_R2_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
        cubes: 0,
      },
    },
    {
      name: 'пересекающиеся: A − B → серп из двух A, площадь 4π − линза',
      shapes: [circle(7, 8, 2), circle(10, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 4 * PI - LENS_R2_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'пересекающиеся: B − A → серп с другой стороны',
      shapes: [circle(10, 8, 2), circle(7, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 4 * PI - LENS_R2_D3,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    },
    {
      name: 'касание внешнее: union → две ellipse суммарной площади',
      shapes: [circle(6, 8, 2), circle(10, 8, 2)],
      spec: {
        area: 8 * PI,
        kinds: ['ellipse', 'ellipse'],
        ellipses: [
          { cx: 6, cy: 8, rx: 2, ry: 2 },
          { cx: 10, cy: 8, rx: 2, ry: 2 },
        ],
      },
    },
    {
      name: 'касание внешнее: разность → база (перекрытия нет)',
      shapes: [circle(6, 8, 2), circle(10, 8, 2)],
      kind: 'subtract',
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 6, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'касание внутреннее: union → внешний круг, площадь πR²',
      shapes: [circle(8, 8, 2), circle(9, 8, 1)],
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'касание внутреннее: big − small → дырка касается внешней петли',
      shapes: [circle(8, 8, 2), circle(9, 8, 1)],
      kind: 'subtract',
      spec: {
        area: 3 * PI,
        kinds: ['path'],
        pathContours: [2],
        arcs: 4,
        lines: 0,
      },
    },
    {
      name: 'касание внутреннее: small − big → пусто',
      shapes: [circle(9, 8, 1), circle(8, 8, 2)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'одинаковые круги: union → одна ellipse',
      shapes: [circle(8, 8, 2), circle(8, 8, 2)],
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'одинаковые круги: difference → пусто',
      shapes: [circle(8, 8, 2), circle(8, 8, 2)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
    {
      name: 'равные круги: ellipse и path A — совпадающие: union → ellipse',
      shapes: [circle(8, 8, 2), circlePath(8, 8, 2)],
      spec: {
        area: 4 * PI,
        kinds: ['ellipse'],
        ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
      },
    },
    {
      name: 'равные круги: ellipse − path A → пусто',
      shapes: [circle(8, 8, 2), circlePath(8, 8, 2)],
      kind: 'subtract',
      spec: { empty: true, kinds: [] },
    },
  ]);

  it('off-grid полный круг: union одинаковых path A → path с двумя A, без ellipse', () => {
    const first = circlePath(8.25, 8, 2);
    const second = circlePath(8.25, 8, 2);
    const run = expectBooleanCase(
      csgScene([first, second]),
      requestFor([first, second], 'merge'),
      {
        area: 4 * PI,
        kinds: ['path'],
        pathContours: [1],
        arcs: 2,
        lines: 0,
      },
    );
    expectOffGrid(run.results[0]);
  });
});
