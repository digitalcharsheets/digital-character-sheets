import type {
  SceneArcPrimitive,
  ScenePathContour,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
} from '../../model';
import { SCENE_CELL_PX } from '../../palette';
import {
  arcPointAtAngle,
  segmentEnd,
  segmentStart,
  type CurveArc,
  type CurveContour,
  type CurveSegment,
} from './segments';

/**
 * ─── LANDMARK: CURVE SVG ──────────────────────────────────────────────────
 * SVG-`d` для мировых сегментов ядра и примитивов `arc`/`path` v7. Один
 * модуль на flat/skew-рендер и `pathToSvgD`, чтобы картинка и геометрия не
 * расходились: `L`/`C` берутся из тех же контрольных точек, `A` — с
 * флагами `largeArc`/`sweep` из знака и длины обхода дуги.
 *
 * Соглашения SVG и ядра совпадают: y вниз, положительный угол — по часовой
 * стрелке на экране, `rotation` — угол осей эллипса. Поэтому `CurveArc`
 * переводится в `A` без пересчёта центра: важны только радиусы, поворот,
 * флаги и конечная точка. Полный оборот (2π) одной командой `A` не задать —
 * концы совпадают, и браузер рисует пустоту; такая дуга делится на две
 * полудуги, как эллипс в адаптере.
 *
 * Масштаб — `SCENE_CELL_PX` (клетки → пиксели viewBox), координаты и радиусы
 * округляются до двух знаков, как в `path-geometry`.
 */

const TWO_PI = Math.PI * 2;
/** Дуга/сегмент короче этого не даёт видимой команды. */
const DEGENERATE_SWEEP = 1e-12;
/** Поправка на «полный оборот»: 2π после тригонометрии приходит с шумом. */
const FULL_TURN_EPS = 1e-9;
/** Замыкающая прямая не нужна, если конец контура и так пришёл в начало. */
const CLOSE_EPS = 1e-6;

/** Что выбирать из контуров `path` при сборке `d`. */
type SvgContourFilter = 'all' | 'closed' | 'open';

function round(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function svgPoint(point: ScenePoint, scale: number): string {
  return `${round(point.x * scale)} ${round(point.y * scale)}`;
}

function degrees(radians: number): number {
  return round((radians * 180) / Math.PI);
}

function samePoint(a: ScenePoint, b: ScenePoint): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= CLOSE_EPS;
}

/**
 * Команды `A` для дуги ядра. `end` — внешняя конечная точка цепочки (если
 * известна точно); без неё конец считается по углу. При полном обороте
 * возвращаются две полудуги: одиночная `A` с совпавшими концами в SVG
 * игнорируется.
 */
function arcSvgCommands(
  arc: CurveArc,
  end: ScenePoint | undefined,
  scale: number,
): string[] {
  const sweep = arc.end - arc.start;
  if (!Number.isFinite(sweep) || Math.abs(sweep) <= DEGENERATE_SWEEP) return [];
  const rx = round(Math.abs(arc.rx) * scale);
  const ry = round(Math.abs(arc.ry) * scale);
  const rotation = degrees(arc.rotation);
  const sweepFlag = sweep > 0 ? 1 : 0;
  if (Math.abs(sweep) >= TWO_PI - FULL_TURN_EPS) {
    const mid = arcPointAtAngle(arc, arc.start + sweep / 2);
    const last = end ?? arcPointAtAngle(arc, arc.end);
    return [
      `A ${rx} ${ry} ${rotation} 0 ${sweepFlag} ${svgPoint(mid, scale)}`,
      `A ${rx} ${ry} ${rotation} 0 ${sweepFlag} ${svgPoint(last, scale)}`,
    ];
  }
  const target = end ?? arcPointAtAngle(arc, arc.end);
  const largeArc = Math.abs(sweep) > Math.PI ? 1 : 0;
  return [
    `A ${rx} ${ry} ${rotation} ${largeArc} ${sweepFlag} ${svgPoint(target, scale)}`,
  ];
}

function curveSegmentSvgCommands(seg: CurveSegment, scale: number): string[] {
  if (seg.kind === 'L') {
    return [`L ${svgPoint(seg.b, scale)}`];
  }
  if (seg.kind === 'C') {
    return [
      `C ${svgPoint(seg.c1, scale)} ${svgPoint(seg.c2, scale)} ${svgPoint(
        seg.p3,
        scale,
      )}`,
    ];
  }
  return arcSvgCommands(seg, undefined, scale);
}

