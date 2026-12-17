/** Состояние редактора сцены, общее для панелей и канваса. */

import type {
  ResizeCorner,
  ScenePoint,
  ScenePrimitiveRole,
  SceneRecord,
  SceneSelection,
} from '@/lib/scene';

/** Геометрические инструменты: роль поверхности выбирается отдельно. */
export type SceneTool =
  | 'select'
  | 'hand'
  | 'marquee'
  | 'rect'
  | 'ellipse'
  | 'polygon'
  | 'line'
  | 'curve'
  | 'knife'
  | 'label'
  | 'token';

export const SCENE_ROLES: ScenePrimitiveRole[] = [
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
];

export type { SceneSelection } from '@/lib/scene';

/**
 * Масштаб и панорама канваса редактора; запоминаются на сцену в сессии и
 * localStorage.
 */
export interface SceneView {
  zoom: number;
  panX: number;
  panY: number;
}

export const SCENE_VIEW_DEFAULT: SceneView = { zoom: 1, panX: 0, panY: 0 };
/** Нижняя граница — 25%: пресет «Руки» 25% должен реально уменьшать карту. */
export const SCENE_ZOOM_MIN = 0.25;
export const SCENE_ZOOM_MAX = 4;

/** Ширина проёма ножа в режиме «Окно», в клетках. */
export type KnifeWindowSize = 1 | 2 | 3;

/**
 * Жест указателя в редакторе: `preview` — локальная копия сцены на время
 * жеста, `onChange` вызывается один раз по завершении. Run-режим живёт в
 * отдельном канвасе и этот тип не использует.
 */
export type SceneDragState =
  | {
      kind: 'token';
      preview: SceneRecord;
      tokenId: string;
      start: ScenePoint;
      tokenX: number;
      tokenY: number;
    }
  | {
      kind: 'move';
      preview: SceneRecord;
      selection: SceneSelection;
      start: ScenePoint;
    }
  | {
      kind: 'marquee';
      start: ScenePoint;
      current: ScenePoint;
    }
  | { kind: 'draw'; preview: SceneRecord; start: ScenePoint }
  | {
      kind: 'knife';
      /** Сырые мировые координаты начала и конца разреза (без снапа). */
      start: ScenePoint;
      current: ScenePoint;
    }
  | {
      kind: 'resize';
      preview: SceneRecord;
      primitiveId: string;
      corner: ResizeCorner;
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      panX: number;
      panY: number;
    };
