import type { ScenePathSegment, ScenePrimitive } from './model';

/**
 * Лимиты сцен — чистый модуль: их читает и сервер, и клиентский редактор.
 * Числа ограничивают не «красоту», а размер JSON: сцена остаётся обозримой
 * для бэкапа, ТВ-опроса и валидации.
 */
export const SCENE_LIMITS = {
  /** Сцен на один стол. Активная — одна, остальные ждут переключения. */
  scenesPerParty: 200,
  /** Глав (объектов-контейнеров) на стол. */
  chaptersPerParty: 50,
  /** Локаций на стол. */
  locationsPerParty: 30,
  /** Сцен в одной локации: обзор не должен разрастаться. */
  scenesPerLocation: 20,
  /** Холст локации в клетках: 8…480; пресеты — 48×32 и 72×48. */
  locationCanvasMin: 8,
  locationCanvasMax: 480,
  /** Название главы/локации. */
  chapterNameChars: 80,
  locationNameChars: 80,
  /** Примитивов (фигуры и метки) в сцене. */
  primitivesPerScene: 300,
  /** Токенов (PC/NPC/враг) в сцене. */
  tokensPerScene: 64,
  /** Переходов (порталов) в сцене: больше — обзор переходов не помещается. */
  portalsPerScene: 20,
  /** Точек в контуре одного полигона/линии (в v7 path — см. segments). */
  pointsPerPrimitive: 64,
  /** Сегментов в одном `path` (суммарно по всем контурам). */
  pathSegmentsPerPrimitive: 256,
  /** Контуров в одном `path`. */
  pathContoursPerPrimitive: 32,
  /** Меньше двух точек — не линия и не полигон. */
  minPointsPerPrimitive: 2,
  /** Замкнутый контур (полигон, дырка, closed path) — минимум три точки. */
  minPointsPerClosedPrimitive: 3,
  /** Сумма точек всех контуров: ограничивает файл и рендер. */
  totalPointsPerScene: 600,
  /** Название сцены, подпись зоны и метка токена. */
  nameChars: 80,
  labelChars: 80,
  /** Сетка: 4…24 колонок и 4…24 строк (по умолчанию сцена 24×16). */
  gridMinCols: 4,
  gridMaxCols: 24,
  gridMinRows: 4,
  gridMaxRows: 24,
  /** Размер клетки в единицах `unit` (5 футов, 2 метра). */
  cellSizeMin: 1,
  cellSizeMax: 100,
  /** Прозрачность: 0.05…1. */
  opacityMin: 0.05,
  opacityMax: 1,
  /** Размер текста метки: 0.5…3. */
  labelSizeMin: 0.5,
  labelSizeMax: 3,
  /** Интервал пунктира: 1…10 толщин линии. */
  dashSpacingMin: 1,
  dashSpacingMax: 10,
  /** Толщина линии в клетках: 0.1…2; редактор шагает по 0.05. */
  strokeWidthMin: 0.1,
  strokeWidthMax: 2,
  /** Ручные виталии токена: 0…9999, максимум ≥ 1. */
  manualVitalsMax: 9999,
  /** Байты файла одной сцены. */
  sceneFileBytes: 1024 * 1024,
} as const;

const BUDGET_POINT_EPS = 1e-6;

function lastSegmentEndpoint(segment: ScenePathSegment): {
  x: number;
  y: number;
} {
  return { x: segment.x, y: segment.y };
}

/**
 * Вклад примитива в бюджет точек сцены (D12). Один расчёт для сервера,
 * `scenePointCount` и data:upgrade:
 * - `rect`/`ellipse` — 4; `polygon`/`polyline` — по точкам (дырки тоже);
 * - `arc` — 1 (параметрическая дуга не хранит точек);
 * - v7 `path` — якоря + 2×A-сегменты: старт контура и конец каждого сегмента
 *   считаются якорями, замыкающий конец, совпавший со стартом, второй раз не
 *   считается; контрольные точки `C` не считаются (иначе миграция v6 с 600
 *   anchors дала бы ~1800 и была бы отвергнута). Для v6-path с n опорными
 *   точками миграция даёт ровно n: открытый — 1+(n−1), замкнутый —
 *   1+n−1 (последний конец равен старту).
 * - `label` — 0.
 */
export function countPrimitivePoints(primitive: ScenePrimitive): number {
  switch (primitive.kind) {
    case 'label':
      return 0;
    case 'rect':
    case 'ellipse':
      return 4;
    case 'polygon':
      return (
        primitive.points.length +
        (primitive.holes ?? []).reduce((sum, ring) => sum + ring.length, 0)
      );
    case 'polyline':
      return primitive.points.length;
    case 'arc':
      return 1;
    case 'path': {
      let total = 0;
      for (const contour of primitive.contours) {
        const { segments, closed, start } = contour;
        let anchors = 1 + segments.length;
        if (closed && segments.length > 0) {
          const end = lastSegmentEndpoint(segments[segments.length - 1]);
          if (
            Math.hypot(end.x - start.x, end.y - start.y) <= BUDGET_POINT_EPS
          ) {
            anchors -= 1;
          }
        }
        const arcs = segments.reduce(
          (sum, segment) => sum + (segment.type === 'A' ? 1 : 0),
          0,
        );
        total += anchors + 2 * arcs;
      }
      return total;
    }
  }
}

/** Суммарный бюджет точек сцены: та же формула, что у серверной валидации. */
export function countScenePoints(
  primitives: readonly ScenePrimitive[],
): number {
  let total = 0;
  for (const primitive of primitives) {
    total += countPrimitivePoints(primitive);
  }
  return total;
}
