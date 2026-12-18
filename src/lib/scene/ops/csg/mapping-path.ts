import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../../limits';
import type {
  ScenePathContour,
  ScenePathSegment,
  ScenePoint,
  SceneShapePrimitive,
} from '../../model';
import {
  arcPointAtAngle,
  arcSweep,
  canonicalizeArc,
  CURVE_EPS,
  segmentStart,
  splitSegmentAtParams,
  svgArcCenter,
  type CurveArc,
  type CurveLoop,
  type CurveSegment,
} from '../curve';
import {
  cubicControlsInMargin,
  mergeCubicLoop,
  rotateLoopToMinVertex,
} from './mapping-cubic';
import type { PreparedComponent, PrimitiveStyle } from './mapping-geometry';
import type { CsgFailure, CsgFailureReason, CsgMapOptions } from './types';

/**
 * ─── LANDMARK: CSG MAPPING PATH ───────────────────────────────────────────
 * `path`-часть маппинга CSG: строгие L/A/C-сегменты, канон осей мировых дуг
 * (`rx ≥ ry`, поворот в `[0, 180)`), деление почти полных дуг, слияние
 * C-половин и сборка контуров дажеodd. Вынесена из `mapping-geometry.ts`,
 * чтобы тот остался в бюджете; модуль внутренний — снаружи импортируют
 * `mapCsgComponents` из `mapping.ts`.
 *
 * Почему канон осей здесь, а не в ядре: SVD мировых дуг даёт
 * `rotation ∈ (−π, π]`, а слияние дуг в `loops.ts` — кадр `[0, π/2)` с
 * переставленными осями; SVG-A принимает любой поворот, но строгий вид
 * результата требует `rx ≥ ry` и поворота в `[0, 180)`.
 */

type MapGrid = CsgMapOptions['grid'];

function failure(reason: CsgFailureReason, message: string): CsgFailure {
  return { ok: false, reason, message };
}

function pointDistance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointInGrid(point: ScenePoint, grid: MapGrid): boolean {
  return (
    point.x >= 0 && point.x <= grid.cols && point.y >= 0 && point.y <= grid.rows
  );
}

/**
 * Допуск габарита полного эллипса A — ровно как `FULL_ELLIPSE_EPS` у
 * strict-валидатора: маппинг обязан предсказывать вердикт парсера.
 */
const FULL_ELLIPSE_GRID_EPS = 1e-9;

/**
 * Почти полный оборот в `path` делим на две полудуги: на дуге почти 2π
 * хорда вырождается, и SVG-A восстанавливает центр неустойчиво.
 */
const NEAR_FULL_ARC_GAP = 1e-4;

/**
 * Канон осей для `path A`: `rx ≥ ry`, поворот в `[0, 180)`. Мировые дуги
 * приходят из SVD (`rx = σ1 ≥ σ2 = ry`, `rotation ∈ (−π, π]`), а слияние дуг в
 * `loops.ts` — в кадре `[0, π/2)`; `canonicalizeArc` сводит эллипс к одному
 * кадру, после чего оставшаяся перестановка осей добавляет π/2. Концы,
 * `largeArc` и `sweep` при этом не меняются: тот же эллипс и тот же обход.
 */
function canonicalArcAxes(arc: CurveArc): {
  rx: number;
  ry: number;
  rotation: number;
} {
  const canonical = canonicalizeArc(arc);
  let rx = canonical.rx;
  let ry = canonical.ry;
  let rotation = canonical.rotation;
  if (rx < ry) {
    rx = canonical.ry;
    ry = canonical.rx;
    rotation += Math.PI / 2;
  }
  // Шум на точных 0°/180° иначе давал бы rotation ≈ 180 — вне канона.
  if (rotation <= CURVE_EPS.angle || rotation >= Math.PI - CURVE_EPS.angle) {
    rotation = 0;
  }
  return { rx, ry, rotation };
}

