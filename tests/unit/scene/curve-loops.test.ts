import { describe, expect, it } from 'vitest';

import {
  arcsShareEllipse,
  assembleLoops,
  CURVE_EPS,
  curveComponentsArea,
  curveLoopSignedArea,
  nestLoops,
  pointInComponents,
  segmentEnd,
  segmentStart,
  type CurveComponent,
  type CurveLoop,
} from '@/lib/scene';

import {
  arc,
  circleLoop,
  cubic,
  holeCircleLoop,
  holeSquareLoop,
  line,
  p,
  squareLoop,
  TWO_PI,
  type Seg,
} from '@tests/support/curve-region-shapes';

function assembleOk(boundary: Seg[]): CurveLoop[] {
  const result = assembleLoops(boundary);
  expect(result.ok, result.ok ? '' : result.message).toBe(true);
  if (!result.ok) throw new Error(result.message ?? 'assembleLoops failed');
  return result.loops;
}

function assembleFailure(boundary: Seg[]): {
  reason: string;
  message?: string;
} {
  const result = assembleLoops(boundary);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('ожидался отказ assembleLoops');
  return result;
}

function nestOk(loops: CurveLoop[]): CurveComponent[] {
  const result = nestLoops(loops);
  if (!result.ok) throw new Error(result.message ?? 'nestLoops failed');
  return result.components;
}

function nestFailure(loops: CurveLoop[]): { reason: string; message?: string } {
  const result = nestLoops(loops);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('ожидался отказ nestLoops');
  return result;
}

/** Концы соседних сегментов петли (включая замыкание) сходятся в point-допуске. */
function expectClosed(loopValue: CurveLoop): void {
  const segments = loopValue.segments;
  for (let index = 0; index < segments.length; index += 1) {
    const end = segmentEnd(segments[index]);
    const start = segmentStart(segments[(index + 1) % segments.length]);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThanOrEqual(
      CURVE_EPS.point,
    );
  }
}

