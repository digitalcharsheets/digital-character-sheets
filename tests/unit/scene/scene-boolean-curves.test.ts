import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  makeEllipse,
  mergePrimitives,
  subtractFromPrimitives,
} from '@/lib/scene';

import {
  BLOB_SQUARE,
  cubicPath,
  exactShapeArea,
  hasArcGeometry,
  hasCubicGeometry,
  pathSegmentTypes,
  shapeArea,
  singleClosedPath,
} from '@tests/support/boolean-result-shapes';
import {
  arc,
  expectValidScene,
  pathArea,
  paths,
  point,
  polygonShapeArea,
  rect,
  sceneWith,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Boolean с `arc`, `path` и смешанными операндами: точный CSG (L/A/C). Дуги
 * и кубики остаются строгими (`arc`/`ellipse` или `A`/`C` внутри `path`),
 * 32-угольников и L-подмены нет: полукруг с внутренним прямоугольником
 * схлопывается обратно в `arc`, круг с внутренней дугой — в `ellipse`,
 * прямоугольник−дуга даёт `polygon`, когда граница вырождается в прямые на
 * 0.5, а `path` с кубиками сохраняет C-сегменты (см. также
 * `scene-boolean-cubic.test.ts`).
 */

describe('Boolean: arc на точном CSG', () => {
  it('объединяет closed arc с прямоугольником внутри: остаётся arc', () => {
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
    const result = merged.primitives[0];
    // Заливка — с верхнего операнда (прямоугольник), подписи у него нет.
    // Полукруг целиком содержит прямоугольник, поэтому маппинг сохраняет
    // исходную дугу строгим `arc`, а не `path` из L.
    expect(result.kind).toBe('arc');
    if (result.kind !== 'arc') return;
    expect(result).toMatchObject({
      role: 'floor',
      closed: true,
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
    });
    expect(result.start).toBeCloseTo(0, 6);
    expect(result.end).toBeCloseTo(180, 6);
    expect(result.label).toBeUndefined();
    expect(shapeArea(result)).toBeCloseTo(8 * Math.PI, 6);
    expectValidScene(merged);
  });

  it('объединяет closed arc с касающимся прямоугольником: path с A', () => {
    // Верхняя половина круга r=4 (y 4…8) и прямоугольник 6…10 × 8…12
    // касаются по отрезку y=8 — объединение связно, граница изогнутая.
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
    const parts = paths(merged);
    expect(parts).toHaveLength(1);
    const result = parts[0];
    expect(result).toMatchObject({ role: 'wall', fillRule: 'evenodd' });
    expect(result.contours).toHaveLength(1);
    expect(hasArcGeometry(result)).toBe(true);
    // π·16/2 ≈ 25.13 + 16 ≈ 41.13.
    expect(pathArea(result)).toBeCloseTo(16 + 8 * Math.PI, 5);
    expectValidScene(merged);
  });

  it('вычитает closed arc из прямоугольника: остаётся polygon на 0.5', () => {
    // Круг r=3 в (14,4), нижняя половина y 4…7; прямоугольник 12…16 × 2…6.
    // Нижняя половина прямоугольника (y 4…6) целиком внутри дуги → остаётся
    // верхняя полоса 12…16 × 2…4 площадью 8: границы прямые и на 0.5, поэтому
    // маппинг отдаёт компактный `polygon`, а не `path`.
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
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape).toMatchObject({
      kind: 'polygon',
      role: 'water',
      label: 'Дуга',
      dash: true,
    });
    expect(polygonShapeArea(shape)).toBeCloseTo(8, 6);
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
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const shape = parts[0];
    expect(shape).toMatchObject({ role: 'hazard', label: 'Колодец' });
    expect(shape.contours).toHaveLength(2);
    expect(hasArcGeometry(shape)).toBe(true);
    // Полукруг 8π минус квадрат 4.
    expect(pathArea(shape)).toBeCloseTo(8 * Math.PI - 4, 5);
    expectValidScene(result);
  });

  it('в смешанной операции круг с внутренней дугой схлопывается в ellipse', () => {
    // Круг r=4 (old ellipse) + маленькая closed arc внутри: объединение равно
    // кругу, а его bbox на 0.5 — строгий `ellipse` (не 32-угольник и не path).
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
    expect(merged.primitives).toHaveLength(1);
    const shape = merged.primitives[0];
    expect(shape.kind).toBe('ellipse');
    if (shape.kind !== 'ellipse') return;
    expect(shape).toMatchObject({
      role: 'hazard',
      label: 'Капля',
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
    });
    expect(shapeArea(shape)).toBeCloseTo(16 * Math.PI, 6);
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

  it('пустой результат вычитания дуги даёт сцену без операндов', () => {
    // Нижняя половина круга r=3 (x 5…11, y 8…11) целиком в прямоугольнике:
    // пустой результат легален — операнды удалены, новых фигур нет.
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
    const result = subtractFromPrimitives(source, inner.id, [
      inner.id,
      cover.id,
    ]);
    expect(result).not.toBeNull();
    expect(result!.primitives).toHaveLength(0);
    expectValidScene(result!);
    expect(source.primitives).toHaveLength(2);
  });

  it('path с кубиками идёт точным CSG: строгие C, а не L-ломаная', () => {
    // Замкнутый Catmull-Rom-блоб 2…8 (4 C) и квадрат 5…11 × 5…11: результат —
    // path из 4 C и 4 L, без уплотнения в ломаную и без снапа. Квадрат
    // накрывает правую нижнюю четверть симметричного блоба.
    const curve = cubicPath(BLOB_SQUARE, {
      role: 'water',
      label: 'Кривая',
    });
    const block = rect(5, 5, 6, 6, 'hazard');
    const source = sceneWith(curve, block);
    expect(canBoolean(source, [curve.id, block.id])).toBe(true);
    const merged = mergePrimitives(source, [curve.id, block.id])!;
    expect(merged).not.toBeNull();
    const shape = singleClosedPath(merged);
    expect(shape).toMatchObject({ role: 'hazard', fillRule: 'evenodd' });
    expect(shape.label).toBeUndefined();
    expect(shape.contours).toHaveLength(1);
    expect(hasCubicGeometry(shape)).toBe(true);
    const types = pathSegmentTypes(shape);
    expect(types.filter((type) => type === 'C')).toHaveLength(4);
    expect(types.filter((type) => type === 'L')).toHaveLength(4);
    expect(types).not.toContain('A');
    // Полностью сохранившиеся исходные кубики Catmull-Rom: боковые стороны
    // блоба остались C-сегментами, а не хордами.
    const segments = shape.contours[0].segments;
    expect(segments[0]).toEqual({
      type: 'C',
      c1x: 1,
      c1y: 3,
      c2x: 1,
      c2y: 7,
      x: 2,
      y: 8,
    });
    expect(segments[segments.length - 1]).toEqual({
      type: 'C',
      c1x: 7,
      c1y: 1,
      c2x: 3,
      c2y: 1,
      x: 2,
      y: 2,
    });
    // Площадь: блоб 49.2 + квадрат 36 − квадрант блоба 12.3 = 72.9.
    const blobArea = exactShapeArea(curve);
    expect(blobArea).toBeCloseTo(49.2, 9);
    const expected = blobArea + 36 - blobArea / 4;
    expect(expected).toBeCloseTo(72.9, 9);
    expect(exactShapeArea(shape)).toBeCloseTo(expected, 7);
    // Ядро S0 считает площадь результата независимо от Грина — согласно.
    expect(pathArea(shape)).toBeCloseTo(expected, 5);
    expect(exactShapeArea(shape)).toBeGreaterThan(blobArea);
    expect(exactShapeArea(shape)).toBeLessThan(blobArea + 36);
    expectValidScene(merged);
  });
});