/**
 * Допуск обратного чтения A: конец нормализуется к `start` в пределах
 * `CURVE_EPS.point`; большее отклонение — отказ, а не подмена эллипса.
 */
const ARC_ROUNDTRIP_EPS = 2 * CURVE_EPS.point;

// ─── Path ───────────────────────────────────────────────────────────────────

/**
 * Полный эллипс A-сегмента в сетке — та же формула, что у strict-валидатора
 * (`arcFullEllipseInGrid`): габарит повёрнутого эллипса по полуосям, допуск
 * только на тригонометрию. Для A-сегмента `path` полный эллипс обязан лежать
 * в сетке, поэтому маппинг проверяет восстановленную дугу, а не исходную.
 */
function arcFullEllipseInGrid(arc: CurveArc, grid: MapGrid): boolean {
  const cos = Math.cos(arc.rotation);
  const sin = Math.sin(arc.rotation);
  const halfWidth = Math.hypot(arc.rx * cos, arc.ry * sin);
  const halfHeight = Math.hypot(arc.rx * sin, arc.ry * cos);
  return (
    arc.cx - halfWidth >= -FULL_ELLIPSE_GRID_EPS &&
    arc.cx + halfWidth <= grid.cols + FULL_ELLIPSE_GRID_EPS &&
    arc.cy - halfHeight >= -FULL_ELLIPSE_GRID_EPS &&
    arc.cy + halfHeight <= grid.rows + FULL_ELLIPSE_GRID_EPS
  );
}

/** Насколько восстановленная по SVG-параметрам дуга отошла от исходной. */
function arcDeviation(original: CurveArc, reconstructed: CurveArc): number {
  let deviation = 0;
  for (const t of [0.25, 0.5, 0.75]) {
    const expected = arcPointAtAngle(
      original,
      original.start + arcSweep(original) * t,
    );
    const actual = arcPointAtAngle(
      reconstructed,
      reconstructed.start + arcSweep(reconstructed) * t,
    );
    deviation = Math.max(deviation, pointDistance(expected, actual));
  }
  return deviation;
}

/**
 * Подготовка сегментов к `path`: одиночный A/C и почти полная дуга делятся
 * S0-разбиением (closed-контуру нужно ≥2 сегментов, SVG-A с почти нулевой
 * хордой не восстанавливается); соседние C-половины одного кубика сливаются
 * точным обратным de Casteljau (иначе лишние сегменты съедают лимит 256);
 * остальное переносится 1:1. Слияние уменьшает длину на один, поэтому
 * замкнувшаяся в один C петля снова делится пополам.
 */
function prepareLoopSegments(
  segments: readonly CurveSegment[],
  grid: MapGrid,
): { ok: true; segments: CurveSegment[] } | CsgFailure {
  if (segments.length === 0) {
    return failure('degenerate', 'пустой контур');
  }
  if (segments.length === 1) {
    const only = segments[0];
    if (only.kind === 'L') {
      return failure('degenerate', 'замкнутый L-контур вырожден');
    }
    const split = splitSegmentAtParams(only, [0.5]);
    if (split.length < 2) {
      return failure('degenerate', 'не удалось разбить замкнутый сегмент');
    }
    // Половина кубика могла оказаться левее исходного старта: канонический
    // старт обязан быть минимальной вершиной, иначе результат зависит от
    // того, где S0 начал сборку петли.
    return { ok: true, segments: rotateLoopToMinVertex(split) };
  }
  const prepared: CurveSegment[] = [];
  for (const segment of segments) {
    if (
      segment.kind === 'A' &&
      Math.PI * 2 - Math.abs(arcSweep(segment)) <= NEAR_FULL_ARC_GAP
    ) {
      const split = splitSegmentAtParams(segment, [0.5]);
      if (split.length < 2) {
        return failure('degenerate', 'не удалось разбить почти полную дугу');
      }
      for (const part of split) prepared.push(part);
      continue;
    }
    prepared.push(segment);
  }
  const merged = mergeCubicLoop(prepared, grid);
  if (merged.length === 1) {
    const split = splitSegmentAtParams(merged[0], [0.5]);
    if (split.length < 2) {
      return failure('degenerate', 'не удалось разбить замкнутый сегмент');
    }
    return { ok: true, segments: rotateLoopToMinVertex(split) };
  }
  return { ok: true, segments: rotateLoopToMinVertex(merged) };
}

