import { describe, expect, it } from 'vitest';

import {
  knifePrimitiveIdsCrossedBySegment,
  makeRect,
  type KnifeMode,
  type ScenePoint,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcPrimitive,
  circlePath,
  pathPrimitive,
  point,
  rectContour,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: TARGETING CURVES AND FILLS ────────────────────
 * Таргетинг «когда ничего не выделено» для дуг, `path` и Window-заливок:
 *  - Split: замкнутые `arc`/`path` (по контурам ядра) и открытые стены;
 *  - Window: стены — по пересечению контура (отрезок внутри замкнутой стены
 *    цель не создаёт); заливки — если отрезок пересекает область/контур или
 *    лежит внутри (щель возможна и внутри; дырка заливку не задевает, если
 *    отрезок целиком в ней).
 * Дверь — не стена и не заливка «Окна»; открытые не-стены не цели.
 */

function crossed(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
  mode: KnifeMode = 'split',
): string[] {
  return knifePrimitiveIdsCrossedBySegment(scene, a, b, { mode });
}

/** Верхняя полудуга вокруг (8,8) r=3: от (5,8) через (8,5) к (11,8). */
const OPEN_ARC_WALL = arcPrimitive(
  'sp_0000000001',
  { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
  { role: 'wall' },
);
const DOME_FILL = arcPrimitive(
  'sp_0000000002',
  { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
  { closed: true, role: 'water' },
);
const CIRCLE_FILL = circlePath('sp_0000000003', 8, 8, 3, { role: 'floor' });
const RING_FILL = pathPrimitive(
  'sp_0000000004',
  [rectContour(2, 2, 10, 10), rectContour(6, 6, 2, 2)],
  { role: 'water', label: 'Кольцо' },
);
const DOOR: SceneShapePrimitive = {
  ...makeRect(GRID, point(10, 2), point(14, 8), 'door')!,
  id: 'sp_0000000005',
  label: 'Дверь',
};

describe('targeting: замкнутые дуги и path (Split)', () => {
  it('закрытая arc-стена: пересечение, конец внутри и касание — цель; мимо — нет', () => {
    const wall = arcPrimitive(
      'sp_0000000010',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, role: 'wall', wallMode: 'line' },
    );
    // y=7 пересекает дугу дважды.
    expect(crossed(sceneWith(wall), point(4, 7), point(12, 7))).toEqual([
      wall.id,
    ]);
    // Конец (8,7) внутри полукруга.
    expect(crossed(sceneWith(wall), point(8, 7), point(12, 7))).toEqual([
      wall.id,
    ]);
    // y=5 — касание верхушки: задевает контур (как касание ребра у полигона).
    expect(crossed(sceneWith(wall), point(0, 5), point(16, 5))).toEqual([
      wall.id,
    ]);
    // Мимо и вырожденный отрезок.
    expect(crossed(sceneWith(wall), point(0, 0), point(2, 2))).toEqual([]);
    expect(crossed(sceneWith(wall), point(8, 8), point(8, 8))).toEqual([]);
  });

  it('закрытая arc-заливка и path-круг: пересечение и точка внутри — цель', () => {
    expect(crossed(sceneWith(DOME_FILL), point(0, 7), point(16, 7))).toEqual([
      DOME_FILL.id,
    ]);
    expect(crossed(sceneWith(DOME_FILL), point(8, 7), point(12, 7))).toEqual([
      DOME_FILL.id,
    ]);
    expect(crossed(sceneWith(DOME_FILL), point(0, 0), point(2, 2))).toEqual([]);

    // Круг-заливка path: отрезок через центр, конец внутри, отрезок внутри.
    expect(crossed(sceneWith(CIRCLE_FILL), point(0, 8), point(16, 8))).toEqual([
      CIRCLE_FILL.id,
    ]);
    expect(crossed(sceneWith(CIRCLE_FILL), point(8, 8), point(9, 8))).toEqual([
      CIRCLE_FILL.id,
    ]);
    expect(crossed(sceneWith(CIRCLE_FILL), point(7, 7), point(9, 9))).toEqual([
      CIRCLE_FILL.id,
    ]);
    expect(
      crossed(sceneWith(CIRCLE_FILL), point(12, 0), point(12, 10)),
    ).toEqual([]);
  });

  it('path с дыркой: Split считает внешний контур (отрезок в дырке — цель)', () => {
    expect(crossed(sceneWith(RING_FILL), point(7, 6.5), point(7, 7.5))).toEqual(
      [RING_FILL.id],
    );
    expect(crossed(sceneWith(RING_FILL), point(0, 5), point(16, 5))).toEqual([
      RING_FILL.id,
    ]);
    expect(crossed(sceneWith(RING_FILL), point(14, 14), point(16, 16))).toEqual(
      [],
    );
  });

  it('открытая arc-стена: пересечение и касание конца — цель; внутри/мимо — нет', () => {
    expect(crossed(sceneWith(OPEN_ARC_WALL), point(8, 0), point(8, 7))).toEqual(
      [OPEN_ARC_WALL.id],
    );
    // Отрезок из конца дуги (11,8) вниз задевает конец.
    expect(
      crossed(sceneWith(OPEN_ARC_WALL), point(11, 8), point(11, 11)),
    ).toEqual([OPEN_ARC_WALL.id]);
    // Внутри (под дугой) контур не задет.
    expect(crossed(sceneWith(OPEN_ARC_WALL), point(6, 6), point(7, 7))).toEqual(
      [],
    );
    expect(crossed(sceneWith(OPEN_ARC_WALL), point(0, 0), point(2, 2))).toEqual(
      [],
    );
  });

  it('открытые не-стены (arc/path) — не цели Split, даже если их пересечь', () => {
    const openDecorPath = pathPrimitive(
      'sp_0000000011',
      [
        {
          closed: false,
          start: point(2, 12),
          segments: [{ type: 'L', x: 10, y: 12 }],
        },
      ],
      { role: 'decor' },
    );
    const openDecorArc = arcPrimitive(
      'sp_0000000012',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { role: 'decor' },
    );
    expect(
      crossed(
        sceneWith(openDecorPath, openDecorArc),
        point(6, 0),
        point(6, 14),
      ),
    ).toEqual([]);
  });
});

describe('targeting: Window — стены по контуру, заливки по области', () => {
  it('закрытая arc-стена: контур пересечён — цель; отрезок внутри — нет', () => {
    const wall = arcPrimitive(
      'sp_0000000020',
      { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
      { closed: true, role: 'wall', wallMode: 'line' },
    );
    expect(
      crossed(sceneWith(wall), point(8, 0), point(8, 7), 'window'),
    ).toEqual([wall.id]);
    expect(
      crossed(sceneWith(wall), point(4, 7), point(12, 7), 'window'),
    ).toEqual([wall.id]);
    // Оба конца внутри полукруга — контур не пересечён.
    expect(
      crossed(sceneWith(wall), point(8, 6), point(9, 6), 'window'),
    ).toEqual([]);
    expect(
      crossed(sceneWith(wall), point(0, 0), point(2, 2), 'window'),
    ).toEqual([]);
  });

  it('закрытая arc-заливка: пересечение, конец внутри и отрезок внутри — цель', () => {
    expect(
      crossed(sceneWith(DOME_FILL), point(8, 0), point(8, 7), 'window'),
    ).toEqual([DOME_FILL.id]);
    expect(
      crossed(sceneWith(DOME_FILL), point(8, 6), point(9, 6), 'window'),
    ).toEqual([DOME_FILL.id]);
    expect(
      crossed(sceneWith(DOME_FILL), point(0, 0), point(2, 2), 'window'),
    ).toEqual([]);
    // Касание верхушки — пересечение контура (цель; операция может дать no-op).
    expect(
      crossed(sceneWith(DOME_FILL), point(0, 5), point(16, 5), 'window'),
    ).toEqual([DOME_FILL.id]);
  });

  it('path-круг: пересечение/внутри — цель; мимо — нет', () => {
    expect(
      crossed(sceneWith(CIRCLE_FILL), point(0, 8), point(16, 8), 'window'),
    ).toEqual([CIRCLE_FILL.id]);
    expect(
      crossed(sceneWith(CIRCLE_FILL), point(8, 8), point(9, 8), 'window'),
    ).toEqual([CIRCLE_FILL.id]);
    expect(
      crossed(sceneWith(CIRCLE_FILL), point(7, 7), point(9, 9), 'window'),
    ).toEqual([CIRCLE_FILL.id]);
    expect(
      crossed(sceneWith(CIRCLE_FILL), point(12, 0), point(12, 10), 'window'),
    ).toEqual([]);
  });

  it('path-заливка с дыркой: отрезок в дырке — не цель; из заливки в дырку — цель', () => {
    expect(
      crossed(sceneWith(RING_FILL), point(7, 6.5), point(7, 7.5), 'window'),
    ).toEqual([]);
    expect(
      crossed(sceneWith(RING_FILL), point(5, 7), point(7, 7), 'window'),
    ).toEqual([RING_FILL.id]);
    expect(
      crossed(sceneWith(RING_FILL), point(0, 5), point(16, 5), 'window'),
    ).toEqual([RING_FILL.id]);
    expect(
      crossed(sceneWith(RING_FILL), point(14, 14), point(16, 16), 'window'),
    ).toEqual([]);
  });

  it('path-круг-стена: контур пересечён — цель; отрезок внутри — нет', () => {
    const circleWall = circlePath('sp_0000000021', 8, 8, 3, { role: 'wall' });
    expect(
      crossed(sceneWith(circleWall), point(8, 0), point(8, 8), 'window'),
    ).toEqual([circleWall.id]);
    expect(
      crossed(sceneWith(circleWall), point(8, 6), point(9, 6), 'window'),
    ).toEqual([]);
    expect(
      crossed(sceneWith(circleWall), point(0, 0), point(2, 2), 'window'),
    ).toEqual([]);
  });

  it('дверь: Split — замкнутая фигура, Window — не цель', () => {
    const source = sceneWith(DOOR);
    // Split: дверь-заливка режется как замкнутая фигура.
    expect(crossed(source, point(0, 5), point(24, 5), 'split')).toEqual([
      DOOR.id,
    ]);
    // Window: дверь не стена и не заливка.
    expect(crossed(source, point(0, 5), point(24, 5), 'window')).toEqual([]);
    expect(crossed(source, point(12, 3), point(13, 4), 'window')).toEqual([]);
  });
});

describe('targeting: порядок сцены и отсутствие дублей', () => {
  it('возвращает id в порядке сцены, без дублей (split и window)', () => {
    // Круг-заливка (5..11 × 5..11), верхняя дуга-стена (y 5..8) и дверь.
    const scene = sceneWith(CIRCLE_FILL, OPEN_ARC_WALL, DOOR);
    const vertical: ScenePoint[] = [point(8, 0), point(8, 16)];
    expect(crossed(scene, vertical[0], vertical[1], 'split')).toEqual([
      CIRCLE_FILL.id,
      OPEN_ARC_WALL.id,
    ]);
    expect(crossed(scene, vertical[0], vertical[1], 'window')).toEqual([
      CIRCLE_FILL.id,
      OPEN_ARC_WALL.id,
    ]);
    const reversed = sceneWith(DOOR, OPEN_ARC_WALL, CIRCLE_FILL);
    expect(crossed(reversed, vertical[0], vertical[1], 'split')).toEqual([
      OPEN_ARC_WALL.id,
      CIRCLE_FILL.id,
    ]);
    expect(crossed(reversed, vertical[0], vertical[1], 'window')).toEqual([
      OPEN_ARC_WALL.id,
      CIRCLE_FILL.id,
    ]);
    for (const mode of ['split', 'window'] as const) {
      const ids = crossed(scene, vertical[0], vertical[1], mode);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('вырожденный отрезок и NaN не дают целей', () => {
    const scene = sceneWith(CIRCLE_FILL, OPEN_ARC_WALL);
    expect(crossed(scene, point(8, 8), point(8, 8))).toEqual([]);
    expect(crossed(scene, point(Number.NaN, 0), point(8, 16))).toEqual([]);
    expect(
      crossed(scene, point(Number.NaN, 0), point(8, 16), 'window'),
    ).toEqual([]);
  });
});
