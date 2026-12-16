/**
 * Модель векторной сцены (схема v3) — без fs и Next: её читают и серверный
 * слой, и клиентские компоненты экрана/редактора. Отдельный файл нужен,
 * чтобы `types.ts` (публичные типы API) мог ссылаться на сцену, не втягивая
 * `scenes.ts` с файловыми операциями в клиентский бандл.
 *
 * Схема отделяет **геометрию** (`kind`) от **роли поверхности** (`role`):
 * прямоугольник, эллипс, полигон и линия — это способ рисовать, а пол/стена/
 * дверь/вода/опасность/декор — стиль. Так «Объединить/Вычесть» могут менять
 * геометрию, не теряя смысл поверхности, а новый инструмент не требует новой
 * роли. Рантайм читает и пишет только текущую схему; файлы других версий
 * конвертирует скрипт обновления данных до запуска сервера.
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

/** Смысл поверхности: задаёт палитру и способ обводки. */
export type ScenePrimitiveRole =
  'floor' | 'wall' | 'door' | 'water' | 'hazard' | 'decor';

interface SceneShapeBase {
  id: string;
  role: ScenePrimitiveRole;
  /** 0.05…1, по умолчанию 1. */
  opacity: number;
  /** Подпись зоны («Мост», «Трудная местность»). */
  label?: string;
  /** Пунктирный контур у любой фигуры (не только линии). */
  dash?: boolean;
  /** Интервал пунктира в толщинах линии: 1…10, по умолчанию 2. */
  dashSpacing?: number;
}

export type SceneShapePrimitive = SceneShapeBase &
  (
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
    | {
        kind: 'polygon';
        points: ScenePoint[];
        /** Внутренние кольца (дырки), например после «Вычесть». */
        holes?: ScenePoint[][];
      }
    | {
        kind: 'polyline';
        points: ScenePoint[];
        /** Толщина линии в клетках, 0.1…2; по умолчанию 0.24. */
        width?: number;
      }
  );

export interface SceneLabelPrimitive {
  id: string;
  kind: 'label';
  x: number;
  y: number;
  text: string;
  opacity: number;
  /** Масштаб текста метки: 0.5…3, по умолчанию 1. */
  size?: number;
}

export type ScenePrimitive = SceneShapePrimitive | SceneLabelPrimitive;

export type SceneTokenKind = 'pc' | 'npc' | 'enemy';

/** Размер токена в клетках: 1×1, 2×2 или 3×3. */
export type SceneTokenSize = 1 | 2 | 3;

/**
 * Токен на карте. Цвет выводится из вида (PC — цвет личности, NPC — союзник,
 * враг — опасность), поэтому произвольные цвета в JSON не попадают.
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
  size: SceneTokenSize;
  /** `false` — токен виден только в панели мастера. */
  visible: boolean;
  /** HP уходит на экран только при `true`; у врагов по умолчанию скрыто. */
  showHp: boolean;
  /** 0.05…1, по умолчанию 1. */
  opacity?: number;
  /**
   * Ручные виталии для «несвязанного» токена (без листа): текущее/максимум.
   * На ТВ идут той же полосой, что и виталии листа, но только при `showHp`.
   */
  manualVitals?: SceneTokenManualVitals;
}

/** Ручные виталии токена без листа: целые, current ≤ max. */
export interface SceneTokenManualVitals {
  current: number;
  max: number;
}

/** Строка инициативы сцены: токен и его бросок. */
export interface SceneInitiativeEntry {
  tokenId: string;
  value: number;
}

/**
 * Инициатива принадлежит сцене: у каждой локации свой трекер, и его можно
 * выключить, не стирая значения (мастер вернёт бой позже). `turnTokenId` —
 * текущий ход, `round` — номер раунда.
 */
export interface SceneInitiative {
  enabled: boolean;
  round: number;
  turnTokenId: string | null;
  entries: SceneInitiativeEntry[];
}

/** Текущая схема сцены; другие версии рантайм не принимает. */
export const SCENE_SCHEMA_VERSION = 3;

/**
 * Следующая схема (LOCATIONS): сцена получает родителя в главе или локации
 * вместо свободной строки `folder`. Рантайм переключается на неё вместе с
 * миграцией; до этого типа/валидатор живут рядом с v3.
 */
export const SCENE_SCHEMA_VERSION_V4 = 4;

export interface SceneRecord {
  v: 3;
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
  /**
   * Показывать ли сцену игрокам во вкладке «Сцены». По умолчанию `false`:
   * игрок видит только то, что мастер разрешил явно.
   */
  visibleToPlayers: boolean;
  /** Папка/тема для группировки в списке мастера; отсутствует — без папки. */
  folder?: string;
  /** Трекер инициативы этой сцены; отсутствует, если бой не заводили. */
  initiative?: SceneInitiative;
  rev: number;
  createdAt: string;
  updatedAt: string;
}

/** Сцена v4: родитель — глава (одиночная) или локация; `folder` удалён. */
export interface SceneRecordV4 extends Omit<SceneRecord, 'v' | 'folder'> {
  v: 4;
  /** Одиночная сцена в главе; с `locationId` несовместим. */
  chapterId?: string;
  /** Сцена внутри локации; глава наследуется через локацию. */
  locationId?: string;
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
  /** Сцена разрешена игрокам во вкладке «Сцены». */
  visibleToPlayers: boolean;
  /** Папка в списке мастера. */
  folder?: string;
}

/**
 * Что видит игрок в списке сцен. Это витрина вкладки «Сцены», а не список
 * мастера: счётчики считаются только по видимым объектам (скрытые токены
 * игрок не видит и не должен угадывать их число), а служебных полей вроде
 * uid здесь нет.
 */
export interface PlayerSceneSummaryView {
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  createdAt: string;
  updatedAt: string;
  primitiveCount: number;
  /** Только видимые игрокам токены: скрытые сервер не считает. */
  tokenCount: number;
  /** Папка/тема для группировки в витрине; отсутствует — без папки. */
  folder?: string;
}

/**
 * Ответ `/scenes/visible`: активная сцена экрана отдаётся отдельно от списка
 * и только если она открыта игрокам — иначе её `id` подтверждал бы скрытую
 * сцену.
 */
export interface PlayerSceneList {
  scenes: PlayerSceneSummaryView[];
  activeSceneId: string | null;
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
  visibleToPlayers?: boolean;
  folder?: string | null;
  initiative?: SceneInitiative;
}
