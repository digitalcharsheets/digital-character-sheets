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