function curveContourSvgCommands(
  contour: CurveContour,
  scale: number,
): string[] {
  const { segments } = contour;
  if (segments.length === 0) return [];
  const first = segmentStart(segments[0]);
  const commands = [`M ${svgPoint(first, scale)}`];
  for (const segment of segments) {
    commands.push(...curveSegmentSvgCommands(segment, scale));
  }
  if (contour.closed) {
    const last = segmentEnd(segments[segments.length - 1]);
    // Адаптер уже добавляет замыкающую L; дублировать её, если конец пришёл
    // в начало сам (замкнутая Catmull-Rom-кривая, полный эллипс), не нужно.
    if (!samePoint(last, first)) {
      commands.push(`L ${svgPoint(first, scale)}`);
    }
    commands.push('Z');
  }
  return commands;
}

/**
 * `d` для набора мировых контуров (L/A/C). Замкнутый контур закрывается
 * явной `L` в начало, если цепочка туда не пришла, и `Z`; открытый — нет.
 */
export function contoursToSvgD(
  contours: readonly CurveContour[],
  scale: number = SCENE_CELL_PX,
): string {
  const commands: string[] = [];
  for (const contour of contours) {
    commands.push(...curveContourSvgCommands(contour, scale));
  }
  return commands.join(' ');
}

/** `d` для одного контура из мировых сегментов. */
export function curveSegmentsToSvgD(
  segments: readonly CurveSegment[],
  closed: boolean,
  scale: number = SCENE_CELL_PX,
): string {
  return contoursToSvgD([{ closed, segments: segments.slice() }], scale);
}

function pathSegmentSvgCommand(
  segment: ScenePathSegment,
  scale: number,
): string {
  if (segment.type === 'L') {
    return `L ${svgPoint(segment, scale)}`;
  }
  if (segment.type === 'C') {
    return `C ${svgPoint({ x: segment.c1x, y: segment.c1y }, scale)} ${svgPoint(
      { x: segment.c2x, y: segment.c2y },
      scale,
    )} ${svgPoint(segment, scale)}`;
  }
  // Сегмент `A` уже хранит SVG-параметры (радиусы, поворот осей и флаги),
  // поэтому переносится в `A` без пересчёта через центр: так сохраняются
  // ровно те радиусы/флаги, что прошли валидацию и лежат в документе.
  return `A ${round(segment.rx * scale)} ${round(segment.ry * scale)} ${round(
    segment.rotation,
  )} ${segment.largeArc ? 1 : 0} ${segment.sweep ? 1 : 0} ${svgPoint(
    segment,
    scale,
  )}`;
}

function pathContourSvgCommands(
  contour: ScenePathContour,
  scale: number,
): string[] {
  const commands = [`M ${svgPoint(contour.start, scale)}`];
  for (const segment of contour.segments) {
    commands.push(pathSegmentSvgCommand(segment, scale));
  }
  if (contour.closed) {
    const last = contour.segments[contour.segments.length - 1];
    const end = last ? { x: last.x, y: last.y } : contour.start;
    // Замкнутый контур без пришедшего в начало последнего сегмента получает
    // явную хорду `L` перед `Z`: так же его видит ядро (`toCurveContours`).
    if (!samePoint(end, contour.start)) {
      commands.push(`L ${svgPoint(contour.start, scale)}`);
    }
    commands.push('Z');
  }
  return commands;
}

/**
 * `d` для v7-`path`: `M`, `L`, `C`, `A` по контурам, `Z` у замкнутых.
 * `filter` отбирает контуры по замкнутости — нужно рендеру смешанного
 * `path`, где замкнутые контуры заливаются, а открытые обводятся отдельно.
 */
export function pathPrimitiveToSvgD(
  primitive: ScenePathPrimitive,
  filter: SvgContourFilter = 'all',
  scale: number = SCENE_CELL_PX,
): string {
  const commands: string[] = [];
  for (const contour of primitive.contours) {
    if (filter === 'closed' && !contour.closed) continue;
    if (filter === 'open' && contour.closed) continue;
    commands.push(...pathContourSvgCommands(contour, scale));
  }
  return commands.join(' ');
}

/**
 * `d` для `arc`-примитива: дуга от `start` до `end` по часовой стрелке, а у
 * замкнутой — ещё хорда `L` в начало и `Z` (область «дуга + хорда»).
 * Углы примитива — градусы, поэтому сначала переводим их в `CurveArc`:
 * разбиение полного оборота и флаги считаются той же функцией, что у дуг
 * путей.
 */
export function arcPrimitiveToSvgD(
  primitive: SceneArcPrimitive,
  scale: number = SCENE_CELL_PX,
): string {
  const arc: CurveArc = {
    kind: 'A',
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
    rotation: 0,
    start: (primitive.start * Math.PI) / 180,
    end: (primitive.end * Math.PI) / 180,
  };
  const start = arcPointAtAngle(arc, arc.start);
  const commands = [`M ${svgPoint(start, scale)}`];
  commands.push(...arcSvgCommands(arc, undefined, scale));
  if (primitive.closed) {
    commands.push(`L ${svgPoint(start, scale)}`);
    commands.push('Z');
  }
  return commands.join(' ');
}
