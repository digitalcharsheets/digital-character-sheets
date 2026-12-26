import type {
  SceneBackground,
  SceneGrid,
  SceneInitiative,
  SceneMatrix,
  ScenePatch,
  ScenePoint,
  ScenePortal,
  ScenePrimitive,
  SceneRecord,
  SceneTexture,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SURFACE TEXTURE FIXTURE ────────────────────────────────────
 * Сцена «Texture showcase» 16×12 в локации 48×32: все шесть ролей
 * поверхностей и все геометрические виды, включая замкнутые/открытые стены,
 * `arc` и `path` с `A`/`C` и дырками, а также matrix-фигуры (повёрнутый пол,
 * наклонённый эллипс, стена) и полную группу rect+arc+label. Токены: PC и
 * NPC с ручными HP, скрытый враг и инициатива; портал ведёт в соседнюю
 * «Texture neighbor». Фон — `paper`, сетка 1 m, поэтому фикстура проверяет
 * фактуры на непривычных единицах и светлой подложке.
 *
 * Варианты `off`/`soft`/`strong` получаются PATCH-ом: `texturePatch(texture)`
 * собирает тело сцены showcase, `TEXTURE_SHOWCASE_PATCH` — базовое (soft).
 * Портал добавляется только после размещения сцены в локации и требует id
 * соседней сцены, поэтому `texturePatch` принимает его вторым аргументом.
 *
 * Обе сцены живут в локации 48×32 (showcase в (0;0), neighbor в (16;0)),
 * иначе сервер запрещает порталы. Из `src/` импортируются только типы: модуль
 * тянется и в vitest, и в Playwright без рантайм-алиасов.
 */

export const TEXTURE_LOCATION_NAME = 'Texture gallery';
export const TEXTURE_SCENE_NAME = 'Texture showcase';
export const TEXTURE_NEIGHBOR_NAME = 'Texture neighbor';

/** Сетка showcase: пресет 16×12, метровая клетка. */
export const TEXTURE_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'm',
  size: 1,
};

export const TEXTURE_NEIGHBOR_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'm',
  size: 1,
};

/** Холст локации: дефолтный пресет 48×32. */
export const TEXTURE_CANVAS = { cols: 48, rows: 32 } as const;

export const TEXTURE_BACKGROUND: SceneBackground = 'paper';

/**
 * 2D-раскладка локации: обе сцены 16×12 стоят вплотную по X. Позиции
 * совпадают с тем, что передаёт `seedScratchParty` в visual-сидах.
 */
export const TEXTURE_LAYOUT = {
  canvas: TEXTURE_CANVAS,
  grid: { unit: 'm', size: 1 },
  background: TEXTURE_BACKGROUND,
  scenes: {
    showcase: {
      name: TEXTURE_SCENE_NAME,
      grid: TEXTURE_GRID,
      x: 0,
      y: 0,
    },
    neighbor: {
      name: TEXTURE_NEIGHBOR_NAME,
      grid: TEXTURE_NEIGHBOR_GRID,
      x: 16,
      y: 0,
    },
  },
} as const;

// ─── Детерминированные id ──────────────────────────────────────────────────

/** Тело id — `TEX` + семизначный номер: 10 символов Crockford base32. */
function entityId(prefix: 'sp' | 'tk' | 'po', n: number): string {
  return `${prefix}_TEX${String(n).padStart(7, '0')}`;
}

const sp = (n: number) => entityId('sp', n);
const tk = (n: number) => entityId('tk', n);

