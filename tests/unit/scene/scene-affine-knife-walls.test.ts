import { describe, expect, it } from 'vitest';

import {
  segmentEnd,
  segmentStart,
  toWorldContours,
  type ScenePoint,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  countType,
  createdPaths,
  cubicSquarePath,
  expectedWorldEllipse,
  expectKnifeOk,
  expectNoFlattening,
  expectSamePoints,
  expectWorldEllipseArcs,
  partEnds,
  rawArcs,
  runKnife,
  worldLength,
  worldLineHits,
  worldPoint,
} from '@tests/support/affine-knife';
import {
  arcPrimitive,
  ellipsePrimitive,
  MATRIX_CASES,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  REFLECT_DIAG,
  REFLECT_X,
  ROTATE_30,
  ROTATE_180,
} from '@tests/support/scene-affine-fixtures';
import { circlePath, point } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE AFFINE KNIFE: SPLIT WALLS ────────────────────────────
 * Split стен на трансформированных операндах: эллипс-стена, rect/polygon/
 * polyline, открытая и закрытая дуга, круговая `path`-стена с A и `path` с C.
 * Стена режется в ОТКРЫТЫЕ мировые части (не polygon-блок): концы — точные
 * пересечения с мировой границей, сумма длин равна мировой длине контура,
 * стиль/`width`/`groupId`/подпись наследуются как в v7. Здесь же — отмена
 * операции, если мировая дуга не проходит strict (полный эллипс вне холста).
 */

function horizontal(center: ScenePoint): [ScenePoint, ScenePoint] {
  return [point(0, center.y), point(24, center.y)];
}

function vertical(center: ScenePoint): [ScenePoint, ScenePoint] {
  return [point(center.x, 0), point(center.x, 16)];
}

function contourEnds(primitive: ScenePrimitive): [ScenePoint, ScenePoint] {
  const contour = toWorldContours(primitive)[0];
  return [
    segmentStart(contour.segments[0]),
    segmentEnd(contour.segments[contour.segments.length - 1]),
  ];
}

/** Мировая длина частей и их сумма (open path; у `arc` — по дуге). */
function totalPartLength(parts: readonly ScenePrimitive[]): number {
  return parts.reduce((sum, part) => sum + worldLength(part), 0);
}

