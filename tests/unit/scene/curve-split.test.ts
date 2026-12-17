import { describe, expect, it } from 'vitest';

import {
  arcSweep,
  CURVE_EPS,
  segmentEnd,
  segmentLength,
  segmentPointAt,
  segmentStart,
  segmentUnitTangent,
  splitSegmentAt,
  splitSegmentAtParams,
  splitSegmentByLine,
  type CurveArc,
  type CurveCubic,
  type CurveSegment,
} from '@/lib/scene';

import {
  CIRCLE,
  cubic,
  ELLIPSE,
  expectPoint,
  LINE,
  line,
  pt,
  REVERSED,
  S_CURVE,
  STRAIGHT_CUBIC,
} from '@tests/support/curve-split-flatten-shapes';

/**
 * ─── LANDMARK: CURVE SPLIT ────────────────────────────────────────────────
 * Разбиение L/A/C с сохранением типа: дуга остаётся дугой на том же
 * эллипсе с тем же знаком sweep, кубика — de Casteljau. Проверяются концы,
 * касательные в точке разреза, непрерывность цепочки и отбрасывание нулевых
 * кусков; разбиение прямой — через пересечения из `intersect.ts`.
 */

function asArc(seg: CurveSegment): CurveArc {
  if (seg.kind !== 'A') throw new Error(`ожидалась дуга: ${seg.kind}`);
  return seg;
}

function asCubic(seg: CurveSegment): CurveCubic {
  if (seg.kind !== 'C') throw new Error(`ожидалась кубика: ${seg.kind}`);
  return seg;
}

/** Непрерывность цепочки кусков, совпадение концов и суммы длин с исходным. */
function expectChain(parts: CurveSegment[], original: CurveSegment): void {
  expectPoint(segmentStart(parts[0]), segmentStart(original));
  expectPoint(segmentEnd(parts[parts.length - 1]), segmentEnd(original));
  for (let i = 1; i < parts.length; i += 1) {
    expectPoint(segmentEnd(parts[i - 1]), segmentStart(parts[i]));
  }
  const total = parts.reduce((sum, part) => sum + segmentLength(part), 0);
  expect(total).toBeCloseTo(segmentLength(original), 8);
}

describe('splitSegmentAt', () => {
  it('L и C: тип и кривая сохраняются', () => {
    const [l1, l2] = splitSegmentAt(LINE, 0.25);
    expect([l1.kind, l2.kind]).toEqual(['L', 'L']);
    expectPoint(segmentStart(l1), pt(0, 0));
    expectPoint(segmentEnd(l1), pt(0.75, 1));
    expectPoint(segmentStart(l2), pt(0.75, 1));
    expectPoint(segmentEnd(l2), pt(3, 4));
    expect(segmentLength(l1) + segmentLength(l2)).toBeCloseTo(5, 12);
    expectPoint(segmentUnitTangent(l1, 1), segmentUnitTangent(l2, 0), 12);
    // Параметр вне [0,1] зажимается: один из кусков вырождается в точку.
    const [zero, whole] = splitSegmentAt(LINE, -1);
    expect(segmentLength(zero)).toBe(0);
    expect(segmentLength(whole)).toBeCloseTo(5, 12);

    const [rawFirst, rawSecond] = splitSegmentAt(S_CURVE, 0.35);
    const first = asCubic(rawFirst);
    const second = asCubic(rawSecond);
    const cut = segmentPointAt(S_CURVE, 0.35);
    expectPoint(segmentStart(first), S_CURVE.p0);
    expectPoint(segmentEnd(first), cut);
    expectPoint(segmentStart(second), cut);
    expectPoint(segmentEnd(second), S_CURVE.p3);
    // Потомки параметризованы долями исходного [0, 0.35] и [0.35, 1].
    for (const u of [0.25, 0.5, 0.75]) {
      expectPoint(segmentPointAt(first, u), segmentPointAt(S_CURVE, 0.35 * u));
      expectPoint(
        segmentPointAt(second, u),
        segmentPointAt(S_CURVE, 0.35 + 0.65 * u),
      );
    }
    expectPoint(segmentUnitTangent(first, 1), segmentUnitTangent(second, 0), 9);
  });

  it('A: эллипс, знак sweep, концы и касательная', () => {
    const check = (source: CurveArc, t: number): void => {
      const [rawFirst, rawSecond] = splitSegmentAt(source, t);
      const first = asArc(rawFirst);
      const second = asArc(rawSecond);
      for (const part of [first, second]) {
        expect([part.cx, part.cy, part.rx, part.ry, part.rotation]).toEqual([
          source.cx,
          source.cy,
          source.rx,
          source.ry,
          source.rotation,
        ]);
        expect(Math.sign(arcSweep(part))).toBe(Math.sign(arcSweep(source)));
      }
      expect(arcSweep(first) + arcSweep(second)).toBeCloseTo(
        arcSweep(source),
        12,
      );
      const cut = segmentPointAt(source, t);
      expectPoint(segmentEnd(first), cut);
      expectPoint(segmentStart(second), cut);
      expectPoint(segmentStart(first), segmentStart(source));
      expectPoint(segmentEnd(second), segmentEnd(source));
      expectPoint(
        segmentUnitTangent(first, 1),
        segmentUnitTangent(second, 0),
        12,
      );
    };
    check(ELLIPSE, 0.3);
    check(REVERSED, 0.65);
    // Полный круг: половины по π.
    const [h1, h2] = splitSegmentAt(CIRCLE, 0.5);
    expect(arcSweep(asArc(h1))).toBeCloseTo(Math.PI, 12);
    expect(arcSweep(asArc(h2))).toBeCloseTo(Math.PI, 12);
  });
});