/** id примитивов showcase и соседней сцены: на них ссылаются unit- и visual-ассерты. */
export const TEXTURE_IDS = {
  floorCourt: sp(1),
  waterBasin: sp(2),
  decorBoulder: sp(3),
  hazardCrescent: sp(4),
  decorCrates: sp(5),
  wallKeep: sp(6),
  hazardMosaic: sp(7),
  hazardFissure: sp(8),
  pathFloor: sp(9),
  wallGateWest: sp(10),
  doorGate: sp(11),
  wallGateEast: sp(12),
  groupRect: sp(13),
  groupArc: sp(14),
  groupLabel: sp(15),
  matrixFloor: sp(16),
  matrixWater: sp(17),
  matrixWall: sp(18),
  titleLabel: sp(19),
  zoneLabel: sp(20),
  neighborFloor: sp(21),
  neighborWater: sp(22),
  neighborTitle: sp(23),
} as const;

export const TEXTURE_GROUP_ID = 'grp_TEX0000001';

export const TEXTURE_TOKEN_IDS = {
  pc: tk(1),
  npc: tk(2),
  hidden: tk(3),
} as const;

export const TEXTURE_PORTAL_ID = 'po_TEX0000001';
export const TEXTURE_PORTAL_LABEL = 'To the neighbor';
export const TEXTURE_PORTAL_POINT = { x: 15.5, y: 9 } as const;

/** Фиксированные id полной записи для unit-проверок `parseSceneValue`. */
export const TEXTURE_SHOWCASE_ID = 'sc_TEX0000001';
export const TEXTURE_NEIGHBOR_ID = 'sc_TEX0000002';
export const TEXTURE_LOCATION_ID = 'loc_TEX0000001';

// ─── Матрицы фигур ─────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

