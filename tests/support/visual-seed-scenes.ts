import type {
  SceneGrid,
  SceneInitiative,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: VISUAL SEED SCENES ─────────────────────────────────────────
 * Богатые сцены для visual-сидов (`tests/visual/global-setup.ts`): ТВ,
 * экран ведения, вкладка игрока, редактор и обзор локации. Данные живут
 * отдельным модулем, а не в трёх копиях `global-setup` и спеков: те же
 * сцены проверяет unit-тест `tests/unit/visual-seed-scenes.test.ts` строгим
 * `parseSceneValue`, лимитами и раскладкой `validateSceneLayout`.
 *
 * Только типы из `src/` — как у `scene-arena.ts`: модуль можно тянуть и в
 * Playwright-сетап, и в vitest без рантайм-алиасов.
 *
 * Композиция:
 * - «Bridge over the canyon» 24×16 — мост через каньон: две скальные полки,
 *   река с каменным островом (шестиугольная дырка в воде + floor-эллипс
 *   острова под валуном), сторожевые башни (стена rect и ellipse),
 *   скала-стена polygon, ворота, опасные камни и трещина, декор,
 *   подписи зон; PC + враги + НПС, скрытый шаман и инициатива;
 * - «Camp by the river» 24×24 — лагерь на берегу: частокол с воротами,
 *   сторожевой пост, палатки, костёр, стол, ящики, брёвна, причал, река с
 *   дыркой-островом и илистая отмель; скрытый дозорный;
 * - локация «Flooded crypt» (холст 48×32): «Hall of the drowned» 24×16 в
 *   (0,0), «Collapsed corridor» 16×12 в (24,0), «East chamber» 24×16 в
 *   (24,12). Зал — затопленная нефь с дайсом-алтарём, колоннами и опасной
 *   водой; коридор — обвал, лужа, балка и нестабильный потолок; восточный
 *   зал — купель с островом-святилищем, колоннами и проклятой землёй.
 *   Переходы ведут по дверям и в обе стороны: зал ↔ коридор ↔ восточный зал
 *   и зал ↔ восточный зал.
 *
 * Все координаты — в клетках с шагом 0.5; эллипсы вписаны в рамку с углами на
 * сетке; id примитивов/токенов/переходов детерминированы и уникальны внутри
 * сцены (тело Crockford — тег сцены + шестизначный номер).
 *
 * Различия сидов задаются опциями сборщиков, а не копиями данных:
 * - ТВ (`display`): PC, Harpy A и скрытый Shaman связаны с листами, у
 *   остальных врагов/НПС ручные HP (HP-кольцо и карточка без чужого имени);
 * - ведение (`run`): PC связан с листом, у врагов и НПС ручные HP, чтобы
 *   мастер менял их в live-режиме; восточный зал пуст — на нём проверяется
 *   пустое состояние панели токенов;
 * - обзор локации: в зале есть видимые токены с ручными HP и скрытый шаман,
 *   в восточном зале — видимый страж и скрытый послушник.
 */

// ─── Сетки, имена и раскладка локации ──────────────────────────────────────

export const BRIDGE_SCENE_NAME = 'Bridge over the canyon';
export const CAMP_SCENE_NAME = 'Camp by the river';
export const HALL_SCENE_NAME = 'Hall of the drowned';
export const CORRIDOR_SCENE_NAME = 'Collapsed corridor';
export const EAST_SCENE_NAME = 'East chamber';
export const FLOODED_CRYPT_NAME = 'Flooded crypt';

/** Пресеты размеров сцен из `SCENE_GRID_PRESETS`: 24×16, 24×24, 16×12. */
export const BRIDGE_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};
export const CAMP_GRID: SceneGrid = { cols: 24, rows: 24, unit: 'ft', size: 5 };
export const HALL_GRID: SceneGrid = { cols: 24, rows: 16, unit: 'ft', size: 5 };
export const CORRIDOR_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'ft',
  size: 5,
};
export const EAST_GRID: SceneGrid = { cols: 24, rows: 16, unit: 'ft', size: 5 };

/** Холст локации «Flooded crypt»: дефолтный пресет 48×32. */
export const FLOODED_CRYPT_CANVAS = { cols: 48, rows: 32 } as const;

/**
 * 2D-раскладка локации: зал слева во всю высоту, коридор и восточный зал
 * столбцом справа. Сцены стоят вплотную (край к краю) и целиком влезают в
 * холст 48×32; ни одна не пересекает соседа.
 */
export const FLOODED_CRYPT_LAYOUT = {
  canvas: FLOODED_CRYPT_CANVAS,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  scenes: {
    hall: { name: HALL_SCENE_NAME, grid: HALL_GRID, x: 0, y: 0 },
    corridor: { name: CORRIDOR_SCENE_NAME, grid: CORRIDOR_GRID, x: 24, y: 0 },
    east: { name: EAST_SCENE_NAME, grid: EAST_GRID, x: 24, y: 12 },
  },
} as const;

// ─── Детерминированные id ──────────────────────────────────────────────────

/**
 * Тело id — 4-буквенный тег сцены и шестизначный номер: ровно 10 символов
 * Crockford base32, как требует `isScenePrimitiveId`/`isSceneTokenId`/
 * `isPortalId`. Теги без I/L/O/U: BRDG, CAMP, DRWN, CRDR, EAST.
 */
function entityId(prefix: 'sp' | 'tk' | 'po', tag: string, n: number): string {
  return `${prefix}_${tag}${String(n).padStart(6, '0')}`;
}

const BRIDGE_TAG = 'BRDG';
const CAMP_TAG = 'CAMP';
const HALL_TAG = 'DRWN';
const CORRIDOR_TAG = 'CRDR';
const EAST_TAG = 'EAST';

const bp = (n: number) => entityId('sp', BRIDGE_TAG, n);
const bt = (n: number) => entityId('tk', BRIDGE_TAG, n);
const cp = (n: number) => entityId('sp', CAMP_TAG, n);
const ct = (n: number) => entityId('tk', CAMP_TAG, n);
const hp = (n: number) => entityId('sp', HALL_TAG, n);
const ht = (n: number) => entityId('tk', HALL_TAG, n);
const ho = (n: number) => entityId('po', HALL_TAG, n);
const rp = (n: number) => entityId('sp', CORRIDOR_TAG, n);
const rt = (n: number) => entityId('tk', CORRIDOR_TAG, n);
const ro = (n: number) => entityId('po', CORRIDOR_TAG, n);
const ep = (n: number) => entityId('sp', EAST_TAG, n);
const et = (n: number) => entityId('tk', EAST_TAG, n);
const eo = (n: number) => entityId('po', EAST_TAG, n);

