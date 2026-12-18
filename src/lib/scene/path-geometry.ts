import { distanceToSegment } from './geometry';
import type { ScenePathPrimitive, ScenePoint } from './model';
import {
  flattenContour,
  pathPrimitiveToSvgD,
  pointInRegion,
  segmentPointAt,
  segmentStart,
  toCurveContours,
  toCurveRegion,
  type CurveContour,
  type CurveSegment,
} from './ops/curve';
import { hitFlattenToleranceCells } from './scene-lod';

/**
 * ─── LANDMARK: PATH GEOMETRY ──────────────────────────────────────────────
 * Геометрия v7-`path`: контуры из сегментов L/C/A. Сэмплы, SVG-`d` и
 * hit-test строятся из одних и тех же мировых сегментов ядра (`toCurveContours`),
 * поэтому картинка, попадание курсора и булевы операции не расходятся.
 *
 * - сэмплы по умолчанию — LOD-уплотнение ядра (`flattenContour`) с допуском
 *   `hitFlattenToleranceCells()` (0.35 px): `L` — концы, `A`/`C` — адаптивно
 *   по стрелке/плоскостности, поэтому прямая кубика не платит восемью
 *   шагами; замкнутое кольцо возвращается без дубля первой точки; явный
 *   `samplesPerSegment` включает прежний равномерный режим (`C` — ровно N
 *   шагов, `A` — не меньше N, как у кривой «Кривой»);
 * - `pathToSvgD` — `M/L/C/A` + `Z` из `ops/curve/svg.ts`;
 * - `pathContainsPoint` — заливка evenodd по замкнутым контурам (ядро,
 *   `pointInRegion`) плюс допуск у контура; у открытых линий к допуску
 *   добавляется половина толщины обводки.
 *
 * `catmullRomBeziers` остаётся здесь как формула миграции v6→v7
 * (`upgradeSceneV6`): форма старой кривой обязана сохраниться coefficient-to-
 * coefficient, поэтому формула не копируется в валидацию.
 */

/** Толщина открытой линии по умолчанию в клетках (как у полилинии). */
export const PATH_DEFAULT_WIDTH = 0.24;
/** Сколько сэмплов снимать с сегмента `C`/`A` по умолчанию. */
export const PATH_SAMPLES_PER_SEGMENT = 8;

const BEZIER_TENSION = 1 / 6;
/** Стрелка хорды при сэмплировании дуги, клетки: заметно меньше допуска hit. */
const ARC_SAMPLE_TOLERANCE = 0.01;
/** Запас 1% к оценке шага дуги — как у адаптивного уплотнения ядра. */
const ARC_SAMPLE_SAFETY = 0.99;
/** Потолок шагов дуги: полный круг радиуса 480 укладывается в ~490 шагов. */
const MAX_ARC_SAMPLES = 512;
/** Допуск «конец пришёл в начало» при снятии дубля кольца. */
const RING_CLOSE_EPS = 1e-6;

/** Кубика Catmull-Rom в форме Безье: начало, две контрольные точки, конец. */
export interface CatmullRomBezier {
  start: ScenePoint;
  c1: ScenePoint;
  c2: ScenePoint;
  end: ScenePoint;
}

/**
 * Опорные точки плавной кривой → кубические Безье (натяжение 1/6). Формула
 * вынесена наружу, потому что её же использует миграция v6→v7: старый
 * `path` обязан сохранить форму до последнего коэффициента. У открытой
 * кривой концы дублируются, у замкнутой соседи берутся по кругу.
 */
export function catmullRomBeziers(
  points: readonly ScenePoint[],
  closed: boolean,
): CatmullRomBezier[] {
  const count = points.length;
  if (count < 2) return [];
  const segmentCount = closed ? count : count - 1;
  const beziers: CatmullRomBezier[] = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const p1 = points[index];
    const p2 = points[(index + 1) % count];
    const p0 = closed
      ? points[(index - 1 + count) % count]
      : points[Math.max(0, index - 1)];
    const p3 = closed
      ? points[(index + 2) % count]
      : points[Math.min(count - 1, index + 2)];
    beziers.push({
      start: p1,
      c1: {
        x: p1.x + (p2.x - p0.x) * BEZIER_TENSION,
        y: p1.y + (p2.y - p0.y) * BEZIER_TENSION,
      },
      c2: {
        x: p2.x - (p3.x - p1.x) * BEZIER_TENSION,
        y: p2.y - (p3.y - p1.y) * BEZIER_TENSION,
      },
      end: p2,
    });
  }
  return beziers;
}

function normalizeSampleCount(samplesPerSegment: number): number {
  if (!Number.isFinite(samplesPerSegment)) return PATH_SAMPLES_PER_SEGMENT;
  return Math.max(1, Math.floor(samplesPerSegment));
}

/**
 * Шагов на сегмент: `L` — один (нужны только концы), `C` — ровно
 * `samplesPerSegment` (совместимость с прежней кривой «Кривой»), `A` —
 * адаптивно по углу, чтобы стрелка хорды не превышала допуск.
 */
function segmentSteps(
  segment: CurveSegment,
  samplesPerSegment: number,
): number {
  if (segment.kind === 'L') return 1;
  if (segment.kind === 'C') return samplesPerSegment;
  const sweep = Math.abs(segment.end - segment.start);
  const radius = Math.max(segment.rx, segment.ry);
  if (!(radius > 0) || !Number.isFinite(sweep)) return 1;
  const step =
    2 * Math.sqrt((2 * ARC_SAMPLE_SAFETY * ARC_SAMPLE_TOLERANCE) / radius);
  const adaptive = step > 0 ? Math.ceil(sweep / step) : 1;
  return Math.min(
    MAX_ARC_SAMPLES,
    Math.max(samplesPerSegment, Number.isFinite(adaptive) ? adaptive : 1),
  );
}