/** Округление до 1e-6 и `-0 → 0`: канон записи матрицы в strict-схеме. */
function round6(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

/**
 * `T(pivot)·R(angle)·S(scaleX, scaleY)·K(skew)·T(−pivot)` — та же
 * композиция, что у полей «Трансформации» (угол, масштаб, скос вокруг
 * центра). Возвращает готовую матрицу `[a b c d e f]` для strict-схемы.
 */
function affineAbout(
  pivot: ScenePoint,
  angle: number,
  scaleX = 1,
  scaleY = 1,
  skew = 0,
): SceneMatrix {
  const radians = angle * DEG;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const tan = Math.tan(skew * DEG);
  const a = cos * scaleX;
  const b = sin * scaleX;
  const c = a * tan - sin * scaleY;
  const d = b * tan + cos * scaleY;
  return [
    round6(a),
    round6(b),
    round6(c),
    round6(d),
    round6(pivot.x - (a * pivot.x + c * pivot.y)),
    round6(pivot.y - (b * pivot.x + d * pivot.y)),
  ];
}

/** Повёрнутый на 20° пол: локальный прямоугольник 5.5..8 × 10..11.5. */
export const TEXTURE_MATRIX_FLOOR_MATRIX: SceneMatrix = affineAbout(
  { x: 6.75, y: 10.75 },
  20,
);

/** Наклонённая вода: `R(−12°)·S(1.1, 0.9)·K(10°)` вокруг центра эллипса. */
export const TEXTURE_MATRIX_WATER_MATRIX: SceneMatrix = affineAbout(
  { x: 10, y: 10.5 },
  -12,
  1.1,
  0.9,
  10,
);

/** Стена под −12°: локальный прямоугольник 13.5..15 × 10..11.5. */
export const TEXTURE_MATRIX_WALL_MATRIX: SceneMatrix = affineAbout(
  { x: 14.25, y: 10.75 },
  -12,
);

/** Матрица полной группы: поворот 8° вокруг центра сборки (2.25; 10.75). */
export const TEXTURE_GROUP_MATRIX: SceneMatrix = affineAbout(
  { x: 2.25, y: 10.75 },
  8,
);

// ─── Примитивы showcase ────────────────────────────────────────────────────

const floorCourt: ScenePrimitive = {
  id: TEXTURE_IDS.floorCourt,
  kind: 'rect',
  role: 'floor',
  opacity: 0.95,
  label: 'Flagstone court',
  x: 0.5,
  y: 1.5,
  w: 3.5,
  h: 2.5,
};

const waterBasin: ScenePrimitive = {
  id: TEXTURE_IDS.waterBasin,
  kind: 'rect',
  role: 'water',
  opacity: 0.9,
  label: 'Basin',
  x: 4.5,
  y: 1.5,
  w: 2.5,
  h: 2.5,
};

const decorBoulder: ScenePrimitive = {
  id: TEXTURE_IDS.decorBoulder,
  kind: 'ellipse',
  role: 'decor',
  opacity: 0.9,
  label: 'Boulder',
  cx: 8,
  cy: 7,
  rx: 1,
  ry: 1,
};

/** Замкнутая дуга-полумесяц: роль hazard, дуга + хорда. */
const hazardCrescent: ScenePrimitive = {
  id: TEXTURE_IDS.hazardCrescent,
  kind: 'arc',
  role: 'hazard',
  opacity: 0.9,
  label: 'Crescent hazard',
  cx: 10.5,
  cy: 3,
  rx: 2.5,
  ry: 1.5,
  start: 30,
  end: 300,
  closed: true,
};

const decorCrates: ScenePrimitive = {
  id: TEXTURE_IDS.decorCrates,
  kind: 'rect',
  role: 'decor',
  opacity: 0.9,
  label: 'Crates',
  x: 13.5,
  y: 1.5,
  w: 1.5,
  h: 1.5,
};

/** Замкнутая стена-башня: обычный rect без матрицы. */
const wallKeep: ScenePrimitive = {
  id: TEXTURE_IDS.wallKeep,
  kind: 'rect',
  role: 'wall',
  opacity: 0.92,
  label: 'Keep',
  x: 14.5,
  y: 5.5,
  w: 1,
  h: 2,

  wallMode: 'area',
};

/** Полигон-опасность с дыркой: пунктирная рамка и зона внутри. */
const hazardMosaic: ScenePrimitive = {
  id: TEXTURE_IDS.hazardMosaic,
  kind: 'polygon',
  role: 'hazard',
  opacity: 0.85,
  dash: true,
  dashSpacing: 4,
  label: 'Hazard mosaic',
  points: [
    { x: 0.5, y: 5.5 },
    { x: 4.5, y: 5.5 },
    { x: 4.5, y: 8.5 },
    { x: 0.5, y: 8.5 },
  ],
  holes: [
    [
      { x: 1.5, y: 6.5 },
      { x: 3.5, y: 6.5 },
      { x: 3.5, y: 7.5 },
      { x: 1.5, y: 7.5 },
    ],
  ],
};

/** Опасная трещина-полилиния: пунктир, без заливки. */
const hazardFissure: ScenePrimitive = {
  id: TEXTURE_IDS.hazardFissure,
  kind: 'polyline',
  role: 'hazard',
  opacity: 0.9,
  width: 0.4,
  dash: true,
  dashSpacing: 2.5,
  label: 'Fissure',
  points: [
    { x: 7.5, y: 5.5 },
    { x: 8, y: 6.5 },
    { x: 7.5, y: 7.5 },
    { x: 8, y: 8 },
  ],
};

/**
 * `path`-пол с `C` и `A` и дыркой-вырезом: контур 9.5..14.5 × 5.5..8.5,
 * скруглённый сверху кубической и четвертью дуги; внутренний контур — окно
 * 11..13 × 7..8. Заливка evenodd, поэтому дырка вырезается из пола.
 */
const pathFloor: ScenePrimitive = {
  id: TEXTURE_IDS.pathFloor,
  kind: 'path',
  role: 'floor',
  opacity: 0.95,
  label: 'Canal flagstone',
  fillRule: 'evenodd',
  contours: [
    {
      closed: true,
      start: { x: 9.5, y: 8.5 },
      segments: [
        { type: 'C', c1x: 9.5, c1y: 7, c2x: 10.5, c2y: 5.5, x: 12, y: 5.5 },
        { type: 'L', x: 12.5, y: 5.5 },
        {
          type: 'A',
          rx: 1.5,
          ry: 1.5,
          rotation: 0,
          largeArc: false,
          sweep: true,
          x: 14.5,
          y: 7.5,
        },
        { type: 'L', x: 14.5, y: 8.5 },
        { type: 'L', x: 9.5, y: 8.5 },
      ],
    },
    {
      closed: true,
      start: { x: 11, y: 7 },
      segments: [
        { type: 'L', x: 13, y: 7 },
        { type: 'L', x: 13, y: 8 },
        { type: 'L', x: 11, y: 8 },
        { type: 'L', x: 11, y: 7 },
      ],
    },
  ],
};

/** Открытая стена-полилиния и дверь в проёме: разрыв стены на y = 9. */
const wallGateWest: ScenePrimitive = {
  id: TEXTURE_IDS.wallGateWest,
  kind: 'polyline',
  role: 'wall',
  opacity: 0.92,
  width: 0.45,
  label: 'Gallery wall',
  points: [
    { x: 9.5, y: 9 },
    { x: 10.5, y: 9 },
  ],
};

const doorGate: ScenePrimitive = {
  id: TEXTURE_IDS.doorGate,
  kind: 'polyline',
  role: 'door',
  opacity: 0.95,
  width: 0.3,
  points: [
    { x: 10.5, y: 9 },
    { x: 12, y: 9 },
  ],
};

const wallGateEast: ScenePrimitive = {
  id: TEXTURE_IDS.wallGateEast,
  kind: 'polyline',
  role: 'wall',
  opacity: 0.92,
  width: 0.45,
  points: [
    { x: 12, y: 9 },
    { x: 13, y: 9 },
  ],
};

/** Полная группа: пол + открытая дуга-стена + подпись с одним groupId и матрицей. */
const groupRect: ScenePrimitive = {
  id: TEXTURE_IDS.groupRect,
  kind: 'rect',
  role: 'floor',
  opacity: 0.95,
  x: 0.5,
  y: 10,
  w: 3.5,
  h: 1.5,
  groupId: TEXTURE_GROUP_ID,
  matrix: TEXTURE_GROUP_MATRIX,
};

const groupArc: ScenePrimitive = {
  id: TEXTURE_IDS.groupArc,
  kind: 'arc',
  role: 'wall',
  opacity: 0.95,
  cx: 2.25,
  cy: 10.75,
  rx: 1.9,
  ry: 0.9,
  start: 200,
  end: 340,
  closed: false,
  width: 0.35,
  groupId: TEXTURE_GROUP_ID,
  matrix: TEXTURE_GROUP_MATRIX,
};

const groupLabel: ScenePrimitive = {
  id: TEXTURE_IDS.groupLabel,
  kind: 'label',
  x: 2.5,
  y: 10.5,
  text: 'Gallery group',
  opacity: 0.9,
  size: 0.6,
  groupId: TEXTURE_GROUP_ID,
  matrix: TEXTURE_GROUP_MATRIX,
};

/** Повёрнутый на 20° пол: фактура должна лечь в мировых координатах. */
const matrixFloor: ScenePrimitive = {
  id: TEXTURE_IDS.matrixFloor,
  kind: 'rect',
  role: 'floor',
  opacity: 0.95,
  label: 'Tilted floor',
  x: 5.5,
  y: 10,
  w: 2.5,
  h: 1.5,
  matrix: TEXTURE_MATRIX_FLOOR_MATRIX,
};

/** Наклонённая вода: масштаб, поворот и скос вокруг центра эллипса. */
const matrixWater: ScenePrimitive = {
  id: TEXTURE_IDS.matrixWater,
  kind: 'ellipse',
  role: 'water',
  opacity: 0.9,
  label: 'Skewed pool',
  cx: 10,
  cy: 10.5,
  rx: 1.5,
  ry: 1,
  matrix: TEXTURE_MATRIX_WATER_MATRIX,
};

/** Стена-rect с матрицей: поворот −12°, заливка штрихом в мире. */
const matrixWall: ScenePrimitive = {
  id: TEXTURE_IDS.matrixWall,
  kind: 'rect',
  role: 'wall',
  opacity: 0.92,
  label: 'Tilted wall',
  x: 13.5,
  y: 10,
  w: 1.5,
  h: 1.5,
  matrix: TEXTURE_MATRIX_WALL_MATRIX,

  wallMode: 'area',
};

const titleLabel: ScenePrimitive = {
  id: TEXTURE_IDS.titleLabel,
  kind: 'label',
  x: 8,
  y: 0.5,
  text: 'TEXTURE SHOWCASE',
  opacity: 0.95,
  size: 1,
};

/** Отдельная подпись зоны в промежутке между рядами фигур. */
const zoneLabel: ScenePrimitive = {
  id: TEXTURE_IDS.zoneLabel,
  kind: 'label',
  x: 8,
  y: 5,
  text: 'Central gallery',
  opacity: 0.85,
  size: 0.7,
};

/** Примитивы showcase в порядке отрисовки: поверхности → стены → матрицы → метки. */
export const TEXTURE_PRIMITIVES: ScenePrimitive[] = [
  floorCourt,
  waterBasin,
  hazardMosaic,
  hazardCrescent,
  hazardFissure,
  pathFloor,
  decorBoulder,
  decorCrates,
  wallKeep,
  wallGateWest,
  wallGateEast,
  doorGate,
  matrixWater,
  matrixFloor,
  matrixWall,
  groupRect,
  groupArc,
  groupLabel,
  titleLabel,
  zoneLabel,
];

/**
 * Токены: PC и NPC с ручными виталиями (без листов, чтобы фикстура не
 * зависела от партии) и скрытый враг. Скрытый враг есть и в инициативе —
 * ТВ обязан отбросить и его строку, и его ход.
 */
export const TEXTURE_TOKENS: SceneToken[] = [
  {
    id: TEXTURE_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 14.5,
    y: 3.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 21, max: 28 },
  },
  {
    id: TEXTURE_TOKEN_IDS.npc,
    kind: 'npc',
    label: 'Gallery Warden',
    x: 8.5,
    y: 8.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 12, max: 18 },
  },
  {
    id: TEXTURE_TOKEN_IDS.hidden,
    kind: 'enemy',
    label: 'Hidden mimic',
    x: 0.5,
    y: 8.5,
    size: 1,
    visible: false,
    showHp: true,
    manualVitals: { current: 9, max: 12 },
  },
];

