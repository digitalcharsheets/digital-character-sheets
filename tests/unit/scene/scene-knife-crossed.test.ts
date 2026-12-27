import { describe, expect, it } from 'vitest';

import {
  closedPrimitiveIdsCrossedBySegment,
  knifePrimitiveIdsCrossedBySegment,
  makeEllipse,
  makeLabel,
  makePath,
  makePolyline,
  makeRect,
  type ScenePathPrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import { point, sceneWith } from '@tests/support/scene-knife-curves';

/**
 * Таргетинг ножа без выделения. `closedPrimitiveIdsCrossedBySegment` находит
 * замкнутые фигуры, которые пересекает отрезок a–b: старые формы — по
 * внешнему контуру (конец внутри, пересечение/касание ребра, дырки не
 * уточняют); `arc`/`path` — по замкнутым контурам ядра L/A/C. Открытые
 * линии/кривые и метки не участвуют.
 *
 * `knifePrimitiveIdsCrossedBySegment`: Split — замкнутые фигуры по правилу
 * выше плюс открытые стены, которые отрезок пересекает/задевает; Window —
 * стены по пересечению контура и заливки (замкнутые фигуры с ролью не
 * `wall`/`door`), если отрезок пересекает область/контур или лежит внутри.
 * `isKnifeEligible` — что вообще можно резать в каждом режиме. Дуги/`path` и
 * Window-заливки подробнее — в `scene-knife-targeting.test.ts`.
 */

const SQUARE: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'floor')!,
  id: 'sp_0000000001',
};
const CIRCLE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000003',
};
const CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 12), point(7, 12), point(5, 15)], {
    role: 'water',
    closed: true,
  }),
  id: 'sp_0000000004',
};
const OPEN_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(14, 12), point(20, 12)], {
    role: 'wall',
    closed: false,
  }),
  id: 'sp_0000000005',
};
const LINE = makeLabel(GRID, point(16, 14), 'Метка');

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

    // Замкнутая кривая (v7 path) ловится по ядру, открытая — никогда.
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
      id: 'sp_0000000006',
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

const FLOOR_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(8, 8), 'floor')!,
  id: 'sp_0000000011',
};
const WALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(10, 2), point(14, 8), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000012',
};
const OPEN_WALL: SceneShapePrimitive = {
  ...makePolyline([point(2, 10), point(12, 10)], 'wall'),
  id: 'sp_0000000013',
};
const OPEN_DECOR: SceneShapePrimitive = {
  ...makePolyline([point(2, 12), point(12, 12)], 'decor'),
  id: 'sp_0000000014',
};
const WALL_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(16, 2), point(22, 8), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000015',
};
const WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(
    GRID,
    [point(16, 10), point(20, 10), point(20, 14), point(16, 14)],
    { role: 'wall', closed: true },
  ),
  wallMode: 'line',
  id: 'sp_0000000016',
};

describe('knifePrimitiveIdsCrossedBySegment: старые формы', () => {
  // Порядок сцены намеренно не совпадает с порядком ответа: открытая стена
  // стоит первой, а замкнутый пол — второй.
  const source = sceneWith(
    OPEN_WALL,
    FLOOR_RECT,
    WALL_RECT,
    OPEN_DECOR,
    WALL_ELLIPSE,
    WALL_CLOSED_PATH,
    LINE,
  );

  it('split: замкнутые фигуры по правилу фигур плюс стены', () => {
    // Горизонталь y=5: пол, прямоугольная стена и эллипс-стена; открытые
    // стены/не-стены и метка не задеты.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(0, 5), point(24, 5)),
    ).toEqual([FLOOR_RECT.id, WALL_RECT.id, WALL_ELLIPSE.id]);

    // Вертикаль x=4: открытая стена (y=10) и пол; открытая не-стена (y=12)
    // игнорируется. Порядок — как в сцене.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 0), point(4, 14)),
    ).toEqual([OPEN_WALL.id, FLOOR_RECT.id]);

    // Конец отрезка внутри замкнутой стены/пола — тоже повод для разреза.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(11, 5), point(12, 6)),
    ).toEqual([WALL_RECT.id]);
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 4), point(5, 5)),
    ).toEqual([FLOOR_RECT.id]);
    // Эллипс-стена: конец внутри.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(19, 5), point(20, 6)),
    ).toEqual([WALL_ELLIPSE.id]);

    // Касание конца открытой стены «задевает» её.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(12, 10), point(14, 10)),
    ).toEqual([OPEN_WALL.id]);
    // Замкнутая кривая-стена ловится пересечением контура.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(14, 12), point(22, 12)),
    ).toEqual([WALL_CLOSED_PATH.id]);

    // Мимо всего и вырожденный отрезок — пусто.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(0, 15), point(1, 15)),
    ).toEqual([]);
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(5, 5), point(5, 5)),
    ).toEqual([]);
    // По умолчанию режим split.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 0), point(4, 14)),
    ).toEqual(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 0), point(4, 14), {
        mode: 'split',
      }),
    );
  });

  it('window: стены по контуру плюс заливки по области/контуру', () => {
    // Горизонталь y=5: прямоугольная стена, эллипс-стена и пол-заливка.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(0, 5), point(24, 5), {
        mode: 'window',
      }),
    ).toEqual([FLOOR_RECT.id, WALL_RECT.id, WALL_ELLIPSE.id]);

    // Вертикаль x=4: открытая стена и пол-заливка; не-стены не в счёт.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 0), point(4, 14), {
        mode: 'window',
      }),
    ).toEqual([OPEN_WALL.id, FLOOR_RECT.id]);

    // Пересечение с замкнутой кривой-стеной и открытой стеной.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(14, 12), point(22, 12), {
        mode: 'window',
      }),
    ).toEqual([WALL_CLOSED_PATH.id]);
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(0, 10), point(24, 10), {
        mode: 'window',
      }),
    ).toEqual([OPEN_WALL.id, WALL_CLOSED_PATH.id]);

    // Отрезок целиком внутри замкнутой СТЕНЫ контур не пересекает — окно по
    // ней не создаётся (в отличие от split).
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(11, 5), point(12, 6), {
        mode: 'window',
      }),
    ).toEqual([]);
    // Внутри эллипса-СТЕНЫ — тоже не цель «Окна».
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(19, 5), point(20, 6), {
        mode: 'window',
      }),
    ).toEqual([]);
    // А внутри заливки (пола) отрезок — цель: щель может быть и внутри.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(4, 4), point(5, 5), {
        mode: 'window',
      }),
    ).toEqual([FLOOR_RECT.id]);
    // Открытая не-стена и метка не выбираются, даже если их пересечь.
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(0, 15), point(1, 15), {
        mode: 'window',
      }),
    ).toEqual([]);
    expect(
      knifePrimitiveIdsCrossedBySegment(source, point(5, 5), point(5, 5), {
        mode: 'window',
      }),
    ).toEqual([]);
  });

  it('не возвращает дублей', () => {
    for (const mode of ['split', 'window'] as const) {
      const ids = knifePrimitiveIdsCrossedBySegment(
        source,
        point(0, 5),
        point(24, 5),
        { mode },
      );
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
