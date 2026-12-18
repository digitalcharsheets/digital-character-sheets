import { expect } from 'vitest';

import {
  catmullRomBeziers,
  countScenePoints,
  makePath,
  toCurveSegments,
  upgradeSceneV6,
  type CurveCubic,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  arc,
  circle,
  csgScene,
  ellipse,
  expectAreaNear,
  expectBooleanCase,
  expectBooleanFailure,
  expectFailureWrappers,
  expectStrictScene,
  label,
  oracleFoldArea,
  primitiveArea,
  primitivesArea,
  rect,
  requestFor,
  runBooleanOk,
  shapeId,
  summarizeRuns,
  timeBoolean,
  zigzagBudgetFillers,
  type CaseSpec,
  type CsgRequest,
  type FailureCase,
  type OkRun,
} from './csg-corpus';
import {
  arcTo,
  cubicTo,
  lineTo,
  pathContour,
  pathPrimitive,
  polylinePrimitive,
  type PathContourSpec,
  type ShapeOptions,
  type XY,
} from './csg-shapes';
import { mulberry32 } from './curve-corpus';
import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: CSG CUBIC CORPUS ───────────────────────────────────────────
 * Корпус C2 точного CSG для кубических `path`: фигуры из C-сегментов
 * (kappa-blob, S-полоса, дуга+кубика, Catmull-Rom), аналитические площади,
 * оракул S0, строгий C, лимиты, fuzz и замеры. Только тесты.
 *
 * Почему площадь blob/S-полосы считается здесь интегралом Грина по
 * контрольным точкам: это замкнутая формула для полиномиальной кубики,
 * независимая от S0 и маппинга. Для смешанных дуг и для всех пересечений
 * ожидание даёт S0-оракул `booleanCurved`; аналитика и оракул сверяются
 * друг с другом, чтобы ошибка не пряталась в одном контуре проверки.
 *
 * Почему строгий C проверяется подкусками de Casteljau: граница результата
 * обязана состоять из точных частей исходных кубик. Любая хорда, 32-угольник
 * или рефит контрольных точек не пройдёт проверку «каждый C результата —
 * подкусок C операнда»; площадь и `minCubes` ловят подмену кривой ломаной.
 *
 * Почему `runBooleanOk`/`expectBooleanCase` из C1 переиспользуются: общие
 * инварианты (strict v7, детерминизм, нетронутый остаток сцены, канонический
 * старт) от C не зависят; C2 добавляет к ним строгий C, оракул и `minCubes`.
 * C1-эвристика «много L при дугах» в C2-кейсах не срабатывает: фигуры и
 * fuzz-генератор подобраны так, чтобы результат с C не выглядел уплотнённой
 * кривой.
 */

// ─── Допуски и константы ────────────────────────────────────────────────────

/** Допуск «C результата — подкусок de Casteljau исходной кубики». */
export const CUBIC_SUBPIECE_TOL = 1e-4;

/**
 * Kappa-приближение четверти окружности: контрольные точки на расстоянии
 * 4/3·(√2−1) от вершины. Площадь такого «кубического круга» отличается от
 * πr² на ~0.028%: для r=2 это ~0.0035, поэтому πr² сверяется с допуском
 * `CIRCLE_APPROX_TOL`, а не с `AREA_TOL` строгого интеграла.
 */
export const KAPPA = (4 / 3) * (Math.SQRT2 - 1);

/** Допуск «кубический круг ≈ πr²» (заведомо больше ошибки kappa-приближения). */
export const CIRCLE_APPROX_TOL = 0.01;

/** Детерминированный seed и число C-кейсов fuzz (20–30 по постановке). */
export const CUBIC_FUZZ_SEED = 0x51cec2c0;
export const CUBIC_FUZZ_COUNT = 24;

/** Мягкий страж зависания на один C-сценарий замера, мс. */
export const CUBIC_PERF_SOFT_MS = 1500;

/** Допуск инвариантов fuzz «union ≥ max», «difference ≤ base». */
export const FUZZ_INVARIANT_TOL = 1e-5;

// ─── Фигуры из C-сегментов ──────────────────────────────────────────────────

/**
 * Замкнутый контур «blob» из четырёх C: kappa-эллипс с полуосями rx, ry.
 * Вершины (cx±rx, cy), (cx, cy±ry) имеют осевые касательные, поэтому blob
 * удобно ставить в касание с прямоугольником (сторона на вершине) и
 * окружностью (касание в вершине).
 */
export function blobContour(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): PathContourSpec {
  const kx = KAPPA * rx;
  const ky = KAPPA * ry;
  return pathContour(
    [cx + rx, cy],
    [
      cubicTo(cx, cy + ry, cx + rx, cy + ky, cx + kx, cy + ry),
      cubicTo(cx - rx, cy, cx - kx, cy + ry, cx - rx, cy + ky),
      cubicTo(cx, cy - ry, cx - rx, cy - ky, cx - kx, cy - ry),
      cubicTo(cx + rx, cy, cx + kx, cy - ry, cx + rx, cy - ky),
    ],
  );
}

/** Замкнутый C-blob с автогенерацией id. */
export function blob(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options?: ShapeOptions,
): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [blobContour(cx, cy, rx, ry)], options);
}

/** Кубический «круг» радиуса r: kappa-блоб с равными полуосями. */
export function cubicCircle(
  cx: number,
  cy: number,
  radius: number,
  options?: ShapeOptions,
): ScenePathPrimitive {
  return blob(cx, cy, radius, radius, options);
}

/**
 * Замкнутая S-полоса: верхняя граница — S-кубика из (6,5) в (12,5) с
 * перегибом, низ — прямая y=7. Площадь ∫(7 − y_S)dx = 42 − 30 = 12
 * (аналитика); интеграл Грина по контрольным точкам даёт ровно те же 12.
 */
export function sCurveContour(ox = 0, oy = 0): PathContourSpec {
  return pathContour(
    [6 + ox, 5 + oy],
    [
      cubicTo(12 + ox, 5 + oy, 8 + ox, 7.2 + oy, 10 + ox, 2.8 + oy),
      lineTo(12 + ox, 7 + oy),
      lineTo(6 + ox, 7 + oy),
      lineTo(6 + ox, 5 + oy),
    ],
  );
}

/** S-полоса с автогенерацией id; сдвиг (ox, oy) — для fuzz и замеров. */
export function sCurve(
  ox = 0,
  oy = 0,
  options?: ShapeOptions,
): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [sCurveContour(ox, oy)], options);
}

/**
 * Замкнутый `path` из A+C: левая полуокружность r=3 (A) и правый выступ
 * кубикой с контролем (14,10), (14,6). Площадь = 4.5π (полукруг) + 19.8
 * (площадь между кубикой и хордой x=8, точный интеграл Грина).
 */
export function aCContour(cx = 8, cy = 8): PathContourSpec {
  return pathContour(
    [cx, cy - 3],
    [
      arcTo(cx, cy + 3, 3, 3, { sweep: false }),
      cubicTo(cx, cy - 3, cx + 6, cy + 2, cx + 6, cy - 2),
    ],
  );
}

/** A+C-контур с автогенерацией id. */
export function aCPath(
  cx = 8,
  cy = 8,
  options?: ShapeOptions,
): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [aCContour(cx, cy)], options);
}

/** Опорные точки Catmull-Rom-контура v6-пути (замкнут, 6 точек). */
export const CR_ANCHORS: readonly ScenePoint[] = (
  [
    [8, 6],
    [11, 7],
    [11, 9],
    [8, 10],
    [5, 9],
    [5, 7],
  ] as const
).map(([x, y]) => ({ x, y }));

/** Прямоугольник, пересекающий правую часть Catmull-Rom-контура. */
export const CR_RECT = { x: 9, y: 5, w: 4, h: 6 } as const;

