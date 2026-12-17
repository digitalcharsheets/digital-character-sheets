import { expect } from 'vitest';

import {
  booleanComponents,
  CSG_EPS,
  CURVE_EPS,
  curveComponentsArea,
  curveLoopSignedArea,
  segmentEnd,
  segmentStart,
  type CsgResult,
  type CurveBounds,
  type CurveSegment,
  type SceneArcPrimitive,
  type SceneLabelPrimitive,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CSG TEST SHAPES ────────────────────────────────────────────
 * Общие фигуры, аналитические ожидания и проверки результата CSG. Только
 * тесты: в рантайм и корпус не входит.
 *
 * Билдеры отдают готовые примитивы сцены v7 (id + роль + прозрачность +
 * геометрия), а не мировые сегменты: ядро CSG принимает примитивы и само
 * нормализует их через адаптеры, поэтому тест обязан проверять именно этот
 * путь. Проверки в конце файла (`expectCsgShape` и т.п.) читают результат
 * через публичный `@/lib/scene`; цикла нет — фасад сцены о тестах не знает.
 *
 * Ожидания площадей — замкнутые формулы (πr², πab, линза двух окружностей,
 * прямоугольник), а не числа, снятые с реализации.
 */

/** Точка в координатах сцены: клетки, шаг сетки 0.5. */
export type XY = readonly [number, number];

/** Вершины квадрата 4×4 от (0,0) — общий шаблон фигур в тестах CSG. */
export const CSG_SQUARE_POINTS: readonly XY[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

/** Вершины «банта» [0,4]² с самопересечением в (2,2): evenodd — два треугольника. */
export const CSG_BOW_POINTS: readonly XY[] = [
  [0, 0],
  [4, 4],
  [4, 0],
  [0, 4],
];

/** Общие поля стиля примитива; id передаётся первым аргументом билдера. */
export interface ShapeOptions {
  role?: ScenePrimitiveRole;
  opacity?: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
}

export const TAU = Math.PI * 2;

function point([x, y]: XY): ScenePoint {
  return { x, y };
}

interface ShapeBaseFields {
  id: string;
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
}

function shapeBase(id: string, options: ShapeOptions): ShapeBaseFields {
  // Необязательные поля не кладём в объект как undefined: strict-валидация
  // сцены и сравнение JSON не должны видеть лишних ключей.
  return {
    id,
    role: options.role ?? 'floor',
    opacity: options.opacity ?? 1,
    ...(options.label !== undefined ? { label: options.label } : {}),
    ...(options.dash !== undefined ? { dash: options.dash } : {}),
    ...(options.dashSpacing !== undefined
      ? { dashSpacing: options.dashSpacing }
      : {}),
    ...(options.groupId !== undefined ? { groupId: options.groupId } : {}),
  };
}

// ─── Примитивы сцены ────────────────────────────────────────────────────────

/** Прямоугольник `rect`: вершины на 0.5-сетке, если переданы такие координаты. */
export function rectPrimitive(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  options: ShapeOptions = {},
): SceneShapePrimitive {
  return { ...shapeBase(id, options), kind: 'rect', x, y, w, h };
}

/** Эллипс `ellipse` с осями по осям координат. */
export function ellipsePrimitive(
  id: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options: ShapeOptions = {},
): SceneShapePrimitive {
  return { ...shapeBase(id, options), kind: 'ellipse', cx, cy, rx, ry };
}

/** Круг — эллипс с равными полуосями (`ellipse` на 0.5-сетке). */
export function circlePrimitive(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  options: ShapeOptions = {},
): SceneShapePrimitive {
  return ellipsePrimitive(id, cx, cy, radius, radius, options);
}

export interface ArcOptions extends ShapeOptions {
  /** По умолчанию true: для CSG нужна область «дуга + хорда». */
  closed?: boolean;
  /** Толщина открытой дуги; у закрытой запрещена валидатором. */
  width?: number;
}

/**
 * Дуга `arc` в градусах: 0° = +X, положительное направление — по часовой
 * стрелке в экранных координатах. Замкнутая по умолчанию даёт область
 * «дуга + хорда».
 */
export function arcPrimitive(
  id: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  options: ArcOptions = {},
): SceneArcPrimitive {
  const closed = options.closed ?? true;
  return {
    ...shapeBase(id, options),
    kind: 'arc',
    cx,
    cy,
    rx,
    ry,
    start,
    end,
    closed,
    ...(!closed && options.width !== undefined ? { width: options.width } : {}),
  };
}

export interface PolygonOptions extends ShapeOptions {
  /** Внутренние кольца (дырки) — точки в любом порядке обхода: evenodd. */
  holes?: readonly (readonly XY[])[];
}

/** Полигон с необязательными дырками; вершины — как переданы (0.5-сетка). */
export function polygonPrimitive(
  id: string,
  points: readonly XY[],
  options: PolygonOptions = {},
): SceneShapePrimitive {
  const holes = (options.holes ?? []).map((ring) => ring.map(point));
  return {
    ...shapeBase(id, options),
    kind: 'polygon',
    points: points.map(point),
    ...(holes.length > 0 ? { holes } : {}),
  };
}

/** Полилиния (не операнд CSG): для проверок `invalid_operands`. */
export function polylinePrimitive(
  id: string,
  points: readonly XY[],
  options: ShapeOptions = {},
): SceneShapePrimitive {
  return {
    ...shapeBase(id, options),
    kind: 'polyline',
    points: points.map(point),
  };
}

/** Метка (не операнд CSG): для проверок `invalid_operands`. */
export function labelPrimitive(
  id: string,
  x: number,
  y: number,
  text: string,
  options: ShapeOptions = {},
): SceneLabelPrimitive {
  return {
    id,
    kind: 'label',
    x,
    y,
    text,
    opacity: options.opacity ?? 1,
    ...(options.groupId !== undefined ? { groupId: options.groupId } : {}),
  };
}

// ─── path: L/A-сегменты ─────────────────────────────────────────────────────

/** `path`-сегмент L в точку `(x, y)`. */
export function lineTo(x: number, y: number): ScenePathSegment {
  return { type: 'L', x, y };
}

export interface PathArcOptions {
  /** Поворот осей эллипса в градусах (SVG-семантика). */
  rotation?: number;
  largeArc?: boolean;
  /** true — положительное направление (по часовой в экранных координатах). */
  sweep?: boolean;
}

/** `path`-сегмент A (SVG-дуга) из текущей точки в `(x, y)`. */
export function arcTo(
  x: number,
  y: number,
  rx: number,
  ry: number,
  options: PathArcOptions = {},
): ScenePathSegment {
  return {
    type: 'A',
    rx,
    ry,
    rotation: options.rotation ?? 0,
    largeArc: options.largeArc ?? false,
    sweep: options.sweep ?? true,
    x,
    y,
  };
}

/** `path`-сегмент C (кубическая Безье) в `(x, y)` с двумя контрольными точками. */
export function cubicTo(
  x: number,
  y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
): ScenePathSegment {
  return { type: 'C', c1x, c1y, c2x, c2y, x, y };
}

/** Контур path: старт, сегменты и замкнутость (по умолчанию замкнут). */
export function pathContour(
  start: XY,
  segments: readonly ScenePathSegment[],
  closed = true,
): PathContourSpec {
  return { closed, start, segments: [...segments] };
}

/** Замкнутый L-контур по вершинам: последняя точка соединяется с первой. */
export function lContour(points: readonly XY[]): PathContourSpec {
  const [first, ...rest] = points;
  return pathContour(
    first,
    rest.map(([x, y]) => lineTo(x, y)),
  );
}

export interface PathOptions extends ShapeOptions {
  /** Толщина обводки; у `path` допустима всегда (в т.ч. у замкнутого). */
  width?: number;
}

/** `path` v7 из описаний контуров L/A/C; `fillRule` всегда `evenodd`. */
export function pathPrimitive(
  id: string,
  contours: readonly PathContourSpec[],
  options: PathOptions = {},
): ScenePathPrimitive {
  return {
    ...shapeBase(id, options),
    kind: 'path',
    fillRule: 'evenodd',
    contours: contours.map((contour) => ({
      closed: contour.closed,
      start: point(contour.start),
      segments: [...contour.segments],
    })),
    ...(options.width !== undefined ? { width: options.width } : {}),
  };
}

/** Описание контура до сборки `PathContour` (удобно для литералов в тестах). */
export interface PathContourSpec {
  closed: boolean;
  start: XY;
  segments: readonly ScenePathSegment[];
}

/** Замкнутый `path` только из L-сегментов (off-grid допустим). */
export function lPathPrimitive(
  id: string,
  points: readonly XY[],
  options: PathOptions = {},
): ScenePathPrimitive {
  return pathPrimitive(id, [lContour(points)], options);
}

/** Открытый `path` из L-сегментов (не регион → `invalid_operands`). */
export function openPathPrimitive(
  id: string,
  points: readonly XY[],
  options: PathOptions = {},
): ScenePathPrimitive {
  const [first, ...rest] = points;
  const contour: PathContourSpec = {
    closed: false,
    start: first,
    segments: rest.map(([x, y]) => lineTo(x, y)),
  };
  return pathPrimitive(id, [contour], options);
}

/**
 * Полный эллипс через два A-сегмента `path`: старт в `(cx + rx, cy)` (с
 * учётом поворота осей), две полудуги в положительном направлении. Такой
 * `path` — тот же эллипс, что и примитив `ellipse`, но без 0.5-ограничения.
 */
export function ellipsePathPrimitive(
  id: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotationDeg = 0,
  options: PathOptions = {},
): ScenePathPrimitive {
  const rotation = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const start: XY = [cx + rx * cos, cy + rx * sin];
  const opposite: XY = [cx - rx * cos, cy - rx * sin];
  const contour: PathContourSpec = {
    closed: true,
    start,
    segments: [
      arcTo(opposite[0], opposite[1], rx, ry, { rotation: rotationDeg }),
      arcTo(start[0], start[1], rx, ry, { rotation: rotationDeg }),
    ],
  };
  return pathPrimitive(id, [contour], options);
}

/** Полный круг через два A-сегмента `path` (радиус не обязан быть на 0.5). */
export function circlePathPrimitive(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  options: PathOptions = {},
): ScenePathPrimitive {
  return ellipsePathPrimitive(id, cx, cy, radius, radius, 0, options);
}

// ─── Аналитические площади и точки ──────────────────────────────────────────

/** Площадь круга радиуса r. */
export function circleArea(radius: number): number {
  return Math.PI * radius * radius;
}

/** Площадь эллипса с полуосями rx, ry. */
export function ellipseArea(rx: number, ry: number): number {
  return Math.PI * rx * ry;
}

/** Площадь многоугольника по формуле шнуровки (без знака). */
export function polygonArea(points: readonly XY[]): number {
  let twice = 0;
  for (let index = 0; index < points.length; index += 1) {
    const [ax, ay] = points[index];
    const [bx, by] = points[(index + 1) % points.length];
    twice += ax * by - bx * ay;
  }
  return Math.abs(twice) / 2;
}

/**
 * Площадь пересечения (линзы) двух кругов радиусов r1, r2 с расстоянием d
 * между центрами. При d >= r1 + r2 или d <= |r1 − r2| линза вырождается в
 * точку/меньший круг: возвращается 0 или площадь меньшего круга.
 */
export function lensArea(r1: number, r2: number, d: number): number {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const a1 = (d * d + r1 * r1 - r2 * r2) / (2 * d * r1);
  const a2 = (d * d + r2 * r2 - r1 * r1) / (2 * d * r2);
  const t = Math.max(
    0,
    Math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)),
  );
  return (
    r1 * r1 * Math.acos(Math.min(1, Math.max(-1, a1))) +
    r2 * r2 * Math.acos(Math.min(1, Math.max(-1, a2))) -
    0.5 * t
  );
}

