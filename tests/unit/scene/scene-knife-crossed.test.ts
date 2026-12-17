import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  closedPrimitiveIdsCrossedBySegment,
  makeEllipse,
  makeLabel,
  makePath,
  makeRect,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Нож без выделения: `closedPrimitiveIdsCrossedBySegment` находит замкнутые
 * фигуры, которые пересекает отрезок a–b (внешний контур, конец внутри,
 * касание ребра). Открытые линии/кривые и метки не участвуют; дырки не
 * уточняют пересечение — считается внешний контур.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });

const SQUARE: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'floor')!,
  id: 'sp_0000000001',
};
const CIRCLE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000003',
};
const CLOSED_PATH: ScenePathPrimitive = makePath(
  GRID,
  [point(3, 12), point(7, 12), point(5, 15)],
  { role: 'water', closed: true },
);
const OPEN_PATH = makePath(GRID, [point(14, 12), point(20, 12)], {
  role: 'wall',
  closed: false,
});
const LINE = makeLabel(GRID, point(16, 14), 'Метка');

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

describe('closedPrimitiveIdsCrossedBySegment', () => {
  const source = sceneWith(SQUARE, CIRCLE, CLOSED_PATH, OPEN_PATH, LINE);

  it('находит замкнутые фигуры, которые пересекает отрезок', () => {
    // Отрезок через квадрат и круг; метку и открытую кривую не задевает.
    const through = closedPrimitiveIdsCrossedBySegment(
      source,
      point(0, 5),
      point(12, 5),
    );
    expect(through).toContain(SQUARE.id);
    expect(through).toContain(CIRCLE.id);
    expect(through).not.toContain(OPEN_PATH.id);
    expect(through).not.toContain(LINE.id);

    // Конец отрезка внутри фигуры — тоже пересечение.
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE),
        point(5, 5),
        point(14, 5),
      ),
    ).toEqual([SQUARE.id]);
    // Отрезок целиком внутри.
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE),
        point(4, 4),
        point(6, 6),
      ),
    ).toEqual([SQUARE.id]);
    // Касание ребра.
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE),
        point(10, 5),
        point(14, 5),
      ),
    ).toEqual([SQUARE.id]);

    // Замкнутая кривая ловится по сэмплам, открытая — никогда.
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(CLOSED_PATH),
        point(0, 13),
        point(12, 13),
      ),
    ).toEqual([CLOSED_PATH.id]);
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(OPEN_PATH),
        point(0, 12),
        point(24, 12),
      ),
    ).toEqual([]);
  });

  it('не находит фигуры, которые отрезок не задел', () => {
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE),
        point(0, 0),
        point(2, 0),
      ),
    ).toEqual([]);
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE, CIRCLE),
        point(11, 14),
        point(14, 15),
      ),
    ).toEqual([]);
    // Вырожденный отрезок не режет.
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(SQUARE),
        point(5, 5),
        point(5, 5),
      ),
    ).toEqual([]);
  });

  it('дырки не уточняют пересечение: считается внешний контур', () => {
    const donut: SceneShapePrimitive = {
      id: 'sp_0000000004',
      kind: 'polygon',
      role: 'water',
      opacity: 1,
      points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
      holes: [[point(6, 6), point(8, 6), point(8, 8), point(6, 8)]],
    };
    expect(
      closedPrimitiveIdsCrossedBySegment(
        sceneWith(donut),
        point(7, 6.5),
        point(7, 7.5),
      ),
    ).toEqual([donut.id]);
  });

  it('возвращает id в порядке сцены', () => {
    const reversed = sceneWith(CIRCLE, SQUARE);
    expect(
      closedPrimitiveIdsCrossedBySegment(reversed, point(0, 5), point(12, 5)),
    ).toEqual([CIRCLE.id, SQUARE.id]);
  });
});
