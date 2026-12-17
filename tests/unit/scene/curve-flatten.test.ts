import { describe, expect, it } from 'vitest';

import {
  arcSweep,
  CURVE_EPS,
  flattenContour,
  flattenLoop,
  flattenSegment,
  reverseSegment,
  segmentEnd,
  segmentLength,
  segmentParamAtLength,
  segmentPartialLength,
  segmentPointAt,
  segmentStart,
  type CurveCubic,
  type CurveSegment,
  type ScenePoint,
} from '@/lib/scene';

import {
  arc,
  CIRCLE,
  cubic,
  ELLIPSE,
  expectPoint,
  LINE,
  line,
  pt,
  REVERSED,
  S_CURVE,
  SQUARE,
  STRAIGHT_CUBIC,
} from '@tests/support/curve-split-flatten-shapes';

/**
 * ─── LANDMARK: CURVE FLATTEN ──────────────────────────────────────────────
 * Адаптивное уплотнение L/A/C по стрелке, кольца замкнутых контуров и
 * петель, длина участка и инверсия параметра по длине. Эталоны длин и
 * стрелки считаются независимой квадратурой Симпсона и независимым
 * расстоянием «кривая → ломаная» прямо в тесте, чтобы не сверять ядро с
 * самим собой.
 */

const dist = (a: ScenePoint, b: ScenePoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** Независимая квадратура Симпсона: эталон длин, не использующий ядро. */
function simpson(
  fn: (u: number) => number,
  from: number,
  to: number,
  panels = 2048,
): number {
  const step = (to - from) / panels;
  let sum = fn(from) + fn(to);
  for (let i = 1; i < panels; i += 1) {
    sum += (i % 2 === 0 ? 2 : 4) * fn(from + step * i);
  }
  return (sum * step) / 3;
}

const axis = (
  a: number,
  b: number,
  c: number,
  d: number,
  t: number,
): number => {
  const v = 1 - t;
  return 3 * v * v * (b - a) + 6 * v * t * (c - b) + 3 * t * t * (d - c);
};
const cubicSpeed = (c: CurveCubic, t: number): number =>
  Math.hypot(
    axis(c.p0.x, c.c1.x, c.c2.x, c.p3.x, t),
    axis(c.p0.y, c.c1.y, c.c2.y, c.p3.y, t),
  );

/**
 * Расстояние от точки до отрезка как оракул стрелки: проекция на единичный
 * вектор хорды и модуль векторного произведения. Формула намеренно не
 * повторяет квадратичную проекцию из `flatten.ts`, чтобы проверка оставалась
 * независимой и общий баг не мог «подтвердить» сам себя.
 */
function segmentDistance(p: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = p.x - a.x;
  const wy = p.y - a.y;
  const chord = Math.hypot(vx, vy);
  if (chord <= 1e-12) return Math.hypot(wx, wy);
  const along = (wx * vx + wy * vy) / chord;
  if (along <= 0) return Math.hypot(wx, wy);
  if (along >= chord) return Math.hypot(p.x - b.x, p.y - b.y);
  return Math.abs(vx * wy - vy * wx) / chord;
}

/** Максимальное отклонение кривой от ломаной: независимый замер стрелки. */
function maxDeviation(
  seg: CurveSegment,
  points: ScenePoint[],
  ring = false,
): number {
  let worst = 0;
  const samples = 300;
  const edges = ring ? points.length : points.length - 1;
  for (let i = 0; i <= samples; i += 1) {
    const p = segmentPointAt(seg, i / samples);
    let nearest = Infinity;
    for (let edge = 0; edge < edges; edge += 1) {
      const next = ring ? points[(edge + 1) % points.length] : points[edge + 1];
      nearest = Math.min(nearest, segmentDistance(p, points[edge], next));
    }
    worst = Math.max(worst, nearest);
  }
  return worst;
}

describe('flattenSegment', () => {
  it('L без уплотнения; A: стрелка не больше tolerance', () => {
    expect(flattenSegment(LINE)).toEqual([LINE.a, LINE.b]);
    const tolerance = 1e-3;
    for (const source of [CIRCLE, ELLIPSE, REVERSED]) {
      const points = flattenSegment(source, tolerance);
      expect(points.length).toBeGreaterThan(8);
      expectPoint(points[0], segmentStart(source));
      expectPoint(points[points.length - 1], segmentEnd(source));
      expect(maxDeviation(source, points)).toBeLessThanOrEqual(
        tolerance + 1e-9,
      );
    }
    const small = arc(1.5, -2, 2, 2, 0, 0.3, 0.45);
    expect(
      maxDeviation(small, flattenSegment(small, tolerance)),
    ).toBeLessThanOrEqual(tolerance + 1e-9);
  });

  it('C: адаптивность, петля и возврат не зацикливают уплотнение', () => {
    const fine = flattenSegment(S_CURVE, 1e-3);
    const coarse = flattenSegment(S_CURVE, 1e-2);
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(coarse.length).toBeGreaterThan(4);
    expectPoint(fine[0], S_CURVE.p0);
    expectPoint(fine[fine.length - 1], S_CURVE.p3);
    expect(maxDeviation(S_CURVE, fine)).toBeLessThanOrEqual(1e-3 + 1e-9);
    expect(maxDeviation(S_CURVE, coarse)).toBeLessThanOrEqual(1e-2 + 1e-9);
    // x(t) = 3t: точки уплотнения идут по параметру.
    for (let i = 1; i < fine.length; i += 1) {
      expect(fine[i].x).toBeGreaterThan(fine[i - 1].x);
    }
    const loop = cubic(0, 0, 4, 3, -4, 3, 0, 0);
    const loopPoints = flattenSegment(loop, 1e-3);
    expect(loopPoints.length).toBeGreaterThan(4);
    expect(loopPoints.length).toBeLessThan(8193);
    expect(maxDeviation(loop, loopPoints)).toBeLessThanOrEqual(1e-3 + 1e-9);
    // Возврат по прямой: хорда p0–p3 нулевая, но кривая уходит в обе стороны.
    const retracePoints = flattenSegment(cubic(0, 0, 3, 0, -3, 0, 0, 0), 1e-3);
    expect(retracePoints.length).toBeLessThan(8193);
    expect(
      retracePoints.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
    ).toBe(true);
    expect(Math.max(...retracePoints.map((p) => p.x))).toBeGreaterThan(0.5);
    expect(Math.min(...retracePoints.map((p) => p.x))).toBeLessThan(-0.5);
  });
});

describe('flattenContour и flattenLoop', () => {
  it('замкнутый — кольцо без повтора, открытый — [start…end]', () => {
    const ring = flattenContour({ closed: true, segments: SQUARE });
    expect(ring).toEqual([pt(0, 0), pt(2, 0), pt(2, 2), pt(0, 2)]);
    const open = flattenContour({
      closed: false,
      segments: SQUARE.slice(0, 3),
    });
    expect(open).toEqual([pt(0, 0), pt(2, 0), pt(2, 2), pt(0, 2)]);
    // Смешанный открытый контур: стык кубики и линии не дублируется.
    const mixed = flattenContour(
      {
        closed: false,
        segments: [cubic(0, 0, 1, 2, 2, 2, 3, 0), line(3, 0, 5, 0)],
      },
      1e-2,
    );
    expectPoint(mixed[0], pt(0, 0));
    expectPoint(mixed[mixed.length - 1], pt(5, 0));
    const join = mixed.findIndex((p) => Math.abs(p.x - 3) < 1e-9);
    expect(join).toBeGreaterThan(0);
    expect(mixed[join + 1]).toEqual(pt(5, 0));
  });

  it('круг из дуг, полный круг и flattenLoop', () => {
    const halves = [
      arc(1.5, -2, 2, 2, 0, 0, Math.PI),
      arc(1.5, -2, 2, 2, 0, Math.PI, Math.PI * 2),
    ];
    const ring = flattenContour({ closed: true, segments: halves }, 1e-3);
    expect(ring.length).toBeGreaterThan(20);
    expectPoint(ring[0], pt(CIRCLE.cx + CIRCLE.rx, CIRCLE.cy));
    expect(dist(ring[ring.length - 1], ring[0])).toBeGreaterThan(
      CURVE_EPS.point,
    );
    for (const p of ring) {
      expect(Math.hypot(p.x - CIRCLE.cx, p.y - CIRCLE.cy)).toBeCloseTo(
        CIRCLE.rx,
        6,
      );
    }
    const full = flattenContour({ closed: true, segments: [CIRCLE] }, 1e-3);
    expect(Math.abs(full.length - ring.length)).toBeLessThanOrEqual(2);
    expect(maxDeviation(CIRCLE, full, true)).toBeLessThanOrEqual(1e-3 + 1e-9);
    // Петля: то же кольцо, что замкнутый контур; первая точка не повторяется.
    const loop = flattenLoop({ segments: SQUARE });
    expect(loop).toEqual(flattenContour({ closed: true, segments: SQUARE }));
    const round = flattenLoop({ segments: [CIRCLE] }, 1e-2);
    expect(round.length).toBeGreaterThan(20);
    expect(dist(round[round.length - 1], round[0])).toBeGreaterThan(
      CURVE_EPS.point,
    );
  });
});

describe('длины и инверсия по длине', () => {
  it('L и круг: аналитические длина, доля и точка на длине', () => {
    expect(segmentLength(LINE)).toBeCloseTo(5, 12);
    expect(segmentPartialLength(LINE, 0.25)).toBeCloseTo(1.25, 12);
    expect(segmentPartialLength(LINE, 0)).toBe(0);
    expect(segmentPartialLength(LINE, -1)).toBe(0);
    expect(segmentPartialLength(LINE, 2)).toBeCloseTo(5, 12);
    expect(segmentLength(CIRCLE)).toBeCloseTo(4 * Math.PI, 12);
    expect(segmentLength(reverseSegment(CIRCLE))).toBeCloseTo(4 * Math.PI, 12);
    expect(segmentPartialLength(CIRCLE, 0.3)).toBeCloseTo(
      0.3 * 4 * Math.PI,
      12,
    );
    const total = segmentLength(CIRCLE);
    const quarter = segmentParamAtLength(CIRCLE, total * 0.25);
    expect(quarter).toBeCloseTo(0.25, 9);
    expectPoint(
      segmentPointAt(CIRCLE, quarter),
      pt(CIRCLE.cx, CIRCLE.cy + CIRCLE.rx),
    );
    expect(segmentParamAtLength(CIRCLE, -1)).toBe(0);
    expect(segmentParamAtLength(CIRCLE, total * 2)).toBe(1);
  });

  it('эллипс: длина и доля против независимой квадратуры', () => {
    const full = arc(-1, 2, 3, 1.2, 0.6, 0, Math.PI * 2);
    const speed = (theta: number): number =>
      Math.hypot(full.rx * Math.sin(theta), full.ry * Math.cos(theta));
    expect(segmentLength(full)).toBeCloseTo(
      simpson(speed, 0, Math.PI * 2, 4096),
      8,
    );
    const mid = 0.37;
    const thetaMid = ELLIPSE.start + arcSweep(ELLIPSE) * mid;
    const partial = simpson(
      (theta) =>
        Math.hypot(ELLIPSE.rx * Math.sin(theta), ELLIPSE.ry * Math.cos(theta)),
      Math.min(ELLIPSE.start, thetaMid),
      Math.max(ELLIPSE.start, thetaMid),
    );
    expect(segmentPartialLength(ELLIPSE, mid)).toBeCloseTo(partial, 7);
    // Обращённая дуга: длина та же, доля зеркальна.
    const backward = reverseSegment(ELLIPSE);
    const total = segmentLength(ELLIPSE);
    expect(segmentLength(backward)).toBeCloseTo(total, 9);
    for (const t of [0.2, 0.5, 0.8]) {
      expect(segmentPartialLength(backward, t)).toBeCloseTo(
        total - segmentPartialLength(ELLIPSE, 1 - t),
        8,
      );
    }
  });

  it('кубика: длина и части против независимой квадратуры', () => {
    expect(segmentLength(STRAIGHT_CUBIC)).toBeCloseTo(3, 9);
    expect(segmentPartialLength(STRAIGHT_CUBIC, 0.4)).toBeCloseTo(1.2, 8);
    const speed = (t: number): number => cubicSpeed(S_CURVE, t);
    expect(segmentLength(S_CURVE)).toBeCloseTo(simpson(speed, 0, 1, 4096), 8);
    expect(segmentPartialLength(S_CURVE, 0.4)).toBeCloseTo(
      simpson(speed, 0, 0.4),
      7,
    );
    expect(segmentPartialLength(S_CURVE, 0.2)).toBeLessThan(
      segmentPartialLength(S_CURVE, 0.5),
    );
    expect(segmentPartialLength(S_CURVE, 0.5)).toBeLessThan(
      segmentPartialLength(S_CURVE, 0.8),
    );
  });

  it('инверсия по длине: эллипс, кубика, обращённая дуга, зажим', () => {
    const total = segmentLength(ELLIPSE);
    let previous = -1;
    for (const fraction of [0.1, 0.3, 0.5, 0.75, 0.9]) {
      const target = total * fraction;
      const t = segmentParamAtLength(ELLIPSE, target);
      expect(t).toBeGreaterThan(previous);
      previous = t;
      expect(segmentPartialLength(ELLIPSE, t)).toBeCloseTo(target, 7);
      const theta = ELLIPSE.start + arcSweep(ELLIPSE) * t;
      const independent = simpson(
        (angle) =>
          Math.hypot(
            ELLIPSE.rx * Math.sin(angle),
            ELLIPSE.ry * Math.cos(angle),
          ),
        Math.min(ELLIPSE.start, theta),
        Math.max(ELLIPSE.start, theta),
      );
      expect(independent).toBeCloseTo(target, 6);
    }
    const cubicTotal = segmentLength(S_CURVE);
    const speed = (t: number): number => cubicSpeed(S_CURVE, t);
    previous = -1;
    for (const fraction of [0.2, 0.5, 0.8]) {
      const target = cubicTotal * fraction;
      const t = segmentParamAtLength(S_CURVE, target);
      expect(t).toBeGreaterThan(previous);
      previous = t;
      expect(segmentPartialLength(S_CURVE, t)).toBeCloseTo(target, 6);
      expect(simpson(speed, 0, t)).toBeCloseTo(target, 5);
    }
    expect(segmentParamAtLength(STRAIGHT_CUBIC, 1.5)).toBeCloseTo(0.5, 8);
    // Обращённая дуга: t_обращ = 1 − t_прям(total − d).
    const backward = reverseSegment(ELLIPSE);
    for (const fraction of [0.25, 0.6]) {
      const target = total * fraction;
      const tRev = segmentParamAtLength(backward, target);
      expect(tRev).toBeCloseTo(
        1 - segmentParamAtLength(ELLIPSE, total - target),
        6,
      );
      expect(segmentPartialLength(backward, tRev)).toBeCloseTo(target, 6);
    }
    expect(segmentParamAtLength(line(1, 1, 1, 1), 3)).toBe(0);
  });
});