/** Площадь линзы двух равных окружностей радиуса r на расстоянии d. */
export function equalLensArea(radius: number, d: number): number {
  return lensArea(radius, radius, d);
}

/**
 * Точка на эллипсе в параметрическом угле `angleDeg` (0° = +X, по часовой в
 * экранных координатах) с поворотом осей `rotationDeg`. Нужна для проверок
 * «точка лежит на дуге/эллипсе» без обращения к ядру.
 */
export function pointOnEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleDeg: number,
  rotationDeg = 0,
): XY {
  const angle = (angleDeg * Math.PI) / 180;
  const rotation = (rotationDeg * Math.PI) / 180;
  const lx = rx * Math.cos(angle);
  const ly = ry * Math.sin(angle);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
}

// ─── Проверки результата CSG ────────────────────────────────────────────────

/** Форма результата: число компонент, число дырок, типы сегментов. */
export type CsgShapeSpec = readonly [
  components: number,
  holes: number,
  kinds: string,
];

const CSG_TOL = 1e-6;

export function expectCsgClose(actual: number, expected: number): void {
  expect(
    Math.abs(actual - expected),
    `actual ${actual}, expected ${expected}`,
  ).toBeLessThanOrEqual(CSG_TOL + 1e-9 * Math.abs(expected));
}

