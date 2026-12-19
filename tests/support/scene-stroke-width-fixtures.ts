import {
  makeEllipse,
  makePolygon,
  makeRect,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: STROKE WIDTH UNIT FIXTURES ─────────────────────────────────
 * Четыре фигуры v11 с `width` — rect, ellipse, polygon и замкнутая arc —
 * для тестов инспектора/контроллера. Геометрия на сетке 24×16, id
 * детерминированные; роль по умолчанию `wall`, чтобы обводка была видима.
 * Только для тестов.
 */

export const STROKE_WIDTH_IDS = {
  rect: 'sp_WDTH000001',
  ellipse: 'sp_WDTH000002',
  polygon: 'sp_WDTH000003',
  arc: 'sp_WDTH000004',
} as const;

export const STROKE_WIDTH_IDS_LIST = [
  STROKE_WIDTH_IDS.rect,
  STROKE_WIDTH_IDS.ellipse,
  STROKE_WIDTH_IDS.polygon,
  STROKE_WIDTH_IDS.arc,
] as const;

/** Четыре фигуры без явного `width`: его выставляет сценарий. */
export function strokeWidthShapes(
  role: ScenePrimitiveRole = 'wall',
): SceneShapePrimitive[] {
  return [
    {
      ...makeRect(GRID, { x: 2, y: 2 }, { x: 6, y: 5 }, role)!,
      id: STROKE_WIDTH_IDS.rect,
    },
    {
      ...makeEllipse(GRID, { x: 8, y: 2 }, { x: 12, y: 5 }, role)!,
      id: STROKE_WIDTH_IDS.ellipse,
    },
    {
      ...makePolygon(
        [
          { x: 2, y: 8 },
          { x: 6, y: 8 },
          { x: 6, y: 11 },
          { x: 2, y: 11 },
        ],
        role,
      ),
      id: STROKE_WIDTH_IDS.polygon,
    },
    {
      id: STROKE_WIDTH_IDS.arc,
      kind: 'arc',
      role,
      opacity: 1,
      cx: 15,
      cy: 10,
      rx: 3,
      ry: 2,
      start: 0,
      end: 180,
      closed: true,
    },
  ];
}

/** `width` фигуры (у метки его нет); удобно сравнивать массивы. */
export function shapeWidth(primitive: ScenePrimitive): number | undefined {
  return primitive.kind === 'label' ? undefined : primitive.width;
}

/** Фигура по id с сужением до `SceneShapePrimitive`. */
export function shapeById(scene: SceneRecord, id: string): SceneShapePrimitive {
  const found = scene.primitives.find((primitive) => primitive.id === id);
  if (!found || found.kind === 'label') {
    throw new Error(`нет фигуры ${id}`);
  }
  return found;
}
