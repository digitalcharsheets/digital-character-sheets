import { describe, expect, it } from 'vitest';

import {
  makePath,
  SCENE_PALETTE,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  dioramaMarkup,
  flatMarkup,
  lContour,
  point,
  primitiveBlock,
} from '@tests/support/curve-render-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Новые кривые v7 в тех же правилах, что и старые фигуры: open — линия
 * (stroke + width), closed — заливка ролью, wall/door — только обводка,
 * dash/dashSpacing как у фигур; flat и диорама берут стиль из `surfaceStyle`.
 */

function openArc(
  overrides: Partial<SceneArcPrimitive> = {},
): SceneArcPrimitive {
  return {
    id: 'sp_arc_open',
    kind: 'arc',
    role: 'water',
    opacity: 1,
    cx: 6,
    cy: 6,
    rx: 2,
    ry: 2,
    start: 0,
    end: 180,
    closed: false,
    ...overrides,
  };
}

function closedArc(
  overrides: Partial<SceneArcPrimitive> = {},
): SceneArcPrimitive {
  const arc = { ...openArc(), closed: true, ...overrides };
  return arc.role === 'wall' ? { ...arc, wallMode: 'line' } : arc;
}

const MIXED_PATH: ScenePathPrimitive = {
  id: 'sp_mixed_path',
  kind: 'path',
  role: 'water',
  opacity: 1,
  fillRule: 'evenodd',
  contours: [
    lContour([point(2, 2), point(6, 2), point(6, 6), point(2, 6)]),
    lContour([point(8, 2), point(12, 2), point(12, 6)], false),
  ],
};

function openCurve(
  role: 'wall' | 'door' | 'water',
  width?: number,
): ScenePathPrimitive {
  return makePath(GRID, [point(2, 2), point(10, 2)], {
    role,
    closed: false,
    ...(width === undefined ? {} : { width }),
  });
}

function closedCurve(
  role: 'wall' | 'floor' | 'hazard',
  extra: { dash?: boolean; dashSpacing?: number; width?: number } = {},
): ScenePathPrimitive {
  return {
    ...makePath(GRID, [point(2, 2), point(6, 2), point(6, 6), point(2, 6)], {
      role,
      closed: true,
    }),
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    ...extra,
  };
}

describe('surface style: arc', () => {
  it('open — линия с width, closed — заливка; wall/door — только обводка', () => {
    const flat = flatMarkup([
      openArc({ id: 'arc_open_water', role: 'water', width: 0.4 }),
      openArc({ id: 'arc_open_door', role: 'door' }),
      closedArc({ id: 'arc_closed_floor', role: 'floor' }),
      closedArc({ id: 'arc_closed_hazard', role: 'hazard' }),
      closedArc({ id: 'arc_closed_wall', role: 'wall' }),
      closedArc({ id: 'arc_closed_door', role: 'door' }),
    ]);
    const water = primitiveBlock(flat, 'arc_open_water');
    expect(water).toContain('fill="none"');
    expect(water).toContain(`stroke="${SCENE_PALETTE.water}"`);
    expect(water).toContain('stroke-width="16"');
    expect(water).not.toContain('stroke-dasharray');

    // Дверь-дуга без width: у arc/path дефолт 0.24 (9.6 px), пунктир роли.
    const openDoor = primitiveBlock(flat, 'arc_open_door');
    expect(openDoor).toContain('fill="none"');
    expect(openDoor).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(openDoor).toContain('stroke-width="9.6"');
    expect(openDoor).toContain('stroke-dasharray="7.2 5.6"');

    const floor = primitiveBlock(flat, 'arc_closed_floor');
    expect(floor).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(floor).not.toContain('stroke="');

    // hazard пунктирен по роли, поэтому к заливке добавляется обводка.
    const hazard = primitiveBlock(flat, 'arc_closed_hazard');
    expect(hazard).toContain(`fill="${SCENE_PALETTE.hazard}"`);
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazard).toContain('stroke-dasharray="7.2 5.6"');

    const wall = primitiveBlock(flat, 'arc_closed_wall');
    expect(wall).toContain('fill="none"');
    expect(wall).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(wall).toContain('stroke-width="9.6"');
    expect(wall).not.toContain('stroke-dasharray');

    const closedDoor = primitiveBlock(flat, 'arc_closed_door');
    expect(closedDoor).toContain('fill="none"');
    expect(closedDoor).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(closedDoor).toContain('stroke-dasharray="7.2 5.6"');
  });
});

