import { describe, expect, it } from 'vitest';

import {
  booleanComponents,
  booleanCurved,
  componentsToCurveRegion,
  curveLoopSignedArea,
  pointInComponents,
  segmentEnd,
  segmentStart,
  splitOperandPair,
  splitOperandSet,
  toCurveContours,
  toCurveRegion,
  type CurveBooleanResult,
  type CurveBooleanSuccess,
} from '@/lib/scene';

import {
  expectCsgMerge as add,
  CSG_BOW_POINTS as BOW,
  circlePrimitive,
  csgLoopClosed,
  ellipsePrimitive,
  expectCsgClose,
  expectCsgShape,
  lContour,
  lPathPrimitive,
  okCsg as ok,
  pathPrimitive,
  rectPrimitive,
  CSG_SQUARE_POINTS as SQUARE,
  expectCsgSubtract as sub,
} from '@tests/support/csg-shapes';

/**
 * Операционная часть ядра CSG: разбиение пула операндов (`splitOperandSet`),
 * предикат merge/subtract (сверка с бинарным S0), детерминизм/порядок и
 * инварианты ориентации/замкнутости результата. N-операндные сценарии и
 * причины отказа — в scene-csg-core.test.ts.
 */

function okS0(result: CurveBooleanResult): CurveBooleanSuccess {
  if (!result.ok) throw new Error(`S0: ${result.reason} ${result.message}`);
  return result;
}

// ─── splitOperandSet ────────────────────────────────────────────────────────

describe('splitOperandSet: пул сегментов с метками операндов', () => {
  it('пара: метки, порядок и совпадение с splitOperandPair', () => {
    const a = toCurveContours(circlePrimitive('a', 0, 0, 5));
    const b = toCurveContours(circlePrimitive('b', 6, 0, 5));
    const pieces = splitOperandSet([a, b]);
    // Окружности пересекаются в (3,±4): каждая дуга режется на 2 куска.
    expect(pieces.map((piece) => piece.operand)).toEqual([
      0, 0, 0, 0, 1, 1, 1, 1,
    ]);
    expect(pieces.every((piece) => piece.segment.kind === 'A')).toBe(true);
    const ends = pieces.flatMap((piece) => [
      segmentStart(piece.segment),
      segmentEnd(piece.segment),
    ]);
    for (const target of [
      { x: 3, y: 4 },
      { x: 3, y: -4 },
    ]) {
      const near = ends.some(
        (point) => Math.hypot(point.x - target.x, point.y - target.y) <= 1e-6,
      );
      expect(near, `узел ${target.x},${target.y}`).toBe(true);
    }
    // Пара — ровно те же куски и порядок, что и у splitOperandPair.
    const pair = splitOperandPair(a, b);
    const segmentsOf = (operand: number) =>
      pieces
        .filter((piece) => piece.operand === operand)
        .map((piece) => piece.segment);
    expect(segmentsOf(0)).toEqual(pair.a);
    expect(segmentsOf(1)).toEqual(pair.b);
  });

  it('N=3, пересечения контуров одного операнда, пустые операнды', () => {
    const circles = [0, 6, 12].map((x, index) =>
      toCurveContours(circlePrimitive(`c${index}`, x, 0, 5)),
    );
    // A×B: 4 куска; B пересекает A и C (4 точки) → 6; C×B → 4.
    expect(splitOperandSet(circles).map((piece) => piece.operand)).toEqual([
      0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2,
    ]);
    // Два пересекающихся квадрата в одном path: все куски — метка 0.
    const crossed = pathPrimitive('crossed', [
      lContour(SQUARE),
      lContour([
        [2, 2],
        [6, 2],
        [6, 6],
        [2, 6],
      ]),
    ]);
    const self = splitOperandSet([toCurveContours(crossed)]);
    expect(self).toHaveLength(12);
    expect(self.every((piece) => piece.operand === 0)).toBe(true);
    const selfEnds = self.flatMap((piece) => [
      segmentStart(piece.segment),
      segmentEnd(piece.segment),
    ]);
    for (const target of [
      { x: 4, y: 2 },
      { x: 2, y: 4 },
    ]) {
      const near = selfEnds.some(
        (point) => Math.hypot(point.x - target.x, point.y - target.y) <= 1e-6,
      );
      expect(near, `узел ${target.x},${target.y}`).toBe(true);
    }
    expect(splitOperandSet([])).toEqual([]);
    const sparse = splitOperandSet([
      [],
      toCurveContours(rectPrimitive('r', 0, 0, 4, 4)),
    ]);
    expect(sparse).toHaveLength(4);
    expect(sparse.every((piece) => piece.operand === 1)).toBe(true);
  });
});

// ─── Предикат merge/subtract ────────────────────────────────────────────────

