import { countPrimitivePoints } from '../../limits';
import type { SceneShapePrimitive } from '../../model';
import type { CurveComponent } from '../curve';
import {
  mapComponent,
  prepareComponent,
  type PreparedComponent,
  type PrimitiveStyle,
} from './mapping-geometry';
import {
  CSG_EPS,
  type CsgFailure,
  type CsgFailureReason,
  type CsgMapOptions,
  type CsgMapResult,
  type CsgStyle,
} from './types';

/**
 * ─── LANDMARK: CSG MAPPING ────────────────────────────────────────────────
 * Строгий маппинг компонент результата CSG (внешняя петля + дырки) в
 * примитивы v7. Никакого прореживания и снапа: вершины и дуги переносятся
 * как есть, а округляются только те, что уже лежат на сетке 0.5 в пределах
 * `CSG_EPS.halfGrid` (иначе говоря, шум плавающей точки поверх точной
 * геометрии). Всё, что не выражается строгим примитивом, честно уходит в
 * `path`, а не в «примерно такой же» polygon/ellipse.
 *
 * Правила по компоненту (геометрия — в `mapping-geometry.ts`):
 * - все петли из L и вершины на 0.5 (суммарно ≤64 точек) → `polygon` с
 *   `holes`; иначе этот же контур идёт в `path` из L (лимиты 32/256);
 * - одна петля без дырок, ровно полный осевой эллипс → `ellipse`, если его
 *   рамка `cx±rx`, `cy±ry` на 0.5 и rx/ry ≥ 0.5; off-grid или повёрнутый
 *   полный эллипс → `path` с A (его не снапим);
 * - одна петля без дырок из одной дуги и хорды, дуга осевая, sweep < 2π и
 *   полный эллипс в сетке → `arc` (дуга допускает off-grid, углы точные);
 * - всё остальное → `path`: контуры L/A/C, `fillRule: 'evenodd'`, замкнутые,
 *   по одному примитиву на компонент.
 *
 * Здесь — оркестрация: компоненты сортируются по площади (убывание; при
 * равенстве — bbox и начало первой петли) как z-order результата, только
 * крупнейшая часть получает `label`, стиль (роль, прозрачность, пунктир,
 * группа) переносится на все части, `width` не задаётся (результат — новая
 * фигура без унаследованной обводки). Лимиты сцены
 * (`maxPrimitives`, `maxPoints`) проверяются по факту; при любом отказе
 * возвращается причина (`limit`/`degenerate`/`numeric`) и ни одного
 * частичного примитива.
 */

function failure(reason: CsgFailureReason, message: string): CsgFailure {
  return { ok: false, reason, message };
}

/**
 * Z-order: крупнейшая часть первой. Близкие по площади (в пределах
 * `CSG_EPS.area`) считаются равными — тогда порядок задают bbox и начало
 * петли, чтобы результат не зависел от шума вычисления площади.
 */
function compareComponents(
  left: PreparedComponent,
  right: PreparedComponent,
): number {
  const areaDiff = right.area - left.area;
  if (Math.abs(areaDiff) > CSG_EPS.area) return areaDiff;
  return (
    left.bounds.minX - right.bounds.minX ||
    left.bounds.minY - right.bounds.minY ||
    left.bounds.maxX - right.bounds.maxX ||
    left.bounds.maxY - right.bounds.maxY ||
    left.first.x - right.first.x ||
    left.first.y - right.first.y ||
    left.index - right.index
  );
}

/**
 * Поля стиля результата: роль/прозрачность/пунктир/группа — с верхнего
 * операнда на все части, `label` — только у крупнейшей (её передаёт
 * вызывающий). Единственный источник полей стиля результата: маппинг
 * переносит роль/прозрачность/пунктир/группу с верхнего операнда.
 * `width` не задаётся: результат Boolean — новая фигура без унаследованной
 * обводки (так было и с `path`; в v11 `width` у rect/ellipse/polygon/
 * замкнутой arc хранится, но CSG его по-прежнему не переносит — это
 * зафиксировано тестами CSG и вне рамок R-11).
 */
export function csgStyleFields(
  style: CsgStyle,
  label?: string,
): PrimitiveStyle {
  return {
    role: style.role,
    opacity: style.opacity,
    ...(label === undefined ? {} : { label }),
    ...(style.dash === undefined ? {} : { dash: style.dash }),
    ...(style.dashSpacing === undefined
      ? {}
      : { dashSpacing: style.dashSpacing }),
    ...(style.groupId === undefined ? {} : { groupId: style.groupId }),
    ...(style.wallMode === undefined ? {} : { wallMode: style.wallMode }),
  };
}

/**
 * Маппинг компонент CSG в примитивы v7. Чистая функция: геометрия
 * детерминирована, случайны только новые id. Возвращает либо все примитивы
 * (z-order: крупнейшая часть первой), либо отказ с причиной; частичного
 * результата не бывает.
 */
export function mapCsgComponents(
  components: CurveComponent[],
  options: CsgMapOptions,
): CsgMapResult {
  const prepared: PreparedComponent[] = [];
  for (let index = 0; index < components.length; index += 1) {
    const result = prepareComponent(components[index], index);
    if (!result.ok) return result;
    prepared.push(result.value);
  }
  if (prepared.length === 0) return { ok: true, primitives: [] };

  prepared.sort(compareComponents);
  if (prepared.length > options.maxPrimitives) {
    return failure(
      'limit',
      `примитивов ${prepared.length} больше доступных ${options.maxPrimitives}`,
    );
  }

  const primitives: SceneShapePrimitive[] = [];
  let points = 0;
  for (let index = 0; index < prepared.length; index += 1) {
    const style = csgStyleFields(
      options.style,
      index === 0 ? options.style.label : undefined,
    );
    const mapped = mapComponent(prepared[index], style, options.grid);
    if (!mapped.ok) return mapped;
    points += countPrimitivePoints(mapped.primitive);
    if (points > options.maxPoints) {
      return failure(
        'limit',
        `точек ${points} больше доступных ${options.maxPoints}`,
      );
    }
    primitives.push(mapped.primitive);
  }
  return { ok: true, primitives };
}
