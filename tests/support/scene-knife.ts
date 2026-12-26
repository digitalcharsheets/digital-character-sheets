import type {
  SceneBackground,
  SceneGrid,
  ScenePatch,
  ScenePoint,
  ScenePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE KNIFE FIXTURE ────────────────────────────────────────
 * Сцена «Knife lab» 24×24 для сквозного сценария ножа (SCENE_WORKFLOW §5.2,
 * сценарий B). Фикстура PATCH-ится через API до открытия редактора: так
 * геометрия детерминирована и не зависит от точности рисования мышью.
 *
 * Состав:
 *   • верхний ряд (центры на y=7): круглая стена `roundWall` (7,7) r=3 с
 *     подписью, пунктиром и группой + заполненный круг `roundFloor` (17,7)
 *     r=3 с подписью, пунктиром и той же группой. Горизонтальный Split по
 *     y=7 режет оба: стена даёт две открытые дуги, заливка — две закрытые;
 *   • нижний ряд (y=18): круглая стена `windowArch` (7,18) r=3 для «Окна» с
 *     проёмом 2 клетки (остаётся одна открытая C-образная дуга) и прямая
 *     стена `straightWall` [(14,18)…(22,18)] — «Окно» поперёк даёт две
 *     открытые части;
 *   • `decorSeam` — открытая не-стена (role `decor`) на y=12.5: «Окно» по ней
 *     ничего не режет и показывает тост `scenes.knifeNothing`.
 *
 * Ожидания типов и геометрии — по факту v9 (`ops/knife*`, unit-тесты
 * `scene-knife-*`): Split эллипса-стены → открытые `arc` шириной 0.24, Split
 * заливки → закрытые `arc` (дуга + хорда, без `width`), Window круглой стены →
 * одна открытая `arc` с проёмом ровно 2 клетки по дуге. Никаких `polygon` и
 * ступенчатых «волн».
 *
 * Из `src/` импортируются только типы: модуль тянется и в vitest, и в
 * Playwright без рантайм-алиасов.
 */

export const KNIFE_SCENE_NAME = 'Knife lab';
export const KNIFE_BACKGROUND: SceneBackground = 'stone-dark';
export const KNIFE_GRID: SceneGrid = {
  cols: 24,
  rows: 24,
  unit: 'ft',
  size: 5,
};

/** Группа верхней пары: после Split все четыре дуги остаются её участниками. */
export const KNIFE_GROUP_ID = 'grp_KNF0000002';

/** Тело id — `KNF` + семизначный номер: 10 символов Crockford base32. */
function primitiveId(n: number): string {
  return `sp_KNF${String(n).padStart(7, '0')}`;
}

export const KNIFE_IDS = {
  roundWall: primitiveId(1),
  roundFloor: primitiveId(2),
  windowArch: primitiveId(3),
  straightWall: primitiveId(4),
  decorSeam: primitiveId(5),
} as const;

export const KNIFE_LABELS = {
  roundWall: 'Round wall',
  roundFloor: 'Round floor',
  windowArch: 'Window arch',
  straightWall: 'Straight wall',
  decorSeam: 'Decor seam',
} as const;

export const KNIFE_ROUND_RADIUS = 3;
export const KNIFE_WINDOW_SIZE = 2;

const SPLIT_Y = 7;
const ROUND_WALL_X = 7;
const ROUND_FLOOR_X = 17;
const WINDOW_ARCH_X = 7;
const WINDOW_ARCH_Y = 18;
const STRAIGHT_WALL_Y = 18;
const DECOR_SEAM_Y = 12.5;

/**
 * Жесты ножа в мировых клетках. Split идёт горизонталью y=7 через центры
 * обоих верхних кругов; «Окно» в круглую стену — слева снаружи в центр
 * (одно пересечение контура в (4,18)); в прямую стену — вертикально через
 * x=18; промах — по открытой не-стене `decorSeam`.
 */
export const KNIFE_LINES = {
  split: { from: { x: 2, y: SPLIT_Y }, to: { x: 22, y: SPLIT_Y } },
  windowArch: {
    from: { x: 2, y: WINDOW_ARCH_Y },
    to: { x: 8, y: WINDOW_ARCH_Y },
  },
  windowWall: { from: { x: 18, y: 16.5 }, to: { x: 18, y: 19.5 } },
  decorMiss: { from: { x: 18, y: 11 }, to: { x: 18, y: 14 } },
} as const;

export interface KnifeArcExpectation {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Ожидаемая середина дуги: 90 — низ, 270 — верх, 0 — правая сторона. */
  midDeg: number;
  closed: boolean;
  role: 'wall' | 'floor';
  opacity: number;
  width?: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
}

/**
 * Допуски геометрии для жестов мышью. Линия реза идёт через заданные мировые
 * точки, но пиксельное округление указателя сдвигает её на доли клетки: у
 * Split это меняет углы концов полукругов (свип 180° ± 2δ), у Window — центр
 * проёма, но не его длину. Точные углы проверяют unit-тесты `scene-knife-*`;
 * здесь важны тип, стиль, полукруглость и длина проёма.
 */
export const KNIFE_ARC_ANGLE_TOLERANCE_DEG = 10;
export const KNIFE_ARC_POINT_TOLERANCE = 0.3;

export type KnifeSplitArcKey =
  'wallBottom' | 'wallTop' | 'floorBottom' | 'floorTop';

/**
 * Четыре дуги после Split горизонталью y=7: положительная сторона (y>7) —
 * нижние полукруги (середина 90°), отрицательная — верхние (270°). Подпись
 * остаётся у длинной части (при равных половинах — у первой, нижней); у
 * стены ширина по умолчанию 0.24, у закрытой дуги-заливки `width` запрещён.
 * Субпиксельный сдвиг линии меняет длины половин, поэтому конкретная дуга с
 * подписью проверяется в helper'е по фактическому свипу.
 */
export const KNIFE_SPLIT_ARCS: Record<KnifeSplitArcKey, KnifeArcExpectation> = {
  wallBottom: {
    cx: ROUND_WALL_X,
    cy: SPLIT_Y,
    rx: KNIFE_ROUND_RADIUS,
    ry: KNIFE_ROUND_RADIUS,
    midDeg: 90,
    closed: false,
    role: 'wall',
    opacity: 0.8,
    width: 0.24,
    dash: true,
    dashSpacing: 2,
    groupId: KNIFE_GROUP_ID,
  },
  wallTop: {
    cx: ROUND_WALL_X,
    cy: SPLIT_Y,
    rx: KNIFE_ROUND_RADIUS,
    ry: KNIFE_ROUND_RADIUS,
    midDeg: 270,
    closed: false,
    role: 'wall',
    opacity: 0.8,
    width: 0.24,
    dash: true,
    dashSpacing: 2,
    groupId: KNIFE_GROUP_ID,
  },
  floorBottom: {
    cx: ROUND_FLOOR_X,
    cy: SPLIT_Y,
    rx: KNIFE_ROUND_RADIUS,
    ry: KNIFE_ROUND_RADIUS,
    midDeg: 90,
    closed: true,
    role: 'floor',
    opacity: 0.7,
    dash: true,
    dashSpacing: 3,
    groupId: KNIFE_GROUP_ID,
  },
  floorTop: {
    cx: ROUND_FLOOR_X,
    cy: SPLIT_Y,
    rx: KNIFE_ROUND_RADIUS,
    ry: KNIFE_ROUND_RADIUS,
    midDeg: 270,
    closed: true,
    role: 'floor',
    opacity: 0.7,
    dash: true,
    dashSpacing: 3,
    groupId: KNIFE_GROUP_ID,
  },
};

/**
 * «Окно» 2 клетки в круглую стену (7,18) r=3 слева: проём ровно 2 клетки по
 * дуге (2/3 рад ≈ 38.197°), центр проёма — слева (180°), середина оставшейся
 * C-дуги — справа (0°). Длина проёма не зависит от субпиксельного сдвига
 * линии реза.
 */
export const KNIFE_WINDOW_ARC: KnifeArcExpectation = {
  cx: WINDOW_ARCH_X,
  cy: WINDOW_ARCH_Y,
  rx: KNIFE_ROUND_RADIUS,
  ry: KNIFE_ROUND_RADIUS,
  midDeg: 0,
  closed: false,
  role: 'wall',
  opacity: 0.8,
  width: 0.24,
  label: KNIFE_LABELS.windowArch,
};

/** Центр проёма «Окна» в круглой стене — слева, у точки (4,18). */
export const KNIFE_WINDOW_GAP_CENTER_DEG = 180;

/** Ожидаемая длина проёма по дуге, клеток (равна ширине проёма). */
export const KNIFE_WINDOW_GAP_LENGTH = KNIFE_WINDOW_SIZE;

export interface KnifeWallPartExpectation {
  kind: 'polyline';
  role: 'wall';
  points: ScenePoint[];
  width: number;
  opacity: number;
  label?: string;
}

/**
 * Прямая стена [(14,18)…(22,18)] после «Окна» 2 клетки в x=18: две открытые
 * части [(14,18)…(17,18)] и [(19,18)…(22,18)]; части равны, подпись — у
 * первой.
 */
export const KNIFE_WINDOW_WALL_PARTS: KnifeWallPartExpectation[] = [
  {
    kind: 'polyline',
    role: 'wall',
    points: [
      { x: 14, y: STRAIGHT_WALL_Y },
      { x: 17, y: STRAIGHT_WALL_Y },
    ],
    width: 0.4,
    opacity: 0.7,
    label: KNIFE_LABELS.straightWall,
  },
  {
    kind: 'polyline',
    role: 'wall',
    points: [
      { x: 19, y: STRAIGHT_WALL_Y },
      { x: 22, y: STRAIGHT_WALL_Y },
    ],
    width: 0.4,
    opacity: 0.7,
  },
];

/** Открытая не-стена: «Окно» её игнорирует, сцена не меняется. */
export const KNIFE_DECOR_SEAM: {
  id: string;
  kind: 'polyline';
  role: 'decor';
  opacity: number;
  label: string;
  points: ScenePoint[];
} = {
  id: KNIFE_IDS.decorSeam,
  kind: 'polyline',
  role: 'decor',
  opacity: 0.7,
  label: KNIFE_LABELS.decorSeam,
  points: [
    { x: 13, y: DECOR_SEAM_Y },
    { x: 21, y: DECOR_SEAM_Y },
  ],
};

/** Исходные пять примитивов сцены «Knife lab» для PATCH-сида. */
export function knifeSeedPatch(): ScenePatch {
  const primitives: ScenePrimitive[] = [
    {
      id: KNIFE_IDS.roundWall,
      kind: 'ellipse',
      role: 'wall',
      opacity: 0.8,
      dash: true,
      dashSpacing: 2,
      groupId: KNIFE_GROUP_ID,
      label: KNIFE_LABELS.roundWall,
      cx: ROUND_WALL_X,
      cy: SPLIT_Y,
      rx: KNIFE_ROUND_RADIUS,
      ry: KNIFE_ROUND_RADIUS,

      wallMode: 'line',
    },
    {
      id: KNIFE_IDS.roundFloor,
      kind: 'ellipse',
      role: 'floor',
      opacity: 0.7,
      dash: true,
      dashSpacing: 3,
      groupId: KNIFE_GROUP_ID,
      label: KNIFE_LABELS.roundFloor,
      cx: ROUND_FLOOR_X,
      cy: SPLIT_Y,
      rx: KNIFE_ROUND_RADIUS,
      ry: KNIFE_ROUND_RADIUS,
    },
    {
      id: KNIFE_IDS.windowArch,
      kind: 'ellipse',
      role: 'wall',
      opacity: 0.8,
      label: KNIFE_LABELS.windowArch,
      cx: WINDOW_ARCH_X,
      cy: WINDOW_ARCH_Y,
      rx: KNIFE_ROUND_RADIUS,
      ry: KNIFE_ROUND_RADIUS,

      wallMode: 'line',
    },
    {
      id: KNIFE_IDS.straightWall,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.7,
      width: 0.4,
      label: KNIFE_LABELS.straightWall,
      points: [
        { x: 14, y: STRAIGHT_WALL_Y },
        { x: 22, y: STRAIGHT_WALL_Y },
      ],
    },
    KNIFE_DECOR_SEAM,
  ];
  return { primitives };
}
