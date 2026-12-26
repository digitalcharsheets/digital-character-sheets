/**
 * Модель векторной сцены (схема v11) — без fs и Next: её читают и серверный
 * слой, и клиентские компоненты экрана/редактора. Отдельный файл нужен,
 * чтобы `types.ts` (публичные типы API) мог ссылаться на сцену, не втягивая
 * `scenes.ts` с файловыми операциями в клиентский бандл.
 *
 * Схема отделяет **геометрию** (`kind`) от **роли поверхности** (`role`):
 * прямоугольник, эллипс, полигон, линия и кривая — это способ рисовать, а
 * пол/стена/дверь/вода/опасность/декор — стиль. Так «Объединить/Вычесть»
 * могут менять геометрию, не теряя смысл поверхности, а новый инструмент не
 * требует новой роли. Рантайм читает и пишет только текущую схему; файлы
 * других версий конвертирует скрипт обновления данных до запуска сервера.
 *
 * В v8 у фигур и меток появилось необязательное поле `matrix` — аффинное
 * отображение локальной геометрии в мировые координаты (см. `transform.ts`).
 * Сама локальная геометрия остаётся в локальных полях и правилах: матрица
 * двигает/вращает/масштабирует/наклоняет образ, не переписывая `kind` и
 * координаты. Токены, порталы и запись сцены матрицы не имеют: они не
 * трансформируются вместе с геометрией.
 *
 * В v9 у сцены появилось поле `texture` — художественная фактура
 * поверхностей (`off` — вид без фактур). Это свойство сцены, а не
 * локации или отдельной фигуры: выбор хранится в записи и доезжает до
 * рендера через `SceneRenderModel`.
 *
 * В v10 необязательный `groupId` появился и у токенов: токены можно собрать
 * в плоскую группу, которая двигается одним жестом. Отдельного списка групп
 * нет — членство задаёт само поле; группы однородны (примитивы или токены,
 * не смесь) и плоские, а `token.groupId` не уходит на ТВ/игрока.
 *
 * В v11 необязательная толщина `width` (0.1…2 клетки, шаг редактирования
 * 0.05) допустима у всех фигур, включая `rect`, `ellipse`, `polygon` и
 * замкнутую `arc`. У заливок без обводки (не `wall`/`door` и без `dash`)
 * толщина хранится, но на картинку не влияет; у стен и дверей она задаёт
 * обводку flat и экструзию диорамы, а матрица её не масштабирует.
 */

/** Единицы «клетки»: подпись сетки, не геометрия. */
export type SceneGridUnit = 'ft' | 'm';

/** Фон сцены: тема меняет слои вокруг карты, но не сами примитивы. */
export type SceneBackground = 'stone-dark' | 'paper' | 'none';

/**
 * Фактура поверхностей сцены: `off` — текущий вид без фактур, `soft` —
 * сдержанный паттерн, `strong` — выраженный. Значение — свойство сцены,
 * а не отдельной фигуры; рендер сам решает, какие роли и грани текстурировать.
 */
export type SceneTexture = 'off' | 'soft' | 'strong';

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

/**
 * Аффинная матрица 2×3 в порядке SVG `matrix(a b c d e f)`:
 * `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. Переводит локальную геометрию
 * примитива в мировые координаты сцены; отсутствие поля — identity.
 * Допустимые значения и округление проверяет строгий разбор
 * (`validation/matrix.ts`), арифметика живёт в `transform.ts`.
 */
export type SceneMatrix = [number, number, number, number, number, number];

/** Смысл поверхности: задаёт палитру и способ обводки. */
export type ScenePrimitiveRole =
  'floor' | 'wall' | 'door' | 'water' | 'hazard' | 'decor';

/**
 * Режим замкнутой стены: `line` — контур (кольцо, рамка), `area` —
 * заполненная площадь (толстая стена, колонна). Поле допустимо только у
 * замкнутой фигуры с ролью `wall`; у открытой стены оно не хранится.
 */
