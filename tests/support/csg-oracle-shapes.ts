import type { ScenePathPrimitive, ScenePrimitive } from '@/lib/scene';

import {
  arc,
  circle,
  ellipse,
  ELLIPSE_CAP_R4_R2,
  lensArea,
  lPath,
  multiCirclePath,
  polygonWithHole,
  rect,
  shapeId,
} from './csg-corpus';
import {
  AC_AREA,
  aCPath,
  blob,
  blobContour,
  HALF_BLOB_AREA,
  sCurve,
} from './csg-cubic-corpus';
import type { CubicOracleCase, LaOracleCase } from './csg-oracle';
import {
  arcTo,
  lineTo,
  pathContour,
  pathPrimitive,
  type PathContourSpec,
} from './csg-shapes';
import { mulberry32 } from './curve-corpus';

/**
 * ─── LANDMARK: CSG ORACLE SHAPES ──────────────────────────────────────────
 * Фигуры и таблицы кейсов Paper-оракула: генератор детерминированного
 * подмножества fuzz, несколько evenodd-фигур, которых нет в корпусе, и сами
 * таблицы L/A- и C-кейсов. Только тесты.
 *
 * Почему кейсы строятся, а не берутся из общего fuzz-корпуса: там касания,
 * совпадение рёбер и пустой результат — часть проверяемого контракта (§5.5),
 * а оракул сравнивает невырожденные области. Здесь дегенерации исключены
 * генератором:
 * - база — крупный `rect`/`ellipse` (L/A) или `blob`/S-полоса (C); клипы
 *   меньше и смещены не дальше клетки от центра базы, поэтому union не пуст,
 *   а difference оставляет часть базы;
 * - прямоугольники, эллипсы и blob-ы лежат на сетке 0.5, но их рёбра
 *   проверяются на совпадение с рёбрами базы и соседей (общая сторона или
 *   касание в осевой вершине = вырожденный случай); при совпадении смещение
 *   перевыбирается;
 * - дуги и L-контуры получают off-grid координаты (не кратные 0.5), поэтому
 *   не могут совпасть с осевыми рёбрами; S-полоса сдвинута на четверть клетки
 *   и не делит прямые рёбра с сеточными фигурами.
 * Семейства клипов чередуются по индексу кейса, чтобы подмножество заведомо
 * покрывало все семейства; размеры, смещения, вид операции и количество
 * операндов берутся из PRNG (`mulberry32`), seed и число кейсов задаёт тест.
 */

export interface LaOracleFuzzCase {
  id: string;
  kind: 'merge' | 'subtract';
  shapes: ScenePrimitive[];
  families: string[];
}

export interface CubicOracleFuzzCase {
  id: string;
  kind: 'merge' | 'subtract';
  shapes: ScenePrimitive[];
  families: string[];
}

// ─── Общие помощники генератора ─────────────────────────────────────────────

const OFFSETS: readonly number[] = [-1, -0.5, 0, 0.5, 1];
const EDGE_EPS = 1e-9;

/** Рёбра осевой фигуры (rect/ellipse/blob): по ним ловим совпадение границ. */
interface AxisBox {
  xEdges: number[];
  yEdges: number[];
}

function pickInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickHalf(rng: () => number, min: number, max: number): number {
  return min + pickInt(rng, 0, Math.round((max - min) * 2)) / 2;
}

