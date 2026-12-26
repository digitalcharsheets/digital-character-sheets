import type {
  SceneBackground,
  SceneGrid,
  SceneInitiative,
  ScenePatch,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: OCCLUSION FIXTURE ──────────────────────────────────────────
 * Постоянная сцена для проверок перекрытия и среза видимости: 16×12,
 * каменный пол, стена-экран прямо перед отрядом, перекрывающаяся пара
 * токенов, контекстные PC/NPC/враги, скрытый наблюдатель, ручные HP и
 * инициатива. Координаты — в клетках с шагом 0.5; эллипсы заданы так, чтобы
 * углы их рамки лежали на сетке. Из `src/` импортируются только типы, как у
 * арены: модуль тянется и в vitest, и в Playwright без рантайм-алиасов.
 *
 * Геометрия подобрана по фактической изометрической проекции (камера смотрит
 * на +x/+y, «впереди» — большая сумма x+y). Стена `rect x=4..8, y=5..6`
 * стоит вплотную к югу от токена (5;4): её северная грань поднимается на
 * клетку и перекрывает ~57% карточки стендика и всю его базу, а глубина
 * бокса (11) больше глубины токена (10). Стена на две клетки дальше (y≈7)
 * в проекции уже не достаёт до карточки: подъём в одну клетку съедается
 * экранным сдвигом, поэтому фикстура держит стену вплотную.
 *
 * Пара (9;8) и (9.5;8) перекрывается частично: передний токен (большая сумма
 * x+y) закрывает ~34% карточки заднего в диораме и ~26% площади круга в
 * плоской карте, но оставляет заднему видимый край — по нему в GM-RUN можно
 * навестись, а клик по общей области перебирает стопку.
 *
 * Композиция: пол на всю сетку, экран-стена в районе (4..8; 5..6), ящики у
 * правого края, заголовок «TWILIGHT WHARF» и метка «Covered lane»; PC и NPC
 * в нижней левой части, «Ash scout» за стеной, «Ash raider» и «Ash captain»
 * в стопке, «Ember hound» без HP-кольца и скрытый «Hidden spotter» в углу.
 */

export const OCCLUSION_SCENE_ID = 'sc_SHDW000001';
export const OCCLUSION_SCENE_NAME = 'Twilight wharf';
export const OCCLUSION_BACKGROUND: SceneBackground = 'stone-dark';

/** Сетка сцены: пресет 16×12, 5-футовые клетки. */
export const OCCLUSION_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'ft',
  size: 5,
};

/** Детерминированные id примитивов: на них ссылаются unit- и visual-ассерты. */
export const OCCLUSION_PRIMITIVE_IDS = {
  floor: 'sp_SHDW000001',
  wallScreen: 'sp_SHDW000002',
  crates: 'sp_SHDW000003',
  titleLabel: 'sp_SHDW000004',
  laneLabel: 'sp_SHDW000005',
} as const;

/** Детерминированные id токенов: на них ссылаются unit- и visual-ассерты. */
export const OCCLUSION_TOKEN_IDS = {
  pc: 'tk_SHDW000001',
  npc: 'tk_SHDW000002',
  behindWall: 'tk_SHDW000003',
  overlapBack: 'tk_SHDW000004',
  overlapFront: 'tk_SHDW000005',
  contextEnemy: 'tk_SHDW000006',
  hiddenSpotter: 'tk_SHDW000007',
} as const;

/**
 * Примитивы в порядке отрисовки: пол → стена → декор → метки.
 * Стена — `rect`, а не `polyline`: в диораме экструдируется любая wall-форма,
 * а прямоугольник даёт ровный экран нужной толщины без ручного `width`.
 */
export const OCCLUSION_PRIMITIVES: ScenePrimitive[] = [
  {
    id: OCCLUSION_PRIMITIVE_IDS.floor,
    kind: 'rect',
    role: 'floor',
    opacity: 0.9,
    x: 0,
    y: 0,
    w: 16,
    h: 12,
  },
  {
    id: OCCLUSION_PRIMITIVE_IDS.wallScreen,
    kind: 'rect',
    role: 'wall',
    opacity: 0.95,
    x: 4,
    y: 5,
    w: 4,
    h: 1,

    wallMode: 'line',
  },
  {
    id: OCCLUSION_PRIMITIVE_IDS.crates,
    kind: 'rect',
    role: 'decor',
    opacity: 0.9,
    label: 'Crates',
    x: 11.5,
    y: 5,
    w: 1.5,
    h: 1,
  },
  {
    id: OCCLUSION_PRIMITIVE_IDS.titleLabel,
    kind: 'label',
    x: 8,
    y: 1.5,
    text: 'TWILIGHT WHARF',
    opacity: 0.95,
    size: 1.1,
  },
  {
    id: OCCLUSION_PRIMITIVE_IDS.laneLabel,
    kind: 'label',
    x: 2,
    y: 10.5,
    text: 'Covered lane',
    opacity: 0.8,
    size: 0.9,
  },
];

