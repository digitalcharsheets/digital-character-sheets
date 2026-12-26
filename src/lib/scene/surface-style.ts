import type {
  SceneArcPrimitive,
  ScenePathPrimitive,
  ScenePrimitiveRole,
  SceneShapePrimitive,
} from './model';
import { SCENE_CELL_PX, SCENE_PALETTE } from './palette';
import { resolveWallMode } from './wall-mode';

/**
 * ─── LANDMARK: SURFACE STYLE ──────────────────────────────────────────────
 * Единые правила отрисовки поверхностей для плоской карты и диорамы:
 * геометрия (`kind`) отдельно, смысл (`role`) задаёт заливку, обводку и
 * пунктир. Раньше flat и диорама держали две копии правил, и `polyline` с
 * `door`/`hazard` расходилась между ними. Решение одно:
 *
 *  - `door` и `hazard` пунктирны всегда, в том числе `polyline`;
 *  - `wall` сплошной, но пользовательский `dash`/`dashSpacing` уважается;
 *  - `decor` с пунктиром (и `decor`-полилиния) обводится цветом `decor`, а
 *    не пола;
 *  - `dashSpacing` действует только при `dash: true`, иначе у роли свой шаг.
 *
 * Кривые v7 (`arc` и `path`): замкнутые контуры заливаются ролью (кроме
 * `wall`/`door`, которые всегда только обводятся); открытые контуры — линии
 * с обводкой. У `path` контуры бывают смешанными: замкнутые дают
 * заливку/дырки, открытые — линии, поэтому для них есть `pathSurfaceLayers`
 * (замкнутый и открытый слой отдельно), а `surfaceStyle` возвращает сводный
 * стиль.
 *
 * С v11 `width` (0.1…2, по умолчанию 0.24) есть у всех фигур: rect, ellipse,
 * polygon, polyline, arc (открытая и замкнутая), path. Он задаёт толщину
 * обводки flat и призмы стены в диораме; у замкнутой заливки без обводки
 * (роль не `wall`/`door` и нет пунктира) обводки нет, поэтому `width` там
 * хранится, но на картинку не влияет. У двери без явного `width` обводка
 * тоньше — 0.2 клетки, как и раньше. Правило «видна ли толщина» — это
 * `surfaceStyle(primitive).strokeWidth !== undefined`; инспектор использует
 * его же, чтобы не показывать поле там, где оно ничего не меняет.
 *
 * Толщина стены одна для flat и диорамы (`wallWidthCells`): `width` 0.1…2,
 * по умолчанию 0.24; матрица v8 толщину не масштабирует. В диораме та же
 * толщина задаёт призму, а пользовательский `dash` рисуется пунктиром
 * видимых кромок с шагом `wallDashArray` — тот же ритм, что у плоской стены.
 */

const CELL = SCENE_CELL_PX;
/** Толщина стены и обводки по умолчанию в клетках. */
export const DEFAULT_STROKE_CELLS = 0.24;
/** Дверь без явного `width` тоньше остальных ролей. */
const DOOR_STROKE_CELLS = 0.2;
/** Шаг пунктира по роли: штрих и пробел в пикселях viewBox. */
const ROLE_DASH_STROKE = 0.18;
const ROLE_DASH_GAP = 0.14;
/** Значение `dashSpacing` по умолчанию — в толщинах линии. */
const DEFAULT_DASH_SPACING = 2;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

const FILL_BY_ROLE: Record<ScenePrimitiveRole, string> = {
  floor: SCENE_PALETTE.floor,
  wall: 'none',
  door: 'none',
  water: SCENE_PALETTE.water,
  hazard: SCENE_PALETTE.hazard,
  decor: SCENE_PALETTE.decor,
};

const STROKE_BY_ROLE: Record<ScenePrimitiveRole, string> = {
  floor: SCENE_PALETTE.floor,
  wall: SCENE_PALETTE.wallEdge,
  door: SCENE_PALETTE.doorEdge,
  water: SCENE_PALETTE.water,
  hazard: SCENE_PALETTE.hazardEdge,
  decor: SCENE_PALETTE.decor,
};

/** Роли, которые пунктирны по смыслу поверхности, а не по флагу `dash`. */
const ROLE_DASHED: ReadonlySet<ScenePrimitiveRole> = new Set([
  'door',
  'hazard',
]);

export interface SurfaceStyle {
  /** Заливка; `'none'` у линий и контурных ролей. */
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  dashArray?: string;
}

/**
 * Слои v7-`path` для рендера: у смешанного не-wall/door пути замкнутые и
 * открытые контуры рисуются отдельно (иначе SVG залил бы открытые линии
 * мнимой хордой). `whole` — один стиль на весь путь: wall/door или путь,
 * у которого контуры только одного вида.
 */
export interface PathSurfaceLayers {
  whole: SurfaceStyle | null;
  closed: SurfaceStyle | null;
  open: SurfaceStyle | null;
}

function isStrokeOnlyRole(role: ScenePrimitiveRole): boolean {
  return role === 'wall' || role === 'door';
}

