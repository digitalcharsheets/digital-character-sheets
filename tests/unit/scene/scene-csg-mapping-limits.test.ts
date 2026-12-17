import { describe, expect, it } from 'vitest';

import { countPrimitivePoints, curveComponentsArea } from '@/lib/scene';
import { mapCsgComponents } from '@/lib/scene/ops/csg/mapping';
import type { CsgStyle } from '@/lib/scene/ops/csg/types';

import {
  arcChordLoop,
  arcPrimitive,
  circle,
  DECOR_BASE,
  DECOR_STYLE,
  ellipseShape,
  expectFailure,
  expectStrictScene,
  holedSquareComponent,
  lineLoop,
  mapOptions,
  mapOrThrow,
  mappedArea,
  offGridLongLoop,
  P,
  rect,
  shapeOf,
  single,
  squarePerimeterLoop,
  subtractComponents,
  totalMappedArea,
  unionComponents,
  withoutIds,
} from '@tests/support/csg-mapping-shapes';

/**
 * Маппинг CSG: z-order по площади, `label` только у крупнейшей части, стиль
 * у всех, лимиты polygon/path/сцены без прореживания и причины отказа
 * (`limit`/`degenerate`/`numeric`). Типы примитивов — в
 * `scene-csg-mapping.test.ts`.
 */