export const TEXTURE_INITIATIVE: SceneInitiative = {
  enabled: true,
  round: 2,
  turnTokenId: TEXTURE_TOKEN_IDS.pc,
  entries: [
    { tokenId: TEXTURE_TOKEN_IDS.pc, value: 21 },
    { tokenId: TEXTURE_TOKEN_IDS.npc, value: 12 },
    { tokenId: TEXTURE_TOKEN_IDS.hidden, value: 9 },
  ],
};

/** Портал showcase → neighbor; цель известна только после создания сцен. */
export function texturePortals(targetSceneId: string): ScenePortal[] {
  return [
    {
      id: TEXTURE_PORTAL_ID,
      targetSceneId,
      x: TEXTURE_PORTAL_POINT.x,
      y: TEXTURE_PORTAL_POINT.y,
      label: TEXTURE_PORTAL_LABEL,
    },
  ];
}

/**
 * Базовое тело PATCH сцены showcase (`texture: 'soft'`). Порталов здесь нет:
 * цель — id соседней сцены, который появляется только после размещения;
 * `texturePatch` добавляет их, когда передан второй аргумент.
 */
export const TEXTURE_SHOWCASE_PATCH: ScenePatch = {
  name: TEXTURE_SCENE_NAME,
  grid: TEXTURE_GRID,
  background: TEXTURE_BACKGROUND,
  texture: 'soft',
  primitives: TEXTURE_PRIMITIVES,
  tokens: TEXTURE_TOKENS,
  visibleToPlayers: true,
  initiative: TEXTURE_INITIATIVE,
};

