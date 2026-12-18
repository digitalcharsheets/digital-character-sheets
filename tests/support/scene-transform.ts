import type {
  SceneGrid,
  SceneInitiative,
  SceneMatrix,
  ScenePatch,
  ScenePoint,
  ScenePortal,
  ScenePrimitive,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: TRANSFORM VISUAL FIXTURE ───────────────────────────────────
 * Сцена «Transform showcase» (24×16) для визуальных эталонов аффинного
 * трансформа (scene v8): все виды фигур под поворотом/масштабом/skew,
 * полная группа (rect + arc + label с одним `groupId`), identity-контроль,
 * токены/HP/инициатива/портал, которые матрицей не трансформируются.
 *
 * Вторая сцена «Transform result» — состояние после числовой команды группы
 * (`Angle 15`, `Scale X 110`) и поворота одиночной фигуры ручкой на +15°:
 * матрицы — вывод `applyNumericTransform`/`rotateTarget`, не ручная подгонка.
 * Телефонный просмотрщик и ТВ read-only, поэтому результат трансформации
 * приходит в фикстуре.
 *
 * Обе сцены живут в локации 48×32 (24×16 каждая), чтобы покрыть портал:
 * порталы разрешены только сценам внутри локации. Модуль тянет только типы
 * из `src/`, как остальные visual-фикстуры.
 */

export const TRANSFORM_LOCATION_NAME = 'Transform hall';
export const TRANSFORM_SCENE_NAME = 'Transform showcase';
export const TRANSFORM_RESULT_NAME = 'Transform result';

export const TRANSFORM_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

/** Холст локации: две сцены 24×16 стоят вплотную по X. */
export const TRANSFORM_CANVAS = { cols: 48, rows: 32 } as const;

export const TRANSFORM_IDS = {
  tiltedRect: 'sp_TRNS000001',
  heroEllipse: 'sp_TRNS000002',
  closedArc: 'sp_TRNS000003',
  groupRect: 'sp_TRNS000004',
  groupArc: 'sp_TRNS000005',
  groupLabel: 'sp_TRNS000006',
  path: 'sp_TRNS000007',
  polygon: 'sp_TRNS000008',
  identityRect: 'sp_TRNS000009',
  openArc: 'sp_TRNS000010',
  polyline: 'sp_TRNS000011',
  label: 'sp_TRNS000012',
  title: 'sp_TRNS000013',
  hint: 'sp_TRNS000014',
} as const;

export const TRANSFORM_GROUP_ID = 'grp_TRNS000001';

export const TRANSFORM_TOKEN_IDS = {
  pc: 'tk_TRNS000001',
  guard: 'tk_TRNS000002',
  shaman: 'tk_TRNS000003',
} as const;

export const TRANSFORM_PORTAL_ID = 'po_TRNS000001';

// ─── Матрицы: та же раскладка `matrix(a b c d e f)`, что в модели ───────────

const DEG = Math.PI / 180;

/** Округление до 1e-6 и `-0 → 0` — канон записи матрицы в strict-схеме. */
function round6(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Линейная часть `R(θ)·S(sx, sy)·K(α)` — канон декомпозиции полей. */
function linear(
  angle: number,
  skew: number,
  scaleX: number,
  scaleY: number,
): SceneMatrix {
  const cos = Math.cos(angle * DEG);
  const sin = Math.sin(angle * DEG);
  const tan = Math.tan(skew * DEG);
  return [
    cos * scaleX,
    sin * scaleX,
    cos * scaleX * tan - sin * scaleY,
    sin * scaleX * tan + cos * scaleY,
    0,
    0,
  ];
}

/** `T(pivot)·linear·T(−pivot)`: линейная часть вокруг точки мира. */
function about(linearPart: SceneMatrix, pivot: ScenePoint): SceneMatrix {
  const [a, b, c, d] = linearPart.map(round6);
  return [
    a,
    b,
    c,
    d,
    round6(pivot.x - (a * pivot.x + c * pivot.y)),
    round6(pivot.y - (b * pivot.x + d * pivot.y)),
  ];
}

function rotateAbout(angle: number, pivot: ScenePoint): SceneMatrix {
  return about(linear(angle, 0, 1, 1), pivot);
}

/** Поворот 30° вокруг локального центра повёрнутого прямоугольника. */
export const TRANSFORM_RECT_MATRIX: SceneMatrix = rotateAbout(30, {
  x: 4,
  y: 3.75,
});

/** `R(20°)·S(1.2, 0.85)·K(12°)` вокруг центра эллипса: поля 20/120/85/12. */
export const TRANSFORM_HERO_MATRIX: SceneMatrix = about(
  linear(20, 12, 1.2, 0.85),
  { x: 12, y: 3.5 },
);

/** Закрытая дуга: поворот −15° и неравномерный масштаб 1.05/0.9. */
const CLOSED_ARC_MATRIX: SceneMatrix = about(linear(-15, 0, 1.05, 0.9), {
  x: 19.5,
  y: 3.5,
});

/** Общая матрица группы: поворот 12° вокруг центра сборки. */
export const TRANSFORM_GROUP_MATRIX: SceneMatrix = rotateAbout(12, {
  x: 12.25,
  y: 9,
});

/** Полигон с дыркой: наклон −8° и масштаб 1.05/0.9. */
const POLYGON_MATRIX: SceneMatrix = about(linear(-8, 0, 1.05, 0.9), {
  x: 4.25,
  y: 9,
});

/** Открытая дуга-стена внизу: поворот −8° вокруг центра. */
const OPEN_ARC_MATRIX: SceneMatrix = rotateAbout(-8, { x: 12, y: 13.3 });

/** Ломаная-стена внизу справа: поворот −10° вокруг центра. */
const POLYLINE_MATRIX: SceneMatrix = rotateAbout(-10, { x: 19.1, y: 13.3 });

/**
 * Метка с матрицей: поворот −10° и горизонтальный масштаб 1.3 вокруг якоря.
 * Неравномерный масштаб важен: горизонтальный множитель уходит в SVG
 * `scale(1.3 1)`, вертикальный — в кегль (наклон глифов не переносится).
 */
export const TRANSFORM_LABEL_MATRIX: SceneMatrix = about(
  linear(-10, 0, 1.3, 1),
  { x: 3, y: 1 },
);

/** Путь с `A` и `C`: поворот 8° и лёгкий неравномерный масштаб. */
const PATH_MATRIX: SceneMatrix = about(linear(8, 0, 0.95, 1.05), {
  x: 19.3,
  y: 8.8,
});

// ─── Примитивы showcase ─────────────────────────────────────────────────────

const tiltedRect: ScenePrimitive = {
  id: TRANSFORM_IDS.tiltedRect,
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 2,
  y: 2.5,
  w: 4,
  h: 2.5,
  label: 'Tilted deck',
  matrix: TRANSFORM_RECT_MATRIX,
};

const heroEllipse: ScenePrimitive = {
  id: TRANSFORM_IDS.heroEllipse,
  kind: 'ellipse',
  role: 'water',
  opacity: 1,
  cx: 12,
  cy: 3.5,
  rx: 2,
  ry: 1.5,
  label: 'Skewed pool',
  matrix: TRANSFORM_HERO_MATRIX,
};

const closedArc: ScenePrimitive = {
  id: TRANSFORM_IDS.closedArc,
  kind: 'arc',
  role: 'hazard',
  opacity: 0.95,
  cx: 19.5,
  cy: 3.5,
  rx: 2.5,
  ry: 1.5,
  start: 20,
  end: 300,
  closed: true,
  label: 'Crescent hazard',
  matrix: CLOSED_ARC_MATRIX,
};

const groupRect: ScenePrimitive = {
  id: TRANSFORM_IDS.groupRect,
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 10,
  y: 8.5,
  w: 4.5,
  h: 2.5,
  groupId: TRANSFORM_GROUP_ID,
  matrix: TRANSFORM_GROUP_MATRIX,
};

const groupArc: ScenePrimitive = {
  id: TRANSFORM_IDS.groupArc,
  kind: 'arc',
  role: 'wall',
  opacity: 0.95,
  cx: 12.25,
  cy: 8.5,
  rx: 2.6,
  ry: 1.6,
  start: 200,
  end: 340,
  closed: false,
  width: 0.35,
  groupId: TRANSFORM_GROUP_ID,
  matrix: TRANSFORM_GROUP_MATRIX,
};

const groupLabel: ScenePrimitive = {
  id: TRANSFORM_IDS.groupLabel,
  kind: 'label',
  x: 12,
  y: 9.5,
  text: 'Gallery group',
  opacity: 0.9,
  size: 0.8,
  groupId: TRANSFORM_GROUP_ID,
  matrix: TRANSFORM_GROUP_MATRIX,
};

const pathPrimitive: ScenePrimitive = {
  id: TRANSFORM_IDS.path,
  kind: 'path',
  role: 'water',
  opacity: 0.95,
  fillRule: 'evenodd',
  contours: [
    {
      closed: true,
      start: { x: 17.5, y: 9.2 },
      segments: [
        { type: 'C', c1x: 18, c1y: 7.6, c2x: 19.8, c2y: 7.2, x: 20.6, y: 8.2 },
        {
          type: 'A',
          rx: 1.6,
          ry: 1.2,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 20.8,
          y: 9.9,
        },
        { type: 'L', x: 19, y: 10.2 },
        { type: 'L', x: 17.5, y: 9.2 },
      ],
    },
  ],
  label: 'Cubic + arc',
  matrix: PATH_MATRIX,
};

const polygonPrimitive: ScenePrimitive = {
  id: TRANSFORM_IDS.polygon,
  kind: 'polygon',
  role: 'hazard',
  opacity: 0.85,
  points: [
    { x: 2, y: 7.5 },
    { x: 6.5, y: 7.5 },
    { x: 6.5, y: 10.5 },
    { x: 2, y: 10.5 },
  ],
  holes: [
    [
      { x: 3.5, y: 8.5 },
      { x: 5.5, y: 8.5 },
      { x: 5.5, y: 9.5 },
      { x: 3.5, y: 9.5 },
    ],
  ],
  label: 'Hazard zone',
  matrix: POLYGON_MATRIX,
};

/** Identity-контроль: фигура без `matrix` (мир = локальная геометрия). */
const identityRect: ScenePrimitive = {
  id: TRANSFORM_IDS.identityRect,
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 2,
  y: 11.5,
  w: 4.5,
  h: 2.5,
  label: 'Identity control',
};

const openArc: ScenePrimitive = {
  id: TRANSFORM_IDS.openArc,
  kind: 'arc',
  role: 'wall',
  opacity: 0.95,
  cx: 12,
  cy: 13.3,
  rx: 2.6,
  ry: 1,
  start: 195,
  end: 345,
  closed: false,
  width: 0.4,
  matrix: OPEN_ARC_MATRIX,
};

const polyline: ScenePrimitive = {
  id: TRANSFORM_IDS.polyline,
  kind: 'polyline',
  role: 'wall',
  opacity: 0.95,
  points: [
    { x: 17, y: 12.5 },
    { x: 18.5, y: 14 },
    { x: 20, y: 12.5 },
    { x: 21.5, y: 14 },
  ],
  width: 0.4,
  matrix: POLYLINE_MATRIX,
};

const affineLabel: ScenePrimitive = {
  id: TRANSFORM_IDS.label,
  kind: 'label',
  x: 3,
  y: 1,
  text: 'Affine label',
  opacity: 0.9,
  size: 0.8,
  matrix: TRANSFORM_LABEL_MATRIX,
};

const title: ScenePrimitive = {
  id: TRANSFORM_IDS.title,
  kind: 'label',
  x: 12,
  y: 0.5,
  text: 'AFFINE TRANSFORM · v8',
  opacity: 0.9,
  size: 1,
};

const hint: ScenePrimitive = {
  id: TRANSFORM_IDS.hint,
  kind: 'label',
  x: 12,
  y: 15.5,
  text: 'Rotation · scale · skew · group · tokens stay',
  opacity: 0.8,
  size: 0.7,
};

/** Примитивы showcase в порядке отрисовки (снизу вверх). */
const SHOWCASE_PRIMITIVES: ScenePrimitive[] = [
  identityRect,
  polygonPrimitive,
  tiltedRect,
  heroEllipse,
  closedArc,
  pathPrimitive,
  groupRect,
  groupArc,
  polyline,
  openArc,
  affineLabel,
  groupLabel,
  title,
  hint,
];

const TOKENS: SceneToken[] = [
  {
    id: TRANSFORM_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 7.5,
    y: 5.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 18, max: 24 },
  },
  {
    id: TRANSFORM_TOKEN_IDS.guard,
    kind: 'enemy',
    label: 'Drowned guard',
    x: 7.5,
    y: 12.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 9, max: 18 },
  },
  {
    id: TRANSFORM_TOKEN_IDS.shaman,
    kind: 'enemy',
    label: 'Shaman',
    x: 22.5,
    y: 15,
    size: 1,
    visible: false,
    showHp: true,
    manualVitals: { current: 12, max: 30 },
  },
];

