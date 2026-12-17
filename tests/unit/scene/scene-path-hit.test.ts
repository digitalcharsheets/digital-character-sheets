import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  pathContainsPoint,
  primitiveAtPoint,
  primitiveBounds,
  primitiveContainsPoint,
} from '@/lib/scene';

import {
  closedCurvePath as closedPath,
  curvePathThrough as curveThrough,
  lPath,
  point,
  RING_WITH_HOLE,
  STRAIGHT_POINTS as STRAIGHT,
} from '@tests/support/curve-render-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';

/**
 * Габариты и попадание курсора для v7 `path`: bounds считаются по сегментам
 * (экстремумы C/A, без сэмплирования), заливка — evenodd по замкнутым
 * контурам, обводка — расстояние до сэмплов плюс половина `width`.
 */

describe('bounds: по сегментам, без сэмплирования', () => {
  it('прямая C-кривая и плавный квадрат Catmull-Rom', () => {
    expect(primitiveBounds(curveThrough(STRAIGHT, false))).toEqual({
      x: 1,
      y: 1,
      w: 8,
      h: 0,
    });
    const bounds = primitiveBounds(closedPath());
    // Плавные углы Catmull-Rom выходят за опорный квадрат на 1/6 клетки.
    expect(bounds.x).toBeCloseTo(0.5, 9);
    expect(bounds.y).toBeCloseTo(0.5, 9);
    expect(bounds.w).toBeCloseTo(5, 9);
    expect(bounds.h).toBeCloseTo(5, 9);
  });

  it('дуга: габариты по концам и экстремумам A-сегмента', () => {
    const arcPath = lPath(
      [
        {
          closed: false,
          start: point(0, 0),
          segments: [
            {
              type: 'A',
              rx: 4,
              ry: 4,
              rotation: 0,
              largeArc: false,
              sweep: true,
              x: 4,
              y: 4,
            },
          ],
        },
      ],
      { role: 'wall' },
    );
    const bounds = primitiveBounds(arcPath);
    expect(bounds.x).toBeCloseTo(0, 9);
    expect(bounds.y).toBeCloseTo(0, 9);
    expect(bounds.w).toBeCloseTo(4, 9);
    expect(bounds.h).toBeCloseTo(4, 9);
  });
});

describe('попадание курсора', () => {
  it('замкнутая кривая: заливка и допуск у контура', () => {
    const closed = closedPath();
    expect(primitiveContainsPoint(closed, point(3, 3))).toBe(true);
    expect(primitiveContainsPoint(closed, point(10, 10))).toBe(false);
    expect(primitiveContainsPoint(closed, point(0.9, 1))).toBe(true);
    expect(primitiveContainsPoint(closed, point(0, 1), 0.1)).toBe(false);
  });

  it('evenodd: внутри дырки — не попадание, у дырки — допуск', () => {
    const ring = lPath(RING_WITH_HOLE);
    expect(pathContainsPoint(ring, point(5, 5))).toBe(false);
    expect(pathContainsPoint(ring, point(1, 1))).toBe(true);
    expect(pathContainsPoint(ring, point(5, 1))).toBe(true);
    // У внешнего контура и у контура дырки работает один и тот же допуск.
    expect(pathContainsPoint(ring, point(2.8, 5))).toBe(true);
    expect(pathContainsPoint(ring, point(5, 7.2))).toBe(true);
    // Внутри дырки, но далеко от её края, — всё ещё мимо.
    expect(pathContainsPoint(ring, point(5, 5.5), 0.2)).toBe(false);
  });

  it('открытая кривая: расстояние до сэмплов с учётом половины ширины', () => {
    const straight = curveThrough(STRAIGHT, false);
    expect(primitiveContainsPoint(straight, point(5, 1.3))).toBe(true);
    expect(primitiveContainsPoint(straight, point(5, 1.6))).toBe(false);
    // Ширина 0.4 (половина 0.2) расширяет зону попадания до 0.45.
    expect(
      primitiveContainsPoint({ ...straight, width: 0.4 }, point(5, 1.4)),
    ).toBe(true);
    expect(
      primitiveContainsPoint({ ...straight, width: 0.4 }, point(5, 1.5)),
    ).toBe(false);
    // Узкая кривая: половина 0.05 → 1.4 уже вне.
    expect(
      primitiveContainsPoint({ ...straight, width: 0.1 }, point(5, 1.4)),
    ).toBe(false);
  });

  it('primitiveAtPoint выбирает верхнюю кривую', () => {
    const bottom = closedPath({ id: 'sp_CCCCCCCCCC' });
    const top = closedPath({ id: 'sp_DDDDDDDDDD', role: 'hazard' });
    const source = addPrimitive(addPrimitive(scene(), bottom), top);
    expect(primitiveAtPoint(source, point(3, 3))?.id).toBe(top.id);
  });
});