/** id примитивов моста: на `crates` и `titleLabel` ссылается сценарий редактора. */
export const BRIDGE_PRIMITIVE_IDS = {
  floorWest: bp(1),
  floorEast: bp(2),
  water: bp(3),
  bridgeDeck: bp(4),
  hazardRocks: bp(5),
  hazardCrack: bp(6),
  rimWestNorth: bp(7),
  rimWestSouth: bp(8),
  rimEastNorth: bp(9),
  rimEastSouth: bp(10),
  watchtower: bp(11),
  bastion: bp(12),
  crag: bp(13),
  westGate: bp(14),
  eastGate: bp(15),
  boulders: bp(16),
  crates: bp(17),
  rock: bp(18),
  bridgeLabel: bp(19),
  titleLabel: bp(20),
  riverLabel: bp(21),
  westLabel: bp(22),
  eastLabel: bp(23),
  /** Пол острова под валуном: эллипс чуть шире шестиугольной дырки в воде. */
  islandFloor: bp(24),
} as const;

export const CAMP_PRIMITIVE_IDS = {
  floor: cp(1),
  water: cp(2),
  mudflat: cp(3),
  wallNorthWest: cp(4),
  wallNorthEast: cp(5),
  wallWest: cp(6),
  wallEast: cp(7),
  watchtower: cp(8),
  northGate: cp(9),
  tentA: cp(10),
  tentB: cp(11),
  campfire: cp(12),
  crates: cp(13),
  logs: cp(14),
  table: cp(15),
  pier: cp(16),
  titleLabel: cp(17),
} as const;

export const HALL_PRIMITIVE_IDS = {
  floor: hp(1),
  water: hp(2),
  dais: hp(3),
  hazardCursedWater: hp(4),
  hazardSlickSteps: hp(5),
  wallNorthWest: hp(6),
  wallNorthEast: hp(7),
  wallWest: hp(8),
  wallEastNorth: hp(9),
  wallEastSouth: hp(10),
  wallSouth: hp(11),
  doorGrand: hp(12),
  doorCorridor: hp(13),
  doorEastChamber: hp(14),
  columnNorthWest: hp(15),
  columnNorthEast: hp(16),
  columnSouthWest: hp(17),
  columnSouthEast: hp(18),
  altar: hp(19),
  offerings: hp(20),
  font: hp(21),
  titleLabel: hp(22),
  floodedLabel: hp(23),
} as const;

export const CORRIDOR_PRIMITIVE_IDS = {
  floor: rp(1),
  puddle: rp(2),
  hazardCeiling: rp(3),
  wallNorthWest: rp(4),
  rockfall: rp(5),
  wallNorthEast: rp(6),
  wallWestNorth: rp(7),
  wallWestSouth: rp(8),
  wallEast: rp(9),
  wallSouthWest: rp(10),
  wallSouthEast: rp(11),
  doorHall: rp(12),
  doorEast: rp(13),
  crate: rp(14),
  fallenBeam: rp(15),
  rubble: rp(16),
  titleLabel: rp(17),
} as const;

export const EAST_PRIMITIVE_IDS = {
  floor: ep(1),
  water: ep(2),
  dais: ep(3),
  hazardCursedGround: ep(4),
  hazardCrack: ep(5),
  wallNorthWest: ep(6),
  wallNorthEast: ep(7),
  wallWestSouth: ep(8),
  wallEast: ep(9),
  wallSouth: ep(10),
  doorCorridor: ep(11),
  doorHall: ep(12),
  columnNorthWest: ep(13),
  columnNorthEast: ep(14),
  columnSouthWest: ep(15),
  columnSouthEast: ep(16),
  altar: ep(17),
  chest: ep(18),
  titleLabel: ep(19),
  poolLabel: ep(20),
} as const;

export const BRIDGE_TOKEN_IDS = {
  pc: bt(1),
  harpyA: bt(2),
  harpyB: bt(3),
  harpyC: bt(4),
  guide: bt(5),
  scout: bt(6),
  shaman: bt(7),
} as const;

export const CAMP_TOKEN_IDS = {
  bandit: ct(1),
  stalker: ct(2),
  cook: ct(3),
} as const;

export const HALL_TOKEN_IDS = {
  pc: ht(1),
  guard: ht(2),
  sentinel: ht(3),
  guide: ht(4),
  shaman: ht(5),
} as const;

export const CORRIDOR_TOKEN_IDS = {
  lurker: rt(1),
  acolyte: rt(2),
} as const;

export const EAST_TOKEN_IDS = {
  warden: et(1),
  acolyte: et(2),
} as const;

export const HALL_PORTAL_IDS = {
  corridor: ho(1),
  east: ho(2),
} as const;

export const CORRIDOR_PORTAL_IDS = {
  hall: ro(1),
  east: ro(2),
} as const;

export const EAST_PORTAL_IDS = {
  corridor: eo(1),
  hall: eo(2),
} as const;

// ─── Общие типы и ожидания для спеков ──────────────────────────────────────

/** Штамп записи сцены: сид задаёт фиксированные даты и ревизию. */
export interface SceneStamp {
  createdAt: string;
  updatedAt: string;
  rev: number;
}

/** Цели переходов локации: id соседних сцен подставляются сидом. */
export interface PortalTargets {
  hall: string;
  corridor: string;
  east: string;
}

/** Токен сида: позиция и видимость для сброса состояния в сценариях ведения. */
export interface SeededTokenPose {
  label: string;
  x: number;
  y: number;
  visible: boolean;
  /** Ручные HP; `null` — токен связан с листом (PC) и HP не хранит. */
  hp: [number, number] | null;
}

/**
 * Позы токенов зала в сиде ведения. Сценарий «переходы в редакторе»
 * возвращает зал к этому состоянию после live-правок первого сценария,
 * поэтому список — контракт сида, а не копия чисел в спеке.
 */
export const HALL_TOKEN_POSES: readonly SeededTokenPose[] = [
  { label: 'Mira Voss', x: 7, y: 7.5, visible: true, hp: null },
  { label: 'Drowned guard', x: 12, y: 8, visible: true, hp: [9, 18] },
  { label: 'Drowned sentinel', x: 16, y: 4.5, visible: true, hp: [14, 20] },
  { label: 'Guide', x: 3.5, y: 8, visible: true, hp: [7, 10] },
  { label: 'Shaman', x: 20.5, y: 7, visible: false, hp: [12, 30] },
];

