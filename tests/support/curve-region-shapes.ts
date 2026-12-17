import {
  segmentPointAt,
  type CurveContour,
  type CurveRegion,
  type CurveSegment,
  type ScenePoint,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CURVE REGION/LOOP TEST SHAPES ──────────────────────────────
 * Фигуры и замеры для тестов `curve-region.test.ts` и `curve-loops.test.ts`:
 * мировые сегменты L/A/C, петли с ориентацией «интерьер слева» (дырки —
 * с положительной площадью), независимая численная площадь и направления
 * луча для прицельных проверок ray casting. Только для тестов.
 */

export const TWO_PI = Math.PI * 2;
export type P = readonly [number, number];
export type Seg = CurveSegment;

export const p = (x: number, y: number): ScenePoint => ({ x, y });

export function line(a: P, b: P): Seg {
  return {
    kind: 'L',
    a: p(a[0], a[1]),
    b: p(b[0], b[1]),
  };
}

export function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  start: number,
  end: number,
): Seg {
  return { kind: 'A', cx, cy, rx, ry, rotation, start, end };
}

export function cubic(p0: P, c1: P, c2: P, p3: P): Seg {
  return {
    kind: 'C',
    p0: p(p0[0], p0[1]),
    c1: p(c1[0], c1[1]),
    c2: p(c2[0], c2[1]),
    p3: p(p3[0], p3[1]),
  };
}

/** Замкнутая ломаная по вершинам; порядок вершин задаёт ориентацию петли. */
export function loop(points: readonly P[]): Seg[] {
  return points.map((point, index) =>
    line(point, points[(index + 1) % points.length]),
  );
}

export function closed(segments: Seg[]): CurveContour {
  return { closed: true, segments };
}

export function regionOf(...contours: CurveContour[]): CurveRegion {
  return { contours };
}

/** Квадрат «интерьер слева»: отрицательная знаковая площадь. */
export function squareLoop(x: number, y: number, size: number): Seg[] {
  return loop([
    [x, y],
    [x, y + size],
    [x + size, y + size],
    [x + size, y],
  ]);
}

/** Квадрат-дырка: обход с положительной площадью («интерьер слева» у дырки). */
export function holeSquareLoop(x: number, y: number, size: number): Seg[] {
  return loop([
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ]);
}

/** Круг «интерьер слева»: дуги с отрицательным sweep, шов в угле `seam`. */
export function circleLoop(cx: number, cy: number, r: number, seam = 0): Seg[] {
  return [
    arc(cx, cy, r, r, 0, seam, seam - Math.PI),
    arc(cx, cy, r, r, 0, seam - Math.PI, seam - TWO_PI),
  ];
}

/** Круг-дырка (положительная площадь): дуги с положительным sweep. */
export function holeCircleLoop(
  cx: number,
  cy: number,
  r: number,
  seam = 0,
): Seg[] {
  return [
    arc(cx, cy, r, r, 0, seam, seam + Math.PI),
    arc(cx, cy, r, r, 0, seam + Math.PI, seam + TWO_PI),
  ];
}

/** Эллипс «интерьер слева»: дуги с отрицательным sweep, шов в угле `seam`. */
export function ellipseLoop(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  seam = 0,
): Seg[] {
  return [
    arc(cx, cy, rx, ry, rotation, seam, seam - Math.PI),
    arc(cx, cy, rx, ry, rotation, seam - Math.PI, seam - TWO_PI),
  ];
}

/**
 * Независимая численная площадь: выборка точек на сегментах + шнуровка.
 * Формула Грина тут не используется — это оракул для аналитической площади.
 */
export function sampledLoopArea(segments: Seg[]): number {
  const points: ScenePoint[] = [];
  for (const seg of segments) {
    const steps = seg.kind === 'L' ? 1 : 1024;
    for (let index = 0; index < steps; index += 1) {
      points.push(segmentPointAt(seg, index / steps));
    }
  }
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Направления луча дублируют константы region.ts, чтобы прицельно поставить
 * вершину или касание ровно на луч и действительно проверить retry. Если
 * направления в ядре изменятся, тесты останутся верными — просто перестанут
 * попадать в вершину.
 */
export function rayDirection(index: number): ScenePoint {
  const angle = 0.123456789 + index * 2.399963229728653;
  return p(Math.cos(angle), Math.sin(angle));
}
