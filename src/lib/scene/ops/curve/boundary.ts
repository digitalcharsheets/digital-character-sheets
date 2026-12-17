import type { ScenePoint } from '../../model';
import {
  intersectSegments,
  intersectSegmentWithLine,
  selfIntersections,
} from './intersect';
import {
  boundsIntersect,
  reverseSegment,
  segmentBounds,
  segmentEnd,
  segmentLength,
  segmentPointAt,
  segmentStart,
  segmentUnitTangent,
  type CurveBounds,
  type CurveContour,
  type CurveSegment,
} from './segments';
import { splitSegmentAtParams } from './split';
import {
  clamp01,
  CURVE_EPS,
  CurveGeometryError,
  type CurveFailure,
} from './tolerances';
import { finitePoint, toFailure } from './validate';

/**
 * ─── LANDMARK: CURVE BOUNDARY ──────────────────────────────────────────────
 * Сборка границы результата из границ операндов: разбиение всех сегментов в
 * узлах (пересечения, касания, концы перекрытий, самопересечения кубик),
 * пробы по обе стороны каждого куска и отбор тех, что разделяют «внутри
 * результата» и «снаружи».
 *
 * Почему пробы, а не обход плоскостей: полный planar arrangement для L/A/C
 * дорог и хрупок в касаниях; здесь достаточно разбить операнды в узлах и
 * спросить предикат региона по обе стороны середины куска. Ориентация
 * «интерьер слева» нужна сборке петель (loops.ts) и вложенности: внешние
 * петли тогда обходятся против часовой стрелки визуально и имеют
 * отрицательную signed area, дырки — положительную.
 *
 * Геометрия остаётся строгой: куски — те же L/A/C, что и у операндов
 * (разбиение сохраняет тип), никакого уплотнения.
 */

export interface BoundaryPiece {
  segment: CurveSegment;
  /**
   * Метка источника: 0…N−1 — индекс операнда в порядке сцены (для пары это
   * 0 — A и 1 — B); 2 у `splitPiecesByLine` — дополнительный кандидат
   * (отрезок прямой), а не операнд. Порядок метки решает, чей совпадающий
   * кусок выиграет дедупликацию, поэтому меньший номер всегда главнее.
   */
  operand: number;
}

interface OrderedPiece {
  piece: BoundaryPiece;
  index: number;
}

/** Запас к bbox при отсеве пар: касание на границе bbox не должно теряться. */
const PAIR_BOUNDS_PAD = CURVE_EPS.dedupePoint;

/**
 * Нижняя граница смещения проб. pointInRegion у кубиков и касаний точен до
 * onCurve (1e-7), а лучи, проходящие ближе point (1e-6) к вершине или
 * началу луча, отбрасываются; проба ближе ~1.5e-6 к границе рискует попасть
 * в «грязную» зону. Серпы тоньше ~3e-6 клеток поэтому не классифицируются —
 * это ниже допуска склейки узлов (1e-6), и такой результат всё равно не
 * собрать в петли.
 */
const MIN_PROBE = 1.5e-6;

/** Проба не длиннее 5% куска: на коротком куске она обязана остаться локальной. */
const PROBE_LENGTH_FRACTION = 0.05;

/** Шаг спуска пробы при поиске локальной классификации. */
const PROBE_SCALE_STEP = 8;

/**
 * Ячейка пространственного хэша дедупликации: 2×dedupePoint. Тогда две
 * совпадающие стартовые точки (в пределах dedupePoint) отличаются номером
 * ячейки не больше чем на 1, и проверки 3×3 соседей достаточно.
 */
const DEDUPE_CELL = CURVE_EPS.dedupePoint * 2;

// ─── Разбиение в узлах ──────────────────────────────────────────────────────

/**
 * Параметры разбиения для каждого сегмента: самопересечения кубики и все
 * взаимные пересечения (включая касания и концы перекрытий). bbox-отсев
 * убирает заведомо далёкие пары: сегментов бывает до сотен, а пересечения
 * нужны только геометрическим соседям.
 */