export const HALL_INITIATIVE_SEED = {
  round: 2,
  turnLabel: 'Mira Voss',
  entries: [
    { label: 'Mira Voss', value: 21 },
    { label: 'Drowned guard', value: 15 },
    { label: 'Drowned sentinel', value: 13 },
    { label: 'Guide', value: 12 },
    { label: 'Shaman', value: 8 },
  ],
} as const;

/**
 * Ожидания ТВ-сцены «Bridge over the canyon»: что видно на экране, в
 * карточке галереи и в просмотрщике. Держим рядом с данными, чтобы спек и
 * сид не разъехались.
 */
export const BRIDGE_EXPECTED = {
  name: BRIDGE_SCENE_NAME,
  cardMeta: '24 shapes · 6 tokens',
  visibleTokenLabels: [
    'Mira Voss',
    'Harpy A',
    'Harpy B',
    'Harpy C',
    'Guide',
    'Scout',
  ],
  hiddenTokenLabel: 'Shaman',
  /** Карточки «На сцене»: все видимые, кроме PC. */
  stageCardLabels: ['Harpy A', 'Harpy B', 'Harpy C', 'Guide', 'Scout'],
  /** HP-кольца на ТВ: все видимые токены с `showHp` (лист или ручные HP). */
  hpRingCount: 6,
  initiativeCount: 6,
  round: 3,
  turnLabel: 'Mira Voss',
  /** Ручные HP на карточках «На сцене». */
  manualHp: {
    'Harpy B': '12/30',
    'Harpy C': '8/18',
    Guide: '7/12',
    Scout: '6/10',
  },
  /** Подписи зон и меток, которые обязаны читаться на карте. */
  zoneTexts: [
    'THE GLASS CANYON',
    'Bridge',
    'Glass river',
    'Watchtower',
    'Bastion',
    'Loose rocks',
    'Crag',
    'West ledge',
    'East ledge',
    'West gate',
    'East gate',
    'Crack',
  ],
} as const;

export const CAMP_EXPECTED = {
  name: CAMP_SCENE_NAME,
  tokenLabels: ['River bandit', 'River stalker', 'Camp cook'],
  hiddenTokenLabel: 'River stalker',
  zoneTexts: [
    'CAMP BY THE RIVER',
    'The river',
    'Watchtower',
    'Mudflat',
    'Pier',
  ],
} as const;

export const HALL_EXPECTED = {
  name: HALL_SCENE_NAME,
  tokenCount: 5,
  hiddenTokenLabel: 'Shaman',
  round: 2,
  turnLabel: 'Mira Voss',
  portalLabels: ['To the corridor', 'To the east chamber'],
  zoneTexts: [
    'HALL OF THE DROWNED',
    'Flooded nave',
    'Grand door',
    'Altar',
    'Cursed water',
    'Slick steps',
  ],
} as const;

export const CORRIDOR_EXPECTED = {
  name: CORRIDOR_SCENE_NAME,
  tokenLabels: ['Rubble lurker', 'Collapsed acolyte'],
  hiddenTokenLabel: 'Collapsed acolyte',
  portalLabels: ['Back to the hall', 'To the east chamber'],
  zoneTexts: ['COLLAPSED CORRIDOR', 'Rockfall', 'Puddle', 'Unstable ceiling'],
} as const;

export const EAST_EXPECTED = {
  name: EAST_SCENE_NAME,
  tokenLabels: ['Choir warden', 'Pale acolyte'],
  hiddenTokenLabel: 'Pale acolyte',
  portalLabels: ['Back to the corridor', 'Back to the hall'],
  zoneTexts: ['EAST CHAMBER', 'Drowned pool', 'Shrine', 'Cursed ground'],
} as const;

// ─── Сборщики сцен ─────────────────────────────────────────────────────────

/** «Bridge over the canyon», 24×16: мост через каньон с рекой и башнями. */
export interface BridgeSceneOptions extends SceneStamp {
  id: string;
  chapterId: string;
  /** PC-токен Миры: участник и лист, к которому он привязан. */
  pc: { memberId: string; characterId: string };
  /** NPC-лист для Harpy A и скрытого Shaman. */
  npcCharacterId: string;
}

