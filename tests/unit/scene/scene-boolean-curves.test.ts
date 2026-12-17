import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  makeEllipse,
  makePath,
  mergePrimitives,
  subtractFromPrimitives,
} from '@/lib/scene';

import {
  arc,
  expectPathResult,
  expectValidScene,
  pathArea,
  paths,
  point,
  rect,
  sceneWith,
  singlePathResult,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Временный Boolean с `arc` и смешанными операндами: круг-дуга не
 * превращается в 32-угольник, результат — off-grid `path` из `L`-контуров
 * (части — отдельные `path`), дырки — внутренние контуры. Лимиты
 * (256 сегментов/32 контура/600 бюджета) проверяются с упрощением.
 */

describe('временный Boolean: arc', () => {
  it('объединяет closed arc с прямоугольником внутри в один path', () => {
    // Нижняя половина круга r=4: x 4…12, y 8…12; прямоугольник 7…9 × 8.5…10
    // целиком внутри неё.
    const half = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
      role: 'water',
      label: 'Лужа',
    });
    const inside = rect(7, 8.5, 2, 1.5, 'floor');
    const merged = mergePrimitives(sceneWith(half, inside), [
      half.id,
      inside.id,
    ])!;
    expect(merged).not.toBeNull();
    expect(merged.primitives).toHaveLength(1);
    const result = expectPathResult(merged.primitives[0]);
    // Заливка — с верхнего операнда (прямоугольник), подписи у него нет.
    expect(result.role).toBe('floor');
    expect(result.label).toBeUndefined();
    expect(result.contours).toHaveLength(1);
    // Полукруг π·4²/2 ≈ 25.13; уплотнение снимает доли клетки.
    expect(pathArea(result)).toBeGreaterThan(24.8);
    expect(pathArea(result)).toBeLessThan(25.3);
    // Дуга уплотнена, а не 32-угольник: вершин на полуокружности больше 16.
    expect(result.contours[0].segments.length).toBeGreaterThan(16);
    expectValidScene(merged);
  });

  it('объединяет closed arc с касающимся прямоугольником', () => {
    // Верхняя половина круга r=4 (y 4…8) и прямоугольник 6…10 × 8…12
    // касаются по отрезку y=8 — объединение связно.
    const half = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 180,
      end: 360,
      closed: true,
    });
    const below = rect(6, 8, 4, 4, 'wall');
    const merged = mergePrimitives(sceneWith(half, below), [
      half.id,
      below.id,
    ])!;
    expect(paths(merged)).toHaveLength(1);
    const result = expectPathResult(paths(merged)[0]);
    expect(result.contours).toHaveLength(1);
    // π·16/2 ≈ 25.13 + 16 ≈ 41.13.
    expect(pathArea(result)).toBeGreaterThan(40.6);
    expect(pathArea(result)).toBeLessThan(41.4);
    expectValidScene(merged);
  });

  it('вычитает closed arc из прямоугольника: стиль и подпись с верхней дуги', () => {
    // Круг r=3 в (14,4), нижняя половина y 4…7; прямоугольник 12…16 × 2…6.
    // Нижняя половина прямоугольника (y 4…6) целиком внутри дуги → остаётся
    // верхняя полоса 12…16 × 2…4 площадью 8.
    const base = rect(12, 2, 4, 4, 'floor');
    const clip = arc({
      cx: 14,
      cy: 4,
      rx: 3,
      ry: 3,
      start: 0,
      end: 180,
      closed: true,
      role: 'water',
      label: 'Дуга',
      dash: true,
    });
    const result = subtractFromBase(base, clip)!;
    const shape = singlePathResult(result);
    expect(shape).toMatchObject({
      role: 'water',
      label: 'Дуга',
      dash: true,
    });
    expect(shape.contours).toHaveLength(1);
    expect(pathArea(shape)).toBeCloseTo(8, 3);
    expectValidScene(result);
  });

  it('вычитает прямоугольник из closed arc: дырка внутренним контуром', () => {
    // Нижняя половина круга r=4 (y 8…12); квадрат 8…10 × 8.5…10.5 строго
    // внутри (не касается хорды y=8, иначе вырез открылся бы наружу).
    const base = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
      role: 'water',
    });
    const clip = {
      ...rect(8, 8.5, 2, 2, 'hazard'),
      label: 'Колодец',
    };
    const result = subtractFromBase(base, clip)!;
    const shape = singlePathResult(result);
    expect(shape).toMatchObject({ role: 'hazard', label: 'Колодец' });
    expect(shape.contours).toHaveLength(2);
    expect(pathArea(shape)).toBeGreaterThan(20.7);
    expect(pathArea(shape)).toBeLessThan(21.3);
    expectValidScene(result);
  });

  it('в смешанной операции старый эллипс тоже уплотняется адаптивно', () => {
    // Эллипс r=4 (old ellipse) + маленькая closed arc внутри: результат — не
    // 32-угольник, а адаптивное уплотнение (больше 32 вершин).
    const ellipse = makeEllipse(GRID, point(4, 4), point(12, 12), 'water')!;
    const drop = arc({
      cx: 8,
      cy: 8,
      rx: 1,
      ry: 1,
      start: 0,
      end: 180,
      closed: true,
      label: 'Капля',
      role: 'hazard',
    });
    const merged = mergePrimitives(sceneWith(ellipse, drop), [
      ellipse.id,
      drop.id,
    ])!;
    const shape = singlePathResult(merged);
    expect(shape).toMatchObject({ role: 'hazard', label: 'Капля' });
    expect(shape.contours).toHaveLength(1);
    // Полный круг r=4: 38 вершин адаптивного уплотнения против 32 у старого.
    expect(shape.contours[0].segments.length).toBeGreaterThanOrEqual(35);
    // Площадь π·4² ≈ 50.27 с небольшой стрелкой уплотнения.
    expect(pathArea(shape)).toBeGreaterThan(49.9);
    expect(pathArea(shape)).toBeLessThan(50.6);
    expectValidScene(merged);
  });

  it('open arc не участвует в булевых операциях', () => {
    const open = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: false,
      role: 'wall',
    });
    const closed = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    const source = sceneWith(closed, open);
    expect(canBoolean(source, [closed.id, open.id])).toBe(false);
    expect(mergePrimitives(source, [closed.id, open.id])).toBeNull();
    expect(
      subtractFromPrimitives(source, closed.id, [closed.id, open.id]),
    ).toBeNull();
  });

  it('пустой результат вычитания дуги даёт null', () => {
    // Нижняя половина круга r=3 (x 5…11, y 8…11) целиком в прямоугольнике.
    const inner = arc({
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 0,
      end: 180,
      closed: true,
    });
    const cover = rect(4, 8, 8, 6, 'floor');
    const source = sceneWith(inner, cover);
    expect(canBoolean(source, [inner.id, cover.id])).toBe(true);
    expect(
      subtractFromPrimitives(source, inner.id, [inner.id, cover.id]),
    ).toBeNull();
    expect(source.primitives).toHaveLength(2);
  });

  it('v7 path с кубиками уплотняется в L-контуры, а не остаётся C', () => {
    const curve = makePath(
      GRID,
      [point(2, 2), point(8, 2), point(8, 8), point(2, 8)],
      { role: 'water', closed: true, label: 'Кривая' },
    );
    const block = rect(5, 5, 6, 6, 'hazard');
    const merged = mergePrimitives(sceneWith(curve, block), [
      curve.id,
      block.id,
    ])!;
    const shape = singlePathResult(merged);
    expect(shape).toMatchObject({ role: 'hazard' });
    expect(shape.label).toBeUndefined();
    // Кривая Catmull-Rom сглажена: вершины off-grid, площадь меньше 36+36−9.
    expect(pathArea(shape)).toBeGreaterThan(40);
    expect(shape.contours[0].segments.length).toBeGreaterThan(20);
    expectValidScene(merged);
  });
});