/** C-сегменты Catmull-Rom-контура (та же формула 1/6, что у `makePath`). */
function catmullRomSegments(): ScenePathSegment[] {
  return catmullRomBeziers(CR_ANCHORS, true).map(({ c1, c2, end }) => ({
    type: 'C',
    c1x: c1.x,
    c1y: c1.y,
    c2x: c2.x,
    c2y: c2.y,
    x: end.x,
    y: end.y,
  }));
}

/** Замкнутый `path` через `makePath` (Catmull-Rom 1/6, id случайный). */
export function catmullRomPath(): ScenePathPrimitive {
  return makePath(TEST_SCENE_GRID, [...CR_ANCHORS], {
    role: 'water',
    closed: true,
  });
}

// ─── Точная площадь интегралом Грина ────────────────────────────────────────

/** Вклад `x(t)y'(t) − y(t)x'(t)` кубики в удвоенную площадь (полиномы). */
function cubicGreenIntegral(p0: XY, p1: XY, p2: XY, p3: XY): number {
  const cx = [
    p0[0],
    3 * (p1[0] - p0[0]),
    3 * (p0[0] - 2 * p1[0] + p2[0]),
    -p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0],
  ];
  const cy = [
    p0[1],
    3 * (p1[1] - p0[1]),
    3 * (p0[1] - 2 * p1[1] + p2[1]),
    -p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1],
  ];
  const dx = [cx[1], 2 * cx[2], 3 * cx[3]];
  const dy = [cy[1], 2 * cy[2], 3 * cy[3]];
  let twice = 0;
  for (let i = 0; i < cx.length; i += 1) {
    for (let j = 0; j < dy.length; j += 1) {
      twice += (cx[i] * dy[j] - cy[i] * dx[j]) / (i + j + 1);
    }
  }
  return twice / 2;
}

/**
 * Площадь замкнутой петли из L/C точным интегралом Грина (1/2 ∮ x dy − y dx).
 * A-сегменты не поддержаны намеренно: для них ожидание берётся у S0-оракула
 * или из аналитики (полукруг/круг).
 */
export function loopAreaGreen(
  start: XY,
  segments: readonly ScenePathSegment[],
): number {
  let current: XY = start;
  let area = 0;
  for (const segment of segments) {
    if (segment.type === 'L') {
      const next: XY = [segment.x, segment.y];
      area += (current[0] * next[1] - next[0] * current[1]) / 2;
      current = next;
      continue;
    }
    if (segment.type === 'C') {
      const next: XY = [segment.x, segment.y];
      area += cubicGreenIntegral(
        current,
        [segment.c1x, segment.c1y],
        [segment.c2x, segment.c2y],
        next,
      );
      current = next;
      continue;
    }
    throw new Error('loopAreaGreen: A-сегменты считаются через S0-оракул');
  }
  return area;
}

/** Аналитические/гриновые площади фигур корпуса. */
export const BLOB_AREA = loopAreaGreen(
  [11, 8],
  blobContour(8, 8, 3, 2).segments,
);
/** Малый blob (1.5, 1) — ровно четверть площади большого. */
export const SMALL_BLOB_AREA = loopAreaGreen(
  [9.5, 8],
  blobContour(8, 8, 1.5, 1).segments,
);
/** Blob (2, 1.5) — половина площади большого; дырка/остров/третий операнд. */
export const HALF_BLOB_AREA = loopAreaGreen(
  [10, 8],
  blobContour(8, 8, 2, 1.5).segments,
);
/** S-полоса: аналитика 12, интеграл Грина по контрольным точкам. */
export const S_CURVE_AREA = loopAreaGreen([6, 5], sCurveContour().segments);
/** Catmull-Rom-контур (6 опорных точек): аналитика 21.15. */
export const CR_AREA = loopAreaGreen([8, 6], catmullRomSegments());
/** A+C-контур: 4.5π (полукруг) + 19.8 (выступ кубики над хордой). */
export const AC_AREA = 4.5 * Math.PI + 19.8;
/** Кубический круг r=2: точный интеграл Грина, ≈ 4π. */
export const CUBIC_CIRCLE_R2_AREA = loopAreaGreen(
  [10, 8],
  blobContour(8, 8, 2, 2).segments,
);

// ─── Строгий C: подкуски de Casteljau и отсутствие подмены ──────────────────

/** Точка кубики в параметре t. */
function cubicPoint(cubic: CurveCubic, t: number): { x: number; y: number } {
  const u = 1 - t;
  return {
    x:
      u * u * u * cubic.p0.x +
      3 * u * u * t * cubic.c1.x +
      3 * u * t * t * cubic.c2.x +
      t * t * t * cubic.p3.x,
    y:
      u * u * u * cubic.p0.y +
      3 * u * u * t * cubic.c1.y +
      3 * u * t * t * cubic.c2.y +
      t * t * t * cubic.p3.y,
  };
}

function cubicDerivative(
  cubic: CurveCubic,
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x:
      3 * u * u * (cubic.c1.x - cubic.p0.x) +
      6 * u * t * (cubic.c2.x - cubic.c1.x) +
      3 * t * t * (cubic.p3.x - cubic.c2.x),
    y:
      3 * u * u * (cubic.c1.y - cubic.p0.y) +
      6 * u * t * (cubic.c2.y - cubic.c1.y) +
      3 * t * t * (cubic.p3.y - cubic.c2.y),
  };
}

function cubicSecondDerivative(
  cubic: CurveCubic,
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  return {
    x:
      6 * u * (cubic.c2.x - 2 * cubic.c1.x + cubic.p0.x) +
      6 * t * (cubic.p3.x - 2 * cubic.c2.x + cubic.c1.x),
    y:
      6 * u * (cubic.c2.y - 2 * cubic.c1.y + cubic.p0.y) +
      6 * t * (cubic.p3.y - 2 * cubic.c2.y + cubic.c1.y),
  };
}

/** Параметр t ближайшей к точке точки кубики: сетка 64 + Ньютон. */
function parameterOnCubic(
  cubic: CurveCubic,
  target: { x: number; y: number },
): { t: number; distance: number } {
  let bestT = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  const steps = 64;
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const point = cubicPoint(cubic, t);
    const distance = Math.hypot(point.x - target.x, point.y - target.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestT = t;
    }
  }
  let t = bestT;
  for (let iteration = 0; iteration < 12; iteration += 1) {
    const point = cubicPoint(cubic, t);
    const first = cubicDerivative(cubic, t);
    const second = cubicSecondDerivative(cubic, t);
    const dx = point.x - target.x;
    const dy = point.y - target.y;
    const f = dx * first.x + dy * first.y;
    const fp =
      first.x * first.x + first.y * first.y + dx * second.x + dy * second.y;
    if (!(Math.abs(fp) > 1e-15)) break;
    const next = Math.min(1, Math.max(0, t - f / fp));
    if (Math.abs(next - t) < 1e-15) {
      t = next;
      break;
    }
    t = next;
  }
  const point = cubicPoint(cubic, t);
  return {
    t,
    distance: Math.hypot(point.x - target.x, point.y - target.y),
  };
}

/** Подкусок [a, b] кубики по de Casteljau — в тех же контрольных точках. */
function deCasteljauSubpiece(
  source: CurveCubic,
  a: number,
  b: number,
): {
  start: { x: number; y: number };
  c1: { x: number; y: number };
  c2: { x: number; y: number };
  end: { x: number; y: number };
} {
  const start = cubicPoint(source, a);
  const end = cubicPoint(source, b);
  const span = b - a;
  const da = cubicDerivative(source, a);
  const db = cubicDerivative(source, b);
  return {
    start,
    c1: { x: start.x + (span / 3) * da.x, y: start.y + (span / 3) * da.y },
    c2: { x: end.x - (span / 3) * db.x, y: end.y - (span / 3) * db.y },
    end,
  };
}

