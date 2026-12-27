import { pointInPolygon, segmentsIntersect } from '../geometry';
import type {
  ScenePathContour,
  ScenePathPrimitive,
  ScenePoint,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { knifeTargetEllipseSteps } from '../scene-lod';
import { parseSceneValue } from '../validation';
import { activeSceneMatrix, toWorldContours } from '../world-geometry';
import {
  intersectSegments,
  pointInContour,
  reverseSegment,
  segmentEnd,
  segmentStart,
  toCurveContours,
  type CurveContour,
  type CurveSegment,
} from './curve';
import {
  abortKnifeGeometry,
  buildPathContour,
  curveLineSegment,
  KNIFE_POINT_EPS,
  pointDistance,
  styleFields,
} from './knife-curves';
import {
  isClosedPrimitive,
  primitivePolygon,
  type Polygon,
} from './polygon-geometry';

/** Режим ножа: `split` — бесконечная прямая, `window` — проём/щель. */
export type KnifeMode = 'split' | 'window';

export interface KnifeOptions {
  /** `split` — разрез бесконечной прямой, `window` — проём/щель вокруг отрезка. */
  mode?: KnifeMode;
  /** Длина проёма/ширина щели в клетках для `window`: clamp 0.5…5. */
  windowSize?: number;
}

export interface SplitClosedPrimitivesResult {
  scene: SceneRecord;
  /** Новые части в порядке вставки (в порядке сцены, затем части). */
  createdIds: string[];
  /** Исходные id, заменённые частями. */
  cutIds: string[];
  /**
   * `geometry` — операция отменена из-за геометрического сбоя/вырожденного
   * случая: сцена идентична исходной, `createdIds`/`cutIds` пусты.
   */
  failure?: 'geometry';
}

/**
 * ─── LANDMARK: KNIFE WORLD OPERAND ────────────────────────────────────────
 * Нож v7 режет локальные поля примитива; под аффинной `matrix` они не
 * совпадают с миром. Поэтому каждый матричный операнд сначала приводится к
 * эквивалентному **мировому identity** `path`: контуры берутся из
 * `toWorldContours` (L/C — аффинным образом, A — уже SVD-образом §5.8 с
 * `rx ≥ ry`, `rotation = φ` и `largeArc`/`sweep` по фактическому обходу), а
 * `id`/`role`/`opacity`/`label`/`dash`/`dashSpacing`/`groupId`/`width`
 * переносятся как есть. Дальше нож работает с этим `path` как с обычным
 * identity-примитивом: результат тоже мировой и без `matrix`, strict-валидатор
 * и мировые границы проверяют его как любую сцену.
 *
 * Без активной матрицы функция возвращает сам примитив, поэтому identity-путь
 * v7 остаётся байт-в-байт прежним. Метки в нож не попадают и сюда не
 * передаются.
 */

/**
 * Привести цепочку сегментов мирового контура к непрерывной. `toWorldContours`
 * уже отдаёт связные контуры, но у замкнутой дуги при отражении порядок
 * «дуга, хорда» может дать хорду, направленную от конца дуги к её началу:
 * такой сегмент, который не начинается в курсоре, но заканчивается в нём,
 * разворачивается; иначе вставляется соединяющий `L`. Защита локальная —
 * даже если слой мира когда-нибудь вернёт несвязный контур, нож не получит
 * разорванную геометрию и не потеряет хорду.
 */
function chainContourSegments(
  segments: readonly CurveSegment[],
): CurveSegment[] {
  const chained: CurveSegment[] = [];
  let cursor: ScenePoint | null = null;
  for (const raw of segments) {
    let segment = raw;
    const start = segmentStart(segment);
    const end = segmentEnd(segment);
    if (cursor && pointDistance(cursor, start) > KNIFE_POINT_EPS) {
      if (pointDistance(cursor, end) <= KNIFE_POINT_EPS) {
        segment = reverseSegment(segment);
      } else {
        chained.push({ kind: 'L', a: { ...cursor }, b: { ...start } });
      }
    }
    chained.push(segment);
    cursor = segmentEnd(segment);
  }
  return chained;
}

/**
 * Мировой контур ядра → контур `path` модели: `buildPathContour` сам ведёт
 * курсор, режет полный оборот дуги на полудуги и дописывает замыкающий `L`.
 * Пустой/вырожденный контур отбрасывается; у валидного примитива под
 * невырожденной матрицей такого быть не должно.
 */
function worldContourToPathContour(
  contour: CurveContour,
): ScenePathContour | null {
  if (contour.segments.length === 0) return null;
  return buildPathContour(
    chainContourSegments(contour.segments),
    contour.closed,
  );
}

function worldPathFromContours(
  primitive: SceneShapePrimitive,
  contours: ScenePathContour[],
): ScenePathPrimitive {
  if (contours.length === 0) abortKnifeGeometry();
  const width = 'width' in primitive ? primitive.width : undefined;
  return {
    id: primitive.id,
    ...styleFields(primitive),
    ...(primitive.label === undefined ? {} : { label: primitive.label }),
    ...(primitive.wallMode === undefined
      ? {}
      : { wallMode: primitive.wallMode }),
    kind: 'path',
    fillRule: 'evenodd',
    contours,
    ...(width === undefined ? {} : { width }),
  };
}

/**
 * Мировой операнд ножа: без активной матрицы — исходный примитив (identity-
 * путь v7 не меняется), с матрицей — мировой identity `path` с теми же
 * стилем, подписью, группой и толщиной. Снапа к 0.5 нет: мир может быть
 * дробным, а строгий разбор `path` его принимает.
 */
export function worldKnifeOperand(
  primitive: SceneShapePrimitive,
): SceneShapePrimitive {
  if (!activeSceneMatrix(primitive)) return primitive;
  const contours: ScenePathContour[] = [];
  for (const contour of toWorldContours(primitive)) {
    const built = worldContourToPathContour(contour);
    if (built) contours.push(built);
  }
  return worldPathFromContours(primitive, contours);
}

/**
 * Проверка результата ножа, когда в разрезе участвовал матричный операнд:
 * кандидат-сцена обязана пройти strict-разбор v8 (те же правила, что у PATCH:
 * лимиты, `path A` с полным эллипсом в сетке, запас `C`, мировые границы).
 * `legacy: scene` оставляет неизменённые старые значения читаемыми, поэтому
 * проверяются именно новые мировые части. Геометрия уже посчитана; сбой здесь
 * — повод отменить операцию целиком, а не записать невалидную сцену.
 */
export function worldKnifeResultValid(
  scene: SceneRecord,
  next: SceneRecord,
): boolean {
  try {
    parseSceneValue(next, null, false, { legacy: scene });
    return true;
  } catch {
    return false;
  }
}

// ─── Таргетинг без выделения: замкнутые фигуры по мировым контурам ──────────

/** Отрезок ножа: конечные точки, не совпадающие и не NaN. */
export function validKnifeSegment(a: ScenePoint, b: ScenePoint): boolean {
  if (a.x === b.x && a.y === b.y) return false;
  return [a.x, a.y, b.x, b.y].every((value) => Number.isFinite(value));
}

function toPoint(pair: [number, number]): ScenePoint {
  return { x: pair[0], y: pair[1] };
}

/** Внешнее кольцо `polygon-clipping` как точки без замыкающего повтора. */
export function outerPoints(polygon: Polygon): ScenePoint[] {
  const outer = polygon[0];
  if (!outer || outer.length === 0) return [];
  const closed =
    outer.length > 1 &&
    outer[0][0] === outer[outer.length - 1][0] &&
    outer[0][1] === outer[outer.length - 1][1];
  return (closed ? outer.slice(0, -1) : outer).map(toPoint);
}

function segmentCrossesRing(
  a: ScenePoint,
  b: ScenePoint,
  ring: ScenePoint[],
): boolean {
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    if (segmentsIntersect(a, b, ring[index], next)) return true;
  }
  return false;
}

