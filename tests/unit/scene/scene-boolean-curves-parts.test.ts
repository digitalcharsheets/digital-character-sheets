import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  countScenePoints,
  mergePrimitives,
  sceneWithinLimits,
} from '@/lib/scene';

import {
  hasArcGeometry,
  shapeArea,
} from '@tests/support/boolean-result-shapes';
import {
  arc,
  expectValidScene,
  pathArea,
  paths,
  rect,
  sceneWith,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';

/**
 * Точный Boolean с `arc`: части, строгая дуга вместо 32-угольной «пилы» и
 * бюджет 600. Дуга остаётся `A` (или `arc`), части — отдельные `path` с
 * off-grid вершинами; прореживания/упрощения при превышении бюджета нет —
 * результат обязан уложиться в лимиты как есть, иначе отказ.
 */

describe('Boolean: части, строгая дуга, лимиты', () => {
  it('вычитает дугу из прямоугольника на две части: подпись у крупнейшей', () => {
    // Дуга-линза rx=1.2, ry=8 в (8,8), sweep 200°: пересекает прямоугольник
    // 2…14 × 2…14 сверху донизу и делит его на две части. Левая часть
    // ограничена хордой (L-контур off-grid), правая — дугой (A).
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
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part).toMatchObject({
        kind: 'path',
        role: 'water',
        fillRule: 'evenodd',
      });
      expect(part.contours).toHaveLength(1);
    }
    expect(hasArcGeometry(parts[0])).toBe(false);
    expect(hasArcGeometry(parts[1])).toBe(true);
    // Левая часть — off-grid прямоугольник по хорде: (7.7916−2)×12 ≈ 69.50;
    // правая — с дугой: ≈ 59.10.
    expect(pathArea(parts[0])).toBeCloseTo(69.499466, 3);
    expect(pathArea(parts[1])).toBeCloseTo(59.096252, 3);
    const total = parts.reduce((sum, part) => sum + pathArea(part), 0);
    // 12×12 = 144 минус площадь разреза (≈15.4).
    expect(total).toBeGreaterThan(125);
    expect(total).toBeLessThan(144);
    // Левая часть шире правой: подпись остаётся у крупнейшей.
    expect(pathArea(parts[0])).toBeGreaterThan(pathArea(parts[1]));
    expect(parts[0].label).toBe('Разлом');
    expect(parts[1].label).toBeUndefined();
    expectValidScene(result);
  });

  it('круг-дуга не превращается в 32-угольник: остаётся strict arc', () => {
    // Почти полный круг r=8 (sweep 350°, хорда 10°) и квадрат внутри него:
    // объединение равно дуге, маппинг отдаёт `arc`, а не 32-угольный path.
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
    expect(merged.primitives).toHaveLength(1);
    const shape = merged.primitives[0];
    expect(shape.kind).toBe('arc');
    if (shape.kind !== 'arc') return;
    expect(shape).toMatchObject({
      role: 'floor',
      cx: 10,
      cy: 8,
      rx: 8,
      ry: 8,
      closed: true,
    });
    expect(shape.start).toBeCloseTo(0, 6);
    expect(shape.end).toBeCloseTo(350, 6);
    // Дуга 350° + хорда: 0.5·r²·(θ − sin θ) ≈ 201.03 (π·8² ≈ 201.06).
    const sweep = (350 * Math.PI) / 180;
    expect(shapeArea(shape)).toBeCloseTo(32 * (sweep - Math.sin(sweep)), 4);
    expect(shapeArea(shape)).toBeGreaterThan(200.2);
    expect(shapeArea(shape)).toBeLessThan(201.2);
    expectValidScene(merged);
  });

  it('при переполнении бюджета 600 результат укладывается без упрощения', () => {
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
    expect(merged.primitives).toHaveLength(146);
    const results = paths(merged);
    expect(results).toHaveLength(1);
    const shape = results[0];
    expect(shape.contours).toHaveLength(1);
    expect(hasArcGeometry(shape)).toBe(true);
    // Точный результат: дуга + 4 L, 7 точек бюджета (≤ оставшихся 20) — без
    // прореживания и снапа.
    expect(countScenePoints([shape])).toBeLessThanOrEqual(20);
    expect(sceneWithinLimits(merged)).toBe(true);
    expect(countScenePoints(merged.primitives)).toBeLessThanOrEqual(600);
    // Союз: прямоугольник 8×4 = 32 + левый сегмент полукруга до x=14:
    // 8π/3 − 2√3 ≈ 4.9135 → 36.9135.
    expect(pathArea(shape)).toBeCloseTo(
      32 + (8 * Math.PI) / 3 - 2 * Math.sqrt(3),
      4,
    );
    expectValidScene(merged);
  });
});