export function buildBridgeOverCanyon({
  id,
  chapterId,
  pc,
  npcCharacterId,
  createdAt,
  updatedAt,
  rev,
}: BridgeSceneOptions): SceneRecord {
  const primitives: ScenePrimitive[] = [
    // Пол: две скальные полки по краям каньона.
    {
      id: BRIDGE_PRIMITIVE_IDS.floorWest,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 0,
      y: 0,
      w: 8,
      h: 16,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.floorEast,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 16,
      y: 0,
      w: 8,
      h: 16,
    },
    // Река в каньоне: полоса x 8…16 с шестиугольной дыркой под островом.
    // Шестиугольник (а не квадрат 2×2) повторяет контур острова на той же
    // 0.5-сетке: вода обходит его, не оставляя прямоугольного просвета.
    {
      id: BRIDGE_PRIMITIVE_IDS.water,
      kind: 'polygon',
      role: 'water',
      opacity: 0.86,
      points: [
        { x: 8, y: 0 },
        { x: 16, y: 0 },
        { x: 16, y: 16 },
        { x: 8, y: 16 },
      ],
      holes: [
        [
          { x: 11.5, y: 11.5 },
          { x: 12.5, y: 11.5 },
          { x: 13, y: 12.5 },
          { x: 12.5, y: 13.5 },
          { x: 11.5, y: 13.5 },
          { x: 11, y: 12.5 },
        ],
      ],
    },
    // Пол острова: эллипс шире дырки, поэтому вода вокруг него обходит
    // остров плавно; валун ложится сверху и закрывает центр.
    {
      id: BRIDGE_PRIMITIVE_IDS.islandFloor,
      kind: 'ellipse',
      role: 'floor',
      opacity: 0.95,
      cx: 12,
      cy: 12.5,
      rx: 1.5,
      ry: 1.5,
    },
    // Настил моста поверх реки и обоих берегов.
    {
      id: BRIDGE_PRIMITIVE_IDS.bridgeDeck,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 4,
      y: 6,
      w: 16,
      h: 2.5,
    },
    // Опасные камни на восточной полке и трещина на западной.
    {
      id: BRIDGE_PRIMITIVE_IDS.hazardRocks,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.8,
      dash: true,
      dashSpacing: 4,
      label: 'Loose rocks',
      points: [
        { x: 17, y: 9.5 },
        { x: 21, y: 9.5 },
        { x: 21, y: 11.5 },
        { x: 17, y: 11.5 },
      ],
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.hazardCrack,
      kind: 'polyline',
      role: 'hazard',
      opacity: 0.9,
      width: 0.4,
      dash: true,
      dashSpacing: 2.5,
      label: 'Crack',
      points: [
        { x: 3.5, y: 9 },
        { x: 5, y: 9.5 },
        { x: 5.5, y: 11 },
      ],
    },
    // Кромки каньона: стены-полилинии с проёмами под мост.
    {
      id: BRIDGE_PRIMITIVE_IDS.rimWestNorth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 8, y: 0 },
        { x: 8, y: 5.5 },
      ],
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.rimWestSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 8, y: 8.5 },
        { x: 8, y: 16 },
      ],
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.rimEastNorth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 16, y: 0 },
        { x: 16, y: 5.5 },
      ],
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.rimEastSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 16, y: 8.5 },
        { x: 16, y: 16 },
      ],
    },
    // Башни: объёмные стены rect и ellipse, плюс скала-стена polygon.
    {
      id: BRIDGE_PRIMITIVE_IDS.watchtower,
      kind: 'rect',
      role: 'wall',
      opacity: 0.92,
      label: 'Watchtower',
      x: 1.5,
      y: 1.5,
      w: 3,
      h: 3,

      wallMode: 'line',
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.bastion,
      kind: 'ellipse',
      role: 'wall',
      opacity: 0.92,
      label: 'Bastion',
      cx: 20,
      cy: 3.5,
      rx: 2,
      ry: 2,

      wallMode: 'line',
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.crag,
      kind: 'polygon',
      role: 'wall',
      opacity: 0.92,
      label: 'Crag',
      points: [
        { x: 0.5, y: 12.5 },
        { x: 2.5, y: 12.5 },
        { x: 3, y: 14 },
        { x: 1.5, y: 15.5 },
        { x: 0.5, y: 15 },
      ],

      wallMode: 'line',
    },
    // Ворота на концах настила: пунктир роли door.
    {
      id: BRIDGE_PRIMITIVE_IDS.westGate,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      label: 'West gate',
      points: [
        { x: 4, y: 6 },
        { x: 4, y: 8.5 },
      ],
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.eastGate,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      label: 'East gate',
      points: [
        { x: 20, y: 6 },
        { x: 20, y: 8.5 },
      ],
    },
    // Декор: валуны, ящики у западного конца и камень в реке.
    {
      id: BRIDGE_PRIMITIVE_IDS.boulders,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 5.5,
      cy: 12.5,
      rx: 1.5,
      ry: 1,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.crates,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      x: 6,
      y: 9.5,
      w: 1.5,
      h: 1.5,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.rock,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 12,
      cy: 12.5,
      rx: 1,
      ry: 1,
    },
    // Подписи: мост, заголовок, река и берега.
    {
      id: BRIDGE_PRIMITIVE_IDS.bridgeLabel,
      kind: 'label',
      x: 12,
      y: 7.5,
      text: 'Bridge',
      opacity: 0.9,
      size: 0.9,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.titleLabel,
      kind: 'label',
      x: 12,
      y: 1.5,
      text: 'THE GLASS CANYON',
      opacity: 0.95,
      size: 1.1,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.riverLabel,
      kind: 'label',
      x: 12,
      y: 14.5,
      text: 'Glass river',
      opacity: 0.8,
      size: 0.8,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.westLabel,
      kind: 'label',
      x: 5,
      y: 14.5,
      text: 'West ledge',
      opacity: 0.8,
      size: 0.8,
    },
    {
      id: BRIDGE_PRIMITIVE_IDS.eastLabel,
      kind: 'label',
      x: 20.5,
      y: 15,
      text: 'East ledge',
      opacity: 0.8,
      size: 0.8,
    },
  ];

  const tokens: SceneToken[] = [
    // PC связан с листом: HP и цвет приходят с ТВ/из партии.
    {
      id: BRIDGE_TOKEN_IDS.pc,
      kind: 'pc',
      memberId: pc.memberId,
      characterId: pc.characterId,
      label: 'Mira Voss',
      x: 5.5,
      y: 6.5,
      size: 1,
      visible: true,
      showHp: true,
    },
    {
      id: BRIDGE_TOKEN_IDS.harpyA,
      kind: 'enemy',
      characterId: npcCharacterId,
      label: 'Harpy A',
      x: 12,
      y: 3,
      size: 1,
      visible: true,
      showHp: true,
    },
    // Harpy B — «несвязанный» враг с ручными HP: на ней проверяются
    // HP-кольцо, карточка 12/30 и быстрое лечение/урон в редакторе.
    {
      id: BRIDGE_TOKEN_IDS.harpyB,
      kind: 'enemy',
      label: 'Harpy B',
      x: 17,
      y: 4.5,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 12, max: 30 },
    },
    {
      id: BRIDGE_TOKEN_IDS.harpyC,
      kind: 'enemy',
      label: 'Harpy C',
      x: 9.5,
      y: 10.5,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 8, max: 18 },
    },
    // Guide — НПС с ручными HP: на ТВ его карточка не должна показывать
    // чужое имя листа (Harpy A) подписью, а HP видно без привязки к листу.
    {
      id: BRIDGE_TOKEN_IDS.guide,
      kind: 'npc',
      label: 'Guide',
      x: 16.5,
      y: 6.5,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 7, max: 12 },
    },
    {
      id: BRIDGE_TOKEN_IDS.scout,
      kind: 'npc',
      label: 'Scout',
      x: 3,
      y: 8,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 6, max: 10 },
    },
    // Скрытый шаман остаётся в записи и редакторе, но на ТВ не попадает.
    // В инициативу не входит: в редакторе он должен остаться доступным в
    // списке «Добавить токен» с пометкой Hidden.
    {
      id: BRIDGE_TOKEN_IDS.shaman,
      kind: 'enemy',
      characterId: npcCharacterId,
      label: 'Shaman',
      x: 21.5,
      y: 12.5,
      size: 1,
      visible: false,
      showHp: true,
    },
  ];

  const initiative: SceneInitiative = {
    enabled: true,
    round: 3,
    turnTokenId: BRIDGE_TOKEN_IDS.pc,
    entries: [
      { tokenId: BRIDGE_TOKEN_IDS.pc, value: 21 },
      { tokenId: BRIDGE_TOKEN_IDS.harpyA, value: 19 },
      { tokenId: BRIDGE_TOKEN_IDS.guide, value: 18 },
      { tokenId: BRIDGE_TOKEN_IDS.harpyB, value: 15 },
      { tokenId: BRIDGE_TOKEN_IDS.harpyC, value: 13 },
      { tokenId: BRIDGE_TOKEN_IDS.scout, value: 11 },
    ],
  };

  return {
    v: 12,
    id,
    name: BRIDGE_SCENE_NAME,
    grid: BRIDGE_GRID,
    background: 'stone-dark',
    texture: 'soft',
    visibleToPlayers: true,
    chapterId,
    primitives,
    tokens,
    initiative,
    rev,
    createdAt,
    updatedAt,
  };
}