describe('предикат результата', () => {
  it('merge и subtract совпадают с бинарным S0 на тех же регионах', () => {
    // merge трёх = union(union(a, b), d); d целиком внутри a.
    const a = rectPrimitive('a', 0, 0, 6, 6);
    const b = circlePrimitive('b', 6, 0, 3);
    const d = rectPrimitive('d', 2, 2, 2, 2);
    const ab = okS0(
      booleanCurved('union', toCurveRegion(a)!, toCurveRegion(b)!),
    );
    const abd = okS0(
      booleanCurved(
        'union',
        componentsToCurveRegion(ab.components),
        toCurveRegion(d)!,
      ),
    );
    // Круг r=3 в (6,0): в прямоугольник [0,6]² попадает четверть круга.
    const merged = add([1, 0, 'AL'], 36 + (27 * Math.PI) / 4, a, b, d);
    expectCsgClose(merged.area, abd.area);
    expect(pointInComponents({ x: 8.5, y: 0.5 }, merged.components)).toBe(true);
    expect(pointInComponents({ x: 10.5, y: 0.5 }, merged.components)).toBe(
      false,
    );

    // subtract база − s1 − s2 = (база − s1) − s2.
    const base = rectPrimitive('base', 0, 0, 12, 12);
    const s1 = rectPrimitive('s1', 2, 2, 3, 3);
    const s2 = circlePrimitive('s2', 7, 7, 2);
    const once = okS0(
      booleanCurved('difference', toCurveRegion(base)!, toCurveRegion(s1)!),
    );
    const twice = okS0(
      booleanCurved(
        'difference',
        componentsToCurveRegion(once.components),
        toCurveRegion(s2)!,
      ),
    );
    const result = sub([1, 2, 'AL'], 144 - 9 - 4 * Math.PI, base, s1, s2);
    expectCsgClose(result.area, twice.area);
    expect(pointInComponents({ x: 7, y: 7 }, result.components)).toBe(false);
    expect(pointInComponents({ x: 11, y: 11 }, result.components)).toBe(true);
  });

  it('порядок операндов не меняет геометрию; повтор детерминирован', () => {
    const base = rectPrimitive('base', 0, 0, 12, 12);
    const s1 = rectPrimitive('s1', 2, 2, 3, 3);
    const s2 = circlePrimitive('s2', 8, 8, 1);
    const s3 = rectPrimitive('s3', 2, 6, 3, 3);
    const forward = ok(booleanComponents('subtract', [base, s1, s2, s3]));
    const backward = ok(booleanComponents('subtract', [base, s3, s2, s1]));
    const repeated = ok(booleanComponents('subtract', [base, s1, s2, s3]));
    expectCsgClose(forward.area, 126 - Math.PI);
    expectCsgClose(backward.area, forward.area);
    expect(backward.components).toHaveLength(forward.components.length);
    expect(JSON.stringify(repeated.components)).toBe(
      JSON.stringify(forward.components),
    );
    expect(forward.operands.map((operand) => operand.index)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(forward.operands[0].primitive.id).toBe('base');
    // merge не зависит от порядка операндов (в т.ч. по геометрии петель).
    const a = rectPrimitive('a', 0, 0, 4, 4);
    const b = circlePrimitive('b', 8, 2, 2);
    const other = ellipsePrimitive('c', 16, 2, 2, 1);
    const abc = ok(booleanComponents('merge', [a, b, other]));
    const cba = ok(booleanComponents('merge', [other, b, a]));
    expectCsgClose(cba.area, abc.area);
    expect(JSON.stringify(cba.components)).toBe(JSON.stringify(abc.components));
  });
});

// ─── Инварианты ориентации/замкнутости ──────────────────────────────────────

describe('инварианты результата', () => {
  it('внешние петли — «интерьер слева», дырки — наоборот; всё замкнуто', () => {
    const base = rectPrimitive('base', 0, 0, 12, 12);
    const result = sub(
      [1, 2, 'AL'],
      144 - 9 - Math.PI,
      base,
      rectPrimitive('h1', 2, 2, 3, 3),
      circlePrimitive('h2', 7, 7, 1),
    );
    expect(result.components).toHaveLength(1);
    const [component] = result.components;
    expect(csgLoopClosed(component.outer.segments)).toBe(true);
    expect(curveLoopSignedArea(component.outer.segments)).toBeLessThan(0);
    expect(component.holes).toHaveLength(2);
    for (const hole of component.holes) {
      expect(csgLoopClosed(hole.segments)).toBe(true);
      expect(curveLoopSignedArea(hole.segments)).toBeGreaterThan(0);
    }
    // Самопересекающийся операнд: две петли-треугольника, обе замкнуты.
    const bow = expectCsgShape(
      booleanComponents('merge', [
        lPathPrimitive('bow', BOW),
        rectPrimitive('far', 10, 10, 2, 2),
      ]),
      [3, 0, 'L'],
      12,
    );
    for (const part of bow.components) {
      expect(csgLoopClosed(part.outer.segments)).toBe(true);
      expect(curveLoopSignedArea(part.outer.segments)).toBeLessThan(0);
    }
  });
});
