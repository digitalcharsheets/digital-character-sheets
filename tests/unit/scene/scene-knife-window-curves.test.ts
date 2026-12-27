import { describe, expect, it } from 'vitest';

import { splitClosedPrimitivesByLine } from '@/lib/scene';

import {
  arcLengthOf,
  arcPrimitive,
  circlePath,
  contourLength,
  createdArcs,
  createdPaths,
  expectValidResult as expectValid,
  pathSegments,
  point,
  sceneWith,
  windowWallAt as windowWall,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON CURVED WALLS ────────────────────────
 * «Окно» в стенах-дугах (`arc`) и `path`-стенах с `A`: проём заданной длины
 * по дуге (по половине в обе стороны; перекрытия объединяются), длина и
 * обратная инверсия — ядром L/A/C, поэтому концы проёма точные (off-grid).
 * Одиночная дуга остаётся открытой `arc`; кусок с хордой/соседними дугами —
 * открытый `path`; у `path`-источника тип `path` сохраняется. Проём у конца
 * не создаёт пустых частей; стена не получает прямых рёбер разреза.
 */

const WALL = 'wall' as const;

describe('window: arc-стены и path-стены с A', () => {
  // Верхняя полудуга вокруг (8,8): от (5,8) через (8,5) к (11,8).
  const TOP_ARC = arcPrimitive(
    'sp_0000000011',
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { width: 0.4, label: 'Арка' },
  );

  it('открытая arc-стена: проём 2 по длине дуги, две точные дуги', () => {
    const result = windowWall(TOP_ARC, point(8, 4), point(8, 6), 2)!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const halfGap = (1 / 3) * (180 / Math.PI);
    const [left, right] = arcs;
    // Проём вокруг верхней точки (8,5): ±1 клетка по дуге = ±1/3 рад.
    expect(left).toMatchObject({
      kind: 'arc',
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 180,
      closed: false,
      width: 0.4,
      label: 'Арка',
    });
    expect(left.end).toBeCloseTo(270 - halfGap, 9);
    expect(right.start).toBeCloseTo(270 + halfGap, 9);
    expect(right.end).toBeCloseTo(360, 9);
    expect(right.label).toBeUndefined();
    // Сумма длин = полуокружность минус проём 2.
    expect(arcLengthOf(left) + arcLengthOf(right)).toBeCloseTo(
      Math.PI * 3 - 2,
      6,
    );
    // Концы проёма — точные точки на окружности (off-grid).
    const gapHalf = {
      x: 3 * Math.sin(1 / 3),
      y: 3 * Math.cos(1 / 3),
    };
    const leftEnd = {
      x: 8 + 3 * Math.cos((left.end * Math.PI) / 180),
      y: 8 + 3 * Math.sin((left.end * Math.PI) / 180),
    };
    expect(leftEnd.x).toBeCloseTo(8 - gapHalf.x, 9);
    expect(leftEnd.y).toBeCloseTo(8 - gapHalf.y, 9);
    expect(Number.isInteger(leftEnd.x * 2)).toBe(false);
    expectValid(result);
  });

  it('открытая arc-стена: проём у конца не создаёт пустых частей', () => {
    // Отрезок из конца дуги (11,8) вниз: пересечение ровно в конце.
    const result = windowWall(TOP_ARC, point(11, 8), point(11, 11), 2)!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(1);
    expect(arcs[0].start).toBeCloseTo(180, 9);
    expect(arcs[0].end).toBeCloseTo(360 - (1 / 3) * (180 / Math.PI), 6);
    expect(arcs[0].label).toBe('Арка');
    expectValid(result);
  });

  it('закрытая arc-стена: проём на верхушке — один path [A, L, A] без крышек', () => {
    const closed = arcPrimitive(
      'sp_0000000012',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, wallMode: 'line', label: 'Свод' },
    );
    const result = windowWall(closed, point(8, 4), point(8, 7), 2)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours[0].closed).toBe(false);
    expect(part.label).toBe('Свод');
    expect(part.width).toBe(0.24);
    expect(pathSegments(part).map((segment) => segment.type)).toEqual([
      'A',
      'L',
      'A',
    ]);
    // Проём вокруг (8,5) шириной 2: концы на y = 8 − 3·cos(1/3), off-grid.
    const edgeY = 8 - 3 * Math.cos(1 / 3);
    const edgeX = 3 * Math.sin(1 / 3);
    expect(part.contours[0].start.x).toBeCloseTo(8 + edgeX, 6);
    expect(part.contours[0].start.y).toBeCloseTo(edgeY, 6);
    expect(pathSegments(part).at(-1)!.x).toBeCloseTo(8 - edgeX, 6);
    expect(pathSegments(part).at(-1)!.y).toBeCloseTo(edgeY, 6);
    expectValid(result);
  });

  it('path-круг-стена (две дуги A): окно оставляет открытый path из трёх A', () => {
    const circleWall = circlePath('sp_0000000013', 8, 8, 3, {
      role: WALL,
      label: 'Круг',
      width: 0.3,
    });
    const result = windowWall(circleWall, point(8, 4), point(8, 8), 2)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours[0].closed).toBe(false);
    expect(part.width).toBe(0.3);
    expect(part.label).toBe('Круг');
    // Шов круга на (11,8) остаётся: три дуги A, ни одной L (стена не даёт
    // прямых рёбер разреза).
    const segments = pathSegments(part);
    expect(segments).toHaveLength(3);
    expect(segments.every((segment) => segment.type === 'A')).toBe(true);
    // Проём 2 вокруг (8,5): длина дуг = окружность минус 2.
    expect(contourLength(part)).toBeCloseTo(2 * Math.PI * 3 - 2, 6);
    const first = segments[0];
    expect(first.type).toBe('A');
    if (first.type === 'A') {
      // Первая дуга идёт от конца проёма (270+halfGap) через шов (360).
      expect(first.x).toBeCloseTo(11, 6);
      expect(first.y).toBeCloseTo(8, 6);
    }
    const last = segments[2];
    if (last.type === 'A') {
      expect(last.x).toBeCloseTo(8 - 3 * Math.sin(1 / 3), 6);
      expect(last.y).toBeCloseTo(8 - 3 * Math.cos(1 / 3), 6);
    }
    expect(segments.every((segment) => segment.type !== 'L')).toBe(true);
    expectValid(result);
  });

  it('отрезок внутри или мимо кривой стены не режет её', () => {
    expect(windowWall(TOP_ARC, point(6, 6), point(7, 7), 1)).toBeNull();
    expect(windowWall(TOP_ARC, point(0, 0), point(1, 1), 1)).toBeNull();
    const circleWall = circlePath('sp_0000000014', 8, 8, 3, { role: WALL });
    expect(windowWall(circleWall, point(7, 7), point(8, 8), 1)).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(TOP_ARC),
        [],
        point(8, 4),
        point(8, 6),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
  });
});
