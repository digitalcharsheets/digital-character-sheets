import type {
  SceneArcPrimitive,
  SceneGrid,
  SceneMatrix,
  ScenePoint,
} from '../model';
import { applyMatrix } from '../transform';
import { normalizeArcGeometry } from '../validation/curves';
import { SCENE_SNAP } from './grid';
import type { VertexHandle } from './vertex-edit';

/**
 * ─── LANDMARK: VERTEX EDIT ARC ────────────────────────────────────────────
 * Ручки и правка параметрической дуги `arc` для vertex editing: центр,
 * радиусы `rx`/`ry` по локальным осям и концы `start`/`end` (углы).
 *
 * Дуга живёт в локальной системе примитива: ручки показываются в мире как
 * `matrix × локальная точка`, а указатель переводится обратно обратной
 * матрицей. Поэтому перенос центра, изменение радиусов и перетаскивание
 * концов не зависят от поворота/масштаба/наклона v8: геометрия остаётся
 * авторской, меняются только существующие поля `cx/cy/rx/ry/start/end`.
 *
 * Углы нормализуются в канон модели: `0 ≤ start < 360` и
 * `start < end < start + 360`; направление обхода всегда положительное
 * (по часовой в экранных координатах), `closed` и `width` не меняются.
 * Полный оборот 360° дугой не хранится (это `ellipse`), поэтому перетаскивание
 * конца на старт даёт почти полную дугу (`end − start` не больше 359.5°), а не
 * вырожденный ноль. Радиусы и координаты — off-grid, без привязки к 0.5;
 * полный эллипс дуги всегда остаётся в сетке (клэмп, а не ошибка).
 */

/** Минимальный радиус при перетаскивании ручки, клетки. */
export const VERTEX_ARC_MIN_RADIUS = SCENE_SNAP;
/** Минимальный и максимальный обход дуги при перетаскивании концов, градусы. */
export const VERTEX_ARC_MIN_SWEEP_DEGREES = 0.5;
const VERTEX_ARC_MAX_SWEEP_DEGREES = 360 - VERTEX_ARC_MIN_SWEEP_DEGREES;
const ANGLE_ROUNDING = 1_000_000;
const COORD_ROUNDING = 1_000_000;
/**
 * Обход, отличающийся от 360° меньше чем на шаг округления угла, — это
 * «конец на start»: иначе шум `atan2` на точном угле давал бы 359.9999995°
 * вместо минимальной дуги.
 */
