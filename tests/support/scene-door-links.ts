import type {
  SceneBackground,
  SceneGrid,
  ScenePortal,
  ScenePrimitive,
  SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE DOOR LINKS FIXTURE ───────────────────────────────────
 * Сценарий авто-связи соседних дверей: локация «Door links» с тремя сценами
 * 8×6 в ряд — West room (0,0), Middle hall (8,0), East room (16,0).
 *
 * - West→Middle — соседняя пара с дверями на общей стороне: получит взаимные
 *   переходы в точках дверей (7.5,3) и (0.5,3);
 * - Middle→East — соседняя пара, но между сценами уже есть ручной переход
 *   «Old passage»: пара пропускается как `already-linked`, ручной не трогаем;
 * - West↔East — несоседние (зазор 8 клеток): пара не связывается, хотя двери
 *   у обращённых сторон есть; ручной переход Middle→East паре не мешает.
 *
 * Из `src/` импортируются только типы: модуль тянется и в vitest, и в
 * Playwright без рантайм-алиасов.
 */

export const DOOR_LINKS_LOCATION_NAME = 'Door links';
export const DOOR_LINKS_BACKGROUND: SceneBackground = 'stone-dark';
export const DOOR_LINKS_CELL: Pick<SceneGrid, 'unit' | 'size'> = {
  unit: 'ft',
  size: 5,
};
export const DOOR_LINKS_GRID: Pick<SceneGrid, 'cols' | 'rows'> = {
  cols: 8,
  rows: 6,
};

export const DOOR_LINKS_SCENE_NAMES = {
  west: 'West room',
  middle: 'Middle hall',
  east: 'East room',
} as const;

export const DOOR_LINKS_PLACEMENTS = {
  west: { x: 0, y: 0 },
  middle: { x: 8, y: 0 },
  east: { x: 16, y: 0 },
} as const;

/** Точки дверей и порталов пары West↔Middle (локально в клетках сцены). */
export const DOOR_LINKS_POINTS = {
  westDoor: { x: 7.5, y: 3 },
  middleDoor: { x: 0.5, y: 3 },
} as const;

/** Ручной переход Middle→East: должен пережить авто-связь без изменений. */
export const DOOR_LINKS_MANUAL = {
  id: 'po_AAAAAAAAAA',
  x: 7.5,
  y: 3,
  label: 'Old passage',
} as const;

/** Дверь-прямоугольник у левой/правой стороны сцены 8×6 (центр y=3). */
function door(side: 'left' | 'right', id: string): SceneShapePrimitive {
  return {
    id,
    kind: 'rect',
    role: 'door',
    opacity: 1,
    x: side === 'right' ? 7 : 0,
    y: 2,
    w: 1,
    h: 2,
  };
}

/** Примитивы сцен для PATCH-сида: двери на обращённых друг к другу сторонах. */
export const DOOR_LINKS_PRIMITIVES: Record<
  'west' | 'middle' | 'east',
  ScenePrimitive[]
> = {
  west: [door('right', 'sp_AAAAAAAAA1')],
  middle: [door('left', 'sp_AAAAAAAAA2'), door('right', 'sp_AAAAAAAAA3')],
  east: [door('left', 'sp_AAAAAAAAA4')],
};

/** Ручной переход Middle→East с уже известным id целевой сцены. */
export function doorLinksManualPortal(eastSceneId: string): ScenePortal {
  return {
    id: DOOR_LINKS_MANUAL.id,
    targetSceneId: eastSceneId,
    x: DOOR_LINKS_MANUAL.x,
    y: DOOR_LINKS_MANUAL.y,
    label: DOOR_LINKS_MANUAL.label,
  };
}