/**
 * PATCH showcase с выбранной фактурой. `portalTargetSceneId` — id сцены
 * «Texture neighbor» в той же локации: без него портал не добавляется.
 */
export function texturePatch(
  texture: SceneTexture,
  portalTargetSceneId?: string,
): ScenePatch {
  return {
    ...TEXTURE_SHOWCASE_PATCH,
    texture,
    ...(portalTargetSceneId === undefined
      ? {}
      : { portals: texturePortals(portalTargetSceneId) }),
  };
}

// ─── Соседняя сцена ────────────────────────────────────────────────────────

const neighborFloor: ScenePrimitive = {
  id: TEXTURE_IDS.neighborFloor,
  kind: 'rect',
  role: 'floor',
  opacity: 0.95,
  label: 'Neighbor floor',
  x: 1,
  y: 2.5,
  w: 6.5,
  h: 6.5,
};

const neighborWater: ScenePrimitive = {
  id: TEXTURE_IDS.neighborWater,
  kind: 'ellipse',
  role: 'water',
  opacity: 0.9,
  label: 'Neighbor pool',
  cx: 11.5,
  cy: 6,
  rx: 2,
  ry: 1.5,
};

const neighborTitle: ScenePrimitive = {
  id: TEXTURE_IDS.neighborTitle,
  kind: 'label',
  x: 8,
  y: 1,
  text: 'TEXTURE NEIGHBOR',
  opacity: 0.95,
  size: 0.9,
};