function collectSplitParams(segments: CurveSegment[]): number[][] {
  const params: number[][] = segments.map(() => []);
  const bounds: CurveBounds[] = segments.map(segmentBounds);
  for (let index = 0; index < segments.length; index += 1) {
    for (const t of selfIntersections(segments[index])) {
      if (Number.isFinite(t)) params[index].push(t);
    }
    for (let other = index + 1; other < segments.length; other += 1) {
      if (!boundsIntersect(bounds[index], bounds[other], PAIR_BOUNDS_PAD)) {
        continue;
      }
      for (const hit of intersectSegments(segments[index], segments[other])) {
        // Концы перекрытий и касания — тоже узлы: без них общий участок
        // границы не разложится на одинаковые куски у обоих операндов, и
        // дедупликация совпадающих фрагментов не сработает.
        if (Number.isFinite(hit.t1)) params[index].push(hit.t1);
        if (Number.isFinite(hit.t2)) params[other].push(hit.t2);
      }
    }
  }
  return params;
}

/** Режет каждый сегмент в собранных для него параметрах; тип кусков сохраняется. */
function splitByParams(segments: CurveSegment[]): CurveSegment[][] {
  const params = collectSplitParams(segments);
  return segments.map((segment, index) =>
    splitSegmentAtParams(segment, params[index]),
  );
}

/**
 * Режет сегменты всех операндов в узлах и возвращает куски с меткой
 * источника. Пул общий: один проход `collectSplitParams` ловит и
 * самопересечения каждого сегмента, и пересечения сегментов одного операнда
 * (контуры дырки/части), и пересечения разных операндов. Иначе общий участок
 * границы двух операндов не разложился бы на одинаковые куски, и
 * дедупликация совпадающих рёбер не сработала бы.
 *
 * Порядок кусков детерминирован: операнды по индексу, внутри операнда —
 * контуры и сегменты как пришли, куски сегмента — по параметру. На этот
 * порядок опираются `splitOperandPair` и `orderPieces` (метка → индекс).
 */
export function splitOperandSet(operands: CurveContour[][]): BoundaryPiece[] {
  const tagged: { segment: CurveSegment; operand: number }[] = [];
  for (let operand = 0; operand < operands.length; operand += 1) {
    for (const contour of operands[operand]) {
      for (const segment of contour.segments) {
        tagged.push({ segment, operand });
      }
    }
  }
  if (tagged.length === 0) return [];
  const parts = splitByParams(tagged.map((item) => item.segment));
  const pieces: BoundaryPiece[] = [];
  for (let index = 0; index < tagged.length; index += 1) {
    const operand = tagged[index].operand;
    for (const segment of parts[index]) pieces.push({ segment, operand });
  }
  return pieces;
}

/** Разбивает сегменты всех контуров в точках взаимных пересечений и самопересечений. */
export function splitContours(contours: CurveContour[]): CurveSegment[] {
  return splitOperandSet([contours]).map((piece) => piece.segment);
}

/** То же для пары операндов: пересечения внутри A, внутри B и между A и B. */
export function splitOperandPair(
  a: CurveContour[],
  b: CurveContour[],
): { a: CurveSegment[]; b: CurveSegment[] } {
  // Общий пул [A, B] даёт ровно те же куски и порядок, что и прежний
  // раздельный проход: сначала все куски A, затем все куски B.
  const pieces = splitOperandSet([a, b]);
  return {
    a: pieces
      .filter((piece) => piece.operand === 0)
      .map((piece) => piece.segment),
    b: pieces
      .filter((piece) => piece.operand === 1)
      .map((piece) => piece.segment),
  };
}

// ─── Классификация границы ──────────────────────────────────────────────────

interface SidePair {
  left: boolean;
  right: boolean;
}

/**
 * Смещения проб от середины куска: от крупного к мелкому, пока не упрёмся в
 * пол точности. Крупная проба безопасна вдали от других границ, но может
 * перескочить тонкий серп (например, отрезок прямой, почти касающийся
 * окружности) или соседнюю границу, отстоящую меньше чем на probe; мелкая
 * проба локально верна, пока pointInRegion различает сторону.
 */
function probeOffsets(length: number): number[] {
  const base = Math.min(
    CURVE_EPS.probe,
    Math.max(MIN_PROBE, PROBE_LENGTH_FRACTION * length),
  );
  const offsets = [base];
  let current = base;
  while (current / PROBE_SCALE_STEP >= MIN_PROBE) {
    current /= PROBE_SCALE_STEP;
    offsets.push(current);
  }
  // Спуск по /8 мог остановиться выше пола (длинный кусок: 1e-4 → 1.25e-5 →
  // 1.56e-6). Досыпаем самый мелкий масштаб у пола: тонкий серп у большой
  // дуги виден только на нём.
  const last = offsets[offsets.length - 1];
  if (last > MIN_PROBE * 1.05) offsets.push(MIN_PROBE);
  return offsets;
}

