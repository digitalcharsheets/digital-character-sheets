import { describe, expect, it } from 'vitest';

import {
  makePath,
  makePolyline,
  makeRect,
  splitClosedPrimitivesByLine,
  type ScenePathPrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  contourLength,
  createdPaths,
  createdPolylines,
  expectValidResult as expectValid,
  pathSegments,
  point,
  sceneWith,
  windowWallAt as windowWall,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON OPEN WALLS ──────────────────────────
 * «Окно» в открытых и кривых стенах: в каждом пересечении отрезка с контуром
 * вырезается участок длиной `windowSize` по длине дуги; остаток — открытые
 * части нужного вида (`polyline`/`path`/`arc`). Проём у конца не создаёт
 * пустых частей, несколько пересечений дают несколько частей. `path` с C
 * считает длину ядром L/A/C, поэтому концы проёма точные (off-grid); старые
 * `polyline` — по-прежнему на 0.5. Дуги-стены и `path` с `A` — в
 * `scene-knife-window-curves.test.ts`.
 */

const WALL = 'wall' as const;
const GROUP = 'grp_0000000003';

const WALL_POLYLINE: SceneShapePrimitive = {
  id: 'sp_0000000003',
  kind: 'polyline',
  role: WALL,
  opacity: 0.7,
  label: 'Забор',
  width: 0.4,
  groupId: GROUP,
  points: [point(2, 6), point(10, 6)],
};
const KEEPER: SceneShapePrimitive = {
  ...makeRect(GRID, point(18, 2), point(22, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
};
const WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 3), point(9, 3), point(9, 9), point(3, 9)], {
    role: WALL,
    closed: true,
    label: 'Стена',
  }),
  wallMode: 'line',
  id: 'sp_0000000004',
};
const WALL_OPEN_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 12), point(7, 12), point(11, 12)], {
    role: WALL,
    closed: false,
    label: 'Дуга',
    width: 0.5,
    opacity: 0.9,
  }),
  id: 'sp_0000000005',
};
const V_WALL: SceneShapePrimitive = {
  ...makePolyline([point(2, 4), point(6, 8), point(10, 4)], WALL),
  id: 'sp_0000000010',
  label: 'Изгородь',
};

describe('window: старые открытые стены (polyline)', () => {
  it('режет открытую polyline-стену на две части, сохраняя ширину и группу', () => {
    const source = sceneWith(WALL_POLYLINE, KEEPER);
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_POLYLINE.id],
      point(6, 5),
      point(6, 7),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = createdPolylines(result);
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.points)).toEqual([
      [point(2, 6), point(5, 6)],
      [point(7, 6), point(10, 6)],
    ]);
    for (const part of parts) {
      expect(part.kind).toBe('polyline');
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.4);
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBeUndefined();
      expect(part.groupId).toBe(GROUP);
    }
    // Части равны — подпись у первой.
    expect(parts[0].label).toBe('Забор');
    expect(parts[1].label).toBeUndefined();
    expect(
      result.scene.primitives.find((primitive) => primitive.id === KEEPER.id),
    ).toEqual(KEEPER);
    expectValid(result);
    expect(source.primitives).toEqual([WALL_POLYLINE, KEEPER]);
  });

  it('проём у конца открытой стены не создаёт пустых частей', () => {
    const source = sceneWith(WALL_POLYLINE, KEEPER);
    // Пересечение в (9.5,6) у правого конца: проём [8.5..10] съедает хвост.
    const fromEnd = splitClosedPrimitivesByLine(
      source,
      [WALL_POLYLINE.id],
      point(9.5, 5),
      point(9.5, 7),
      { mode: 'window', windowSize: 2 },
    )!;
    const endParts = createdPolylines(fromEnd);
    expect(endParts).toHaveLength(1);
    expect(endParts[0].points).toEqual([point(2, 6), point(8.5, 6)]);
    expect(endParts[0].label).toBe('Забор');
    expect(endParts[0].groupId).toBe(GROUP);
    // Отрезок начинается ровно в конце стены: проём [2..3].
    const fromStart = splitClosedPrimitivesByLine(
      source,
      [WALL_POLYLINE.id],
      point(2, 6),
      point(2, 10),
      { mode: 'window', windowSize: 2 },
    )!;
    const startParts = createdPolylines(fromStart);
    expect(startParts).toHaveLength(1);
    expect(startParts[0].points).toEqual([point(3, 6), point(10, 6)]);
    expectValid(fromEnd);
    expectValid(fromStart);
  });

  it('несколько пересечений открытой стены — три части', () => {
    const result = windowWall(V_WALL, point(1, 6), point(11, 6), 1)!;
    const parts = createdPolylines(result);
    expect(parts).toHaveLength(3);
    expect(parts[0].points).toEqual([point(2, 4), point(3.5, 5.5)]);
    expect(parts[1].points).toEqual([
      point(4.5, 6.5),
      point(6, 8),
      point(7.5, 6.5),
    ]);
    expect(parts[2].points).toEqual([point(8.5, 5.5), point(10, 4)]);
    // Средняя часть длиннее — подпись у неё.
    expect(parts[1].label).toBe('Изгородь');
    expect(parts[0].label).toBeUndefined();
    expect(parts[2].label).toBeUndefined();
    expectValid(result);
  });
});

