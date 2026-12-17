import type { ScenePoint, ScenePrimitive } from './model';
import { flattenContour, toCurveContours } from './ops/curve';

/**
 * ─── LANDMARK: DIORAMA CURVES ─────────────────────────────────────────────
 * Сэмплирование кривых v7 (`arc` и `path`) для диорамы. Изометрия линейна,
 * а экструзия стен строит призмы по рёбрам контура, поэтому кривую надо
 * уплотнить в ломаную: `L` — напрямую, `C` — адаптивно по плоскостности,
 * `A` — по углу с контролем стрелки (`flattenContour` ядра). Допуск здесь
 * грубее, чем у hit-test/булевых операций: стрелка 0.01 клетки незаметна на
 * стене высотой в клетку и не плодит тысячи призм.
 *
 * Старые фигуры (rect/ellipse/polygon/polyline) сюда не попадают: у них в
 * диораме свои проверенные обходы, включая `ELLIPSE_STEPS = 48`. Хелпер
 * отдаёт мировые контуры, проекцию и экструзию делает `diorama.ts`.
 */

/** Стрелка хорды при уплотнении кривых диорамы, клетки. */
export const DIORAMA_CURVE_TOLERANCE = 0.01;

export interface DioramaWorldContour {
  points: ScenePoint[];
  /** Замкнутый контур замыкается ребром из последней точки в первую. */
  closed: boolean;
}

/**
 * Мировые контуры `arc`/`path` для диорамы: по контуру на каждый замкнутый
 * или открытый контур, замкнутое кольцо — без дубля первой точки. Для
 * старых фигур возвращает `null`: их обходы живут в `diorama.ts`.
 */
export function dioramaCurveContours(
  primitive: ScenePrimitive,
): DioramaWorldContour[] | null {
  if (primitive.kind !== 'arc' && primitive.kind !== 'path') return null;
  return toCurveContours(primitive)
    .filter((contour) => contour.segments.length > 0)
    .map((contour) => ({
      points: flattenContour(contour, DIORAMA_CURVE_TOLERANCE),
      closed: contour.closed,
    }));
}
