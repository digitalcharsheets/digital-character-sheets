import { describe, expect, it } from 'vitest';

import {
  arcLength,
  arcParamOfAngle,
  arcPointAtAngle,
  arcsShareEllipse,
  arcSweep,
  canonicalizeArc,
  reverseSegment,
  segmentBounds,
  segmentEnd,
  segmentLength,
  segmentPointAt,
  segmentStart,
  segmentTangentAt,
  segmentUnitTangent,
  translateSegment,
  type CurveArc,
  type CurveCubic,
  type CurveLine,
  type CurveSegment,
} from '@/lib/scene';

/**
 * Базовые операции сегментов L/A/C: точки, касательные, длины, границы,
 * обращение, перенос и канонизация эллипсов. Это фундамент, на котором стоят
 * пересечения, разбиение и сборка петель; тесты ловят ошибки в знаках углов
 * и поворотах осей до того, как они всплывут в булевых.
 */

function close(actual: number, expected: number, tolerance = 1e-9): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function distance(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

const line = (ax: number, ay: number, bx: number, by: number): CurveLine => ({
  kind: 'L',
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
});

const arc = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  start: number,
  end: number,
): CurveArc => ({ kind: 'A', cx, cy, rx, ry, rotation, start, end });

const cubic = (
  p0: [number, number],
  c1: [number, number],
  c2: [number, number],
  p3: [number, number],
): CurveCubic => ({
  kind: 'C',
  p0: { x: p0[0], y: p0[1] },
  c1: { x: c1[0], y: c1[1] },
  c2: { x: c2[0], y: c2[1] },
  p3: { x: p3[0], y: p3[1] },
});

describe('линия: точки, касательная, длина, границы', () => {
  const segment = line(1, 2, 4, 6);

  it('интерполяция и концы', () => {
    expect(segmentStart(segment)).toEqual({ x: 1, y: 2 });
    expect(segmentEnd(segment)).toEqual({ x: 4, y: 6 });
    expect(segmentPointAt(segment, 0.25)).toEqual({ x: 1.75, y: 3 });
    close(segmentLength(segment), 5);
    expect(segmentTangentAt(segment, 0.5)).toEqual({ x: 3, y: 4 });
    expect(segmentUnitTangent(segment, 0.5)).toEqual({ x: 0.6, y: 0.8 });
  });

  it('границы, обращение и перенос', () => {
    expect(segmentBounds(segment)).toEqual({
      minX: 1,
      minY: 2,
      maxX: 4,
      maxY: 6,
    });
    const reversed = reverseSegment(segment) as CurveLine;
    expect(reversed.a).toEqual({ x: 4, y: 6 });
    expect(reversed.b).toEqual({ x: 1, y: 2 });
    expect(segmentPointAt(reversed, 0.25)).toEqual(
      segmentPointAt(segment, 0.75),
    );
    const moved = translateSegment(segment, -1, 3) as CurveLine;
    expect(moved.a).toEqual({ x: 0, y: 5 });
    expect(moved.b).toEqual({ x: 3, y: 9 });
  });
});

