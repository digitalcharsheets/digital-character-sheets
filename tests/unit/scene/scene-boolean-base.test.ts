import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  canBoolean,
  isClosedPrimitive,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  mergePrimitives,
  subtractFromPrimitives,
  subtractPrimitives,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  hasArcGeometry,
  shapeArea,
  squareWithCircle,
  totalShapeArea,
} from '@tests/support/boolean-result-shapes';
import {
  expectValidScene,
  polygonShapeArea,
  rect,
  ringWithHole,
} from '@tests/support/curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('subtractFromPrimitives: база задаётся явно', () => {
  it('квадрат минус круг даёт path с дугой-дыркой, круг минус квадрат — пусто', () => {
    const { source, square, circle } = squareWithCircle();

    const squareMinusCircle = subtractFromPrimitives(source, square.id, [
      square.id,
      circle.id,
    ]);
    expect(squareMinusCircle).not.toBeNull();
    expect(squareMinusCircle!.primitives).toHaveLength(1);
    const withHole = squareMinusCircle!.primitives[0];
    // Квадрат 10×10 минус круг r=4: дырка остаётся дугами `A`, поэтому
    // результат — strict `path` (evenodd), а не 32-угольник с holes.
    expect(withHole.kind).toBe('path');
    if (withHole.kind !== 'path') return;
    expect(withHole.fillRule).toBe('evenodd');
    expect(withHole.contours).toHaveLength(2);
    const hole = withHole.contours[1];
    expect(
      hole.segments.filter((segment) => segment.type === 'A').length,
    ).toBeGreaterThanOrEqual(2);
    expect(hasArcGeometry(withHole)).toBe(true);
    // 100 − 16π ≈ 49.73; дуга не заменена хордами.
    expect(shapeArea(withHole)).toBeCloseTo(100 - 16 * Math.PI, 6);
    // Стиль — с верхней выбранной фигуры (круг, water).
    expect(withHole.role).toBe('water');
    expectValidScene(squareMinusCircle!);

    const circleMinusSquare = subtractFromPrimitives(source, circle.id, [
      square.id,
      circle.id,
    ]);
    expect(circleMinusSquare).not.toBeNull();
    // Круг целиком внутри квадрата: база съедена, новых фигур нет.
    expect(circleMinusSquare!.primitives).toHaveLength(0);
    expectValidScene(circleMinusSquare!);

    // Входная сцена не мутирована.
    expect(source.primitives).toHaveLength(2);
    expect(source.primitives.map((item) => item.id)).toEqual([
      square.id,
      circle.id,
    ]);
  });

  it('порядок ids не важен: геометрия всегда начинается с базы', () => {
    const square = rect(5, 1, 10, 10, 'floor');
    const circle = makeEllipse(
      GRID,
      { x: 6, y: 2 },
      { x: 14, y: 10 },
      'water',
    )!;
    const source = addPrimitive(addPrimitive(scene(), square), circle);

    const forward = subtractFromPrimitives(source, square.id, [
      square.id,
      circle.id,
    ])!;
    const reversed = subtractFromPrimitives(source, square.id, [
      circle.id,
      square.id,
    ])!;
    expect(forward.primitives).toHaveLength(1);
    expect(reversed.primitives).toHaveLength(1);
    expect(shapeArea(forward.primitives[0])).toBeCloseTo(
      shapeArea(reversed.primitives[0]),
      6,
    );
    expect(shapeArea(forward.primitives[0])).toBeCloseTo(100 - 16 * Math.PI, 6);
    expectValidScene(forward);
    expectValidScene(reversed);
  });

  it('при частичном перекрытии обе базы дают непустые, но разные фигуры', () => {
    // Квадрат 2…8 и эллипс 4…12×2…8: перекрытие — левая половина эллипса.
    const square = rect(2, 2, 6, 6, 'floor');
    const ellipse = makeEllipse(
      GRID,
      { x: 4, y: 2 },
      { x: 12, y: 8 },
      'water',
    )!;
    const source = addPrimitive(addPrimitive(scene(), square), ellipse);

    const squareMinusEllipse = subtractFromPrimitives(source, square.id, [
      square.id,
      ellipse.id,
    ])!;
    const ellipseMinusSquare = subtractFromPrimitives(source, ellipse.id, [
      square.id,
      ellipse.id,
    ])!;

    expect(squareMinusEllipse.primitives).toHaveLength(1);
    expect(ellipseMinusSquare.primitives).toHaveLength(1);
    // Эллипс 4×3 (площадь 12π) пересекает квадрат ровно левой половиной:
    // квадрат−эллипс = 36 − 6π, эллипс−квадрат = 6π (полуэллипс-дуга).
    const squareShape = squareMinusEllipse.primitives[0];
    expect(squareShape.kind).toBe('path');
    expect(hasArcGeometry(squareShape)).toBe(true);
    const ellipseShape = ellipseMinusSquare.primitives[0];
    expect(ellipseShape.kind).toBe('arc');
    if (ellipseShape.kind === 'arc') {
      expect(ellipseShape).toMatchObject({
        cx: 8,
        cy: 5,
        rx: 4,
        ry: 3,
        closed: true,
      });
    }
    const squareArea = totalShapeArea(squareMinusEllipse);
    const ellipseArea = totalShapeArea(ellipseMinusSquare);
    expect(squareArea).toBeCloseTo(36 - 6 * Math.PI, 5);
    expect(ellipseArea).toBeCloseTo(6 * Math.PI, 5);
    expect(ellipseArea).not.toBeCloseTo(squareArea, 0);
    expectValidScene(squareMinusEllipse);
    expectValidScene(ellipseMinusSquare);

    // Та же база при обратном порядке ids даёт тот же результат.
    const reversed = subtractFromPrimitives(source, square.id, [
      ellipse.id,
      square.id,
    ])!;
    expect(totalShapeArea(reversed)).toBeCloseTo(squareArea, 6);
    expectValidScene(reversed);
  });

  it('сохраняет дырки и выбирает базу выше по сцене, а не нижнюю', () => {
    // Кольцо 2…10 с дыркой 4…8 (площадь 48); клип 8…10×8…10 (площадь 4).
    const ring = ringWithHole('water');
    const clip = rect(8, 8, 2, 2, 'floor');
    // Клип лежит НИЖЕ кольца: старый subtractPrimitives вычитал бы из него.
    const source = addPrimitive(addPrimitive(scene(), clip), ring);

    const result = subtractFromPrimitives(source, ring.id, [ring.id, clip.id])!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape.kind).toBe('polygon');
    if (shape.kind !== 'polygon') return;
    expect(shape.holes?.length).toBeGreaterThanOrEqual(1);
    expect(polygonShapeArea(shape)).toBeCloseTo(44, 4);
    // Стиль берётся с верхней выбранной фигуры — кольца (water).
    expect(shape.role).toBe('water');
  });

  it('переносит стиль верхней фигуры и сохраняет z-order, как subtract', () => {
    const base = rect(1, 1, 4, 4, 'floor');
    const unrelated = rect(12, 1, 2, 2, 'water');
    const clip: SceneShapePrimitive = {
      ...rect(3, 3, 4, 4, 'wall'),
      opacity: 0.6,
      dash: true,
      dashSpacing: 3.5,
      label: 'Cut',
    };
    let source = addPrimitive(scene(), base);
    source = addPrimitive(source, unrelated);
    source = addPrimitive(source, clip);

    const fromBase = subtractFromPrimitives(source, base.id, [
      base.id,
      clip.id,
    ])!;
    const legacy = subtractPrimitives(source, [base.id, clip.id])!;

    for (const result of [fromBase, legacy]) {
      expect(result.primitives).toHaveLength(2);
      expect(result.primitives[0]).toMatchObject({ id: unrelated.id });
      expect(result.primitives[1]).toMatchObject({
        kind: 'polygon',
        role: 'wall',
        opacity: 0.6,
        dash: true,
        dashSpacing: 3.5,
        label: 'Cut',
      });
      expect(polygonShapeArea(result.primitives[1])).toBeCloseTo(12, 4);
    }
  });

  it('возвращает null при неверной базе, незамкнутой фигуре или нехватке ids', () => {
    const { source, square, circle } = squareWithCircle();
    const polyline = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ],
      'wall',
    );
    const twoPointPolygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ],
      'floor',
    );
    const withOpen = addPrimitive(
      addPrimitive(source, polyline),
      rect(10, 10, 2, 2, 'floor'),
    );

    // База не передана среди ids.
    expect(
      subtractFromPrimitives(source, square.id, [circle.id, 'sp_OTHER00000']),
    ).toBeNull();
    // База есть в ids, но её нет в сцене.
    expect(
      subtractFromPrimitives(source, 'sp_MISSING000', [
        square.id,
        circle.id,
        'sp_MISSING000',
      ]),
    ).toBeNull();
    // Меньше двух уникальных ids.
    expect(subtractFromPrimitives(source, square.id, [square.id])).toBeNull();
    expect(
      subtractFromPrimitives(source, square.id, [square.id, square.id]),
    ).toBeNull();
    expect(subtractFromPrimitives(source, square.id, [])).toBeNull();
    // Незамкнутая база или клип.
    expect(
      subtractFromPrimitives(withOpen, polyline.id, [polyline.id, square.id]),
    ).toBeNull();
    expect(
      subtractFromPrimitives(withOpen, square.id, [square.id, polyline.id]),
    ).toBeNull();
    // Полигон из двух точек — не замкнутая фигура.
    expect(isClosedPrimitive(twoPointPolygon)).toBe(false);
    expect(
      subtractFromPrimitives(withOpen, twoPointPolygon.id, [
        twoPointPolygon.id,
        square.id,
      ]),
    ).toBeNull();
    // Подпись не участвует в булевых операциях.
    const label = makeLabel(GRID, { x: 2, y: 2 }, 'Zone');
    const withLabel = addPrimitive(source, label);
    expect(isClosedPrimitive(label)).toBe(false);
    expect(
      subtractFromPrimitives(withLabel, label.id, [label.id, square.id]),
    ).toBeNull();
    expect(
      subtractFromPrimitives(withLabel, square.id, [square.id, label.id]),
    ).toBeNull();
  });

  it('isClosedPrimitive отличает замкнутые фигуры от линий и подписей', () => {
    const label = makeLabel(GRID, { x: 1, y: 1 }, 'Text');
    const polyline = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ],
      'wall',
    );
    expect(isClosedPrimitive(rect(1, 1, 2, 2))).toBe(true);
    expect(
      isClosedPrimitive(
        makeEllipse(GRID, { x: 1, y: 1 }, { x: 4, y: 4 }, 'water')!,
      ),
    ).toBe(true);
    expect(
      isClosedPrimitive(
        makePolygon(
          [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 3 },
          ],
          'floor',
        ),
      ),
    ).toBe(true);
    expect(isClosedPrimitive(polyline)).toBe(false);
    expect(isClosedPrimitive(label)).toBe(false);
  });
});

