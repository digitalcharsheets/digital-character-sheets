import { expect } from 'vitest';

import {
  booleanComponents,
  booleanOperation,
  canBoolean,
  intersectSegments,
  mapCsgComponents,
  mergePrimitives,
  selfIntersections,
  subtractFromPrimitives,
  toCurveContours,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  arc,
  budgetOverflowCase,
  circle,
  circlePath,
  contoursLimitCase,
  csgScene,
  ellipse,
  expectAreaNear,
  expectBooleanCase,
  expectBooleanFailure,
  expectDeterministic,
  expectFailureWrappers,
  expectStrictScene,
  invalidOperandCases,
  label,
  lensArea,
  lPath,
  ORACLE_TOL,
  oracleFoldArea,
  perfScenarios,
  polygon,
  polygonWithHole,
  primitiveArea,
  primitivesArea,
  primitivesLimitCase,
  rect,
  requestFor,
  runBooleanOk,
  segmentsLimitCase,
  shapeId,
  summarizeRuns,
  timeBoolean,
  type OkRun,
} from './csg-corpus';
import {
  AC_AREA,
  aCPath,
  blob,
  BLOB_AREA,
  catmullRomPath,
  CR_AREA,
  cubicPerfScenarios,
  expectCubicCase,
  expectCubicSubpieces,
  invalidCubicOperandCases,
  S_CURVE_AREA,
  sCurve,
  type CubicSpec,
} from './csg-cubic-corpus';
import { lineLoop, mapOptions, P, single } from './csg-mapping-shapes';
import { cubicTo, lContour, pathContour, pathPrimitive } from './csg-shapes';
import { mulberry32 } from './curve-corpus';

/**
 * ─── LANDMARK: CSG STAGE 4: МАТРИЦА, FUZZ И ЗАМЕРЫ ────────────────────────
 * Общая обвязка C4: таблицы дегенераций §5.5, расширенный fuzz N=2–4 с C и
 * дырками, замеры 2/5/10 фигур L/A и C. Только тесты.
 *
 * Почему таблицы матрицы живут здесь: тест-файл ограничен 400 строками, а
 * строки матрицы — данные; проверки (strict v7, детерминизм, strict A/C,
 * оракул S0) уже реализованы в `csg-corpus.ts`/`csg-cubic-corpus.ts`, и
 * дублировать их в тесте значило бы завести второй набор проверок. Тест
 * вызывает `runMatrixCase` и добавляет только специфичные для дегенераций
 * утверждения (пустой результат, ошибки, метки/z-order, микропетли).
 *
 * Почему `primitiveArea` не годится для самопересекающихся операндов:
 * у «банта» и figure-8 signed area петель сокращается в ноль, хотя
 * evenodd-область непустая; такие кейсы сверяются с S0-оракулом
 * (`oracleFoldArea`) и явными площадями, а не `primitiveArea`.
 *
 * Почему замеры C4 перезамеряют те же сценарии, что C1/C2: отдельный файл
 * даёт единую таблицу и сверку «не деградировали» на одном прогоне; опорные
 * числа C1/C2 сняты на этом стенде 2026-12-18 и хранятся рядом с порогами.
 */

const PI = Math.PI;

// ─── Фигуры матрицы §5.5 ────────────────────────────────────────────────────

/** «Бантик» [4,8]² с самопересечением в (6,6): evenodd — два треугольника. */
export function bowtiePolygon(): SceneShapePrimitive {
  return polygon([
    [4, 4],
    [8, 8],
    [8, 4],
    [4, 8],
  ]);
}

/** «Бантик» из L-сегментов off-grid: путь, а не polygon, с тем же пересечением. */
export function bowtiePath(): ScenePathPrimitive {
  return lPath([
    [4.25, 4.25],
    [8.25, 8.25],
    [8.25, 4.25],
    [4.25, 8.25],
  ]);
}

/**
 * Figure-8 C-path: две кубические петли из (8,8) — левая и правая. В (8,8)
 * петли касаются с общей касательной; evenodd-площадь 9.6, хотя signed area
 * петель взаимно сокращается. Пересечение с прямоугольником даёт честные
 * подкуски C (`minCubes`).
 */
export function figureEightPath(): ScenePathPrimitive {
  return pathPrimitive(shapeId(), [
    pathContour(
      [8, 8],
      [cubicTo(8, 8, 4, 4, 4, 12), cubicTo(8, 8, 12, 4, 12, 12)],
    ),
  ]);
}

/** Закрытая стена-контур [4,8]²: участвует как область, роль `wall`. */
export function closedWallPath(
  options: { label?: string } = {},
): ScenePathPrimitive {
  return pathPrimitive(
    shapeId(),
    [
      lContour([
        [4, 4],
        [8, 4],
        [8, 8],
        [4, 8],
      ]),
    ],
    {
      role: 'wall',
      ...(options.label === undefined ? {} : { label: options.label }),
    },
  );
}

/** Коллинеарный polygon: strict v7 валиден, evenodd-площадь 0. */
export function collinearPolygon(): SceneShapePrimitive {
  return polygon([
    [2, 2],
    [6, 2],
    [10, 2],
  ]);
}

/**
 * Микро-треугольник off-grid: рёбра длиннее порога zero-length (~1e-6), но
 * площадь ~2e-12 < CSG_EPS.area; strict v7 проходит, операция обязана
 * отвергнуть его как нулевую область.
 */
export function microTriangle(): ScenePathPrimitive {
  return lPath([
    [2, 2],
    [2.000002, 2],
    [2.000002, 2.000002],
  ]);
}

/**
 * Пара «база − почти полный отрез»: результат — полоса шириной `delta`.
 * При delta 1e-5 полоса (4e-5) остаётся; 1e-6 — граница допуска точки →
 * `degenerate`; 1e-7 — точки сливаются, полоса схлопывается в пустой
 * результат (легальный `ok`, не ошибка). Все входы strict v7.
 */
export function microStripPair(delta: number): {
  base: ScenePathPrimitive;
  cut: ScenePathPrimitive;
} {
  return {
    base: lPath([
      [2, 2],
      [10, 2],
      [10, 6],
      [2, 6],
    ]),
    cut: lPath([
      [2 + delta, 2],
      [10, 2],
      [10, 6],
      [2 + delta, 6],
    ]),
  };
}

/**
 * Круг и off-grid круг, почти касающийся изнутри: `base − cut` — микро-выкус
 * у правого края. При delta 1e-5 выкус виден (path с A), при 1e-6/1e-7 он
 * ниже допуска и отбрасывается: результат равен исходному кругу (`ellipse`).
 */
export function microBitePair(delta: number): {
  base: SceneShapePrimitive;
  cut: ScenePathPrimitive;
} {
  return {
    base: circle(8, 8, 2),
    cut: circlePath(12 - delta, 8, 2),
  };
}

// ─── Матрица §5.5: касания, совпадения, самопересечения ────────────────────

export interface MatrixCase {
  name: string;
  shapes: ScenePrimitive[];
  kind?: 'merge' | 'subtract';
  /** Индекс базы для subtract (по умолчанию 0); 'last' — верхний операнд. */
  base?: number | 'last';
  spec: CubicSpec;
  /** Сверить площадь с S0-оракулом (для C можно задать `oracle` в spec). */
  oracle?: boolean;
  /** Строгий C: подкуски de Casteljau и `minCubes` через `expectCubicCase`. */
  cubic?: boolean;
}

function baseIndexOf(entry: MatrixCase): number {
  if (entry.base === undefined) return 0;
  return entry.base === 'last' ? entry.shapes.length - 1 : entry.base;
}