describe('window: кривые path-стены с C', () => {
  it('замкнутая кривая-стена: окно даёт открытую C-дугу с проёмом ровно 2', () => {
    const original = contourLength(WALL_CLOSED_PATH);
    const result = windowWall(WALL_CLOSED_PATH, point(6, 0.5), point(6, 4), 2)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(1);
    expect(part.contours[0].closed).toBe(false);
    expect(part.role).toBe(WALL);
    expect(part.width).toBe(0.24);
    expect(part.label).toBe('Стена');
    expect(pathSegments(part).every((segment) => segment.type === 'C')).toBe(
      true,
    );
    // Вырезано ровно 2 клетки по длине контура.
    expect(contourLength(part)).toBeCloseTo(original - 2, 6);
    // Концы проёма — точные точки на кривой (off-grid), не на 0.5.
    const start = part.contours[0].start;
    const end = pathSegments(part).at(-1)!;
    expect(start.x).toBeCloseTo(6.998, 3);
    expect(start.y).toBeCloseTo(2.305, 3);
    expect(end.x).toBeCloseTo(5.002, 3);
    expect(end.y).toBeCloseTo(2.305, 3);
    expect(Number.isInteger(start.x * 2)).toBe(false);
    expectValid(result);
  });

  it('открытая path-стена: окно даёт две части, подпись у длинной', () => {
    const original = contourLength(WALL_OPEN_PATH);
    const result = windowWall(WALL_OPEN_PATH, point(6, 10), point(6, 14), 2)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours[0].closed).toBe(false);
      expect(part).toMatchObject({ role: WALL, width: 0.5, opacity: 0.9 });
      expect(pathSegments(part).every((segment) => segment.type === 'C')).toBe(
        true,
      );
    }
    // Концы разреза — точные точки (5,12) и (7,12).
    expect(parts[0].contours[0].start.x).toBeCloseTo(3, 9);
    expect(pathSegments(parts[0]).at(-1)!.x).toBeCloseTo(5, 6);
    expect(pathSegments(parts[0]).at(-1)!.y).toBeCloseTo(12, 6);
    expect(parts[1].contours[0].start.x).toBeCloseTo(7, 6);
    expect(parts[1].contours[0].start.y).toBeCloseTo(12, 6);
    expect(pathSegments(parts[1]).at(-1)!.x).toBeCloseTo(11, 9);
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Дуга');
    // Суммарная длина частей = исходная минус проём 2.
    const total = parts.reduce((sum, part) => sum + contourLength(part), 0);
    expect(total).toBeCloseTo(original - 2, 6);
    expectValid(result);
  });
});