const ANGLE_WRAP_EPS = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundValue(value: number, factor: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function roundCoord(value: number): number {
  return roundValue(value, COORD_ROUNDING);
}

function roundDegrees(value: number): number {
  return roundValue(value, ANGLE_ROUNDING);
}

function modDegrees(value: number): number {
  const wrapped = value % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/**
 * Канон углов дуги: `start` в `[0, 360)`, положительный обход
 * `end − start` в `(0.5°, 359.5°)`. Направление всегда положительное, как в
 * модели; нечисловой `start` трактуется как 0, нечисловой `end` — как `start`
 * (минимальная дуга). `closed`/`width` не здесь: их сохраняет вызывающий.
 */
export function normalizeVertexArcAngles(
  start: number,
  end: number,
): { start: number; end: number } {
  const safeStart = Number.isFinite(start) ? start : 0;
  let normalizedStart = roundDegrees(modDegrees(safeStart));
  // Округление 359.9999996° дало бы 360 — это уже не канон `[0, 360)`.
  if (normalizedStart >= 360) normalizedStart = 0;
  const safeEnd = Number.isFinite(end) ? end : safeStart;
  const rawSweep = modDegrees(safeEnd - safeStart);
  const folded =
    Number.isFinite(rawSweep) && rawSweep > 360 - ANGLE_WRAP_EPS ? 0 : rawSweep;
  const sweep = Number.isFinite(folded)
    ? clamp(folded, VERTEX_ARC_MIN_SWEEP_DEGREES, VERTEX_ARC_MAX_SWEEP_DEGREES)
    : VERTEX_ARC_MIN_SWEEP_DEGREES;
  return {
    start: normalizedStart,
    end: roundDegrees(normalizedStart + sweep),
  };
}

/** Точка дуги в локальной системе примитива (углы — градусы). */
function localArcPoint(
  primitive: Pick<SceneArcPrimitive, 'cx' | 'cy' | 'rx' | 'ry'>,
  angleDegrees: number,
): ScenePoint {
  const angle = (angleDegrees * Math.PI) / 180;
  return {
    x: primitive.cx + primitive.rx * Math.cos(angle),
    y: primitive.cy + primitive.ry * Math.sin(angle),
  };
}

/**
 * Ручки дуги в мировых координатах: центр, две ручки радиусов на локальных
 * осях (+X и +Y) и два конца (`start`/`end`). Направляющие — от центра к
 * ручке радиуса/конца. Углы `angle` — как хранятся в данных: `start` в
 * `[0, 360)`, `end` может быть больше 360 (канон модели).
 */
export function arcVertexHandles(
  primitive: SceneArcPrimitive,
  matrix: SceneMatrix,
): VertexHandle[] {
  const world = (local: ScenePoint): ScenePoint => applyMatrix(matrix, local);
  const centerLocal: ScenePoint = { x: primitive.cx, y: primitive.cy };
  const centerWorld = world(centerLocal);
  const rxLocal: ScenePoint = {
    x: primitive.cx + primitive.rx,
    y: primitive.cy,
  };
  const ryLocal: ScenePoint = {
    x: primitive.cx,
    y: primitive.cy + primitive.ry,
  };
  const startLocal = localArcPoint(primitive, primitive.start);
  const endLocal = localArcPoint(primitive, primitive.end);
  const rxWorld = world(rxLocal);
  const ryWorld = world(ryLocal);
  const startWorld = world(startLocal);
  const endWorld = world(endLocal);
  return [
    {
      id: 'arc:center',
      kind: 'arc-center',
      local: centerLocal,
      world: centerWorld,
      index: 0,
    },
    {
      id: 'arc:rx',
      kind: 'arc-radius',
      local: rxLocal,
      world: rxWorld,
      index: 0,
      axis: 'rx',
      radius: primitive.rx,
      guide: { from: centerWorld, to: rxWorld },
    },
    {
      id: 'arc:ry',
      kind: 'arc-radius',
      local: ryLocal,
      world: ryWorld,
      index: 0,
      axis: 'ry',
      radius: primitive.ry,
      guide: { from: centerWorld, to: ryWorld },
    },
    {
      id: 'arc:start',
      kind: 'arc-start',
      local: startLocal,
      world: startWorld,
      index: 0,
      angle: primitive.start,
      guide: { from: centerWorld, to: startWorld },
    },
    {
      id: 'arc:end',
      kind: 'arc-end',
      local: endLocal,
      world: endWorld,
      index: 0,
      angle: primitive.end,
      guide: { from: centerWorld, to: endWorld },
    },
  ];
}

/** Угол точки в системе эллипса дуги, градусы (без нормализации). */
function pointerAngle(
  primitive: SceneArcPrimitive,
  local: ScenePoint,
): number | null {
  if (!(primitive.rx > 0) || !(primitive.ry > 0)) return null;
  const dx = (local.x - primitive.cx) / primitive.rx;
  const dy = (local.y - primitive.cy) / primitive.ry;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/**
 * Строгая проверка кандидата той же функцией, что у серверного разбора:
 * полный эллипс в сетке, канон углов, `width` 0.1…2 у любой дуги (v11).
 * `null` — кандидат невалиден, операция отклоняется.
 */
function validateArc(
  candidate: SceneArcPrimitive,
  grid: SceneGrid,
): SceneArcPrimitive | null {
  try {
    const geometry = normalizeArcGeometry(
      {
        kind: 'arc',
        cx: candidate.cx,
        cy: candidate.cy,
        rx: candidate.rx,
        ry: candidate.ry,
        start: candidate.start,
        end: candidate.end,
        closed: candidate.closed,
        ...(candidate.width === undefined ? {} : { width: candidate.width }),
      },
      grid,
    );
    return { ...candidate, ...geometry };
  } catch {
    return null;
  }
}

function sameGeometry(
  primitive: SceneArcPrimitive,
  patch: Partial<SceneArcPrimitive>,
): boolean {
  return (
    (patch.cx === undefined || patch.cx === primitive.cx) &&
    (patch.cy === undefined || patch.cy === primitive.cy) &&
    (patch.rx === undefined || patch.rx === primitive.rx) &&
    (patch.ry === undefined || patch.ry === primitive.ry) &&
    (patch.start === undefined || patch.start === primitive.start) &&
    (patch.end === undefined || patch.end === primitive.end)
  );
}

/**
 * Перенос одной ручки дуги к локальной точке указателя. Возвращает новый
 * примитив или `null`, если ручка не относится к дуге, координаты нечисловые,
 * движение ничего не меняет или результат не проходит strict-валидацию.
 */
export function moveArcHandle(
  primitive: SceneArcPrimitive,
  handle: VertexHandle,
  localTarget: ScenePoint,
  grid: SceneGrid,
): SceneArcPrimitive | null {
  if (!Number.isFinite(localTarget.x) || !Number.isFinite(localTarget.y)) {
    return null;
  }
  if (handle.kind === 'arc-center') {
    const minX = primitive.rx;
    const maxX = grid.cols - primitive.rx;
    const minY = primitive.ry;
    const maxY = grid.rows - primitive.ry;
    if (!(minX <= maxX) || !(minY <= maxY)) return null;
    const cx = clamp(roundCoord(localTarget.x), minX, maxX);
    const cy = clamp(roundCoord(localTarget.y), minY, maxY);
    if (sameGeometry(primitive, { cx, cy })) return null;
    return validateArc({ ...primitive, cx, cy }, grid);
  }
  if (handle.kind === 'arc-radius') {
    if (handle.axis === 'rx') {
      const maxRx = Math.min(primitive.cx, grid.cols - primitive.cx);
      if (!(maxRx > 0)) return null;
      // Существующий радиус меньше половины клетки не увеличиваем молча:
      // нижняя граница не выше текущего значения.
      const minRx = Math.min(VERTEX_ARC_MIN_RADIUS, primitive.rx, maxRx);
      const rx = clamp(roundCoord(localTarget.x - primitive.cx), minRx, maxRx);
      if (sameGeometry(primitive, { rx })) return null;
      return validateArc({ ...primitive, rx }, grid);
    }
    if (handle.axis === 'ry') {
      const maxRy = Math.min(primitive.cy, grid.rows - primitive.cy);
      if (!(maxRy > 0)) return null;
      const minRy = Math.min(VERTEX_ARC_MIN_RADIUS, primitive.ry, maxRy);
      const ry = clamp(roundCoord(localTarget.y - primitive.cy), minRy, maxRy);
      if (sameGeometry(primitive, { ry })) return null;
      return validateArc({ ...primitive, ry }, grid);
    }
    return null;
  }
  if (handle.kind === 'arc-start' || handle.kind === 'arc-end') {
    const theta = pointerAngle(primitive, localTarget);
    if (theta === null) return null;
    // Конец фиксируется, начало едет к указателю (и наоборот): обход всегда
    // положительный, поэтому при переходе через соседний конец дуга
    // переворачивается на длинную сторону, а не меняет направление.
    const angles =
      handle.kind === 'arc-start'
        ? normalizeVertexArcAngles(theta, primitive.end)
        : normalizeVertexArcAngles(primitive.start, theta);
    if (sameGeometry(primitive, angles)) return null;
    return validateArc({ ...primitive, ...angles }, grid);
  }
  return null;
}
