import type { ScenePoint, ScenePrimitive } from './model';
import { primitiveBounds } from './ops/edit';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderModel } from './render-model';

/**
 * ─── LANDMARK: DIORAMA PROJECTION ─────────────────────────────────────────
 * Чистая изометрическая проекция сцены для ТВ-диорамы: фиксированная камера
 * 30°, одна высота стен (константа v1), координаты — в пикселях viewBox.
 * Вход — только `SceneRenderModel` (allowlist-вид), без чтения `SceneRecord`
 * и без состояния; рендер `DioramaSvg` только раскладывает готовые точки по
 * слоям. Детерминизм: порядок примитивов сохраняется, точки округляются при
 * выводе в SVG, а не в проекции.
 */
export const DIORAMA_CELL_PX = SCENE_CELL_PX;
/** Маржа вокруг проекции, чтобы подписи и пол не упирались в край кадра. */
const VIEW_MARGIN = DIORAMA_CELL_PX * 0.35;
/** Запас под подпись объекта: текст может выходить за его проекцию. */
const LABEL_MARGIN = DIORAMA_CELL_PX * 0.9;
const ELLIPSE_STEPS = 48;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;

export interface DioramaPoint {
  x: number;
  y: number;
}

/**
 * Мировая клетка → экран диорамы. Ось X уходит вправо-вниз, Y — влево-вниз;
 * `z` поднимает точку вверх (стены/стендики на следующих этапах). Начало
 * координат — угол (0,0) сетки, поэтому bounds считаются по спроецированным
 * углам, а не по размеру сетки.
 */
export function isoProject(x: number, y: number, z = 0): DioramaPoint {
  return {
    x: (x - y) * COS30 * DIORAMA_CELL_PX,
    y: (x + y) * SIN30 * DIORAMA_CELL_PX - z * DIORAMA_CELL_PX,
  };
}

/** Проекция точки в клетках (для читаемости вызовов в рендере/тестах). */
function projectCell(point: ScenePoint, z = 0): DioramaPoint {
  return isoProject(point.x, point.y, z);
}

/** Точки пола/зоны в порядке обхода; для `label` — пусто. */
export function dioramaPrimitivePoints(
  primitive: ScenePrimitive,
): DioramaPoint[] {
  switch (primitive.kind) {
    case 'rect':
      return [
        isoProject(primitive.x, primitive.y),
        isoProject(primitive.x + primitive.w, primitive.y),
        isoProject(primitive.x + primitive.w, primitive.y + primitive.h),
        isoProject(primitive.x, primitive.y + primitive.h),
      ];
    case 'ellipse': {
      const points: DioramaPoint[] = [];
      for (let index = 0; index < ELLIPSE_STEPS; index += 1) {
        const angle = (Math.PI * 2 * index) / ELLIPSE_STEPS;
        points.push(
          isoProject(
            primitive.cx + primitive.rx * Math.cos(angle),
            primitive.cy + primitive.ry * Math.sin(angle),
          ),
        );
      }
      return points;
    }
    case 'polygon':
    case 'polyline':
      return primitive.points.map((point) => projectCell(point));
    case 'label':
      return [];
  }
}

/** Сетка пола в изометрии: все линии от края до края, один path. */
export function dioramaGridPath(cols: number, rows: number): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const segment = (a: DioramaPoint, b: DioramaPoint) =>
    `M ${round(a.x)} ${round(a.y)} L ${round(b.x)} ${round(b.y)}`;
  const parts: string[] = [];
  for (let x = 0; x <= cols; x += 1) {
    parts.push(segment(isoProject(x, 0), isoProject(x, rows)));
  }
  for (let y = 0; y <= rows; y += 1) {
    parts.push(segment(isoProject(0, y), isoProject(cols, y)));
  }
  return parts.join(' ');
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function addPoint(bounds: Bounds, point: DioramaPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

function addLabelBox(bounds: Bounds, point: DioramaPoint): void {
  // Именно две угловые точки: изменять общий bounds на ±margin на каждой
  // подписи нельзя — поля складывались бы и кадр распухал от числа меток.
  addPoint(bounds, { x: point.x - LABEL_MARGIN, y: point.y - LABEL_MARGIN });
  addPoint(bounds, { x: point.x + LABEL_MARGIN, y: point.y + LABEL_MARGIN });
}

function addPrimitiveBounds(bounds: Bounds, primitive: ScenePrimitive): void {
  if (primitive.kind === 'label') {
    addLabelBox(bounds, projectCell(primitive));
    return;
  }
  // Стены и двери этап 1 ещё не рисует; их вынос в bounds появится вместе с
  // экструзией (этап 2), чтобы кадр не менялся дважды.
  if (primitive.role === 'wall' || primitive.role === 'door') {
    if (primitive.kind === 'polyline') {
      for (const point of primitive.points)
        addPoint(bounds, projectCell(point));
    }
    return;
  }
  for (const point of dioramaPrimitivePoints(primitive))
    addPoint(bounds, point);
  if (primitive.kind === 'polygon' && primitive.holes) {
    for (const hole of primitive.holes) {
      for (const point of hole) addPoint(bounds, projectCell(point));
    }
  }
  if (primitive.label) {
    const box = primitiveBounds(primitive);
    addLabelBox(bounds, isoProject(box.x + box.w / 2, box.y + box.h / 2));
  }
}

/**
 * `viewBox` диорамы: проекция сетки и содержимого пола плюс маржа. Двери и
 * стены в этапе 1 остаются плоскими на следующих слоях, поэтому в кадр
 * добавляются только их основания. Токены в этапе 1 не рисуются; их стендики
 * расширят кадр на этапе 2.
 */
export function dioramaViewBox(scene: SceneRenderModel): string {
  const bounds: Bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
  const { cols, rows } = scene.grid;
  for (const [x, y] of [
    [0, 0],
    [cols, 0],
    [cols, rows],
    [0, rows],
  ] as const) {
    addPoint(bounds, isoProject(x, y));
  }
  for (const primitive of scene.primitives) {
    addPrimitiveBounds(bounds, primitive);
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  const x = round(bounds.minX - VIEW_MARGIN);
  const y = round(bounds.minY - VIEW_MARGIN);
  const width = round(bounds.maxX - bounds.minX + VIEW_MARGIN * 2);
  const height = round(bounds.maxY - bounds.minY + VIEW_MARGIN * 2);
  return `${x} ${y} ${width} ${height}`;
}

/** Подпись-«билборд» всегда поверх геометрии (D14). */
export function dioramaLabelAnchor(
  primitive: ScenePrimitive,
): DioramaPoint | null {
  if (primitive.kind === 'label') return projectCell(primitive);
  if (!primitive.label) return null;
  if (primitive.role === 'wall' || primitive.role === 'door') return null;
  const box = primitiveBounds(primitive);
  return isoProject(box.x + box.w / 2, box.y + box.h / 2);
}
