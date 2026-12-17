import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePathContour,
  ScenePathCubicSegment,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitiveRole,
} from '../model';
import { catmullRomBeziers, PATH_DEFAULT_WIDTH } from '../path-geometry';
import { clampScenePoint } from './edit';

/**
 * ─── LANDMARK: SCENE PATH OPS ─────────────────────────────────────────────
 * Создание кривой из опорных точек редактора: точки снапятся и клэмпятся в
 * сетку 0.5, id — `sp_…` как у остальных примитивов. Результат — v7-`path`
 * с одним контуром из кубик Catmull-Rom (натяжение 1/6), поэтому форма
 * кривой «Кривой» не меняется: `start` = первая точка, у открытой кривой
 * `n−1` C-сегментов, у замкнутой — `n` (последний возвращается в `start`).
 * Замкнутый контур заливается ролью и `width` не получает; открытый —
 * линия/стена с `width` 0.1…2 (по умолчанию 0.24). Минимум опорных точек
 * (2 у открытой, 3 у замкнутой) проверяет вызывающий UI и сервер.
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

function cubicSegments(
  points: readonly ScenePoint[],
  closed: boolean,
): ScenePathCubicSegment[] {
  return catmullRomBeziers(points, closed).map(({ c1, c2, end }) => ({
    type: 'C',
    c1x: c1.x,
    c1y: c1.y,
    c2x: c2.x,
    c2y: c2.y,
    x: end.x,
    y: end.y,
  }));
}

function buildContour(
  points: readonly ScenePoint[],
  closed: boolean,
): ScenePathContour | null {
  if (points.length === 0) return null;
  // Одна точка даёт контур без сегментов: редактор такой результат не
  // сохраняет (минимум 2/3 точки), но превью и рендер не должны падать.
  return {
    closed,
    start: { ...points[0] },
    segments: cubicSegments(points, closed),
  };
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
  const contour = buildContour(snapped, options.closed);
  return {
    id: newScenePrimitiveId(),
    kind: 'path',
    role: options.role,
    opacity,
    ...(label ? { label } : {}),
    fillRule: 'evenodd',
    contours: contour ? [contour] : [],
    ...(width === undefined ? {} : { width }),
  };
}