const INITIATIVE: SceneInitiative = {
  enabled: true,
  round: 2,
  turnTokenId: TRANSFORM_TOKEN_IDS.pc,
  entries: [
    { tokenId: TRANSFORM_TOKEN_IDS.pc, value: 21 },
    { tokenId: TRANSFORM_TOKEN_IDS.guard, value: 15 },
  ],
};

/**
 * Матрицы результата: вывод `applyNumericTransform` (группа, `Angle 15`,
 * `Scale X 110`) и `rotateTarget` (герой-эллипс, `+15°`). Значения совпадают
 * с тем, что редактор записывает после «Применить» и жеста поворота.
 */
export const TRANSFORM_RESULT_MATRICES = {
  group: [0.985488, 0.479307, -0.474074, 0.885626, 4.480854, -4.836092],
  hero: [0.982983, 0.688292, -0.278601, 0.84258, 1.179312, -7.708529],
} as const satisfies Record<string, SceneMatrix>;

/** `rotateTarget(showcase, tiltedRect, +15°)` — поворот ручкой с Shift. */
export const TRANSFORM_RECT_ROTATED_MATRIX: SceneMatrix = [
  0.707107, 0.707107, -0.707107, 0.707107, 3.823224, -1.730077,
];

/** Токены/инициатива/портал: не трансформируются, в результате те же. */
function portals(targetSceneId: string): ScenePortal[] {
  return [
    {
      id: TRANSFORM_PORTAL_ID,
      targetSceneId,
      x: 23,
      y: 11,
      label: 'To the result',
    },
  ];
}