describe('Split стен под matrix: открытые мировые части', () => {
  it('эллипс-стена: все 8 матриц, две равные половины по мировой дуге', () => {
    for (const [name, matrix] of MATRIX_CASES) {
      const primitive = ellipsePrimitive({
        matrix,
        role: 'wall',
        wallMode: 'line',
        label: 'Стена-круг',
        opacity: 0.8,
        dash: true,
        dashSpacing: 2,
        groupId: 'grp_0000000004',
      });
      const [a, b] = horizontal(worldPoint(matrix, 8, 8));
      const result = runKnife(primitive, a, b);
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths, name).toHaveLength(2);
      const total = worldLength(primitive);
      const expected = expectedWorldEllipse(matrix, 8, 8, 3, 3);
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(false);
        expect(countType(part, 'A'), name).toBeGreaterThan(0);
        expectNoFlattening(part);
        expect(worldLength(part), `${name}: половина дуги`).toBeCloseTo(
          total / 2,
          5,
        );
        expectWorldEllipseArcs(part, expected);
        expect(part.role).toBe('wall');
        expect(part.opacity).toBe(0.8);
        expect(part.width).toBe(0.24);
        expect(part.dash).toBe(true);
        expect(part.dashSpacing).toBe(2);
        expect(part.groupId).toBe('grp_0000000004');
      }
      const hits = worldLineHits(primitive, a, b);
      expect(hits, name).toHaveLength(2);
      expectSamePoints(
        paths.flatMap(partEnds),
        hits.flatMap((hit) => [hit.point, hit.point]),
        1e-4,
      );
      expect(paths.filter((part) => part.label === 'Стена-круг')).toHaveLength(
        1,
      );
    }
  });

  it('канон A: rotation в [0, 180), 180° → 0 (ROTATE_180, REFLECT_X)', () => {
    // Репро корпуса: эллипс-стена под поворотом 180° давала A с rotation: 180.
    for (const [name, matrix] of [
      ['поворот 180°', ROTATE_180],
      ['отражение по X', REFLECT_X],
    ] as const) {
      const primitive = ellipsePrimitive({
        matrix,
        role: 'wall',
        wallMode: 'line',
        label: 'Стена-круг',
        opacity: 0.8,
        dash: true,
        dashSpacing: 2,
      });
      const center = worldPoint(matrix, 8, 8);
      const result = runKnife(
        primitive,
        point(0, center.y),
        point(24, center.y),
      );
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths, name).toHaveLength(2);
      for (const part of paths) {
        const arcs = rawArcs(part);
        expect(arcs.length, name).toBeGreaterThan(0);
        for (const { segment } of arcs) {
          expect(segment.rotation, name).toBeGreaterThanOrEqual(0);
          expect(segment.rotation, name).toBeLessThan(180);
          expect(segment.rx, name).toBeGreaterThanOrEqual(segment.ry);
        }
      }
    }
  });

  it('rect-стена: все 8 матриц, L-части равной длины, ширина по умолчанию', () => {
    for (const [name, matrix] of MATRIX_CASES) {
      const primitive = rectPrimitive({
        matrix,
        role: 'wall',
        wallMode: 'line',
        label: 'Стена',
        opacity: 0.8,
        dash: true,
        groupId: 'grp_0000000004',
      });
      const center = worldPoint(matrix, 7, 5.5);
      const [a, b] = vertical(center);
      const result = runKnife(primitive, a, b);
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths, name).toHaveLength(2);
      const total = worldLength(primitive);
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(false);
        expect(countType(part, 'L'), name).toBeGreaterThan(0);
        expect(worldLength(part), name).toBeCloseTo(total / 2, 4);
        expect(part.role).toBe('wall');
        expect(part.width).toBe(0.24);
        expect(part.groupId).toBe('grp_0000000004');
      }
      expect(totalPartLength(paths), name).toBeCloseTo(total, 5);
      expectSamePoints(
        paths.flatMap(partEnds),
        worldLineHits(primitive, a, b).flatMap((hit) => [hit.point, hit.point]),
        1e-5,
      );
      expect(paths.filter((part) => part.label === 'Стена')).toHaveLength(1);
    }
  });

  it('polygon-стена с дыркой (REFLECT_DIAG): четыре цепочки, длина сохраняется', () => {
    const primitive = polygonPrimitive({
      matrix: REFLECT_DIAG,
      role: 'wall',
      wallMode: 'line',
      label: 'Стена-полигон',
    });
    const a = point(4, 0);
    const b = point(4, 16);
    const result = runKnife(primitive, a, b);
    const paths = createdPaths(result!);
    expectKnifeOk(result);
    expect(paths).toHaveLength(4);
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(4);
    const total = worldLength(primitive);
    expect(totalPartLength(paths)).toBeCloseTo(total, 5);
    const lengths = paths.map((part) => worldLength(part));
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(false);
      expect(part.width).toBe(0.24);
    }
    // Все концы частей — точки разреза на прямой x = 4.
    expectSamePoints(
      paths.flatMap(partEnds),
      hits.flatMap((hit) => [hit.point, hit.point]),
      1e-5,
    );
    const labeled = paths.filter((part) => part.label === 'Стена-полигон');
    expect(labeled).toHaveLength(1);
    expect(worldLength(labeled[0])).toBeGreaterThanOrEqual(
      Math.max(...lengths) - 1e-9,
    );
  });

  it('polyline-стена (ROTATE_30): одна точка разреза, концы — исходные и узел', () => {
    const primitive = polylinePrimitive({
      matrix: ROTATE_30,
      label: 'Лин',
      groupId: 'grp_0000000004',
    });
    const center = worldPoint(ROTATE_30, 5, 4);
    const [a, b] = vertical(center);
    const result = runKnife(primitive, a, b);
    const paths = createdPaths(result!);
    expectKnifeOk(result);
    expect(paths).toHaveLength(2);
    const total = worldLength(primitive);
    for (const part of paths) {
      expect(part.width).toBe(0.4);
      expect(part.groupId).toBe('grp_0000000004');
      expect(worldLength(part)).toBeCloseTo(total / 2, 5);
    }
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(1);
    const [start, end] = contourEnds(primitive);
    expectSamePoints(
      paths.flatMap(partEnds),
      [start, hits[0].point, hits[0].point, end],
      1e-5,
    );
    expect(paths.filter((part) => part.label === 'Лин')).toHaveLength(1);
  });

  it('открытая дуга-стена (ROTATE_30): A сохраняются, длина дуги сохраняется', () => {
    const primitive = arcPrimitive({
      matrix: ROTATE_30,
      label: 'Дуга',
      groupId: 'grp_0000000004',
    });
    const a = point(10, 0);
    const b = point(10, 16);
    const result = runKnife(primitive, a, b);
    const paths = createdPaths(result!);
    expectKnifeOk(result);
    expect(paths).toHaveLength(2);
    const hits = worldLineHits(primitive, a, b);
    expect(hits).toHaveLength(1);
    const total = worldLength(primitive);
    expect(totalPartLength(paths)).toBeCloseTo(total, 5);
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(false);
      expect(countType(part, 'A')).toBe(1);
      expectNoFlattening(part);
      expect(part.width).toBe(0.5);
      expectWorldEllipseArcs(part, expectedWorldEllipse(ROTATE_30, 8, 8, 4, 2));
    }
    const [start, end] = contourEnds(primitive);
    expectSamePoints(
      paths.flatMap(partEnds),
      [start, hits[0].point, hits[0].point, end],
      1e-5,
    );
    const labeled = paths.filter((part) => part.label === 'Дуга');
    expect(labeled).toHaveLength(1);
    expect(worldLength(labeled[0])).toBeGreaterThanOrEqual(
      Math.max(...paths.map((part) => worldLength(part))) - 1e-9,
    );
  });

  it('закрытая дуга-стена (ROTATE_30 и REFLECT_X): части A+L, длина сохраняется', () => {
    for (const [name, matrix] of [
      ['поворот 30°', ROTATE_30],
      ['отражение по X', REFLECT_X],
    ] as const) {
      const primitive = arcPrimitive({
        matrix,
        closed: true,
        wallMode: 'line',
        label: 'Дуга-стена',
        width: 0.5,
      });
      const [a, b] = horizontal(worldPoint(matrix, 8, 8));
      const result = runKnife(primitive, a, b);
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths, name).toHaveLength(2);
      const hits = worldLineHits(primitive, a, b);
      expect(hits, name).toHaveLength(2);
      expect(totalPartLength(paths), name).toBeCloseTo(
        worldLength(primitive),
        5,
      );
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(false);
        expect(countType(part, 'A'), name).toBeGreaterThan(0);
        expect(countType(part, 'L'), name).toBeGreaterThan(0);
        expect(part.width).toBe(0.5);
      }
      expectSamePoints(
        paths.flatMap(partEnds),
        hits.flatMap((hit) => [hit.point, hit.point]),
        1e-5,
      );
      expect(paths.filter((part) => part.label === 'Дуга-стена')).toHaveLength(
        1,
      );
    }
  });

  it('круговая path-стена (A) и cubic-path-стена (C): строгие сегменты', () => {
    for (const [name, matrix] of [
      ['поворот 30°', ROTATE_30],
      ['отражение по X', REFLECT_X],
    ] as const) {
      const circle = {
        ...circlePath('sp_0000000012', 8, 8, 3, {
          role: 'wall',
          wallMode: 'line',
          label: 'Круг',
        }),
        matrix,
      };
      const [a, b] = horizontal(worldPoint(matrix, 8, 8));
      const result = runKnife(circle, a, b);
      const paths = createdPaths(result!);
      expectKnifeOk(result);
      expect(paths, name).toHaveLength(2);
      for (const part of paths) {
        expect(countType(part, 'A'), name).toBeGreaterThan(0);
        expect(part.width).toBe(0.24);
        expect(worldLength(part)).toBeCloseTo(3 * Math.PI, 5);
        expectWorldEllipseArcs(part, expectedWorldEllipse(matrix, 8, 8, 3, 3));
      }
      expectSamePoints(
        paths.flatMap(partEnds),
        worldLineHits(circle, a, b).flatMap((hit) => [hit.point, hit.point]),
        1e-5,
      );
      expect(paths.filter((part) => part.label === 'Круг')).toHaveLength(1);
    }

    const cubic = cubicSquarePath(ROTATE_30, 'wall', { wallMode: 'line' });
    const center = worldPoint(ROTATE_30, 8, 8);
    const [a, b] = vertical(center);
    const result = runKnife(cubic, a, b);
    const paths = createdPaths(result!);
    expectKnifeOk(result);
    expect(paths).toHaveLength(2);
    const total = worldLength(cubic);
    for (const part of paths) {
      expect(part.contours[0].closed).toBe(false);
      expect(countType(part, 'C')).toBeGreaterThan(0);
      expectNoFlattening(part);
      expect(part.width).toBe(0.4);
      expect(part.groupId).toBe('grp_0000000004');
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(worldLength(part)).toBeCloseTo(total / 2, 5);
    }
    expectSamePoints(
      paths.flatMap(partEnds),
      worldLineHits(cubic, a, b).flatMap((hit) => [hit.point, hit.point]),
      1e-5,
    );
    expect(paths.filter((part) => part.label === 'Топь')).toHaveLength(1);
  });
});
