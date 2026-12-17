import { describe, expect, it } from 'vitest';

import {
  booleanComponents,
  pointInComponents,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  expectCsgMerge as add,
  arcPrimitive,
  arcTo,
  csgBounds as boundsOf,
  CSG_BOW_POINTS as BOW,
  circleArea,
  circlePrimitive,
  csgKinds,
  ellipseArea,
  ellipsePrimitive,
  equalLensArea,
  labelPrimitive,
  lContour,
  lPathPrimitive,
  openPathPrimitive,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  csgReasonOf as reasonOf,
  rectPrimitive,
  CSG_SQUARE_POINTS as SQUARE,
  expectCsgSubtract as sub,
  type CsgShapeSpec,
} from '@tests/support/csg-shapes';

/**
 * Ядро CSG (ops/csg/core.ts) на примитивах v7: нормализация операндов,
 * N-операндные merge/subtract, дырки/части/острова, касания (включая
 * «pinch»), самопересечения и причины отказа. Ожидания площадей —
 * аналитические формулы (πr², πab, линза, четверть/половина круга), а не
 * числа, снятые с ядра. Предикат, детерминизм и splitOperandSet — в
 * scene-csg-core-ops.test.ts.
 */

const EMPTY: CsgShapeSpec = [0, 0, ''];

const r = (id: string, x: number, y: number, w = 4, h = 4) =>
  rectPrimitive(id, x, y, w, h);
const c = (id: string, x: number, y: number, radius: number) =>
  circlePrimitive(id, x, y, radius);
const e = (id: string, x: number, y: number, rx: number, ry: number) =>
  ellipsePrimitive(id, x, y, rx, ry);

/** Невалидные операнды: один список для проверок нормализации и отказа. */
const INVALID_OPERANDS: ScenePrimitive[] = [
  arcPrimitive('a', 2, 2, 2, 2, 0, 180, { closed: false }),
  openPathPrimitive('p', [
    [0, 0],
    [2, 0],
    [2, 2],
  ]),
  labelPrimitive('l', 1, 1, 'x'),
  polylinePrimitive('pl', [
    [0, 0],
    [2, 0],
    [2, 2],
  ]),
  r('z', 0, 0, 0, 4),
  polygonPrimitive('col', [
    [0, 0],
    [4, 0],
    [8, 0],
  ]),
  // Квадрат, пройденный дважды: signed area > 0, evenodd-область пуста.
  lPathPrimitive('twice', [...SQUARE, ...SQUARE]),
  // Внешний контур и дырка совпадают — evenodd-область пуста.
  polygonPrimitive('same', SQUARE, { holes: [SQUARE] }),
  rectPrimitive('nan', Number.NaN, 0, 4, 4),
  lPathPrimitive('deg', [
    [0, 0],
    [4, 0],
    [8, 0],
  ]),
];

// ─── merge: N = 2..5 ────────────────────────────────────────────────────────