describe('splitSegmentAtParams', () => {
  it('L: сортировка, дедупликация, концы и нулевой сегмент', () => {
    const long = line(1, 2, 9, 2);
    const parts = splitSegmentAtParams(long, [
      0.7,
      0.2,
      0.2 + 1e-12,
      -0.5,
      1.5,
      0,
      1,
    ]);
    expect(parts).toHaveLength(3);
    const xs = [1, 2.6, 6.6, 9];
    parts.forEach((part, i) => {
      expect(part.kind).toBe('L');
      expectPoint(segmentStart(part), pt(xs[i], 2));
      expectPoint(segmentEnd(part), pt(xs[i + 1], 2));
    });
    expectChain(parts, long);
    expect(splitSegmentAtParams(long, [0, 1, -1, 2, Number.NaN])).toHaveLength(
      1,
    );
    expect(splitSegmentAtParams(line(1, 1, 1, 1), [])).toEqual([]);
  });

  it('A: режется по углу на том же эллипсе', () => {
    const parts = splitSegmentAtParams(ELLIPSE, [
      0.75,
      0.25,
      0.25 + 1e-12,
      0.5,
    ]);
    expect(parts).toHaveLength(4);
    const bounds = [0, 0.25, 0.5, 0.75, 1];
    parts.forEach((part, i) => {
      const a = asArc(part);
      expect([a.cx, a.cy, a.rx, a.ry, a.rotation]).toEqual([
        ELLIPSE.cx,
        ELLIPSE.cy,
        ELLIPSE.rx,
        ELLIPSE.ry,
        ELLIPSE.rotation,
      ]);
      expect(a.start).toBeCloseTo(
        ELLIPSE.start + arcSweep(ELLIPSE) * bounds[i],
        12,
      );
      expect(a.end).toBeCloseTo(
        ELLIPSE.start + arcSweep(ELLIPSE) * bounds[i + 1],
        12,
      );
    });
    expectChain(parts, ELLIPSE);
    // Полный круг: сумма sweep сохраняется, дуги остаются дугами.
    const circle = splitSegmentAtParams(CIRCLE, [0.75, 0.25]);
    const sweep = circle.reduce((sum, part) => sum + arcSweep(asArc(part)), 0);
    expect(sweep).toBeCloseTo(Math.PI * 2, 12);
    expectChain(circle, CIRCLE);
  });

  it('C: несколько параметров и отбрасывание нулевых кусков', () => {
    const parts = splitSegmentAtParams(S_CURVE, [0.8, 0.1, 0.5, 0.5 + 5e-10]);
    expect(parts).toHaveLength(4);
    expect(parts.every((part) => part.kind === 'C')).toBe(true);
    expectChain(parts, S_CURVE);
    const bounds = [0, 0.1, 0.5, 0.8, 1];
    parts.forEach((part, i) => {
      expectPoint(segmentStart(part), segmentPointAt(S_CURVE, bounds[i]));
      expectPoint(segmentEnd(part), segmentPointAt(S_CURVE, bounds[i + 1]));
    });
    // P(t) = (t³, 0): [0, 1e-4] и [1e-4, 2e-4] короче CURVE_EPS.length.
    const kept = splitSegmentAtParams(
      cubic(0, 0, 0, 0, 0, 0, 1, 0),
      [0.5, 2e-4, 1e-4],
    );
    expect(kept).toHaveLength(2);
    expect(segmentLength(kept[0])).toBeGreaterThan(CURVE_EPS.length);
    expectPoint(segmentStart(kept[0]), pt(8e-12, 0), 12);
    expect(splitSegmentAtParams(cubic(1, 1, 1, 1, 1, 1, 1, 1), [0.5])).toEqual(
      [],
    );
  });
});

