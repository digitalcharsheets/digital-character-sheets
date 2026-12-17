import { describe, expect, it } from 'vitest';

import { CurveGeometryError, intersectSegments } from '@/lib/scene';

import {
  arc,
  check,
  checkParams,
  circle,
  cubic,
  expectCircleCrossings,
  expectNone,
  expectSwap,
  fullArc,
  P,
  straight,
} from '@tests/support/curve-intersect-shapes';

/**
 * Численные пары пересечений: A×A (эллипсы и дуги на общем эллипсе), A×C и
 * C×C (касания, перекрытия, петли через стационарность). Аналитические пары
 * L×L/L×A/L×C и пересечения с прямой — в `curve-intersect.test.ts`; общие
 * конструкторы и проверки остатка — в `tests/support/curve-intersect-shapes.ts`.
 * Каждый тест проверяет остаток: точки на обоих сегментах сходятся в пределах
 * CURVE_EPS.onCurve.
 */

describe('intersectSegments: A×A', () => {
  it('две окружности: две точки, отрицательные координаты и симметрия', () => {
    const hits = check(circle(0, 0, 2), circle(2, 0, 2), [
      { x: 1, y: -Math.sqrt(3), kind: 'cross' },
      { x: 1, y: Math.sqrt(3), kind: 'cross' },
    ]);
    checkParams(hits, [
      { t1: 1 / 12, t2: 11 / 12 },
      { t1: 5 / 12, t2: 7 / 12 },
    ]);
    check(circle(-10, -20, 2), circle(-8, -20, 2), [
      { x: -9, y: -20 - Math.sqrt(3), kind: 'cross' },
      { x: -9, y: -20 + Math.sqrt(3), kind: 'cross' },
    ]);
    expectSwap(circle(0, 0, 2), circle(2, 0, 2));
  });

  it('внешнее и внутреннее касание окружностей', () => {
    const external = check(circle(0, 0, 2), circle(4, 0, 2), [
      { x: 2, y: 0, kind: 'touch' },
    ]);
    checkParams(external, [{ t1: 0.25, t2: 0.75 }]);
    const internal = check(circle(0, 0, 4), circle(2, 0, 2), [
      { x: 4, y: 0, kind: 'touch' },
    ]);
    checkParams(internal, [{ t1: 0.25, t2: 0.25 }]);
    expectNone(circle(0, 0, 1), circle(5, 0, 1));
  });

  it('эллипс×эллипс: 4 точки, 2 точки и касание', () => {
    const four = 6 / Math.sqrt(13);
    check(fullArc(0, 0, 3, 2), fullArc(0, 0, 2, 3), [
      { x: four, y: -four, kind: 'cross' },
      { x: four, y: four, kind: 'cross' },
      { x: -four, y: four, kind: 'cross' },
      { x: -four, y: -four, kind: 'cross' },
    ]);
    const y = (8 - 2 * Math.sqrt(6)) / 5;
    const x = Math.sqrt(4 - y * y);
    check(circle(0, 0, 2), fullArc(0, 1.5, 4, 1), [
      { x, y, kind: 'cross' },
      { x: -x, y, kind: 'cross' },
    ]);
    const tangent = check(fullArc(0, 0, 2, 1), fullArc(0, 2, 2, 1), [
      { x: 0, y: 1, kind: 'touch' },
    ]);
    checkParams(tangent, [{ t1: 0.5, t2: 0 }]);
  });

  it('дуги на одном эллипсе: совпадение, обращение, частичное перекрытие', () => {
    const identical = check(
      arc(0, 0, 2, 2, 0, 0, Math.PI),
      arc(0, 0, 2, 2, 0, 0, Math.PI),
      [
        { x: 2, y: 0, kind: 'overlap' },
        { x: -2, y: 0, kind: 'overlap' },
      ],
    );
    checkParams(identical, [
      { t1: 0, t2: 0 },
      { t1: 1, t2: 1 },
    ]);
    const reversed = check(
      arc(0, 0, 2, 2, 0, 0, Math.PI),
      arc(0, 0, 2, 2, 0, Math.PI, 0),
      [
        { x: 2, y: 0, kind: 'overlap' },
        { x: -2, y: 0, kind: 'overlap' },
      ],
    );
    checkParams(reversed, [
      { t1: 0, t2: 1 },
      { t1: 1, t2: 0 },
    ]);
    const partial = check(
      arc(0, 0, 2, 2, 0, 0, (2 * Math.PI) / 3),
      arc(0, 0, 2, 2, 0, Math.PI / 3, Math.PI),
      [
        { x: 1, y: Math.sqrt(3), kind: 'overlap' },
        { x: -1, y: Math.sqrt(3), kind: 'overlap' },
      ],
    );
    checkParams(partial, [
      { t1: 0.5, t2: 0 },
      { t1: 1, t2: 0.5 },
    ]);
    expectNone(
      arc(0, 0, 2, 2, 0, 0, Math.PI / 2),
      arc(0, 0, 2, 2, 0, Math.PI, (3 * Math.PI) / 2),
    );
  });

  it('полный оборот: шов не создаёт лишних узлов; поворот, обращение, стык', () => {
    const full = circle(0, 0, 2);
    const quarter = check(full, arc(0, 0, 2, 2, 0, 0, Math.PI / 2), [
      { x: 2, y: 0, kind: 'overlap' },
      { x: 0, y: 2, kind: 'overlap' },
    ]);
    checkParams(quarter, [
      { t1: 0.25, t2: 0 },
      { t1: 0.5, t2: 1 },
    ]);
    // Та же дуга эллипса, но с поворотом на π и сдвигом углов на π.
    const rotated = check(
      arc(0, 0, 3, 1, 0, 0, Math.PI),
      arc(0, 0, 3, 1, Math.PI, Math.PI, 2 * Math.PI),
      [
        { x: 3, y: 0, kind: 'overlap' },
        { x: -3, y: 0, kind: 'overlap' },
      ],
    );
    checkParams(rotated, [
      { t1: 0, t2: 0 },
      { t1: 1, t2: 1 },
    ]);
    const reversedRotated = check(
      arc(0, 0, 3, 1, 0, 0, Math.PI),
      arc(0, 0, 3, 1, Math.PI, 2 * Math.PI, Math.PI),
      [
        { x: 3, y: 0, kind: 'overlap' },
        { x: -3, y: 0, kind: 'overlap' },
      ],
    );
    checkParams(reversedRotated, [
      { t1: 0, t2: 1 },
      { t1: 1, t2: 0 },
    ]);
    // Дополнительные полуокружности касаются в двух точках, перекрытия нет.
    const halves = check(
      arc(0, 0, 2, 2, 0, 0, Math.PI),
      arc(0, 0, 2, 2, 0, Math.PI, 2 * Math.PI),
      [
        { x: 2, y: 0, kind: 'touch' },
        { x: -2, y: 0, kind: 'touch' },
      ],
    );
    checkParams(halves, [
      { t1: 0, t2: 1 },
      { t1: 1, t2: 0 },
    ]);
    expectNone(circle(0, 0, 1), circle(5, 0, 1));
  });
});

