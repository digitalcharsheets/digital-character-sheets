import type {
  SceneGrid,
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneShapePrimitive,
  SceneWallMode,
} from '../../model';
import type { CurveBounds, CurveComponent, CurveRegion } from '../curve';

/**
 * ─── LANDMARK: CSG TYPES ──────────────────────────────────────────────────
 * Общие типы точного CSG поверх ядра L/A/C (`ops/curve`). Модуль не знает о
 * сцене, партиях и UI: операнды приходят примитивами, наружу уходят
 * компоненты (петли + дырки) или причина отказа.
 *
 * Причины отказа — короткий машинный код: UI и rich-API маппят его в тосты
 * (`invalid_operands` — нечего объединять/вычитать; `degenerate` — касание
 * или самопересечение с неоднозначной классификацией; `numeric` — численный
 * сбой/обрыв; `limit` — результат не влезает в лимиты v7). Сцена при любом
 * отказе не меняется.
 */

export type CsgFailureReason =
  'invalid_operands' | 'degenerate' | 'numeric' | 'limit';

export interface CsgFailure {
  ok: false;
  reason: CsgFailureReason;
  message?: string;
}

/** Операция Boolean: `merge` — объединение, `subtract` — вычитание. */
export type CsgKind = 'merge' | 'subtract';

/** Нормализованный операнд: примитив, его evenodd-регион и габариты. */
export interface CsgOperand {
  /** Индекс в порядке геометрии: 0 — база (для difference — уменьшаемое). */
  index: number;
  primitive: ScenePrimitive;
  region: CurveRegion;
  bounds: CurveBounds;
}

/** Успешный результат: компоненты, площадь и нормализованные операнды. */
interface CsgSuccess {
  ok: true;
  /** Компоненты результата: внешняя петля + непосредственные дырки. */
  components: CurveComponent[];
  /** Суммарная площадь компонент (без знака), клетки². */
  area: number;
  operands: CsgOperand[];
}

export type CsgResult = CsgSuccess | CsgFailure;

/**
 * Допуски CSG сверх ядра: S0-допуски (`CURVE_EPS`) остаются единственным
 * местом для геометрии; здесь только специфичные для результата пороги.
 */
export const CSG_EPS = {
  /** Нулевая площадь компоненты результата, клетки². */
  area: 1e-9,
  /** Допуск «вершина на сетке 0.5» при маппинге в `polygon`/`ellipse`. */
  halfGrid: 1e-6,
  /**
   * Касание границ результата: угол между касательными (радианы). Петли
   * могут касаться в точке, когда узел слился в середину объединённого
   * ребра (дырка касается прямой стороны, две окружности касаются снаружи);
   * это корректная evenodd-область с «pinch», а не Т-стык. Настоящий Т-стык
   * под углом и перекрытие рёбер остаются `degenerate`.
   */
  tangent: 1e-4,
} as const;

/** Стиль результата: переносится с верхнего выбранного операнда. */
export interface CsgStyle {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  wallMode?: SceneWallMode;
}

/** Контекст маппинга: сетка и остаток лимитов сцены под результат. */
export interface CsgMapOptions {
  style: CsgStyle;
  grid: Pick<SceneGrid, 'cols' | 'rows'>;
  /** Сколько примитивов ещё можно добавить в сцену. */
  maxPrimitives: number;
  /** Сколько точек бюджета сцены ещё можно потратить (600 минус остальные). */
  maxPoints: number;
}

export type CsgMapResult =
  { ok: true; primitives: SceneShapePrimitive[] } | CsgFailure;
