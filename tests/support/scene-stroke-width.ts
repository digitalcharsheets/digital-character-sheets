import type {
  SceneBackground,
  SceneGrid,
  ScenePatch,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: STROKE WIDTH VISUAL FIXTURE ────────────────────────────────
 * Сцена «Stroke widths» (24×16): по паре фигур каждой формы v11 — rect,
 * ellipse, polygon и замкнутая arc. Верхняя/левая фигура пары — стена с
 * `width: 1.2`, парная ей — стена с дефолтной толщиной 0.24. На одном кадре
 * ТВ видно, что толщина призмы диорамы и обводки flat растёт ровно у своих
 * фигур, а дефолтные стены остаются прежними. Два токена оставляют сцену
 * живой; данных пользователя и общих эталонов фикстура не трогает.
 */

export const STROKE_WIDTH_SCENE_NAME = 'Stroke widths';
export const STROKE_WIDTH_BACKGROUND: SceneBackground = 'stone-dark';
export const STROKE_WIDTH_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

/** Детерминированные id: на них ссылаются visual-ассерты и fixture-тест. */
export const STROKE_WIDTH_IDS = {
  titleLabel: 'sp_SWTH000001',
  rectThick: 'sp_SWTH000002',
  rectThin: 'sp_SWTH000003',
  ellipseThick: 'sp_SWTH000004',
  ellipseThin: 'sp_SWTH000005',
  polygonThick: 'sp_SWTH000006',
  polygonThin: 'sp_SWTH000007',
  arcThick: 'sp_SWTH000008',
  arcThin: 'sp_SWTH000009',
} as const;

export const STROKE_WIDTH_TOKEN_IDS = {
  pc: 'tk_SWTH000001',
  enemy: 'tk_SWTH000002',
} as const;

const ID = STROKE_WIDTH_IDS;

/** Пентагон-стена одной формы для толстой и дефолтной пары. */
function polygonPoints(dx: number) {
  return [
    { x: 2 + dx, y: 7 },
    { x: 5 + dx, y: 7 },
    { x: 6 + dx, y: 8.5 },
    { x: 5 + dx, y: 10 },
    { x: 2 + dx, y: 10 },
  ];
}

export const STROKE_WIDTH_PRIMITIVES: ScenePrimitive[] = [
  {
    id: ID.titleLabel,
    kind: 'label',
    x: 12,
    y: 0.5,
    text: 'STROKE WIDTHS',
    opacity: 0.95,
    size: 1.1,
  },
  {
    id: ID.rectThick,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    label: 'Rect 1.2',
    width: 1.2,
    x: 2,
    y: 2,
    w: 4,
    h: 3,

    wallMode: 'line',
  },
  {
    id: ID.rectThin,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    label: 'Rect 0.24',
    x: 8,
    y: 2,
    w: 4,
    h: 3,

    wallMode: 'line',
  },
  {
    id: ID.ellipseThick,
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    label: 'Ellipse 1.2',
    width: 1.2,
    cx: 15,
    cy: 3.5,
    rx: 2,
    ry: 1.5,

    wallMode: 'line',
  },
  {
    id: ID.ellipseThin,
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    label: 'Ellipse 0.24',
    cx: 20,
    cy: 3.5,
    rx: 2,
    ry: 1.5,

    wallMode: 'line',
  },
  {
    id: ID.polygonThick,
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    label: 'Polygon 1.2',
    width: 1.2,
    points: polygonPoints(0),

    wallMode: 'line',
  },
  {
    id: ID.polygonThin,
    kind: 'polygon',
    role: 'wall',
    opacity: 1,
    label: 'Polygon 0.24',
    points: polygonPoints(9),

    wallMode: 'line',
  },
  {
    id: ID.arcThick,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    label: 'Arc 1.2',
    width: 1.2,
    cx: 18.5,
    cy: 8.5,
    rx: 2.5,
    ry: 2,
    start: 0,
    end: 180,
    closed: true,

    wallMode: 'line',
  },
  {
    id: ID.arcThin,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    label: 'Arc 0.24',
    cx: 18.5,
    cy: 12,
    rx: 2.5,
    ry: 2,
    start: 0,
    end: 180,
    closed: true,

    wallMode: 'line',
  },
];

export const STROKE_WIDTH_TOKENS: SceneToken[] = [
  {
    id: STROKE_WIDTH_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 8,
    y: 13.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 21, max: 28 },
  },
  {
    id: STROKE_WIDTH_TOKEN_IDS.enemy,
    kind: 'enemy',
    label: 'Ash scout',
    x: 12.5,
    y: 14.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 9, max: 14 },
  },
];