describe('intersectSegments: A×C', () => {
  it('прямая-кубика пересекает окружность дважды; порядок и параметры', () => {
    expectCircleCrossings(circle(0, 0, 2), straight(-3, 0, 3, 0));
  });

  it('касание кубики к окружности снаружи (двойной корень)', () => {
    // y = 2 + (2t−1)²: минимум 2 в t=0.5, x = −2+4t; касание в (0,2).
    const tangent = cubic(P(-2, 3), P(-2 / 3, 5 / 3), P(2 / 3, 5 / 3), P(2, 3));
    const hits = check(circle(0, 0, 2), tangent, [
      { x: 0, y: 2, kind: 'touch' },
    ]);
    checkParams(hits, [{ t1: 0.5, t2: 0.5 }]);
    expectNone(circle(0, 0, 1), straight(-3, 3, 3, 3));
  });

  it('повёрнутый эллипс, симметрия C×A и конец кубики на дуге', () => {
    const rotated = fullArc(0, 0, 3, 1, Math.PI / 4);
    const root = Math.sqrt(1.8);
    const scale = Math.atan(3) / (2 * Math.PI);
    const hits = check(rotated, straight(-4, 0, 4, 0), [
      { x: root, y: 0, kind: 'cross' },
      { x: -root, y: 0, kind: 'cross' },
    ]);
    checkParams(hits, [
      { t1: 0.25 - scale, t2: 0.5 + root / 8 },
      { t1: 0.75 - scale, t2: 0.5 - root / 8 },
    ]);
    expectSwap(circle(0, 0, 2), straight(-3, 0, 3, 0));
    check(circle(0, 0, 2), straight(2, 0, 4, 0), [
      { x: 2, y: 0, kind: 'touch' },
    ]);
  });
});

