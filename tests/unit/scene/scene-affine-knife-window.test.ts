import { describe, expect, it } from 'vitest';

import {
  primitiveWorldBounds,
  type ScenePoint,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  CIRCLE_PRESERVING_MATRICES,
  circleStripArea,
  countType,
  createdPaths,
  cubicSquarePath,
  detOf,
  ellipseStripArea,
  expectAreaNear,
  expectCubicStyle,
  expectedWorldEllipse,
  expectKeptBoundary,
  expectKnifeOk,
  expectNoFlattening,
  expectPartsInsideOriginal,
  expectStripInteriorOutside,
  expectVerticesInclude,
  expectWorldEllipseArcs,
  oracleArea,
  partsArea,
  pathTypes,
  shiftedStripHits,
  windowAt,
  windowParts,
  worldPoint,
} from '@tests/support/affine-knife';
import {
  arcPrimitive,
  ellipsePrimitive,
  rectPrimitive,
  REFLECT_X,
  ROTATE_30,
  ROTATE_90,
  SCALE_NONUNIFORM,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';
import { point } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE AFFINE KNIFE: WINDOW FILLS ───────────────────────────
 * Window заливок на трансформированных операндах: щель-полоса ширины
 * `windowSize` вдоль мирового отрезка. Круг/эллипс — аналитическая площадь
 * снятой полосы, rect под 90° — точные габариты частей, `path` с C —
 * сохранность кубиков и торцов; закрытая дуга под отражением — строгие A.
 * `windowSize` clamp 0.5…5, съеденная фигура и промах — `null`.
 */

function fill(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
) {
  return windowAt(primitive, a, b, windowSize);
}

describe('Window заливок под matrix: щели, торцы и сохранность A/C', () => {
  it('круг-заливка под поворотом/отражением/масштабом: щели 1/2/3 по миру', () => {
    for (const [name, matrix] of CIRCLE_PRESERVING_MATRICES) {
      const radius = 3 * Math.sqrt(detOf(matrix));
      const center = worldPoint(matrix, 8, 8);
      const a = point(0, center.y);
      const b = point(24, center.y);
      for (const windowSize of [1, 2, 3]) {
        const primitive = ellipsePrimitive({
          matrix,
          role: 'water',
          label: 'Озеро',
          opacity: 0.7,
          dash: true,
          groupId: 'grp_0000000004',
        });
        const { paths } = windowParts(primitive, a, b, windowSize);
        const total = Math.PI * radius * radius;
        const kept = total - circleStripArea(radius, windowSize);
        expectAreaNear(
          partsArea(paths),
          kept,
          `${name}: w=${windowSize} площадь`,
        );
        const expected = expectedWorldEllipse(matrix, 8, 8, 3, 3);
        const areas = paths.map((part) => oracleArea(part));
        for (const part of paths) {
          expect(part.contours[0].closed).toBe(true);
          expect(countType(part, 'A')).toBeGreaterThan(0);
          expectNoFlattening(part);
          expectWorldEllipseArcs(part, expected);
          expect(part.role).toBe('water');
          expect(part.opacity).toBe(0.7);
          expect(part.dash).toBe(true);
          expect(part.groupId).toBe('grp_0000000004');
        }
        expectAreaNear(
          partsArea(paths),
          total - circleStripArea(radius, windowSize),
          `${name}: сумма`,
        );
        expectStripInteriorOutside(paths, a, b, windowSize);
        expectPartsInsideOriginal(paths, primitive);
        expectKeptBoundary(paths, primitive, a, b, windowSize);
        expectVerticesInclude(
          paths,
          shiftedStripHits(primitive, a, b, windowSize),
        );
        const labeled = paths.filter((part) => part.label === 'Озеро');
        expect(labeled).toHaveLength(1);
        const maxArea = Math.max(...areas);
        expect(oracleArea(labeled[0])).toBeGreaterThanOrEqual(maxArea - 1e-6);
      }
    }
  });

  it('неравномерный масштаб: щели 1/2 и полное съедение при w=3 → null', () => {
    const primitive = ellipsePrimitive({
      matrix: SCALE_NONUNIFORM,
      role: 'water',
    });
    const a = point(8, 4);
    const b = point(24, 4);
    for (const windowSize of [1, 2]) {
      const { paths } = windowParts(primitive, a, b, windowSize);
      const kept = 9 * Math.PI - ellipseStripArea(6, 1.5, windowSize);
      expectAreaNear(partsArea(paths), kept, `w=${windowSize}: эллипс`);
      for (const part of paths) {
        expect(countType(part, 'A')).toBeGreaterThan(0);
        expectWorldEllipseArcs(
          part,
          expectedWorldEllipse(SCALE_NONUNIFORM, 8, 8, 3, 3),
        );
      }
      expectStripInteriorOutside(paths, a, b, windowSize);
      expectVerticesInclude(
        paths,
        shiftedStripHits(primitive, a, b, windowSize),
      );
    }
    // Полоса шириной 3 равна полной высоте эллипса (ry = 1.5): фигура съедена.
    expect(fill(primitive, a, b, 3)).toBeNull();
    // Промах мимо фигуры — тоже null.
    expect(fill(primitive, point(8, 12), point(24, 12), 1)).toBeNull();
  });

  it('skew: горизонтальная полоса в мире = полоса в локальной системе', () => {
    const primitive = ellipsePrimitive({ matrix: SKEW_X, role: 'water' });
    const center = worldPoint(SKEW_X, 8, 8);
    const a = point(0, center.y);
    const b = point(24, center.y);
    for (const windowSize of [1, 2]) {
      const { paths } = windowParts(primitive, a, b, windowSize);
      // y' = y, поэтому площадь полосы в мире = |det| × площадь полосы в круге.
      const kept = 9 * Math.PI - circleStripArea(3, windowSize);
      expectAreaNear(partsArea(paths), kept, `skew w=${windowSize}`);
      for (const part of paths) {
        expectWorldEllipseArcs(part, expectedWorldEllipse(SKEW_X, 8, 8, 3, 3));
      }
      expectStripInteriorOutside(paths, a, b, windowSize);
      expectVerticesInclude(
        paths,
        shiftedStripHits(primitive, a, b, windowSize),
      );
    }
  });

  it('прямоугольник под поворотом 90°: точные части, площадь и подпись', () => {
    const primitive = rectPrimitive({
      matrix: ROTATE_90,
      role: 'floor',
      label: 'Зал',
      opacity: 0.8,
      dash: true,
      groupId: 'grp_0000000004',
    });
    const a = point(0, 8);
    const b = point(24, 8);
    for (const windowSize of [1, 2]) {
      const { paths } = windowParts(primitive, a, b, windowSize);
      const half = windowSize / 2;
      const expectedBounds = [
        { x: 8, y: 5, w: 3, h: 3 - half },
        { x: 8, y: 8 + half, w: 3, h: 3 - half },
      ];
      const areas = paths.map((part) => oracleArea(part));
      expectAreaNear(
        areas.reduce((sum, value) => sum + value, 0),
        18 - 3 * windowSize,
        'rect w',
      );
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(true);
        expect(pathTypes(part).every((type) => type === 'L')).toBe(true);
        expect(part.label === 'Зал' || part.label === undefined).toBe(true);
        expect(part.role).toBe('floor');
        expect(part.groupId).toBe('grp_0000000004');
        expect(part.dash).toBe(true);
        const bounds = primitiveWorldBounds(part);
        const match = expectedBounds.find(
          (expected) =>
            Math.abs(bounds.x - expected.x) < 1e-6 &&
            Math.abs(bounds.y - expected.y) < 1e-6 &&
            Math.abs(bounds.w - expected.w) < 1e-6 &&
            Math.abs(bounds.h - expected.h) < 1e-6,
        );
        expect(match, `габарит части ${JSON.stringify(bounds)}`).toBeDefined();
      }
      expectVerticesInclude(
        paths,
        shiftedStripHits(primitive, a, b, windowSize),
      );
      expect(paths.filter((part) => part.label === 'Зал')).toHaveLength(1);
    }
    // clamp 0.5…5: 0.1 работает как 0.5, 9 — как 5.
    const clampLow = fill(primitive, a, b, 0.1);
    const low = fill(primitive, a, b, 0.5);
    expectKnifeOk(clampLow);
    expect(partsArea(createdPaths(clampLow!))).toBeCloseTo(
      partsArea(createdPaths(low!)),
      6,
    );
    const clampHigh = fill(primitive, a, b, 9);
    const high = fill(primitive, a, b, 5);
    expectKnifeOk(clampHigh);
    expect(partsArea(createdPaths(clampHigh!))).toBeCloseTo(
      partsArea(createdPaths(high!)),
      6,
    );
    expect(fill(primitive, point(0, 15), point(24, 15), 1)).toBeNull();
  });

  it('path с C под поворотом: Window сохраняет кубики и торцы щели', () => {
    const primitive = cubicSquarePath(ROTATE_30, 'hazard');
    const center = worldPoint(ROTATE_30, 8, 8);
    const a = point(0, center.y);
    const b = point(24, center.y);
    const windowSize = 2;
    const { paths } = windowParts(primitive, a, b, windowSize);
    const total = oracleArea(primitive);
    const areas = paths.map((part) => oracleArea(part));
    expect(areas.reduce((sum, value) => sum + value, 0)).toBeLessThan(total);
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(true);
      expect(countType(part, 'C')).toBeGreaterThan(0);
      expect(countType(part, 'A')).toBe(0);
      expectNoFlattening(part);
      expectCubicStyle(part);
    }
    expect(areas.reduce((sum, value) => sum + value, 0)).toBeLessThan(total);
    expectStripInteriorOutside(paths, a, b, windowSize);
    expectPartsInsideOriginal(paths, primitive);
    expectKeptBoundary(paths, primitive, a, b, windowSize);
    expectVerticesInclude(paths, shiftedStripHits(primitive, a, b, windowSize));
    expect(paths.filter((part) => part.label === 'Топь')).toHaveLength(1);
  });

  it('закрытая дуга под отражением: Window точен, торцы на границах щели', () => {
    const primitive = arcPrimitive({
      matrix: REFLECT_X,
      closed: true,
      role: 'floor',
      label: 'Дуга-пол',
      opacity: 0.9,
    });
    const a = point(4, 0);
    const b = point(4, 16);
    const windowSize = 1;
    const { paths } = windowParts(primitive, a, b, windowSize);
    const total = oracleArea(primitive);
    const areas = paths.map((part) => oracleArea(part));
    expect(areas.reduce((sum, value) => sum + value, 0)).toBeLessThan(total);
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(true);
      expect(countType(part, 'A')).toBeGreaterThan(0);
      expectNoFlattening(part);
      expect(part.role).toBe('floor');
      expect(part.opacity).toBe(0.9);
    }
    expectStripInteriorOutside(paths, a, b, windowSize);
    expectPartsInsideOriginal(paths, primitive);
    expectKeptBoundary(paths, primitive, a, b, windowSize);
    expectVerticesInclude(paths, shiftedStripHits(primitive, a, b, windowSize));
    expect(paths.filter((part) => part.label === 'Дуга-пол')).toHaveLength(1);
    // Окно без пересечения — no-op.
    expect(fill(primitive, point(12, 0), point(12, 16), 1)).toBeNull();
  });
});
