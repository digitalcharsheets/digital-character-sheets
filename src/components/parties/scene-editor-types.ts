/** Состояние редактора сцены, общее для панелей и канваса. */

import type { ScenePrimitiveRole } from '@/lib/parties/scene-types';

/** Геометрические инструменты: роль поверхности выбирается отдельно. */
export type SceneTool =
  'select' | 'rect' | 'ellipse' | 'polygon' | 'line' | 'label' | 'token';

export const SCENE_ROLES: ScenePrimitiveRole[] = [
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
];

export type SceneSelection =
  | { kind: 'token'; id: string }
  /** Несколько фигур для перемещения и булевых операций. */
  | { kind: 'primitive'; ids: string[] }
  | null;

/** Масштаб и панорама канваса редактора; запоминаются на сцену в сессии. */
export interface SceneView {
  zoom: number;
  panX: number;
  panY: number;
}

export const SCENE_VIEW_DEFAULT: SceneView = { zoom: 1, panX: 0, panY: 0 };
export const SCENE_ZOOM_MIN = 0.5;
export const SCENE_ZOOM_MAX = 4;