export type SceneWallMode = 'line' | 'area';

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
  /**
   * Толщина обводки/стены в клетках: 0.1…2, по умолчанию 0.24 (у двери без
   * явного `width` — 0.2). В v11 допустима у всех фигур: `rect`, `ellipse`,
   * `polygon` и замкнутая `arc` тоже её хранят. У замкнутых заливок без
   * обводки (роль не `wall`/`door` и нет пунктира) поле хранится, но на
   * картинку не влияет; матрица v8 толщину не масштабирует.
   */
  width?: number;
  /**
   * Режим замкнутой стены (v12). У открытой стены и не-стены поле
   * отсутствует; у замкнутой стены без поля применяется дефолт `area`.
   */
  wallMode?: SceneWallMode;
  /**
   * Группа примитивов: `grp_` + 10 Crockford base32. Группа плоская (без
   * вложенности) и не хранит состав отдельно — членство задаёт это поле у
   * каждого участника. Группа однородна: один `groupId` не встречается
   * одновременно у примитивов и у токенов.
   */
  groupId?: string;
  /**
   * Аффинное отображение локальной геометрии в мир (v8). Нет поля — identity;
   * явная identity при нормализации опускается. Набор полей локальной
   * геометрии (`kind`, `x/y/w/h`, `contours` и т. д.) матрица не меняет.
   */
  matrix?: SceneMatrix;
}

/**
 * Параметрическая эллиптическая дуга. Углы — в градусах: 0° = +X,
 * положительное направление — по часовой стрелке в экранных координатах
 * (y вниз). `0 <= start < 360`, `start < end < start + 360`: полный оборот
 * 360° не храним — полный круг это `ellipse`.
 *
 * `closed: false` — открытая дуга/стена; `closed: true` — область «дуга +
 * прямая хорда». С v11 `width` (0.1…2, по умолчанию 0.24) допустим у обеих:
 * у открытой он задаёт обводку, у замкнутой — обводку стены/двери или
 * пунктирного контура (у заливки без обводки не виден). Геометрия точная
 * (off-grid); полный эллипс дуги обязан лежать в сетке.
 */
export interface SceneArcPrimitive extends SceneShapeBase {
  kind: 'arc';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  start: number;
  end: number;
  closed: boolean;
}

/** Сегмент `L` контура `path`: прямая из предыдущей точки в `(x, y)`. */
export interface ScenePathLineSegment {
  type: 'L';
  x: number;
  y: number;
}

/** Сегмент `C` контура `path`: кубическая Безье (контрольные точки + конец). */
export interface ScenePathCubicSegment {
  type: 'C';
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  x: number;
  y: number;
}

/**
 * Сегмент `A` контура `path`: эллиптическая дуга как в SVG. `rotation` —
 * угол осей эллипса в градусах (не поворот примитива); `largeArc`/`sweep` —
 * булевы флаги SVG.
 */
export interface ScenePathArcSegment {
  type: 'A';
  rx: number;
  ry: number;
  rotation: number;
  largeArc: boolean;
  sweep: boolean;
  x: number;
  y: number;
}

export type ScenePathSegment =
  ScenePathLineSegment | ScenePathCubicSegment | ScenePathArcSegment;

/**
 * Контур `path`: начало и цепочка сегментов. Замкнутый контур замыкается
 * прямой в `start`, если последний сегмент не пришёл туда сам.
 */
export interface ScenePathContour {
  closed: boolean;
  start: ScenePoint;
  segments: ScenePathSegment[];
}

/**
 * Путь v7: один или несколько контуров из сегментов L/C/A. Заливка —
 * `evenodd` по всем замкнутым контурам (они же дырки/части); открытые
 * контуры обводятся. `wall`/`door` рисуются только обводкой. Геометрия
 * точная (off-grid), конечные точки — в сетке, `C`-контрольные с запасом,
 * полный эллипс каждого `A` — в сетке.
 */