/**
 * Параметры, где точка лежит на кубике. Для замкнутой кубики (p0≈p3)
 * ближайшая точка может найтись на противоположном конце: у точки (8,8)
 * параметр 0 и 1 — одна и та же вершина, но подкуски до неё разные, поэтому
 * второй конец нужно проверить явно, иначе точный подкусок, оканчивающийся
 * в точке замыкания, ложно не признаётся.
 */
function parameterCandidatesOnCubic(
  cubic: CurveCubic,
  target: { x: number; y: number },
): Array<{ t: number; distance: number }> {
  const found = parameterOnCubic(cubic, target);
  const candidates = [found];
  const closed =
    Math.hypot(cubic.p0.x - cubic.p3.x, cubic.p0.y - cubic.p3.y) <=
    CUBIC_SUBPIECE_TOL;
  const alt = 1 - found.t;
  if (closed && Math.abs(alt - found.t) > 1e-9) {
    const point = cubicPoint(cubic, alt);
    candidates.push({
      t: alt,
      distance: Math.hypot(point.x - target.x, point.y - target.y),
    });
  }
  return candidates;
}

/**
 * Является ли `piece` точным подкуском `source` (или его разворота):
 * концы лежат на исходной кубике, а контрольные точки совпадают с
 * de Casteljau-разбиением на найденных параметрах. Хорда/рефит не пройдут:
 * у них контрольные точки уходят с исходной кривой.
 */