describe('intersectSegments: C×C', () => {
  const arch = cubic(P(0, 0), P(1, 2), P(2, 2), P(3, 0));
  const valley = cubic(P(0, 1), P(1, 0), P(2, 0), P(3, 1));

  it('две точки пересечения и одна точка', () => {
    const root = Math.sqrt(5);
    const hits = check(arch, valley, [
      { x: (3 - root) / 2, y: 2 / 3, kind: 'cross' },
      { x: (3 + root) / 2, y: 2 / 3, kind: 'cross' },
    ]);
    checkParams(hits, [
      { t1: (3 - root) / 6, t2: (3 - root) / 6 },
      { t1: (3 + root) / 6, t2: (3 + root) / 6 },
    ]);
    const t = (3 + Math.sqrt(33)) / 12;
    const single = check(arch, straight(0, -1, 3, 2), [
      { x: 3 * t, y: -1 + 3 * t, kind: 'cross' },
    ]);
    checkParams(single, [{ t1: t, t2: t }]);
  });

  it('касание кубик и отсутствие пересечения', () => {
    // Прямая y=0 и кубика с y=(2t−1)²: единственное касание в (0,0).
    const tangent = cubic(
      P(-1, 1),
      P(-1 / 3, -1 / 3),
      P(1 / 3, -1 / 3),
      P(1, 1),
    );
    const hits = check(straight(-2, 0, 2, 0), tangent, [
      { x: 0, y: 0, kind: 'touch' },
    ]);
    checkParams(hits, [{ t1: 0.5, t2: 0.5 }]);
    expectNone(arch, cubic(P(0, 2), P(1, 4), P(2, 4), P(3, 2)));
  });

  it('совпадающие, обращённые и стыкующиеся кубики', () => {
    const shape = cubic(P(0, 0), P(1, 2), P(2, 0), P(3, 1));
    const identical = check(shape, shape, [
      { x: 0, y: 0, kind: 'overlap' },
      { x: 3, y: 1, kind: 'overlap' },
    ]);
    checkParams(identical, [
      { t1: 0, t2: 0 },
      { t1: 1, t2: 1 },
    ]);
    const reversedShape = cubic(P(3, 1), P(2, 0), P(1, 2), P(0, 0));
    const reversed = check(shape, reversedShape, [
      { x: 0, y: 0, kind: 'overlap' },
      { x: 3, y: 1, kind: 'overlap' },
    ]);
    checkParams(reversed, [
      { t1: 0, t2: 1 },
      { t1: 1, t2: 0 },
    ]);
    check(arch, cubic(P(3, 0), P(4, 1), P(5, 1), P(6, 0)), [
      { x: 3, y: 0, kind: 'touch' },
    ]);
  });

  it('перегрузка бюджета рекурсии — CurveGeometryError(numeric)', () => {
    // Две почти совпадающие волнистые кубики: контрольные точки расходятся на
    // 1e-6, поэтому это не «совпадение», а область сближения по всей длине.
    const offset = 1e-6;
    const a = cubic(P(0, 0), P(1, 2), P(2, -2), P(3, 1));
    const b = cubic(
      P(0, offset),
      P(1, 2 + offset),
      P(2, -2 + offset),
      P(3, 1 + offset),
    );
    let caught: unknown;
    try {
      intersectSegments(a, b);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CurveGeometryError);
    expect((caught as CurveGeometryError).reason).toBe('numeric');
  });
});