/**
 * Толщина стены в клетках: `width` (0.1…2) любой фигуры v11 (rect, ellipse,
 * polygon, polyline, открытая/замкнутая arc, path), иначе 0.24. Один расчёт
 * для плоской обводки и экструзии диорамы; `width` не масштабируется
 * матрицей. Дверь без явного `width` получает 0.2 в `surfaceStyle` — это
 * правило роли, а не стены.
 */
export function wallWidthCells(primitive: SceneShapePrimitive): number {
  return primitive.width ?? DEFAULT_STROKE_CELLS;
}

/**
 * Пользовательский пунктир (`dash: true`): штрих и пробел равны
 * `dashSpacing` толщин линии. Одна формула для плоской обводки и пунктирных
 * кромок стены в диораме, поэтому ритм flat и диорамы совпадает; вне `dash`
 * `dashSpacing` не участвует.
 */
export function wallDashArray(
  strokeWidth: number,
  dashSpacing: number | undefined,
): string {
  const segment = round(strokeWidth * (dashSpacing ?? DEFAULT_DASH_SPACING));
  return `${segment} ${segment}`;
}

/** Толщина обводки в пикселях viewBox: `width` или 0.24 клетки. */
function curveStrokeWidth(primitive: { width?: number }): number {
  return round(CELL * (primitive.width ?? DEFAULT_STROKE_CELLS));
}

/** Пунктир по роли и флагу `dash`: шаг считается от толщины обводки. */
function dashArrayFor(
  primitive: { role: ScenePrimitiveRole; dash?: boolean; dashSpacing?: number },
  strokeWidth: number,
): string | undefined {
  if (primitive.dash === true) {
    return wallDashArray(strokeWidth, primitive.dashSpacing);
  }
  if (ROLE_DASHED.has(primitive.role)) {
    return `${round(CELL * ROLE_DASH_STROKE)} ${round(CELL * ROLE_DASH_GAP)}`;
  }
  return undefined;
}

function withStroke(
  base: SurfaceStyle,
  stroke: string,
  strokeWidth: number,
  dashArray: string | undefined,
): SurfaceStyle {
  return {
    ...base,
    stroke,
    strokeWidth,
    ...(dashArray === undefined ? {} : { dashArray }),
  };
}

/** Стиль дуги: открытая — линия, замкнутая — заливка и/или обводка ролью. */
function arcStyle(primitive: SceneArcPrimitive): SurfaceStyle {
  const { role } = primitive;
  if (resolveWallMode(primitive) === 'area') {
    return areaWallStyle(primitive);
  }
  const strokeOnly = isStrokeOnlyRole(role);
  // С v11 `width` допустим и у замкнутой дуги: он влияет на обводку
  // wall/door или пунктирного контура; чистая заливка без dash его не видит.
  const strokeWidth = curveStrokeWidth(primitive);
  const dashArray = dashArrayFor(primitive, strokeWidth);
  if (!primitive.closed || strokeOnly) {
    return withStroke(
      { fill: 'none' },
      STROKE_BY_ROLE[role],
      strokeWidth,
      dashArray,
    );
  }
  // Замкнутая заливка: обводка только при пунктире (роль или флаг).
  if (dashArray === undefined) return { fill: FILL_BY_ROLE[role] };
  return withStroke(
    { fill: FILL_BY_ROLE[role] },
    STROKE_BY_ROLE[role],
    strokeWidth,
    dashArray,
  );
}

function areaWallStrokeWidth(): number {
  return round(CELL * DEFAULT_STROKE_CELLS);
}

/** Area-стена: заливка площадью и контур по границе; `width` скрыт. */
function areaWallStyle(primitive: SceneShapePrimitive): SurfaceStyle {
  const strokeWidth = areaWallStrokeWidth();
  return withStroke(
    { fill: SCENE_PALETTE.wall },
    STROKE_BY_ROLE.wall,
    strokeWidth,
    primitive.dash === true
      ? wallDashArray(strokeWidth, primitive.dashSpacing)
      : undefined,
  );
}

function pathClosedStyle(primitive: ScenePathPrimitive): SurfaceStyle {
  if (resolveWallMode(primitive) === 'area') {
    return areaWallStyle(primitive);
  }
  const { role } = primitive;
  const strokeWidth = curveStrokeWidth(primitive);
  const dashArray = dashArrayFor(primitive, strokeWidth);
  if (isStrokeOnlyRole(role)) {
    return withStroke(
      { fill: 'none' },
      STROKE_BY_ROLE[role],
      strokeWidth,
      dashArray,
    );
  }
  const base: SurfaceStyle = { fill: FILL_BY_ROLE[role] };
  if (dashArray === undefined) return base;
  return withStroke(base, STROKE_BY_ROLE[role], strokeWidth, dashArray);
}

function pathOpenStyle(primitive: ScenePathPrimitive): SurfaceStyle {
  const strokeWidth =
    resolveWallMode(primitive) === 'area'
      ? areaWallStrokeWidth()
      : curveStrokeWidth(primitive);
  return withStroke(
    { fill: 'none' },
    STROKE_BY_ROLE[primitive.role],
    strokeWidth,
    dashArrayFor(primitive, strokeWidth),
  );
}