/**
 * Классифицирует один кусок: пробы по обе стороны середины. Возвращает
 * ориентированный «интерьер слева» кусок либо null, если обе стороны в
 * результате или обе снаружи.
 *
 * Масштабы проб перебираются от крупного к мелкому, и берётся пара после
 * последней смены знака: так локальная классификация побеждает, когда
 * крупная проба вышла за соседнюю границу или за тонкий серп.
 */
function classifyPiece(
  segment: CurveSegment,
  predicate: (point: ScenePoint) => boolean,
): CurveSegment | null {
  const length = segmentLength(segment);
  if (!Number.isFinite(length) || !(length > CURVE_EPS.length)) return null;
  const middle = segmentPointAt(segment, 0.5);
  const tangent = segmentUnitTangent(segment, 0.5);
  // Левая нормаль в экранных координатах (y вниз): (T.y, −T.x). Для обхода
  // «интерьер слева» внутри оказывается со стороны этой нормали.
  const normal = { x: tangent.y, y: -tangent.x };
  if (
    !finitePoint(middle) ||
    !Number.isFinite(normal.x) ||
    !Number.isFinite(normal.y)
  ) {
    throw new CurveGeometryError(
      'numeric',
      'нечисловая середина или касательная куска',
    );
  }
  let chosen: SidePair | null = null;
  for (const offset of probeOffsets(length)) {
    const left = predicate({
      x: middle.x + normal.x * offset,
      y: middle.y + normal.y * offset,
    });
    const right = predicate({
      x: middle.x - normal.x * offset,
      y: middle.y - normal.y * offset,
    });
    // Первая пара задаёт базу; каждая смена пары на более мелком масштабе
    // означает, что крупная проба пересекла другую границу, и правильной
    // становится более локальная.
    if (!chosen || left !== chosen.left || right !== chosen.right) {
      chosen = { left, right };
    }
  }
  if (!chosen || chosen.left === chosen.right) return null;
  return chosen.left ? segment : reverseSegment(segment);
}

interface CoincidentKey {
  start: ScenePoint;
  middle: ScenePoint;
  end: ScenePoint;
}

function coincidentKey(segment: CurveSegment): CoincidentKey {
  const start = segmentStart(segment);
  const middle = segmentPointAt(segment, 0.5);
  const end = segmentEnd(segment);
  if (!finitePoint(start) || !finitePoint(middle) || !finitePoint(end)) {
    throw new CurveGeometryError('numeric', 'нечисловые концы куска границы');
  }
  return { start, middle, end };
}

function pointNear(a: ScenePoint, b: ScenePoint, tolerance: number): boolean {
  return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance;
}

/**
 * Индекс принятых кусков для дедупликации совпадающих ориентированных
 * фрагментов (концы и середина в пределах dedupePoint). После ориентации
 * «интерьер слева» совпадающие куски идут в одну сторону, поэтому
 * сравниваются start↔start, end↔end; развёрнутые дубликаты не склеиваются —
 * их появление означало бы противоречивую классификацию.
 */
class CoincidentIndex {
  private readonly buckets = new Map<string, CoincidentKey[]>();

