import { describe, expect, it } from 'vitest';

import type { ScenePoint } from '@/lib/scene';

import {
  CIRCLE_PRESERVING_MATRICES,
  countType,
  createdPaths,
  cubicSquarePath,
  detOf,
  expectedWindowEndpoints,
  expectedWorldEllipse,
  expectKnifeOk,
  expectNoFlattening,
  expectSamePoints,
  expectWorldEllipseArcs,
  partEnds,
  windowAt,
  windowParts,
  worldLength,
  worldLineHits,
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
 * ─── LANDMARK: SCENE AFFINE KNIFE: WINDOW WALLS ───────────────────────────
 * «Окно» по трансформированным стенам: в каждом пересечении отрезка с
 * мировым контуром вырезается участок длиной `windowSize` по мировой длине
 * дуги, концы — точные; остаток — открытые `path` с A/L/C. Круглая стена под
 * поворотом/отражением/масштабом — аналитические концы проёма; rect под 90°
 * — проёмы 1/2/3 и clamp 0.5…5; эллипс под skew/неравномерным масштабом,
 * cubic-стена и закрытая дуга сохраняют строгие сегменты.
 */

function horizontal(center: ScenePoint): [ScenePoint, ScenePoint] {
  return [point(0, center.y), point(24, center.y)];
}

describe('Window стен под matrix: проёмы по мировой длине дуги', () => {
  it('круглая стена: проёмы 1/2/3, аналитические концы и остаток дуги', () => {
    for (const [name, matrix] of CIRCLE_PRESERVING_MATRICES) {
      const radius = 3 * Math.sqrt(detOf(matrix));
      const center = worldPoint(matrix, 8, 8);
      const [a, b] = horizontal(center);
      for (const windowSize of [1, 2, 3]) {
        const primitive = ellipsePrimitive({
          matrix,
          role: 'wall',
          wallMode: 'line',
          label: 'Стена-круг',
          opacity: 0.8,
          dash: true,
          groupId: 'grp_0000000004',
        });
        const { paths } = windowParts(primitive, a, b, windowSize);
        const total = 2 * Math.PI * radius;
        const kept = total - 2 * windowSize;
        let measured = 0;
        for (const part of paths) {
          expect(part.contours[0].closed).toBe(false);
          expect(countType(part, 'A')).toBeGreaterThan(0);
          expectNoFlattening(part);
          expect(
            worldLength(part),
            `${name}: w=${windowSize} дуга`,
          ).toBeCloseTo(Math.PI * radius - windowSize, 5);
          measured += worldLength(part);
          expect(part.role).toBe('wall');
          expect(part.opacity).toBe(0.8);
          expect(part.width).toBe(0.24);
          expect(part.dash).toBe(true);
          expect(part.groupId).toBe('grp_0000000004');
        }
        expect(measured, `${name}: w=${windowSize} остаток`).toBeCloseTo(
          kept,
          5,
        );
        // Точные концы: угол δ = (w/2)/r от каждого пересечения (0 и π).
        const delta = windowSize / 2 / radius;
        const cos = Math.cos(delta);
        const sin = Math.sin(delta);
        expectSamePoints(
          paths.flatMap(partEnds),
          [
            { x: center.x + radius * cos, y: center.y + radius * sin },
            { x: center.x + radius * cos, y: center.y - radius * sin },
            { x: center.x - radius * cos, y: center.y + radius * sin },
            { x: center.x - radius * cos, y: center.y - radius * sin },
          ],
          1e-5,
        );
        expect(
          paths.filter((part) => part.label === 'Стена-круг'),
        ).toHaveLength(1);
      }
    }
  });

  it('эллипс-стена под skew и неравномерным масштабом: длина и концы по контуру', () => {
    for (const [name, matrix] of [
      ['skew X', SKEW_X],
      ['неравномерный масштаб', SCALE_NONUNIFORM],
    ] as const) {
      const primitive = ellipsePrimitive({
        matrix,
        role: 'wall',
        wallMode: 'line',
        label: 'Эллипс-стена',
      });
      const center = worldPoint(matrix, 8, 8);
      const [a, b] = horizontal(center);
      const hits = worldLineHits(primitive, a, b);
      expect(hits, name).toHaveLength(2);
      const total = worldLength(primitive);
      const expected = expectedWorldEllipse(matrix, 8, 8, 3, 3);
      for (const windowSize of [1, 2]) {
        const { paths } = windowParts(primitive, a, b, windowSize);
        let measured = 0;
        for (const part of paths) {
          expect(countType(part, 'A')).toBeGreaterThan(0);
          expectNoFlattening(part);
          expect(worldLength(part)).toBeCloseTo(
            (total - 2 * windowSize) / 2,
            4,
          );
          measured += worldLength(part);
          expectWorldEllipseArcs(part, expected);
        }
        expect(measured, `${name}: w=${windowSize}`).toBeCloseTo(
          total - 2 * windowSize,
          4,
        );
        expectSamePoints(
          paths.flatMap(partEnds),
          expectedWindowEndpoints(primitive, hits, windowSize),
          1e-4,
        );
        expect(
          paths.filter((part) => part.label === 'Эллипс-стена'),
        ).toHaveLength(1);
      }
      // Проём не касается стены — no-op.
      expect(windowAt(primitive, point(0, 15), point(24, 15), 1)).toBeNull();
    }
  });

  it('rect-стена под поворотом 90°: проёмы 1/2/3, точные концы, clamp 0.5…5', () => {
    // Группы нет: проём оставляет одну часть, и одиночная группа растворилась
    // бы (как в v7); наследование `groupId` проверяется на двухчастных окнах.
    const primitive = rectPrimitive({
      matrix: ROTATE_90,
      role: 'wall',
      wallMode: 'line',
      label: 'Стена',
      opacity: 0.8,
      dash: true,
    });
    // Мир rect 8..11 × 5..11; отрезок изнутри наружу пересекает правую грань
    // x = 11 в точке (11, 7) на расстоянии 2 от начала контура (11, 5).
    const a = point(9, 7);
    const b = point(13, 7);
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(1);
    expect(hits[0].point.x).toBeCloseTo(11, 5);
    expect(hits[0].point.y).toBeCloseTo(7, 5);
    for (const windowSize of [1, 2, 3]) {
      const result = windowAt(primitive, a, b, windowSize);
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths).toHaveLength(1);
      const [part] = paths;
      expect(part.contours[0].closed).toBe(false);
      expect(countType(part, 'L')).toBeGreaterThan(0);
      expect(worldLength(part)).toBeCloseTo(18 - windowSize, 5);
      expectSamePoints(
        partEnds(part),
        [point(11, 7 - windowSize / 2), point(11, 7 + windowSize / 2)],
        1e-5,
      );
      expect(part.role).toBe('wall');
      expect(part.width).toBe(0.24);
      expect(part.dash).toBe(true);
      expect(part.groupId).toBeUndefined();
      expect(part.label).toBe('Стена');
    }
    // clamp 0.5…5: 0.1 работает как 0.5, 9 — как 5.
    const low = windowAt(primitive, a, b, 0.1)!;
    const lowDirect = windowAt(primitive, a, b, 0.5)!;
    expectKnifeOk(low);
    expect(createdPaths(low)[0].contours[0].segments.length).toBe(
      createdPaths(lowDirect)[0].contours[0].segments.length,
    );
    expect(worldLength(createdPaths(low)[0])).toBeCloseTo(17.5, 5);
    const high = windowAt(primitive, a, b, 9)!;
    const highDirect = windowAt(primitive, a, b, 5)!;
    expectKnifeOk(high);
    expectSamePoints(
      createdPaths(high).flatMap(partEnds),
      createdPaths(highDirect).flatMap(partEnds),
      1e-6,
    );
    expect(worldLength(createdPaths(high)[0])).toBeCloseTo(13, 5);
    // Мимо и внутри без пересечения контура — null.
    expect(windowAt(primitive, point(0, 12), point(24, 12), 1)).toBeNull();
    expect(windowAt(primitive, point(9.2, 9), point(10, 9), 1)).toBeNull();
  });

  it('cubic-стена под поворотом: C сохраняются, проём 2 клетки по мировой длине', () => {
    const primitive = cubicSquarePath(ROTATE_30, 'wall', { wallMode: 'line' });
    const center = worldPoint(ROTATE_30, 8, 8);
    const a = point(5, center.y);
    const b = point(18, center.y);
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(2);
    const total = worldLength(primitive);
    const windowSize = 2;
    const { paths } = windowParts(primitive, a, b, windowSize);
    let measured = 0;
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(false);
      expect(countType(part, 'C')).toBeGreaterThan(0);
      expect(countType(part, 'A')).toBe(0);
      expectNoFlattening(part);
      expect(part.role).toBe('wall');
      expect(part.width).toBe(0.4);
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(part.groupId).toBe('grp_0000000004');
      expect(worldLength(part)).toBeCloseTo((total - 2 * windowSize) / 2, 4);
      measured += worldLength(part);
    }
    expect(measured).toBeCloseTo(total - 2 * windowSize, 4);
    expectSamePoints(
      paths.flatMap(partEnds),
      expectedWindowEndpoints(primitive, hits, windowSize),
      1e-4,
    );
    expect(paths.filter((part) => part.label === 'Топь')).toHaveLength(1);
  });

  it('закрытая дуга-стена под отражением: проём 1, части A+L, строгие A', () => {
    const primitive = arcPrimitive({
      matrix: REFLECT_X,
      closed: true,
      wallMode: 'line',
      label: 'Дуга-стена',
      width: 0.5,
      opacity: 0.9,
    });
    const a = point(4, 0);
    const b = point(4, 16);
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(2);
    const total = worldLength(primitive);
    const windowSize = 1;
    const { paths } = windowParts(primitive, a, b, windowSize);
    let measured = 0;
    const expected = expectedWorldEllipse(REFLECT_X, 8, 8, 4, 2);
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(false);
      expect(countType(part, 'A')).toBeGreaterThan(0);
      expect(countType(part, 'L')).toBeGreaterThan(0);
      expectNoFlattening(part);
      expect(part.width).toBe(0.5);
      expect(part.opacity).toBe(0.9);
      expectWorldEllipseArcs(part, expected);
      measured += worldLength(part);
    }
    expect(measured).toBeCloseTo(total - 2 * windowSize, 4);
    expectSamePoints(
      paths.flatMap(partEnds),
      expectedWindowEndpoints(primitive, hits, windowSize),
      1e-4,
    );
    expect(paths.filter((part) => part.label === 'Дуга-стена')).toHaveLength(1);
    expect(windowAt(primitive, point(12, 0), point(12, 16), 1)).toBeNull();
  });
});