/** «Camp by the river», 24×24: лагерь на берегу реки; без главы или в главе. */
export interface CampSceneOptions extends SceneStamp {
  id: string;
  chapterId?: string;
  visibleToPlayers?: boolean;
}

export function buildCampByTheRiver({
  id,
  chapterId,
  visibleToPlayers = false,
  createdAt,
  updatedAt,
  rev,
}: CampSceneOptions): SceneRecord {
  const primitives: ScenePrimitive[] = [
    // Расчищенная площадка лагеря; южнее — берег и река.
    {
      id: CAMP_PRIMITIVE_IDS.floor,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 2,
      y: 2,
      w: 20,
      h: 12,
    },
    // Река с каменным островом (дырка в воде).
    {
      id: CAMP_PRIMITIVE_IDS.water,
      kind: 'polygon',
      role: 'water',
      opacity: 0.86,
      label: 'The river',
      points: [
        { x: 0, y: 16 },
        { x: 24, y: 16 },
        { x: 24, y: 24 },
        { x: 0, y: 24 },
      ],
      holes: [
        [
          { x: 4, y: 19 },
          { x: 7, y: 19 },
          { x: 7, y: 21.5 },
          { x: 4, y: 21.5 },
        ],
      ],
    },
    // Илистая отмель у воды — опасная зона.
    {
      id: CAMP_PRIMITIVE_IDS.mudflat,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.8,
      dash: true,
      dashSpacing: 4,
      label: 'Mudflat',
      points: [
        { x: 3, y: 14.5 },
        { x: 7, y: 14.5 },
        { x: 7, y: 16 },
        { x: 3, y: 16 },
      ],
    },
    // Частокол: стены-полилинии с воротами на севере.
    {
      id: CAMP_PRIMITIVE_IDS.wallNorthWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 2, y: 2 },
        { x: 10, y: 2 },
      ],
    },
    {
      id: CAMP_PRIMITIVE_IDS.wallNorthEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 13, y: 2 },
        { x: 22, y: 2 },
      ],
    },
    {
      id: CAMP_PRIMITIVE_IDS.wallWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 2, y: 2 },
        { x: 2, y: 14 },
      ],
    },
    {
      id: CAMP_PRIMITIVE_IDS.wallEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 22, y: 2 },
        { x: 22, y: 14 },
      ],
    },
    // Сторожевой пост: объёмная стена-rect в северо-восточном углу.
    {
      id: CAMP_PRIMITIVE_IDS.watchtower,
      kind: 'rect',
      role: 'wall',
      opacity: 0.92,
      label: 'Watchtower',
      x: 18.5,
      y: 2.5,
      w: 3,
      h: 3,

      wallMode: 'line',
    },
    // Ворота частокола: пунктир роли door в проёме северной стены.
    {
      id: CAMP_PRIMITIVE_IDS.northGate,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      label: 'North gate',
      points: [
        { x: 10, y: 2 },
        { x: 13, y: 2 },
      ],
    },
    // Декор: палатки, костёр, ящики, брёвна, стол и причал.
    {
      id: CAMP_PRIMITIVE_IDS.tentA,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      label: 'Tent A',
      cx: 6,
      cy: 5.5,
      rx: 2,
      ry: 1.5,
    },
    {
      id: CAMP_PRIMITIVE_IDS.tentB,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      label: 'Tent B',
      cx: 11,
      cy: 6,
      rx: 2,
      ry: 1.5,
    },
    {
      id: CAMP_PRIMITIVE_IDS.campfire,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.95,
      label: 'Campfire',
      cx: 9.5,
      cy: 10,
      rx: 1.5,
      ry: 1,
    },
    {
      id: CAMP_PRIMITIVE_IDS.crates,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Crates',
      x: 16.5,
      y: 9,
      w: 2,
      h: 2,
    },
    {
      id: CAMP_PRIMITIVE_IDS.logs,
      kind: 'polygon',
      role: 'decor',
      opacity: 0.9,
      label: 'Logs',
      points: [
        { x: 18.5, y: 12.5 },
        { x: 21, y: 12.5 },
        { x: 21, y: 13.5 },
        { x: 18.5, y: 13.5 },
      ],
    },
    {
      id: CAMP_PRIMITIVE_IDS.table,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Table',
      x: 12.5,
      y: 11.5,
      w: 3,
      h: 1.5,
    },
    {
      id: CAMP_PRIMITIVE_IDS.pier,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Pier',
      x: 10,
      y: 15,
      w: 4,
      h: 1,
    },
    {
      id: CAMP_PRIMITIVE_IDS.titleLabel,
      kind: 'label',
      x: 12,
      y: 3,
      text: 'CAMP BY THE RIVER',
      opacity: 0.95,
      size: 1,
    },
  ];

  const tokens: SceneToken[] = [
    {
      id: CAMP_TOKEN_IDS.bandit,
      kind: 'enemy',
      label: 'River bandit',
      x: 16.5,
      y: 7.5,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 11, max: 20 },
    },
    // Скрытый дозорный: виден мастеру, на ТВ/игрока не попадает.
    {
      id: CAMP_TOKEN_IDS.stalker,
      kind: 'enemy',
      label: 'River stalker',
      x: 14.5,
      y: 3.5,
      size: 1,
      visible: false,
      showHp: true,
      manualVitals: { current: 8, max: 14 },
    },
    {
      id: CAMP_TOKEN_IDS.cook,
      kind: 'npc',
      label: 'Camp cook',
      x: 7.5,
      y: 12,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 6, max: 10 },
    },
  ];

  return {
    v: 12,
    id,
    name: CAMP_SCENE_NAME,
    grid: CAMP_GRID,
    background: 'paper',
    texture: 'soft',
    visibleToPlayers,
    ...(chapterId === undefined ? {} : { chapterId }),
    primitives,
    tokens,
    rev,
    createdAt,
    updatedAt,
  };
}

/** Общие опции сцен локации: id, локация, цели переходов. */
export interface LocationSceneOptions extends SceneStamp {
  id: string;
  locationId: string;
  targets: PortalTargets;
}

export interface HallSceneOptions extends LocationSceneOptions {
  /** PC-токен Миры: участник и лист. */
  pc: { memberId: string; characterId: string };
  /**
   * Если задан, скрытый Shaman привязан к NPC-листу (ТВ и превью); без него
   * у него ручные HP — так мастер меняет их в ведении. Guide всегда с
   * ручными HP: его карточка не должна показывать чужое имя листа.
   */
  npcCharacterId?: string;
  round: number;
}

