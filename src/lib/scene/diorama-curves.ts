import type { ScenePoint, ScenePrimitive } from './model';
import {
  flattenContour,
  toCurveContours,
  type CurveContour,
} from './ops/curve';
import { activeSceneMatrix, toWorldContours } from './world-geometry';

/**
 * ─── LANDMARK: DIORAMA CURVES ─────────────────────────────────────────────
 * Сэмплирование кривых (`arc` и `path`) и мировых контуров для диорамы.
 * Изометрия линейна, а экструзия стен строит призмы по рёбрам контура,
 * поэтому кривую надо уплотнить в ломаную: `L` — напрямую, `C` — адаптивно
 * по плоскостности, `A` — по углу с контролем стрелки (`flattenContour`
 * ядра). Допуск здесь грубее, чем у hit-test/булевых операций: стрелка
 * 0.01 клетки незаметна на стене высотой в клетку и не плодит тысячи призм.
 *
 * При матрице контур берётся из мирового слоя (`toWorldContours`) и
 * уплотняется уже в мировых координатах: стрелка не растёт вместе с
 * масштабом фигуры, а дуга под skew остаётся дугой образа. Без матрицы
 * сэмплы прежние (локальные), чтобы identity-эталоны не менялись.
 *
 * Старые фигуры (rect/ellipse/polygon/polyline) сюда не попадают: у них в
 * диораме свои проверенные обходы, включая `ELLIPSE_STEPS = 48`; мировые
 * контуры для них отдаёт `dioramaWorldContours`. Хелпер отдаёт мировые
 * контуры, проекцию и экструзию делает `diorama-world.ts`.
 */

/** Стрелка хорды при уплотнении кривых диорамы, клетки. */
export const DIORAMA_CURVE_TOLERANCE = 0.01;

export interface DioramaWorldContour {
  points: ScenePoint[];
  /** Замкнутый контур замыкается ребром из последней точки в первую. */
  closed: boolean;
}

function sampleContours(
  contours: readonly CurveContour[],
): DioramaWorldContour[] {
  return contours
    .filter((contour) => contour.segments.length > 0)
    .map((contour) => ({
      points: flattenContour(contour, DIORAMA_CURVE_TOLERANCE),
      closed: contour.closed,
    }));
}

/** Мировые контуры фигуры с матрицей; `null` — матрицы нет (identity-путь). */
export function dioramaWorldContours(
  primitive: ScenePrimitive,
): DioramaWorldContour[] | null {
  if (primitive.kind === 'label') return null;
  if (!activeSceneMatrix(primitive)) return null;
  return sampleContours(toWorldContours(primitive));
}

/**
 * Мировые контуры `arc`/`path` для диорамы: по контуру на каждый замкнутый
 * или открытый контур, замкнутое кольцо — без дубля первой точки. Для
 * старых фигур возвращает `null`: их обходы живут в `diorama-world.ts`.
 */
export function dioramaCurveContours(
  primitive: ScenePrimitive,
): DioramaWorldContour[] | null {
  if (primitive.kind !== 'arc' && primitive.kind !== 'path') return null;
  if (activeSceneMatrix(primitive)) {
    return sampleContours(toWorldContours(primitive));
  }
  return sampleContours(toCurveContours(primitive));
}
