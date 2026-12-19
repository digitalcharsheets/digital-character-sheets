import type {
  SceneBackground,
  SceneGrid,
  SceneInitiative,
  ScenePatch,
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SUNKEN ARENA FIXTURE ───────────────────────────────────────
 * Постоянная сложная сцена для visual- и unit-проверок: 24×24, все роли
 * поверхностей, все пять типов примитивов, дырка в воде, кольцо стен с
 * проёмами и дверями, пунктир, прозрачность, токены всех размеров, скрытый
 * враг и ручные HP.
 *
 * Координаты — в клетках с шагом 0.5; эллипсы заданы так, чтобы углы их
 * рамки лежали на сетке. Это чистая фикстура данных: из `src/` сюда
 * импортируются только типы, поэтому её можно тянуть и в unit-, и в
 * Playwright-сценарий без алиасов рантайма.
 *
 * Композиция (сверху вниз): арена-эллипс на каменном пятачке, кольцевой ров
 * с дыркой, стены четырьмя дугами с четырьмя дверями по сторонам света,
 * подиум с алтарём и ящиком, четыре колонны по углам, проклятая земля и
 * трещина на западе. Токены расставлены с зазором, чтобы подписи не
 * перекрывали соседей.
 */

export const ARENA_SCENE_ID = 'sc_ARENA00001';
export const ARENA_SCENE_NAME = 'Sunken arena';
export const ARENA_BACKGROUND: SceneBackground = 'stone-dark';

/** Сетка арены: максимум 24×24, 5-футовые клетки. */
export const ARENA_GRID: SceneGrid = {
  cols: 24,
  rows: 24,
  unit: 'ft',
  size: 5,
};

/** Все роли поверхностей, представленные в фикстуре. */
export const ARENA_ROLES: readonly ScenePrimitiveRole[] = [
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
];

/** Все пять типов примитивов, представленные в фикстуре. */
export const ARENA_KINDS = [
  'rect',
  'ellipse',
  'polygon',
  'polyline',
  'label',
] as const;

/** Детерминированные id примитивов: на них ссылаются unit- и visual-ассерты. */
export const ARENA_PRIMITIVE_IDS = {
  floor: 'sp_ARENA00001',
  dais: 'sp_ARENA00002',
  moat: 'sp_ARENA00003',
  wallNorthWest: 'sp_ARENA00004',
  wallNorthEast: 'sp_ARENA00005',
  wallSouthEast: 'sp_ARENA00006',
  wallSouthWest: 'sp_ARENA00007',
  doorNorth: 'sp_ARENA00008',
  doorEast: 'sp_ARENA00009',
  doorSouth: 'sp_ARENA00010',
  doorWest: 'sp_ARENA00011',
  hazardCursedGround: 'sp_ARENA00012',
  hazardFissure: 'sp_ARENA00013',
  altar: 'sp_ARENA00014',
  crate: 'sp_ARENA00015',
  columnNorthWest: 'sp_ARENA00016',
  columnNorthEast: 'sp_ARENA00017',
  columnSouthWest: 'sp_ARENA00018',
  columnSouthEast: 'sp_ARENA00019',
  titleLabel: 'sp_ARENA00020',
  moatLabel: 'sp_ARENA00021',
} as const;

/** Детерминированные id токенов: на них ссылаются unit- и visual-ассерты. */
export const ARENA_TOKEN_IDS = {
  pc: 'tk_ARENA00001',
  npc: 'tk_ARENA00002',
  goblinA: 'tk_ARENA00003',
  goblinB: 'tk_ARENA00004',
  goblinC: 'tk_ARENA00005',
  ogreA: 'tk_ARENA00006',
  ogreB: 'tk_ARENA00007',
  troll: 'tk_ARENA00008',
  hiddenShaman: 'tk_ARENA00009',
} as const;

/** Внешнее кольцо рва: 12-угольник радиусом ~11.5 клетки от центра (12; 12). */
const MOAT_OUTER: Array<{ x: number; y: number }> = [
  { x: 23.5, y: 12 },
  { x: 22, y: 18 },
  { x: 18, y: 22 },
  { x: 12, y: 23.5 },
  { x: 6, y: 22 },
  { x: 2, y: 18 },
  { x: 0.5, y: 12 },
  { x: 2, y: 6 },
  { x: 6, y: 2 },
  { x: 12, y: 0.5 },
  { x: 18, y: 2 },
  { x: 22, y: 6 },
];

/**
 * Дырка рва: тот же 12-угольник радиусом ~9.5, обход в обратную сторону.
 * Между дыркой и внешним кольцом остаётся двухклеточная полоса воды; стена
 * (радиус ~8.5) стоит на каменном пятачке внутри дырки и в воду не входит.
 */
const MOAT_HOLE: Array<{ x: number; y: number }> = [
  { x: 21.5, y: 12 },
  { x: 20, y: 7 },
  { x: 17, y: 4 },
  { x: 12, y: 2.5 },
  { x: 7, y: 4 },
  { x: 4, y: 7 },
  { x: 2.5, y: 12 },
  { x: 4, y: 17 },
  { x: 7, y: 20 },
  { x: 12, y: 21.5 },
  { x: 17, y: 20 },
  { x: 20, y: 17 },
];

/** Четыре дуги стены вокруг арены; проёмы — ровно между концами дуг. */
const WALL_ARCS: Array<{
  id: string;
  points: Array<{ x: number; y: number }>;
}> = [
  {
    id: ARENA_PRIMITIVE_IDS.wallNorthWest,
    points: [
      { x: 10.5, y: 4 },
      { x: 8, y: 4.5 },
      { x: 6, y: 5.5 },
      { x: 4.5, y: 7 },
      { x: 4, y: 8.5 },
      { x: 4, y: 10.5 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.wallNorthEast,
    points: [
      { x: 13.5, y: 4 },
      { x: 16, y: 4.5 },
      { x: 18, y: 5.5 },
      { x: 19.5, y: 7 },
      { x: 20, y: 8.5 },
      { x: 20, y: 10.5 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.wallSouthEast,
    points: [
      { x: 20, y: 13.5 },
      { x: 20, y: 15.5 },
      { x: 19.5, y: 17 },
      { x: 18, y: 18.5 },
      { x: 16, y: 19.5 },
      { x: 13.5, y: 20 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.wallSouthWest,
    points: [
      { x: 10.5, y: 20 },
      { x: 8, y: 19.5 },
      { x: 6, y: 18.5 },
      { x: 4.5, y: 17 },
      { x: 4, y: 15.5 },
      { x: 4, y: 13.5 },
    ],
  },
];

/** Двери в проёмах: пунктир задаёт роль `door`, толщина — `width`. */
const DOORS: Array<{
  id: string;
  points: Array<{ x: number; y: number }>;
}> = [
  {
    id: ARENA_PRIMITIVE_IDS.doorNorth,
    points: [
      { x: 10.5, y: 4 },
      { x: 13.5, y: 4 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.doorEast,
    points: [
      { x: 20, y: 10.5 },
      { x: 20, y: 13.5 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.doorSouth,
    points: [
      { x: 10.5, y: 20 },
      { x: 13.5, y: 20 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.doorWest,
    points: [
      { x: 4, y: 10.5 },
      { x: 4, y: 13.5 },
    ],
  },
];

/** Колонны-эллипсы по углам арены; у юго-восточной — пользовательский пунктир. */
const COLUMNS: Array<{
  id: string;
  cx: number;
  cy: number;
  opacity: number;
  dash?: true;
  dashSpacing?: number;
}> = [
  {
    id: ARENA_PRIMITIVE_IDS.columnNorthWest,
    cx: 7.5,
    cy: 8,
    opacity: 0.92,
  },
  {
    id: ARENA_PRIMITIVE_IDS.columnNorthEast,
    cx: 16.5,
    cy: 8,
    opacity: 0.92,
  },
  {
    id: ARENA_PRIMITIVE_IDS.columnSouthWest,
    cx: 7.5,
    cy: 16,
    opacity: 0.92,
  },
  {
    id: ARENA_PRIMITIVE_IDS.columnSouthEast,
    cx: 16.5,
    cy: 16,
    opacity: 0.8,
    dash: true,
    dashSpacing: 3,
  },
];

/** Все примитивы арены в порядке отрисовки: пол → вода → зоны → стены → декор → метки. */
export const ARENA_PRIMITIVES: ScenePrimitive[] = [
  {
    id: ARENA_PRIMITIVE_IDS.floor,
    kind: 'ellipse',
    role: 'floor',
    opacity: 0.95,
    cx: 12,
    cy: 12,
    rx: 7.5,
    ry: 7.5,
  },
  {
    id: ARENA_PRIMITIVE_IDS.moat,
    kind: 'polygon',
    role: 'water',
    opacity: 0.86,
    points: MOAT_OUTER,
    holes: [MOAT_HOLE],
  },
  {
    id: ARENA_PRIMITIVE_IDS.dais,
    kind: 'rect',
    role: 'floor',
    opacity: 0.9,
    x: 10,
    y: 6.5,
    w: 3.5,
    h: 2.5,
  },
  {
    id: ARENA_PRIMITIVE_IDS.hazardCursedGround,
    kind: 'polygon',
    role: 'hazard',
    opacity: 0.8,
    dash: true,
    dashSpacing: 4,
    label: 'Cursed ground',
    points: [
      { x: 5.5, y: 9.5 },
      { x: 7.5, y: 9.5 },
      { x: 7.5, y: 10.5 },
      { x: 6.5, y: 11 },
      { x: 5.5, y: 10.5 },
    ],
  },
  {
    id: ARENA_PRIMITIVE_IDS.hazardFissure,
    kind: 'polyline',
    role: 'hazard',
    opacity: 0.9,
    width: 0.4,
    dash: true,
    dashSpacing: 2.5,
    points: [
      { x: 6, y: 12 },
      { x: 5, y: 13 },
      { x: 5.5, y: 14 },
      { x: 6, y: 14.5 },
    ],
  },
  ...WALL_ARCS.map((wall): ScenePrimitive => ({
    id: wall.id,
    kind: 'polyline',
    role: 'wall',
    opacity: 0.92,
    width: 0.45,
    points: wall.points,
  })),
  ...DOORS.map((door): ScenePrimitive => ({
    id: door.id,
    kind: 'polyline',
    role: 'door',
    opacity: 0.95,
    width: 0.3,
    points: door.points,
  })),
  {
    id: ARENA_PRIMITIVE_IDS.altar,
    kind: 'rect',
    role: 'decor',
    opacity: 0.95,
    label: 'Altar',
    x: 11,
    y: 7,
    w: 2,
    h: 1.5,
  },
  {
    id: ARENA_PRIMITIVE_IDS.crate,
    kind: 'rect',
    role: 'decor',
    opacity: 0.88,
    x: 14,
    y: 6.5,
    w: 1.5,
    h: 1.5,
  },
  ...COLUMNS.map((column): ScenePrimitive => ({
    id: column.id,
    kind: 'ellipse',
    role: 'decor',
    opacity: column.opacity,
    ...(column.dash ? { dash: true } : {}),
    ...(column.dashSpacing === undefined
      ? {}
      : { dashSpacing: column.dashSpacing }),
    cx: column.cx,
    cy: column.cy,
    rx: 1,
    ry: 1,
  })),
  {
    id: ARENA_PRIMITIVE_IDS.titleLabel,
    kind: 'label',
    x: 12,
    y: 5.5,
    text: 'SUNKEN ARENA',
    opacity: 0.95,
    size: 1.2,
  },
  {
    id: ARENA_PRIMITIVE_IDS.moatLabel,
    kind: 'label',
    x: 12,
    y: 1.5,
    text: 'The Sunken Moat',
    opacity: 0.8,
    size: 0.9,
  },
];

/**
 * Токены: PC и NPC по одному, враги размеров 1/2/3 (3 видимых одинарных,
 * 2 двойных, 1 тройной), скрытый шаман и один видимый враг с `showHp:false`.
 * Ручные виталии заданы у всех: так видно и HP-кольца, и то, что при
 * `showHp:false` сервер не отдаёт здоровье на ТВ.
 */
export const ARENA_TOKENS: SceneToken[] = [
  {
    id: ARENA_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 9.5,
    y: 13.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 21, max: 28 },
  },
  {
    id: ARENA_TOKEN_IDS.npc,
    kind: 'npc',
    label: 'Arena Herald',
    x: 10.5,
    y: 11.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 12, max: 18 },
  },
  {
    id: ARENA_TOKEN_IDS.goblinA,
    kind: 'enemy',
    label: 'Goblin Cutter A',
    x: 13.5,
    y: 10.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 7, max: 12 },
  },
  {
    id: ARENA_TOKEN_IDS.goblinB,
    kind: 'enemy',
    label: 'Goblin Cutter B',
    x: 14.5,
    y: 17.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 9, max: 12 },
  },
  {
    id: ARENA_TOKEN_IDS.goblinC,
    kind: 'enemy',
    label: 'Goblin Cutter C',
    x: 7,
    y: 12.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 12 },
  },
  {
    id: ARENA_TOKEN_IDS.ogreA,
    kind: 'enemy',
    label: 'Ogre Brute A',
    x: 16.5,
    y: 12.5,
    size: 2,
    visible: true,
    showHp: true,
    manualVitals: { current: 19, max: 30 },
  },
  {
    id: ARENA_TOKEN_IDS.ogreB,
    kind: 'enemy',
    label: 'Ogre Brute B',
    x: 8,
    y: 10,
    size: 2,
    visible: true,
    // HP есть в записи, но мастер скрыл его: на ТВ и в редакторе кольца нет.
    showHp: false,
    manualVitals: { current: 22, max: 30 },
  },
  {
    id: ARENA_TOKEN_IDS.troll,
    kind: 'enemy',
    label: 'Troll Warden',
    x: 12,
    y: 13.5,
    size: 3,
    visible: true,
    showHp: true,
    manualVitals: { current: 34, max: 42 },
  },
  {
    id: ARENA_TOKEN_IDS.hiddenShaman,
    kind: 'enemy',
    label: 'Goblin Shaman',
    x: 10,
    y: 17.5,
    size: 1,
    // Скрытый враг: остаётся в записи и редакторе, но не попадает на ТВ.
    visible: false,
    showHp: true,
    manualVitals: { current: 9, max: 12 },
  },
];

/**
 * Инициатива: ход у PC, раунд 3. Скрытый шаман стоит в списке мастерской
 * записи (14) — ТВ обязан отбросить и его строку, и его ход.
 */
export const ARENA_INITIATIVE: SceneInitiative = {
  enabled: true,
  round: 3,
  turnTokenId: ARENA_TOKEN_IDS.pc,
  entries: [
    { tokenId: ARENA_TOKEN_IDS.pc, value: 21 },
    { tokenId: ARENA_TOKEN_IDS.ogreA, value: 17 },
    { tokenId: ARENA_TOKEN_IDS.goblinA, value: 15 },
    { tokenId: ARENA_TOKEN_IDS.hiddenShaman, value: 14 },
    { tokenId: ARENA_TOKEN_IDS.troll, value: 12 },
    { tokenId: ARENA_TOKEN_IDS.npc, value: 11 },
    { tokenId: ARENA_TOKEN_IDS.ogreB, value: 9 },
    { tokenId: ARENA_TOKEN_IDS.goblinB, value: 8 },
    { tokenId: ARENA_TOKEN_IDS.goblinC, value: 5 },
  ],
};

/** Готовое тело PATCH для сцены, созданной через `seedScratchParty`. */
export const ARENA_PATCH: ScenePatch = {
  name: ARENA_SCENE_NAME,
  grid: ARENA_GRID,
  background: ARENA_BACKGROUND,
  texture: 'soft',
  primitives: ARENA_PRIMITIVES,
  tokens: ARENA_TOKENS,
  visibleToPlayers: true,
  initiative: ARENA_INITIATIVE,
};

/** Полная запись сцены для unit-проверок `parseSceneValue`/рендера. */
export const ARENA_RECORD: SceneRecord = {
  v: 10,
  id: ARENA_SCENE_ID,
  name: ARENA_SCENE_NAME,
  grid: ARENA_GRID,
  background: ARENA_BACKGROUND,
  texture: 'soft',
  primitives: ARENA_PRIMITIVES,
  tokens: ARENA_TOKENS,
  visibleToPlayers: true,
  initiative: ARENA_INITIATIVE,
  rev: 1,
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

/**
 * Ожидания для ассертов: что именно должно быть видно на ТВ, в галерее и
 * редакторе. Держим рядом с данными, чтобы сценарий и фикстура не разъехались.
 */
export const ARENA_EXPECTED = {
  sceneName: ARENA_SCENE_NAME,
  round: 3,
  hiddenTokenId: ARENA_TOKEN_IDS.hiddenShaman,
  hiddenTokenLabel: 'Goblin Shaman',
  hiddenInitiativeValue: 14,
  turnTokenId: ARENA_TOKEN_IDS.pc,
  turnTokenLabel: 'Mira Voss',
  noHpTokenId: ARENA_TOKEN_IDS.ogreB,
  noHpTokenLabel: 'Ogre Brute B',
  /** Токены, которые попадают на ТВ (все, кроме скрытого шамана). */
  visibleTokenIds: [
    ARENA_TOKEN_IDS.pc,
    ARENA_TOKEN_IDS.npc,
    ARENA_TOKEN_IDS.goblinA,
    ARENA_TOKEN_IDS.goblinB,
    ARENA_TOKEN_IDS.goblinC,
    ARENA_TOKEN_IDS.ogreA,
    ARENA_TOKEN_IDS.ogreB,
    ARENA_TOKEN_IDS.troll,
  ],
  visibleTokenLabels: [
    'Mira Voss',
    'Arena Herald',
    'Goblin Cutter A',
    'Goblin Cutter B',
    'Goblin Cutter C',
    'Ogre Brute A',
    'Ogre Brute B',
    'Troll Warden',
  ],
  /** Карточки «На сцене»: все видимые, кроме PC. */
  stageCardLabels: [
    'Arena Herald',
    'Goblin Cutter A',
    'Goblin Cutter B',
    'Goblin Cutter C',
    'Ogre Brute A',
    'Ogre Brute B',
    'Troll Warden',
  ],
  /** HP-кольца на ТВ: видимые токены с `showHp:true` и ручными виталиями. */
  hpRingTokenIds: [
    ARENA_TOKEN_IDS.pc,
    ARENA_TOKEN_IDS.npc,
    ARENA_TOKEN_IDS.goblinA,
    ARENA_TOKEN_IDS.goblinB,
    ARENA_TOKEN_IDS.goblinC,
    ARENA_TOKEN_IDS.ogreA,
    ARENA_TOKEN_IDS.troll,
  ],
  /** HP-кольца в редакторе/GM-превью: скрытый токен тоже рисуется мастеру. */
  editorHpRingTokenIds: [
    ARENA_TOKEN_IDS.pc,
    ARENA_TOKEN_IDS.npc,
    ARENA_TOKEN_IDS.goblinA,
    ARENA_TOKEN_IDS.goblinB,
    ARENA_TOKEN_IDS.goblinC,
    ARENA_TOKEN_IDS.ogreA,
    ARENA_TOKEN_IDS.troll,
    ARENA_TOKEN_IDS.hiddenShaman,
  ],
  /** Строки инициативы на ТВ: без скрытого шамана, порядок по убыванию. */
  visibleInitiativeTokenIds: [
    ARENA_TOKEN_IDS.pc,
    ARENA_TOKEN_IDS.ogreA,
    ARENA_TOKEN_IDS.goblinA,
    ARENA_TOKEN_IDS.troll,
    ARENA_TOKEN_IDS.npc,
    ARENA_TOKEN_IDS.ogreB,
    ARENA_TOKEN_IDS.goblinB,
    ARENA_TOKEN_IDS.goblinC,
  ],
  /** Тексты меток и подписей зон, которые должны читаться на карте. */
  zoneTexts: ['SUNKEN ARENA', 'The Sunken Moat', 'Altar', 'Cursed ground'],
} as const;