/**
 * Слои v7-`path`: `wall`/`door` — один stroke-only слой на все контуры;
 * у остальных ролей замкнутые и открытые контуры разделяются, чтобы
 * заливка не задевала открытые линии.
 */
export function pathSurfaceLayers(
  primitive: ScenePathPrimitive,
): PathSurfaceLayers {
  const area = resolveWallMode(primitive) === 'area';
  if (isStrokeOnlyRole(primitive.role) && !area) {
    return { whole: pathClosedStyle(primitive), closed: null, open: null };
  }
  const hasClosed = primitive.contours.some((contour) => contour.closed);
  const hasOpen = primitive.contours.some((contour) => !contour.closed);
  if (hasClosed && hasOpen) {
    return {
      whole: null,
      closed: pathClosedStyle(primitive),
      open: pathOpenStyle(primitive),
    };
  }
  // Чисто замкнутый — заливка; чисто открытый и вырожденный пустой — линия.
  return {
    whole: hasClosed ? pathClosedStyle(primitive) : pathOpenStyle(primitive),
    closed: null,
    open: null,
  };
}

/**
 * Готовый стиль фигуры: цвета и толщина в пикселях viewBox, пунктир — строка
 * для `stroke-dasharray`. Рендереры только раскладывают его по атрибутам.
 * Для смешанного `path` это сводный стиль (заливка + обводка); чтобы
 * отрисовать слои раздельно, нужен `pathSurfaceLayers`.
 */
export function surfaceStyle(primitive: SceneShapePrimitive): SurfaceStyle {
  if (resolveWallMode(primitive) === 'area') return areaWallStyle(primitive);
  if (primitive.kind === 'arc') return arcStyle(primitive);
  if (primitive.kind === 'path') {
    const layers = pathSurfaceLayers(primitive);
    if (layers.whole) return layers.whole;
    const closed = layers.closed ?? { fill: 'none' };
    const open = layers.open ?? { fill: 'none' };
    return {
      fill: closed.fill,
      ...(open.stroke === undefined
        ? {}
        : { stroke: open.stroke, strokeWidth: open.strokeWidth }),
      ...(open.dashArray === undefined ? {} : { dashArray: open.dashArray }),
    };
  }
  const { role } = primitive;
  // Открытая линия старого вида: только полилиния. Замкнутые фигуры —
  // заливка, контурные роли (wall/door) — обводка.
  const isLine = primitive.kind === 'polyline';
  // Стена и дверь — контурные роли: заливки нет, обводка нужна всегда.
  const strokeOnly = isStrokeOnlyRole(role);
  const roleDashed = ROLE_DASHED.has(role);
  const customDash = primitive.dash === true;
  const dashed = roleDashed || customDash;
  const fill = isLine || strokeOnly ? 'none' : FILL_BY_ROLE[role];
  // Сплошная заливка без обводки: ни контур, ни пунктир не нужны.
  if (!isLine && !strokeOnly && !dashed) return { fill };

  // Толщину читает любая фигура v11 (`width`); без явного значения стена и
  // прочие роли получают 0.24, дверь — 0.2. У замкнутой заливки без обводки
  // сюда не доходим (ранний возврат выше), поэтому width там не виден.
  const defaultWidth =
    role === 'door'
      ? DOOR_STROKE_CELLS
      : role === 'wall'
        ? wallWidthCells(primitive)
        : DEFAULT_STROKE_CELLS;
  const strokeWidth = round(CELL * (primitive.width ?? defaultWidth));
  const dashArray = customDash
    ? wallDashArray(strokeWidth, primitive.dashSpacing)
    : roleDashed
      ? `${round(CELL * ROLE_DASH_STROKE)} ${round(CELL * ROLE_DASH_GAP)}`
      : undefined;

  return {
    fill,
    stroke: STROKE_BY_ROLE[role],
    strokeWidth,
    ...(dashArray === undefined ? {} : { dashArray }),
  };
}

/**
 * Цвет-образец роли для легенды ТВ: тот же, которым роль рисуется на карте.
 * Для контурных ролей это цвет обводки, для заливок — цвет заливки.
 */
export function surfaceSwatch(role: ScenePrimitiveRole): string {
  return STROKE_BY_ROLE[role];
}

/**
 * Запас content-bounds под половину обводки сверх safety pad авто-кадра
 * (0.15 клетки = 6 px). Дефолтная обводка 0.24 клетки даёт половину 4.8 px и
 * целиком укладывается в safety pad; расширяются только `width`-фигуры и
 * толстые пунктирные контуры. Суммарно кадр отступает от геометрии на
 * `max(safetyPad, половина обводки)`, поэтому толстая стена у края не режется.
 * Обводка не масштабируется матрицей v8, как и в рендере.
 */
export function strokeContentPad(
  primitive: SceneShapePrimitive,
  safetyPadPx = CELL * 0.15,
): number {
  const strokeWidth = surfaceStyle(primitive).strokeWidth;
  if (strokeWidth === undefined || !Number.isFinite(strokeWidth)) return 0;
  return Math.max(0, strokeWidth / 2 - safetyPadPx);
}