describe('дуга: параметризация, длина, границы', () => {
  it('круг 0…π/2: точки, длина и sweep', () => {
    const quarter = arc(0, 0, 2, 2, 0, 0, Math.PI / 2);
    expect(arcSweep(quarter)).toBeCloseTo(Math.PI / 2, 12);
    close(arcLength(quarter), Math.PI, 1e-10);
    close(segmentLength(quarter), Math.PI, 1e-10);
    const mid = segmentPointAt(quarter, 0.5);
    close(distance(mid, { x: 0, y: 0 }), 2);
    close(mid.x, Math.SQRT2, 1e-12);
    close(mid.y, Math.SQRT2, 1e-12);
    // y вниз: положительный угол — по часовой стрелке, θ=π/2 — низ круга.
    expect(arcPointAtAngle(quarter, Math.PI / 2).y).toBeCloseTo(2, 12);
  });

  it('поворот осей и эллипс: длина против независимой квадратуры', () => {
    const rotated = arc(3, -1, 4, 2, 0.7, 0.2, 2.4);
    // Независимая квадратура: скорость эллипса не зависит от поворота осей.
    let total = 0;
    const steps = 8192;
    for (let index = 0; index < steps; index += 1) {
      const theta = 0.2 + ((index + 0.5) / steps) * (2.4 - 0.2);
      total += Math.hypot(4 * Math.sin(theta), 2 * Math.cos(theta));
    }
    close(arcLength(rotated), (total / steps) * (2.4 - 0.2), 1e-5);
    const start = segmentStart(rotated);
    const end = segmentEnd(rotated);
    const localX =
      Math.cos(rotated.rotation) * rotated.rx * Math.cos(2.4) -
      Math.sin(rotated.rotation) * rotated.ry * Math.sin(2.4);
    close(end.x, 3 + localX, 1e-12);
    expect(distance(start, { x: 3, y: -1 })).toBeLessThan(4.01);
  });

  it('параметр по углу: прямой, обращённый и полный оборот', () => {
    const forward = arc(0, 0, 1, 1, 0, 0, Math.PI);
    expect(arcParamOfAngle(forward, 0)).toBe(0);
    expect(arcParamOfAngle(forward, Math.PI)).toBe(1);
    expect(arcParamOfAngle(forward, Math.PI / 2)).toBeCloseTo(0.5, 12);
    expect(arcParamOfAngle(forward, -0.2)).toBeNull();
    const reversed = reverseSegment(forward) as CurveArc;
    expect(arcSweep(reversed)).toBeCloseTo(-Math.PI, 12);
    expect(arcParamOfAngle(reversed, Math.PI)).toBe(0);
    expect(arcParamOfAngle(reversed, Math.PI / 2)).toBeCloseTo(0.5, 12);
    expect(arcParamOfAngle(reversed, 0)).toBe(1);
    const full = arc(0, 0, 3, 3, 0, 0, Math.PI * 2);
    close(arcLength(full), 6 * Math.PI, 1e-9);
    expect(arcParamOfAngle(full, Math.PI / 2)).toBeCloseTo(0.25, 12);
    expect(arcParamOfAngle(full, Math.PI * 2 + 0.1)).toBeCloseTo(
      0.1 / (Math.PI * 2),
      9,
    );
  });

  it('границы полукруга и повёрнутой дуги точны', () => {
    const semi = arc(0, 0, 5, 5, 0, 0, Math.PI);
    // y вниз: полукруг [0, π] уходит вниз до y=5.
    expect(segmentBounds(semi)).toEqual({
      minX: -5,
      minY: 0,
      maxX: 5,
      maxY: 5,
    });
    const tilted = arc(2, 1, 3, 1, Math.PI / 2, 0, Math.PI / 2);
    // Оси повёрнуты на 90°: x = 2 − sinθ, y = 1 + 3cosθ; концы (2,4) и (1,1).
    const bounds = segmentBounds(tilted);
    expect(bounds.minX).toBeCloseTo(1, 10);
    expect(bounds.maxX).toBeCloseTo(2, 10);
    expect(bounds.minY).toBeCloseTo(1, 10);
    expect(bounds.maxY).toBeCloseTo(4, 10);
  });

  it('обращение дуги и перенос сохраняют форму', () => {
    const original = arc(1, 2, 3, 1.5, 0.4, 0.3, 2.1);
    const reversed = reverseSegment(original) as CurveArc;
    for (const t of [0, 0.2, 0.5, 0.8, 1]) {
      close(
        distance(segmentPointAt(original, t), segmentPointAt(reversed, 1 - t)),
        0,
        1e-12,
      );
    }
    const moved = translateSegment(original, 4, -3) as CurveArc;
    close(moved.cx, 5);
    close(moved.cy, -1);
    close(
      distance(segmentPointAt(moved, 0.3), segmentPointAt(original, 0.3)),
      Math.hypot(4, 3),
      1e-12,
    );
  });
});

