import { describe, expect, it } from 'vitest';

import {
  countType,
  createdPaths,
  cubicSquarePath,
  detOf,
  expectAreaNear,
  expectCubicStyle,
  expectedWorldEllipse,
  expectKnifeOk,
  expectNoFlattening,
  expectVerticesInclude,
  expectWorldEllipseArcs,
  oracleArea,
  partsArea,
  pathTypes,
  runKnife,
  splitAtWorldCenter,
  worldLineHits,
  worldPoint,
} from '@tests/support/affine-knife';
import {
  arcPrimitive,
  ellipsePrimitive,
  MATRIX_CASES,
  polygonPrimitive,
  rectPrimitive,
  REFLECT_DIAG,
  REFLECT_X,
  ROTATE_30,
  SCALE_NONUNIFORM,
  SCALE_UNIFORM,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';
import { circlePath, point } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE AFFINE KNIFE: SPLIT FILLS ────────────────────────────
 * Split заливок на трансформированных операндах: эллипс, rect, polygon с
 * дыркой, закрытая дуга, `path` с C и круглая `path`-заливка под поворотом
 * 30°/90°/180°, равномерным/неравномерным масштабом, skew и отражениями.
 * Проверяется мировой результат (без `matrix`), strict-разбор, точные концы,
 * площади, сохранность строгих A/C (не ломаная), стиль, группа и подпись.
 */

describe('Split заливок под matrix: мировые части, strict A/C', () => {
  it('эллипс: все 8 матриц, прямая через центр даёт две равные половины с A', () => {
    for (const [name, matrix] of MATRIX_CASES) {
      const primitive = ellipsePrimitive({
        matrix,
        role: 'water',
        label: 'Озеро',
        opacity: 0.6,
      });
      const { a, b, paths } = splitAtWorldCenter(primitive, matrix, name);
      const total = 9 * Math.PI * detOf(matrix);
      expectAreaNear(partsArea(paths), total, `${name}: сумма половин`);
      const expected = expectedWorldEllipse(matrix, 8, 8, 3, 3);
      for (const [index, part] of paths.entries()) {
        expect(part.contours, name).toHaveLength(1);
        expect(part.contours[0].closed, name).toBe(true);
        expect(countType(part, 'A'), name).toBeGreaterThan(0);
        expect(
          pathTypes(part).every((type) => type === 'A' || type === 'L'),
          name,
        ).toBe(true);
        expectNoFlattening(part);
        expectAreaNear(
          oracleArea(part),
          total / 2,
          `${name}: половина ${index}`,
        );
        expectWorldEllipseArcs(part, expected);
        expect(part.role).toBe('water');
        expect(part.opacity).toBe(0.6);
      }
      const hits = worldLineHits(primitive, a, b);
      expect(hits, name).toHaveLength(2);
      expectVerticesInclude(
        paths,
        hits.map((hit) => hit.point),
      );
      expect(paths.filter((part) => part.label === 'Озеро')).toHaveLength(1);
    }
  });

  it('прямоугольник и полигон с дыркой: L-части, точные половины по |det|', () => {
    for (const [name, matrix] of MATRIX_CASES) {
      const rect = rectPrimitive({ matrix, role: 'floor', label: 'Зал' });
      const rectCenter = worldPoint(matrix, 7, 5.5);
      const rectResult = runKnife(
        rect,
        point(0, rectCenter.y),
        point(24, rectCenter.y),
      );
      const rectParts = createdPaths(rectResult!);
      expectKnifeOk(rectResult);
      expect(rectParts, `${name}: rect`).toHaveLength(2);
      const rectTotal = 18 * detOf(matrix);
      for (const part of rectParts) {
        expect(part.contours[0].closed).toBe(true);
        expect(pathTypes(part).every((type) => type === 'L')).toBe(true);
        expectAreaNear(
          oracleArea(part),
          rectTotal / 2,
          `${name}: rect половина`,
        );
      }
      expect(rectParts.filter((part) => part.label === 'Зал')).toHaveLength(1);
      expectVerticesInclude(
        rectParts,
        worldLineHits(
          rect,
          point(0, rectCenter.y),
          point(24, rectCenter.y),
        ).map((hit) => hit.point),
      );

      const polygon = polygonPrimitive({
        matrix,
        role: 'hazard',
        label: 'Яма',
      });
      const polyCenter = worldPoint(matrix, 5, 4);
      const polyA = point(0, polyCenter.y);
      const polyB = point(24, polyCenter.y);
      const polyResult = runKnife(polygon, polyA, polyB);
      const polyParts = createdPaths(polyResult!);
      expectKnifeOk(polyResult);
      expect(polyParts, `${name}: polygon`).toHaveLength(2);
      const polyTotal = 20 * detOf(matrix);
      for (const part of polyParts) {
        expect(part.contours[0].closed).toBe(true);
        expect(pathTypes(part).every((type) => type === 'L')).toBe(true);
        expectAreaNear(
          oracleArea(part),
          polyTotal / 2,
          `${name}: polygon половина`,
        );
      }
      expect(polyParts.filter((part) => part.label === 'Яма')).toHaveLength(1);
      const polyHits = worldLineHits(polygon, polyA, polyB);
      expect(polyHits.length, `${name}: срез через дырку`).toBe(4);
      expectVerticesInclude(
        polyParts,
        polyHits.map((hit) => hit.point),
      );
    }
  });

  it('закрытая дуга: A сохраняется, сумма площадей = локальная × |det|', () => {
    const base = arcPrimitive({
      closed: true,
      role: 'floor',
      label: 'Дуга-пол',
    });
    const localArea = oracleArea(base);
    for (const [name, matrix] of MATRIX_CASES) {
      const primitive = arcPrimitive({
        matrix,
        closed: true,
        role: 'floor',
        label: 'Дуга-пол',
        opacity: 0.8,
      });
      const { a, b, paths } = splitAtWorldCenter(primitive, matrix, name);
      const total = localArea * detOf(matrix);
      expectAreaNear(partsArea(paths), total, `${name}: сумма дуг`);
      const expected = expectedWorldEllipse(matrix, 8, 8, 4, 2);
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(true);
        expect(countType(part, 'A'), name).toBeGreaterThan(0);
        expectNoFlattening(part);
        expect(oracleArea(part), name).toBeLessThan(total);
        expectWorldEllipseArcs(part, expected);
        expect(part.role).toBe('floor');
        expect(part.opacity).toBe(0.8);
      }
      expectVerticesInclude(
        paths,
        worldLineHits(primitive, a, b).map((hit) => hit.point),
      );
      expect(paths.filter((part) => part.label === 'Дуга-пол')).toHaveLength(1);
    }
  });

  it('path с C: Split сохраняет кубики (de Casteljau), не ломаная', () => {
    const base = cubicSquarePath();
    const localArea = oracleArea(base);
    for (const [name, matrix] of [
      ['поворот 30°', ROTATE_30],
      ['отражение по X', REFLECT_X],
      ['отражение по диагонали', REFLECT_DIAG],
      ['skew X', SKEW_X],
      ['неравномерный масштаб', SCALE_NONUNIFORM],
    ] as const) {
      const primitive = cubicSquarePath(matrix, 'hazard');
      const { a, b, paths } = splitAtWorldCenter(primitive, matrix, name);
      const total = localArea * detOf(matrix);
      expectAreaNear(partsArea(paths), total, `${name}: сумма C-частей`);
      for (const part of paths) {
        expect(part.contours[0].closed).toBe(true);
        expect(countType(part, 'C'), name).toBeGreaterThan(0);
        expectNoFlattening(part);
        expectAreaNear(oracleArea(part), total / 2, `${name}: половина C`);
        expectCubicStyle(part);
      }
      expectVerticesInclude(
        paths,
        worldLineHits(primitive, a, b).map((hit) => hit.point),
      );
      expect(paths.filter((part) => part.label === 'Топь')).toHaveLength(1);
    }
  });

  it('круглая path-заливка (A) под поворотом и отражением: строгие дуги', () => {
    for (const [name, matrix] of [
      ['поворот 30°', ROTATE_30],
      ['отражение по X', REFLECT_X],
      ['skew X', SKEW_X],
      ['равномерный масштаб', SCALE_UNIFORM],
    ] as const) {
      const primitive = {
        ...circlePath('sp_0000000011', 8, 8, 3, {
          role: 'water',
          label: 'Круг',
        }),
        matrix,
      };
      const { a, b, paths } = splitAtWorldCenter(primitive, matrix, name);
      const total = 9 * Math.PI * detOf(matrix);
      const expected = expectedWorldEllipse(matrix, 8, 8, 3, 3);
      for (const part of paths) {
        expect(countType(part, 'A')).toBeGreaterThan(0);
        expectNoFlattening(part);
        expectAreaNear(oracleArea(part), total / 2, `${name}: половина круга`);
        expectWorldEllipseArcs(part, expected);
      }
      expectVerticesInclude(
        paths,
        worldLineHits(primitive, a, b).map((hit) => hit.point),
      );
      expect(paths.filter((part) => part.label === 'Круг')).toHaveLength(1);
    }
  });
});
