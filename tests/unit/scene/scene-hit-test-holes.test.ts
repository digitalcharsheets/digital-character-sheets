import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  primitiveAtPoint,
  primitiveContainsPoint,
  type ScenePrimitive,
} from '@/lib/scene';

import { makeTestScene as scene } from '@tests/support/scene-fixtures';

/**
 * Hit-test полигона с дырками (`holes`): заливка evenodd, но ребро дырки —
 * такая же выбираемая граница полигона, как внешнее ребро. Внутри дырки
 * вдали от края попадания нет: клик доходит до фигуры под полигоном.
 * Для `path`/CSG-контуров evenodd-дырки и допуск у их контура уже покрыты
 * `scene-path-hit.test.ts` (`pathContainsPoint`/`curvePrimitiveContainsPoint`).
 */

const at = (x: number, y: number) => ({ x, y });

/** Внешний квадрат 2…8, дырка 4…6. */
const polygon: ScenePrimitive = {
  id: 'sp_0000000001',
  kind: 'polygon',
  role: 'hazard',
  opacity: 1,
  points: [at(2, 2), at(8, 2), at(8, 8), at(2, 8)],
  holes: [[at(4, 4), at(6, 4), at(6, 6), at(4, 6)]],
};

describe('полигон с дыркой: попадание курсора', () => {
  it('заливка — внутри внешнего кольца и вне дырки', () => {
    expect(primitiveContainsPoint(polygon, at(3, 5))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(5, 3))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(5, 5))).toBe(false);
    expect(primitiveContainsPoint(polygon, at(5, 5.5), 0.2)).toBe(false);
    expect(primitiveContainsPoint(polygon, at(9, 5))).toBe(false);
  });

  it('внешнее ребро и его допуск', () => {
    expect(primitiveContainsPoint(polygon, at(2, 5))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(8, 5))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(1.8, 5))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(1.7, 5))).toBe(false);
  });

  it('ребро дырки выбирает полигон, включая вершину и допуск', () => {
    expect(primitiveContainsPoint(polygon, at(5, 4))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(4, 5))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(4, 4))).toBe(true);
    expect(primitiveContainsPoint(polygon, at(4.2, 5))).toBe(true);
    // Глубже внутри дырки допуск 0.25 до края не достаёт.
    expect(primitiveContainsPoint(polygon, at(4.6, 5))).toBe(false);
    // Допуск применяется к ребру дырки так же, как к внешнему.
    expect(primitiveContainsPoint(polygon, at(4.6, 5), 0.7)).toBe(true);
    expect(primitiveContainsPoint(polygon, at(4, 5), 0)).toBe(true);
    expect(primitiveContainsPoint(polygon, at(4.1, 5), 0)).toBe(false);
  });

  it('без дырок поведение прежнее: ребро и внутренность', () => {
    const { holes: _holes, ...solid } = polygon as Extract<
      ScenePrimitive,
      { kind: 'polygon' }
    >;
    expect(primitiveContainsPoint(solid, at(5, 5))).toBe(true);
    expect(primitiveContainsPoint(solid, at(5, 2))).toBe(true);
    expect(primitiveContainsPoint(solid, at(5, 1.7))).toBe(false);
  });

  it('primitiveAtPoint: клик по ребру дырки — полигон, внутри дырки — фигура под ним', () => {
    const under: ScenePrimitive = {
      id: 'sp_0000000002',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 0,
      y: 0,
      w: 10,
      h: 10,
    };
    const source = addPrimitive(addPrimitive(scene(), under), polygon);
    expect(primitiveAtPoint(source, at(5, 5))?.id).toBe('sp_0000000002');
    expect(primitiveAtPoint(source, at(5, 4))?.id).toBe('sp_0000000001');
    expect(primitiveAtPoint(source, at(4, 5))?.id).toBe('sp_0000000001');
    expect(primitiveAtPoint(source, at(3, 5))?.id).toBe('sp_0000000001');
    expect(primitiveAtPoint(source, at(20, 20))).toBeNull();
  });
});
