import type {
  SceneBackground,
  SceneGrid,
  ScenePatch,
  ScenePathContour,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: WALL STYLES VISUAL FIXTURE ─────────────────────────────────
 * Сцена «Wall styles» для R-11: стены разной толщины и пунктир. Слева —
 * сплошные полилинии 0.24 / 0.45 / 0.8, справа — пунктирные с теми же
 * толщинами (0.24 / 0.45 / 0.7) и разным `dashSpacing`; внизу — замкнутая
 * rect-стена (толщина по умолчанию 0.24) и замкнутая path-стена с `width`
 * 0.5. Обе замкнутые стены пунктирные: так на одном кадре видно и толщину
 * flat-обводки, и пунктир кромок диорамы. Два токена оставляют ТВ-кадр живым
 * и проверяют, что перекрытия и аура их не задевают.
 */

export const WALLS_SCENE_NAME = 'Wall styles';
export const WALLS_BACKGROUND: SceneBackground = 'stone-dark';
export const WALLS_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

/** Детерминированные id: на них ссылаются visual-ассерты и fixture-тест. */
export const WALLS_PRIMITIVE_IDS = {
  floor: 'sp_WSTY000001',
  titleLabel: 'sp_WSTY000002',
  wallThin: 'sp_WSTY000003',
  wallMedium: 'sp_WSTY000004',
  wallThick: 'sp_WSTY000005',
  wallDashThin: 'sp_WSTY000006',
  wallDashMedium: 'sp_WSTY000007',
  wallDashThick: 'sp_WSTY000008',
  wallClosedRect: 'sp_WSTY000009',
  wallClosedPath: 'sp_WSTY000010',
} as const;

export const WALLS_TOKEN_IDS = {
  pc: 'tk_WSTY000001',
  enemy: 'tk_WSTY000002',
} as const;

const ID = WALLS_PRIMITIVE_IDS;

/** Замкнутая path-стена: восьмиугольник с `width` 0.5 (схема его разрешает). */
const CLOSED_PATH_CONTOUR: ScenePathContour = {
  closed: true,
  start: { x: 13, y: 10 },
  segments: [
    { type: 'L', x: 19, y: 10 },
    { type: 'L', x: 20, y: 11 },
    { type: 'L', x: 20, y: 12.5 },
    { type: 'L', x: 18.5, y: 13.5 },
    { type: 'L', x: 14.5, y: 13.5 },
    { type: 'L', x: 13, y: 12.5 },
    { type: 'L', x: 13, y: 11 },
  ],
};

export const WALLS_PRIMITIVES: ScenePrimitive[] = [
  {
    id: ID.floor,
    kind: 'rect',
    role: 'floor',
    opacity: 0.55,
    x: 2,
    y: 9,
    w: 19,
    h: 5,
  },
  {
    id: ID.titleLabel,
    kind: 'label',
    x: 12,
    y: 0.5,
    text: 'WALL STYLES',
    opacity: 0.95,
    size: 1.1,
  },
  {
    id: ID.wallThin,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Thin 0.24',
    width: 0.24,
    points: [
      { x: 3, y: 3 },
      { x: 10, y: 3 },
    ],
  },
  {
    id: ID.wallMedium,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Medium 0.45',
    width: 0.45,
    points: [
      { x: 3, y: 5 },
      { x: 10, y: 5 },
    ],
  },
  {
    id: ID.wallThick,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Thick 0.8',
    width: 0.8,
    points: [
      { x: 3, y: 7 },
      { x: 10, y: 7 },
    ],
  },
  {
    id: ID.wallDashThin,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Dashed 0.24',
    width: 0.24,
    dash: true,
    dashSpacing: 2,
    points: [
      { x: 14, y: 3 },
      { x: 21, y: 3 },
    ],
  },
  {
    id: ID.wallDashMedium,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Dashed 0.45',
    width: 0.45,
    dash: true,
    dashSpacing: 3,
    points: [
      { x: 14, y: 5 },
      { x: 21, y: 5 },
    ],
  },
  {
    id: ID.wallDashThick,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Dashed 0.7',
    width: 0.7,
    dash: true,
    dashSpacing: 2,
    points: [
      { x: 14, y: 7 },
      { x: 21, y: 7 },
    ],
  },
  {
    id: ID.wallClosedRect,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    label: 'Closed 0.24',
    dash: true,
    dashSpacing: 2,
    x: 3,
    y: 10,
    w: 5,
    h: 3,

    wallMode: 'line',
  },
  {
    id: ID.wallClosedPath,
    kind: 'path',
    role: 'wall',
    opacity: 1,
    label: 'Closed 0.5',
    fillRule: 'evenodd',
    wallMode: 'line',
    contours: [CLOSED_PATH_CONTOUR],
    width: 0.5,
    dash: true,
    dashSpacing: 2,
  },
];

export const WALLS_TOKENS: SceneToken[] = [
  {
    id: WALLS_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 10.5,
    y: 11.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 21, max: 28 },
  },
  {
    id: WALLS_TOKEN_IDS.enemy,
    kind: 'enemy',
    label: 'Ash scout',
    x: 11,
    y: 8.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 9, max: 14 },
  },
];

/** Готовое тело PATCH: фактура `off`, чтобы толщина и пунктир читались ясно. */
export const WALLS_PATCH: ScenePatch = {
  name: WALLS_SCENE_NAME,
  grid: WALLS_GRID,
  background: WALLS_BACKGROUND,
  texture: 'off',
  primitives: WALLS_PRIMITIVES,
  tokens: WALLS_TOKENS,
  visibleToPlayers: true,
};

/**
 * Ожидания сценария: шаг пунктира — `width` × 40 × `dashSpacing` (плоская
 * обводка и кромки диорамы считают его одинаково), толщина flat-обводки —
 * `width` × 40. Для сплошных стен слева толщина растёт 0.24 → 0.45 → 0.8.
 */
export const WALLS_EXPECTED = {
  sceneName: WALLS_SCENE_NAME,
  title: 'WALL STYLES',
  zoneLabels: [
    'Thin 0.24',
    'Medium 0.45',
    'Thick 0.8',
    'Dashed 0.24',
    'Dashed 0.45',
    'Dashed 0.7',
    'Closed 0.24',
    'Closed 0.5',
  ],
  /** Толщина в диораме читается по размаху верхней грани вдоль X (клетки). */
  thickness: [
    { id: ID.wallThin, width: 0.24 },
    { id: ID.wallMedium, width: 0.45 },
    { id: ID.wallThick, width: 0.8 },
  ],
  solidIds: [ID.wallThin, ID.wallMedium, ID.wallThick],
  /** Пунктирные стены: один и тот же `stroke-dasharray` в flat и диораме. */
  dashed: [
    { id: ID.wallDashThin, dashArray: '19.2 19.2', flatStroke: '9.6' },
    { id: ID.wallDashMedium, dashArray: '54 54', flatStroke: '18' },
    { id: ID.wallDashThick, dashArray: '56 56', flatStroke: '28' },
    { id: ID.wallClosedRect, dashArray: '19.2 19.2', flatStroke: '9.6' },
    { id: ID.wallClosedPath, dashArray: '40 40', flatStroke: '20' },
  ],
  visibleTokenIds: [WALLS_TOKEN_IDS.pc, WALLS_TOKEN_IDS.enemy],
  visibleTokenLabels: ['Mira Voss', 'Ash scout'],
} as const;
