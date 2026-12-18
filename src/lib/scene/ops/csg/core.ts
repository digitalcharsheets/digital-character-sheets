import type { ScenePoint, ScenePrimitive } from '../../model';
import { toWorldRegion } from '../../world-geometry';
import {
  assembleLoops,
  booleanCurved,
  boundsIntersect,
  classifyBoundary,
  CURVE_EPS,
  curveBoundsOfSegments,
  curveComponentsArea,
  curveLoopArea,
  curveLoopSignedArea,
  curveRegionBounds,
  intersectSegments,
  nestLoops,
  pointInRegion,
  segmentBounds,
  segmentEnd,
  segmentStart,
  segmentUnitTangent,
  splitOperandSet,
  type CurveBounds,
  type CurveComponent,
  type CurveContour,
  type CurveFailure,
  type CurveFailureReason,
  type CurveLoop,
  type CurveRegion,
  type CurveSegment,
  type SegmentIntersection,
} from '../curve';
import {
  CSG_EPS,
  type CsgFailure,
  type CsgFailureReason,
  type CsgKind,
  type CsgOperand,
  type CsgResult,
} from './types';

/**
 * ─── LANDMARK: CSG CORE ────────────────────────────────────────────────────
 * N-операндное ядро точного CSG поверх S0-ядра L/A/C: нормализация
 * операндов-примитивов в evenodd-регионы, предикат merge/subtract, разбиение
 * границ в узлах, классификация сторон, сборка петель, вложенность и
 * проверка результата. Ядро не знает о маппинге в примитивы, лимитах v7,
 * стиле и сцене — это слой выше; наружу отдаёт компоненты (петли + дырки),
 * суммарную площадь и нормализованные операнды.
 *
 * Почему предикат, а не отдельный обход граней на N регионов: `classifyBoundary`
 * уже принимает произвольный список кусков с метками операндов и предикат
 * «внутри результата». Для merge это «внутри хотя бы одного региона», для
 * subtract — «внутри базы и ни в одном вычитаемом». Метка 0 — база, поэтому
 * при совпадении рёбер дедупликация оставляет её кусок; для merge порядок
 * операндов на геометрию не влияет.
 *
 * Почему проверка результата здесь, а не только в маппинге: маппинг пишет
 * примитивы и проверяет лимиты, но геометрическую корректность (замкнутость
 * петель, ориентацию «интерьер слева», отсутствие пересечений рёбер вне общих
 * концов) должен гарантировать тот, кто собрал петли. Любой провал — отказ с
 * причиной, частичных компонентов нет.
 *
 * Исключения наружу не выпускаются: ожидаемые сбои S0 маппятся в причины
 * CSG, непредвиденные превращаются в `numeric`.
 */

// ─── Причины и допуски ──────────────────────────────────────────────────────

/**
 * Причины S0 → причины CSG: численный сбой/неподдержанное — `numeric`,
 * неоднозначность и обрыв петли — `degenerate`, исчерпание лимита — `limit`.
 */
const S0_REASON_MAP: Record<CurveFailureReason, CsgFailureReason> = {
  numeric: 'numeric',
  exception: 'numeric',
  unsupported: 'numeric',
  ambiguous: 'degenerate',
  'open-loop': 'degenerate',
  limit: 'limit',
};

/**
 * Допуск ориентации петель: компоненты с площадью ≤ CSG_EPS.area уже
 * отброшены, поэтому у внешней петли |signed area| > CSG_EPS.area. Тот же
 * порог отделяет «ориентировано верно» от «ноль/развернуто».
 */
const ORIENTATION_EPS = CSG_EPS.area;

/** Запас к bbox при проверке пар рёбер: общий конец не должен теряться. */
const PAIR_BOUNDS_PAD = CURVE_EPS.point;

function failure(reason: CsgFailureReason, message?: string): CsgFailure {
  // message не кладём как undefined: сравнение отказов через toEqual не должно
  // зависеть от наличия пустого поля.
  return message === undefined
    ? { ok: false, reason }
    : { ok: false, reason, message };
}

function mapCurveFailure(failureFromCore: CurveFailure): CsgFailure {
  return failure(
    S0_REASON_MAP[failureFromCore.reason] ?? 'numeric',
    failureFromCore.message,
  );
}

// ─── Проверка операндов ─────────────────────────────────────────────────────