function orderedForOracle(entry: MatrixCase): ScenePrimitive[] {
  const kind = entry.kind ?? 'merge';
  if (kind !== 'subtract') return entry.shapes;
  const baseIndex = baseIndexOf(entry);
  return [
    entry.shapes[baseIndex],
    ...entry.shapes.filter((_, index) => index !== baseIndex),
  ];
}

/**
 * Прогон строки матрицы: strict v7 входа, полный набор инвариантов
 * `expectBooleanCase`/`expectCubicCase`, при `oracle` — сверка площади с
 * S0-оракулом (свёртка `booleanCurved` в порядке «база первой»).
 */
export function runMatrixCase(entry: MatrixCase): OkRun {
  const kind = entry.kind ?? 'merge';
  const baseId =
    entry.base === undefined ? undefined : entry.shapes[baseIndexOf(entry)].id;
  const scene = csgScene(entry.shapes);
  expectStrictScene(scene);
  const request = requestFor(entry.shapes, kind, baseId);
  if (entry.cubic) {
    return expectCubicCase(scene, request, {
      ...entry.spec,
      ...(entry.oracle === undefined ? {} : { oracle: entry.oracle }),
    });
  }
  const run = expectBooleanCase(scene, request, entry.spec);
  if (entry.oracle) {
    const oracle = oracleFoldArea(kind, orderedForOracle(entry));
    expect(
      oracle.ok,
      `${entry.name}: S0-оракул не собрал регион (${oracle.ok ? '' : oracle.reason})`,
    ).toBe(true);
    if (oracle.ok) {
      expectAreaNear(
        primitivesArea(run.results),
        oracle.area,
        `${entry.name} vs S0-оракул`,
        ORACLE_TOL,
      );
    }
  }
  return run;
}

const BOWTIE_AREA = 8;
const BOWTIE_DEGENERATE_NAME =
  'самопересечение: bowtie ∪ rect(6,4,5,5) → непараллельный Т-стык → degenerate';

/**
 * Касания L/A/C/N. Политика: касание в точке/вершине — штатный `ok`,
 * результат детерминирован, лишних частей нет. Внешнее касание двух
 * замкнутых фигур даёт две отдельные компоненты (площадь = сумме), внутреннее
 * — одну компоненту (дырка/вырез касается границы), прямая−круг — дугу с
 * хордой; blob касается rect вершиной с горизонтальной касательной (C2).
 */
export const STAGE4_TOUCH_CASES: readonly MatrixCase[] = [
  {
    name: 'касание: круг−круг внешнее, union → 2 ellipse, площадь 8π',
    shapes: [circle(8, 8, 2), circle(12, 8, 2)],
    spec: {
      area: 8 * PI,
      kinds: ['ellipse', 'ellipse'],
      ellipses: [
        { cx: 8, cy: 8, rx: 2, ry: 2 },
        { cx: 12, cy: 8, rx: 2, ry: 2 },
      ],
    },
    oracle: true,
  },
  {
    name: 'касание: круг−круг внешнее, base − сосед → база без выреза',
    shapes: [circle(8, 8, 2), circle(12, 8, 2)],
    kind: 'subtract',
    spec: {
      area: 4 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
    },
    oracle: true,
  },
  {
    name: 'касание: круг−круг внутреннее, union → внешний круг πR²',
    shapes: [circle(8, 8, 3), circle(10, 8, 1)],
    spec: {
      area: 9 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 3 }],
    },
    oracle: true,
  },
  {
    name: 'касание: круг−круг внутреннее, big − small → path с дырой-касанием',
    shapes: [circle(8, 8, 3), circle(10, 8, 1)],
    kind: 'subtract',
    spec: {
      area: 8 * PI,
      kinds: ['path'],
      pathContours: [2],
      arcs: 4,
      lines: 0,
    },
    oracle: true,
  },
  {
    name: 'касание: дуга−дуга в вершине, union → 2 arc без лишних частей',
    shapes: [arc(6, 8, 2, 2, 0, 180), arc(10, 8, 2, 2, 180, 360)],
    spec: {
      area: 4 * PI,
      kinds: ['arc', 'arc'],
      arcs: 2,
      arcPrimitives: 2,
    },
    oracle: true,
  },
  {
    name: 'касание: дуга−дуга в вершине, base − соседняя дуга → база',
    shapes: [arc(6, 8, 2, 2, 0, 180), arc(10, 8, 2, 2, 180, 360)],
    kind: 'subtract',
    spec: {
      area: 2 * PI,
      kinds: ['arc'],
      arcs: 1,
      arc: { cx: 6, cy: 8, rx: 2, ry: 2, start: 0, end: 180 },
    },
    oracle: true,
  },
  {
    name: 'касание: два полукруга одной окружности, union → полный ellipse',
    shapes: [arc(8, 8, 3, 3, 0, 180), arc(8, 8, 3, 3, 180, 360)],
    spec: {
      area: 9 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 3 }],
    },
    oracle: true,
  },
  {
    name: 'касание: прямая−круг (rect−circle), union → path LLAL',
    shapes: [rect(6, 6, 4, 4), circle(10, 8, 2)],
    spec: {
      area: 16 + 2 * PI,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 3,
    },
    oracle: true,
  },
  {
    name: 'касание: прямая−круг (rect − circle), → path LLAL с вырезом',
    shapes: [rect(6, 6, 4, 4), circle(10, 8, 2)],
    kind: 'subtract',
    spec: {
      area: 16 - 2 * PI,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 3,
    },
    oracle: true,
  },
  {
    name: 'касание: circle − rect с центром на стороне → arc 270…450',
    shapes: [circle(10, 8, 2), rect(6, 6, 4, 4)],
    kind: 'subtract',
    spec: {
      area: 2 * PI,
      kinds: ['arc'],
      arcs: 1,
      arc: { cx: 10, cy: 8, rx: 2, ry: 2, start: 270, end: 450 },
    },
    oracle: true,
  },
  {
    name: 'касание: rect−circle внутреннее (сторона), union → polygon',
    shapes: [rect(4, 4, 8, 8), circle(10, 8, 2)],
    spec: {
      area: 64,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      arcs: 0,
      lines: 0,
    },
    oracle: true,
  },
  {
    name: 'касание: rect−circle внутреннее (сторона), rect − circle → path с дырой',
    shapes: [rect(4, 4, 8, 8), circle(10, 8, 2)],
    kind: 'subtract',
    spec: {
      area: 64 - 4 * PI,
      kinds: ['path'],
      pathContours: [2],
      arcs: 2,
      lines: 4,
    },
    oracle: true,
  },
  {
    name: 'касание: дуга−rect в точке, union → polygon + arc',
    shapes: [arc(8, 8, 2, 2, 0, 180), rect(6, 10, 4, 2)],
    spec: {
      area: 8 + 2 * PI,
      kinds: ['polygon', 'arc'],
      polygon: { points: 4, holes: 0 },
      arcs: 1,
      arcPrimitives: 1,
    },
    oracle: true,
  },
  {
    name: 'касание: дуга−rect в точке, arc − rect → база без изменений',
    shapes: [arc(8, 8, 2, 2, 0, 180), rect(6, 10, 4, 2)],
    kind: 'subtract',
    spec: {
      area: 2 * PI,
      kinds: ['arc'],
      arcs: 1,
      arc: { cx: 8, cy: 8, rx: 2, ry: 2, start: 0, end: 180 },
    },
    oracle: true,
  },
  {
    name: 'касание: дуга−rect в точке, rect − arc → rect без выреза',
    shapes: [rect(6, 10, 4, 2), arc(8, 8, 2, 2, 0, 180)],
    kind: 'subtract',
    spec: {
      area: 8,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      arcs: 0,
    },
    oracle: true,
  },
  {
    name: 'касание C: blob вершиной на стороне rect, N=3 union → polygon + path + ellipse',
    shapes: [blob(8, 8, 3, 2), rect(4, 2, 10, 4), circle(18, 8, 2)],
    spec: {
      area: 40 + BLOB_AREA + 4 * PI,
      kinds: ['polygon', 'path', 'ellipse'],
      pathContours: [1],
      polygon: { points: 4, holes: 0 },
      minCubes: 4,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'касание C: blob − rect касание сверху → blob без изменений',
    shapes: [blob(8, 8, 3, 2), rect(4, 2, 10, 4)],
    kind: 'subtract',
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      minCubes: 4,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'касание N=4: цепочка из 4 кругов, union → 4 ellipse по z-order',
    shapes: [
      circle(4, 8, 2),
      circle(8, 8, 2),
      circle(12, 8, 2),
      circle(16, 8, 2),
    ],
    spec: {
      area: 16 * PI,
      kinds: ['ellipse', 'ellipse', 'ellipse', 'ellipse'],
      ellipses: [
        { cx: 4, cy: 8, rx: 2, ry: 2 },
        { cx: 8, cy: 8, rx: 2, ry: 2 },
        { cx: 12, cy: 8, rx: 2, ry: 2 },
        { cx: 16, cy: 8, rx: 2, ry: 2 },
      ],
    },
    oracle: true,
  },
  {
    name: 'касание N=3: цепочка кругов, subtract с baseId средней → средний круг',
    shapes: [circle(6, 8, 2), circle(10, 8, 2), circle(14, 8, 2)],
    kind: 'subtract',
    base: 1,
    spec: {
      area: 4 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 10, cy: 8, rx: 2, ry: 2 }],
    },
    oracle: true,
  },
];