describe('кубика: de Casteljau-точки, длина, границы, касательные', () => {
  const S = cubic([0, 0], [1, -2], [3, 2], [4, 0]);

  it('концы, середина и производная', () => {
    expect(segmentStart(S)).toEqual({ x: 0, y: 0 });
    expect(segmentEnd(S)).toEqual({ x: 4, y: 0 });
    const mid = segmentPointAt(S, 0.5);
    close(mid.x, 2, 1e-12);
    close(mid.y, 0, 1e-12);
    expect(segmentTangentAt(S, 0)).toEqual({ x: 3, y: -6 });
    expect(segmentTangentAt(S, 1)).toEqual({ x: 3, y: -6 });
    const unit = segmentUnitTangent(S, 0.5);
    close(Math.hypot(unit.x, unit.y), 1, 1e-12);
  });

  it('длина согласуется с независимой квадратурой', () => {
    let sum = 0;
    const steps = 4096;
    for (let index = 0; index < steps; index += 1) {
      const t = (index + 0.5) / steps;
      const dx = 3 * (1 - t) ** 2 * 1 + 6 * (1 - t) * t * 2 + 3 * t * t * 1;
      const dy = 3 * (1 - t) ** 2 * -2 + 6 * (1 - t) * t * 4 + 3 * t * t * -2;
      sum += Math.hypot(dx, dy);
    }
    close(segmentLength(S), sum / steps, 2e-5);
  });

  it('границы по экстремумам не шире сэмплов', () => {
    const bounds = segmentBounds(S);
    for (let step = 0; step <= 200; step += 1) {
      const point = segmentPointAt(S, step / 200);
      expect(point.x).toBeGreaterThanOrEqual(bounds.minX - 1e-12);
      expect(point.x).toBeLessThanOrEqual(bounds.maxX + 1e-12);
      expect(point.y).toBeGreaterThanOrEqual(bounds.minY - 1e-12);
      expect(point.y).toBeLessThanOrEqual(bounds.maxY + 1e-12);
    }
    close(bounds.maxX, 4, 1e-12);
    close(bounds.minX, 0, 1e-12);
    // Экстремум y у S-кривой — внутри (0,1), а не на концах.
    expect(bounds.minY).toBeLessThan(-0.5);
    expect(bounds.maxY).toBeGreaterThan(0.5);
  });

  it('обращение и вырожденная касательная', () => {
    const reversed = reverseSegment(S) as CurveCubic;
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      close(
        distance(segmentPointAt(S, t), segmentPointAt(reversed, 1 - t)),
        0,
        1e-12,
      );
    }
    // Первый контрольный пункт совпал с началом: производная в t=0 нулевая,
    // юнит-касательная обязана взять направление по конечной разности/хорде.
    const cusp = cubic([0, 0], [0, 0], [2, 2], [4, 4]);
    const tangent = segmentUnitTangent(cusp, 0);
    close(Math.hypot(tangent.x, tangent.y), 1, 1e-12);
    expect(tangent.x).toBeGreaterThan(0.5);
    expect(tangent.y).toBeGreaterThan(0.5);
  });
});

describe('канонизация эллипса дуги', () => {
  const base = arc(2, 3, 4, 2, 0.3, 0.2, 1.4);

  it('поворот на π и перестановка осей дают тот же эллипс', () => {
    const shifted = {
      ...base,
      rotation: base.rotation + Math.PI,
      start: base.start - Math.PI,
      end: base.end - Math.PI,
    };
    const swapped = {
      ...base,
      rx: base.ry,
      ry: base.rx,
      rotation: base.rotation + Math.PI / 2,
      start: base.start - Math.PI / 2,
      end: base.end - Math.PI / 2,
    };
    expect(arcsShareEllipse(base, shifted)).toBe(true);
    expect(arcsShareEllipse(base, swapped)).toBe(true);
    // Совпадающие геометрические точки после канонизации.
    for (const t of [0, 0.5, 1]) {
      close(
        distance(segmentPointAt(base, t), segmentPointAt(shifted, t)),
        0,
        1e-10,
      );
      close(
        distance(segmentPointAt(base, t), segmentPointAt(swapped, t)),
        0,
        1e-10,
      );
    }
    const canonical = canonicalizeArc(base);
    expect(canonical.rotation).toBeGreaterThanOrEqual(0);
    expect(canonical.rotation).toBeLessThan(Math.PI / 2);
  });

  it('обращённая дуга на том же эллипсе; чужой эллипс не совпадает', () => {
    expect(arcsShareEllipse(base, reverseSegment(base) as CurveArc)).toBe(true);
    expect(arcsShareEllipse(base, { ...base, rx: base.rx + 0.01 })).toBe(false);
    expect(arcsShareEllipse(base, { ...base, cx: base.cx + 0.01 })).toBe(false);
    // Круг: поворот не меняет эллипс.
    const circleA = arc(0, 0, 2, 2, 0, 0, Math.PI);
    const circleB = arc(0, 0, 2, 2, 1.1, -1.1, Math.PI - 1.1);
    expect(arcsShareEllipse(circleA, circleB)).toBe(true);
    close(
      distance(segmentPointAt(circleA, 0.4), segmentPointAt(circleB, 0.4)),
      0,
      1e-10,
    );
  });

  it('segmentStart/segmentEnd согласованы с pointAt на концах и параметре угла', () => {
    const segment: CurveSegment = base;
    close(
      distance(segmentStart(segment), segmentPointAt(segment, 0)),
      0,
      1e-12,
    );
    close(distance(segmentEnd(segment), segmentPointAt(segment, 1)), 0, 1e-12);
    close(
      distance(
        arcPointAtAngle(segment, 0.9),
        segmentPointAt(segment, arcParamOfAngle(segment, 0.9)!),
      ),
      0,
      1e-10,
    );
  });
});
