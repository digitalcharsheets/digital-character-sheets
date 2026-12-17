import type { ScenePrimitiveRole, SceneShapePrimitive } from './model';
import { SCENE_CELL_PX, SCENE_PALETTE } from './palette';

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
 * Замкнутая кривая (`path`, `closed: true`) красится как полигон: заливка
 * ролью и обводка по правилам роли; открытая — как полилиния: только
 * обводка толщиной `width` (по умолчанию 0.24).
 *
 * Экструдированные `wall`-полилинии и открытые `wall`-кривые диорамы
 * рисуются отдельными гранями и остаются сплошными: выразить пунктир на
 * экструзии нечем (известный предел).
 */

const CELL = SCENE_CELL_PX;
/** Толщина обводки по умолчанию в клетках: дверь тоньше остальных. */
const DEFAULT_STROKE_CELLS = 0.24;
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
 * Готовый стиль фигуры: цвета и толщина в пикселях viewBox, пунктир — строка
 * для `stroke-dasharray`. Рендереры только раскладывают его по атрибутам.
 */
export function surfaceStyle(primitive: SceneShapePrimitive): SurfaceStyle {
  const { role } = primitive;
  // Открытая линия: полилиния или незамкнутая кривая. Замкнутая кривая —
  // заливка, как полигон.
  const isLine =
    primitive.kind === 'polyline' ||
    (primitive.kind === 'path' && !primitive.closed);
  // Стена и дверь — контурные роли: заливки нет, обводка нужна всегда.
  const strokeOnly = role === 'wall' || role === 'door';
  const roleDashed = ROLE_DASHED.has(role);
  const customDash = primitive.dash === true;
  const dashed = roleDashed || customDash;
  const fill = isLine || strokeOnly ? 'none' : FILL_BY_ROLE[role];
  // Сплошная заливка без обводки: ни контур, ни пунктир не нужны.
  if (!isLine && !strokeOnly && !dashed) return { fill };

  const lineWidth =
    primitive.kind === 'polyline' || primitive.kind === 'path'
      ? primitive.width
      : undefined;
  const strokeWidth = round(
    CELL *
      (isLine
        ? (lineWidth ??
          (role === 'door' ? DOOR_STROKE_CELLS : DEFAULT_STROKE_CELLS))
        : role === 'door'
          ? DOOR_STROKE_CELLS
          : DEFAULT_STROKE_CELLS),
  );
  const dashArray = customDash
    ? (() => {
        const segment = round(
          strokeWidth * (primitive.dashSpacing ?? DEFAULT_DASH_SPACING),
        );
        return `${segment} ${segment}`;
      })()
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