  /** true — кусок новый и добавлен; false — совпал с уже принятым. */
  add(segment: CurveSegment): boolean {
    const key = coincidentKey(segment);
    const cellX = Math.floor(key.start.x / DEDUPE_CELL);
    const cellY = Math.floor(key.start.y / DEDUPE_CELL);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = this.buckets.get(`${cellX + dx},${cellY + dy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (
            pointNear(key.start, other.start, CURVE_EPS.dedupePoint) &&
            pointNear(key.middle, other.middle, CURVE_EPS.dedupePoint) &&
            pointNear(key.end, other.end, CURVE_EPS.dedupePoint)
          ) {
            return false;
          }
        }
      }
    }
    const own = `${cellX},${cellY}`;
    const bucket = this.buckets.get(own);
    if (bucket) bucket.push(key);
    else this.buckets.set(own, [key]);
    return true;
  }
}

/**
 * Детерминированный порядок: сначала метка операнда по возрастанию, затем
 * исходный порядок кусков. Из совпадающих фрагментов остаётся первый, поэтому
 * куски операнда с меньшим номером (база вычитания, границы региона) и
 * дополнительные кандидаты прямой не перебивают друг друга случайно.
 */
function orderPieces(pieces: BoundaryPiece[]): OrderedPiece[] {
  return pieces
    .map((piece, index) => ({ piece, index }))
    .sort(
      (left, right) =>
        left.piece.operand - right.piece.operand || left.index - right.index,
    );
}

function collectBoundary(
  pieces: BoundaryPiece[],
  predicate: (point: ScenePoint) => boolean,
): CurveSegment[] {
  const seen = new CoincidentIndex();
  const boundary: CurveSegment[] = [];
  for (const { piece } of orderPieces(pieces)) {
    const oriented = classifyPiece(piece.segment, predicate);
    if (!oriented) continue;
    if (!seen.add(oriented)) continue;
    boundary.push(oriented);
  }
  return boundary;
}

/**
 * Оставляет границу результата, ориентированную «интерьер слева», и
 * дедуплицирует совпадающие фрагменты. Исключения не выпускаются наружу:
 * CurveGeometryError превращается в CurveFailure с его причиной, прочие — в
 * `exception`.
 */
export function classifyBoundary(
  pieces: BoundaryPiece[],
  predicate: (point: ScenePoint) => boolean,
): { ok: true; boundary: CurveSegment[] } | CurveFailure {
  try {
    return { ok: true, boundary: collectBoundary(pieces, predicate) };
  } catch (error) {
    return toFailure(error);
  }
}

// ─── Разрез прямой ──────────────────────────────────────────────────────────

/**
 * Режет куски в точках пересечения с бесконечной прямой и собирает параметры
 * событий вдоль направления a→b. Параметр нормирован: 0 в lineA, 1 в lineB,
 * значения могут выходить за [0,1] — прямая бесконечна, а a–b задаёт лишь
 * направление и начало отсчёта.
 *
 * События — это все точки встречи границы с прямой, включая концы кусков:
 * прямая через вершину многоугольника или вдоль общего ребра иначе не дала
 * бы ни одного внутреннего пересечения, и кандидаты-отрезки не разрезали бы
 * фигуру. События, совпадающие в пределах CURVE_EPS.point, склеиваются.
 */
export function splitPiecesByLine(
  pieces: CurveSegment[],
  lineA: ScenePoint,
  lineB: ScenePoint,
): { pieces: CurveSegment[]; lineParams: number[] } {
  const refined: CurveSegment[] = [];
  const dirX = lineB.x - lineA.x;
  const dirY = lineB.y - lineA.y;
  const length = Math.hypot(dirX, dirY);
  if (!Number.isFinite(length) || !(length > CURVE_EPS.length)) {
    // Вырожденная прямая не режет и не задаёт направления: события не определены.
    for (const piece of pieces)
      refined.push(...splitSegmentAtParams(piece, []));
    return { pieces: refined, lineParams: [] };
  }
  const project = (point: ScenePoint): number =>
    ((point.x - lineA.x) * dirX + (point.y - lineA.y) * dirY) /
    (length * length);
  const distance = (point: ScenePoint): number =>
    Math.abs(dirX * (point.y - lineA.y) - dirY * (point.x - lineA.x)) / length;
  const rawParams: number[] = [];
  for (const piece of pieces) {
    const cuts: number[] = [];
    for (const crossing of intersectSegmentWithLine(piece, lineA, lineB)) {
      if (!Number.isFinite(crossing.t)) continue;
      const t = clamp01(crossing.t);
      if (t > CURVE_EPS.param && t < 1 - CURVE_EPS.param) cuts.push(t);
      // Событие берём по точке на самом куске, а не по независимо
      // посчитанной точке пересечения: тогда конец кандидата-отрезка прямой
      // совпадает с концом разбитого куска.
      rawParams.push(project(segmentPointAt(piece, t)));
    }
    // Конец куска на прямой: пересечение могло прийтись на стык (t=0/1) или
    // кусок лежит на прямой целиком — в обоих случаях это событие.
    for (const endpoint of [segmentStart(piece), segmentEnd(piece)]) {
      if (distance(endpoint) <= CURVE_EPS.point)
        rawParams.push(project(endpoint));
    }
    refined.push(...splitSegmentAtParams(piece, cuts));
  }
  rawParams.sort((left, right) => left - right);
  const lineParams: number[] = [];
  for (const raw of rawParams) {
    if (!Number.isFinite(raw)) continue;
    const last = lineParams[lineParams.length - 1];
    // События ближе point вдоль прямой — одна точка (двойной отчёт о вершине
    // или стык кусков); узлы петель всё равно склеиваются на этом допуске.
    if (last !== undefined && (raw - last) * length <= CURVE_EPS.point)
      continue;
    lineParams.push(raw);
  }
  return { pieces: refined, lineParams };
}