/**
 * «Hall of the drowned», 24×16: затопленная нефь. Северные ворота, восточные
 * двери в коридор и восточный зал, дайс с алтарём в центре воды, колонны по
 * углам, проклятая вода и скользкие ступени. Токены: Мира, страж, дозорный
 * (2×2), проводник и скрытый шаман; инициатива с ходом Миры.
 */
export function buildHallOfTheDrowned({
  id,
  locationId,
  targets,
  pc,
  npcCharacterId,
  round,
  createdAt,
  updatedAt,
  rev,
}: HallSceneOptions): SceneRecord {
  const primitives: ScenePrimitive[] = [
    // Каменный пол нефа; южная часть (y 11…15.5) затоплена.
    {
      id: HALL_PRIMITIVE_IDS.floor,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 1,
      y: 1,
      w: 22,
      h: 10,
    },
    // Вода вокруг дайса: дырка совпадает с островом-дайсом.
    {
      id: HALL_PRIMITIVE_IDS.water,
      kind: 'polygon',
      role: 'water',
      opacity: 0.88,
      points: [
        { x: 1, y: 11 },
        { x: 23, y: 11 },
        { x: 23, y: 15.5 },
        { x: 1, y: 15.5 },
      ],
      holes: [
        [
          { x: 9, y: 12 },
          { x: 15, y: 12 },
          { x: 15, y: 15 },
          { x: 9, y: 15 },
        ],
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.dais,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 9,
      y: 12,
      w: 6,
      h: 3,
    },
    // Проклятая вода к востоку от дайса и скользкие ступени перед ним.
    {
      id: HALL_PRIMITIVE_IDS.hazardCursedWater,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.8,
      dash: true,
      dashSpacing: 4,
      label: 'Cursed water',
      points: [
        { x: 17, y: 12 },
        { x: 21.5, y: 12 },
        { x: 21.5, y: 14.5 },
        { x: 17, y: 14.5 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.hazardSlickSteps,
      kind: 'polyline',
      role: 'hazard',
      opacity: 0.9,
      width: 0.35,
      dash: true,
      dashSpacing: 2.5,
      label: 'Slick steps',
      points: [
        { x: 9.5, y: 11.5 },
        { x: 14.5, y: 11.5 },
      ],
    },
    // Стены периметра; проёмы под двери оставлены в north/east.
    {
      id: HALL_PRIMITIVE_IDS.wallNorthWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 1 },
        { x: 9, y: 1 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.wallNorthEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 15, y: 1 },
        { x: 23, y: 1 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.wallWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 1 },
        { x: 1, y: 15.5 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.wallEastNorth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 23, y: 1 },
        { x: 23, y: 4 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.wallEastSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 23, y: 8 },
        { x: 23, y: 12 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.wallSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 15.5 },
        { x: 23, y: 15.5 },
      ],
    },
    // Двери: северные ворота, дверь в коридор (y 4…8) и в восточный зал
    // (y 12…15) — порталы стоят ровно на них.
    {
      id: HALL_PRIMITIVE_IDS.doorGrand,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      label: 'Grand door',
      points: [
        { x: 9, y: 1 },
        { x: 15, y: 1 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.doorCorridor,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 23, y: 4 },
        { x: 23, y: 8 },
      ],
    },
    {
      id: HALL_PRIMITIVE_IDS.doorEastChamber,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 23, y: 12 },
        { x: 23, y: 15 },
      ],
    },
    // Колонны по углам нефа.
    {
      id: HALL_PRIMITIVE_IDS.columnNorthWest,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 6,
      cy: 3,
      rx: 1,
      ry: 1,
    },
    {
      id: HALL_PRIMITIVE_IDS.columnNorthEast,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 18,
      cy: 3,
      rx: 1,
      ry: 1,
    },
    {
      id: HALL_PRIMITIVE_IDS.columnSouthWest,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 6,
      cy: 9.5,
      rx: 1,
      ry: 1,
    },
    {
      id: HALL_PRIMITIVE_IDS.columnSouthEast,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 18,
      cy: 9.5,
      rx: 1,
      ry: 1,
    },
    // Алтарь на дайсе, приношения у входа и купель у воды.
    {
      id: HALL_PRIMITIVE_IDS.altar,
      kind: 'rect',
      role: 'decor',
      opacity: 0.95,
      label: 'Altar',
      x: 10.5,
      y: 12.5,
      w: 3,
      h: 2,
    },
    {
      id: HALL_PRIMITIVE_IDS.offerings,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Offerings',
      x: 2.5,
      y: 2.5,
      w: 2,
      h: 1.5,
    },
    {
      id: HALL_PRIMITIVE_IDS.font,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.85,
      label: 'Font',
      cx: 20.5,
      cy: 10.5,
      rx: 1.5,
      ry: 1,
    },
    {
      id: HALL_PRIMITIVE_IDS.titleLabel,
      kind: 'label',
      x: 12,
      y: 2.5,
      text: 'HALL OF THE DROWNED',
      opacity: 0.95,
      size: 1.1,
    },
    {
      id: HALL_PRIMITIVE_IDS.floodedLabel,
      kind: 'label',
      x: 5,
      y: 13.5,
      text: 'Flooded nave',
      opacity: 0.8,
      size: 0.8,
    },
  ];

  const linkNpc = npcCharacterId !== undefined;
  const tokens: SceneToken[] = [
    {
      id: HALL_TOKEN_IDS.pc,
      kind: 'pc',
      memberId: pc.memberId,
      characterId: pc.characterId,
      label: 'Mira Voss',
      x: 7,
      y: 7.5,
      size: 1,
      visible: true,
      showHp: true,
    },
    {
      id: HALL_TOKEN_IDS.guard,
      kind: 'enemy',
      label: 'Drowned guard',
      x: 12,
      y: 8,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 9, max: 18 },
    },
    {
      id: HALL_TOKEN_IDS.sentinel,
      kind: 'enemy',
      label: 'Drowned sentinel',
      x: 16,
      y: 4.5,
      size: 2,
      visible: true,
      showHp: true,
      manualVitals: { current: 14, max: 20 },
    },
    {
      id: HALL_TOKEN_IDS.guide,
      kind: 'npc',
      label: 'Guide',
      x: 3.5,
      y: 8,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 7, max: 10 },
    },
    // Скрытый шаман: в записи и панели мастера есть, на ТВ/игрока и в
    // инициативе на ТВ — нет.
    {
      id: HALL_TOKEN_IDS.shaman,
      kind: 'enemy',
      ...(linkNpc ? { characterId: npcCharacterId } : {}),
      label: 'Shaman',
      x: 20.5,
      y: 7,
      size: 1,
      visible: false,
      showHp: true,
      ...(linkNpc ? {} : { manualVitals: { current: 12, max: 30 } }),
    },
  ];

  const initiative: SceneInitiative = {
    enabled: true,
    round,
    turnTokenId: HALL_TOKEN_IDS.pc,
    entries: [
      { tokenId: HALL_TOKEN_IDS.pc, value: 21 },
      { tokenId: HALL_TOKEN_IDS.guard, value: 15 },
      { tokenId: HALL_TOKEN_IDS.sentinel, value: 13 },
      { tokenId: HALL_TOKEN_IDS.guide, value: 12 },
      { tokenId: HALL_TOKEN_IDS.shaman, value: 8 },
    ],
  };

  return {
    v: 12,
    id,
    name: HALL_SCENE_NAME,
    grid: HALL_GRID,
    background: 'stone-dark',
    texture: 'soft',
    visibleToPlayers: false,
    locationId,
    primitives,
    tokens,
    portals: [
      {
        id: HALL_PORTAL_IDS.corridor,
        targetSceneId: targets.corridor,
        x: 23,
        y: 5.5,
        label: 'To the corridor',
      },
      {
        id: HALL_PORTAL_IDS.east,
        targetSceneId: targets.east,
        x: 23,
        y: 13.5,
        label: 'To the east chamber',
      },
    ],
    initiative,
    rev,
    createdAt,
    updatedAt,
  };
}