/**
 * Совпадения: A∪A=A, A−A=∅, соседние прямоугольники, частично
 * перекрывающиеся дуги. C-дуги и L-контуры сохраняются (strict A/C), площадь
 * сверяется с оракулом; `A∪A` возвращает одну компоненту, `A−A` — пустой
 * результат (легальный `ok`, не ошибка).
 */
export const STAGE4_MATCH_CASES: readonly MatrixCase[] = [
  {
    name: 'совпадение: rect ∪ rect → polygon 4, площадь 16',
    shapes: [rect(4, 4, 4, 4), rect(4, 4, 4, 4)],
    spec: { area: 16, kinds: ['polygon'], polygon: { points: 4, holes: 0 } },
    oracle: true,
  },
  {
    name: 'совпадение: rect − rect → пусто',
    shapes: [rect(4, 4, 4, 4), rect(4, 4, 4, 4)],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'совпадение: ellipse ∪ ellipse → ellipse 3×2, площадь 6π',
    shapes: [ellipse(8, 8, 3, 2), ellipse(8, 8, 3, 2)],
    spec: {
      area: 6 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 2 }],
    },
    oracle: true,
  },
  {
    name: 'совпадение: ellipse − ellipse → пусто',
    shapes: [ellipse(8, 8, 3, 2), ellipse(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'совпадение: arc ∪ arc → одна arc 0…180',
    shapes: [arc(8, 8, 3, 3, 0, 180), arc(8, 8, 3, 3, 0, 180)],
    spec: {
      area: 4.5 * PI,
      kinds: ['arc'],
      arcs: 1,
      arc: { cx: 8, cy: 8, rx: 3, ry: 3, start: 0, end: 180 },
    },
    oracle: true,
  },
  {
    name: 'совпадение: arc − arc → пусто',
    shapes: [arc(8, 8, 3, 3, 0, 180), arc(8, 8, 3, 3, 0, 180)],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'совпадение: одинаковые off-grid L-path ∪ → path LLLL',
    shapes: [
      lPath([
        [4.25, 4.25],
        [8.25, 4.25],
        [8.25, 8.25],
        [4.25, 8.25],
      ]),
      lPath([
        [4.25, 4.25],
        [8.25, 4.25],
        [8.25, 8.25],
        [4.25, 8.25],
      ]),
    ],
    spec: {
      area: 16,
      kinds: ['path'],
      pathContours: [1],
      lines: 4,
      arcs: 0,
    },
    oracle: true,
  },
  {
    name: 'совпадение: одинаковые off-grid L-path − → пусто',
    shapes: [
      lPath([
        [4.25, 4.25],
        [8.25, 4.25],
        [8.25, 8.25],
        [4.25, 8.25],
      ]),
      lPath([
        [4.25, 4.25],
        [8.25, 4.25],
        [8.25, 8.25],
        [4.25, 8.25],
      ]),
    ],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'совпадение: blob ∪ blob → path из 4 C, площадь blob',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      minCubes: 4,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'совпадение: blob − blob → пусто',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'совпадение: S-полоса ∪ сама собой → path с L и C, площадь 12',
    shapes: [sCurve(), sCurve()],
    spec: {
      area: S_CURVE_AREA,
      kinds: ['path'],
      pathContours: [1],
      lines: 3,
      cubes: 1,
      minCubes: 1,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'совпадение: S-полоса − сама собой → пусто',
    shapes: [sCurve(), sCurve()],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'совпадение: A+C path ∪ сам собой → path C+A, площадь 4.5π + 19.8',
    shapes: [aCPath(), aCPath()],
    spec: {
      area: AC_AREA,
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 0,
      cubes: 1,
      minCubes: 1,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'совпадение: A+C path − сам собой → пусто',
    shapes: [aCPath(), aCPath()],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'совпадение: Catmull-Rom ∪ сам собой → 6 C, площадь 21.15',
    shapes: [catmullRomPath(), catmullRomPath()],
    spec: {
      area: CR_AREA,
      kinds: ['path'],
      pathContours: [1],
      cubes: 6,
      minCubes: 6,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'совпадение: Catmull-Rom − сам собой → пусто',
    shapes: [catmullRomPath(), catmullRomPath()],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'совпадение: polygon с дыркой ∪ сам собой → polygon 4 + hole',
    shapes: [polygonWithHole(), polygonWithHole()],
    spec: {
      area: 48,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 1 },
      arcs: 0,
    },
    oracle: true,
  },
  {
    name: 'совпадение: polygon с дыркой − сам собой → пусто',
    shapes: [polygonWithHole(), polygonWithHole()],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'совпадение рёбер: соседние rect с общей стороной, union → polygon 4',
    shapes: [rect(2, 2, 3, 4), rect(5, 2, 4, 4)],
    spec: { area: 28, kinds: ['polygon'], polygon: { points: 4, holes: 0 } },
    oracle: true,
  },
  {
    name: 'совпадение рёбер: соседние rect, base − сосед → база без изменений',
    shapes: [rect(2, 2, 3, 4), rect(5, 2, 4, 4)],
    kind: 'subtract',
    spec: { area: 12, kinds: ['polygon'], polygon: { points: 4, holes: 0 } },
    oracle: true,
  },
  {
    name: 'совпадение N=3: blob ∪ blob ∪ blob → одна компонента',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    spec: {
      area: BLOB_AREA,
      kinds: ['path'],
      pathContours: [1],
      minCubes: 4,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'совпадение N=3: blob − blob − blob → пусто',
    shapes: [blob(8, 8, 3, 2), blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'частично перекрывающиеся дуги 0…120 и 60…180, union → path ALL',
    shapes: [arc(8, 8, 3, 3, 0, 120), arc(8, 8, 3, 3, 60, 180)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 2,
    },
    oracle: true,
  },
  {
    name: 'частично перекрывающиеся дуги, base 0…120 − 60…180 → path LAL',
    shapes: [arc(8, 8, 3, 3, 0, 120), arc(8, 8, 3, 3, 60, 180)],
    kind: 'subtract',
    spec: {
      kinds: ['path'],
      pathContours: [1],
      arcs: 1,
      lines: 2,
    },
    oracle: true,
  },
  {
    name: 'перекрывающиеся дуги 0…240 и 120…360, union → полный ellipse',
    shapes: [arc(8, 8, 3, 3, 0, 240), arc(8, 8, 3, 3, 120, 360)],
    spec: {
      area: 9 * PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 3, ry: 3 }],
    },
    oracle: true,
  },
  {
    name: 'перекрывающиеся дуги 0…240 и 120…360, base − вторая → arc 0…120',
    shapes: [arc(8, 8, 3, 3, 0, 240), arc(8, 8, 3, 3, 120, 360)],
    kind: 'subtract',
    spec: {
      kinds: ['arc'],
      arcs: 1,
      arc: { cx: 8, cy: 8, rx: 3, ry: 3, start: 0, end: 120 },
    },
    oracle: true,
  },
];

/**
 * Самопересечение операнда (evenodd). Проверено на движке: S0 разбивает
 * «бант»/figure-8 в самопересечениях, и результат точен, пока петли результата
 * не образуют непараллельный Т-стык. Поэтому:
 *   - bowtie/fig8 с накрывающим rect или маленьким клипом → точный `ok`
 *     (две треугольные компоненты, дырки-петли, подкуски C);
 *   - bowtie ∪ rect(6,4,5,5) → `degenerate`: вершина левого треугольника
 *     упирается в середину левой стороны rect под углом (тот же
 *     непараллельный Т-стык, что закреплён в `scene-csg-core.test.ts`).
 * Площади — evenodd-оракул S0/явные значения, не `primitiveArea`.
 */
export const STAGE4_SELF_INTERSECTION_CASES: readonly MatrixCase[] = [
  {
    name: 'bowtie ∪ накрывающий rect → polygon 4, площадь 16',
    shapes: [bowtiePolygon(), rect(4, 4, 4, 4)],
    spec: { area: 16, kinds: ['polygon'], polygon: { points: 4, holes: 0 } },
    oracle: true,
  },
  {
    name: 'bowtie − накрывающий rect → пусто',
    shapes: [bowtiePolygon(), rect(4, 4, 4, 4)],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'bowtie ∪ bowtie → два треугольника, площадь 8',
    shapes: [bowtiePolygon(), bowtiePolygon()],
    spec: {
      area: BOWTIE_AREA,
      kinds: ['polygon', 'polygon'],
      polygonPrimitives: 2,
    },
    oracle: true,
  },
  {
    name: 'bowtie − bowtie → пусто',
    shapes: [bowtiePolygon(), bowtiePolygon()],
    kind: 'subtract',
    spec: { empty: true, kinds: [] },
    oracle: true,
  },
  {
    name: 'bowtie ∪ малый rect (перекрытие) → 2 polygon, площадь 8.5',
    shapes: [bowtiePolygon(), rect(6.5, 4.5, 1, 1)],
    spec: { area: 8.5, kinds: ['polygon', 'polygon'], polygonPrimitives: 2 },
    oracle: true,
  },
  {
    name: 'bowtie − малый rect → 2 polygon, площадь 7.5',
    shapes: [bowtiePolygon(), rect(6.5, 4.5, 1, 1)],
    kind: 'subtract',
    spec: { area: 7.5, kinds: ['polygon', 'polygon'], polygonPrimitives: 2 },
    oracle: true,
  },
  {
    name: 'bowtie (off-grid L-path) ∪ rect → path L, площадь 16.25',
    shapes: [
      bowtiePath(),
      lPath([
        [6, 4.5],
        [9.5, 4.5],
        [9.5, 8],
        [6, 8],
      ]),
    ],
    spec: { area: 16.25, kinds: ['path'], pathContours: [1] },
    oracle: true,
  },
  {
    name: 'bowtie − rect(6,4,5,5) → левый треугольник, площадь 4',
    shapes: [bowtiePolygon(), rect(6, 4, 5, 5)],
    kind: 'subtract',
    spec: { area: 4, kinds: ['polygon'], polygon: { points: 3, holes: 0 } },
    oracle: true,
  },
  {
    name: 'figure-8 C-path ∪ накрывающий rect → polygon 4, площадь 64',
    shapes: [figureEightPath(), rect(4, 4, 8, 8)],
    spec: {
      area: 64,
      kinds: ['polygon'],
      polygon: { points: 4, holes: 0 },
      cubes: 0,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'figure-8 C-path − накрывающий rect → пусто',
    shapes: [figureEightPath(), rect(4, 4, 8, 8)],
    kind: 'subtract',
    spec: { empty: true, kinds: [], oracle: true },
    cubic: true,
  },
  {
    name: 'figure-8 ∪ rect(7,7,4,4) → path C+L, площадь 20.041819',
    shapes: [figureEightPath(), rect(7, 7, 4, 4)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      minCubes: 1,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'figure-8 − rect(7,7,4,4) → 2 path из C-подкусков',
    shapes: [figureEightPath(), rect(7, 7, 4, 4)],
    kind: 'subtract',
    spec: {
      kinds: ['path', 'path'],
      pathContours: [1, 1],
      minCubes: 2,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'figure-8 ∪ blob → один path C, площадь 16.782752',
    shapes: [figureEightPath(), blob(8, 8, 2, 2)],
    spec: {
      kinds: ['path'],
      pathContours: [1],
      minCubes: 6,
      oracle: true,
    },
    cubic: true,
  },
  {
    // Регрессия канонического старта: у левой C-петли вершины (8,8) и (5,8);
    // после разбиения замкнутой кубики пополам старт обязан быть (5,8).
    name: 'rect − figure-8 → path из 3 контуров (2 C-дырки-петли; старт (5,8))',
    shapes: [rect(4, 4, 8, 8), figureEightPath()],
    kind: 'subtract',
    spec: {
      area: 54.4,
      kinds: ['path'],
      pathContours: [3],
      lines: 4,
      cubes: 4,
      minCubes: 4,
      oracle: true,
    },
    cubic: true,
  },
  {
    name: 'N=3: bowtie ∪ накрывающий rect ∪ дальний круг → polygon + ellipse',
    shapes: [bowtiePolygon(), rect(4, 4, 4, 4), circle(18, 8, 2)],
    spec: {
      area: 16 + 4 * PI,
      kinds: ['polygon', 'ellipse'],
      polygon: { points: 4, holes: 0 },
      ellipses: [{ cx: 18, cy: 8, rx: 2, ry: 2 }],
    },
    oracle: true,
  },
];

export { BOWTIE_DEGENERATE_NAME };

// ─── Политики матрицы: ошибки, пустой результат, стена, микро-петли ────────

/**
 * Лимиты 600/300/32/256 и невалидные операнды: причина `limit` /
 * `invalid_operands`, сцена не мутирует, обёртки возвращают `null`, частичных
 * записей нет. Открытые path/wall/polyline/label/arc и `<2`/неизвестные id/
 * дубликаты/baseId вне ids проверяются готовыми кейсами C1/C2; здесь они
 * прогоняются через ту же матрицу с атомарностью.
 */
export function expectLimitsAndInvalidMatrix(): void {
  const limits = [
    budgetOverflowCase(),
    primitivesLimitCase(),
    contoursLimitCase(),
    segmentsLimitCase(),
  ];
  for (const failure of limits) {
    expectStrictScene(failure.scene);
    expectBooleanFailure(failure.scene, failure.request, 'limit');
    expectFailureWrappers(failure);
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );
  }
  for (const failure of [
    ...invalidOperandCases(),
    ...invalidCubicOperandCases(),
  ]) {
    expectStrictScene(failure.scene);
    expectBooleanFailure(failure.scene, failure.request, 'invalid_operands');
    expectFailureWrappers(failure);
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );
  }
}

/**
 * `baseId`-политика: чужая/не из выделения база — `invalid_operands` и
 * `null` у обёртки; для `merge` `baseId` игнорируется; исходная сцена (в том
 * числе метка) не меняется ни при отказе, ни при успехе. Пустой результат
 * (`A−A`) — легальный `ok` с пустыми `createdIds`, отличимый от отказа
 * (у отказа нет `scene`); ошибка не маскируется под пустоту.
 */
export function expectBaseIdEmptyMatrix(): void {
  const first = rect(2, 2, 4, 4);
  const second = rect(6, 2, 4, 4);
  const foreign = rect(10, 2, 4, 4);
  const mark = label(2, 12, 'Метка');
  const scene = csgScene([first, second, foreign, mark]);
  expectStrictScene(scene);
  const before = JSON.stringify(scene);
  const ids = [first.id, second.id];
  expectBooleanFailure(
    scene,
    { kind: 'subtract', ids, baseId: foreign.id },
    'invalid_operands',
  );
  expect(subtractFromPrimitives(scene, foreign.id, ids)).toBeNull();
  const merged = booleanOperation(scene, {
    kind: 'merge',
    ids,
    baseId: foreign.id,
  });
  expect(merged.ok).toBe(true);
  if (merged.ok) expect(merged.createdIds).toHaveLength(1);
  expect(JSON.stringify(scene)).toBe(before);

  const firstCircle = circle(8, 8, 2);
  const secondCircle = circle(8, 8, 2);
  const emptyScene = csgScene([firstCircle, secondCircle, mark]);
  expectStrictScene(emptyScene);
  const emptyBefore = JSON.stringify(emptyScene);
  const empty = booleanOperation(
    emptyScene,
    requestFor([firstCircle, secondCircle], 'subtract'),
  );
  expect(empty.ok).toBe(true);
  if (empty.ok) {
    expect(empty.createdIds).toEqual([]);
    expect(empty.scene.primitives.map((primitive) => primitive.id)).toEqual([
      mark.id,
    ]);
  }
  const error = booleanOperation(emptyScene, {
    kind: 'subtract',
    ids: [firstCircle.id, secondCircle.id],
    baseId: mark.id,
  });
  expect(error.ok).toBe(false);
  if (!error.ok) {
    expect(error.reason).toBe('invalid_operands');
    expect('scene' in error).toBe(false);
  }
  expect(JSON.stringify(emptyScene)).toBe(emptyBefore);
}

/**
 * Закрытая стена — область: union с rect даёт polygon 8, роль и метка
 * приходят с верхней стены; стена как база вычитания даёт polygon 6. Роль
 * `wall` и `label` — свойства маппинга, поэтому проверяются здесь, а не в
 * общем `expectBooleanCase`.
 */
export function expectWallMatrix(): void {
  const wall = closedWallPath({ label: 'Стена' });
  const clip = rect(6, 6, 4, 4);
  const scene = csgScene([clip, wall]);
  expectStrictScene(scene);
  const run = expectBooleanCase(scene, requestFor(scene.primitives, 'merge'), {
    area: 28,
    kinds: ['polygon'],
    polygon: { points: 8, holes: 0 },
  });
  expect(run.results[0].role).toBe('wall');
  expect(run.results[0].label).toBe('Стена');

  const baseWall = closedWallPath();
  const other = rect(6, 6, 4, 4);
  const scene2 = csgScene([baseWall, other]);
  expectStrictScene(scene2);
  expectBooleanCase(
    scene2,
    requestFor(scene2.primitives, 'subtract', baseWall.id),
    { area: 12, kinds: ['polygon'], polygon: { points: 6, holes: 0 } },
  );
}

/**
 * Микро-петли: коллинеарный polygon и микро-треугольник strict-валидны, но
 * как операнды дают `invalid_operands`; полоса 1e-5 остаётся (4e-5), 1e-6
 * (граница допуска точки) → `degenerate`, 1e-7 → пустой `ok`; микро-выкус
 * почти касания 1e-6 отбрасывается (`ellipse`), 1e-5 остаётся (`path`).
 */
export function expectMicroLoopMatrix(): void {
  const collinearScene = csgScene([collinearPolygon(), rect(6, 6, 4, 4)]);
  expectStrictScene(collinearScene);
  expectBooleanFailure(
    collinearScene,
    requestFor(collinearScene.primitives, 'merge'),
    'invalid_operands',
  );
  expect(
    mergePrimitives(
      collinearScene,
      collinearScene.primitives.map((primitive) => primitive.id),
    ),
  ).toBeNull();

  const microScene = csgScene([microTriangle(), rect(6, 6, 4, 4)]);
  expectStrictScene(microScene);
  expectBooleanFailure(
    microScene,
    requestFor(microScene.primitives, 'merge'),
    'invalid_operands',
  );

  const kept = microStripPair(1e-5);
  const keptScene = csgScene([kept.base, kept.cut]);
  expectStrictScene(keptScene);
  const keptRun = runBooleanOk(
    keptScene,
    requestFor(keptScene.primitives, 'subtract', kept.base.id),
  );
  expect(keptRun.results.map((primitive) => primitive.kind)).toEqual(['path']);
  expectAreaNear(primitivesArea(keptRun.results), 4e-5, 'полоса 1e-5', 1e-9);

  const edge = microStripPair(1e-6);
  const edgeScene = csgScene([edge.base, edge.cut]);
  expectStrictScene(edgeScene);
  expectBooleanFailure(
    edgeScene,
    requestFor(edgeScene.primitives, 'subtract', edge.base.id),
    'degenerate',
  );

  const gone = microStripPair(1e-7);
  const goneScene = csgScene([gone.base, gone.cut]);
  expectStrictScene(goneScene);
  const goneRun = expectDeterministic(
    goneScene,
    requestFor(goneScene.primitives, 'subtract', gone.base.id),
  );
  expect(goneRun.results).toEqual([]);
  expect(goneRun.createdIds).toEqual([]);

  const dropped = microBitePair(1e-6);
  const droppedScene = csgScene([dropped.base, dropped.cut]);
  expectStrictScene(droppedScene);
  expectBooleanCase(
    droppedScene,
    requestFor(droppedScene.primitives, 'subtract', dropped.base.id),
    {
      area: 4 * Math.PI,
      kinds: ['ellipse'],
      ellipses: [{ cx: 8, cy: 8, rx: 2, ry: 2 }],
    },
  );
  const bite = microBitePair(1e-5);
  const biteScene = csgScene([bite.base, bite.cut]);
  expectStrictScene(biteScene);
  const biteRun = expectBooleanCase(
    biteScene,
    requestFor(biteScene.primitives, 'subtract', bite.base.id),
    { kinds: ['path'], pathContours: [1], arcs: 2, lines: 0 },
  );
  expectAreaNear(
    primitivesArea(biteRun.results),
    4 * Math.PI - lensArea(2, 2, 4 - 1e-5),
    'микро-выкус 1e-5',
    1e-6,
  );
}

/**
 * Защита от `numeric` на границах: инъекция в публичные точки
 * `booleanComponents` (неизвестная операция, сырой примитив с обрывом
 * структуры) и `mapCsgComponents` (NaN-петля) даёт `numeric` без исключения;
 * NaN-сцена без strict-валидации отсекается как `invalid_operands` и не
 * мутирует. На strict-valid входах `numeric`/`ambiguous`/`open-loop` не
 * воспроизводятся: матрица и fuzz дают только `ok` или документированный
 * `degenerate`; ветки S0 покрыты его юнит-тестами и `mapping-limits`.
 */
export function expectNumericDefenseMatrix(): void {
  const scene = csgScene([rect(2, 2, 4, 4), rect(6, 6, 4, 4)]);
  expect(booleanComponents('bogus' as never, scene.primitives)).toMatchObject({
    ok: false,
    reason: 'numeric',
  });
  const nanLoop = single(
    lineLoop([P(Number.NaN, 2), P(6, 2), P(6, 6), P(2, 6)]),
  );
  expect(mapCsgComponents([nanLoop], mapOptions())).toMatchObject({
    ok: false,
    reason: 'numeric',
  });
  const malformed = {
    id: 'sp_1000000001',
    kind: 'path',
    role: 'floor',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [{ closed: true, start: { x: 2, y: 2 }, segments: undefined }],
  } as unknown as ScenePrimitive;
  expect(
    booleanComponents('merge', [rect(2, 2, 4, 4), malformed]),
  ).toMatchObject({ ok: false, reason: 'numeric' });
  const nanRect = { ...rect(6, 6, 4, 4), x: Number.NaN } as ScenePrimitive;
  const raw = csgScene([nanRect, rect(2, 2, 4, 4)]);
  const before = JSON.stringify(raw);
  expect(
    booleanOperation(raw, requestFor(raw.primitives, 'merge')),
  ).toMatchObject({ ok: false, reason: 'invalid_operands' });
  expect(JSON.stringify(raw)).toBe(before);
}

// ─── Расширенный fuzz N=2–4 с C, дырками и стенами ──────────────────────────

export const STAGE4_FUZZ_SEED = 0x51cec4a4;
export const STAGE4_FUZZ_COUNT = 48;
export const STAGE4_FUZZ_RANDOM = 40;
export const STAGE4_FUZZ_LABEL = 'Зона';
const STAGE4_FUZZ_INVARIANT_TOL = 1e-5;

type FuzzFamily =
  | 'rect'
  | 'ellipse'
  | 'arc'
  | 'wallL'
  | 'pathHole'
  | 'polygonWithHole'
  | 'cubicBlob'
  | 'cubicS'
  | 'aCPath';

const FUZZ_FAMILIES: readonly FuzzFamily[] = [
  'rect',
  'ellipse',
  'arc',
  'wallL',
  'pathHole',
  'polygonWithHole',
  'cubicBlob',
  'cubicS',
  'aCPath',
];

/** Базы для difference: фигуры, у которых есть заметная площадь для вычитания. */
const FUZZ_BASE_FAMILIES: readonly FuzzFamily[] = [
  'rect',
  'ellipse',
  'wallL',
  'pathHole',
  'polygonWithHole',
  'cubicBlob',
];

export interface Stage4FuzzCase {
  id: string;
  kind: 'merge' | 'subtract';
  /** Индекс базы вычитания; 0 у случайных, 1 у фиксированного кейса baseId. */
  baseIndex: number;
  shapes: ScenePrimitive[];
  families: string[];
  /** Сверять площадь с S0-оракулом на этом кейсе. */
  oracle: boolean;
}

function pickInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pickHalf(rng: () => number, min: number, max: number): number {
  return min + pickInt(rng, 0, Math.round((max - min) * 2)) / 2;
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

function quadPoints(cx: number, cy: number, half: number): [number, number][] {
  return [
    [cx - half + 0.25, cy - half + 0.25],
    [cx + half + 0.25, cy - half + 0.25],
    [cx + half + 0.25, cy + half + 0.25],
    [cx - half + 0.25, cy + half + 0.25],
  ];
}

function buildFuzzOperand(
  family: FuzzFamily,
  cx: number,
  cy: number,
  rng: () => number,
): ScenePrimitive {
  switch (family) {
    case 'rect': {
      const w = pickHalf(rng, 2, 4);
      const h = pickHalf(rng, 2, 4);
      return rect(roundHalf(cx - w / 2), roundHalf(cy - h / 2), w, h);
    }
    case 'ellipse':
      return ellipse(cx, cy, pickHalf(rng, 1.5, 2.5), pickHalf(rng, 1.5, 2.5));
    case 'arc': {
      const start = pickInt(rng, 0, 23) * 15;
      const sweep = pickInt(rng, 6, 16) * 15;
      return arc(
        cx,
        cy,
        pickHalf(rng, 1.5, 2.5),
        pickHalf(rng, 1.5, 2.5),
        start,
        start + sweep,
      );
    }
    case 'wallL':
      return pathPrimitive(
        shapeId(),
        [lContour(quadPoints(cx, cy, pickHalf(rng, 1.5, 2.5)))],
        {
          role: 'wall',
        },
      );
    case 'pathHole': {
      const outer = quadPoints(cx, cy, pickHalf(rng, 2.5, 3.5));
      const inner = quadPoints(cx, cy, pickHalf(rng, 1, 1.5));
      return pathPrimitive(shapeId(), [lContour(outer), lContour(inner)]);
    }
    case 'polygonWithHole':
      return polygonWithHole();
    case 'cubicBlob':
      return blob(cx, cy, pickHalf(rng, 2, 3), pickHalf(rng, 1.5, 2.5));
    case 'cubicS':
      return sCurve(roundHalf(cx - 9), roundHalf(cy - 6));
    case 'aCPath':
      return aCPath(roundHalf(cx - 1), cy);
  }
}

function labelTop(shapes: ScenePrimitive[]): void {
  const top = shapes[shapes.length - 1] as SceneShapePrimitive;
  top.label = STAGE4_FUZZ_LABEL;
}

/**
 * Фиксированный хвост fuzz: касания, совпадения, N=3 и baseId не первым.
 * Случайный генератор такие вырожденные раскладки почти не даёт, а fuzz
 * обязан проверять инварианты и на них (метка/z-order/пустой результат).
 */
function fixedStage4Cases(): Stage4FuzzCase[] {
  const mk = (
    id: string,
    kind: 'merge' | 'subtract',
    baseIndex: number,
    shapes: ScenePrimitive[],
    families: string[],
  ): Stage4FuzzCase => {
    labelTop(shapes);
    return { id, kind, baseIndex, shapes, families, oracle: true };
  };
  const circles = (): ScenePrimitive[] => [circle(6, 8, 2), circle(10, 8, 2)];
  return [
    mk(
      'stage4-fuzz-41',
      'merge',
      0,
      [rect(2, 3, 3, 4), rect(5, 3, 4, 4)],
      ['rect', 'rect'],
    ),
    mk('stage4-fuzz-42', 'merge', 0, circles(), ['ellipse', 'ellipse']),
    mk('stage4-fuzz-43', 'subtract', 1, circles(), ['ellipse', 'ellipse']),
    mk(
      'stage4-fuzz-44',
      'merge',
      0,
      [ellipse(8, 8, 3, 2), ellipse(8, 8, 3, 2)],
      ['ellipse', 'ellipse'],
    ),
    mk(
      'stage4-fuzz-45',
      'subtract',
      0,
      [arc(8, 8, 3, 3, 0, 180), arc(8, 8, 3, 3, 0, 180)],
      ['arc', 'arc'],
    ),
    mk(
      'stage4-fuzz-46',
      'merge',
      0,
      [blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
      ['cubicBlob', 'cubicBlob'],
    ),
    mk(
      'stage4-fuzz-47',
      'merge',
      0,
      [circle(6, 8, 2), circle(10, 8, 2), circle(14, 8, 2)],
      ['ellipse', 'ellipse', 'ellipse'],
    ),
    mk(
      'stage4-fuzz-48',
      'merge',
      0,
      [blob(8, 8, 3, 2), blob(8, 8, 3, 2), blob(8, 8, 3, 2)],
      ['cubicBlob', 'cubicBlob', 'cubicBlob'],
    ),
  ];
}

/**
 * Детерминированный генератор: 40 случайных кейсов (mulberry32,
 * `STAGE4_FUZZ_SEED`) + 8 фиксированных. Случайные — N=2–4 из девяти
 * семейств (rect/ellipse/arc/closed wall/L-path с дыркой/polygon с дыркой/
 * C-blob/S-кривая/A+C path); subtract всегда с явной базой (первый операнд),
 * часть операндов ставится в дальний кластер, чтобы union давал несколько
 * частей и проверял z-order по площади. Точные совпадения геометрии в
 * случайной части исключены (они в фиксированном хвосте и матрице).
 */
export function generateStage4FuzzCases(): Stage4FuzzCase[] {
  const rng = mulberry32(STAGE4_FUZZ_SEED);
  const cases: Stage4FuzzCase[] = [];
  for (let index = 0; index < STAGE4_FUZZ_RANDOM; index += 1) {
    const kind = rng() < 0.55 ? 'merge' : 'subtract';
    const roll = rng();
    const operandCount = roll < 0.35 ? 2 : roll < 0.7 ? 3 : 4;
    const baseFamily =
      kind === 'subtract'
        ? FUZZ_BASE_FAMILIES[pickInt(rng, 0, FUZZ_BASE_FAMILIES.length - 1)]
        : FUZZ_FAMILIES[pickInt(rng, 0, FUZZ_FAMILIES.length - 1)];
    const cx = baseFamily === 'polygonWithHole' ? 6 : pickHalf(rng, 8, 11);
    const cy = baseFamily === 'polygonWithHole' ? 6 : pickHalf(rng, 7, 9);
    const shapes: ScenePrimitive[] = [
      buildFuzzOperand(baseFamily, cx, cy, rng),
    ];
    const families: string[] = [baseFamily];
    for (let position = 1; position < operandCount; position += 1) {
      let made = false;
      for (let attempt = 0; attempt < 8 && !made; attempt += 1) {
        const family = FUZZ_FAMILIES[pickInt(rng, 0, FUZZ_FAMILIES.length - 1)];
        if (
          family === 'polygonWithHole' &&
          families.includes('polygonWithHole')
        ) {
          continue;
        }
        const far = rng() < (kind === 'merge' ? 0.3 : 0.12);
        const fx = far
          ? roundHalf(cx + 7 + (rng() < 0.5 ? 0 : 0.5))
          : roundHalf(cx + pickHalf(rng, -1.5, 1.5));
        const fy = far
          ? roundHalf(cy + pickHalf(rng, -1, 1))
          : roundHalf(cy + pickHalf(rng, -1.5, 1.5));
        const shapeCx =
          family === 'polygonWithHole' ? 6 : Math.min(15, Math.max(6, fx));
        const shapeCy =
          family === 'polygonWithHole' ? 6 : Math.min(11, Math.max(5, fy));
        const candidate = buildFuzzOperand(family, shapeCx, shapeCy, rng);
        if (
          shapes.some(
            (other) => JSON.stringify(other) === JSON.stringify(candidate),
          )
        ) {
          continue;
        }
        shapes.push(candidate);
        families.push(family);
        made = true;
      }
      if (!made) {
        throw new Error(`stage4-fuzz: не удалось подобрать операнд ${index}`);
      }
    }
    labelTop(shapes);
    cases.push({
      id: `stage4-fuzz-${index + 1}`,
      kind,
      baseIndex: 0,
      shapes,
      families,
      // Оракул на подмножестве: чётные случайные + весь фиксированный хвост;
      // так покрыты все семейства, оба вида операций и N=2–4.
      oracle: index % 2 === 0,
    });
  }
  return [...cases, ...fixedStage4Cases()];
}

export const STAGE4_FUZZ_CASES: readonly Stage4FuzzCase[] =
  generateStage4FuzzCases();

interface LoopProblem {
  where: string;
}

function segmentAtEnd(t: number): boolean {
  return t <= 1e-3 || t >= 1 - 1e-3;
}

/**
 * Простые петли результата доступным S0-способом: каждый замкнутый контур
 * проверяется `selfIntersections` (кубика не пересекает себя) и попарным
 * `intersectSegments`. Соседние сегменты контура могут касаться только в
 * общих концах; несоседние — не пересекаться вовсе. Контуры одного
 * примитива (внешний и дырки) не должны пересекаться (`cross`/`overlap`
 * запрещены), касание в точке допускается: это evenodd-«pinch», который
 * движок явно разрешает (например, дырка касается внешней петли).
 */
export function expectSimpleResultLoops(
  primitives: readonly SceneShapePrimitive[],
  label: string,
): void {
  for (const primitive of primitives) {
    const contours = toCurveContours(primitive).filter(
      (contour) => contour.closed,
    );
    const problems: LoopProblem[] = [];
    for (let ci = 0; ci < contours.length; ci += 1) {
      const segments = contours[ci].segments;
      for (let i = 0; i < segments.length; i += 1) {
        const self = selfIntersections(segments[i]);
        if (self.length > 0) {
          problems.push({
            where: `${primitive.kind}: контур ${ci}, сегмент ${i} самопересекается`,
          });
        }
        for (let j = i + 1; j < segments.length; j += 1) {
          const adjacent =
            j === i + 1 || (i === 0 && j === segments.length - 1);
          for (const hit of intersectSegments(segments[i], segments[j])) {
            const atEnds = segmentAtEnd(hit.t1) && segmentAtEnd(hit.t2);
            if (adjacent) {
              if (hit.kind !== 'touch' || !atEnds) {
                problems.push({
                  where: `${primitive.kind}: контур ${ci}, смежные ${i}-${j} → ${hit.kind}`,
                });
              }
            } else {
              problems.push({
                where: `${primitive.kind}: контур ${ci} самопересекается: ${i}-${j} → ${hit.kind}`,
              });
            }
          }
        }
      }
    }
    for (let ci = 0; ci < contours.length; ci += 1) {
      for (let cj = ci + 1; cj < contours.length; cj += 1) {
        for (const first of contours[ci].segments) {
          for (const second of contours[cj].segments) {
            for (const hit of intersectSegments(first, second)) {
              if (hit.kind !== 'touch') {
                problems.push({
                  where: `${primitive.kind}: контуры ${ci}-${cj} пересекаются (${hit.kind})`,
                });
              }
            }
          }
        }
      }
    }
    expect(
      problems,
      `${label}: петли результата не простые (${problems.map((item) => item.where).join('; ')})`,
    ).toEqual([]);
  }
}

function resultHasCubic(primitives: readonly SceneShapePrimitive[]): boolean {
  return primitives.some(
    (primitive) =>
      primitive.kind === 'path' &&
      primitive.contours.some((contour) =>
        contour.segments.some((segment) => segment.type === 'C'),
      ),
  );
}

/**
 * Инварианты расширенного fuzz-кейса: strict v7 входа, отсутствие исключений,
 * детерминизм (повтор без ids), strict A/C и запрет подмены, канонический
 * старт, площадь (union ≥ max и ≤ суммы; difference ≤ базы и ≥ 0), метка
 * только у крупнейшей части, z-order по площади, простые петли, подкуски
 * de Casteljau при наличии C и S0-оракул на помеченном подмножестве.
 */
export function expectStage4FuzzCase(kase: Stage4FuzzCase): OkRun {
  const scene = csgScene(kase.shapes);
  expectStrictScene(scene);
  const baseId =
    kase.kind === 'subtract' ? kase.shapes[kase.baseIndex].id : undefined;
  const request = requestFor(kase.shapes, kase.kind, baseId);
  let run: OkRun;
  try {
    run = expectDeterministic(scene, request);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${kase.id} (${kase.kind}, ${kase.families.join('+')}): ${detail}`,
    );
  }
  const { results } = run;
  const areas = results.map((primitive) => primitiveArea(primitive));
  for (let index = 1; index < areas.length; index += 1) {
    expect(
      areas[index - 1] + STAGE4_FUZZ_INVARIANT_TOL,
      `${kase.id}: z-order по площади нарушен (${areas.join(', ')})`,
    ).toBeGreaterThanOrEqual(areas[index]);
  }
  const area = primitivesArea(results);
  const operandAreas = kase.shapes.map((primitive) => primitiveArea(primitive));
  const baseArea = operandAreas[kase.baseIndex];
  if (kase.kind === 'merge') {
    expect(results.length, `${kase.id}: union не дал частей`).toBeGreaterThan(
      0,
    );
    expect(
      area + STAGE4_FUZZ_INVARIANT_TOL,
      `${kase.id}: union меньше наибольшего операнда`,
    ).toBeGreaterThanOrEqual(Math.max(...operandAreas));
    expect(
      area,
      `${kase.id}: union больше суммы операндов`,
    ).toBeLessThanOrEqual(
      operandAreas.reduce((sum, value) => sum + value, 0) +
        STAGE4_FUZZ_INVARIANT_TOL,
    );
  } else {
    expect(area, `${kase.id}: difference больше базы`).toBeLessThanOrEqual(
      baseArea + STAGE4_FUZZ_INVARIANT_TOL,
    );
    expect(area).toBeGreaterThanOrEqual(-STAGE4_FUZZ_INVARIANT_TOL);
  }
  const top = kase.shapes[kase.shapes.length - 1] as SceneShapePrimitive;
  if (results.length > 0) {
    expect(results[0].label, `${kase.id}: метка не у крупнейшей части`).toBe(
      top.label,
    );
    for (const primitive of results.slice(1)) {
      expect(
        primitive.label,
        `${kase.id}: метка у неуровневой части`,
      ).toBeUndefined();
    }
  }
  expectSimpleResultLoops(results, kase.id);
  if (resultHasCubic(results)) {
    expectCubicSubpieces(results, run.operands);
  }
  if (kase.oracle) {
    const ordered =
      kase.kind === 'subtract'
        ? [
            kase.shapes[kase.baseIndex],
            ...kase.shapes.filter((_, index) => index !== kase.baseIndex),
          ]
        : kase.shapes;
    const oracle = oracleFoldArea(kase.kind, ordered);
    expect(
      oracle.ok,
      `${kase.id}: S0-оракул не собрал регион (${oracle.ok ? '' : oracle.reason})`,
    ).toBe(true);
    if (oracle.ok) {
      expectAreaNear(area, oracle.area, `${kase.id} vs S0-оракул`, ORACLE_TOL);
    }
  }
  return run;
}

// ─── Замеры 2/5/10 фигур L/A и C ────────────────────────────────────────────

/** Число прогонов после прогрева (3–5 по постановке). */
export const STAGE4_PERF_RUNS = 4;

/** Мягкие стражи: медиана и максимум на сценарий, мс (зависание, не цель). */
export const STAGE4_PERF_MEDIAN_SOFT_MS = 500;
export const STAGE4_PERF_MAX_SOFT_MS = 1500;

/**
 * Опорные худшие максимумы C1/C2 на этом стенде (2026-12-18) для сверки
 * «не деградировали»; сравнение с запасом, а не как жёсткий порог.
 */
export const STAGE4_C1_REFERENCE_MAX_MS = 93.8;
export const STAGE4_C2_REFERENCE_MAX_MS = 33.2;
export const STAGE4_PERF_REGRESSION_FACTOR = 5;

export interface Stage4PerfRow {
  id: string;
  group: 'LA' | 'C';
  size: number;
  kind: 'merge' | 'subtract';
  median: number;
  max: number;
}

export interface Stage4PerfSummary {
  laWorstMax: number;
  cWorstMax: number;
  overallWorstMax: number;
  overallWorstMedian: number;
}

/**
 * Замеры C4: 18 сценариев L/A (`perfScenarios`: simple/denseL/denseA × 2/5/10
 * × merge/subtract) и 18 сценариев C (`cubicPerfScenarios`: blobChain/
 * blobRing/sCurveChain × 2/5/10 × merge/subtract). Вход strict v7, прогрев с
 * полными инвариантами (для C — ещё и подкуски de Casteljau), затем
 * `runs` прогонов `booleanOperation`; медиана и максимум в мс.
 */
export function measureStage4Perf(runs = STAGE4_PERF_RUNS): Stage4PerfRow[] {
  const rows: Stage4PerfRow[] = [];
  for (const scenario of perfScenarios()) {
    const scene = csgScene(scenario.shapes);
    expectStrictScene(scene);
    const request = requestFor(scenario.shapes, scenario.kind);
    const { median, max } = summarizeRuns(timeBoolean(scene, request, runs));
    rows.push({
      id: scenario.id,
      group: 'LA',
      size: scenario.size,
      kind: scenario.kind,
      median,
      max,
    });
  }
  for (const scenario of cubicPerfScenarios()) {
    const scene = csgScene(scenario.shapes);
    expectStrictScene(scene);
    const request = requestFor(scenario.shapes, scenario.kind);
    // Прогрев C-сценария с проверкой строгого C: `timeBoolean` прогревает сам,
    // но его результат недоступен, а подкуски de Casteljau нужно сверить до
    // замера, чтобы отказ/подмена не прятались в тайминге.
    const warm = runBooleanOk(scene, request);
    expectCubicSubpieces(warm.results, warm.operands);
    const { median, max } = summarizeRuns(timeBoolean(scene, request, runs));
    rows.push({
      id: scenario.id,
      group: 'C',
      size: scenario.size,
      kind: scenario.kind,
      median,
      max,
    });
  }
  return rows;
}

export function summarizeStage4Perf(
  rows: readonly Stage4PerfRow[],
): Stage4PerfSummary {
  const worst = (items: readonly Stage4PerfRow[]) =>
    items.reduce((max, row) => Math.max(max, row.max), 0);
  const laRows = rows.filter((row) => row.group === 'LA');
  const cRows = rows.filter((row) => row.group === 'C');
  return {
    laWorstMax: worst(laRows),
    cWorstMax: worst(cRows),
    overallWorstMax: worst(rows),
    overallWorstMedian: rows.reduce((max, row) => Math.max(max, row.median), 0),
  };
}

/** Таблица замеров в stdout: по строке на сценарий, сгруппировано LA/C. */
export function formatStage4PerfTable(
  rows: readonly Stage4PerfRow[],
  runs: number,
): string {
  const lines = rows.map(
    (row) =>
      `  [${row.group === 'LA' ? 'L/A' : 'C'}] ${row.id}: медиана ${row.median.toFixed(1)} мс, максимум ${row.max.toFixed(1)} мс`,
  );
  return `[csg-stage4] замеры CSG (${rows.length} сценариев × ${runs} прогонов после прогрева):\n${lines.join('\n')}`;
}
