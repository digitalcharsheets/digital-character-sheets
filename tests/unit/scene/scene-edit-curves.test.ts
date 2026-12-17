import { describe, expect, it } from 'vitest';

import {
  primitiveBounds,
  primitiveContainsPoint,
  primitiveMoveBounds,
} from '@/lib/scene';

import {
  arc,
  expectBounds,
  line,
  lPath,
  nextPrimitiveId,
  path,
  point,
} from '@tests/support/curve-ops-shapes';

/**
 * Редактор для `arc` и v7 `path`: аналитические габариты (без сэмплирования)
 * и попадание курсора (evenodd-заливка + допуск у контура, обводка с
 * `width/2`, open arc — только обводка, closed wall — как closed path).
 */

describe('габариты arc и v7 path', () => {
  it('arc: аналитические экстремумы дуги и полного эллипса', () => {
    // Четверть 0…90°: от (14,8) до (10,10), оси внутри sweep.
    expectBounds(
      primitiveBounds(
        arc({ cx: 10, cy: 8, rx: 4, ry: 2, start: 0, end: 90, closed: false }),
      ),
      { x: 10, y: 8, w: 4, h: 2 },
    );
    // 90…270° проходит через 180°: левая точка (6,8).
    expectBounds(
      primitiveBounds(
        arc({
          cx: 10,
          cy: 8,
          rx: 4,
          ry: 2,
          start: 90,
          end: 270,
          closed: false,
        }),
      ),
      { x: 6, y: 6, w: 4, h: 4 },
    );
    // Закрытая дуга-полукруг: хорда y=8 не выходит за габариты дуги.
    expectBounds(
      primitiveBounds(
        arc({ cx: 8, cy: 8, rx: 4, ry: 4, start: 0, end: 180, closed: true }),
      ),
      { x: 4, y: 8, w: 8, h: 4 },
    );
    // 270…450° (через 360°): правая половина, x 10…15, y 5…11.
    expectBounds(
      primitiveBounds(
        arc({
          cx: 10,
          cy: 8,
          rx: 5,
          ry: 3,
          start: 270,
          end: 450,
          closed: true,
        }),
      ),
      { x: 10, y: 5, w: 5, h: 6 },
    );
  });

  it('path: L-концы, точные экстремумы C и A, дырка не расширяет рамку', () => {
    const lShape = path([
      {
        closed: false,
        start: point(2, 3),
        segments: [line(8, 3), line(8, 7)],
      },
    ]);
    expect(primitiveBounds(lShape)).toEqual({ x: 2, y: 3, w: 6, h: 4 });

    // Кубика с контролем на y=20: точный максимум y=15 (t=0.5), а не 20.
    const cubic = path([
      {
        closed: false,
        start: point(0, 0),
        segments: [
          { type: 'C', c1x: 0, c1y: 20, c2x: 10, c2y: 20, x: 10, y: 0 },
        ],
      },
    ]);
    expect(primitiveBounds(cubic)).toEqual({ x: 0, y: 0, w: 10, h: 15 });

    // A-сегмент: верхняя полуокружность от (2,8) до (10,8), r=4 → y 4…8.
    const arcPath = path([
      {
        closed: false,
        start: point(2, 8),
        segments: [
          {
            type: 'A',
            rx: 4,
            ry: 4,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 10,
            y: 8,
          },
        ],
      },
    ]);
    const arcBounds = primitiveBounds(arcPath);
    expect(arcBounds.x).toBeCloseTo(2, 9);
    expect(arcBounds.y).toBeCloseTo(4, 9);
    expect(arcBounds.w).toBeCloseTo(8, 9);
    expect(arcBounds.h).toBeCloseTo(4, 9);

    // Кольцо: дырка внутри, габариты — по внешнему контуру.
    const ring = lPath([
      [point(2, 2), point(10, 2), point(10, 10), point(2, 10)],
      [point(4, 4), point(8, 4), point(8, 8), point(4, 8)],
    ]);
    expect(primitiveBounds(ring)).toEqual({ x: 2, y: 2, w: 8, h: 8 });
  });

  it('primitiveMoveBounds для arc/path — полный эллипс дуги (шире габаритов)', () => {
    // Четверть эллипса: сама дуга x 10…14, y 8…10, но полный эллипс
    // x 6…14, y 6…10 — валидация требует держать в сетке именно его.
    const a = arc({
      cx: 10,
      cy: 8,
      rx: 4,
      ry: 2,
      start: 0,
      end: 90,
      closed: false,
    });
    expect(primitiveBounds(a)).toEqual({ x: 10, y: 8, w: 4, h: 2 });
    expect(primitiveMoveBounds(a)).toEqual({ x: 6, y: 6, w: 8, h: 4 });

    // path с A-полуокружностью: дуга y 4…8, полный эллипс y 4…12.
    const arcPath = path([
      {
        closed: false,
        start: point(2, 8),
        segments: [
          {
            type: 'A',
            rx: 4,
            ry: 4,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 10,
            y: 8,
          },
        ],
      },
    ]);
    expect(primitiveMoveBounds(arcPath)).toEqual({ x: 2, y: 4, w: 8, h: 8 });
    // Обычный L-path: рамка перемещения совпадает с габаритами.
    const lShape = path([
      {
        closed: false,
        start: point(2, 3),
        segments: [line(8, 3), line(8, 7)],
      },
    ]);
    expect(primitiveMoveBounds(lShape)).toEqual(primitiveBounds(lShape));
  });
});