describe('assembleLoops: простые фигуры и слияние', () => {
  it('квадрат: одна петля, ориентация «интерьер слева» (отрицательная площадь)', () => {
    const loops = assembleOk(squareLoop(0, 0, 10));
    expect(loops).toHaveLength(1);
    expect(loops[0].segments).toHaveLength(4);
    expect(loops[0].segments.every((seg) => seg.kind === 'L')).toBe(true);
    expectClosed(loops[0]);
    // «Интерьер слева» в экранных координатах → отрицательная знаковая площадь.
    expect(curveLoopSignedArea(loops[0].segments)).toBeCloseTo(-100, 9);
  });

  it('L+L: коллинеарные в одном направлении сливаются, включая пару через замыкание', () => {
    // Первая сторона квадрата разбита на два коллинеарных куска.
    const splitSide = [
      line([0, 0], [0, 5]),
      line([0, 5], [0, 10]),
      line([0, 10], [10, 10]),
      line([10, 10], [10, 0]),
      line([10, 0], [0, 0]),
    ];
    const loops = assembleOk(splitSide);
    expect(loops).toHaveLength(1);
    expect(loops[0].segments).toHaveLength(4);
    expect(loops[0].segments[0]).toMatchObject({
      kind: 'L',
      a: { x: 0, y: 0 },
      b: { x: 0, y: 10 },
    });
    expect(curveLoopSignedArea(loops[0].segments)).toBeCloseTo(-100, 9);

    // Нижняя сторона разбита на два куска, стоящих в списке по краям кольца:
    // слияние обязано сработать через замыкание.
    const wrapSplit = [
      line([10, 0], [5, 0]),
      line([0, 0], [0, 10]),
      line([0, 10], [10, 10]),
      line([10, 10], [10, 0]),
      line([5, 0], [0, 0]),
    ];
    const wrapped = assembleOk(wrapSplit);
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0].segments).toHaveLength(4);
    expect(wrapped[0].segments[0]).toMatchObject({
      kind: 'L',
      a: { x: 10, y: 0 },
      b: { x: 0, y: 0 },
    });
    expect(curveLoopSignedArea(wrapped[0].segments)).toBeCloseTo(-100, 9);
  });

  it('круг из двух дуг: не сливается в полный оборот (cap на 2π)', () => {
    const loops = assembleOk(circleLoop(0, 0, 5));
    expect(loops).toHaveLength(1);
    expect(loops[0].segments).toHaveLength(2);
    expect(loops[0].segments.every((seg) => seg.kind === 'A')).toBe(true);
    for (const seg of loops[0].segments) {
      if (seg.kind !== 'A') throw new Error('ожидалась дуга');
      expect(Math.abs(seg.end - seg.start)).toBeLessThan(TWO_PI - 1e-9);
    }
    expectClosed(loops[0]);
    expect(curveLoopSignedArea(loops[0].segments)).toBeCloseTo(
      -25 * Math.PI,
      9,
    );
  });

  it('круг из четырёх дуг: сливаются в две, но не в одну', () => {
    const boundary: Seg[] = [
      arc(0, 0, 5, 5, 0, 0, -Math.PI / 2),
      arc(0, 0, 5, 5, 0, -Math.PI / 2, -Math.PI),
      arc(0, 0, 5, 5, 0, -Math.PI, -1.5 * Math.PI),
      arc(0, 0, 5, 5, 0, -1.5 * Math.PI, -2 * Math.PI),
    ];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(1);
    expect(loops[0].segments).toHaveLength(2);
    expect(loops[0].segments.every((seg) => seg.kind === 'A')).toBe(true);
    const sweeps = loops[0].segments.map((seg) =>
      seg.kind === 'A' ? Math.abs(seg.end - seg.start) : 0,
    );
    // Жадное слияние даёт 3π/2 + π/2: суммарно полный оборот, но не один 2π-сегмент.
    expect(sweeps.reduce((sum, sweep) => sum + sweep, 0)).toBeCloseTo(
      TWO_PI,
      9,
    );
    expect(Math.max(...sweeps)).toBeLessThan(TWO_PI - 1e-9);
    expect(Math.max(...sweeps)).toBeGreaterThan(Math.PI);
    expect(curveLoopSignedArea(loops[0].segments)).toBeCloseTo(
      -25 * Math.PI,
      9,
    );
  });

  it('A+A: один эллипс, свёртка ±2π и канонический кадр (поворот + π)', () => {
    const rotation = 0.7;
    // Вторая дуга — та же геометрия [0.4−π/2, 0.4−π], но в кадре rotation+π.
    const boundary: Seg[] = [
      arc(20, 30, 6, 2, rotation, 0.4, 0.4 - Math.PI / 2),
      arc(20, 30, 6, 2, rotation + Math.PI, 0.4 + Math.PI / 2, 0.4),
      arc(20, 30, 6, 2, rotation, 0.4 - Math.PI, 0.4 - 2 * Math.PI),
    ];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(1);
    expect(loops[0].segments).toHaveLength(2);
    const [first, second] = loops[0].segments;
    if (first.kind !== 'A' || second.kind !== 'A')
      throw new Error('ожидались дуги');
    expect(arcsShareEllipse(first, second)).toBe(true);
    expect(Math.abs(first.end - first.start)).toBeCloseTo(Math.PI, 9);
    expect(Math.abs(second.end - second.start)).toBeCloseTo(Math.PI, 9);
    expectClosed(loops[0]);
    expect(curveLoopSignedArea(loops[0].segments)).toBeCloseTo(
      -12 * Math.PI,
      9,
    );
  });

  it('C+C не сливаются: строгие кубики остаются как получены', () => {
    const boundary: Seg[] = [
      cubic([0, 0], [3, -6], [7, -6], [10, 0]),
      cubic([10, 0], [12, 4], [12, 8], [10, 10]),
      line([10, 10], [0, 10]),
      line([0, 10], [0, 0]),
    ];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(1);
    expect(loops[0].segments.map((seg) => seg.kind)).toEqual([
      'C',
      'C',
      'L',
      'L',
    ]);
    expectClosed(loops[0]);
    expect(Math.abs(curveLoopSignedArea(loops[0].segments))).toBeGreaterThan(
      50,
    );
  });

  it('пустая граница и нулевые сегменты → пустой список петель', () => {
    expect(assembleLoops([])).toEqual({ ok: true, loops: [] });
    expect(assembleLoops([line([1, 1], [1, 1])])).toEqual({
      ok: true,
      loops: [],
    });
  });
});