describe('booleanComponents: merge', () => {
  it('нормализация операндов: регионы, габариты, порядок; path A', () => {
    const circle = {
      closed: true,
      start: [21, 2] as const,
      segments: [arcTo(17, 2, 2, 2), arcTo(21, 2, 2, 2)],
    };
    const primitives: ScenePrimitive[] = [
      r('r', 0, 0),
      e('e', 7, 2, 2, 1),
      polygonPrimitive(
        'p',
        [
          [10, 0],
          [14, 0],
          [14, 4],
          [10, 4],
        ],
        {
          holes: [
            [
              [11, 1],
              [13, 1],
              [13, 3],
              [11, 3],
            ],
          ],
        },
      ),
      pathPrimitive('cp', [circle]),
    ];
    // Разнесённые фигуры: прямоугольник 16, эллипс 2π, полигон с дыркой 12,
    // круг из path A 4π; всего 28 + 6π и одна дырка.
    const result = add([4, 1, 'AL'], 28 + 6 * Math.PI, ...primitives);
    expect(result.operands.map((operand) => operand.index)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(result.operands.map((operand) => operand.primitive)).toEqual(
      primitives,
    );
    expect(boundsOf(result.operands[0].bounds)).toEqual([0, 0, 4, 4]);
    expect(result.operands[2].region.contours).toHaveLength(2);
    expect(boundsOf(result.operands[3].bounds)).toEqual([17, 0, 21, 4]);
    // Замкнутый + открытый контур: открытый игнорируется, регион — квадрат.
    const mixed = pathPrimitive('mix', [
      lContour(SQUARE),
      { closed: false, start: [10, 0], segments: [{ type: 'L', x: 12, y: 2 }] },
    ]);
    add([2, 0, 'L'], 20, mixed, r('far', 10, 10, 2, 2));
  });

  it('rect: касание, перекрытие, общая сторона, N=3..5', () => {
    const cases: [CsgShapeSpec, number, ScenePrimitive[]][] = [
      [[2, 0, 'L'], 32, [r('a', 0, 0), r('b', 6, 0)]],
      [[1, 0, 'L'], 24, [r('a', 0, 0), r('b', 2, 0)]],
      // Общая сторона: внутреннее ребро исчезает, петля одна.
      [[1, 0, 'L'], 32, [r('a', 0, 0), r('b', 4, 0)]],
      // Касание углом: две компоненты с общей вершиной.
      [[2, 0, 'L'], 32, [r('a', 0, 0), r('b', 4, 4)]],
      [[1, 0, 'L'], 32, [r('a', 0, 0), r('b', 2, 0), r('c', 4, 0)]],
      [
        [1, 0, 'L'],
        64,
        [r('a', 0, 0), r('b', 4, 0), r('c', 0, 4), r('d', 4, 4)],
      ],
      [[1, 0, 'L'], 20, [0, 2, 4, 6, 8].map((x, i) => r(`c${i}`, x, 0, 2, 2))],
    ];
    for (const [spec, area, primitives] of cases)
      add(spec, area, ...primitives);
  });

  it('круги, эллипс и прямоугольник: аналитические площади', () => {
    const a = c('a', 0, 0, 5);
    const cc = circleArea(5);
    add([1, 0, 'A'], cc, a, c('a2', 0, 0, 5));
    add([1, 0, 'A'], 2 * cc - equalLensArea(5, 6), a, c('b', 6, 0, 5));
    // Внешнее касание: в шве (5,0) и в середине дуги (0,5) — обе раскладки.
    add([2, 0, 'A'], 2 * cc, a, c('t', 10, 0, 5));
    add([2, 0, 'A'], 2 * cc, c('v1', 0, 0, 5), c('v2', 0, 10, 5));
    const rect = r('rect', 0, 0, 10, 10);
    // Круг в углу: в прямоугольник попадает четверть круга.
    add([1, 0, 'AL'], 100 + (3 * cc) / 4, rect, c('corner', 0, 0, 5));
    // Эллипс целиком внутри: граница результата — прямоугольник.
    add([1, 0, 'L'], 100, rect, e('in', 5, 5, 2, 1));
    add([2, 0, 'AL'], 100 + ellipseArea(2, 4), rect, e('far', 20, 20, 2, 4));
  });

  it('дуги, дырки и самопересекающийся evenodd path', () => {
    const up = arcPrimitive('up', 5, 5, 5, 5, 180, 360);
    const down = arcPrimitive('down', 5, 5, 5, 5, 0, 180);
    // Общая хорда исчезает, две полудуги дают полный круг.
    add([1, 0, 'A'], circleArea(5), up, down);
    const donut = polygonPrimitive(
      'donut',
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      {
        holes: [
          [
            [3, 3],
            [7, 3],
            [7, 7],
            [3, 7],
          ],
        ],
      },
    );
    // Прямоугольник точно заполняет дырку: остаётся цельный квадрат.
    add([1, 0, 'L'], 100, donut, r('fill', 3, 3));
    add([2, 1, 'L'], 88, donut, r('far', 20, 0, 2, 2));
    const bow = lPathPrimitive('bow', BOW);
    const bow2 = lPathPrimitive('bow2', BOW);
    const tri = lPathPrimitive('tri', [
      [10, 10],
      [14, 10],
      [12, 14],
    ]);
    add([3, 0, 'L'], 16, bow, tri);
    // Накрывающий прямоугольник поглощает оба треугольника «банта».
    add([1, 0, 'L'], 16, bow, r('cover', 0, 0));
    add([2, 0, 'L'], 8, bow, bow2);
  });
});

// ─── subtract: N = 2..5 ─────────────────────────────────────────────────────

describe('booleanComponents: subtract', () => {
  it('rect: пусто, разность, дырка, части, N=5', () => {
    const base = r('base', 0, 0, 10, 10);
    sub(EMPTY, 0, base, r('same', 0, 0, 10, 10));
    sub([1, 0, 'L'], 8, r('a', 0, 0), r('b', 2, 0));
    const hole = sub([1, 1, 'L'], 84, base, r('h', 2, 2));
    expect(pointInComponents({ x: 0.5, y: 0.5 }, hole.components)).toBe(true);
    expect(pointInComponents({ x: 3, y: 3 }, hole.components)).toBe(false);
    // Вырез от края до края делит базу на две компоненты.
    sub([2, 0, 'L'], 32, r('bar', 0, 0, 10, 4), r('cut', 4, 0, 2, 4));
    const holes = [
      r('h1', 2, 2, 2, 2),
      r('h2', 6, 2, 2, 2),
      c('c1', 2, 7, 1),
      c('c2', 8, 7, 1),
    ];
    sub([1, 4, 'AL'], 92 - 2 * Math.PI, base, ...holes);
  });

  it('круги, полудиски и внутреннее касание', () => {
    const a = c('a', 0, 0, 5);
    const cc = circleArea(5);
    sub(EMPTY, 0, a, c('a2', 0, 0, 5));
    sub([1, 0, 'A'], cc - equalLensArea(5, 6), a, c('b', 6, 0, 5));
    // Внешнее касание: вычитаемое не отнимает площадь.
    sub([1, 0, 'A'], cc, a, c('t', 10, 0, 5));
    // Внутреннее касание не в шве: дырка касается внешней петли.
    const big = c('big', 5, 5, 5);
    const small = c('small', 5, 8, 2);
    sub([1, 1, 'A'], cc - circleArea(2), big, small);
    sub(EMPTY, 0, small, big);
    const up = arcPrimitive('up', 5, 5, 5, 5, 180, 360);
    const down = arcPrimitive('down', 5, 5, 5, 5, 0, 180);
    sub([1, 0, 'AL'], cc / 2, up, down);
    sub(EMPTY, 0, up, arcPrimitive('up2', 5, 5, 5, 5, 180, 360));
  });

  it('круг/эллипс и прямоугольник: четверть, половина, дырка, «pinch»', () => {
    const rect = r('rect', 0, 0, 10, 10);
    const cc = circleArea(5);
    sub([1, 0, 'AL'], (3 * cc) / 4, c('c', 0, 0, 5), rect);
    const inner = sub(
      [1, 1, 'AL'],
      100 - circleArea(2),
      rect,
      c('in', 5, 5, 2),
    );
    expect(csgKinds(inner.components[0].outer.segments)).toBe('L');
    expect(csgKinds(inner.components[0].holes[0].segments)).toBe('A');
    // Дырка касается прямой стороны: узел касания — в середине L, но
    // касательные параллельны → корректный «pinch».
    sub([1, 1, 'AL'], 100 - circleArea(2), rect, c('top', 5, 8, 2));
    const half = r('half', 5, 2, 5, 6);
    sub([1, 0, 'AL'], ellipseArea(4, 2) / 2, e('e', 5, 5, 4, 2), half);
  });

  it('касание снаружи, два полудиска дугами, остров в дырке', () => {
    const rect = r('rect', 0, 0, 10, 10);
    add([2, 0, 'AL'], 100 + circleArea(2), rect, c('out', 5, 12, 2));
    // Два полудиска касаются дугами в серединах дуг: узел касания не конец
    // ни одного сегмента, но касательные параллельны.
    const upper = arcPrimitive('h1', 0, 0, 5, 5, 180, 360);
    const lower = arcPrimitive('h2', 0, -10, 5, 5, 0, 180);
    add([2, 0, 'AL'], circleArea(5), upper, lower);
    const frame = polygonPrimitive(
      'frame',
      [
        [0, 0],
        [12, 0],
        [12, 12],
        [0, 12],
      ],
      {
        holes: [
          [
            [2, 2],
            [10, 2],
            [10, 10],
            [2, 10],
          ],
        ],
      },
    );
    const result = add([2, 1, 'L'], 96, frame, r('island', 4, 4));
    expect(result.components.map((comp) => comp.holes.length)).toEqual([1, 0]);
  });
});

// ─── Причины отказа ─────────────────────────────────────────────────────────

describe('booleanComponents: причины отказа', () => {
  it('invalid_operands: <2 операндов и невалидные примитивы', () => {
    const rect = r('r', 0, 0);
    expect(reasonOf(booleanComponents('merge', [rect]))).toBe(
      'invalid_operands',
    );
    expect(reasonOf(booleanComponents('merge', []))).toBe('invalid_operands');
    for (const primitive of INVALID_OPERANDS) {
      const result = booleanComponents('merge', [rect, primitive]);
      expect(reasonOf(result), primitive.id).toBe('invalid_operands');
      expect('components' in result).toBe(false);
    }
  });

  it('непараллельный Т-стык → degenerate; контакт снаружи — не Т-стык', () => {
    // Вершина треугольника упирается в середину верхней стороны под углом.
    const tJunction = booleanComponents('merge', [
      r('r', 0, 0, 8, 4),
      polygonPrimitive('tri', [
        [4, 4],
        [2, 6],
        [6, 6],
      ]),
    ]);
    expect(tJunction).toMatchObject({ ok: false, reason: 'degenerate' });
    if (!tJunction.ok) expect(tJunction.message).toContain('Т-стык');
    // Та же вершина снаружи при вычитании: контакта в результате нет.
    const out = lPathPrimitive('out', [
      [5, 10],
      [4, 12],
      [6, 12],
    ]);
    sub([1, 0, 'L'], 100, r('base', 0, 0, 10, 10), out);
  });
});