describe('попадание курсора: arc и v7 path', () => {
  it('closed arc: evenodd-заливка и допуск у контура; closed wall — тоже', () => {
    const half = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    expect(primitiveContainsPoint(half, point(8, 10))).toBe(true);
    expect(primitiveContainsPoint(half, point(8, 6))).toBe(false);
    // Внутри допуска у дуги и за его пределами.
    expect(primitiveContainsPoint(half, point(8, 12.2))).toBe(true);
    expect(primitiveContainsPoint(half, point(8, 12.4))).toBe(false);
    expect(primitiveContainsPoint(half, point(8, 12.4), 0.5)).toBe(true);
    // Закрытая стена выбирается так же, как закрытая заливка.
    const wall = { ...half, id: nextPrimitiveId(), role: 'wall' as const };
    expect(primitiveContainsPoint(wall, point(8, 10))).toBe(true);
  });

  it('open arc: только обводка, толщина даёт половину ширины к допуску', () => {
    const open = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: false,
    });
    // Точка на дуге (8,12) и рядом с ней; центр полукруга не залит.
    expect(primitiveContainsPoint(open, point(8, 12))).toBe(true);
    expect(primitiveContainsPoint(open, point(8, 11.75))).toBe(true);
    expect(primitiveContainsPoint(open, point(8, 11.5))).toBe(false);
    expect(primitiveContainsPoint(open, point(8, 8))).toBe(false);
    const wide = { ...open, id: nextPrimitiveId(), width: 1 };
    expect(primitiveContainsPoint(wide, point(8, 11.3))).toBe(true);
    expect(primitiveContainsPoint(wide, point(8, 11))).toBe(false);
  });

  it('closed path: дажеodd-дырка и допуск у контура', () => {
    const ring = lPath([
      [point(2, 2), point(10, 2), point(10, 10), point(2, 10)],
      [point(4, 4), point(8, 4), point(8, 8), point(4, 8)],
    ]);
    expect(primitiveContainsPoint(ring, point(3, 3))).toBe(true);
    expect(primitiveContainsPoint(ring, point(6, 6))).toBe(false);
    expect(primitiveContainsPoint(ring, point(2, 2))).toBe(true);
    expect(primitiveContainsPoint(ring, point(1, 1))).toBe(false);
    // Верхний левый угол дырки — на контуре, срабатывает допуск.
    expect(primitiveContainsPoint(ring, point(4, 4))).toBe(true);
  });

  it('open path — обводка с width/2; смешанный path ловит и заливку, и линию', () => {
    const stroke = path(
      [
        {
          closed: false,
          start: point(2, 2),
          segments: [line(10, 2)],
        },
      ],
      { width: 0.5, role: 'wall' },
    );
    expect(primitiveContainsPoint(stroke, point(6, 2.4))).toBe(true);
    expect(primitiveContainsPoint(stroke, point(6, 2.6))).toBe(false);
    expect(primitiveContainsPoint(stroke, point(6, 4))).toBe(false);

    const mixed = path(
      [
        {
          closed: true,
          start: point(2, 2),
          segments: [line(10, 2), line(10, 10), line(2, 10)],
        },
        {
          closed: false,
          start: point(12, 2),
          segments: [line(20, 2)],
        },
      ],
      { width: 0.5 },
    );
    expect(primitiveContainsPoint(mixed, point(3, 3))).toBe(true);
    expect(primitiveContainsPoint(mixed, point(16, 2.4))).toBe(true);
    expect(primitiveContainsPoint(mixed, point(16, 4))).toBe(false);
  });
});
