import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitiveRole,
} from '../model';
import { PATH_DEFAULT_WIDTH } from '../path-geometry';
import { clampScenePoint } from './edit';

/**
 * ─── LANDMARK: SCENE PATH OPS ─────────────────────────────────────────────
 * Создание кривой из опорных точек редактора: точки снапятся и клэмпятся в
 * сетку 0.5, id — `sp_…` как у остальных примитивов. Замкнутая кривая
 * заливается ролью и толщины не имеет; открытая — линия/стена с `width`
 * 0.1…2 (по умолчанию 0.24). Минимум точек (2 у открытой, 3 у замкнутой)
 * проверяет вызывающий UI и сервер.
 */

export interface MakePathOptions {
  role: ScenePrimitiveRole;
  closed: boolean;
  opacity?: number;
  label?: string;
  width?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function makePath(
  grid: SceneGrid,
  points: ScenePoint[],
  options: MakePathOptions,
): ScenePathPrimitive {
  const snapped = points.map((point) => clampScenePoint(point, grid));
  const rawOpacity = options.opacity ?? 1;
  const opacity = Number.isFinite(rawOpacity)
    ? clamp(rawOpacity, SCENE_LIMITS.opacityMin, SCENE_LIMITS.opacityMax)
    : SCENE_LIMITS.opacityMax;
  // Дефолт 0.24 не кратен шагу инспектора 0.05, поэтому не округляем: сервер
  // проверяет только диапазон, а значение по умолчанию должно совпадать с
  // полилинией и рендером.
  const rawWidth = Number.isFinite(options.width)
    ? (options.width as number)
    : PATH_DEFAULT_WIDTH;
  const width = options.closed
    ? undefined
    : clamp(rawWidth, SCENE_LIMITS.strokeWidthMin, SCENE_LIMITS.strokeWidthMax);
  const label = options.label?.trim();
  return {
    id: newScenePrimitiveId(),
    kind: 'path',
    role: options.role,
    opacity,
    ...(label ? { label } : {}),
    points: snapped,
    closed: options.closed,
    ...(width === undefined ? {} : { width }),
  };
}