function finitePoint(point: ScenePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function finiteBounds(bounds: CurveBounds): boolean {
  return (
    Number.isFinite(bounds.minX) &&
    Number.isFinite(bounds.minY) &&
    Number.isFinite(bounds.maxX) &&
    Number.isFinite(bounds.maxY)
  );
}

/** Почему сегмент нельзя считать геометрией региона; null — всё в порядке. */
function segmentProblem(segment: CurveSegment): string | null {
  if (segment.kind === 'L') {
    return finitePoint(segment.a) && finitePoint(segment.b)
      ? null
      : 'нечисловые концы отрезка';
  }
  if (segment.kind === 'A') {
    const finite = [
      segment.cx,
      segment.cy,
      segment.rx,
      segment.ry,
      segment.rotation,
      segment.start,
      segment.end,
    ].every(Number.isFinite);
    if (!finite) return 'нечисловые параметры дуги';
    if (!(segment.rx > 0) || !(segment.ry > 0)) {
      return 'неположительные радиусы дуги';
    }
    // Нулевой и сверхполный оборот — не дуга; S0 отверг бы их как numeric,
    // но для входа это невалидный операнд, а не сбой счёта.
    const sweep = Math.abs(segment.end - segment.start);
    if (!(sweep > CURVE_EPS.angle) || sweep > Math.PI * 2 + CURVE_EPS.angle) {
      return 'недопустимый sweep дуги';
    }
    return null;
  }
  return [segment.p0, segment.c1, segment.c2, segment.p3].every(finitePoint)
    ? null
    : 'нечисловые контрольные точки кубики';
}

function contourProblem(contour: CurveContour, label: string): string | null {
  if (!contour.closed) return `${label}: контур не замкнут`;
  if (contour.segments.length === 0) return `${label}: пустой контур`;
  for (const segment of contour.segments) {
    const problem = segmentProblem(segment);
    if (problem) return `${label}: ${problem}`;
  }
  const bounds = curveBoundsOfSegments(contour.segments);
  if (!bounds || !finiteBounds(bounds)) {
    return `${label}: нечисловые габариты`;
  }
  if (!(bounds.maxX - bounds.minX > 0) || !(bounds.maxY - bounds.minY > 0)) {
    return `${label}: нулевые габариты`;
  }
  return null;
}

/**
 * Evenodd-площадь региона (или одного контура) через S0-конвейер. Именно
 * площадь parity-области, а не сумма signed area контуров: у симметричного
 * самопересекающегося «бантика» signed area равна нулю, хотя дажеodd-область
 * — два треугольника; у двух одинаковых контуров signed area положительна,
 * хотя регион пуст. Конвейер S0 (разбиение → классификация → петли →
 * вложенность) даёт точную площадь в обоих случаях и переиспользует ядро, а
 * не второй алгоритм.
 */
function measureRegionArea(
  region: CurveRegion,
): { ok: true; area: number } | CsgFailure {
  const measured = booleanCurved('union', region, { contours: [] });
  if (!measured.ok) return mapCurveFailure(measured);
  if (!Number.isFinite(measured.area)) {
    return failure('numeric', 'нечисловая площадь области операнда');
  }
  return { ok: true, area: measured.area };
}

/**
 * Нормализует примитивы в операнды CSG: evenodd-регион (только замкнутые
 * контуры), габариты и индекс в порядке сцены. Отказ `invalid_operands` —
 * если примитив не задаёт область (метка, полилиния, открытая дуга/path) или
 * область вырождена (пустой/нулевой контур, нулевая evenodd-площадь, нулевые
 * габариты, нечисловые координаты).
 *
 * Внутренняя функция ядра: снаружи нормализованные операнды видны только
 * через `operands` успешного `booleanComponents` (публичный API — одна
 * операция, а не отдельная валидация региона).
 */
function collectCsgOperands(
  primitives: ScenePrimitive[],
): { ok: true; operands: CsgOperand[] } | CsgFailure {
  const operands: CsgOperand[] = [];
  for (let index = 0; index < primitives.length; index += 1) {
    const primitive = primitives[index];
    const label = `операнд ${index} (${primitive.id})`;
    const region = toWorldRegion(primitive);
    if (!region || region.contours.length === 0) {
      return failure('invalid_operands', `${label}: нет замкнутой области`);
    }
    for (let c = 0; c < region.contours.length; c += 1) {
      const problem = contourProblem(
        region.contours[c],
        `${label}, контур ${c}`,
      );
      if (problem) return failure('invalid_operands', problem);
    }
    const bounds = curveRegionBounds(region);
    if (!bounds || !finiteBounds(bounds)) {
      return failure('invalid_operands', `${label}: нечисловые габариты`);
    }
    if (!(bounds.maxX - bounds.minX > 0) || !(bounds.maxY - bounds.minY > 0)) {
      return failure('invalid_operands', `${label}: нулевые габариты`);
    }
    // Каждый контур обязан быть невырожденным сам по себе; у региона из
    // одного контура это та же площадь, поэтому второй проход не нужен.
    // Сбой сборки области (неоднозначный узел, обрыв, численный отказ S0)
    // означает, что примитив не задаёт корректную область как операнд, —
    // это invalid_operands, а не отказ операции: до классификации границ
    // результата дело ещё не дошло.
    if (region.contours.length > 1) {
      for (let c = 0; c < region.contours.length; c += 1) {
        const measuredContour = measureRegionArea({
          contours: [region.contours[c]],
        });
        if (!measuredContour.ok) {
          return failure(
            'invalid_operands',
            `${label}, контур ${c}: ${measuredContour.message ?? measuredContour.reason}`,
          );
        }
        if (!(measuredContour.area > CSG_EPS.area)) {
          return failure(
            'invalid_operands',
            `${label}, контур ${c}: нулевая площадь`,
          );
        }
      }
    }
    const measuredRegion = measureRegionArea(region);
    if (!measuredRegion.ok) {
      return failure(
        'invalid_operands',
        `${label}: ${measuredRegion.message ?? measuredRegion.reason}`,
      );
    }
    if (!(measuredRegion.area > CSG_EPS.area)) {
      return failure('invalid_operands', `${label}: нулевая площадь области`);
    }
    operands.push({ index, primitive, region, bounds });
  }
  return { ok: true, operands };
}

// ─── Предикат результата ────────────────────────────────────────────────────

/**
 * Предикат «точка внутри результата» по N регионам. bbox-отсев перед
 * pointInRegion — та же граница включительно, что у самого pointInRegion
 * (вне bbox внутренности нет), зато пробы у далёких фигур не тратят ray
 * casting. Порядок операндов фиксирован сценой, поэтому результат
 * детерминирован.
 */
function operandPredicate(
  kind: CsgKind,
  operands: CsgOperand[],
): (point: ScenePoint) => boolean {
  const inside = (point: ScenePoint, index: number): boolean => {
    const bounds = operands[index].bounds;
    if (
      point.x < bounds.minX ||
      point.x > bounds.maxX ||
      point.y < bounds.minY ||
      point.y > bounds.maxY
    ) {
      return false;
    }
    return pointInRegion(point, operands[index].region);
  };
  if (kind === 'subtract') {
    // База — первый операнд; вычитаемые — все остальные. Вычитание
    // последовательное, но «ни в одном» эквивалентно и не зависит от порядка
    // вычитаемых.
    return (point) => {
      if (!inside(point, 0)) return false;
      for (let index = 1; index < operands.length; index += 1) {
        if (inside(point, index)) return false;
      }
      return true;
    };
  }
  return (point) => {
    for (let index = 0; index < operands.length; index += 1) {
      if (inside(point, index)) return true;
    }
    return false;
  };
}

// ─── Отбор и проверка результата ────────────────────────────────────────────

/**
 * Отбрасывает вырожденные компоненты и микроскопические дырки (≤ CSG_EPS.area).
 * Дырка больше внешней петли — не «пустая компонента», а развалившаяся
 * вложенность: честный отказ, а не молчаливое удаление. Возвращённые
 * компоненты — те же объекты, если ничего не выброшено.
 */
function filterComponents(
  components: CurveComponent[],
): { ok: true; components: CurveComponent[] } | CsgFailure {
  const kept: CurveComponent[] = [];
  for (let index = 0; index < components.length; index += 1) {
    const component = components[index];
    const outerArea = curveLoopArea(component.outer.segments);
    if (!Number.isFinite(outerArea)) {
      return failure(
        'numeric',
        `компонента ${index}: нечисловая площадь петли`,
      );
    }
    if (!(outerArea > CSG_EPS.area)) continue;
    const holes: CurveLoop[] = [];
    let holesArea = 0;
    for (const hole of component.holes) {
      const holeArea = curveLoopArea(hole.segments);
      if (!Number.isFinite(holeArea)) {
        return failure('numeric', `компонента ${index}: нечисловая дырка`);
      }
      if (!(holeArea > CSG_EPS.area)) continue;
      holes.push(hole);
      holesArea += holeArea;
    }
    const area = outerArea - holesArea;
    if (!Number.isFinite(area)) {
      return failure('numeric', `компонента ${index}: нечисловая площадь`);
    }
    if (area < -CSG_EPS.area) {
      return failure(
        'degenerate',
        `компонента ${index}: дырки больше внешней петли`,
      );
    }
    if (!(area > CSG_EPS.area)) continue;
    kept.push(
      holes.length === component.holes.length
        ? component
        : { outer: component.outer, holes },
    );
  }
  return { ok: true, components: kept };
}

function nearEndpoint(point: ScenePoint, segment: CurveSegment): boolean {
  const start = segmentStart(segment);
  const end = segmentEnd(segment);
  return (
    Math.hypot(point.x - start.x, point.y - start.y) <= CURVE_EPS.point ||
    Math.hypot(point.x - end.x, point.y - end.y) <= CURVE_EPS.point
  );
}

function clampUnit(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Касательные двух сегментов в точке пересечения параллельны в любом
 * направлении: внешнее касание окружностей даёт антипараллельные касательные,
 * внутреннее — параллельные, поэтому знак dot не важен, важен только угол.
 * `hit.t1`/`hit.t2` уже нормализованы решателем в [0,1].
 */
function tangentsParallelAtHit(
  first: CurveSegment,
  second: CurveSegment,
  hit: SegmentIntersection,
): boolean {
  const ta = segmentUnitTangent(first, clampUnit(hit.t1));
  const tb = segmentUnitTangent(second, clampUnit(hit.t2));
  if (![ta.x, ta.y, tb.x, tb.y].every(Number.isFinite)) return false;
  const cross = ta.x * tb.y - ta.y * tb.x;
  return Math.abs(cross) <= CSG_EPS.tangent;
}

interface LoopEntry {
  segments: CurveSegment[];
  label: string;
  isOuter: boolean;
}

/**
 * Проверяет одну петлю: непуста, сегменты конечны, концы соседних сегментов
 * стыкуются, ориентация «интерьер слева» (внешняя петля — отрицательная
 * signed area, дырка — положительная). Возвращает null, если петля годна.
 */
function validateLoop(loop: LoopEntry): CsgFailure | null {
  const { segments, label, isOuter } = loop;
  if (segments.length === 0) {
    return failure('degenerate', `${label}: пустая петля`);
  }
  for (const segment of segments) {
    const problem = segmentProblem(segment);
    if (problem) return failure('numeric', `${label}: ${problem}`);
    if (
      !finitePoint(segmentStart(segment)) ||
      !finitePoint(segmentEnd(segment))
    ) {
      return failure('numeric', `${label}: нечисловые концы сегмента`);
    }
  }
  for (let index = 0; index < segments.length; index += 1) {
    const end = segmentEnd(segments[index]);
    const nextStart = segmentStart(segments[(index + 1) % segments.length]);
    if (
      Math.hypot(end.x - nextStart.x, end.y - nextStart.y) > CURVE_EPS.point
    ) {
      return failure('degenerate', `${label}: петля не замкнута`);
    }
  }
  const signedArea = curveLoopSignedArea(segments);
  if (!Number.isFinite(signedArea)) {
    return failure('numeric', `${label}: нечисловая signed area`);
  }
  if (isOuter) {
    if (!(signedArea < -ORIENTATION_EPS)) {
      return failure(
        'degenerate',
        `${label}: внешняя петля не ориентирована «интерьер слева»`,
      );
    }
  } else if (!(signedArea > ORIENTATION_EPS)) {
    return failure(
      'degenerate',
      `${label}: дырка не ориентирована «интерьер слева»`,
    );
  }
  return null;
}

interface EdgeEntry {
  segment: CurveSegment;
  bounds: CurveBounds;
  loopLabel: string;
}

/**
 * Проверяет результат сборки: петли непусты/замкнуты/ориентированы, а рёбра
 * разных петель и компонент не пересекаются вне общих концов.
 *
 * Пара соседних сегментов одной петли делит конец — это норма. Разрешены:
 * 1) точка в концах обоих сегментов (общий узел);
 * 2) касание: касательные обоих сегментов в точке параллельны (в любом
 *    направлении). Узел касания мог оказаться в середине ребра после слияния
 *    соседних L/дуг в петле (дырка касается прямой стороны; два полудиска
 *    касаются дугами в серединах дуг) — это корректная evenodd-область с
 *    «pinch», а не потеря узла;
 * 3) перекрытие (`overlap`) и непараллельное пересечение (Т-стык концом в
 *    середину ребра под углом или пересечение в серединах рёбер) означают
 *    противоречивую сборку — `degenerate`.
 *
 * Пары перебираются по всем рёбрам: внутри петли несоседние сегменты тоже не
 * должны пересекаться. bbox-отсев с запасом point не даёт потерять касание на
 * границе габаритов.
 */
function validateComponents(components: CurveComponent[]): CsgFailure | null {
  const edges: EdgeEntry[] = [];
  for (let c = 0; c < components.length; c += 1) {
    const component = components[c];
    const loops: LoopEntry[] = [
      {
        segments: component.outer.segments,
        label: `компонента ${c}, внешняя петля`,
        isOuter: true,
      },
      ...component.holes.map((hole, index) => ({
        segments: hole.segments,
        label: `компонента ${c}, дырка ${index}`,
        isOuter: false,
      })),
    ];
    for (const loop of loops) {
      const problem = validateLoop(loop);
      if (problem) return problem;
      for (const segment of loop.segments) {
        edges.push({
          segment,
          bounds: segmentBounds(segment),
          loopLabel: loop.label,
        });
      }
    }
  }
  for (let i = 0; i < edges.length; i += 1) {
    const first = edges[i];
    for (let j = i + 1; j < edges.length; j += 1) {
      const second = edges[j];
      if (!boundsIntersect(first.bounds, second.bounds, PAIR_BOUNDS_PAD)) {
        continue;
      }
      for (const hit of intersectSegments(first.segment, second.segment)) {
        if (hit.kind === 'overlap') {
          return failure(
            'degenerate',
            `${first.loopLabel} и ${second.loopLabel}: рёбра перекрываются`,
          );
        }
        const firstEnd = nearEndpoint(hit.point, first.segment);
        const secondEnd = nearEndpoint(hit.point, second.segment);
        // Общий узел или касание: параллельные касательные допустимы и когда
        // узел касания оказался в середине одного/обоих объединённых рёбер
        // (дырка касается прямой стороны, два полудиска касаются дугами).
        if (firstEnd && secondEnd) continue;
        if (tangentsParallelAtHit(first.segment, second.segment, hit)) {
          continue;
        }
        const where =
          firstEnd || secondEnd
            ? 'Т-стык под углом (конец в середине ребра)'
            : 'пересечение в серединах рёбер';
        return failure(
          'degenerate',
          `${first.loopLabel} и ${second.loopLabel}: ${where}`,
        );
      }
    }
  }
  return null;
}

// ─── Операция ───────────────────────────────────────────────────────────────

function runBooleanComponents(
  kind: CsgKind,
  primitives: ScenePrimitive[],
): CsgResult {
  if (kind !== 'merge' && kind !== 'subtract') {
    return failure('numeric', `неизвестная операция: ${String(kind)}`);
  }
  if (primitives.length < 2) {
    return failure(
      'invalid_operands',
      'для булевой операции нужно не меньше двух операндов',
    );
  }
  const collected = collectCsgOperands(primitives);
  if (!collected.ok) return collected;
  const { operands } = collected;

  const pieces = splitOperandSet(
    operands.map((operand) => operand.region.contours),
  );
  const classified = classifyBoundary(pieces, operandPredicate(kind, operands));
  if (!classified.ok) return mapCurveFailure(classified);
  const assembled = assembleLoops(classified.boundary);
  if (!assembled.ok) return mapCurveFailure(assembled);
  const nested = nestLoops(assembled.loops);
  if (!nested.ok) return mapCurveFailure(nested);

  const filtered = filterComponents(nested.components);
  if (!filtered.ok) return filtered;
  const invalid = validateComponents(filtered.components);
  if (invalid) return invalid;

  const area = curveComponentsArea(filtered.components);
  if (!Number.isFinite(area)) {
    return failure('numeric', 'нечисловая площадь результата');
  }
  if (filtered.components.length > 0 && !(area > 0)) {
    return failure('numeric', 'неположительная площадь результата');
  }
  return {
    ok: true,
    components: filtered.components,
    area,
    operands,
  };
}

/**
 * Точные компоненты результата булевой операции над N примитивами сцены.
 *
 * `primitives` — в порядке сцены: для `subtract` первый элемент — база
 * (уменьшаемое), остальные вычитаются; для `merge` порядок на геометрию не
 * влияет. Пустой результат легален (`components: []`, `area: 0`). При отказе
 * возвращается причина (`invalid_operands`/`degenerate`/`numeric`/`limit`);
 * исключения наружу не выпускаются, частичных компонентов нет.
 */
export function booleanComponents(
  kind: CsgKind,
  primitives: ScenePrimitive[],
): CsgResult {
  try {
    return runBooleanComponents(kind, primitives);
  } catch (error) {
    // Сюда попадают только непредвиденные сбои (S0-ошибки ловятся на своей
    // границе и маппятся выше): наружу — numeric, без исключения.
    return failure(
      'numeric',
      error instanceof Error ? error.message : 'непредвиденный сбой CSG',
    );
  }
}