/**
 * Токены: PC и NPC для контекста, враг за стеной, стопка из двух врагов
 * (задний идёт в массиве раньше переднего — порядок совпадает с глубиной),
 * враг с `showHp:false` и скрытый наблюдатель. Ручные виталии есть у всех:
 * HP-кольца считаются из них, а `showHp:false` и скрытость проверяются на ТВ.
 */
export const OCCLUSION_TOKENS: SceneToken[] = [
  {
    id: OCCLUSION_TOKEN_IDS.pc,
    kind: 'pc',
    label: 'Mira Voss',
    x: 4.5,
    y: 8.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 21, max: 28 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.npc,
    kind: 'npc',
    label: 'Tamsin Vale',
    x: 7.5,
    y: 9.5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 12, max: 18 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.behindWall,
    kind: 'enemy',
    label: 'Ash scout',
    x: 5,
    y: 4,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 7, max: 12 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.overlapBack,
    kind: 'enemy',
    label: 'Ash raider',
    x: 9,
    y: 8,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 9, max: 14 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.overlapFront,
    kind: 'enemy',
    label: 'Ash captain',
    x: 9.5,
    y: 8,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 16, max: 20 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.contextEnemy,
    kind: 'enemy',
    label: 'Ember hound',
    x: 12,
    y: 6.5,
    size: 1,
    visible: true,
    // Виталии есть в записи, но мастер скрыл HP: на ТВ и в GM-превью кольца нет.
    showHp: false,
    manualVitals: { current: 5, max: 10 },
  },
  {
    id: OCCLUSION_TOKEN_IDS.hiddenSpotter,
    kind: 'enemy',
    label: 'Hidden spotter',
    x: 13.5,
    y: 10.5,
    size: 1,
    // Скрытый враг: остаётся в записи и GM-RUN, но не попадает на ТВ.
    visible: false,
    showHp: true,
    manualVitals: { current: 8, max: 12 },
  },
];

/**
 * Инициатива: раунд 2, ход у «Ash scout» за стеной. На ТВ tactical текущий
 * ход становится focused и получает ауру вместо авто-среза стены; в
 * cinematic фокус не передаётся. Скрытый наблюдатель стоит в записи (10), но
 * ТВ обязан отбросить и его строку, и его ход; порядок видимых — по убыванию.
 */
export const OCCLUSION_INITIATIVE: SceneInitiative = {
  enabled: true,
  round: 2,
  turnTokenId: OCCLUSION_TOKEN_IDS.behindWall,
  entries: [
    { tokenId: OCCLUSION_TOKEN_IDS.pc, value: 19 },
    { tokenId: OCCLUSION_TOKEN_IDS.overlapFront, value: 17 },
    { tokenId: OCCLUSION_TOKEN_IDS.behindWall, value: 15 },
    { tokenId: OCCLUSION_TOKEN_IDS.npc, value: 13 },
    { tokenId: OCCLUSION_TOKEN_IDS.overlapBack, value: 11 },
    { tokenId: OCCLUSION_TOKEN_IDS.hiddenSpotter, value: 10 },
    { tokenId: OCCLUSION_TOKEN_IDS.contextEnemy, value: 8 },
  ],
};

/** Готовое тело PATCH для сцены, созданной через `seedScratchParty`. */
export const OCCLUSION_PATCH: ScenePatch = {
  name: OCCLUSION_SCENE_NAME,
  grid: OCCLUSION_GRID,
  background: OCCLUSION_BACKGROUND,
  texture: 'soft',
  primitives: OCCLUSION_PRIMITIVES,
  tokens: OCCLUSION_TOKENS,
  visibleToPlayers: true,
  initiative: OCCLUSION_INITIATIVE,
};