/**
 * Замкнутая кривая (`arc`/`path`) задета отрезком: конец внутри любого
 * замкнутого контура (дырки не уточняют — как у старого внешнего контура)
 * или отрезок пересекает контур. Открытые `arc`/`path` сюда не входят.
 */
function curveClosedCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (contours.length === 0) return false;
  const line = curveLineSegment(a, b);
  try {
    for (const contour of contours) {
      if (pointInContour(a, contour) || pointInContour(b, contour)) return true;
      for (const segment of contour.segments) {
        if (intersectSegments(segment, line).length > 0) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Замкнутые фигуры, которые пересекает отрезок `a`–`b`: нужен ножу, когда
 * ничего не выделено. Старые формы считаются по внешнему контуру (дырки не
 * уточняют: фигура, через которую прошёл отрезок, режется целиком); для
 * `arc`/`path` — по замкнутым контурам ядра (конец внутри или пересечение
 * контура). Под `matrix` операнд приходит мировым `path` — та же
 * curve-ветка по мировым контурам, поэтому замкнутость от матрицы не зависит.
 * Конец отрезка внутри контура тоже считается пересечением.
 */
export function closedPrimitiveIdsCrossedBySegment(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
): string[] {
  if (!validKnifeSegment(a, b)) return [];
  const ids: string[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') continue;
    let source: SceneShapePrimitive;
    try {
      source = worldKnifeOperand(primitive);
    } catch {
      continue;
    }
    if (source.kind === 'arc' || source.kind === 'path') {
      if (curveClosedCrossedBySegment(source, a, b)) {
        ids.push(primitive.id);
      }
      continue;
    }
    if (!isClosedPrimitive(source)) continue;
    // Только выбор цели: эллипс проверяется адаптивным N-угольником
    // (0.5 px, ≤32 сегментов), тогда как разрез и CSG остаются на точной
    // геометрии/прежнем 32-угольнике.
    const polygon = primitivePolygon(
      source,
      source.kind === 'ellipse'
        ? { ellipseSegments: knifeTargetEllipseSteps(source.rx, source.ry) }
        : undefined,
    );
    if (!polygon) continue;
    const outer = outerPoints(polygon);
    if (outer.length < 3) continue;
    if (
      pointInPolygon(a, outer) ||
      pointInPolygon(b, outer) ||
      segmentCrossesRing(a, b, outer)
    ) {
      ids.push(primitive.id);
    }
  }
  return ids;
}
