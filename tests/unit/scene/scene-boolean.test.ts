import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  booleanOperation,
  canBoolean,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  mergePrimitives,
  primitiveBounds,
  subtractFromPrimitives,
  subtractPrimitives,
} from '@/lib/scene';

import {
  hasArcGeometry,
  shapeArea,
  squareWithCircle,
} from '@tests/support/boolean-result-shapes';
import {
  expectValidScene,
  pathArea,
  polygonShapeArea,
  rect,
} from '@tests/support/curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('булевы операции над сценой', () => {
  it('объединяет перекрывающиеся прямоугольники в один полигон', () => {
    const first = rect(2, 2, 2, 2);
    const second = { ...rect(3, 3, 2, 2, 'wall'), opacity: 0.5 };
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const merged = mergePrimitives(source, [first.id, second.id]);
    expect(merged).not.toBeNull();
    expect(merged!.primitives).toHaveLength(1);
    const result = merged!.primitives[0];
    expect(result.kind).toBe('polygon');
    expect(polygonShapeArea(result)).toBeCloseTo(7, 5);
    // Стиль берётся с верхней выбранной фигуры.
    expect(result).toMatchObject({ role: 'wall', opacity: 0.5 });
  });

  it('сливает соседние прямоугольники без перекрытия', () => {
    const first = rect(1, 1, 2, 2);
    const second = rect(3, 1, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const merged = mergePrimitives(source, [first.id, second.id])!;
    expect(merged.primitives).toHaveLength(1);
    expect(polygonShapeArea(merged.primitives[0])).toBeCloseTo(8, 5);
  });

  it('вычитает внутренний прямоугольник дыркой', () => {
    const base = rect(1, 1, 4, 4);
    const clip = rect(2, 2, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), clip);
    const result = subtractPrimitives(source, [base.id, clip.id])!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape.kind).toBe('polygon');
    if (shape.kind !== 'polygon') return;
    expect(shape.holes).toHaveLength(1);
    expect(polygonShapeArea(shape)).toBeCloseTo(12, 5);

    // Попадание в дырку не выбирает фигуру: это «вырезанная» область.
    expect(shape.holes?.[0].length).toBeGreaterThanOrEqual(3);
  });

  it('вычитание без пересечения оставляет базу, полное — удаляет фигуры', () => {
    const base = rect(1, 1, 3, 3);
    const far = rect(10, 10, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), far);
    const untouched = subtractPrimitives(source, [base.id, far.id])!;
    expect(polygonShapeArea(untouched.primitives[0])).toBeCloseTo(9, 5);

    const cover = rect(1, 1, 3, 3);
    const covered = addPrimitive(addPrimitive(scene(), base), cover);
    const empty = subtractPrimitives(covered, [base.id, cover.id])!;
    expect(empty.primitives).toHaveLength(0);
  });

  it('объединяет эллипс с прямоугольником в strict path с дугой', () => {
    const ellipse = makeEllipse(GRID, { x: 4, y: 4 }, { x: 8, y: 8 }, 'water')!;
    const square = rect(6, 6, 3, 3);
    const source = addPrimitive(addPrimitive(scene(), ellipse), square);
    const merged = mergePrimitives(source, [ellipse.id, square.id])!;
    expect(merged.primitives).toHaveLength(1);
    const shape = merged.primitives[0];
    // Круг r=2 (центр 6,6) и квадрат 6…9 пересекаются четвертью круга:
    // объединение = 4π + 9 − π = 9 + 3π. Дуга остаётся дугой (`A`), а не
    // 32-угольником; стиль — с верхнего квадрата.
    expect(shape.kind).toBe('path');
    if (shape.kind !== 'path') return;
    expect(shape).toMatchObject({ role: 'floor', fillRule: 'evenodd' });
    expect(hasArcGeometry(shape)).toBe(true);
    expect(
      shape.contours
        .flatMap((contour) => contour.segments)
        .some((segment) => segment.type === 'A'),
    ).toBe(true);
    expect(pathArea(shape)).toBeCloseTo(9 + 3 * Math.PI, 6);
    expect(primitiveBounds(shape)).toEqual({
      x: 4,
      y: 4,
      w: 5,
      h: 5,
    });
    expectValidScene(merged);
  });

  it('сохраняет остальные фигуры и z-order', () => {
    const bottom = rect(1, 1, 2, 2);
    const unrelated = rect(12, 1, 2, 2, 'water');
    const top = rect(2, 2, 2, 2);
    let source = addPrimitive(scene(), bottom);
    source = addPrimitive(source, unrelated);
    source = addPrimitive(source, top);
    const merged = mergePrimitives(source, [bottom.id, top.id])!;
    expect(merged.primitives).toHaveLength(2);
    expect(merged.primitives[0]).toMatchObject({ role: 'water' });
    expect(merged.primitives[1].kind).toBe('polygon');
  });

  it('не выполняет операции над линиями и при нехватке фигур', () => {
    const line = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 3 },
      ],
      'wall',
    );
    const source = addPrimitive(scene(), line);
    expect(canBoolean(source, [line.id])).toBe(false);
    expect(mergePrimitives(source, [line.id])).toBeNull();

    const single = rect(1, 1, 2, 2);
    const oneShape = addPrimitive(scene(), single);
    expect(canBoolean(oneShape, [single.id])).toBe(false);

    const polyline = {
      ...line,
      id: 'sp_AAAAAAAAAA',
      kind: 'polyline' as const,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ],
    };
    const other = rect(4, 4, 2, 2);
    const mixed = addPrimitive(addPrimitive(scene(), polyline), other);
    expect(canBoolean(mixed, [polyline.id, other.id])).toBe(false);
    expect(mergePrimitives(mixed, [polyline.id, other.id])).toBeNull();
  });
});

