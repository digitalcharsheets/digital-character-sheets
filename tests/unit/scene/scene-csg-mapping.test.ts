import { describe, expect, it } from 'vitest';

import { countPrimitivePoints, curveComponentsArea } from '@/lib/scene';
import type { CsgStyle } from '@/lib/scene/ops/csg/types';

import {
  arcChordLoop,
  arcPrimitive,
  arcSegment,
  blobLoop,
  circle,
  DECOR_STYLE,
  deg,
  ellipseLoop,
  ellipseShape,
  expectStrictScene,
  lineLoop,
  mapOrThrow,
  mappedArea,
  P,
  rad,
  rect,
  shapeOf,
  single,
  subtractComponents,
  teardropLoop,
  totalMappedArea,
  unionComponents,
} from '@tests/support/csg-mapping-shapes';

/**
 * Маппинг компонент CSG в примитивы v7: выбор polygon/ellipse/arc/path,
 * округление только точных 0.5, off-grid → path, сохранение площади и
 * strict-валидация. Порядок, стиль, лимиты и ошибки — в
 * `scene-csg-mapping-limits.test.ts`.
 */

describe('CSG mapping: выбор типа примитива', () => {
  it('rect ∪ rect → polygon на 0.5; стиль и подпись переносятся', () => {
    const components = unionComponents(rect(2, 2, 6, 6), rect(5, 5, 5, 5));
    expect(components).toHaveLength(1);
    const primitives = mapOrThrow(components, { style: DECOR_STYLE });
    const shape = shapeOf(primitives[0], 'polygon');
    expect(shape.points).toHaveLength(8);
    expect(
      shape.points.every(
        (point) =>
          Number.isInteger(point.x * 2) && Number.isInteger(point.y * 2),
      ),
    ).toBe(true);
    expect(mappedArea(shape)).toBeCloseTo(52, 9);
    expect(shape.holes).toBeUndefined();
    expect(shape).toMatchObject(DECOR_STYLE);
    expect(countPrimitivePoints(shape)).toBe(8);
    expectStrictScene(primitives);
  });

  it('rect − rect → polygon с дыркой (holes)', () => {
    const components = subtractComponents(rect(2, 2, 10, 10), rect(5, 5, 3, 3));
    expect(components[0].holes).toHaveLength(1);
    const primitives = mapOrThrow(components);
    const shape = shapeOf(primitives[0], 'polygon');
    expect(shape.points).toHaveLength(4);
    expect(shape.holes?.[0]).toHaveLength(4);
    expect(mappedArea(shape)).toBeCloseTo(91, 9);
    expect(countPrimitivePoints(shape)).toBe(8);
    expectStrictScene(primitives);
  });

  it('circle → ellipse; одиночный A с оборотом 2π — тоже ellipse', () => {
    const components = unionComponents(circle(8, 8, 3));
    const style: CsgStyle = { role: 'water', opacity: 0.7, label: 'Озеро' };
    const primitives = mapOrThrow(components, { style });
    const shape = shapeOf(primitives[0], 'ellipse');
    expect(shape).toMatchObject({ cx: 8, cy: 8, rx: 3, ry: 3, ...style });
    expect(mappedArea(shape)).toBeCloseTo(9 * Math.PI, 9);
    expect(countPrimitivePoints(shape)).toBe(4);
    expectStrictScene(primitives);

    const singleArc = single({
      segments: [arcSegment(8, 8, 3, 3, 0, 2 * Math.PI)],
    });
    expect(shapeOf(mapOrThrow([singleArc])[0], 'ellipse')).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
    });
    // rotation ≡ π/2 меняет оси местами; rotation ≡ 0 (mod π) — тот же эллипс.
    const quarter = mapOrThrow([
      single(ellipseLoop(8, 8, 3, 1.5, Math.PI / 2)),
    ]);
    expect(shapeOf(quarter[0], 'ellipse')).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 1.5,
      ry: 3,
    });
    const halfTurn = mapOrThrow([single(ellipseLoop(8, 8, 3, 1.5, Math.PI))]);
    expect(shapeOf(halfTurn[0], 'ellipse')).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 1.5,
    });
  });

  it('шум ≤ halfGrid округляется до 0.5, off-grid уходит в path L', () => {
    const noisy = single(
      lineLoop([P(2 + 3e-7, 2 - 2e-7), P(8, 2), P(8, 8), P(2, 8)]),
    );
    const snapped = shapeOf(mapOrThrow([noisy])[0], 'polygon');
    expect(snapped.points[0]).toEqual({ x: 2, y: 2 });
    expect(mappedArea(snapped)).toBeCloseTo(36, 9);

    const offGrid = single(
      lineLoop([P(2 + 2e-6, 2), P(8, 2), P(8, 8), P(2, 8)]),
    );
    const primitives = mapOrThrow([offGrid]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.fillRule).toBe('evenodd');
    expect(shape.width).toBeUndefined();
    expect(shape.contours).toHaveLength(1);
    const [contour] = shape.contours;
    expect(contour.closed).toBe(true);
    // Канонический старт — минимальная вершина (min x, затем y): это (2, 8),
    // а не первая точка исходной петли.
    expect(contour.start).toEqual({ x: 2, y: 8 });
    expect(contour.segments.map((segment) => segment.type)).toEqual([
      'L',
      'L',
      'L',
      'L',
    ]);
    expect(contour.segments[0]).toMatchObject({ type: 'L', x: 2 + 2e-6, y: 2 });
    expect(contour.segments[3]).toMatchObject({ type: 'L', x: 2, y: 8 });
    // Левый край наклонён: трапеция с основаниями 6 и 6 − 2e-6.
    expect(mappedArea(shape)).toBeCloseTo(((6 + (6 - 2e-6)) / 2) * 6, 9);
    expect(countPrimitivePoints(shape)).toBe(4);
    expectStrictScene(primitives);
  });

  it('полный эллипс off-grid/повёрнутый/маленький → path с A, не ellipse', () => {
    const offGrid = mapOrThrow([single(ellipseLoop(8.3, 8, 2.1, 1.8))]);
    const shape = shapeOf(offGrid[0], 'path');
    expect(shape.fillRule).toBe('evenodd');
    const [contour] = shape.contours;
    expect(contour.closed).toBe(true);
    expect(contour.segments).toHaveLength(2);
    expect(contour.segments.every((segment) => segment.type === 'A')).toBe(
      true,
    );
    // Старт петли — минимальная вершина: левая точка эллипса (cx − rx, cy).
    expect(contour.start.x).toBeCloseTo(8.3 - 2.1, 9);
    expect(contour.start.y).toBe(8);
    expect(contour.segments[0]).toMatchObject({
      type: 'A',
      rx: 2.1,
      ry: 1.8,
      rotation: 0,
      largeArc: false,
      sweep: true,
      x: 8.3 + 2.1,
      y: 8,
    });
    expect(mappedArea(shape)).toBeCloseTo(Math.PI * 2.1 * 1.8, 5);
    expectStrictScene(offGrid);

    const rotated = mapOrThrow([single(ellipseLoop(8, 8, 3, 1.5, 0.3))]);
    const rotatedShape = shapeOf(rotated[0], 'path');
    const rotatedArc = rotatedShape.contours[0].segments[0];
    if (rotatedArc.type !== 'A') throw new Error('ожидался A-сегмент');
    expect(rotatedArc).toMatchObject({ rx: 3, ry: 1.5 });
    expect(rotatedArc.rotation).toBeCloseTo(deg(0.3), 10);
    expect(mappedArea(rotatedShape)).toBeCloseTo(Math.PI * 3 * 1.5, 5);
    expectStrictScene(rotated);

    // Углы рамки на 0.5, но rx = 0.25 < 0.5: strict-валидатор такой ellipse не примет.
    const tiny = mapOrThrow([single(ellipseLoop(8.25, 8.25, 0.25, 0.25))]);
    expect(shapeOf(tiny[0], 'path').contours[0].segments).toHaveLength(2);
    expectStrictScene(tiny);
  });

  it('полный эллипс и дуга у границы сетки → path, A дробятся и проходят strict', () => {
    // Эллипс касается top-границы (y = 0), рамка off-grid: полудуги π у
    // границы восстанавливаются со сдвигом центра, поэтому маппинг дробит их.
    const touching = mapOrThrow([single(ellipseLoop(8.3, 1.8, 2.1, 1.8))]);
    const shape = shapeOf(touching[0], 'path');
    const segments = shape.contours[0].segments;
    expect(segments.length).toBeGreaterThanOrEqual(2);
    expect(segments.every((segment) => segment.type === 'A')).toBe(true);
    expect(mappedArea(shape)).toBeCloseTo(Math.PI * 2.1 * 1.8, 5);
    expectStrictScene(touching);

    // Повёрнутая полудуга касается y = 0: sweep = π, полный эллипс в сетке
    // ровно на границе; маппинг либо сохраняет A, либо дробит её, но
    // результат обязан пройти strict-валидатор.
    const halfHeight = Math.hypot(3 * Math.sin(0.3), 1.8 * Math.cos(0.3));
    const arc = mapOrThrow([
      single(arcChordLoop(8, halfHeight, 3, 1.8, 0, Math.PI, 0.3)),
    ]);
    const arcShape = shapeOf(arc[0], 'path');
    const types = arcShape.contours[0].segments.map((segment) => segment.type);
    expect(types[0]).toBe('L');
    expect(types.filter((type) => type === 'A').length).toBeGreaterThanOrEqual(
      1,
    );
    expect(mappedArea(arcShape)).toBeCloseTo(0.5 * 3 * 1.8 * Math.PI, 5);
    expectStrictScene(arc);
  });

  it('arc closed → arc: положительное направление, off-grid значения точные', () => {
    const components = unionComponents(arcPrimitive(8, 8, 4, 4, 0, 90));
    const primitives = mapOrThrow(components);
    const shape = shapeOf(primitives[0], 'arc');
    expect(shape).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 90,
      closed: true,
    });
    expect(shape.width).toBeUndefined();
    expect(mappedArea(shape)).toBeCloseTo(8 * (Math.PI / 2 - 1), 7);
    expect(countPrimitivePoints(shape)).toBe(1);
    expectStrictScene(primitives);

    // rotation ≡ π/2: полуоси меняются местами, углы пересчитываются в кадр
    // rotation = 0 (0→90° исходной дуги становятся 90→180°).
    const quarter = mapOrThrow([
      single(arcChordLoop(8, 8, 2, 4, 0, Math.PI / 2, Math.PI / 2)),
    ]);
    const quarterShape = shapeOf(quarter[0], 'arc');
    expect(quarterShape).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 2,
      closed: true,
    });
    expect(quarterShape.start).toBeCloseTo(90, 9);
    expect(quarterShape.end).toBeCloseTo(180, 9);
    expectStrictScene(quarter);

    const offGrid = mapOrThrow([
      single(arcChordLoop(7.3, 6.2, 2.4, 1.8, rad(30), rad(200))),
    ]);
    const offShape = shapeOf(offGrid[0], 'arc');
    expect(offShape).toMatchObject({
      cx: 7.3,
      cy: 6.2,
      rx: 2.4,
      ry: 1.8,
      closed: true,
    });
    expect(offShape.start).toBeCloseTo(30, 9);
    expect(offShape.end).toBeCloseTo(200, 9);
    expect(mappedArea(offShape)).toBeCloseTo(
      0.5 * 2.4 * 1.8 * (rad(170) - Math.sin(rad(170))),
      7,
    );
    expectStrictScene(offGrid);

    // Отрицательный обход петли: дуга та же, start→end всё равно 60 → 300.
    const reversed = mapOrThrow([
      single(arcChordLoop(8, 8, 4, 4, rad(300), rad(60))),
    ]);
    const reversedShape = shapeOf(reversed[0], 'arc');
    expect(reversedShape.start).toBeCloseTo(60, 9);
    expect(reversedShape.end).toBeCloseTo(300, 9);
    expect(mappedArea(reversedShape)).toBeCloseTo(
      8 * (rad(240) - Math.sin(rad(240))),
      7,
    );
    expectStrictScene(reversed);
  });

  it('повёрнутая дуга → path с A: rotation в градусах, largeArc/sweep', () => {
    const primitives = mapOrThrow([
      single(arcChordLoop(8, 8, 3, 2, 0, Math.PI, 0.4)),
    ]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.fillRule).toBe('evenodd');
    const [contour] = shape.contours;
    expect(contour.closed).toBe(true);
    // Минимальная вершина — конец дуги (он же начало хорды), поэтому петля
    // начинается с L и только потом идёт A.
    expect(contour.segments.map((segment) => segment.type)).toEqual(['L', 'A']);
    expect(contour.start.x).toBeCloseTo(8 - 3 * Math.cos(0.4), 9);
    const arc = contour.segments[1];
    if (arc.type !== 'A') throw new Error('ожидался A-сегмент');
    expect(arc).toMatchObject({ rx: 3, ry: 2, largeArc: false, sweep: true });
    expect(arc.rotation).toBeCloseTo(deg(0.4), 10);
    expect(mappedArea(shape)).toBeCloseTo(0.5 * 3 * 2 * Math.PI, 5);
    expectStrictScene(primitives);
  });

  it('circle ∪ rect → path с A и L; площадь сохраняется', () => {
    const components = unionComponents(circle(9, 8, 3), rect(6, 6, 6, 4));
    expect(components).toHaveLength(1);
    const primitives = mapOrThrow(components);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.fillRule).toBe('evenodd');
    expect(shape.width).toBeUndefined();
    const [contour] = shape.contours;
    expect(contour.closed).toBe(true);
    const types = contour.segments.map((segment) => segment.type);
    expect(types.filter((type) => type === 'A').length).toBeGreaterThanOrEqual(
      2,
    );
    expect(types.filter((type) => type === 'L').length).toBeGreaterThanOrEqual(
      3,
    );
    for (const segment of contour.segments) {
      if (segment.type !== 'A') continue;
      expect(segment.rx).toBeGreaterThan(0);
      expect(segment.ry).toBeGreaterThan(0);
      expect(typeof segment.largeArc).toBe('boolean');
      expect(typeof segment.sweep).toBe('boolean');
    }
    expect(mappedArea(shape)).toBeCloseTo(curveComponentsArea(components), 5);
    expectStrictScene(primitives);
  });

  it('rect − circle → path: внешний L-контур и A-дырка (evenodd)', () => {
    const components = subtractComponents(rect(2, 2, 10, 10), circle(7, 7, 2));
    expect(components[0].holes).toHaveLength(1);
    const primitives = mapOrThrow(components);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours).toHaveLength(2);
    expect(shape.contours.every((contour) => contour.closed)).toBe(true);
    const [outer, hole] = shape.contours;
    expect(outer.segments.every((segment) => segment.type === 'L')).toBe(true);
    expect(hole.segments.every((segment) => segment.type === 'A')).toBe(true);
    expect(mappedArea(shape)).toBeCloseTo(100 - 4 * Math.PI, 5);
    expectStrictScene(primitives);
  });

  it('кубические контуры → path с C; одиночный замкнутый C делится на два', () => {
    const blob = single(blobLoop());
    const primitives = mapOrThrow([blob]);
    const shape = shapeOf(primitives[0], 'path');
    const segments = shape.contours[0].segments;
    expect(segments).toHaveLength(4);
    expect(segments.every((segment) => segment.type === 'C')).toBe(true);
    expect(mappedArea(shape)).toBeCloseTo(curveComponentsArea([blob]), 8);
    expectStrictScene(primitives);

    const teardrop = single(teardropLoop());
    const teardropPrimitives = mapOrThrow([teardrop]);
    const teardropShape = shapeOf(teardropPrimitives[0], 'path');
    const teardropSegments = teardropShape.contours[0].segments;
    expect(teardropSegments).toHaveLength(2);
    expect(teardropSegments.every((segment) => segment.type === 'C')).toBe(
      true,
    );
    expect(teardropSegments[1]).toMatchObject({ type: 'C', x: 8, y: 8 });
    expect(mappedArea(teardropShape)).toBeCloseTo(
      curveComponentsArea([teardrop]),
      8,
    );
    expectStrictScene(teardropPrimitives);
  });

  it('эллипс ± прямоугольник: union/difference дают strict path/arc/ellipse', () => {
    const hole = subtractComponents(ellipseShape(8, 8, 4, 2), rect(7, 7, 2, 2));
    expect(hole[0].holes).toHaveLength(1);
    const holePrimitives = mapOrThrow(hole);
    const holeShape = shapeOf(holePrimitives[0], 'path');
    expect(holeShape.contours).toHaveLength(2);
    expect(holeShape.contours[0].segments.every((s) => s.type === 'A')).toBe(
      true,
    );
    expect(holeShape.contours[1].segments.every((s) => s.type === 'L')).toBe(
      true,
    );
    expect(mappedArea(holeShape)).toBeCloseTo(8 * Math.PI - 4, 5);
    expectStrictScene(holePrimitives);

    const pairs = [
      unionComponents(ellipseShape(8, 8, 4, 2), rect(8, 6, 6, 4)),
      subtractComponents(ellipseShape(8, 8, 4, 2), rect(8, 6, 6, 4)),
      subtractComponents(rect(8, 6, 6, 4), ellipseShape(8, 8, 4, 2)),
    ];
    for (const components of pairs) {
      expect(components.length).toBeGreaterThanOrEqual(1);
      const primitives = mapOrThrow(components);
      expect(totalMappedArea(primitives)).toBeCloseTo(
        curveComponentsArea(components),
        5,
      );
      expectStrictScene(primitives);
    }
  });
});
