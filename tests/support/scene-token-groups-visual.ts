import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS VISUAL FIXTURE ──────────────────────────
 * Сцена «Token groups workshop» (24×16) для визуального сценария G2:
 * T1+T2 в группе (PC с ручными HP), T3/T4 вне групп, два прямоугольника для
 * смешанного выбора. Мировые координаты сдвинуты на (+2, +1), чтобы формация
 * была в центре кадра; мир — константы, чтобы спека не угадывала геометрию по
 * DOM. Модуль тянет только типы из `src/` (как остальные visual-фикстуры) и
 * не импортирует vitest-зависимые `scene-fixtures`.
 */

export const TG_SCENE_NAME = 'Token groups workshop';

export const TG_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

export const TG_GROUP_ID = 'grp_AAAAAAAAAA';

export const TG_IDS = {
  t1: 'tk_0000000001',
  t2: 'tk_0000000002',
  t3: 'tk_0000000003',
  t4: 'tk_0000000004',
  rectA: 'sp_0000000001',
  rectB: 'sp_0000000002',
} as const;

/** Мировые точки (центр токена / центр прямоугольника) для кликов и проверок. */
export const TG_POINT = {
  t1: { x: 3.5, y: 2.5 },
  t2: { x: 5.5, y: 2.5 },
  t3: { x: 7.5, y: 2.5 },
  t4: { x: 9.5, y: 2.5 },
  rectA: { x: 4, y: 8 },
  empty: { x: 1, y: 14 },
} as const satisfies Record<string, ScenePoint>;

export const TG_POS = {
  t1: { x: 3, y: 2 },
  t2: { x: 5, y: 2 },
  t3: { x: 7, y: 2 },
  t4: { x: 9, y: 2 },
  /** После группового drag к правому краю: общий сдвиг +18 клеток. */
  movedT1: { x: 21, y: 2 },
  movedT2: { x: 23, y: 2 },
} as const;

export const TG_TOKENS: readonly SceneToken[] = [
  {
    id: TG_IDS.t1,
    kind: 'pc',
    label: 'Mira',
    x: 3,
    y: 2,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 7, max: 10 },
    groupId: TG_GROUP_ID,
  },
  {
    id: TG_IDS.t2,
    kind: 'pc',
    label: 'Mira’s guard',
    x: 5,
    y: 2,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 8 },
    groupId: TG_GROUP_ID,
  },
  {
    id: TG_IDS.t3,
    kind: 'enemy',
    label: 'Raider',
    x: 7,
    y: 2,
    size: 1,
    visible: true,
    showHp: false,
  },
  {
    id: TG_IDS.t4,
    kind: 'enemy',
    label: 'Scout',
    x: 9,
    y: 2,
    size: 1,
    visible: true,
    showHp: false,
  },
];

export const TG_PRIMITIVES: readonly ScenePrimitive[] = [
  {
    id: TG_IDS.rectA,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 3,
    y: 7,
    w: 2,
    h: 2,
  },
  {
    id: TG_IDS.rectB,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 7,
    y: 7,
    w: 2,
    h: 2,
  },
];

/** PATCH-тело сцены «Token groups workshop». */
export function tokenGroupVisualPatch(): {
  texture: 'off';
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
} {
  return {
    texture: 'off',
    primitives: TG_PRIMITIVES.map((primitive) => ({ ...primitive })),
    tokens: TG_TOKENS.map((token) => ({
      ...token,
      ...(token.manualVitals
        ? { manualVitals: { ...token.manualVitals } }
        : {}),
    })),
  };
}