describe('assembleLoops: касания и восьмёрки', () => {
  it('две внешне касающиеся окружности: восьмёрка режется на две петли', () => {
    // Обе окружности имеют шов в точке касания T=(5,0): узел T общий.
    const boundary = [
      ...circleLoop(0, 0, 5, 0),
      ...circleLoop(10, 0, 5, Math.PI),
    ];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(2);
    for (const item of loops) {
      expect(item.segments).toHaveLength(2);
      expect(item.segments.every((seg) => seg.kind === 'A')).toBe(true);
      expectClosed(item);
      expect(curveLoopSignedArea(item.segments)).toBeCloseTo(-25 * Math.PI, 9);
    }
    const components = nestOk(loops);
    expect(components).toHaveLength(2);
    expect(components.every((component) => component.holes.length === 0)).toBe(
      true,
    );
    expect(curveComponentsArea(components)).toBeCloseTo(50 * Math.PI, 9);
    expect(pointInComponents(p(0, 0), components)).toBe(true);
    expect(pointInComponents(p(10, 0), components)).toBe(true);
    expect(pointInComponents(p(14, 0), components)).toBe(true);
    // Между окружностями, над точкой касания, — снаружи.
    expect(pointInComponents(p(5, 6), components)).toBe(false);
  });

  it('два квадрата в углу: две петли, узел касания разрешается по касательным', () => {
    const boundary = [...squareLoop(0, 0, 10), ...squareLoop(10, 10, 10)];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(2);
    expect(loops.map((item) => item.segments.length)).toEqual([4, 4]);
    for (const item of loops) {
      expectClosed(item);
      expect(curveLoopSignedArea(item.segments)).toBeCloseTo(-100, 9);
    }
    const components = nestOk(loops);
    expect(components).toHaveLength(2);
    expect(curveComponentsArea(components)).toBeCloseTo(200, 9);
    expect(pointInComponents(p(5, 5), components)).toBe(true);
    expect(pointInComponents(p(15, 15), components)).toBe(true);
    expect(pointInComponents(p(15, 5), components)).toBe(false);
    expect(pointInComponents(p(5, 15), components)).toBe(false);
  });

  it('дырка, касающаяся внешней петли изнутри: одна компонента, дырка на месте', () => {
    // Внешняя окружность R=10 и дырка R=5 касаются в T=(10,0) — общий узел.
    const boundary = [
      ...circleLoop(0, 0, 10, 0),
      ...holeCircleLoop(5, 0, 5, 0),
    ];
    const loops = assembleOk(boundary);
    expect(loops).toHaveLength(2);
    const components = nestOk(loops);
    expect(components).toHaveLength(1);
    expect(components[0].holes).toHaveLength(1);
    expect(curveLoopSignedArea(components[0].outer.segments)).toBeCloseTo(
      -100 * Math.PI,
      9,
    );
    expect(curveLoopSignedArea(components[0].holes[0].segments)).toBeCloseTo(
      25 * Math.PI,
      9,
    );
    expect(curveComponentsArea(components)).toBeCloseTo(75 * Math.PI, 9);
    expect(pointInComponents(p(0, 2), components)).toBe(true);
    expect(pointInComponents(p(0, -8), components)).toBe(true);
    expect(pointInComponents(p(5, 0), components)).toBe(false);
    expect(pointInComponents(p(9, 0), components)).toBe(false);
  });
});

