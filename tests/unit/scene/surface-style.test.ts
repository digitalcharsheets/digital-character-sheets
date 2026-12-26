import { describe, expect, it } from 'vitest';

import {
  SCENE_PALETTE,
  surfaceStyle,
  surfaceSwatch,
  wallDashArray,
  wallWidthCells,
  type ScenePrimitiveRole,
  type SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SURFACE STYLE TESTS ─────────────────────────────────────────
 * Один стиль ролей для flat и диорамы: door/hazard пунктирны везде (включая
 * polyline), wall сплошной с уважением пользовательского dash, decor с
 * пунктиром обводится цветом decor. Здесь — чистая таблица правил; отрисовку
 * обоими рендерерами проверяет `scene-svg-surface.test.ts`.
 */

type DashExtras = { dash?: boolean; dashSpacing?: number; width?: number };

function rect(
  role: ScenePrimitiveRole,
  extra: DashExtras = {},
): SceneShapePrimitive {
  return {
    id: 'sp_rect',
    kind: 'rect',
    role,
    opacity: 1,
    x: 1,
    y: 1,
    w: 4,
    h: 3,
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    ...extra,
  };
}

function ellipse(
  role: ScenePrimitiveRole,
  extra: DashExtras = {},
): SceneShapePrimitive {
  return {
    id: 'sp_ellipse',
    kind: 'ellipse',
    role,
    opacity: 1,
    cx: 4,
    cy: 4,
    rx: 2,
    ry: 1,
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    ...extra,
  };
}

function polyline(
  role: ScenePrimitiveRole,
  extra: DashExtras = {},
): SceneShapePrimitive {
  return {
    id: 'sp_polyline',
    kind: 'polyline',
    role,
    opacity: 1,
    points: [
      { x: 1, y: 2 },
      { x: 5, y: 2 },
    ],
    ...extra,
  };
}

const ROLE_DASH = '7.2 5.6';

describe('surfaceStyle: роли и пунктир', () => {
  it('door и hazard пунктирны во всех формах, включая polyline', () => {
    expect(surfaceStyle(rect('door'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 8,
      dashArray: ROLE_DASH,
    });
    expect(surfaceStyle(ellipse('door'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 8,
      dashArray: ROLE_DASH,
    });
    expect(surfaceStyle(polyline('door'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 8,
      dashArray: ROLE_DASH,
    });
    // Толщина polyline берётся из `width`; пунктир роли остаётся.
    expect(surfaceStyle(polyline('door', { width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 20,
      dashArray: ROLE_DASH,
    });

    expect(surfaceStyle(rect('hazard'))).toEqual({
      fill: SCENE_PALETTE.hazard,
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
    expect(surfaceStyle(polyline('hazard', { width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 20,
      dashArray: ROLE_DASH,
    });
  });

  it('wall сплошной; пользовательский dash/dashSpacing уважается', () => {
    expect(surfaceStyle(rect('wall'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 9.6,
    });
    expect(surfaceStyle(polyline('wall', { width: 0.35 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 14,
    });
    // Стена с явным dash: шаг — толщина × dashSpacing (9.6 × 4 = 38.4).
    expect(surfaceStyle(rect('wall', { dash: true, dashSpacing: 4 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 9.6,
      dashArray: '38.4 38.4',
    });
    expect(
      surfaceStyle(
        polyline('wall', { width: 0.5, dash: true, dashSpacing: 3 }),
      ),
    ).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 20,
      dashArray: '60 60',
    });
  });

  it('decor-пунктир рисуется цветом decor, а не пола', () => {
    expect(surfaceStyle(rect('decor', { dash: true }))).toEqual({
      fill: SCENE_PALETTE.decor,
      stroke: SCENE_PALETTE.decor,
      strokeWidth: 9.6,
      dashArray: '19.2 19.2',
    });
    expect(
      surfaceStyle(ellipse('decor', { dash: true, dashSpacing: 1 })),
    ).toEqual({
      fill: SCENE_PALETTE.decor,
      stroke: SCENE_PALETTE.decor,
      strokeWidth: 9.6,
      dashArray: '9.6 9.6',
    });
    // Decor-полилиния тоже обводится decor, а не цветом пола.
    expect(surfaceStyle(polyline('decor', { width: 0.4 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.decor,
      strokeWidth: 16,
    });
    expect(surfaceStyle(polyline('decor', { dash: true }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.decor,
      strokeWidth: 9.6,
      dashArray: '19.2 19.2',
    });
  });

  it('сплошные floor/water — только заливка; пользовательский dash добавляет обводку', () => {
    expect(surfaceStyle(rect('floor'))).toEqual({ fill: SCENE_PALETTE.floor });
    expect(surfaceStyle(rect('water'))).toEqual({ fill: SCENE_PALETTE.water });
    expect(surfaceStyle(ellipse('decor'))).toEqual({
      fill: SCENE_PALETTE.decor,
    });
    expect(surfaceStyle(rect('floor', { dash: true }))).toEqual({
      fill: SCENE_PALETTE.floor,
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 9.6,
      dashArray: '19.2 19.2',
    });
    expect(surfaceStyle(rect('water', { dash: true }))).toEqual({
      fill: SCENE_PALETTE.water,
      stroke: SCENE_PALETTE.water,
      strokeWidth: 9.6,
      dashArray: '19.2 19.2',
    });
    // Полилиния без роли-пунктира сплошная и обводится цветом роли.
    expect(surfaceStyle(polyline('floor'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 9.6,
    });
    expect(surfaceStyle(polyline('water'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.water,
      strokeWidth: 9.6,
    });
  });

  it('dashSpacing без dash не меняет шаг роли и не делает wall пунктирным', () => {
    // У hazard шаг роли остаётся прежним: dashSpacing действует только с dash.
    expect(surfaceStyle(rect('hazard', { dashSpacing: 9 }))).toEqual({
      fill: SCENE_PALETTE.hazard,
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
    // Wall без dash остаётся сплошным.
    expect(surfaceStyle(rect('wall', { dashSpacing: 9 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 9.6,
    });
  });

  it('стена: толщина и шаг пунктира — общие для flat и диорамы', () => {
    // С v11 `width` хранит любая фигура: rect/ellipse/polygon/замкнутая arc
    // читают его так же, как polyline/открытая arc/path; без width — 0.24.
    expect(wallWidthCells(polyline('wall', { width: 0.5 }))).toBe(0.5);
    expect(wallWidthCells(rect('wall'))).toBe(0.24);
    const wideRect = Object.assign(rect('wall'), { width: 0.5 });
    expect(wallWidthCells(wideRect)).toBe(0.5);
    expect(surfaceStyle(wideRect)).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 20,
    });
    expect(surfaceStyle(ellipse('wall', { width: 0.75 })).strokeWidth).toBe(30);
    // Закрытая заливка без обводки width не показывает: только fill.
    expect(surfaceStyle(rect('floor', { width: 1.5 }))).toEqual({
      fill: SCENE_PALETTE.floor,
    });
    expect(surfaceStyle(rect('floor', { width: 1.5, dash: true }))).toEqual({
      fill: SCENE_PALETTE.floor,
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 60,
      dashArray: '120 120',
    });
    // Шаг: штрих и пробел — `dashSpacing` толщин; те же числа, что в диораме.
    expect(wallDashArray(9.6, 3)).toBe('28.8 28.8');
    expect(wallDashArray(20, undefined)).toBe('40 40');
    expect(wallDashArray(9.6, 5)).toBe('48 48');
  });

  it('пользовательский dash у hazard/door задаёт свой шаг вместо ролевого', () => {
    expect(
      surfaceStyle(polyline('hazard', { dash: true, dashSpacing: 3 })),
    ).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: '28.8 28.8',
    });
    expect(
      surfaceStyle(ellipse('door', { dash: true, dashSpacing: 2 })),
    ).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 8,
      dashArray: '16 16',
    });
  });
});

describe('surfaceSwatch: образцы для легенды ТВ', () => {
  it('все шесть ролей имеют цвет, которым роль рисуется на карте', () => {
    expect(surfaceSwatch('floor')).toBe(SCENE_PALETTE.floor);
    expect(surfaceSwatch('wall')).toBe(SCENE_PALETTE.wallEdge);
    expect(surfaceSwatch('water')).toBe(SCENE_PALETTE.water);
    expect(surfaceSwatch('hazard')).toBe(SCENE_PALETTE.hazardEdge);
    expect(surfaceSwatch('door')).toBe(SCENE_PALETTE.doorEdge);
    expect(surfaceSwatch('decor')).toBe(SCENE_PALETTE.decor);
  });
});
