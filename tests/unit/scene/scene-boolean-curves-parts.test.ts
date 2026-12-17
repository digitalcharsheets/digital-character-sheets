import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  countScenePoints,
  mergePrimitives,
  sceneWithinLimits,
} from '@/lib/scene';

import {
  arc,
  expectPathResult,
  expectValidScene,
  pathArea,
  paths,
  rect,
  sceneWith,
  singlePathResult,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';

/**
 * Временный Boolean с `arc`: части, ровная дуга вместо 32-угольной «пилы» и
 * упрощение при переполнении бюджета 600. Результат — off-grid `path` из
 * `L`-контуров (одна связная часть — один `path`).
 */

describe('временный Boolean: части, ровная дуга, лимиты', () => {
  it('вычитает дугу из прямоугольника на две части: подпись у крупнейшей', () => {
    // Дуга-линза rx=1.2, ry=8 в (8,8), sweep 200°: пересекает прямоугольник
    // 2…14 × 2…14 сверху донизу и делит его на левую и правую части.
    const base = rect(2, 2, 12, 12, 'floor');
    const slit = arc({
      cx: 8,
      cy: 8,
      rx: 1.2,
      ry: 8,
      start: 260,
      end: 460,
      closed: true,
      role: 'water',
      label: 'Разлом',
    });
    const result = subtractFromBase(base, slit)!;
    const parts = paths(result).map(expectPathResult);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.role).toBe('water');
      expect(part.contours).toHaveLength(1);
    }
    const total = parts.reduce((sum, part) => sum + pathArea(part), 0);
    // 12×12 = 144 минус площадь разреза (≈13.8).
    expect(total).toBeGreaterThan(125);
    expect(total).toBeLessThan(144);
    // Левая часть шире правой: подпись остаётся у крупнейшей.
    expect(pathArea(parts[0])).toBeGreaterThan(pathArea(parts[1]));
    expect(parts[0].label).toBe('Разлом');
    expect(parts[1].label).toBeUndefined();
    expectValidScene(result);
  });

  it('круг-дуга не превращается в 32-угольник', () => {
    // Почти полный круг r=8 (sweep 350°) и квадрат внутри него: результат
    // обязан идти по дуге часто и ровно, а не 32-угольной «пилой».
    const circle = arc({
      cx: 10,
      cy: 8,
      rx: 8,
      ry: 8,
      start: 0,
      end: 350,
      closed: true,
    });
    const inside = rect(8, 6, 4, 4, 'floor');
    const merged = mergePrimitives(sceneWith(circle, inside), [
      circle.id,
      inside.id,
    ])!;
    const shape = singlePathResult(merged);
    expect(shape.contours).toHaveLength(1);
    const vertices = [
      shape.contours[0].start,
      ...shape.contours[0].segments.map((segment) =>
        segment.type === 'L' ? { x: segment.x, y: segment.y } : { x: 0, y: 0 },
      ),
    ];
    // Все вершины — на окружности r=8 (квадрат целиком внутри).
    for (const vertex of vertices) {
      expect(Math.hypot(vertex.x - 10, vertex.y - 8)).toBeCloseTo(8, 3);
    }
    // 32-угольник дал бы 32 вершины и площадь ≈199.77; здесь больше 45 вершин
    // и площадь ближе к π·8² ≈ 201.06.
    expect(vertices.length).toBeGreaterThan(45);
    expect(pathArea(shape)).toBeGreaterThan(200.2);
    expect(pathArea(shape)).toBeLessThan(201.2);
    // Координаты off-grid: у 45°-точки окружности нет полуклеточного шага.
    expect(
      vertices.some(
        (vertex) =>
          Math.abs(vertex.x * 2 - Math.round(vertex.x * 2)) > 1e-9 ||
          Math.abs(vertex.y * 2 - Math.round(vertex.y * 2)) > 1e-9,
      ),
    ).toBe(true);
    expectValidScene(merged);
  });

  it('при переполнении бюджета 600 результат упрощается и остаётся валидным', () => {
    // 145 прямоугольников = 580 точек бюджета; на результат остаётся 20.
    let source = scene();
    for (let index = 0; index < 145; index += 1) {
      source = addPrimitive(source, rect(0, 0, 1, 1, 'floor'));
    }
    const half = arc({
      cx: 16,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    const block = rect(14, 8, 8, 4, 'wall');
    source = addPrimitive(addPrimitive(source, half), block);
    const merged = mergePrimitives(source, [half.id, block.id])!;
    expect(merged).not.toBeNull();
    const shape = singlePathResult(merged);
    const points = shape.contours.reduce(
      (sum, contour) => sum + 1 + contour.segments.length,
      0,
    );
    expect(points).toBeLessThanOrEqual(20);
    expect(sceneWithinLimits(merged)).toBe(true);
    expect(countScenePoints(merged.primitives)).toBeLessThanOrEqual(600);
    // Форма не развалилась: союз ≈ 36.9 (квадрат 8×4 + левый серп полукруга).
    expect(pathArea(shape)).toBeGreaterThan(33);
    expect(pathArea(shape)).toBeLessThan(38);
    expectValidScene(merged);
  });
});