/** Готовое тело PATCH: фактура `off`, чтобы толщина стен читалась ясно. */
export const STROKE_WIDTH_PATCH: ScenePatch = {
  name: STROKE_WIDTH_SCENE_NAME,
  grid: STROKE_WIDTH_GRID,
  background: STROKE_WIDTH_BACKGROUND,
  texture: 'off',
  primitives: STROKE_WIDTH_PRIMITIVES,
  tokens: STROKE_WIDTH_TOKENS,
  visibleToPlayers: true,
};

/**
 * Ожидания сценария: каждая пара — одна форма, у толстой `width` 1.2, у
 * дефолтной — 0.24. В flat толщина обводки — `width` × 40, в диораме размах
 * верхней грани толстой призмы заметно больше дефолтной.
 */
export const STROKE_WIDTH_EXPECTED = {
  sceneName: STROKE_WIDTH_SCENE_NAME,
  title: 'STROKE WIDTHS',
  pairs: [
    {
      kind: 'rect',
      thickId: ID.rectThick,
      thinId: ID.rectThin,
    },
    {
      kind: 'ellipse',
      thickId: ID.ellipseThick,
      thinId: ID.ellipseThin,
    },
    {
      kind: 'polygon',
      thickId: ID.polygonThick,
      thinId: ID.polygonThin,
    },
    {
      kind: 'arc',
      thickId: ID.arcThick,
      thinId: ID.arcThin,
    },
  ],
  /** `stroke-width` flat: 1.2 × 40 и 0.24 × 40. */
  flatThickStroke: '48',
  flatThinStroke: '9.6',
  /** Минимальный прирост размаха верхней грани в диораме, px viewBox. */
  minDioramaDelta: 20,
  /**
   * Гладкость толстых кривых (miter-стыки вместо осевых кубов). Эллипс 1.2:
   * центр/радиусы в клетках, половина толщины; `maxOffsetQ` — предел
   * нормированного радиуса `q = sqrt(((x−cx)/(rx+h))² + ((y−cy)/(ry+h))²)`
   * для верхних граней в полосе эллипса. Осевые кубы давали до 1.11, miter —
   * ≤ 1.01. `joins`/`arc.joins` — число miter-стыков у толстой и тонкой формы
   * (у закрытой арки ещё 2 куба на стыке дуги с хордой).
   */
  curveSmooth: {
    ellipse: { cx: 15, cy: 3.5, rx: 2, ry: 1.5, halfWidth: 0.6 },
    ellipseThin: { cx: 20, cy: 3.5, rx: 2, ry: 1.5, halfWidth: 0.12 },
    bandQ: 1.3,
    maxOffsetQ: 1.02,
    minOffsetQ: 0.998,
    ellipseJoins: { thick: 40, thin: 40 },
    arcJoins: { thick: 20, thin: 20 },
    arcSharpCubes: 2,
  },
  visibleTokenIds: [STROKE_WIDTH_TOKEN_IDS.pc, STROKE_WIDTH_TOKEN_IDS.enemy],
  visibleTokenLabels: ['Mira Voss', 'Ash scout'],
  thickLabels: ['Rect 1.2', 'Ellipse 1.2', 'Polygon 1.2', 'Arc 1.2'],
  thinLabels: ['Rect 0.24', 'Ellipse 0.24', 'Polygon 0.24', 'Arc 0.24'],
} as const;