/** Минимальная соседняя сцена: пол, вода и заголовок; без токенов. */
export const TEXTURE_NEIGHBOR_PRIMITIVES: ScenePrimitive[] = [
  neighborFloor,
  neighborWater,
  neighborTitle,
];

export const TEXTURE_NEIGHBOR_PATCH: ScenePatch = {
  name: TEXTURE_NEIGHBOR_NAME,
  grid: TEXTURE_NEIGHBOR_GRID,
  background: TEXTURE_BACKGROUND,
  texture: 'soft',
  primitives: TEXTURE_NEIGHBOR_PRIMITIVES,
  visibleToPlayers: true,
};

// ─── Полные записи для unit-проверок strict v9 ─────────────────────────────

const STAMP = {
  rev: 1,
  createdAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
} as const;

/**
 * Полная запись showcase в локации: нужна, чтобы `parseSceneValue` принял
 * портал (порталы разрешены только сценам внутри локации) и `validateSceneLayout`
 * сверил цель с соседней сценой.
 */
export const TEXTURE_SHOWCASE_RECORD: SceneRecord = {
  v: 12,
  id: TEXTURE_SHOWCASE_ID,
  name: TEXTURE_SCENE_NAME,
  grid: TEXTURE_GRID,
  background: TEXTURE_BACKGROUND,
  texture: 'soft',
  primitives: TEXTURE_PRIMITIVES,
  tokens: TEXTURE_TOKENS,
  visibleToPlayers: true,
  locationId: TEXTURE_LOCATION_ID,
  portals: texturePortals(TEXTURE_NEIGHBOR_ID),
  initiative: TEXTURE_INITIATIVE,
  ...STAMP,
};

export const TEXTURE_NEIGHBOR_RECORD: SceneRecord = {
  v: 12,
  id: TEXTURE_NEIGHBOR_ID,
  name: TEXTURE_NEIGHBOR_NAME,
  grid: TEXTURE_NEIGHBOR_GRID,
  background: TEXTURE_BACKGROUND,
  texture: 'soft',
  primitives: TEXTURE_NEIGHBOR_PRIMITIVES,
  tokens: [],
  visibleToPlayers: true,
  locationId: TEXTURE_LOCATION_ID,
  ...STAMP,
};