describe('surface style: v7 path', () => {
  it('open — линия, closed — заливка; width и dash как у фигур', () => {
    const openWall = { ...openCurve('wall', 0.5), id: 'sp_open_wall' };
    const openDoor = { ...openCurve('door', 0.2), id: 'sp_open_door' };
    const closedFloor = { ...closedCurve('floor'), id: 'sp_closed_floor' };
    const closedHazard = {
      ...closedCurve('hazard', { dash: true, dashSpacing: 4 }),
      id: 'sp_closed_hazard',
    };
    // v7: width у замкнутой стены задаёт толщину обводки.
    const closedWall = {
      ...closedCurve('wall', { dash: true, dashSpacing: 3, width: 0.5 }),
      id: 'sp_closed_wall',
    };
    // Замкнутая заливка без dash: width не влияет, обводки нет.
    const closedFloorWide = {
      ...closedCurve('floor', { width: 0.8 }),
      id: 'sp_closed_floor_wide',
    };
    const flat = flatMarkup([
      openWall,
      openDoor,
      closedFloor,
      closedHazard,
      closedWall,
      closedFloorWide,
    ]);

    const openWallHtml = primitiveBlock(flat, 'sp_open_wall');
    expect(openWallHtml).toContain('fill="none"');
    expect(openWallHtml).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(openWallHtml).toContain('stroke-width="20"');
    expect(openWallHtml).not.toContain('stroke-dasharray');

    const openDoorHtml = primitiveBlock(flat, 'sp_open_door');
    expect(openDoorHtml).toContain('fill="none"');
    expect(openDoorHtml).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    expect(openDoorHtml).toContain('stroke-width="8"');
    expect(openDoorHtml).toContain('stroke-dasharray="7.2 5.6"');

    const closedFloorHtml = primitiveBlock(flat, 'sp_closed_floor');
    expect(closedFloorHtml).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(closedFloorHtml).not.toContain('stroke="');

    // 9.6 px × dashSpacing 4.
    const closedHazardHtml = primitiveBlock(flat, 'sp_closed_hazard');
    expect(closedHazardHtml).toContain(`fill="${SCENE_PALETTE.hazard}"`);
    expect(closedHazardHtml).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(closedHazardHtml).toContain('stroke-dasharray="38.4 38.4"');

    // 20 px × dashSpacing 3.
    const closedWallHtml = primitiveBlock(flat, 'sp_closed_wall');
    expect(closedWallHtml).toContain('fill="none"');
    expect(closedWallHtml).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(closedWallHtml).toContain('stroke-width="20"');
    expect(closedWallHtml).toContain('stroke-dasharray="60 60"');

    const closedFloorWideHtml = primitiveBlock(flat, 'sp_closed_floor_wide');
    expect(closedFloorWideHtml).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(closedFloorWideHtml).not.toContain('stroke="');
  });

  it('смешанный path: замкнутый слой залит, открытый — обведён', () => {
    const flat = flatMarkup([MIXED_PATH]);
    const mixed = primitiveBlock(flat, MIXED_PATH.id);
    expect(mixed.match(/<path /gu)).toHaveLength(2);
    const paths = [...mixed.matchAll(/<path ([^>]*)>/gu)].map((m) => m[1]);
    expect(paths[0]).toContain(`fill="${SCENE_PALETTE.water}"`);
    expect(paths[0]).toContain('fill-rule="evenodd"');
    expect(paths[0]).not.toContain('stroke="');
    expect(paths[1]).toContain('fill="none"');
    expect(paths[1]).toContain(`stroke="${SCENE_PALETTE.water}"`);
    expect(paths[1]).toContain('stroke-width="9.6"');
  });

  it('диорама: те же правила для arc и path', () => {
    const markup = dioramaMarkup([
      closedArc({ id: 'arc_floor', role: 'floor' }),
      closedArc({ id: 'arc_hazard', role: 'hazard' }),
      closedArc({ id: 'arc_wall', role: 'wall' }),
      MIXED_PATH,
    ]);

    const floorArc = primitiveBlock(markup, 'arc_floor');
    expect(floorArc).toContain('<polygon points="');
    expect(floorArc).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(floorArc).not.toContain('stroke="');

    const hazardArc = primitiveBlock(markup, 'arc_hazard');
    expect(hazardArc).toContain('<polygon points="');
    expect(hazardArc).toContain(`fill="${SCENE_PALETTE.hazard}"`);
    expect(hazardArc).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    expect(hazardArc).toContain('stroke-dasharray="7.2 5.6"');

    // wall-дуга экструдируется, а не лежит на полу.
    expect(markup).not.toContain('data-primitive-id="arc_wall"');
    expect(markup).toContain('data-wall-id="arc_wall:s0"');

    const mixed = primitiveBlock(markup, MIXED_PATH.id);
    expect(mixed.match(/<path /gu)).toHaveLength(2);
    const paths = [...mixed.matchAll(/<path ([^>]*)>/gu)].map((m) => m[1]);
    expect(paths[0]).toContain(`fill="${SCENE_PALETTE.water}"`);
    expect(paths[0]).toContain('fill-rule="evenodd"');
    expect(paths[1]).toContain('fill="none"');
    expect(paths[1]).toContain(`stroke="${SCENE_PALETTE.water}"`);
  });
});
