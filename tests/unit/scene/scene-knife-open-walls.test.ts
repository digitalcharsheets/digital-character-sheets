import { describe, expect, it } from 'vitest';

import {
  makeLabel,
  makePath,
  makePolyline,
  makeRect,
  splitClosedPrimitivesByLine,
  type ScenePathPrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  createdPaths,
  createdPolylines,
  expectValidScene,
  pathSegments,
  point,
  sceneWith,
  splitWallAt as splitWall,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: OPEN WALLS ────────────────────────────────────
 * Нож режет и открытые стены: замкнутая кривая-стена (`path`) становится
 * открытыми `path`-частями с C (de Casteljau), открытая polyline — двумя
 * `polyline`, открытая кривая — двумя открытыми `path` с точными концами.
 * Толщина (`width`), стиль и группа наследуются; подпись остаётся у длинной
 * части. Дуги-стены (`arc`) и `path` с `A` — в `scene-knife-arc.test.ts`,
 * замкнутые старые стены — в `scene-knife-walls.test.ts`.
 */

const WALL = 'wall' as const;
const GROUP = 'grp_0000000001';

const WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 3), point(9, 3), point(9, 9), point(3, 9)], {
    role: WALL,
    closed: true,
    label: 'Стена',
    opacity: 0.7,
  }),
  wallMode: 'line',
  id: 'sp_0000000003',
};
const WALL_OPEN_POLYLINE: SceneShapePrimitive = {
  id: 'sp_0000000004',
  kind: 'polyline',
  role: WALL,
  opacity: 0.7,
  label: 'Забор',
  width: 0.4,
  groupId: GROUP,
  points: [point(2, 10), point(14, 10)],
};
const KEEPER: SceneShapePrimitive = {
  ...makeRect(GRID, point(18, 2), point(22, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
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

describe('split: кривые и открытые стены (path, polyline)', () => {
  it('режет замкнутую кривую-стену на открытые path с C (de Casteljau)', () => {
    const result = splitWall(WALL_CLOSED_PATH, point(6, 0), point(6, 12))!;
    expect(result.cutIds).toEqual([WALL_CLOSED_PATH.id]);
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.24);
      expect(part.opacity).toBe(0.7);
      // Только кубики (de Casteljau): разрез стены не добавляет прямых
      // рёбер, дуг нет.
      const types = pathSegments(part).map((segment) => segment.type);
      expect(types.length).toBeGreaterThan(0);
      expect(types.every((type) => type === 'C')).toBe(true);
    }
    expect(parts.filter((part) => part.label === 'Стена')).toHaveLength(1);
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValidScene(result.scene);
  });

  it('режет открытую polyline-стену, сохраняя толщину, стиль и группу', () => {
    const source = sceneWith(WALL_OPEN_POLYLINE, KEEPER);
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_OPEN_POLYLINE.id],
      point(6, 0),
      point(6, 12),
    )!;
    expect(result.cutIds).toEqual([WALL_OPEN_POLYLINE.id]);
    const parts = createdPolylines(result);
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.points)).toEqual([
      [point(2, 10), point(6, 10)],
      [point(6, 10), point(14, 10)],
    ]);
    for (const part of parts) {
      expect(part.kind).toBe('polyline');
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.4);
      expect(part.opacity).toBe(0.7);
      expect(part.groupId).toBe(GROUP);
    }
    // Длинная часть (справа) получает подпись.
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Забор');
    // Сосед по группе остался нетронутым, группа не распалась.
    expect(
      result.scene.primitives.find((primitive) => primitive.id === KEEPER.id),
    ).toEqual(KEEPER);
    expectValidScene(result.scene);
  });

  it('режет открытую path-стену на два открытых path с C и точным концом', () => {
    const result = splitWall(WALL_OPEN_PATH, point(6, 0), point(6, 14))!;
    expect(result.cutIds).toEqual([WALL_OPEN_PATH.id]);
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.5);
      expect(part.opacity).toBe(0.9);
      expect(pathSegments(part).every((segment) => segment.type === 'C')).toBe(
        true,
      );
    }
    // Правый кусок длиннее — подпись у него.
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Дуга');
    // Концы разреза — точные точки на прямой y=12 (x=6), без снапа.
    expect(parts[0].contours[0].start.x).toBeCloseTo(3, 9);
    const cutEnd = pathSegments(parts[0]).at(-1)!;
    expect(cutEnd.x).toBeCloseTo(6, 9);
    expect(cutEnd.y).toBeCloseTo(12, 9);
    const cutStart = parts[1].contours[0].start;
    expect(cutStart.x).toBeCloseTo(6, 9);
    expect(cutStart.y).toBeCloseTo(12, 9);
    const tail = pathSegments(parts[1]).at(-1)!;
    expect(tail.x).toBeCloseTo(11, 9);
    expect(tail.y).toBeCloseTo(12, 9);
    expectValidScene(result.scene);
  });

  it('не режет открытую стену мимо и вдоль неё; метка и не-стена не трогаются', () => {
    const open = sceneWith(WALL_OPEN_POLYLINE, KEEPER);
    // Открытая стена на y=10, прямая y=4 её не задевает.
    expect(splitWall(WALL_OPEN_POLYLINE, point(0, 4), point(16, 4))).toBeNull();
    // Прямая совпадает с самой стеной — резать нечего.
    expect(
      splitWall(WALL_OPEN_POLYLINE, point(0, 10), point(16, 10)),
    ).toBeNull();

    // Метка и открытая не-стена не режутся.
    const label = makeLabel(GRID, point(6, 6), 'Метка');
    const decor = makePolyline([point(2, 6), point(10, 6)], 'decor');
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(label, decor),
        [label.id, decor.id],
        point(6, 0),
        point(6, 12),
      ),
    ).toBeNull();
    // Вырожденный отрезок.
    expect(
      splitWall(WALL_OPEN_POLYLINE, point(6, 10), point(6, 10)),
    ).toBeNull();
    expectValidScene(open);
  });
});