describe('splitSegmentByLine', () => {
  it('L: пересечение, мимо и вырожденная прямая', () => {
    const slant = line(0, 0, 4, 2);
    const parts = splitSegmentByLine(slant, pt(2, -5), pt(2, 5));
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.kind === 'L')).toBe(true);
    expectPoint(segmentEnd(parts[0]), pt(2, 1));
    expectPoint(segmentStart(parts[1]), pt(2, 1));
    expect(segmentLength(parts[0])).toBeCloseTo(segmentLength(parts[1]), 12);
    expect(splitSegmentByLine(slant, pt(10, -5), pt(10, 5))).toHaveLength(1);
    expect(splitSegmentByLine(slant, pt(1, 1), pt(1, 1))).toHaveLength(1);
    // Прямая вдоль сегмента и прямая через его конец внутренних узлов не дают.
    expect(splitSegmentByLine(slant, pt(0, 0), pt(4, 2))).toHaveLength(1);
    expect(splitSegmentByLine(slant, pt(0, 0), pt(0, 5))).toHaveLength(1);
  });

  it('A: два пересечения, куски остаются дугами', () => {
    const parts = splitSegmentByLine(CIRCLE, pt(0, -1), pt(4, -1));
    expect(parts).toHaveLength(3);
    for (const part of parts) expect(asArc(part).cx).toBe(CIRCLE.cx);
    // sinθ = (y − cy)/r = 1/2 → θ = π/6 и 5π/6.
    expectPoint(segmentEnd(parts[0]), pt(CIRCLE.cx + Math.sqrt(3), -1));
    const sweeps = parts.map((part) => arcSweep(asArc(part)));
    expect(sweeps[0]).toBeCloseTo(Math.PI / 6, 12);
    expect(sweeps[1]).toBeCloseTo((2 * Math.PI) / 3, 12);
    expect(sweeps[2]).toBeCloseTo((7 * Math.PI) / 6, 12);
    expectChain(parts, CIRCLE);
  });

  it('A: касательная прямая даёт один узел', () => {
    // y = 0 касается круга сверху (θ = π/2): разрез на две дуги, а не пропуск.
    const parts = splitSegmentByLine(CIRCLE, pt(0, 0), pt(4, 0));
    expect(parts).toHaveLength(2);
    expectPoint(segmentEnd(parts[0]), pt(1.5, 0));
    expect(arcSweep(asArc(parts[0]))).toBeCloseTo(Math.PI / 2, 9);
    expect(arcSweep(asArc(parts[1]))).toBeCloseTo((3 * Math.PI) / 2, 9);
    expectChain(parts, CIRCLE);
  });

  it('C: все пересечения с прямой', () => {
    // y(t) = −(1−t)³ + 6(1−t)²t − 6(1−t)t² + t³ пересекает y = 0.1 трижды.
    const wave = cubic(0, -1, 1, 2, 2, -2, 3, 1);
    const parts = splitSegmentByLine(wave, pt(0, 0.1), pt(4, 0.1));
    expect(parts).toHaveLength(4);
    expect(parts.every((part) => part.kind === 'C')).toBe(true);
    expectPoint(segmentStart(parts[0]), wave.p0);
    expectPoint(segmentEnd(parts[parts.length - 1]), wave.p3);
    for (let i = 1; i < parts.length; i += 1) {
      expectPoint(segmentEnd(parts[i - 1]), segmentStart(parts[i]));
      expect(segmentStart(parts[i]).y).toBeCloseTo(0.1, 6);
    }
    expectChain(parts, wave);
    // y(t) = 9t(1−t)(1−2t): прямая y = 0.25 режет положительную полуволну
    // S-кривой дважды (максимум 0.866 при t = (3−√3)/6).
    const crossed = splitSegmentByLine(S_CURVE, pt(0, 0.25), pt(3, 0.25));
    expect(crossed).toHaveLength(3);
    expectChain(crossed, S_CURVE);
    const straight = splitSegmentByLine(
      STRAIGHT_CUBIC,
      pt(1.5, -1),
      pt(1.5, 1),
    );
    expect(straight).toHaveLength(2);
    expectPoint(segmentEnd(straight[0]), pt(1.5, 0));
    expectPoint(segmentStart(straight[1]), pt(1.5, 0));
  });
});