describe('CSG mapping: порядок, стиль, лимиты и ошибки', () => {
  it('несколько компонент: z-order по площади, label только у крупнейшей', () => {
    const components = unionComponents(
      rect(1, 1, 6, 6),
      rect(10, 2, 4, 4),
      circle(18, 8, 2),
      arcPrimitive(20, 12, 2, 2, 0, 180),
    );
    expect(components).toHaveLength(4);
    const primitives = mapOrThrow(components, { style: DECOR_STYLE });
    expect(primitives.map((primitive) => primitive.kind)).toEqual([
      'polygon',
      'polygon',
      'ellipse',
      'arc',
    ]);
    expect(primitives[0].label).toBe('Зал');
    for (const primitive of primitives.slice(1)) {
      expect(primitive.label).toBeUndefined();
    }
    for (const primitive of primitives)
      expect(primitive).toMatchObject(DECOR_BASE);
    expect(mappedArea(primitives[0])).toBeCloseTo(36, 9);
    expect(mappedArea(primitives[1])).toBeCloseTo(16, 9);
    expect(mappedArea(primitives[2])).toBeCloseTo(4 * Math.PI, 9);
    expect(mappedArea(primitives[3])).toBeCloseTo(2 * Math.PI, 9);
    expect(totalMappedArea(primitives)).toBeCloseTo(
      curveComponentsArea(components),
      6,
    );
    expect(new Set(primitives.map((primitive) => primitive.id)).size).toBe(4);
    expectStrictScene(primitives);
    // Порядок входа не влияет: сортировка по площади, а не по порядку S0.
    const reversed = mapOrThrow([...components].reverse(), {
      style: DECOR_STYLE,
    });
    expect(withoutIds(reversed)).toEqual(withoutIds(primitives));
  });

  it('канонический старт петель: минимальная вершина и независимость от порядка операндов', () => {
    const direct = mapOrThrow(
      unionComponents(rect(2, 2, 6, 6), rect(5, 5, 5, 5)),
    );
    const swapped = mapOrThrow(
      unionComponents(rect(5, 5, 5, 5), rect(2, 2, 6, 6)),
    );
    expect(withoutIds(swapped)).toEqual(withoutIds(direct));
    const polygon = shapeOf(direct[0], 'polygon');
    const smallest = polygon.points.reduce((best, point) =>
      point.x < best.x || (point.x === best.x && point.y < best.y)
        ? point
        : best,
    );
    expect(polygon.points[0]).toEqual(smallest);
    expect(polygon.points[0]).toEqual({ x: 2, y: 2 });

    // Петля path, начатая не с минимальной вершины: старт поворачивается к
    // (2.1, 3.2), порядок обхода и типы сохраняются.
    const loop = lineLoop([
      P(5.1, 2.2),
      P(8.1, 2.2),
      P(8.1, 6.2),
      P(2.1, 6.2),
      P(2.1, 3.2),
    ]);
    const shape = shapeOf(mapOrThrow([single(loop)])[0], 'path');
    const contour = shape.contours[0];
    expect(contour.start).toEqual({ x: 2.1, y: 3.2 });
    expect(contour.segments[0]).toMatchObject({ type: 'L', x: 5.1, y: 2.2 });
    expect(contour.segments[contour.segments.length - 1]).toMatchObject({
      type: 'L',
      x: 2.1,
      y: 3.2,
    });

    // Дырка канонизируется так же: первая вершина — минимальная.
    const holed = shapeOf(
      mapOrThrow(subtractComponents(rect(2, 2, 10, 10), rect(5, 5, 3, 3)))[0],
      'polygon',
    );
    expect(holed.points[0]).toEqual({ x: 2, y: 2 });
    expect(holed.holes?.[0]?.[0]).toEqual({ x: 5, y: 5 });

    // path с A: старт — минимальная вершина, и порядок операндов не влияет.
    const circleFirst = mapOrThrow(
      unionComponents(circle(9, 8, 3), rect(6, 6, 6, 4)),
    );
    const rectFirst = mapOrThrow(
      unionComponents(rect(6, 6, 6, 4), circle(9, 8, 3)),
    );
    expect(withoutIds(rectFirst)).toEqual(withoutIds(circleFirst));
    const pathShape = shapeOf(circleFirst[0], 'path');
    const pathContour = pathShape.contours[0];
    const vertices = [
      pathContour.start,
      ...pathContour.segments.map((segment) => ({
        x: segment.x,
        y: segment.y,
      })),
    ];
    const smallestVertex = vertices.reduce((best, point) =>
      point.x < best.x || (point.x === best.x && point.y < best.y)
        ? point
        : best,
    );
    expect(pathContour.start).toEqual(smallestVertex);
  });

  it('равные площади: порядок по bbox/началу, геометрия детерминирована', () => {
    const components = unionComponents(rect(1, 1, 4, 4), rect(10, 5, 4, 4));
    const style: CsgStyle = { role: 'floor', opacity: 1, label: 'Плита' };
    const first = mapOrThrow(components, { style });
    const second = mapOrThrow(components, { style });
    const reversed = mapOrThrow([...components].reverse(), { style });
    expect(withoutIds(first)).toEqual(withoutIds(second));
    expect(withoutIds(reversed)).toEqual(withoutIds(first));
    expect(first[0].label).toBe('Плита');
    expect(first[1].label).toBeUndefined();
    const left = shapeOf(first[0], 'polygon').points;
    const right = shapeOf(first[1], 'polygon').points;
    expect(Math.min(...left.map((point) => point.x))).toBe(1);
    expect(Math.min(...right.map((point) => point.x))).toBe(10);
    expectStrictScene(first);
  });

  it('пустой набор компонент → ok без примитивов', () => {
    expect(mapCsgComponents([], mapOptions())).toEqual({
      ok: true,
      primitives: [],
    });
    expect(
      mapCsgComponents([], mapOptions({ maxPrimitives: 0, maxPoints: 0 })),
    ).toEqual({
      ok: true,
      primitives: [],
    });
  });

  it('полигон: 64 вершины → polygon, 65 → path L (без прореживания)', () => {
    const atLimit = mapOrThrow([single(squarePerimeterLoop(64))]);
    const polygon = shapeOf(atLimit[0], 'polygon');
    expect(polygon.points).toHaveLength(64);
    expect(countPrimitivePoints(polygon)).toBe(64);
    expect(mappedArea(polygon)).toBeCloseTo(81, 9);
    expectStrictScene(atLimit);

    const overLimit = mapOrThrow([single(squarePerimeterLoop(65))]);
    const path = shapeOf(overLimit[0], 'path');
    expect(path.contours[0].segments).toHaveLength(65);
    expect(
      path.contours[0].segments.every((segment) => segment.type === 'L'),
    ).toBe(true);
    expect(countPrimitivePoints(path)).toBe(65);
    expect(mappedArea(path)).toBeCloseTo(81, 9);
    expectStrictScene(overLimit);
  });

  it('path: 256 сегментов → ok, 257 → limit; maxPoints учитывает path', () => {
    const atLimit = mapOrThrow([single(offGridLongLoop(256))]);
    const path = shapeOf(atLimit[0], 'path');
    expect(path.contours[0].segments).toHaveLength(256);
    expect(countPrimitivePoints(path)).toBe(256);
    expect(mappedArea(path)).toBeCloseTo(200, 9);
    expectStrictScene(atLimit);

    expectFailure(
      mapCsgComponents([single(offGridLongLoop(257))], mapOptions()),
      'limit',
    );
    expectFailure(
      mapCsgComponents(
        [single(offGridLongLoop(256))],
        mapOptions({ maxPoints: 255 }),
      ),
      'limit',
    );
    expect(
      mapOrThrow([single(offGridLongLoop(256))], { maxPoints: 256 }),
    ).toHaveLength(1);
  });

  it('path: 32 контура → ok, 33 → limit', () => {
    const atLimit = mapOrThrow([holedSquareComponent(31)]);
    const path = shapeOf(atLimit[0], 'path');
    expect(path.contours).toHaveLength(32);
    expect(countPrimitivePoints(path)).toBe(4 + 31 * 4);
    expect(mappedArea(path)).toBeCloseTo(200 - 31 * 0.25, 9);
    expectStrictScene(atLimit);

    expectFailure(
      mapCsgComponents([holedSquareComponent(32)], mapOptions()),
      'limit',
    );
  });

  it('лимиты сцены: maxPrimitives и maxPoints → limit', () => {
    const components = unionComponents(rect(1, 1, 4, 4), circle(18, 8, 2));
    expect(components).toHaveLength(2);
    expectFailure(
      mapCsgComponents(components, mapOptions({ maxPrimitives: 1 })),
      'limit',
    );
    const primitives = mapOrThrow(components, {
      maxPrimitives: 2,
      maxPoints: 8,
    });
    expect(primitives).toHaveLength(2);
    expect(
      primitives.map((primitive) => countPrimitivePoints(primitive)),
    ).toEqual([4, 4]);
    expectFailure(
      mapCsgComponents(components, mapOptions({ maxPoints: 7 })),
      'limit',
    );
    expectFailure(
      mapCsgComponents(components, mapOptions({ maxPoints: 0 })),
      'limit',
    );
  });

  it('матрица операндов S0: union/difference проходят strict и сохраняют площадь', () => {
    const operands = [
      rect(2, 2, 8, 6),
      circle(7, 7, 3),
      ellipseShape(9, 8, 4, 2),
      arcPrimitive(8, 8, 4, 4, 0, 180),
      rect(5, 4, 6, 8),
      circle(9, 6, 2),
    ];
    let mapped = 0;
    for (let a = 0; a < operands.length; a += 1) {
      for (let b = a + 1; b < operands.length; b += 1) {
        const variants = [
          unionComponents(operands[a], operands[b]),
          subtractComponents(operands[a], operands[b]),
          subtractComponents(operands[b], operands[a]),
        ];
        for (const components of variants) {
          if (components.length === 0) continue;
          const primitives = mapOrThrow(components);
          expect(primitives).toHaveLength(components.length);
          expect(totalMappedArea(primitives)).toBeCloseTo(
            curveComponentsArea(components),
            5,
          );
          expectStrictScene(primitives);
          mapped += 1;
        }
      }
    }
    expect(mapped).toBeGreaterThan(20);
  });

  it('ошибки: numeric и degenerate (незамкнуто, нулевая площадь, невыразимо)', () => {
    const numeric = single(
      lineLoop([P(Number.NaN, 2), P(6, 2), P(6, 6), P(2, 6)]),
    );
    expectFailure(mapCsgComponents([numeric], mapOptions()), 'numeric');

    const closed = lineLoop([P(2, 2), P(6, 2), P(6, 6), P(2, 6)]);
    expectFailure(
      mapCsgComponents(
        [single({ segments: closed.segments.slice(0, 3) })],
        mapOptions(),
      ),
      'degenerate',
    );
    expectFailure(
      mapCsgComponents(
        [single(lineLoop([P(2, 2), P(6, 2), P(10, 2)]))],
        mapOptions(),
      ),
      'degenerate',
    );
    expectFailure(
      mapCsgComponents(
        [single(lineLoop([P(2, 2), P(2, 2), P(6, 2), P(6, 6)]))],
        mapOptions(),
      ),
      'degenerate',
    );
    // Дуга, полный эллипс которой выходит за сетку: ни arc, ни path невалидны.
    expectFailure(
      mapCsgComponents(
        [single(arcChordLoop(1, 8, 3, 2, 0, Math.PI / 2))],
        mapOptions(),
      ),
      'degenerate',
    );
  });
});