/**
 * Один сегмент `path`: `previous` — его начало, `end` — начало следующего
 * сегмента или `start` контура. Конец последнего сегмента нормализуется к
 * ровному `start`, чтобы контур был замкнут явно (бюджет не считает его дважды).
 */
function pathSegment(
  segment: CurveSegment,
  previous: ScenePoint,
  end: ScenePoint,
  grid: MapGrid,
): { ok: true; segment: ScenePathSegment } | CsgFailure {
  if (segment.kind === 'L') {
    if (!(pointDistance(previous, end) > CURVE_EPS.point)) {
      return failure('degenerate', 'нулевой L-сегмент контура');
    }
    return { ok: true, segment: { type: 'L', x: end.x, y: end.y } };
  }
  if (segment.kind === 'C') {
    // Контрольные точки C в v7: запас `2 × max(cols, rows)` — общий с
    // валидатором и слиянием, иначе слияние могло бы выдать reject-кубик.
    if (!cubicControlsInMargin(segment, grid)) {
      return failure(
        'degenerate',
        'контрольная точка C вне допустимого запаса сетки',
      );
    }
    return {
      ok: true,
      segment: {
        type: 'C',
        c1x: segment.c1.x,
        c1y: segment.c1.y,
        c2x: segment.c2.x,
        c2y: segment.c2.y,
        x: end.x,
        y: end.y,
      },
    };
  }
  // A: параметры SVG из дуги ядра, затем обратное чтение тем же svgArcCenter,
  // которым пользуется валидатор и адаптер, — маппинг не имеет права выдать
  // A, который парсер прочитает как другую дугу или отвергнет.
  if (!(pointDistance(previous, end) > CURVE_EPS.point)) {
    return failure('degenerate', 'нулевой A-сегмент контура');
  }
  const sweep = arcSweep(segment);
  const largeArc = Math.abs(sweep) > Math.PI;
  const sweepFlag = sweep > 0;
  const axes = canonicalArcAxes(segment);
  const rotation = (axes.rotation * 180) / Math.PI;
  const reconstructed = svgArcCenter(
    previous,
    axes.rx,
    axes.ry,
    rotation,
    largeArc,
    sweepFlag,
    end,
  );
  if (!reconstructed) {
    return failure('degenerate', 'A-сегмент не воспроизводится параметрами');
  }
  if (!arcFullEllipseInGrid(reconstructed, grid)) {
    return failure('degenerate', 'полный эллипс A-сегмента вне сетки');
  }
  if (arcDeviation(segment, reconstructed) > ARC_ROUNDTRIP_EPS) {
    return failure('degenerate', 'A-сегмент не воспроизводится точно');
  }
  return {
    ok: true,
    segment: {
      type: 'A',
      rx: axes.rx,
      ry: axes.ry,
      rotation,
      largeArc,
      sweep: sweepFlag,
      x: end.x,
      y: end.y,
    },
  };
}

/**
 * Дуга, которую SVG-параметры воспроизводят неточно, делится пополам, пока
 * не станет устойчивой. Причина — полудуга и почти полный оборот: хорда
 * близка к диаметру, и малейший шум концов даёт заметный сдвиг центра
 * (обратная задача SVG F.6.5 плохо обусловлена). Дробление точное (тот же
 * эллипс и sweep), поэтому форма не меняется, а сегментов добавляется
 * столько, сколько нужно, чтобы strict-валидатор принял результат.
 */
