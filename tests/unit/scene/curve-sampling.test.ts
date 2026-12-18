import { describe, expect, it } from 'vitest';

import {
  ARC_SAMPLE_CAP,
  arcSagittaPx,
  arcStepsForSweep,
  circleSagittaPx,
  circleStepsForSagitta,
  CUBIC_SAMPLE_CAP,
  DIORAMA_ISO_MAX_SCALE,
  ELLIPSE_SAMPLE_CAP,
  ellipseStepsForRadius,
  segmentSampleCount,
  segmentSamples,
  SILHOUETTE_TOLERANCE_PX,
  toleranceCellsForScreen,
  tolerancePxForCells,
  WALL_ELLIPSE_SAMPLE_CAP,
} from '@/lib/scene';
import type { CurveSegment } from '@/lib/scene/ops/curve';

/**
 * ─── LANDMARK: CURVE SAMPLING ─────────────────────────────────────────────
 * Чистая математика LOD: число шагов от радиуса/угла в экранных px при
 * допуске стрелки 0.35 px, потолки/полы, кратность 4 у эллипса и
 * детерминизм. Проверяется сама формула, а не только итоговый рендер.
 */

describe('circleStepsForSagitta: стрелка не больше допуска', () => {
  it('для любого радиуса шаги дают стрелку ≤ допуска и не больше минимума', () => {
    const radiiPx = [2, 10, 25, 49, 98, 147, 367, 588];
    for (const radius of radiiPx) {
      const steps = circleStepsForSagitta(
        radius,
        SILHOUETTE_TOLERANCE_PX,
        ELLIPSE_SAMPLE_CAP,
      );
      expect(steps).toBeGreaterThanOrEqual(ELLIPSE_SAMPLE_CAP.min);
      expect(steps).toBeLessThanOrEqual(ELLIPSE_SAMPLE_CAP.max);
      if (radius > SILHOUETTE_TOLERANCE_PX) {
        expect(circleSagittaPx(radius, steps)).toBeLessThanOrEqual(
          SILHOUETTE_TOLERANCE_PX + 1e-9,
        );
      }
    }
  });

  it('монотонность: чем больше радиус, тем больше шагов (до потолка)', () => {
    const steps = [10, 40, 100, 200, 400].map((radius) =>
      circleStepsForSagitta(radius, 0.35, ELLIPSE_SAMPLE_CAP),
    );
    for (let index = 1; index < steps.length; index += 1) {
      expect(steps[index]).toBeGreaterThanOrEqual(steps[index - 1]);
    }
    expect(circleStepsForSagitta(100, 0.35, { min: 4, max: 8 })).toBe(8);
  });
});

describe('ellipseStepsForRadius: адаптивные потолки и кратность 4', () => {
  it('маленький эллипс дешевле 48, большой — по допуску; шаги кратны 4', () => {
    const small = ellipseStepsForRadius(0.45, 0.45, {
      projectionScale: DIORAMA_ISO_MAX_SCALE,
      cap: WALL_ELLIPSE_SAMPLE_CAP,
    });
    const medium = ellipseStepsForRadius(1, 1, {
      projectionScale: DIORAMA_ISO_MAX_SCALE,
      cap: WALL_ELLIPSE_SAMPLE_CAP,
    });
    const large = ellipseStepsForRadius(7.5, 7.5, {
      projectionScale: DIORAMA_ISO_MAX_SCALE,
      cap: ELLIPSE_SAMPLE_CAP,
    });
    expect(small).toBe(20);
    expect(medium).toBe(28);
    expect(large).toBe(72);
    expect(small).toBeLessThan(48);
    expect(large).toBeGreaterThan(48);
    for (const steps of [small, medium, large]) {
      // Кратность 4: кардинальные точки 0/90/180/270° входят в выборку.
      expect(steps % 4).toBe(0);
    }
    // Потолок стены ниже потолка пола, но не ниже пола шагов.
    expect(WALL_ELLIPSE_SAMPLE_CAP.max).toBeLessThan(ELLIPSE_SAMPLE_CAP.max);
    expect(
      ellipseStepsForRadius(20, 20, {
        projectionScale: DIORAMA_ISO_MAX_SCALE,
        cap: WALL_ELLIPSE_SAMPLE_CAP,
      }),
    ).toBe(WALL_ELLIPSE_SAMPLE_CAP.max);
  });

  it('крошечный эллипс не вырождается: не меньше 8 шагов', () => {
    expect(
      ellipseStepsForRadius(0.01, 0.01, {
        projectionScale: DIORAMA_ISO_MAX_SCALE,
      }),
    ).toBe(ELLIPSE_SAMPLE_CAP.min);
  });
});