export interface ScenePathPrimitive extends SceneShapeBase {
  kind: 'path';
  fillRule: 'evenodd';
  contours: ScenePathContour[];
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
    | { kind: 'polyline'; points: ScenePoint[] }
    | SceneArcPrimitive
    | ScenePathPrimitive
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
  /** Метка может входить в группу примитивов (однородную с токенами). */
  groupId?: string;
  /**
   * Аффинное отображение якоря метки в мир (v8): позиция — образ `(x, y)`,
   * поворот и масштаб берутся из линейной части; наклон глифов не
   * переносится. Нет поля — identity.
   */
  matrix?: SceneMatrix;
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
   * Группа токенов: `grp_` + 10 Crockford base32. Группа плоская: один
   * `groupId` не встречается у примитивов и не содержит подгрупп; HP,
   * инициатива, видимость и стопка остаются per-token. На ТВ/игрока поле не
   * уходит.
   */
  groupId?: string;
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
 * Инициатива принадлежит сцене: у каждой сцены свой трекер, и его можно
 * выключить, не стирая значения (мастер вернёт бой позже). `turnTokenId` —
 * текущий ход, `round` — номер раунда.
 */
export interface SceneInitiative {
  enabled: boolean;
  round: number;
  turnTokenId: string | null;
  entries: SceneInitiativeEntry[];
}

/**
 * Портал/переход между сценами одной локации (появился в v5). Отдельный
 * объект, не поверхность: рисуется только мастеру (редактор и GM-RUN), в
 * display-payload и player allowlist не попадает. `targetSceneId` —
 * сцена **той же** локации, не сама сцена; существование цели и совпадение
 * локации проверяет сервис раскладки (сцена не знает о соседях и `party.json`).
 *
 * `x`/`y` — точка в клетках с шагом 0.5 в пределах сетки сцены; `label` —
 * необязательная подпись 1…80 символов после trim. Направление/поворот не
 * храним: переход всегда ручной, из GM-RUN.
 */
export interface ScenePortal {
  /** `po_` + 10 Crockford base32; уникален в пределах сцены. */
  id: string;
  /** Сцена-цель той же локации; `sc_…`, не равна id самой сцены. */
  targetSceneId: string;
  x: number;
  y: number;
  label?: string;
}

/** Текущая схема сцены; другие версии рантайм не принимает. */
export const SCENE_SCHEMA_VERSION = 12;

export interface SceneRecord {
  v: 12;
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  /** Фактура поверхностей; `off` — вид без фактур. */
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
  /**
   * Показывать ли сцену игрокам во вкладке «Сцены». По умолчанию `false`:
   * игрок видит только то, что мастер разрешил явно.
   */
  visibleToPlayers: boolean;
  /** Одиночная сцена в главе; с `locationId` несовместим (XOR). */
  chapterId?: string;
  /** Сцена внутри локации; глава наследуется через локацию. */
  locationId?: string;
  /**
   * Переходы в сцены той же локации; только у сцены с `locationId`.
   * Отсутствует, если порталов нет: пустой массив не хранится.
   */
  portals?: ScenePortal[];
  /** Трекер инициативы этой сцены; отсутствует, если бой не заводили. */
  initiative?: SceneInitiative;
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
  texture: SceneTexture;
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
  /** Глава одиночной сцены; у сцены в локации отсутствует. */
  chapterId?: string;
  /** Локация сцены; у одиночной сцены отсутствует. */
  locationId?: string;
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
  texture: SceneTexture;
  createdAt: string;
  updatedAt: string;
  primitiveCount: number;
}

/** Локация в списке игрока: только сводка, без сцен и токенов. */
/** Общая сетка локации: размеры сцен у локации не хранятся (только шаг и единица). */
export interface PlayerLocationGrid {
  unit: SceneGridUnit;
  size: number;
}

export interface PlayerLocationSummaryView {
  id: string;
  name: string;
  cols: number;
  rows: number;
  grid: PlayerLocationGrid;
  background: SceneBackground;
  sceneCount: number;
}

/** Сцена в композитной карте локации игрока: без токенов/порталов/инициативы. */
export interface PlayerLocationSceneView {
  id: string;
  name: string;
  x: number;
  y: number;
  grid: SceneGrid;
  background: SceneBackground;
  texture: SceneTexture;
  primitives: ScenePrimitive[];
}

/**
 * Композитная карта локации для игрока: все её сцены (включая скрытые
 * поодиночке), но без токенов, порталов и служебных полей. Позиции сцен —
 * в клетках холста локации.
 */
export interface PlayerLocationView {
  id: string;
  name: string;
  cols: number;
  rows: number;
  grid: PlayerLocationGrid;
  background: SceneBackground;
  scenes: PlayerLocationSceneView[];
}

/**
 * Ответ `/scenes/visible`: активная сцена экрана отдаётся отдельно от списка
 * и только если она открыта игрокам — иначе её `id` подтверждал бы скрытую
 * сцену. `locations` — открытые игрокам локации (party v5); сцены в них
 * показываются композитной картой без токенов.
 */
export interface PlayerSceneList {
  scenes: PlayerSceneSummaryView[];
  locations: PlayerLocationSummaryView[];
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
  texture?: SceneTexture;
  primitives?: ScenePrimitive[];
  tokens?: SceneToken[];
  /** Заменяет список переходов целиком; пустой массив очищает порталы. */
  portals?: ScenePortal[];
  visibleToPlayers?: boolean;
  initiative?: SceneInitiative;
}