function expandArcs(
  segments: CurveSegment[],
  grid: MapGrid,
): { ok: true; segments: CurveSegment[] } | CsgFailure {
  const list = [...segments];
  let index = 0;
  while (index < list.length) {
    const segment = list[index];
    if (segment.kind !== 'A' || Math.abs(arcSweep(segment)) <= Math.PI / 2) {
      index += 1;
      continue;
    }
    const next =
      index + 1 < list.length
        ? segmentStart(list[index + 1])
        : segmentStart(list[0]);
    const check = pathSegment(segment, segmentStart(segment), next, grid);
    if (check.ok) {
      index += 1;
      continue;
    }
    const halves = splitSegmentAtParams(segment, [0.5]);
    if (halves.length < 2) return check;
    list.splice(index, 1, ...halves);
    // index не сдвигаем: проверяем первую половину; при необходимости она
    // разделится ещё раз (глубина ограничена |sweep| ≤ 2π).
  }
  return { ok: true, segments: list };
}

function pathContour(
  loop: CurveLoop,
  grid: MapGrid,
): { ok: true; contour: ScenePathContour } | CsgFailure {
  const prepared = prepareLoopSegments(
    rotateLoopToMinVertex(loop.segments),
    grid,
  );
  if (!prepared.ok) return prepared;
  const expanded = expandArcs(prepared.segments, grid);
  if (!expanded.ok) return expanded;
  const segments = expanded.segments;
  if (segments.length < 2) {
    return failure('degenerate', 'замкнутый контур короче двух сегментов');
  }
  const vertices = segments.map((segment) => segmentStart(segment));
  const start = vertices[0];
  for (const vertex of vertices) {
    if (!pointInGrid(vertex, grid)) {
      return failure('degenerate', 'контур выходит за сетку');
    }
  }
  const built: ScenePathSegment[] = [];
  for (let index = 0; index < segments.length; index += 1) {
    const next = index + 1 < segments.length ? vertices[index + 1] : start;
    const result = pathSegment(segments[index], vertices[index], next, grid);
    if (!result.ok) return result;
    built.push(result.segment);
  }
  return {
    ok: true,
    contour: {
      closed: true,
      start: { x: start.x, y: start.y },
      segments: built,
    },
  };
}

/**
 * `path` — всё, что не выразилось строгим polygon/ellipse/arc: внешняя петля
 * и дырки становятся замкнутыми контурами `evenodd` (дырки — обычные
 * контуры), по одному примитиву на компонент. Лимиты v7 (контуры ≤32,
 * сегменты ≤256) проверяются до возврата; не влезло — `limit`, без
 * прореживания и деления на части.
 */
export function buildPath(
  component: PreparedComponent,
  grid: MapGrid,
  style: PrimitiveStyle,
): { ok: true; primitive: SceneShapePrimitive } | CsgFailure {
  const loops: CurveLoop[] = [component.outer, ...component.holes];
  if (loops.length > SCENE_LIMITS.pathContoursPerPrimitive) {
    return failure(
      'limit',
      `path: контуров ${loops.length} больше ${SCENE_LIMITS.pathContoursPerPrimitive}`,
    );
  }
  const contours: ScenePathContour[] = [];
  let segmentCount = 0;
  for (const loop of loops) {
    const result = pathContour(loop, grid);
    if (!result.ok) return result;
    contours.push(result.contour);
    segmentCount += result.contour.segments.length;
  }
  if (segmentCount > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    return failure(
      'limit',
      `path: сегментов ${segmentCount} больше ${SCENE_LIMITS.pathSegmentsPerPrimitive}`,
    );
  }
  return {
    ok: true,
    primitive: {
      id: newScenePrimitiveId(),
      kind: 'path',
      ...style,
      fillRule: 'evenodd',
      contours,
    },
  };
}