/**
 * «Collapsed corridor», 16×12: проход между залом и восточным залом.
 * Обвал у северной стены, лужа, нестабильный потолок, упавшая балка; двери в
 * зал (запад) и восточный зал (юг) совпадают с порталами.
 */
export function buildCollapsedCorridor({
  id,
  locationId,
  targets,
  createdAt,
  updatedAt,
  rev,
}: LocationSceneOptions): SceneRecord {
  const primitives: ScenePrimitive[] = [
    {
      id: CORRIDOR_PRIMITIVE_IDS.floor,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 0.5,
      y: 2.5,
      w: 15,
      h: 9,
    },
    // Лужа у западной стены.
    {
      id: CORRIDOR_PRIMITIVE_IDS.puddle,
      kind: 'ellipse',
      role: 'water',
      opacity: 0.85,
      label: 'Puddle',
      cx: 3,
      cy: 9,
      rx: 1.5,
      ry: 1,
    },
    // Нестабильный потолок — опасная зона у обвала.
    {
      id: CORRIDOR_PRIMITIVE_IDS.hazardCeiling,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.8,
      dash: true,
      dashSpacing: 4,
      label: 'Unstable ceiling',
      points: [
        { x: 10.5, y: 4.5 },
        { x: 14, y: 4.5 },
        { x: 14, y: 6.5 },
        { x: 10.5, y: 6.5 },
      ],
    },
    // Стены и обвал: объёмная стена-polygon перекрывает часть прохода.
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallNorthWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 0.5, y: 2.5 },
        { x: 5, y: 2.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.rockfall,
      kind: 'polygon',
      role: 'wall',
      opacity: 0.92,
      label: 'Rockfall',
      points: [
        { x: 5, y: 1 },
        { x: 10, y: 1 },
        { x: 10.5, y: 3.5 },
        { x: 8.5, y: 4.5 },
        { x: 6, y: 4 },
        { x: 4.5, y: 2.5 },
      ],

      wallMode: 'line',
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallNorthEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 10.5, y: 2.5 },
        { x: 15.5, y: 2.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallWestNorth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 0.5, y: 2.5 },
        { x: 0.5, y: 5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallWestSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 0.5, y: 7.5 },
        { x: 0.5, y: 11.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 15.5, y: 2.5 },
        { x: 15.5, y: 11.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallSouthWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 0.5, y: 11.5 },
        { x: 7, y: 11.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.wallSouthEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 10, y: 11.5 },
        { x: 15.5, y: 11.5 },
      ],
    },
    // Двери: западная в зал и южная в восточный зал.
    {
      id: CORRIDOR_PRIMITIVE_IDS.doorHall,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 0.5, y: 5 },
        { x: 0.5, y: 7.5 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.doorEast,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 7, y: 11.5 },
        { x: 10, y: 11.5 },
      ],
    },
    // Декор: ящик у входа, упавшая балка и завал.
    {
      id: CORRIDOR_PRIMITIVE_IDS.crate,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Crate',
      x: 1.5,
      y: 4,
      w: 1.5,
      h: 1.5,
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.fallenBeam,
      kind: 'polygon',
      role: 'decor',
      opacity: 0.9,
      label: 'Beam',
      points: [
        { x: 9, y: 8 },
        { x: 12, y: 7.5 },
        { x: 12.5, y: 8.5 },
        { x: 9.5, y: 9 },
      ],
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.rubble,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      label: 'Rubble',
      cx: 13.5,
      cy: 9.5,
      rx: 1.5,
      ry: 1,
    },
    {
      id: CORRIDOR_PRIMITIVE_IDS.titleLabel,
      kind: 'label',
      x: 8,
      y: 1.5,
      text: 'COLLAPSED CORRIDOR',
      opacity: 0.95,
      size: 1,
    },
  ];

  const tokens: SceneToken[] = [
    {
      id: CORRIDOR_TOKEN_IDS.lurker,
      kind: 'enemy',
      label: 'Rubble lurker',
      x: 11.5,
      y: 3,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 5, max: 12 },
    },
    // Скрытый послушник: в коридоре есть и видимый враг, и скрытый токен.
    {
      id: CORRIDOR_TOKEN_IDS.acolyte,
      kind: 'enemy',
      label: 'Collapsed acolyte',
      x: 5,
      y: 6,
      size: 1,
      visible: false,
      showHp: true,
      manualVitals: { current: 6, max: 14 },
    },
  ];

  return {
    v: 12,
    id,
    name: CORRIDOR_SCENE_NAME,
    grid: CORRIDOR_GRID,
    background: 'stone-dark',
    texture: 'soft',
    visibleToPlayers: false,
    locationId,
    primitives,
    tokens,
    portals: [
      {
        id: CORRIDOR_PORTAL_IDS.hall,
        targetSceneId: targets.hall,
        x: 0.5,
        y: 6,
        label: 'Back to the hall',
      },
      {
        id: CORRIDOR_PORTAL_IDS.east,
        targetSceneId: targets.east,
        x: 8.5,
        y: 11.5,
        label: 'To the east chamber',
      },
    ],
    rev,
    createdAt,
    updatedAt,
  };
}