describe('дуги и кубики: шаги и фактическая стрелка', () => {
  it('дуга: шаги дают стрелку ≤ допуска; полный круг дороже четверти', () => {
    const quarter = arcStepsForSweep(3, 3, Math.PI / 2, {
      projectionScale: DIORAMA_ISO_MAX_SCALE,
    });
    const full = arcStepsForSweep(3, 3, Math.PI * 2, {
      projectionScale: DIORAMA_ISO_MAX_SCALE,
    });
    expect(full).toBeGreaterThan(quarter);
    expect(full).toBeLessThanOrEqual(ARC_SAMPLE_CAP.max);
    expect(
      arcSagittaPx(3, 3, Math.PI / 2, quarter, DIORAMA_ISO_MAX_SCALE),
    ).toBeLessThanOrEqual(SILHOUETTE_TOLERANCE_PX + 1e-9);
    expect(
      arcSagittaPx(3, 3, Math.PI * 2, full, DIORAMA_ISO_MAX_SCALE),
    ).toBeLessThanOrEqual(SILHOUETTE_TOLERANCE_PX + 1e-9);
    expect(arcStepsForSweep(1, 1, 0)).toBe(ARC_SAMPLE_CAP.min);
  });

  it('segmentSampleCount: L — 1, прямая C — 1, изогнутая C — больше; детерминизм', () => {
    const line: CurveSegment = {
      kind: 'L',
      a: { x: 0, y: 0 },
      b: { x: 4, y: 0 },
    };
    const flatCubic: CurveSegment = {
      kind: 'C',
      p0: { x: 0, y: 0 },
      c1: { x: 1, y: 0 },
      c2: { x: 2, y: 0 },
      p3: { x: 3, y: 0 },
    };
    const curvedCubic: CurveSegment = {
      kind: 'C',
      p0: { x: 0, y: 0 },
      c1: { x: 0, y: 3 },
      c2: { x: 3, y: 3 },
      p3: { x: 3, y: 0 },
    };
    expect(segmentSampleCount(line, 0.01)).toBe(1);
    expect(segmentSampleCount(flatCubic, 0.01)).toBe(1);
    expect(segmentSampleCount(curvedCubic, 0.01)).toBeGreaterThan(1);
    expect(segmentSampleCount(curvedCubic, 0.01)).toBeLessThanOrEqual(
      CUBIC_SAMPLE_CAP.max,
    );
    // Детерминизм: те же точки при повторном вызове.
    expect(segmentSamples(curvedCubic, 0.01)).toEqual(
      segmentSamples(curvedCubic, 0.01),
    );
  });
});

describe('перевод допуска клетки ↔ экранные px', () => {
  it('туда и обратно; изометрия растягивает мир в √1.5', () => {
    const cells = toleranceCellsForScreen(0.35, DIORAMA_ISO_MAX_SCALE);
    expect(cells * 40 * DIORAMA_ISO_MAX_SCALE).toBeCloseTo(0.35, 12);
    expect(tolerancePxForCells(cells, DIORAMA_ISO_MAX_SCALE)).toBeCloseTo(
      0.35,
      12,
    );
    expect(toleranceCellsForScreen(0.35, 1)).toBeCloseTo(0.00875, 12);
    expect(toleranceCellsForScreen(Number.NaN, 1)).toBeGreaterThan(0);
  });
});