function pickOffset(rng: () => number): number {
  return OFFSETS[pickInt(rng, 0, OFFSETS.length - 1)];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

/** Есть ли у новой фигуры ребро с той же координатой, что у уже стоящих. */
function hasSharedEdge(
  boxes: readonly AxisBox[],
  xEdges: readonly number[],
  yEdges: readonly number[],
): boolean {
  for (const box of boxes) {
    for (const edge of xEdges) {
      if (box.xEdges.some((other) => Math.abs(edge - other) <= EDGE_EPS)) {
        return true;
      }
    }
    for (const edge of yEdges) {
      if (box.yEdges.some((other) => Math.abs(edge - other) <= EDGE_EPS)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * L-контур off-grid: вершины сдвинуты на четверть от сетки 0.5, поэтому он не
 * делит рёбер с rect/ellipse/blob; ромб выпуклый при a, b >= 1.
 */
function offGridPathL(
  cx: number,
  cy: number,
  a: number,
  b: number,
): ScenePathPrimitive {
  return lPath([
    [cx - a - 0.25, cy - 0.25],
    [cx + 0.25, cy - b - 0.25],
    [cx + a + 0.25, cy + 0.25],
    [cx - 0.25, cy + b + 0.25],
  ]);
}

// ─── Evenodd-фигуры для табличных кейсов ────────────────────────────────────

function circleContour(
  cx: number,
  cy: number,
  radius: number,
): PathContourSpec {
  return pathContour(
    [cx + radius, cy],
    [
      arcTo(cx - radius, cy, radius, radius),
      arcTo(cx + radius, cy, radius, radius),
    ],
  );
}

/**
 * Один `path` из концентрических полных окружностей: даже радиусы — внешние
 * контуры, нечётные по порядку — дырки, третий контур — остров в дырке.
 * Проверяет evenodd-сборку операнда и разбиение острова на компонент.
 */
export function ringsPath(
  cx: number,
  cy: number,
  radii: readonly number[],
): ScenePathPrimitive {
  return pathPrimitive(
    shapeId(),
    radii.map((radius) => circleContour(cx, cy, radius)),
  );
}

/**
 * Смешанный L+C `path`: внешний L-прямоугольник [4,14]×[4,12] и C-дырка
 * kappa-blob(8,8, 2,1.5) — evenodd. Нужен для кейса «L+C path − rect».
 */
export function mixedLcPath(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    pathContour(
      [4, 4],
      [lineTo(14, 4), lineTo(14, 12), lineTo(4, 12), lineTo(4, 4)],
    ),
    blobContour(8, 8, 2, 1.5),
  ]);
}

// ─── Таблицы кейсов оракула ─────────────────────────────────────────────────

// Таблицы живут рядом с фигурами: тест-файлы остаются в пределах лимита
// 400 строк, а кейсы читаются как данные (аналогично корпусу C1/C2).

const PI = Math.PI;

/** Линза двух равных эллипсов rx=2.5, ry=1.5 со сдвигом 3 по X. */
const ELLIPSE_LENS = lensArea(2.5, 2.5, 3) * (1.5 / 2.5);

export const LA_ORACLE_CASES: readonly LaOracleCase[] = [
  {
    name: 'круг ∪ прямоугольник: центр на стороне, круг в пределах высоты → path A+5L',
    shapes: [circle(9, 7, 2), rect(9, 4.5, 4, 5)],
    spec: {
      area: 20 + 2 * PI,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 5,
      cubes: 0,
    },
  },
  {
    name: 'круг − прямоугольник: остаётся левая половина → arc 90…270',
    shapes: [circle(9, 7, 2), rect(9, 4.5, 4, 5)],
    kind: 'subtract',
    spec: {
      area: 2 * PI,
      kinds: ['arc'],
      arc: { cx: 9, cy: 7, rx: 2, ry: 2, start: 90, end: 270 },
    },
  },
  {
    name: 'прямоугольник − круг: вырез полукруга справа → path A+5L',
    shapes: [rect(9, 4.5, 4, 5), circle(9, 7, 2)],
    kind: 'subtract',
    spec: {
      area: 20 - 2 * PI,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 5,
      cubes: 0,
    },
  },
  {
    name: 'круг ∪ круг (перекрытие): path из двух A, площадь 12.5π − линза',
    shapes: [circle(7, 8, 2.5), circle(10, 8, 2.5)],
    spec: {
      area: 12.5 * PI - lensArea(2.5, 2.5, 3),
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'круг − круг (перекрытие): серп из двух A, площадь 6.25π − линза',
    shapes: [circle(7, 8, 2.5), circle(10, 8, 2.5)],
    kind: 'subtract',
    spec: {
      area: 6.25 * PI - lensArea(2.5, 2.5, 3),
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'круг ∪ круг (вложенность): внешний круг → ellipse, площадь 9π',
    shapes: [circle(8, 8, 3), circle(8, 8, 1.5)],
    spec: {
      area: 9 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 3 }],
      arcs: 0,
      lines: 0,
    },
  },
  {
    name: 'круг − круг (вложенность): кольцо из двух контуров, дырка одна',
    shapes: [circle(8, 8, 3), circle(8, 8, 1.5)],
    kind: 'subtract',
    spec: {
      area: 6.75 * PI,
      kinds: ['path'],
      pathContours: [2],
      arcs: 4,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'малый круг − большой круг: пустой результат, пустой Paper',
    shapes: [circle(8, 8, 1.5), circle(8, 8, 3)],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
  },
  {
    name: 'круг ∪ круг (отдельно, разные радиусы): две ellipse, площадь 10.25π',
    shapes: [circle(5.5, 8, 2.5), circle(16.5, 9, 2)],
    spec: {
      area: 10.25 * PI,
      kinds: ['ellipse', 'ellipse'],
      ellipses: [
        { cx: 5.5, cy: 8, rx: 2.5, ry: 2.5 },
        { cx: 16.5, cy: 9, rx: 2, ry: 2 },
      ],
    },
  },
  {
    name: 'круг − круг (отдельно): база без изменений → одна ellipse',
    shapes: [circle(5.5, 8, 2.5), circle(16.5, 9, 2)],
    kind: 'subtract',
    spec: {
      area: 6.25 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 5.5, cy: 8, rx: 2.5, ry: 2.5 }],
    },
  },
  {
    name: 'эллипс ∪ эллипс (перекрытие): path из двух A, площадь 7.5π − линза',
    shapes: [ellipse(7, 8, 2.5, 1.5), ellipse(10, 8, 2.5, 1.5)],
    spec: {
      area: 7.5 * PI - ELLIPSE_LENS,
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'эллипс − эллипс (перекрытие): серп из двух A, площадь 3.75π − линза',
    shapes: [ellipse(7, 8, 2.5, 1.5), ellipse(10, 8, 2.5, 1.5)],
    kind: 'subtract',
    spec: {
      area: 3.75 * PI - ELLIPSE_LENS,
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'эллипс − прямоугольник: остаётся дуга 60…300 → arc',
    shapes: [ellipse(9, 8, 4, 2), rect(11, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      area: 8 * PI - ELLIPSE_CAP_R4_R2,
      kinds: ['arc'],
      arc: { cx: 9, cy: 8, rx: 4, ry: 2, start: 60, end: 300 },
    },
  },
  {
    name: 'эллипс ∪ прямоугольник: отсечённый сегмент → path A+5L',
    shapes: [ellipse(9, 8, 4, 2), rect(11, 5, 4, 6)],
    spec: {
      area: 8 * PI + 24 - ELLIPSE_CAP_R4_R2,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 5,
      cubes: 0,
    },
  },
  {
    name: 'прямоугольник ∪ эллипс внутри: кривая не выходит наружу → polygon',
    shapes: [rect(4, 5, 8, 6), ellipse(8, 8, 2, 1)],
    spec: {
      area: 48,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      arcs: 0,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'прямоугольник − эллипс внутри: эллиптическая дырка → path из двух контуров',
    shapes: [rect(4, 5, 8, 6), ellipse(8, 8, 2, 1)],
    kind: 'subtract',
    spec: {
      area: 48 - 2 * PI,
      kinds: ['path'],
      pathContours: [2],
      arcs: 2,
      lines: 4,
      cubes: 0,
    },
  },
  {
    name: 'полукруг ∪ прямоугольник (перекрытие): path A+5L',
    shapes: [arc(8, 8, 2.5, 2.5, 0, 180), rect(8, 7.5, 4, 2.5)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 5,
      cubes: 0,
    },
  },
  {
    name: 'полукруг − прямоугольник: дуга и три прямых → path A+3L',
    shapes: [arc(8, 8, 2.5, 2.5, 0, 180), rect(8, 7.5, 4, 2.5)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 3,
      cubes: 0,
    },
  },
  {
    name: 'дуга ∪ дуга (перекрытие): три A и две прямые, без дырок',
    shapes: [arc(7, 8, 2.5, 2.5, 0, 180), arc(10, 8, 2, 2, 90, 270)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 3,
      lines: 2,
      cubes: 0,
    },
  },
  {
    name: 'дуга − дуга (перекрытие): две A и отрезок → path A+1L',
    shapes: [arc(7, 8, 2.5, 2.5, 0, 180), arc(10, 8, 2, 2, 90, 270)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 1,
      cubes: 0,
    },
  },
  {
    name: 'полигон с дыркой ∪ прямоугольник снаружи: дырка цела → polygon 8+1',
    shapes: [polygonWithHole(), rect(9, 4.5, 4, 3)],
    spec: {
      area: 57,
      kinds: ['polygon'],
      polygon: { points: 8, holes: 1 },
      arcs: 0,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'полигон с дыркой ∪ прямоугольник в дырке: дырка становится L-образной',
    shapes: [polygonWithHole(), rect(7, 7, 4, 2)],
    spec: {
      area: 51,
      kinds: ['polygon'],
      polygon: { points: 8, holes: 1 },
      arcs: 0,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'прямоугольник − path из четырёх окружностей: четыре круглые дырки',
    shapes: [
      rect(2, 2, 12, 8),
      multiCirclePath(
        [
          [4, 4],
          [8, 4],
          [12, 4],
          [4, 8],
        ],
        0.75,
      ),
    ],
    kind: 'subtract',
    spec: {
      area: 96 - 2.25 * PI,
      kinds: ['path'],
      pathContours: [5],
      arcs: 8,
      lines: 4,
      cubes: 0,
    },
  },
  {
    name: 'замкнутая стена-path ∪ прямоугольник: стена как область → polygon 8',
    shapes: [
      lPath(
        [
          [4, 3],
          [12, 3],
          [12, 9],
          [4, 9],
        ],
        { role: 'wall' },
      ),
      rect(10, 5, 5, 3),
    ],
    spec: {
      area: 57,
      kinds: ['polygon'],
      polygon: { points: 8, holes: 0 },
      arcs: 0,
      lines: 0,
      cubes: 0,
    },
  },
  {
    name: 'кольцо с островом (evenodd path) ∪ прямоугольник: 3 компоненты, 1 дырка',
    shapes: [ringsPath(8, 8, [3, 1.5, 0.5]), rect(12, 5, 4, 5)],
    spec: {
      area: 7 * PI + 20,
      kinds: ['path', 'polygon', 'ellipse'],
      pathContours: [2],
      arcs: 4,
      lines: 0,
      cubes: 0,
      polygon: { points: 4, holes: 0 },
      ellipses: [{ cx: 8, cy: 8, rx: 0.5, ry: 0.5 }],
      arcPrimitives: 0,
      polygonPrimitives: 1,
      ellipsePrimitives: 1,
      pathPrimitives: 1,
    },
  },
  {
    name: 'N=3: дуга ∪ прямоугольник ∪ эллипс → один path, без дырок',
    shapes: [
      arc(8, 8, 2.5, 2.5, 0, 180),
      rect(8, 7.5, 4, 3.5),
      ellipse(11, 10, 2, 1.5),
    ],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 2,
      lines: 6,
      cubes: 0,
    },
  },
  {
    name: 'N=3: прямоугольник − круг − эллипс (явная база) → path 3 контура, 2 дырки',
    shapes: [circle(6.5, 8, 1), ellipse(11, 8, 2, 1.5), rect(4, 4, 10, 8)],
    kind: 'subtract',
    base: 2,
    spec: {
      area: 80 - 4 * PI,
      kinds: ['path'],
      pathContours: [3],
      arcs: 4,
      lines: 4,
      cubes: 0,
    },
  },
];

export const CUBIC_ORACLE_CASES: readonly CubicOracleCase[] = [
  {
    name: 'blob ∪ прямоугольник по краю → path C+L, C сохраняется',
    shapes: [blob(9, 7, 3, 2), rect(10, 4.5, 4, 6)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      lines: 5,
      arcs: 0,
    },
  },
  {
    name: 'blob − прямоугольник по краю → C-срез и хорда',
    shapes: [blob(9, 7, 3, 2), rect(10, 4.5, 4, 6)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 4,
      minCubes: 4,
      lines: 1,
      arcs: 0,
    },
  },
  {
    name: 'blob ∪ blob (перекрытие) → один path из C, подкуски обеих кубик',
    shapes: [blob(7, 8, 3, 2), blob(10, 8, 3, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 8,
      minCubes: 6,
      arcs: 0,
    },
  },
  {
    name: 'blob − blob (перекрытие) → серп из C, подкуски обеих кубик',
    shapes: [blob(7, 8, 3, 2), blob(10, 8, 3, 2)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 6,
      minCubes: 4,
      arcs: 0,
    },
  },
  {
    name: 'S-полоса − прямоугольник по краю: C-дуга, вертикаль и два L',
    shapes: [sCurve(1, 0.5), rect(10, 4, 4, 4)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      lines: 3,
      arcs: 0,
    },
  },
  {
    name: 'A+C path ∪ эллипс внутри → C+A без изменений, площадь 4.5π+19.8',
    shapes: [aCPath(9, 8), ellipse(9, 8, 2, 1.5)],
    spec: {
      area: AC_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 1,
      minCubes: 1,
      arcs: 1,
      lines: 0,
    },
  },
  {
    name: 'A+C path − круг внутри → внешний C+A и круглая A-дырка',
    shapes: [aCPath(9, 8), circle(9, 8, 2)],
    kind: 'subtract',
    spec: {
      area: AC_AREA - 4 * PI,
      kinds: ['path'],
      pathContours: [2],
      cubes: 1,
      minCubes: 1,
      arcs: 3,
      lines: 0,
    },
  },
  {
    name: 'A+C path ∪ круг по выступу → C и A обеих фигур, без дырок',
    shapes: [aCPath(9, 8), circle(12.5, 8, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      cubes: 2,
      minCubes: 1,
      arcs: 2,
      lines: 0,
    },
  },
  {
    name: 'смешанный L+C path − прямоугольник: L-контур и C-дырка → path 2 контура',
    shapes: [mixedLcPath(), rect(12, 5, 4, 6)],
    kind: 'subtract',
    spec: {
      area: 68 - HALF_BLOB_AREA,
      kinds: ['path'],
      pathContours: [2],
      cubes: 4,
      minCubes: 4,
      lines: 8,
      arcs: 0,
    },
  },
];

// ─── Общие шаги генераторов ──────────────────────────────────────────────────

type AxisFamily = 'rect' | 'ellipse' | 'blob';

/**
 * Поставить осевую фигуру (rect/ellipse/blob) рядом с якорем: смещение
 * выбирается из PRNG, а при совпадении ребра с уже стоящими (общая сторона
 * или касание в осевой вершине) перевыбирается. `roundHalf` для L/A-якоря на
 * сетке 0.5 ничего не меняет, а S-якорь на четверти клетки подтягивает клип к
 * сетке, где его рёбра заведомо не совпадут с рёбрами S-полосы.
 */
function placeAxisShape(
  rng: () => number,
  family: AxisFamily,
  anchorX: number,
  anchorY: number,
  boxes: AxisBox[],
): ScenePrimitive | null {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const dx = pickOffset(rng);
    const dy = pickOffset(rng);
    if (family === 'rect') {
      const w = pickInt(rng, 2, 3);
      const h = pickInt(rng, 2, 3);
      const x = roundHalf(anchorX + dx - w / 2);
      const y = roundHalf(anchorY + dy - h / 2);
      const xEdges = [x, x + w];
      const yEdges = [y, y + h];
      if (hasSharedEdge(boxes, xEdges, yEdges)) continue;
      boxes.push({ xEdges, yEdges });
      return rect(x, y, w, h);
    }
    const rx = pickHalf(rng, 1.5, 2);
    const ry = pickHalf(rng, 1.5, 2);
    const cx = roundHalf(anchorX + dx);
    const cy = roundHalf(anchorY + dy);
    const xEdges = [cx - rx, cx + rx];
    const yEdges = [cy - ry, cy + ry];
    if (hasSharedEdge(boxes, xEdges, yEdges)) continue;
    boxes.push({ xEdges, yEdges });
    return family === 'ellipse'
      ? ellipse(cx, cy, rx, ry)
      : blob(cx, cy, rx, ry);
  }
  return null;
}

/**
 * Дуга вне сетки: центр и радиусы с дробной частью, поэтому она не делит
 * рёбер и не касается сеточных фигур. Полный эллипс дуги заведомо в сетке
 * при смещениях ±1 клетка от якоря.
 */
function placeArc(
  rng: () => number,
  anchorX: number,
  anchorY: number,
): ScenePrimitive {
  const dx = pickOffset(rng);
  const dy = pickOffset(rng);
  const ax = round2(anchorX + dx + 0.07 + rng() * 0.19);
  const ay = round2(anchorY + dy + 0.07 + rng() * 0.19);
  const rx = round2(1.5 + rng() * 0.75);
  const ry = round2(1.5 + rng() * 0.75);
  const start = pickInt(rng, 0, 23) * 15;
  const sweep = pickInt(rng, 6, 12) * 15;
  return arc(ax, ay, rx, ry, start, start + sweep);
}

/** L-клип off-grid рядом с якорем: четверть клетки на вершину. */
function placePathL(
  rng: () => number,
  anchorX: number,
  anchorY: number,
  shift: number,
): ScenePrimitive {
  const dx = pickOffset(rng);
  const dy = pickOffset(rng);
  const a = pickHalf(rng, 1, 1.5);
  const b = pickHalf(rng, 1, 1.5);
  return offGridPathL(anchorX + dx + shift, anchorY + dy + shift, a, b);
}

// ─── Fuzz L/A ───────────────────────────────────────────────────────────────

const LA_FAMILIES = ['rect', 'ellipse', 'arc', 'pathL'] as const;

/** Детерминированные L/A-кейсы: 2–3 операнда, merge/subtract, без касаний. */
export function generateLaOracleFuzzCases(
  seed: number,
  count: number,
): LaOracleFuzzCase[] {
  const rng = mulberry32(seed);
  const cases: LaOracleFuzzCase[] = [];
  for (let index = 0; index < count; index += 1) {
    const kind = rng() < 0.5 ? 'merge' : 'subtract';
    const operandCount = rng() < 0.55 ? 2 : 3;
    const baseCx = pickHalf(rng, 9, 12);
    const baseCy = pickHalf(rng, 7, 9);
    const shapes: ScenePrimitive[] = [];
    const families: string[] = [];
    const boxes: AxisBox[] = [];

    // База — крупный rect/ellipse: чередуем по индексу, чтобы покрыть оба.
    if (index % 2 === 0) {
      const w = pickInt(rng, 5, 6);
      const h = pickInt(rng, 4, 5);
      const x = baseCx - w / 2;
      const y = baseCy - h / 2;
      shapes.push(rect(x, y, w, h));
      boxes.push({ xEdges: [x, x + w], yEdges: [y, y + h] });
      families.push('rect');
    } else {
      const rx = pickHalf(rng, 3, 3.5);
      const ry = pickHalf(rng, 2.5, 3);
      shapes.push(ellipse(baseCx, baseCy, rx, ry));
      boxes.push({
        xEdges: [baseCx - rx, baseCx + rx],
        yEdges: [baseCy - ry, baseCy + ry],
      });
      families.push('ellipse');
    }

    for (let position = 1; position < operandCount; position += 1) {
      // Клипы чередуются по индексу: все четыре семейства попадают в набор.
      const family =
        LA_FAMILIES[(index + (position - 1) * 2) % LA_FAMILIES.length];
      if (family === 'rect' || family === 'ellipse') {
        const placed = placeAxisShape(rng, family, baseCx, baseCy, boxes);
        if (!placed) {
          throw new Error(
            `fuzz L/A: не удалось поставить ${family} без общих рёбер`,
          );
        }
        shapes.push(placed);
        families.push(family);
        continue;
      }
      if (family === 'arc') {
        shapes.push(placeArc(rng, baseCx, baseCy));
        families.push(family);
        continue;
      }
      shapes.push(placePathL(rng, baseCx, baseCy, 0));
      families.push(family);
    }
    cases.push({
      id: `oracle-la-fuzz-${index + 1}`,
      kind,
      shapes,
      families,
    });
  }
  return cases;
}

// ─── Fuzz C ─────────────────────────────────────────────────────────────────

const CUBIC_FAMILIES = ['rect', 'ellipse', 'arc', 'pathL', 'blob'] as const;

/** Детерминированные C-кейсы: якорь blob/S, клипы всех семейств, без касаний. */
export function generateCubicOracleFuzzCases(
  seed: number,
  count: number,
): CubicOracleFuzzCase[] {
  const rng = mulberry32(seed);
  const cases: CubicOracleFuzzCase[] = [];
  for (let index = 0; index < count; index += 1) {
    const kind = rng() < 0.5 ? 'merge' : 'subtract';
    const operandCount = rng() < 0.55 ? 2 : 3;
    const shapes: ScenePrimitive[] = [];
    const families: string[] = [];
    const boxes: AxisBox[] = [];
    let anchorX: number;
    let anchorY: number;

    // Якорь — C-фигура (первый операнд, для subtract это база); blob и
    // S-полоса чередуются, чтобы подмножество проверяло оба вида C-границы.
    if (index % 2 === 0) {
      anchorX = pickHalf(rng, 9, 12);
      anchorY = pickHalf(rng, 7, 8);
      const rx = pickHalf(rng, 3, 3.5);
      const ry = pickHalf(rng, 2.5, 3);
      shapes.push(blob(anchorX, anchorY, rx, ry));
      boxes.push({
        xEdges: [anchorX - rx, anchorX + rx],
        yEdges: [anchorY - ry, anchorY + ry],
      });
      families.push('cubicBlob');
    } else {
      // Четверть клетки: прямые рёбра S-полосы (x=6+ox, 12+ox; y=7+oy) не
      // кратны 0.5 и не могут совпасть с рёбрами сеточных клипов.
      const ox = pickInt(rng, 0, 1) === 0 ? 0.25 : 0.75;
      const oy = pickInt(rng, 0, 1) === 0 ? 0.25 : 0.75;
      shapes.push(sCurve(ox, oy));
      anchorX = 9 + ox;
      anchorY = 5.7 + oy;
      families.push('cubicS');
    }

    for (let position = 1; position < operandCount; position += 1) {
      const family =
        CUBIC_FAMILIES[(index + (position - 1) * 2) % CUBIC_FAMILIES.length];
      if (family === 'rect' || family === 'ellipse' || family === 'blob') {
        const placed = placeAxisShape(rng, family, anchorX, anchorY, boxes);
        if (!placed) {
          throw new Error(
            `fuzz C: не удалось поставить ${family} без общих рёбер`,
          );
        }
        shapes.push(placed);
        families.push(family);
        continue;
      }
      if (family === 'arc') {
        shapes.push(placeArc(rng, anchorX, anchorY));
        families.push(family);
        continue;
      }
      // Сдвиг 0.13 уводит L-контур с сетки 0.5 даже при якоре на сетке.
      shapes.push(placePathL(rng, anchorX, anchorY, 0.13));
      families.push(family);
    }
    cases.push({
      id: `oracle-cubic-fuzz-${index + 1}`,
      kind,
      shapes,
      families,
    });
  }
  return cases;
}
