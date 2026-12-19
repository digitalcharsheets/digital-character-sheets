import type {
  SceneGrid,
  ScenePatch,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: VERTEX EDIT VISUAL FIXTURE ─────────────────────────────────
 * Сцена «Vertex workshop» (24×16) для визуального сценария G4: полигон
 * (5 вершин, drag/add/delete), закрытый `path` L + C + A (якоря, контрольные
 * точки с направляющими, флаги дуги), открытая дуга (центр/радиусы/концы) и
 * подписи-ориентиры. Мировые точки клика/ручек — константы, чтобы спека не
 * угадывала геометрию по DOM.
 *
 * Модуль тянет только типы из `src/`, как остальные visual-фикстуры.
 */

export const VERTEX_SCENE_NAME = 'Vertex workshop';

export const VERTEX_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

export const VERTEX_IDS = {
  polygon: 'sp_VERT000001',
  path: 'sp_VERT000002',
  arc: 'sp_VERT000003',
  title: 'sp_VERT000004',
  polygonLabel: 'sp_VERT000005',
  pathLabel: 'sp_VERT000006',
  arcLabel: 'sp_VERT000007',
} as const;

/** Полигон: 5 вершин; индекс 1 (7, 2) тянем, ребро 0 — для добавления. */
export const VERTEX_POLYGON_POINTS: ScenePoint[] = [
  { x: 2, y: 2 },
  { x: 7, y: 2 },
  { x: 8.5, y: 4.5 },
  { x: 5.5, y: 6.5 },
  { x: 2, y: 5 },
];

/** `path` L + C + A: старт (12,6), L→(13,3.5), C→(17,3.5), A→(18,6). */
export const VERTEX_PATH_START: ScenePoint = { x: 12, y: 6 };
export const VERTEX_PATH_ANCHORS: ScenePoint[] = [
  { x: 12, y: 6 },
  { x: 13, y: 3.5 },
  { x: 17, y: 3.5 },
  { x: 18, y: 6 },
];
export const VERTEX_PATH_C1: ScenePoint = { x: 13.5, y: 2 };
export const VERTEX_PATH_C2: ScenePoint = { x: 16.5, y: 2 };

/** Открытая дуга: центр (5,11), rx=3, ry=2, 30°…210°. */
export const VERTEX_ARC = {
  cx: 5,
  cy: 11,
  rx: 3,
  ry: 2,
  start: 30,
  end: 210,
} as const;

function arcPoint(angleDegrees: number): ScenePoint {
  const angle = (angleDegrees * Math.PI) / 180;
  return {
    x: VERTEX_ARC.cx + VERTEX_ARC.rx * Math.cos(angle),
    y: VERTEX_ARC.cy + VERTEX_ARC.ry * Math.sin(angle),
  };
}

/** Мировые точки для кликов/жестов (все — внутри сетки 24×16). */
export const VERTEX_CLICK = {
  /** Внутри полигона (выбор). */
  polygonBody: { x: 5, y: 4.5 },
  /** Точка у ребра (2,2)–(7.5,1.5) после drag'а — добавление вершины. */
  polygonEdgeMid: { x: 4.5, y: 2 },
  /** Внутри path (выбор и ПКМ): между верхней дугой и замыканием y=6. */
  pathBody: { x: 15, y: 5 },
  /** Точка на дуге (угол 120°) — выбор и ПКМ. */
  arcBody: arcPoint(120),
  /** Центр дуги — ручка `arc:center`. */
  arcCenter: { x: VERTEX_ARC.cx, y: VERTEX_ARC.cy },
} as const;

/** Ожидания после жестов (снап 0.5 и off-grid). */
export const VERTEX_EXPECT = {
  /** Вершина 1 после drag'а на (0.5, -0.5): (7, 2) → (7.5, 1.5). */
  polygonMoved: { x: 7.5, y: 1.5 },
  /** Центр дуги после drag'а на (0.5, -0.5). */
  arcCenterMoved: { x: 5.5, y: 10.5 },
} as const;

function polygonPrimitive(): ScenePrimitive {
  return {
    id: VERTEX_IDS.polygon,
    kind: 'polygon',
    role: 'hazard',
    opacity: 0.95,
    label: 'Vertex polygon',
    points: VERTEX_POLYGON_POINTS,
  };
}

function pathPrimitive(): ScenePrimitive {
  return {
    id: VERTEX_IDS.path,
    kind: 'path',
    role: 'water',
    opacity: 0.95,
    label: 'Vertex path',
    fillRule: 'evenodd',
    contours: [
      {
        closed: true,
        start: VERTEX_PATH_START,
        segments: [
          { type: 'L', x: 13, y: 3.5 },
          {
            type: 'C',
            c1x: VERTEX_PATH_C1.x,
            c1y: VERTEX_PATH_C1.y,
            c2x: VERTEX_PATH_C2.x,
            c2y: VERTEX_PATH_C2.y,
            x: 17,
            y: 3.5,
          },
          {
            type: 'A',
            rx: 3,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 18,
            y: 6,
          },
        ],
      },
    ],
  };
}

function arcPrimitive(): ScenePrimitive {
  return {
    id: VERTEX_IDS.arc,
    kind: 'arc',
    role: 'wall',
    opacity: 0.95,
    label: 'Vertex arc',
    cx: VERTEX_ARC.cx,
    cy: VERTEX_ARC.cy,
    rx: VERTEX_ARC.rx,
    ry: VERTEX_ARC.ry,
    start: VERTEX_ARC.start,
    end: VERTEX_ARC.end,
    closed: false,
    width: 0.5,
  };
}

function label(id: string, x: number, y: number, text: string): ScenePrimitive {
  return {
    id,
    kind: 'label',
    x,
    y,
    text,
    opacity: 0.85,
    size: 0.8,
  };
}

const PRIMITIVES: ScenePrimitive[] = [
  polygonPrimitive(),
  pathPrimitive(),
  arcPrimitive(),
  label(VERTEX_IDS.polygonLabel, 5, 7.5, 'Polygon · drag · add · delete'),
  label(VERTEX_IDS.pathLabel, 15, 8, 'Path · anchors · C controls · A'),
  label(VERTEX_IDS.arcLabel, 5, 14, 'Arc · center · radii · ends'),
  label(VERTEX_IDS.title, 12, 0.5, 'VERTEX EDITING · G4'),
];

/** PATCH сцены «Vertex workshop»: всё в одном временном столе. */
export function vertexScenePatch(): ScenePatch {
  return {
    name: VERTEX_SCENE_NAME,
    grid: VERTEX_GRID,
    background: 'stone-dark',
    primitives: PRIMITIVES,
    tokens: [],
    portals: [],
    visibleToPlayers: true,
  };
}

/** Сцена для локальных проверок фикстуры (без сети). */
export function vertexSceneRecord(): SceneRecord {
  return {
    id: 'sc_VERT000001',
    name: VERTEX_SCENE_NAME,
    grid: VERTEX_GRID,
    background: 'stone-dark',
    texture: 'off',
    v: 10,
    rev: 1,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
    primitives: PRIMITIVES,
    tokens: [],
    portals: [],
    visibleToPlayers: true,
  };
}