/** Габариты в компактном виде [minX, minY, maxX, maxY] для toEqual. */
export function csgBounds(bounds: CurveBounds): number[] {
  return [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY];
}

type CsgSuccess = Extract<CsgResult, { ok: true }>;

export function okCsg(result: CsgResult): CsgSuccess {
  if (!result.ok) throw new Error(`CSG: ${result.reason} ${result.message}`);
  return result;
}

export function csgReasonOf(result: { ok: boolean; reason?: string }): string {
  return result.ok ? 'ok' : (result.reason ?? '');
}

export function csgKinds(segments: CurveSegment[]): string {
  return [...new Set(segments.map((segment) => segment.kind))].sort().join('');
}

export function csgLoopClosed(segments: CurveSegment[]): boolean {
  return segments.every((segment, index) => {
    const end = segmentEnd(segment);
    const next = segmentStart(segments[(index + 1) % segments.length]);
    return Math.hypot(end.x - next.x, end.y - next.y) <= CURVE_EPS.point;
  });
}

/**
 * Инварианты результата (площадь = сумма компонент, ориентация «интерьер
 * слева», замкнутость петель) + форма «компоненты|дырки|типы» + площадь.
 */
export function expectCsgShape(
  result: CsgResult,
  spec: CsgShapeSpec,
  area: number,
): CsgSuccess {
  const success = okCsg(result);
  expectCsgClose(success.area, curveComponentsArea(success.components));
  for (const component of success.components) {
    expect(csgLoopClosed(component.outer.segments)).toBe(true);
    expect(curveLoopSignedArea(component.outer.segments)).toBeLessThan(
      -CSG_EPS.area,
    );
    for (const hole of component.holes) {
      expect(csgLoopClosed(hole.segments)).toBe(true);
      expect(curveLoopSignedArea(hole.segments)).toBeGreaterThan(CSG_EPS.area);
    }
  }
  expectCsgClose(success.area, area);
  const holes = success.components.reduce(
    (total, component) => total + component.holes.length,
    0,
  );
  const segments = success.components.flatMap((component) => [
    ...component.outer.segments,
    ...component.holes.flatMap((hole) => hole.segments),
  ]);
  expect(`${success.components.length}|${holes}|${csgKinds(segments)}`).toBe(
    spec.join('|'),
  );
  return success;
}

/** merge + проверка формы и площади одной строкой. */
export function expectCsgMerge(
  spec: CsgShapeSpec,
  area: number,
  ...primitives: ScenePrimitive[]
): CsgSuccess {
  return expectCsgShape(booleanComponents('merge', primitives), spec, area);
}

/** subtract + проверка формы и площади одной строкой. */
export function expectCsgSubtract(
  spec: CsgShapeSpec,
  area: number,
  ...primitives: ScenePrimitive[]
): CsgSuccess {
  return expectCsgShape(booleanComponents('subtract', primitives), spec, area);
}