function isCubicSubpiece(
  source: CurveCubic,
  piece: CurveCubic,
  tol: number,
): boolean {
  const direct: CurveCubic = source;
  const reversed: CurveCubic = {
    kind: 'C',
    p0: source.p3,
    c1: source.c2,
    c2: source.c1,
    p3: source.p0,
  };
  for (const candidate of [direct, reversed]) {
    const starts = parameterCandidatesOnCubic(candidate, piece.p0);
    const ends = parameterCandidatesOnCubic(candidate, piece.p3);
    for (const a of starts) {
      for (const b of ends) {
        if (a.distance > tol || b.distance > tol || !(b.t > a.t + 1e-9)) {
          continue;
        }
        const expected = deCasteljauSubpiece(candidate, a.t, b.t);
        if (
          Math.hypot(expected.c1.x - piece.c1.x, expected.c1.y - piece.c1.y) <=
            tol &&
          Math.hypot(expected.c2.x - piece.c2.x, expected.c2.y - piece.c2.y) <=
            tol
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

/** C-сегменты результата (в `path` результата; `arc`/`ellipse` — не C). */
export function countCubicSegments(
  primitives: readonly ScenePrimitive[],
): number {
  let total = 0;
  for (const primitive of primitives) {
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      for (const segment of contour.segments) {
        if (segment.type === 'C') total += 1;
      }
    }
  }
  return total;
}

/** Сегменты всех `path` результата (для проверки границы лимита 256). */
export function countPathSegments(
  primitives: readonly ScenePrimitive[],
): number {
  let total = 0;
  for (const primitive of primitives) {
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      total += contour.segments.length;
    }
  }
  return total;
}

/**
 * Строгий C: каждый C результата — подкусок C одного из операндов.
 * Сверяются именно контрольные точки, а не только площадь: подмена кубики
 * ломаной с похожей площадью не пройдёт.
 */
export function expectCubicSubpieces(
  results: readonly ScenePrimitive[],
  sources: readonly ScenePrimitive[],
  tol = CUBIC_SUBPIECE_TOL,
): void {
  const sourceCubics = sources
    .flatMap((source) => toCurveSegments(source))
    .filter((segment): segment is CurveCubic => segment.kind === 'C');
  expect(
    sourceCubics.length,
    'у операндов нет C-сегментов для сверки подкусков',
  ).toBeGreaterThan(0);
  const resultCubics = results
    .flatMap((result) => toCurveSegments(result))
    .filter((segment): segment is CurveCubic => segment.kind === 'C');
  for (const piece of resultCubics) {
    const matched = sourceCubics.some((source) =>
      isCubicSubpiece(source, piece, tol),
    );
    expect(
      matched,
      `C результата (${piece.p0.x}, ${piece.p0.y}) → (${piece.p3.x}, ${piece.p3.y}) не подкусок de Casteljau операнда`,
    ).toBe(true);
  }
}

/**
 * Нет подмены C-кривой: polygon не 32-угольник (≥16 вершин), а `path` без
 * единого A/C не может быть длинной ломаной. Наличие C там, где граница —
 * кубика, отдельно требуют `minCubes`/`cubes` в спецификации кейса.
 */
export function expectNoCubicSubstitution(
  results: readonly SceneShapePrimitive[],
): void {
  for (const primitive of results) {
    if (primitive.kind === 'polygon') {
      const points =
        primitive.points.length +
        (primitive.holes ?? []).reduce((sum, hole) => sum + hole.length, 0);
      expect(
        points,
        'polygon не должен быть 32-угольной подменой C-кривой',
      ).toBeLessThan(16);
      continue;
    }
    if (primitive.kind !== 'path') continue;
    let cubes = 0;
    let lines = 0;
    let arcs = 0;
    for (const contour of primitive.contours) {
      for (const segment of contour.segments) {
        if (segment.type === 'C') cubes += 1;
        else if (segment.type === 'L') lines += 1;
        else arcs += 1;
      }
    }
    if (cubes === 0 && arcs === 0) {
      expect(
        lines,
        'path из одних L не должен быть уплощённой C-кривой',
      ).toBeLessThan(12);
    }
  }
}

// ─── Оракул, строгий кейс и таблицы корпуса ─────────────────────────────────

/** Операнды в порядке операции: база вычитания первой, остальные — по сцене. */
function orderedOperandsOf(
  scene: SceneRecord,
  request: CsgRequest,
): ScenePrimitive[] {
  const selected = new Set(request.ids);
  const operands = scene.primitives.filter((primitive) =>
    selected.has(primitive.id),
  );
  if (request.kind === 'merge') return operands;
  const baseId = request.baseId ?? operands[0]?.id;
  const base = operands.find((primitive) => primitive.id === baseId);
  return base
    ? [base, ...operands.filter((primitive) => primitive.id !== base.id)]
    : operands;
}

export interface CubicSpec extends CaseSpec {
  /** Минимум C-сегментов результата: граница-кубика обязана остаться C. */
  minCubes?: number;
  /** Сверить площадь результата с S0-оракулом `booleanCurved` (свёртка). */
  oracle?: boolean;
  oracleTol?: number;
}

/**
 * Кейс C2: общие инварианты C1 (strict v7, детерминизм, стиль/остаток сцены,
 * канонический старт, запрет подмены кривой) + строгий C (подкуски de
 * Casteljau, `minCubes`) + оракул S0.
 */
export function expectCubicCase(
  scene: SceneRecord,
  request: CsgRequest,
  spec: CubicSpec = {},
): OkRun {
  const { minCubes, oracle, oracleTol, ...caseSpec } = spec;
  const run = expectBooleanCase(scene, request, caseSpec);
  const cubes = countCubicSegments(run.results);
  if (minCubes !== undefined) {
    expect(
      cubes,
      `C-сегментов в результате ${cubes}, ожидалось не меньше ${minCubes}`,
    ).toBeGreaterThanOrEqual(minCubes);
  }
  expectNoCubicSubstitution(run.results);
  if (cubes > 0) expectCubicSubpieces(run.results, run.operands);
  if (oracle) {
    const fold = oracleFoldArea(
      request.kind,
      orderedOperandsOf(scene, request),
    );
    if (!fold.ok) {
      throw new Error(`S0-оракул не собрал регион: ${fold.reason}`);
    }
    expectAreaNear(
      primitivesArea(run.results),
      fold.area,
      'результат vs S0-оракул',
      oracleTol,
    );
  }
  return run;
}

export interface CubicCaseEntry {
  name: string;
  shapes: ScenePrimitive[];
  kind?: 'merge' | 'subtract';
  /** Явная база вычитания: индекс в `shapes` или `'last'`; иначе нижняя. */
  base?: number | 'last';
  spec: CubicSpec;
}

/** Прогон строки таблицы: сцена, запрос (с явной базой) и строгий C-кейс. */
export function runCubicEntry(entry: CubicCaseEntry): OkRun {
  const { shapes, kind = 'merge', base, spec } = entry;
  const baseId =
    base === undefined
      ? undefined
      : base === 'last'
        ? shapes[shapes.length - 1].id
        : shapes[base].id;
  return expectCubicCase(
    csgScene(shapes),
    requestFor(shapes, kind, baseId),
    spec,
  );
}

export interface CubicCaseGroup {
  title: string;
  cases: readonly CubicCaseEntry[];
}

// ─── Корпус: аналитические кейсы и оракул ───────────────────────────────────

const BLOB_RECT: readonly CubicCaseEntry[] = [
  {
    name: 'blob ∪ прямоугольник снаружи → polygon + path C, площадь сумма',
    shapes: [blob(8, 8, 3, 2), rect(13, 5, 4, 6)],
    spec: {
      area: BLOB_AREA + 24,
      kinds: ['polygon', 'path'],
      polygon: { points: 4, holes: 0 },
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'blob − прямоугольник снаружи → blob без изменений (4 C)',
    shapes: [blob(8, 8, 3, 2), rect(13, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − blob снаружи → polygon, кривая не задета',
    shapes: [rect(13, 5, 4, 6), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 24,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'blob внутри прямоугольника: union → polygon (C внутри)',
    shapes: [blob(8, 8, 3, 2), rect(4, 5, 8, 6)],
    spec: {
      area: 48,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'blob внутри прямоугольника: blob − rect → пусто',
    shapes: [blob(8, 8, 3, 2), rect(4, 5, 8, 6)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
  {
    name: 'прямоугольник − blob внутри → прямоугольник с C-дыркой',
    shapes: [rect(4, 5, 8, 6), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 48 - BLOB_AREA,
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 4,
      oracle: true,
    },
  },
  {
    name: 'blob ∪ прямоугольник по краю → path C+L, строгий C',
    shapes: [blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'blob − прямоугольник по краю → срез дугой C и хордой L',
    shapes: [blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      lines: 1,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − blob по краю → вырез C-дугой, строгий C',
    shapes: [rect(9, 5, 4, 6), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      lines: 5,
      oracle: true,
    },
  },
];

const BLOB_BLOB: readonly CubicCaseEntry[] = [
  {
    name: 'blob ∪ blob (перекрытие) → один path из C, подкуски обеих кубик',
    shapes: [blob(8, 8, 3, 2), blob(11, 8, 3, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 8,
      minCubes: 6,
      oracle: true,
    },
  },
  {
    name: 'blob − blob (перекрытие) → серп из C, подкуски обеих кубик',
    shapes: [blob(8, 8, 3, 2), blob(11, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 6,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'blob ∪ blob (касание в вершине) → две C-компоненты, без degenerate',
    shapes: [blob(8, 8, 3, 2), blob(14, 8, 3, 2)],
    spec: {
      area: 2 * BLOB_AREA,
      kinds: ['path', 'path'],
      pathContours: [1, 1],
      cubes: 8,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'blob − blob (касание) → база без изменений (4 C)',
    shapes: [blob(8, 8, 3, 2), blob(14, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'одинаковые blob: union → один path из 4 C',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'одинаковые blob: difference → пусто',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
  {
    name: 'малый blob внутри большого: union → большой blob (4 C)',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 1.5, 1)],
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'большой blob − малый blob → внешний C + C-дырка (8 C)',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 1.5, 1)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA - SMALL_BLOB_AREA,
      kinds: ['path'],
      pathContours: [2],
      cubes: 8,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'малый blob − большой blob → пусто',
    shapes: [blob(8, 8, 1.5, 1), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
];

const S_CURVE_RECT: readonly CubicCaseEntry[] = [
  {
    name: 'S-полоса внутри прямоугольника: union → polygon (12 + 20)',
    shapes: [sCurve(), rect(5, 4, 8, 4)],
    spec: {
      area: 32,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'S-полоса внутри прямоугольника: S − rect → пусто',
    shapes: [sCurve(), rect(5, 4, 8, 4)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
  {
    name: 'прямоугольник − S-полоса внутри → прямоугольник с S-дыркой (C+L)',
    shapes: [rect(5, 4, 8, 4), sCurve()],
    kind: 'subtract',
    spec: {
      area: 20,
      kinds: ['path'],
      pathContours: [2],
      cubes: 1,
      minCubes: 1,
      lines: 7,
      oracle: true,
    },
  },
  {
    name: 'S-полоса ∪ прямоугольник по краю → C-граница S сохраняется',
    shapes: [sCurve(), rect(9, 3, 4, 3)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      lines: 7,
      oracle: true,
    },
  },
  {
    name: 'S-полоса − прямоугольник по краю → C-дуга и L-рёбра',
    shapes: [sCurve(), rect(9, 3, 4, 3)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − S-полоса по краю → вырез C-дугой',
    shapes: [rect(9, 3, 4, 3), sCurve()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'S-полоса ∪ отдельный прямоугольник → path C + polygon',
    shapes: [sCurve(), rect(15, 1, 3, 2)],
    spec: {
      area: 18,
      kinds: ['path', 'polygon'],
      pathContours: [1],
      polygon: { points: 4, holes: 0 },
      cubes: 1,
      minCubes: 1,
      lines: 3,
      oracle: true,
    },
  },
  {
    name: 'S-полоса − отдельный прямоугольник → S без изменений (C+L)',
    shapes: [sCurve(), rect(15, 1, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 12,
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      lines: 3,
      oracle: true,
    },
  },
];

const BLOB_CURVES: readonly CubicCaseEntry[] = [
  {
    name: 'blob ∪ эллипс (перекрытие) → path C+A, подкуски и дуга операндов',
    shapes: [blob(8, 8, 3, 2), ellipse(10, 8, 2, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      arcs: 1,
      oracle: true,
    },
  },
  {
    name: 'blob − эллипс (перекрытие) → path C+A',
    shapes: [blob(8, 8, 3, 2), ellipse(10, 8, 2, 2)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      arcs: 1,
      oracle: true,
    },
  },
  {
    name: 'эллипс − blob (перекрытие) → серп C+A',
    shapes: [ellipse(10, 8, 2, 2), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      arcs: 1,
      oracle: true,
    },
  },
  {
    name: 'blob − эллипс внутри → C-внешний + A-дырка',
    shapes: [blob(8, 8, 3, 2), ellipse(8, 8, 1.5, 1)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA - 1.5 * Math.PI,
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      arcs: 2,
      oracle: true,
    },
  },
  {
    name: 'blob ∪ полудиск-дуга внутри (касание снизу) → blob без изменений',
    shapes: [blob(8, 8, 3, 2), arc(8, 8, 2, 2, 0, 180)],
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      arcs: 0,
      oracle: true,
    },
  },
  {
    name: 'blob − полудиск-дуга внутри (касание снизу) → C-внешний + A+L дырка',
    shapes: [blob(8, 8, 3, 2), arc(8, 8, 2, 2, 0, 180)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA - 2 * Math.PI,
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      arcs: 1,
      lines: 1,
      oracle: true,
    },
  },
  {
    name: 'полудиск-дуга − blob (дуга внутри) → пусто',
    shapes: [arc(8, 8, 2, 2, 0, 180), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
];

const AC_PATH: readonly CubicCaseEntry[] = [
  {
    name: 'A+C path ∪ круг внутри → C+A без изменений (площадь 4.5π+19.8)',
    shapes: [aCPath(), circle(8, 8, 2)],
    spec: {
      area: AC_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      arcs: 1,
      oracle: true,
    },
  },
  {
    name: 'A+C path − круг внутри → внешний C+A + A-дырка',
    shapes: [aCPath(), circle(8, 8, 2)],
    kind: 'subtract',
    spec: {
      area: AC_AREA - 4 * Math.PI,
      kinds: ['path'],
      pathContours: [2],
      cubes: 1,
      minCubes: 1,
      arcs: 3,
      oracle: true,
    },
  },
  {
    name: 'круг − A+C path (круг внутри) → пусто',
    shapes: [circle(8, 8, 2), aCPath()],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
  {
    name: 'A+C path ∪ прямоугольник по краю → C+A+L',
    shapes: [aCPath(), rect(10, 4, 4, 8)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      arcs: 1,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'A+C path − прямоугольник по краю → C+A+L',
    shapes: [aCPath(), rect(10, 4, 4, 8)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      arcs: 1,
      lines: 1,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − A+C path по краю → C-вырез и L-рёбра',
    shapes: [rect(10, 4, 4, 8), aCPath()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      arcs: 0,
      lines: 5,
      oracle: true,
    },
  },
];

const N3: readonly CubicCaseEntry[] = [
  {
    name: 'N=3: arc − blob − rect, база arc (нижняя) → C+A+L',
    shapes: [arc(8, 8, 2.5, 2.5, 0, 180), blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      arcs: 1,
      lines: 1,
      oracle: true,
    },
  },
  {
    name: 'N=3: arc − blob − rect, явная база rect → C+A+L',
    shapes: [arc(8, 8, 2.5, 2.5, 0, 180), blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
    kind: 'subtract',
    base: 'last',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      arcs: 1,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'N=3: arc − blob − rect, явная база blob → C+A+L',
    shapes: [arc(8, 8, 2.5, 2.5, 0, 180), blob(8, 8, 3, 2), rect(9, 5, 4, 6)],
    kind: 'subtract',
    base: 1,
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 3,
      minCubes: 3,
      arcs: 1,
      lines: 2,
      oracle: true,
    },
  },
  {
    name: 'N=3: blob ∪ blob ∪ blob (перекрытие) → один C-контур',
    shapes: [blob(8, 8, 3, 2), blob(11, 8, 3, 2), blob(9.5, 8, 3, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 12,
      minCubes: 6,
      oracle: true,
    },
  },
  {
    name: 'N=3: три отдельных blob → три C-компоненты (z-order по площади)',
    shapes: [blob(7, 8, 2, 1.5), blob(12, 8, 2, 1.5), blob(17, 8, 2, 1.5)],
    spec: {
      area: 3 * HALF_BLOB_AREA,
      kinds: ['path', 'path', 'path'],
      pathContours: [1, 1, 1],
      cubes: 12,
      minCubes: 12,
      oracle: true,
    },
  },
];

/** Прямоугольник [4,14]×[4,12] с C-дыркой blob(9,8, 2, 1.5) в одном path. */
function mixedHoleCPath(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    pathContour(
      [4, 4],
      [lineTo(14, 4), lineTo(14, 12), lineTo(4, 12), lineTo(4, 4)],
    ),
    blobContour(9, 8, 2, 1.5),
  ]);
}

/** Blob(8,8, 3,2) с квадратной L-дыркой [7,9]² в одном path (evenodd). */
function blobWithSquareHole(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    blobContour(8, 8, 3, 2),
    pathContour(
      [7, 7],
      [lineTo(9, 7), lineTo(9, 9), lineTo(7, 9), lineTo(7, 7)],
    ),
  ]);
}

/** A+C-контур с C-дыркой blob(8,8, 1.5,1) в одном path (evenodd). */
function aCWithHole(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [aCContour(8, 8), blobContour(8, 8, 1.5, 1)]);
}

/** Два непересекающихся C-blob в одном path (два контура, evenodd). */
function twoBlobsPath(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    blobContour(7, 8, 1.5, 1),
    blobContour(12, 8, 1.5, 1),
  ]);
}

/** Остров: внешний blob(4,3), C-дырка (2.5,1.8), C-остров (1,0.7). */
function islandPath(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    blobContour(8, 8, 4, 3),
    blobContour(8, 8, 2.5, 1.8),
    blobContour(8, 8, 1, 0.7),
  ]);
}

const MIXED_CONTOURS: readonly CubicCaseEntry[] = [
  {
    name: 'L-контур с C-дыркой ∪ прямоугольник → 2 контура, C и L вместе',
    shapes: [mixedHoleCPath(), rect(12, 5, 4, 6)],
    spec: {
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 8,
      oracle: true,
    },
  },
  {
    name: 'L-контур с C-дыркой − прямоугольник → 2 контура, C и L вместе',
    shapes: [mixedHoleCPath(), rect(12, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 8,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − L-контур с C-дыркой → polygon без кривой',
    shapes: [rect(12, 5, 4, 6), mixedHoleCPath()],
    kind: 'subtract',
    spec: {
      area: 12,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'A+C-контур с C-дыркой ∪ прямоугольник → 2 контура, C+A+L',
    shapes: [aCWithHole(), rect(10, 4, 4, 8)],
    spec: {
      kinds: ['path'],
      pathContours: [2],
      cubes: 6,
      minCubes: 6,
      arcs: 1,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'A+C-контур с C-дыркой − прямоугольник → 2 контура, C+A+L',
    shapes: [aCWithHole(), rect(10, 4, 4, 8)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [2],
      cubes: 6,
      minCubes: 6,
      arcs: 1,
      lines: 1,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − A+C-контур с C-дыркой → C-вырез и L-рёбра',
    shapes: [rect(10, 4, 4, 8), aCWithHole()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      arcs: 0,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник ∪ C-blob внутри → polygon (C внутри, не дырка)',
    shapes: [rect(4, 4, 10, 8), blob(8, 8, 2, 1.5)],
    spec: {
      area: 80,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − C-blob внутри → C-дырка в path (2 контура)',
    shapes: [rect(4, 4, 10, 8), blob(8, 8, 2, 1.5)],
    kind: 'subtract',
    spec: {
      area: 80 - HALF_BLOB_AREA,
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 4,
      oracle: true,
    },
  },
  {
    name: 'blob с L-дыркой ∪ прямоугольник → 2 контура, C+L',
    shapes: [blobWithSquareHole(), rect(9, 5, 4, 6)],
    spec: {
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 9,
      oracle: true,
    },
  },
  {
    name: 'blob с L-дыркой − прямоугольник → C-внешний и L-дырка',
    shapes: [blobWithSquareHole(), rect(9, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − blob с L-дыркой → C-вырез и L-рёбра',
    shapes: [rect(9, 5, 4, 6), blobWithSquareHole()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'два blob в одном path ∪ прямоугольник → 2 компоненты',
    shapes: [twoBlobsPath(), rect(9, 5, 2, 6)],
    spec: {
      kinds: ['path', 'path'],
      pathContours: [1, 1],
      cubes: 8,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'два blob в одном path − прямоугольник → 2 компоненты',
    shapes: [twoBlobsPath(), rect(9, 5, 2, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path', 'path'],
      pathContours: [1, 1],
      cubes: 8,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − два blob в одном path → вырез C-дугой',
    shapes: [rect(9, 5, 2, 6), twoBlobsPath()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      lines: 5,
      oracle: true,
    },
  },
  {
    name: 'остров в C-дырке ∪ прямоугольник → 2 примитива (кольцо + остров)',
    shapes: [islandPath(), rect(11, 5, 4, 6)],
    spec: {
      kinds: ['path', 'path'],
      pathContours: [2, 1],
      cubes: 12,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'остров в C-дырке − прямоугольник → 2 примитива, C сохраняется',
    shapes: [islandPath(), rect(11, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path', 'path'],
      pathContours: [2, 1],
      cubes: 12,
      minCubes: 8,
      oracle: true,
    },
  },
  {
    name: 'прямоугольник − остров в C-дырке → C-вырез и L-рёбра',
    shapes: [rect(11, 5, 4, 6), islandPath()],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 2,
      lines: 5,
      oracle: true,
    },
  },
];

const TOUCH_MATCH: readonly CubicCaseEntry[] = [
  {
    name: 'blob касается стороны rect сверху (вершина с горизонтальной касательной): union → 2 части',
    shapes: [blob(8, 8, 3, 2), rect(4, 2, 10, 4)],
    spec: {
      area: 40 + BLOB_AREA,
      kinds: ['polygon', 'path'],
      pathContours: [1],
      polygon: { points: 4, holes: 0 },
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'blob − rect касание сверху → blob без изменений',
    shapes: [blob(8, 8, 3, 2), rect(4, 2, 10, 4)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'rect − blob касание сверху → polygon без выреза',
    shapes: [rect(4, 2, 10, 4), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 40,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'blob касается окружности в вершине: union → ellipse + path C',
    shapes: [blob(8, 8, 3, 2), circle(8, 3, 3)],
    spec: {
      area: BLOB_AREA + 9 * Math.PI,
      kinds: ['ellipse', 'path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'blob − окружность (внешнее касание) → blob без изменений',
    shapes: [blob(8, 8, 3, 2), circle(8, 3, 3)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
  },
  {
    name: 'окружность − blob (внешнее касание) → ellipse без выреза',
    shapes: [circle(8, 3, 3), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 9 * Math.PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 3, rx: 3, ry: 3 }],
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'blob внутри rect с касанием трёх сторон: union → polygon',
    shapes: [blob(8, 8, 3, 2), rect(5, 6, 10, 4)],
    spec: {
      area: 40,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
  },
  {
    name: 'blob внутри rect с касанием трёх сторон: blob − rect → пусто',
    shapes: [blob(8, 8, 3, 2), rect(5, 6, 10, 4)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
  },
  {
    name: 'rect − blob с касанием трёх сторон → 3 C-компоненты (щели в точках касания)',
    shapes: [rect(5, 6, 10, 4), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      area: 40 - BLOB_AREA,
      kinds: ['path', 'path', 'path'],
      pathContours: [1, 1, 1],
      cubes: 4,
      minCubes: 4,
      lines: 7,
      oracle: true,
    },
  },
];

export const CUBIC_CORPUS_GROUPS: readonly CubicCaseGroup[] = [
  { title: 'CSG C2: кубика и прямоугольник', cases: BLOB_RECT },
  { title: 'CSG C2: кубика и кубика', cases: BLOB_BLOB },
  { title: 'CSG C2: S-кривая и прямоугольник', cases: S_CURVE_RECT },
  { title: 'CSG C2: кубика, эллипс и дуга', cases: BLOB_CURVES },
  { title: 'CSG C2: path с A+C', cases: AC_PATH },
  { title: 'CSG C2: N=3', cases: N3 },
  {
    title: 'CSG C2: смешанные контуры, дырки и острова',
    cases: MIXED_CONTOURS,
  },
  { title: 'CSG C2: касание и совпадение C', cases: TOUCH_MATCH },
];

// ─── v6-миграция и Catmull-Rom ──────────────────────────────────────────────

/** Сырая v6-сцена с замкнутым puth-ом (anchors) и rect; для `upgradeSceneV6`. */
export function v6CatmullRomScene(): SceneRecord {
  // В v6 фактуры не было: `texture` из фикстуры v9 в старый вход не тащим.
  const { texture: _texture, ...base } = makeTestScene();
  const raw = {
    ...base,
    v: 6,
    primitives: [
      {
        id: shapeId(),
        kind: 'path',
        role: 'water',
        opacity: 1,
        points: CR_ANCHORS.map(({ x, y }) => ({ x, y })),
        closed: true,
      },
      rect(CR_RECT.x, CR_RECT.y, CR_RECT.w, CR_RECT.h),
    ],
  };
  const migrated = upgradeSceneV6(raw);
  if (!migrated) throw new Error('upgradeSceneV6 не поднял v6-сцену с path');
  return migrated;
}

// ─── Лимиты и ошибки ────────────────────────────────────────────────────────

/** Бюджет 600: остаток 590 + blob + rect-полоса; результат 10 якорей влезает. */
export function cubicBudgetFitCase(): {
  scene: SceneRecord;
  request: CsgRequest;
} {
  const fillers = zigzagFillers(590);
  const shape = blob(8, 8, 3, 2);
  const strip = rect(7, 4, 2, 8);
  return {
    scene: csgScene([...fillers, shape, strip]),
    request: requestFor([shape, strip], 'merge'),
  };
}

/** Бюджет 600: остаток 592; результат 10 якорей не влезает в 8 → limit. */
export function cubicBudgetOverflowCase(): FailureCase {
  const fillers = zigzagFillers(592);
  const shape = blob(8, 8, 3, 2);
  const strip = rect(7, 4, 2, 8);
  return {
    name: 'бюджет 600: 592 точки остатка + blob ∪ rect (10 якорей)',
    scene: csgScene([...fillers, shape, strip]),
    request: requestFor([shape, strip], 'merge'),
    reason: 'limit',
    canBoolean: true,
  };
}

/** 300 примитивов: 298 меток + rect + path из 4 C-blob; результат = 5 частей. */
export function cubicPrimitivesLimitCase(): FailureCase {
  const labels = Array.from({ length: 298 }, (_, index) =>
    label(0.5 + (index % 46) * 0.5, 12 + Math.floor(index / 46) * 0.5, 'м'),
  );
  const base = rect(1, 1, 3, 2);
  const clip = pathPrimitive(shapeId(), [
    blobContour(7, 2, 0.5, 0.5),
    blobContour(9, 2, 0.5, 0.5),
    blobContour(7, 4, 0.5, 0.5),
    blobContour(9, 4, 0.5, 0.5),
  ]);
  return {
    name: '>300 примитивов: 298 меток + 5 частей результата',
    scene: csgScene([...labels, base, clip]),
    request: requestFor([base, clip], 'merge'),
    reason: 'limit',
    canBoolean: true,
  };
}

/** Число C-лепестков ромашки: 127 даёт 255 сегментов (в лимите), 128 — 257. */
export const CUBIC_PETALS_FIT = 127;
export const CUBIC_PETALS_LIMIT = 128;

/**
 * Ромашка из C-лепестков вокруг центра: вершины на r=2.5 (внутри круга r=3),
 * контрольные точки на r=3.7 (снаружи). Каждый лепесток пересекает границу
 * круга дважды; объединение с C-кругом чередует дуги круга и лепестков.
 * 127 лепестков дают 255 сегментов, 128 — 257 (>256) → `limit` без слияния:
 * соседние куски границы принадлежат разным исходным кубикам.
 */
export function cubicFlower(
  cx: number,
  cy: number,
  petals: number,
): ScenePathPrimitive {
  const step = (Math.PI * 2) / petals;
  const segments: ScenePathSegment[] = [];
  for (let index = 0; index < petals; index += 1) {
    const a0 = index * step;
    const a1 = (index + 1) * step;
    const end: XY = [cx + 2.5 * Math.cos(a1), cy + 2.5 * Math.sin(a1)];
    const c1: XY = [
      cx + 3.7 * Math.cos(a0 + 0.18 * step),
      cy + 3.7 * Math.sin(a0 + 0.18 * step),
    ];
    const c2: XY = [
      cx + 3.7 * Math.cos(a0 + 0.82 * step),
      cy + 3.7 * Math.sin(a0 + 0.82 * step),
    ];
    segments.push(cubicTo(end[0], end[1], c1[0], c1[1], c2[0], c2[1]));
  }
  return pathPrimitive(shapeId(), [pathContour([cx + 2.5, cy], segments)]);
}

/** 128 C-лепестков × C-круг → результат требует 257 сегментов → limit. */
export function cubicSegmentsLimitCase(): FailureCase {
  const base = cubicCircle(12, 8, 3);
  const clip = cubicFlower(12, 8, CUBIC_PETALS_LIMIT);
  return {
    name: 'path >256 сегментов: 128 C-лепестков × C-круг (нужно 257)',
    scene: csgScene([base, clip]),
    request: requestFor([base, clip], 'merge'),
    reason: 'limit',
    canBoolean: true,
  };
}

/** 127 C-лепестков × C-круг → 255 сегментов, впритык к лимиту 256. */
export function cubicPetalFitCase(): {
  scene: SceneRecord;
  request: CsgRequest;
} {
  const base = cubicCircle(12, 8, 3);
  const clip = cubicFlower(12, 8, CUBIC_PETALS_FIT);
  return {
    scene: csgScene([base, clip]),
    request: requestFor([base, clip], 'merge'),
  };
}

export interface CubicLimitCase {
  name: string;
  build: () => FailureCase;
  check: (failure: FailureCase) => void;
}

export const CUBIC_LIMIT_CASES: readonly CubicLimitCase[] = [
  {
    name: 'бюджет 600: 592 точки остатка + blob ∪ rect (10 якорей)',
    build: cubicBudgetOverflowCase,
    check: (failure) => {
      expect(countScenePoints(failure.scene.primitives)).toBe(600);
      expect(failure.scene.primitives).toHaveLength(12);
    },
  },
  {
    name: '>300 примитивов: 298 меток + rect + path из 4 C-blob',
    build: cubicPrimitivesLimitCase,
    check: (failure) => {
      expect(failure.scene.primitives).toHaveLength(300);
      // 4 (rect) + 4 контура по 4 якоря = 20 точек; C-контрольные не в бюджете.
      expect(countScenePoints(failure.scene.primitives)).toBe(20);
    },
  },
  {
    name: 'path >256 сегментов: 128 C-лепестков × C-круг (нужно 257)',
    build: cubicSegmentsLimitCase,
    check: (failure) => {
      expect(countScenePoints(failure.scene.primitives)).toBe(132);
      const segmentCounts = failure.scene.primitives
        .filter((primitive) => primitive.kind === 'path')
        .map((primitive) =>
          primitive.contours.reduce(
            (sum, contour) => sum + contour.segments.length,
            0,
          ),
        );
      expect(segmentCounts).toEqual([4, CUBIC_PETALS_LIMIT]);
      expect(
        failure.scene.primitives.filter((p) => p.kind === 'path'),
      ).toHaveLength(2);
    },
  },
];

/** Невалидные C-операнды: открытый C-path, открытая C-стена, метка. */
export function invalidCubicOperandCases(): FailureCase[] {
  const base = blob(8, 8, 3, 2);
  const openC = pathPrimitive(shapeId(), [
    pathContour(
      [6, 5],
      [cubicTo(12, 5, 8, 7, 10, 3), cubicTo(12, 4, 11, 7, 9, 7)],
      false,
    ),
  ]);
  const openWall = makePath(
    TEST_SCENE_GRID,
    [
      { x: 6, y: 5 },
      { x: 10, y: 6 },
      { x: 12, y: 4 },
    ],
    { role: 'wall', closed: false },
  );
  const mark = label(2, 2, 'Метка');
  return [
    {
      name: 'открытый C-path (заливка) — не область',
      scene: csgScene([base, openC]),
      request: requestFor([base, openC], 'merge'),
      reason: 'invalid_operands',
      canBoolean: false,
    },
    {
      name: 'открытый C-path как вычитаемое (subtract) — не область',
      scene: csgScene([base, openC]),
      request: requestFor([base, openC], 'subtract'),
      reason: 'invalid_operands',
      canBoolean: false,
    },
    {
      name: 'открытая C-стена (makePath) — не область',
      scene: csgScene([base, openWall]),
      request: requestFor([base, openWall], 'merge'),
      reason: 'invalid_operands',
      canBoolean: false,
    },
    {
      name: 'метка рядом с C-blob — не операнд',
      scene: csgScene([base, mark]),
      request: requestFor([base, mark], 'merge'),
      reason: 'invalid_operands',
      canBoolean: false,
    },
  ];
}

export function expectCubicFailure(
  failure: FailureCase,
  reason: FailureCase['reason'],
): void {
  expectStrictScene(failure.scene);
  expectBooleanFailure(failure.scene, failure.request, reason);
  expectFailureWrappers(failure);
}

// ─── Fuzz с C ───────────────────────────────────────────────────────────────

export interface CubicFuzzCase {
  id: string;
  kind: 'merge' | 'subtract';
  shapes: ScenePrimitive[];
  families: string[];
}

const FUZZ_FAMILIES = [
  'rect',
  'ellipse',
  'arc',
  'pathL',
  'cubicBlob',
  'cubicS',
] as const;

type FuzzFamily = (typeof FUZZ_FAMILIES)[number];

function pickInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickHalf(rng: () => number, min: number, max: number): number {
  return min + pickInt(rng, 0, Math.round((max - min) * 2)) / 2;
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/** Маленький off-grid L-четырёхугольник вокруг (cx, cy): заведомо path L. */
function offGridQuad(
  cx: number,
  cy: number,
  a: number,
  b: number,
): ScenePrimitive {
  return pathPrimitive(shapeId(), [
    pathContour(
      [cx - a, cy - b],
      [
        lineTo(cx + a + 0.25, cy - b),
        lineTo(cx + a, cy + b + 0.25),
        lineTo(cx - a - 0.25, cy + b),
        lineTo(cx - a, cy - b),
      ],
    ),
  ]);
}

/**
 * Детерминированные fuzz-кейсы с C: якорь — C-blob или S-полоса (первый
 * операнд, для subtract это база), остальные 1–2 фигуры — из rect/ellipse/
 * arc/L-path/C-blob/C-S и ставятся с перекрытием к якорю. Маленькие клипы не
 * могут накрыть якорь целиком, поэтому его C-граница всегда видна в
 * результате — `minCubes: 1` проверяется в каждом кейсе.
 */
export function generateCubicFuzzCases(
  count = CUBIC_FUZZ_COUNT,
): CubicFuzzCase[] {
  const rng = mulberry32(CUBIC_FUZZ_SEED);
  const cases: CubicFuzzCase[] = [];
  for (let index = 0; index < count; index += 1) {
    const kind = rng() < 0.5 ? 'merge' : 'subtract';
    const operandCount = rng() < 0.55 ? 2 : 3;
    const anchorIsBlob = rng() < 0.5;
    const shapes: ScenePrimitive[] = [];
    const families: string[] = [];
    let anchorX: number;
    let anchorY: number;
    if (anchorIsBlob) {
      anchorX = pickHalf(rng, 8, 14);
      anchorY = pickHalf(rng, 7, 9);
      shapes.push(blob(anchorX, anchorY, 3, 2));
      families.push('cubicBlob');
    } else {
      const ox = pickHalf(rng, 0, 4);
      const oy = pickHalf(rng, 0, 3);
      shapes.push(sCurve(ox, oy));
      families.push('cubicS');
      anchorX = 9 + ox;
      anchorY = 5.7 + oy;
    }
    for (let position = 1; position < operandCount; position += 1) {
      const family = FUZZ_FAMILIES[
        pickInt(rng, 0, FUZZ_FAMILIES.length - 1)
      ] as FuzzFamily;
      const dx = pickHalf(rng, -1.5, 1.5);
      const dy = pickHalf(rng, -1.5, 1.5);
      const bx = roundHalf(anchorX + dx);
      const by = roundHalf(anchorY + dy);
      let shape: ScenePrimitive;
      switch (family) {
        case 'rect': {
          const w = pickInt(rng, 2, 3);
          const h = pickInt(rng, 2, 3);
          shape = rect(bx - w / 2, by - h / 2, w, h);
          break;
        }
        case 'ellipse':
          shape = ellipse(
            bx,
            by,
            pickInt(rng, 3, 4) / 2,
            pickInt(rng, 2, 3) / 2,
          );
          break;
        case 'arc': {
          const radius = pickInt(rng, 3, 4) / 2;
          const start = pickInt(rng, 0, 3) * 90;
          shape = arc(
            bx,
            by,
            radius,
            radius,
            start,
            start + pickInt(rng, 4, 7) * 30,
          );
          break;
        }
        case 'pathL':
          shape = offGridQuad(
            bx + 0.25,
            by + 0.25,
            pickInt(rng, 2, 3) / 2,
            pickInt(rng, 2, 3) / 2,
          );
          break;
        case 'cubicBlob':
          shape = blob(bx, by, 2, 1.5);
          break;
        case 'cubicS': {
          const sox = roundHalf(bx - 9);
          const soy = roundHalf(by - 5.7);
          shape = sCurve(sox, soy);
          break;
        }
      }
      shapes.push(shape);
      families.push(family);
    }
    cases.push({
      id: `cubic-fuzz-${index + 1}`,
      kind,
      shapes,
      families,
    });
  }
  return cases;
}

export const CUBIC_FUZZ_CASES: readonly CubicFuzzCase[] =
  generateCubicFuzzCases();

/**
 * Инварианты fuzz-кейса: strict v7/детерминизм/строгий C (`minCubes: 1`,
 * подкуски de Casteljau), S0-оракул площади, union ≥ max, difference ≤ base.
 * Для subtract база — первый операнд (якорь), поэтому порядок `shapes`
 * совпадает с порядком оракула.
 */
export function expectCubicFuzzCase(kase: CubicFuzzCase): OkRun {
  const scene = csgScene(kase.shapes);
  expectStrictScene(scene);
  const request = requestFor(kase.shapes, kase.kind);
  const run = expectCubicCase(scene, request, { minCubes: 1, oracle: true });
  const area = primitivesArea(run.results);
  const operandAreas = kase.shapes.map((shape) => primitiveArea(shape));
  if (kase.kind === 'merge') {
    expect(
      area + FUZZ_INVARIANT_TOL,
      `${kase.id}: union меньше наибольшего операнда`,
    ).toBeGreaterThanOrEqual(Math.max(...operandAreas));
    expect(
      area,
      `${kase.id}: union больше суммы операндов`,
    ).toBeLessThanOrEqual(
      operandAreas.reduce((sum, value) => sum + value, 0) + FUZZ_INVARIANT_TOL,
    );
  } else {
    expect(area, `${kase.id}: difference больше базы`).toBeLessThanOrEqual(
      operandAreas[0] + FUZZ_INVARIANT_TOL,
    );
    expect(area).toBeGreaterThanOrEqual(-FUZZ_INVARIANT_TOL);
  }
  return run;
}

// ─── Замеры C: 2/5/10 фигур ─────────────────────────────────────────────────

export type CubicPerfFamily = 'blobChain' | 'blobRing' | 'sCurveChain';

export interface CubicPerfScenario {
  id: string;
  family: CubicPerfFamily;
  size: number;
  kind: 'merge' | 'subtract';
  shapes: ScenePrimitive[];
}

/** Цепочка C-blob + rect/ellipse вдоль оси X: связный результат с C и A. */
function chainShapes(count: number): ScenePrimitive[] {
  const shapes: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = 5.5 + index * 1.5;
    if (index % 3 === 0) shapes.push(blob(x, 8, 1.8, 1.4));
    else if (index % 3 === 1) shapes.push(rect(x - 1, 7, 2, 2));
    else shapes.push(ellipse(x, 8, 1.5, 1));
  }
  return shapes;
}

/** Кольцо C-blob, эллипсов и rect вокруг центра: плотные пересечения. */
function ringShapes(count: number): ScenePrimitive[] {
  const shapes: ScenePrimitive[] = [];
  const radius = count === 2 ? 0.9 : count === 5 ? 1.9 : 2.6;
  for (let index = 0; index < count; index += 1) {
    const angle = (Math.PI * 2 * index) / count;
    const cx = 12 + radius * Math.cos(angle);
    const cy = 8 + radius * 0.8 * Math.sin(angle);
    if (index % 2 === 0) {
      shapes.push(blob(cx, cy, count === 2 ? 2.5 : 2, 1.5));
    } else if (index % 4 === 1) {
      shapes.push(ellipse(roundHalf(cx), roundHalf(cy), 1.5, 1));
    } else {
      shapes.push(rect(roundHalf(cx) - 1, roundHalf(cy) - 1, 2, 2));
    }
  }
  return shapes;
}

/** S-полосы и эллипсы вдоль диагонали: C×A и C×C пересечения. */
function sCurveChainShapes(count: number): ScenePrimitive[] {
  const shapes: ScenePrimitive[] = [];
  let band = 0;
  let oval = 0;
  for (let index = 0; index < count; index += 1) {
    if (index % 2 === 0) {
      shapes.push(sCurve(band, band * 0.6));
      band += 1;
    } else {
      shapes.push(ellipse(9 + oval * 1.5, 5.5 + oval * 0.5, 1.5, 1));
      oval += 1;
    }
  }
  return shapes;
}

/** Сценарии замеров C: 2/5/10 фигур, три семейства, merge и subtract. */
export function cubicPerfScenarios(): CubicPerfScenario[] {
  const scenarios: CubicPerfScenario[] = [];
  for (const size of [2, 5, 10]) {
    const families: readonly [
      CubicPerfFamily,
      (n: number) => ScenePrimitive[],
    ][] = [
      ['blobChain', chainShapes],
      ['blobRing', ringShapes],
      ['sCurveChain', sCurveChainShapes],
    ];
    for (const [family, build] of families) {
      for (const kind of ['merge', 'subtract'] as const) {
        scenarios.push({
          id: `${family}-${size}-${kind}`,
          family,
          size,
          kind,
          shapes: build(size),
        });
      }
    }
  }
  return scenarios;
}

export interface CubicPerfRow {
  id: string;
  median: number;
  max: number;
}

/**
 * Замеры C-сценариев: вход strict v7, прогрев с проверкой strict C (подкуски
 * de Casteljau), затем `iterations` прогонов; медиана и максимум в мс.
 */
export function measureCubicScenarios(iterations = 3): CubicPerfRow[] {
  const rows: CubicPerfRow[] = [];
  for (const scenario of cubicPerfScenarios()) {
    const scene = csgScene(scenario.shapes);
    expectStrictScene(scene);
    const request = requestFor(scenario.shapes, scenario.kind);
    const warm = runBooleanOk(scene, request);
    expectCubicSubpieces(warm.results, warm.operands);
    const runs = timeBoolean(scene, request, iterations);
    const { median, max } = summarizeRuns(runs);
    rows.push({ id: scenario.id, median, max });
  }
  return rows;
}

/**
 * Сцена с 9 полилиниями по 64 точки и добором до `total` точек: остаток
 * бюджета 600, не участвующий в операции. Использует те же id/геометрию,
 * что C1-фикстуры бюджета, чтобы кейсы не разъезжались.
 */
function zigzagFillers(total: number): ScenePrimitive[] {
  const base = zigzagBudgetFillers().filter((_, index) => index < 9);
  const used = 9 * 64;
  const rest = total - used;
  if (rest <= 0) return base;
  const points: XY[] = [];
  for (let index = 0; index < rest; index += 1) {
    points.push([
      0.5 + (index % 16) * 0.5,
      13.5 + Math.floor(index / 16) * 0.5,
    ]);
  }
  return [
    ...base,
    polylinePrimitive(`sp_${String(3_200_000_000 + rest)}`, points),
  ];
}
