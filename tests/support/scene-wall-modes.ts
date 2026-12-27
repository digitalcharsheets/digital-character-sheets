import type {
  SceneBackground,
  SceneGrid,
  ScenePatch,
  ScenePathContour,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: WALL MODES FIXTURE ────────────────────────────────────────
 * Сцена «Wall modes» для WALLMODE: все замкнутые формы в режимах line/area,
 * открытые стены без режима и три токена — за, на и перед area-стеной.
 * Фикстура чисто данные: из `src/` импортируются только типы.
 */

export const WALL_MODES_SCENE_NAME = 'Wall modes';
export const WALL_MODES_BACKGROUND: SceneBackground = 'stone-dark';
export const WALL_MODES_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};
export const WALL_MODES_TEXTURE = 'off' as const;

export const WALL_MODES_IDS = {
  floor: 'sp_WMDS000001',
  areaRect: 'sp_WMDS000002',
  lineRect: 'sp_WMDS000003',
  areaEllipse: 'sp_WMDS000004',
  lineEllipse: 'sp_WMDS000005',
  areaPolygon: 'sp_WMDS000006',
  linePolygon: 'sp_WMDS000007',
  areaPath: 'sp_WMDS000008',
  linePath: 'sp_WMDS000009',
  openPolyline: 'sp_WMDS000010',
  openPath: 'sp_WMDS000011',
  openArc: 'sp_WMDS000012',
  tokenWall: 'sp_WMDS000013',
} as const;

export const WALL_MODES_TOKEN_IDS = {
  behind: 'tk_WMDS000001',
  on: 'tk_WMDS000002',
  before: 'tk_WMDS000003',
} as const;

const ID = WALL_MODES_IDS;
const TK = WALL_MODES_TOKEN_IDS;

function closedContour(
  x: number,
  y: number,
  w: number,
  h: number,
): ScenePathContour {
  return {
    closed: true,
    start: { x, y },
    segments: [
      { type: 'L', x: x + w, y },
      { type: 'L', x: x + w, y: y + h },
      { type: 'L', x, y: y + h },
    ],
  };
}

const OPEN_PATH: ScenePathContour = {
  closed: false,
  start: { x: 8, y: 10 },
  segments: [
    { type: 'L', x: 9.5, y: 10 },
    { type: 'C', c1x: 10, c1y: 9.5, c2x: 11.5, c2y: 9.5, x: 12, y: 10 },
  ],
};

export const WALL_MODES_PRIMITIVES: ScenePrimitive[] = [
  {
    id: ID.floor,
    kind: 'rect',
    role: 'floor',
    opacity: 0.35,
    x: 1,
    y: 1,
    w: 22,
    h: 14,
  },
  {
    id: ID.areaRect,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    label: 'Area rect',
    x: 2,
    y: 2,
    w: 4,
    h: 2,
  },
  {
    id: ID.lineRect,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    wallMode: 'line',
    label: 'Line rect',
    x: 8,
    y: 2,
    w: 4,
    h: 2,
  },
  {
    id: ID.areaEllipse,
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    label: 'Area ellipse',
    cx: 16,
    cy: 3,
    rx: 1.5,
    ry: 1.5,
  },
  {
    id: ID.lineEllipse,
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    wallMode: 'line',
    label: 'Line ellipse',
    cx: 21,
    cy: 3,
    rx: 1.5,
    ry: 1.5,
  },
  {
    id: ID.areaPolygon,
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    label: 'Area polygon',
    points: [
      { x: 2, y: 5 },
      { x: 6, y: 5 },
      { x: 6, y: 8 },
      { x: 2, y: 8 },
    ],
    holes: [
      [
        { x: 3.5, y: 6 },
        { x: 4.5, y: 6 },
        { x: 4.5, y: 7 },
        { x: 3.5, y: 7 },
      ],
    ],
  },
  {
    id: ID.linePolygon,
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    wallMode: 'line',
    label: 'Line polygon',
    points: [
      { x: 8, y: 5 },
      { x: 12, y: 5 },
      { x: 12, y: 8 },
      { x: 8, y: 8 },
    ],
  },
  {
    id: ID.areaPath,
    kind: 'path',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    label: 'Area path',
    fillRule: 'evenodd',
    contours: [closedContour(14, 5, 4, 3)],
  },
  {
    id: ID.linePath,
    kind: 'path',
    role: 'wall',
    opacity: 1,
    wallMode: 'line',
    label: 'Line path',
    fillRule: 'evenodd',
    contours: [closedContour(19, 5, 4, 3)],
  },
  {
    id: ID.openPolyline,
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    label: 'Open line',
    width: 0.4,
    points: [
      { x: 2, y: 10 },
      { x: 6, y: 10 },
    ],
  },
  {
    id: ID.openPath,
    kind: 'path',
    role: 'wall',
    opacity: 1,
    label: 'Open path',
    fillRule: 'evenodd',
    width: 0.4,
    contours: [OPEN_PATH],
  },
  {
    id: ID.openArc,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    label: 'Open arc',
    width: 0.4,
    cx: 16,
    cy: 10,
    rx: 2,
    ry: 1,
    start: 180,
    end: 360,
    closed: false,
  },
  {
    id: ID.tokenWall,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    wallMode: 'area',
    label: 'Token wall',
    x: 12,
    y: 12,
    w: 6,
    h: 2,
  },
];

export const WALL_MODES_TOKENS: SceneToken[] = [
  {
    id: TK.behind,
    kind: 'npc',
    label: 'Behind wall',
    x: 13,
    y: 10.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 5 },
  },
  {
    id: TK.on,
    kind: 'npc',
    label: 'On wall',
    x: 14,
    y: 12.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 5 },
  },
  {
    id: TK.before,
    kind: 'npc',
    label: 'Before wall',
    x: 15,
    y: 14.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 5 },
  },
];

export const WALL_MODES_PATCH: ScenePatch = {
  texture: WALL_MODES_TEXTURE,
  primitives: WALL_MODES_PRIMITIVES,
  tokens: WALL_MODES_TOKENS,
};