function sampleContour(
  contour: CurveContour,
  samplesPerSegment: number,
): ScenePoint[] {
  const { segments } = contour;
  if (segments.length === 0) return [];
  const points: ScenePoint[] = [{ ...segmentStart(segments[0]) }];
  for (const segment of segments) {
    const steps = segmentSteps(segment, samplesPerSegment);
    for (let step = 1; step <= steps; step += 1) {
      const point = segmentPointAt(segment, step / steps);
      points.push({ x: point.x, y: point.y });
    }
  }
  if (contour.closed && points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    // Замкнутое кольцо не повторяет первую точку в конце: замыкающее ребро
    // подразумевается. Сравнение с допуском ловит и дугу, пришедшую в старт
    // через тригонометрию, а не точным равенством.
    if (Math.hypot(last.x - first.x, last.y - first.y) <= RING_CLOSE_EPS) {
      points.pop();
    }
  }
  return points;
}

interface SampledContour {
  points: ScenePoint[];
  closed: boolean;
}

/**
 * Сэмплы контуров: без `samplesPerSegment` — адаптивное LOD-уплотнение ядра
 * (допуск в клетках из `hitFlattenToleranceCells`), с явным числом — прежний
 * равномерный обход (совместимость с `pathToPolyline(path, 8)` и миграцией).
 */
function samplePath(
  primitive: ScenePathPrimitive,
  samplesPerSegment?: number,
): SampledContour[] {
  const explicitSteps =
    samplesPerSegment === undefined
      ? undefined
      : normalizeSampleCount(samplesPerSegment);
  const lodTolerance =
    explicitSteps === undefined ? hitFlattenToleranceCells() : 0;
  const contours = toCurveContours(primitive);
  const result: SampledContour[] = [];
  for (let index = 0; index < contours.length; index += 1) {
    const contour = contours[index];
    if (contour.segments.length === 0) {
      // Контур из одной опорной точки (вырожденный ввод) — одна точка.
      const source = primitive.contours[index];
      result.push({
        points: source ? [{ ...source.start }] : [],
        closed: contour.closed,
      });
      continue;
    }
    result.push({
      points:
        explicitSteps === undefined
          ? flattenContour(contour, lodTolerance)
          : sampleContour(contour, explicitSteps),
      closed: contour.closed,
    });
  }
  return result;
}

/**
 * Сэмплы контуров v7-`path`: по массиву на контур; замкнутое кольцо — без
 * дубля первой точки, открытый контур — `[start … end]`. Контур без
 * сегментов даёт одну стартовую точку, пустой `path` — пустой массив.
 * Без `samplesPerSegment` — LOD-уплотнение (0.35 px), с явным числом —
 * прежний равномерный обход (`C` — ровно N шагов).
 */
export function pathToContours(
  primitive: ScenePathPrimitive,
  samplesPerSegment?: number,
): ScenePoint[][] {
  return samplePath(primitive, samplesPerSegment).map(
    (contour) => contour.points,
  );
}

/**
 * Сэмплы всех контуров `path` одним списком (контуры идут подряд). Для
 * одного контура это прежний `pathToPolyline`; там, где важны отдельные
 * кольца (дырки, несколько частей), нужен `pathToContours`.
 */
export function pathToPolyline(
  primitive: ScenePathPrimitive,
  samplesPerSegment?: number,
): ScenePoint[] {
  return pathToContours(primitive, samplesPerSegment).flat();
}

/**
 * SVG-`d` для flat/skew в пикселях viewBox (`SCENE_CELL_PX`): `M`, `L`, `C`,
 * `A` по контурам и `Z` у замкнутых. Диорама проецирует сэмплы сама: у неё
 * своя изометрия и экструзия.
 */
export function pathToSvgD(primitive: ScenePathPrimitive): string {
  return pathPrimitiveToSvgD(primitive);
}

/**
 * Попадание курсора в кривую. Заливка — evenodd по замкнутым контурам
 * (точный `pointInRegion`, дырки вычитаются автоматически); у контура —
 * допуск. Открытые контуры обводятся, поэтому для них к допуску добавляется
 * половина толщины: тонкую кривую иначе нельзя было бы выбрать мышью.
 * Замкнутая стена/дверь ловится и внутри области, и у контура — как
 * замкнутая кривая-заливка.
 */
export function pathContainsPoint(
  primitive: ScenePathPrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  // Хит-тест — по тем же LOD-сэмплам с допуском 0.35 px: стрелка много
  // меньше допуска выбора (0.25 клетки = 10 px), а обход кривых короче.
  const contours = samplePath(primitive);
  if (contours.every((contour) => contour.points.length < 2)) return false;
  const region = toCurveRegion(primitive);
  if (region && pointInRegion(point, region)) return true;
  const openThreshold = tolerance + (primitive.width ?? PATH_DEFAULT_WIDTH) / 2;
  for (const { points, closed } of contours) {
    if (points.length < 2) continue;
    const threshold = closed ? tolerance : openThreshold;
    const edges = closed ? points.length : points.length - 1;
    for (let index = 0; index < edges; index += 1) {
      const from = points[index];
      const to = points[(index + 1) % points.length];
      if (distanceToSegment(point, from, to) <= threshold) return true;
    }
  }
  return false;
}
