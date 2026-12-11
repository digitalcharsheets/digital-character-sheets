/**
 * Модель векторной сцены — без fs и Next: её читают и серверный слой, и
 * клиентские компоненты экрана/редактора. Отдельный файл нужен, чтобы
 * `types.ts` (публичные типы API) мог ссылаться на сцену, не втягивая
 * `scenes.ts` с файловыми операциями в клиентский бандл.
 */

/** Единицы «клетки»: подпись сетки, не геометрия. */
export type SceneGridUnit = 'ft' | 'm';

/** Фон сцены: тема меняет слои вокруг карты, но не сами примитивы. */
export type SceneBackground = 'stone-dark' | 'paper' | 'none';

export interface SceneGrid {
  cols: number;
  rows: number;
  unit: SceneGridUnit;
  /** Размер клетки в `unit`: 5 футов или 2 метра. */
  size: number;
}

/** Координата в клетках; шаг 0.5 — привязка к половине клетки. */
export interface ScenePoint {
  x: number;
  y: number;
}

export interface SceneShapePrimitive {
  id: string;
  type: 'floor' | 'wall' | 'door' | 'water' | 'hazard';
  /** Контур в клетках: линия из двух точек или полигон. */
  points: ScenePoint[];
  /** Подпись зоны («Мост», «Трудная местность»). */
  label?: string;
}

export interface SceneLabelPrimitive {
  id: string;
  type: 'label';
  x: number;
  y: number;
  text: string;
}

export type ScenePrimitive = SceneShapePrimitive | SceneLabelPrimitive;

export type SceneTokenKind = 'pc' | 'npc' | 'enemy';

/**
 * Токен на карте. `color` в v1 нет: цвет выводится из вида (PC — цвет
 * личности, NPC — союзник, враг — опасность), поэтому темы остаются
 * согласованными, а в JSON не попадают произвольные значения.
 */
export interface SceneToken {
  id: string;
  kind: SceneTokenKind;
  /** Для PC: участник стола (`m_…`, без uid); сервер сверяет с составом. */
  memberId?: string;
  /** Для PC/NPC: id листа; на экран уходит только сводка. */
  characterId?: string;
  label: string;
  /** Левый верхний угол токена в клетках; шаг 0.5. */
  x: number;
  y: number;
  /** 1 — одна клетка, 2 — квадрат 2×2 (крупное существо). */
  size: 1 | 2;
  /** `false` — токен виден только в панели мастера. */
  visible: boolean;
  /** HP уходит на экран только при `true`; у врагов по умолчанию скрыто. */
  showHp: boolean;
}

export interface SceneRecord {
  v: 1;
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
  rev: number;
  createdAt: string;
  updatedAt: string;
}

/** Что видит список сцен: без тел примитивов и токенов. */
export interface SceneSummaryView {
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  rev: number;
  createdAt: string;
  updatedAt: string;
  primitiveCount: number;
  tokenCount: number;
  visibleTokenCount: number;
  /** Сцена сейчас на экране игроков. */
  active: boolean;
}

export interface SceneList {
  scenes: SceneSummaryView[];
  activeSceneId: string | null;
  scenesRev: number;
}

export interface SceneActiveState {
  activeSceneId: string | null;
  scenesRev: number;
}

/** Тело `PATCH`: переданные поля заменяются целиком, остальные не трогаются. */
export interface ScenePatch {
  name?: string;
  grid?: SceneGrid;
  background?: SceneBackground;
  primitives?: ScenePrimitive[];
  tokens?: SceneToken[];
}