describe('старые булевы операции не изменились', () => {
  it('subtractPrimitives по-прежнему вычитает из нижней по сцене', () => {
    const { source, square, circle } = squareWithCircle();
    // ids в обратном порядке: сортировка по сцене всё равно берёт квадрат.
    const legacy = subtractPrimitives(source, [circle.id, square.id])!;
    expect(legacy.primitives).toHaveLength(1);
    const shape = legacy.primitives[0];
    expect(shape.kind).toBe('path');
    if (shape.kind !== 'path') return;
    expect(shape.contours).toHaveLength(2);
    expect(hasArcGeometry(shape)).toBe(true);
    expect(shapeArea(shape)).toBeCloseTo(100 - 16 * Math.PI, 6);
    expect(shape.role).toBe('water');
    expectValidScene(legacy);
  });

  it('subtractFromPrimitives без baseId повторяет старый subtractPrimitives', () => {
    const { source, square, circle } = squareWithCircle();
    const fallback = subtractFromPrimitives(source, undefined, [
      circle.id,
      square.id,
    ])!;
    expect(fallback.primitives).toHaveLength(1);
    const shape = fallback.primitives[0];
    expect(shape.kind).toBe('path');
    if (shape.kind !== 'path') return;
    // Как subtractPrimitives: база — нижняя выбранная (квадрат), дырка — круг.
    expect(shape.contours).toHaveLength(2);
    expect(shapeArea(shape)).toBeCloseTo(100 - 16 * Math.PI, 6);
    expectValidScene(fallback);
    // Пустая строка — уже «база не найдена», а не старый режим.
    expect(
      subtractFromPrimitives(source, '', [square.id, circle.id]),
    ).toBeNull();
  });

  it('mergePrimitives не зависит от порядка ids и сохраняет стиль верхней', () => {
    const { source, square, circle } = squareWithCircle();
    const forward = mergePrimitives(source, [square.id, circle.id])!;
    const reversed = mergePrimitives(source, [circle.id, square.id])!;
    expect(forward.primitives).toHaveLength(1);
    expect(reversed.primitives).toHaveLength(1);
    // Круг внутри квадрата: объединение равно квадрату (площадь 100).
    expect(polygonShapeArea(forward.primitives[0])).toBeCloseTo(100, 4);
    expect(polygonShapeArea(reversed.primitives[0])).toBeCloseTo(100, 4);
    expect(forward.primitives[0]).toMatchObject({ role: 'water' });
    expect(canBoolean(source, [square.id, circle.id])).toBe(true);
  });
});