describe('booleanOperation: rich API, createdIds и причины отказа', () => {
  it('возвращает ok, createdIds и сцену на месте верхнего операнда', () => {
    const { source: baseSource, square, circle } = squareWithCircle();
    const extra = rect(16, 1, 2, 2, 'hazard');
    const source = addPrimitive(baseSource, extra);

    const result = booleanOperation(source, {
      kind: 'subtract',
      ids: [circle.id, square.id],
      baseId: square.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Результат встаёт на место верхнего операнда (круг), чужой прямоугольник
    // остаётся выше; createdIds — ровно новые фигуры.
    expect(result.createdIds).toHaveLength(1);
    expect(result.scene.primitives.map((primitive) => primitive.id)).toEqual([
      result.createdIds[0],
      extra.id,
    ]);
    const created = result.scene.primitives[0];
    expect(created).toMatchObject({ kind: 'path', role: 'water' });
    expect(hasArcGeometry(created)).toBe(true);
    expect(shapeArea(created)).toBeCloseTo(100 - 16 * Math.PI, 6);
    // Операнды удалены, исходная сцена не мутирована.
    expect(
      result.scene.primitives.some(
        (primitive) => primitive.id === square.id || primitive.id === circle.id,
      ),
    ).toBe(false);
    expect(source.primitives).toHaveLength(3);
    expectValidScene(result.scene);
  });

  it('merge игнорирует baseId и сохраняет порядок сцены', () => {
    const { source, square, circle } = squareWithCircle();
    const result = booleanOperation(source, {
      kind: 'merge',
      ids: [circle.id, square.id],
      baseId: circle.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.createdIds).toHaveLength(1);
    const created = result.scene.primitives[0];
    // Круг внутри квадрата: объединение — квадрат на 0.5, стиль верхнего круга.
    expect(created).toMatchObject({ kind: 'polygon', role: 'water' });
    expect(polygonShapeArea(created)).toBeCloseTo(100, 6);
    expectValidScene(result.scene);
  });

  it('отказ invalid_operands: мало/пропавшие/открытые/подпись/чужая база', () => {
    const base = rect(2, 2, 4, 4, 'floor');
    const clip = rect(3, 3, 4, 4, 'wall');
    const polyline = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ],
      'wall',
    );
    const label = makeLabel(GRID, { x: 2, y: 2 }, 'Zone');
    let source = addPrimitive(scene(), base);
    source = addPrimitive(source, clip);
    source = addPrimitive(source, polyline);
    source = addPrimitive(source, label);
    const before = JSON.stringify(source);
    const requests = [
      { kind: 'merge' as const, ids: [base.id] },
      { kind: 'merge' as const, ids: [] },
      { kind: 'merge' as const, ids: [base.id, base.id] },
      { kind: 'merge' as const, ids: [base.id, 'sp_MISSING000'] },
      { kind: 'merge' as const, ids: [base.id, polyline.id] },
      { kind: 'merge' as const, ids: [base.id, label.id] },
      {
        kind: 'subtract' as const,
        ids: [base.id, clip.id],
        baseId: 'sp_MISSING000',
      },
      {
        kind: 'subtract' as const,
        ids: [base.id, clip.id],
        baseId: polyline.id,
      },
      {
        kind: 'subtract' as const,
        ids: [base.id, clip.id, 'sp_MISSING000'],
        baseId: 'sp_MISSING000',
      },
      { kind: 'subtract' as const, ids: [base.id], baseId: base.id },
    ];
    for (const request of requests) {
      expect(booleanOperation(source, request)).toEqual({
        ok: false,
        reason: 'invalid_operands',
      });
    }
    // Отказ ничего не меняет в сцене; обёртки на тех же входах дают null.
    expect(JSON.stringify(source)).toBe(before);
    expect(mergePrimitives(source, [base.id, 'sp_MISSING000'])).toBeNull();
    expect(mergePrimitives(source, [base.id, polyline.id])).toBeNull();
    expect(
      subtractFromPrimitives(source, 'sp_MISSING000', [base.id, clip.id]),
    ).toBeNull();
  });

  it('пустой результат — ok с пустым createdIds и сценой без операндов', () => {
    const base = rect(2, 2, 4, 4, 'floor');
    const cover = rect(2, 2, 4, 4, 'water');
    const source = addPrimitive(addPrimitive(scene(), base), cover);
    const result = booleanOperation(source, {
      kind: 'subtract',
      ids: [base.id, cover.id],
      baseId: base.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.createdIds).toEqual([]);
    expect(result.scene.primitives).toHaveLength(0);
    expectValidScene(result.scene);
    // Обёртка на пустом результате отдаёт сцену, а не null: пустоту UI
    // определяет по отсутствию новых фигур (`isEmptyBooleanResult`).
    const wrapped = subtractPrimitives(source, [base.id, cover.id]);
    expect(wrapped).not.toBeNull();
    expect(wrapped!.primitives).toHaveLength(0);
    expectValidScene(wrapped!);
  });
});
