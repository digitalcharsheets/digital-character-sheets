import { describe, expect, it } from 'vitest';

import {
  pathSurfaceLayers,
  SCENE_PALETTE,
  surfaceStyle,
  type SceneArcPrimitive,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePrimitiveRole,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SURFACE STYLE CURVES TESTS ──────────────────────────────────
 * Правила `surfaceStyle`/`pathSurfaceLayers` для точной геометрии v7:
 * открытая дуга/контур — линия, замкнутая — заливка ролью, `wall`/`door` —
 * всегда только обводка. `width` задаёт толщину обводки (по умолчанию
 * 0.24 клетки), `dash`/`dashSpacing` и роли `door`/`hazard` дают пунктир;
 * у смешанного `path` замкнутые и открытые контуры раскладываются по слоям.
 * Старые фигуры (rect/ellipse/polyline) проверяет `surface-style.test.ts`.
 */

type DashExtras = { dash?: boolean; dashSpacing?: number };

function arc(
  role: ScenePrimitiveRole,
  extra: DashExtras & { closed?: boolean; width?: number } = {},
): SceneArcPrimitive {
  const { closed = true, ...rest } = extra;
  return {
    id: 'sp_arc',
    kind: 'arc',
    role,
    opacity: 1,
    cx: 4,
    cy: 4,
    rx: 2,
    ry: 2,
    start: 0,
    end: 180,
    closed,
    ...(role === 'wall' && closed ? { wallMode: 'line' as const } : {}),
    ...rest,
  };
}

function contour(closed: boolean): ScenePathContour {
  const segments: ScenePathSegment[] = closed
    ? [
        { type: 'L', x: 3, y: 1 },
        { type: 'L', x: 3, y: 3 },
      ]
    : [{ type: 'L', x: 3, y: 1 }];
  return { closed, start: { x: 1, y: 1 }, segments };
}

function path(
  role: ScenePrimitiveRole,
  contours: boolean[],
  extra: DashExtras & { width?: number } = {},
): ScenePathPrimitive {
  return {
    id: 'sp_path',
    kind: 'path',
    role,
    opacity: 1,
    fillRule: 'evenodd',
    contours: contours.map(contour),
    ...(role === 'wall' && contours.some(Boolean)
      ? { wallMode: 'line' as const }
      : {}),
    ...extra,
  };
}

const ROLE_DASH = '7.2 5.6';

describe('surfaceStyle: дуги v7', () => {
  it('открытая дуга — линия ролью; width и dash роли уважаются', () => {
    expect(surfaceStyle(arc('floor', { closed: false }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 9.6,
    });
    expect(surfaceStyle(arc('water', { closed: false, width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.water,
      strokeWidth: 20,
    });
    // Толщина — из width, а шаг пунктира роли остаётся ролевым.
    expect(surfaceStyle(arc('door', { closed: false, width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 20,
      dashArray: ROLE_DASH,
    });
  });

  it('замкнутая заливается ролью; wall/door — только обводка', () => {
    expect(surfaceStyle(arc('floor'))).toEqual({ fill: SCENE_PALETTE.floor });
    expect(surfaceStyle(arc('water'))).toEqual({ fill: SCENE_PALETTE.water });
    expect(surfaceStyle(arc('wall'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 9.6,
    });
    expect(surfaceStyle(arc('door'))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
    // hazard пунктирен по роли: заливка плюс обводка.
    expect(surfaceStyle(arc('hazard'))).toEqual({
      fill: SCENE_PALETTE.hazard,
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
  });

  it('пользовательский dash/dashSpacing уважается', () => {
    expect(surfaceStyle(arc('water', { dash: true, dashSpacing: 3 }))).toEqual({
      fill: SCENE_PALETTE.water,
      stroke: SCENE_PALETTE.water,
      strokeWidth: 9.6,
      dashArray: '28.8 28.8',
    });
    expect(surfaceStyle(arc('wall', { dash: true, dashSpacing: 4 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 9.6,
      dashArray: '38.4 38.4',
    });
  });
});

describe('surfaceStyle: контуры path v7', () => {
  it('одиночный замкнутый контур — заливка, wall/door — обводка', () => {
    expect(surfaceStyle(path('floor', [true]))).toEqual({
      fill: SCENE_PALETTE.floor,
    });
    expect(surfaceStyle(path('water', [true]))).toEqual({
      fill: SCENE_PALETTE.water,
    });
    expect(surfaceStyle(path('wall', [true], { width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.wallEdge,
      strokeWidth: 20,
    });
    expect(surfaceStyle(path('door', [true]))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
    // width замкнутой заливки без dash/пунктира на картинку не влияет.
    expect(surfaceStyle(path('water', [true], { width: 0.5 }))).toEqual({
      fill: SCENE_PALETTE.water,
    });
  });

  it('открытый контур — линия; width и dash меняют обводку', () => {
    expect(surfaceStyle(path('floor', [false], { width: 0.5 }))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 20,
    });
    expect(
      surfaceStyle(
        path('decor', [false], { width: 0.5, dash: true, dashSpacing: 2 }),
      ),
    ).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.decor,
      strokeWidth: 20,
      dashArray: '40 40',
    });
    expect(surfaceStyle(path('door', [false]))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.doorEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
    expect(surfaceStyle(path('hazard', [false]))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: ROLE_DASH,
    });
  });

  it('замкнутая заливка с dash получает обводку, шаг — от width', () => {
    expect(
      surfaceStyle(
        path('floor', [true], { width: 0.5, dash: true, dashSpacing: 2 }),
      ),
    ).toEqual({
      fill: SCENE_PALETTE.floor,
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 20,
      dashArray: '40 40',
    });
    expect(
      surfaceStyle(path('hazard', [true], { dash: true, dashSpacing: 3 })),
    ).toEqual({
      fill: SCENE_PALETTE.hazard,
      stroke: SCENE_PALETTE.hazardEdge,
      strokeWidth: 9.6,
      dashArray: '28.8 28.8',
    });
  });
});

describe('pathSurfaceLayers: смешанные и однослойные пути', () => {
  it('смешанный path: замкнутый слой заливается, открытый обводится', () => {
    const mixed = path('water', [true, false]);
    expect(pathSurfaceLayers(mixed)).toEqual({
      whole: null,
      closed: { fill: SCENE_PALETTE.water },
      open: { fill: 'none', stroke: SCENE_PALETTE.water, strokeWidth: 9.6 },
    });
    // Сводный стиль несёт обе краски: слои рендерер раскладывает сам.
    expect(surfaceStyle(mixed)).toEqual({
      fill: SCENE_PALETTE.water,
      stroke: SCENE_PALETTE.water,
      strokeWidth: 9.6,
    });
  });

  it('wall/door — один stroke-only слой на все контуры', () => {
    expect(pathSurfaceLayers(path('wall', [true, false]))).toEqual({
      whole: {
        fill: 'none',
        stroke: SCENE_PALETTE.wallEdge,
        strokeWidth: 9.6,
      },
      closed: null,
      open: null,
    });
    expect(pathSurfaceLayers(path('door', [true, false]))).toEqual({
      whole: {
        fill: 'none',
        stroke: SCENE_PALETTE.doorEdge,
        strokeWidth: 9.6,
        dashArray: ROLE_DASH,
      },
      closed: null,
      open: null,
    });
  });

  it('однослойные и пустой path идут в whole', () => {
    expect(pathSurfaceLayers(path('floor', [true]))).toEqual({
      whole: { fill: SCENE_PALETTE.floor },
      closed: null,
      open: null,
    });
    expect(pathSurfaceLayers(path('floor', [false]))).toEqual({
      whole: { fill: 'none', stroke: SCENE_PALETTE.floor, strokeWidth: 9.6 },
      closed: null,
      open: null,
    });
    // Вырожденный пустой путь — линия, а не заливка.
    expect(surfaceStyle(path('floor', []))).toEqual({
      fill: 'none',
      stroke: SCENE_PALETTE.floor,
      strokeWidth: 9.6,
    });
  });
});