/**
 * Ожидания для ассертов ТВ, игрока и редактора: что видно на экране при
 * `visibleToPlayers: true` и что обязано остаться скрытым. Держим рядом с
 * данными, чтобы сценарий и фикстура не разъехались.
 */
export const TEXTURE_EXPECTED = {
  sceneName: TEXTURE_SCENE_NAME,
  neighborSceneName: TEXTURE_NEIGHBOR_NAME,
  locationName: TEXTURE_LOCATION_NAME,
  background: TEXTURE_BACKGROUND,
  unit: 'm',
  cellSize: 1,
  gridCols: 16,
  gridRows: 12,
  defaultTexture: 'soft',
  round: 2,
  turnTokenId: TEXTURE_TOKEN_IDS.pc,
  turnTokenLabel: 'Mira Voss',
  hiddenTokenId: TEXTURE_TOKEN_IDS.hidden,
  hiddenTokenLabel: 'Hidden mimic',
  hiddenInitiativeValue: 9,
  /** Токены, которые попадают на ТВ и игроку (все, кроме скрытого). */
  visibleTokenIds: [TEXTURE_TOKEN_IDS.pc, TEXTURE_TOKEN_IDS.npc],
  visibleTokenLabels: ['Mira Voss', 'Gallery Warden'],
  /** Карточки «На сцене»: все видимые, кроме PC. */
  stageCardLabels: ['Gallery Warden'],
  /** HP-кольца на ТВ: видимые токены с `showHp: true` и ручными виталиями. */
  hpRingTokenIds: [TEXTURE_TOKEN_IDS.pc, TEXTURE_TOKEN_IDS.npc],
  /** HP-кольца в редакторе/GM-превью: скрытый враг тоже рисуется мастеру. */
  editorHpRingTokenIds: [
    TEXTURE_TOKEN_IDS.pc,
    TEXTURE_TOKEN_IDS.npc,
    TEXTURE_TOKEN_IDS.hidden,
  ],
  /** Строки инициативы на ТВ: без скрытого врага, порядок по убыванию. */
  visibleInitiativeTokenIds: [TEXTURE_TOKEN_IDS.pc, TEXTURE_TOKEN_IDS.npc],
  /** Портал: только мастеру (редактор/GM-RUN), в display-payload не утекает. */
  portalId: TEXTURE_PORTAL_ID,
  portalLabel: TEXTURE_PORTAL_LABEL,
  portalPoint: TEXTURE_PORTAL_POINT,
  groupId: TEXTURE_GROUP_ID,
  /** Фигуры с матрицей: паттерн в мире, не поворачивается вместе с фигурой. */
  matrixIds: [
    TEXTURE_IDS.matrixFloor,
    TEXTURE_IDS.matrixWater,
    TEXTURE_IDS.matrixWall,
    TEXTURE_IDS.groupRect,
    TEXTURE_IDS.groupArc,
    TEXTURE_IDS.groupLabel,
  ],
  /**
   * Тёмная обводка подписей зон/меток на paper-фоне: цвет и толщина в
   * единицах viewBox (`tokenLabelHalo`, 0.06 клетки). Без неё золотые подписи
   * дают на бумаге 1.65–1.95:1, с обводкой — 6.5–7.5:1.
   */
  labelHalo: '#202531',
  labelHaloWidth: '2.4',
  /** Тексты меток и подписей зон showcase, которые должны читаться на карте. */
  zoneTexts: [
    'TEXTURE SHOWCASE',
    'Central gallery',
    'Flagstone court',
    'Basin',
    'Crescent hazard',
    'Crates',
    'Hazard mosaic',
    'Fissure',
    'Boulder',
    'Canal flagstone',
    'Keep',
    'Gallery wall',
    'Gallery group',
    'Tilted floor',
    'Skewed pool',
    'Tilted wall',
  ],
  /** Тексты соседней сцены. */
  neighborTexts: ['TEXTURE NEIGHBOR', 'Neighbor floor', 'Neighbor pool'],
} as const;