function resultPortals(targetSceneId: string): ScenePortal[] {
  return [
    {
      id: TRANSFORM_PORTAL_ID,
      targetSceneId,
      x: 23,
      y: 11,
      label: 'To the showcase',
    },
  ];
}

/** PATCH сцены «Transform showcase»: портал ведёт на сцену результата. */
export function transformShowcasePatch(targetSceneId: string): ScenePatch {
  return {
    name: TRANSFORM_SCENE_NAME,
    grid: TRANSFORM_GRID,
    background: 'stone-dark',
    primitives: SHOWCASE_PRIMITIVES,
    tokens: TOKENS,
    initiative: INITIATIVE,
    portals: portals(targetSceneId),
    visibleToPlayers: true,
  };
}

/** PATCH сцены «Transform result»: группа и герой уже трансформированы. */
export function transformResultPatch(sourceSceneId: string): ScenePatch {
  const primitives = SHOWCASE_PRIMITIVES.map((primitive) => {
    if (
      primitive.id === TRANSFORM_IDS.groupRect ||
      primitive.id === TRANSFORM_IDS.groupArc ||
      primitive.id === TRANSFORM_IDS.groupLabel
    ) {
      return {
        ...primitive,
        matrix: [...TRANSFORM_RESULT_MATRICES.group],
      } satisfies ScenePrimitive;
    }
    if (primitive.id === TRANSFORM_IDS.heroEllipse) {
      return {
        ...primitive,
        matrix: [...TRANSFORM_RESULT_MATRICES.hero],
      } satisfies ScenePrimitive;
    }
    return primitive;
  });
  return {
    name: TRANSFORM_RESULT_NAME,
    grid: TRANSFORM_GRID,
    background: 'stone-dark',
    primitives,
    tokens: TOKENS,
    initiative: INITIATIVE,
    portals: resultPortals(sourceSceneId),
    visibleToPlayers: true,
  };
}

/** Мировой AABB группы: showcase и состояние после числовой команды. */
export const TRANSFORM_GROUP_FRAMES = {
  showcase: {
    nw: { x: 9.633343, y: 6.855161 },
    ne: { x: 14.857544, y: 6.855161 },
    se: { x: 14.857544, y: 11.424098 },
    sw: { x: 9.633343, y: 11.424098 },
  },
  result: {
    nw: { x: 9.12092, y: 6.676204 },
    ne: { x: 15.190627, y: 6.676204 },
    se: { x: 15.190627, y: 11.855746 },
    sw: { x: 9.12092, y: 11.855746 },
  },
} as const;

/** Ожидаемые мировые центры клика по фигурам (для выбора цели в редакторе). */
export const TRANSFORM_CLICK_POINTS = {
  /** Центр tilted rect: поворот вокруг него, локальный центр = мировой. */
  tiltedRect: { x: 4, y: 3.75 },
  /** Центр hero ellipse: pivot композиции — центр эллипса. */
  heroEllipse: { x: 12, y: 3.5 },
  /** Центр group rect после общей матрицы группы. */
  groupRect: { x: 12.094066, y: 9.733611 },
} as const;