/** Полная запись сцены для unit-проверок `parseSceneValue` и проекции. */
export const OCCLUSION_RECORD: SceneRecord = {
  v: 12,
  id: OCCLUSION_SCENE_ID,
  name: OCCLUSION_SCENE_NAME,
  grid: OCCLUSION_GRID,
  background: OCCLUSION_BACKGROUND,
  texture: 'soft',
  primitives: OCCLUSION_PRIMITIVES,
  tokens: OCCLUSION_TOKENS,
  visibleToPlayers: true,
  initiative: OCCLUSION_INITIATIVE,
  rev: 1,
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

/**
 * Ожидания для ассертов: что именно должно быть на ТВ, в flat и в GM-RUN.
 * Держим рядом с данными, чтобы сценарий и фикстура не разъехались.
 */
export const OCCLUSION_EXPECTED = {
  sceneName: OCCLUSION_SCENE_NAME,
  round: 2,
  hiddenTokenId: OCCLUSION_TOKEN_IDS.hiddenSpotter,
  hiddenTokenLabel: 'Hidden spotter',
  hiddenInitiativeValue: 10,
  behindWallTokenId: OCCLUSION_TOKEN_IDS.behindWall,
  behindWallTokenLabel: 'Ash scout',
  overlapBackTokenId: OCCLUSION_TOKEN_IDS.overlapBack,
  overlapBackTokenLabel: 'Ash raider',
  overlapFrontTokenId: OCCLUSION_TOKEN_IDS.overlapFront,
  overlapFrontTokenLabel: 'Ash captain',
  wallId: OCCLUSION_PRIMITIVE_IDS.wallScreen,
  /**
   * Текущий ход — «Ash scout» за стеной: на ТВ tactical это focused-токен,
   * поэтому стена-экран получает ауру-маску, а не авто-срез.
   */
  turnTokenId: OCCLUSION_TOKEN_IDS.behindWall,
  turnTokenLabel: 'Ash scout',
  auraWallId: OCCLUSION_PRIMITIVE_IDS.wallScreen,
  /** Авто-cutaway стен в tactical на ТВ: других перекрытий стен нет. */
  cutawayWallIds: [],
  auraFocusTokenIds: [OCCLUSION_TOKEN_IDS.behindWall],
  noHpTokenId: OCCLUSION_TOKEN_IDS.contextEnemy,
  noHpTokenLabel: 'Ember hound',
  /** Токены, которые попадают на ТВ (все, кроме скрытого наблюдателя). */
  visibleTokenIds: [
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.contextEnemy,
  ],
  visibleTokenLabels: [
    'Mira Voss',
    'Tamsin Vale',
    'Ash scout',
    'Ash raider',
    'Ash captain',
    'Ember hound',
  ],
  /** Все токены записи: в GM-RUN скрытый наблюдатель остаётся на карте. */
  gmTokenIds: [
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.contextEnemy,
    OCCLUSION_TOKEN_IDS.hiddenSpotter,
  ],
  /** Карточки «На сцене»: все видимые, кроме PC. */
  stageCardLabels: [
    'Tamsin Vale',
    'Ash scout',
    'Ash raider',
    'Ash captain',
    'Ember hound',
  ],
  /** HP-кольца на ТВ: видимые токены с `showHp:true` и ручными виталиями. */
  hpRingTokenIds: [
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
  ],
  /** HP-кольца в записи/GM-RUN: скрытый наблюдатель тоже рисуется мастеру. */
  gmHpRingTokenIds: [
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.hiddenSpotter,
  ],
  /** Строки инициативы на ТВ: без скрытого наблюдателя, по убыванию. */
  visibleInitiativeTokenIds: [
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.contextEnemy,
  ],
  /** Тексты меток и подписей зон, которые должны читаться на карте. */
  zoneTexts: ['TWILIGHT WHARF', 'Covered lane', 'Crates'],
  /**
   * Диорама tactical на ТВ: focused «Ash scout» (ход) не призрак — его
   * перекрывает стена-экран. Призрак только у заднего токена стопки
   * («Ash raider», причина `token`). В cinematic фокус не передаётся, поэтому
   * призраков нет вовсе.
   */
  dioramaGhosts: [
    { tokenId: OCCLUSION_TOKEN_IDS.overlapBack, reason: 'token' },
  ],
  dioramaGhostTokenIds: [OCCLUSION_TOKEN_IDS.overlapBack],
  /**
   * Порядок токенов в диораме: painter order по глубине x+y + size, при
   * равенстве — по id. «Ash scout» (10) рисуется раньше всех, стопка — в
   * порядке задний → передний.
   */
  dioramaTokenOrder: [
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.contextEnemy,
  ],
  /**
   * Порядок токенов в плоской карте: по нижней кромке (`y+size`), затем по
   * центру (`x+size/2`), затем по id. На ТВ скрытого наблюдателя нет.
   */
  flatTokenOrder: [
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.contextEnemy,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
  ],
  /** Тот же порядок в GM-RUN, где скрытый наблюдатель тоже рисуется. */
  gmFlatTokenOrder: [
    OCCLUSION_TOKEN_IDS.behindWall,
    OCCLUSION_TOKEN_IDS.contextEnemy,
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.pc,
    OCCLUSION_TOKEN_IDS.npc,
    OCCLUSION_TOKEN_IDS.hiddenSpotter,
  ],
  /**
   * Flat tactical на ТВ: призрак только у перекрытого заднего токена стопки.
   * Стена в плоской карте лежит под токенами и призрака не создаёт.
   */
  flatGhostTokenIds: [OCCLUSION_TOKEN_IDS.overlapBack],
  /** Стопка перекрывающихся токенов в порядке спереди назад. */
  overlapStackFrontFirst: [
    OCCLUSION_TOKEN_IDS.overlapFront,
    OCCLUSION_TOKEN_IDS.overlapBack,
  ],
  /** Обе подписи стопки сталкиваются: хотя бы одну рендер обязан развести. */
  collidingLabelTokenIds: [
    OCCLUSION_TOKEN_IDS.overlapBack,
    OCCLUSION_TOKEN_IDS.overlapFront,
  ],
} as const;