describe('nestLoops: вложенность, дырки, острова', () => {
  it('дырка и остров внутри дырки: две компоненты, площади и ориентация', () => {
    const loops = assembleOk([
      ...squareLoop(0, 0, 20),
      ...holeSquareLoop(2, 2, 16),
      ...squareLoop(6, 6, 8),
    ]);
    expect(loops).toHaveLength(3);
    const components = nestOk(loops);
    expect(components).toHaveLength(2);
    const [outer, island] = components;
    expect(outer.holes).toHaveLength(1);
    expect(island.holes).toHaveLength(0);
    // Чётная глубина — внешняя петля (минус), нечётная — дырка (плюс).
    expect(curveLoopSignedArea(outer.outer.segments)).toBeLessThan(0);
    expect(curveLoopSignedArea(outer.holes[0].segments)).toBeGreaterThan(0);
    expect(curveLoopSignedArea(island.outer.segments)).toBeLessThan(0);
    expect(curveComponentsArea(components)).toBeCloseTo(400 - 256 + 64, 9);
    expect(pointInComponents(p(1, 1), components)).toBe(true);
    expect(pointInComponents(p(5, 5), components)).toBe(false); // дырка
    expect(pointInComponents(p(10, 10), components)).toBe(true); // остров
    expect(pointInComponents(p(21, 21), components)).toBe(false);
    expect(pointInComponents(p(15, 15), components)).toBe(false); // дырка
  });

  it('nestLoops нормализует ориентацию по глубине, даже если вход перевёрнут', () => {
    // Намеренно перевёрнутые петли: «внешняя» положительная, «дырка» отрицательная.
    const loops: CurveLoop[] = [
      { segments: holeSquareLoop(0, 0, 20) },
      { segments: squareLoop(5, 5, 10) },
    ];
    const components = nestOk(loops);
    expect(components).toHaveLength(1);
    expect(components[0].holes).toHaveLength(1);
    expect(curveLoopSignedArea(components[0].outer.segments)).toBeLessThan(0);
    expect(
      curveLoopSignedArea(components[0].holes[0].segments),
    ).toBeGreaterThan(0);
    expect(curveComponentsArea(components)).toBeCloseTo(400 - 100, 9);
    expect(pointInComponents(p(10, 10), components)).toBe(false);
    expect(pointInComponents(p(2, 2), components)).toBe(true);
  });

  it('пустой список → пустые компоненты', () => {
    expect(nestLoops([])).toEqual({ ok: true, components: [] });
  });
});

describe('ошибки сборки и вложенности', () => {
  it('open-loop: одиночный отрезок, незамкнутый квадрат, разрыв концов', () => {
    expect(assembleFailure([line([0, 0], [10, 0])]).reason).toBe('open-loop');
    const missingSide = [
      line([0, 0], [0, 10]),
      line([0, 10], [10, 10]),
      line([10, 10], [10, 0]),
    ];
    expect(assembleFailure(missingSide).reason).toBe('open-loop');
    // Разрыв 1e-3 больше CURVE_EPS.point: концы не сходятся в узел.
    const gap = [
      line([0, 0], [0, 10]),
      line([0, 10], [10, 10]),
      line([10, 10], [10, 0]),
      line([10, 0], [0, 1e-3]),
    ];
    expect(assembleFailure(gap).reason).toBe('open-loop');
  });
  it('open-loop: небиективный выбор продолжения (ребро выбрано дважды)', () => {
    // В узле T=(5,0) два входящих ребра (A1, A2) выбирают одно исходящее B1.
    const boundary = [
      line([0, 0], [5, 0]),
      line([5, 10], [5, 0]),
      line([5, 0], [5, 10]),
      line([5, 0], [6, 0]),
      line([6, 0], [5, 0]),
    ];
    expect(assembleFailure(boundary).reason).toBe('open-loop');
  });
  it('ambiguous: касание с одинаковыми касательной и кривизной', () => {
    // Входящий отрезок приходит в T=(0,0) сверху; две исходящие дуги одной
    // окружности радиуса 1 уходят из T вниз с одинаковой кривизной.
    const boundary: Seg[] = [
      line([0, -10], [0, 0]),
      arc(1, 0, 1, 1, 0, Math.PI, 0),
      arc(1, 0, 1, 1, 0, Math.PI, Math.PI / 2),
    ];
    expect(assembleFailure(boundary).reason).toBe('ambiguous');
  });

  it('nestLoops: пересекающиеся и совпадающие петли → ambiguous', () => {
    const crossing = assembleOk([
      ...squareLoop(0, 0, 10),
      ...squareLoop(5, 5, 10),
    ]);
    expect(nestFailure(crossing).reason).toBe('ambiguous');
    // Совпадающие петли: внутренние точки лежат внутри друг друга.
    const same = [
      { segments: squareLoop(0, 0, 10) },
      { segments: squareLoop(0, 0, 10) },
    ];
    expect(nestFailure(same).reason).toBe('ambiguous');
  });
  it('nestLoops: вырожденная петля без внутренней точки → numeric', () => {
    const degenerate: CurveLoop = {
      segments: [line([0, 0], [10, 0]), line([10, 0], [0, 0])],
    };
    expect(nestFailure([degenerate]).reason).toBe('numeric');
  });
});