export interface EastChamberOptions extends LocationSceneOptions {
  /**
   * В сиде ТВ/обзора в зале есть страж и скрытый послушник (видны мастеру на
   * композитной карте); в сиде ведения зал пуст — на нём проверяется пустое
   * состояние панели токенов.
   */
  withTokens: boolean;
}

/**
 * «East chamber», 24×16: купель-святилище. Вода с островом-дайсом и алтарём,
 * колонны, проклятая земля и трещина; двери в коридор (север) и зал (запад).
 */
export function buildEastChamber({
  id,
  locationId,
  targets,
  withTokens,
  createdAt,
  updatedAt,
  rev,
}: EastChamberOptions): SceneRecord {
  const primitives: ScenePrimitive[] = [
    {
      id: EAST_PRIMITIVE_IDS.floor,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 1,
      y: 1,
      w: 22,
      h: 14,
    },
    // Купель с островом-святилищем (дырка в воде).
    {
      id: EAST_PRIMITIVE_IDS.water,
      kind: 'polygon',
      role: 'water',
      opacity: 0.86,
      points: [
        { x: 6, y: 7 },
        { x: 18, y: 7 },
        { x: 18, y: 14 },
        { x: 6, y: 14 },
      ],
      holes: [
        [
          { x: 9, y: 9 },
          { x: 15, y: 9 },
          { x: 15, y: 12.5 },
          { x: 9, y: 12.5 },
        ],
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.dais,
      kind: 'rect',
      role: 'floor',
      opacity: 0.95,
      x: 9,
      y: 9,
      w: 6,
      h: 3.5,
    },
    // Проклятая земля на западе и трещина на востоке.
    {
      id: EAST_PRIMITIVE_IDS.hazardCursedGround,
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.8,
      dash: true,
      dashSpacing: 4,
      label: 'Cursed ground',
      points: [
        { x: 2, y: 7 },
        { x: 5.5, y: 7 },
        { x: 5.5, y: 10 },
        { x: 2, y: 10 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.hazardCrack,
      kind: 'polyline',
      role: 'hazard',
      opacity: 0.9,
      width: 0.35,
      dash: true,
      dashSpacing: 2.5,
      label: 'Crack',
      points: [
        { x: 16.5, y: 3.5 },
        { x: 18, y: 4.5 },
        { x: 17.5, y: 6 },
      ],
    },
    // Стены; двери в коридор (север, x 7…10) и в зал (запад, y 1…2.5).
    {
      id: EAST_PRIMITIVE_IDS.wallNorthWest,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 1 },
        { x: 7, y: 1 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.wallNorthEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 10, y: 1 },
        { x: 23, y: 1 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.wallWestSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 2.5 },
        { x: 1, y: 15 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.wallEast,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 23, y: 1 },
        { x: 23, y: 15 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.wallSouth,
      kind: 'polyline',
      role: 'wall',
      opacity: 0.92,
      width: 0.45,
      points: [
        { x: 1, y: 15 },
        { x: 23, y: 15 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.doorCorridor,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 7, y: 1 },
        { x: 10, y: 1 },
      ],
    },
    {
      id: EAST_PRIMITIVE_IDS.doorHall,
      kind: 'polyline',
      role: 'door',
      opacity: 0.95,
      width: 0.3,
      points: [
        { x: 1, y: 1 },
        { x: 1, y: 2.5 },
      ],
    },
    // Колонны по углам зала.
    {
      id: EAST_PRIMITIVE_IDS.columnNorthWest,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 3.5,
      cy: 3.5,
      rx: 1,
      ry: 1,
    },
    {
      id: EAST_PRIMITIVE_IDS.columnNorthEast,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 20.5,
      cy: 3.5,
      rx: 1,
      ry: 1,
    },
    {
      id: EAST_PRIMITIVE_IDS.columnSouthWest,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 3.5,
      cy: 12,
      rx: 1,
      ry: 1,
    },
    {
      id: EAST_PRIMITIVE_IDS.columnSouthEast,
      kind: 'ellipse',
      role: 'decor',
      opacity: 0.9,
      cx: 20.5,
      cy: 12,
      rx: 1,
      ry: 1,
    },
    // Алтарь-святилище на острове и сундук у входа.
    {
      id: EAST_PRIMITIVE_IDS.altar,
      kind: 'rect',
      role: 'decor',
      opacity: 0.95,
      label: 'Shrine',
      x: 10.5,
      y: 9.5,
      w: 3,
      h: 2,
    },
    {
      id: EAST_PRIMITIVE_IDS.chest,
      kind: 'rect',
      role: 'decor',
      opacity: 0.9,
      label: 'Chest',
      x: 4.5,
      y: 2.5,
      w: 1.5,
      h: 1.5,
    },
    {
      id: EAST_PRIMITIVE_IDS.titleLabel,
      kind: 'label',
      x: 12,
      y: 2.5,
      text: 'EAST CHAMBER',
      opacity: 0.95,
      size: 1.1,
    },
    {
      id: EAST_PRIMITIVE_IDS.poolLabel,
      kind: 'label',
      x: 12,
      y: 13.5,
      text: 'Drowned pool',
      opacity: 0.8,
      size: 0.8,
    },
  ];

  const tokens: SceneToken[] = withTokens
    ? [
        {
          id: EAST_TOKEN_IDS.warden,
          kind: 'enemy',
          label: 'Choir warden',
          x: 13.5,
          y: 4,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 14, max: 24 },
        },
        {
          id: EAST_TOKEN_IDS.acolyte,
          kind: 'enemy',
          label: 'Pale acolyte',
          x: 19.5,
          y: 8.5,
          size: 1,
          visible: false,
          showHp: true,
          manualVitals: { current: 6, max: 14 },
        },
      ]
    : [];

  return {
    v: 12,
    id,
    name: EAST_SCENE_NAME,
    grid: EAST_GRID,
    background: 'stone-dark',
    texture: 'soft',
    visibleToPlayers: false,
    locationId,
    primitives,
    tokens,
    portals: [
      {
        id: EAST_PORTAL_IDS.corridor,
        targetSceneId: targets.corridor,
        x: 8.5,
        y: 1,
        label: 'Back to the corridor',
      },
      {
        id: EAST_PORTAL_IDS.hall,
        targetSceneId: targets.hall,
        x: 0.5,
        y: 1.5,
        label: 'Back to the hall',
      },
    ],
    rev,
    createdAt,
    updatedAt,
  };
}
