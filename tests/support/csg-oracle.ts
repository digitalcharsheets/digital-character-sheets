import paper from 'paper';
import { expect } from 'vitest';

import {
  contoursToSvgD,
  loopInteriorPoint,
  pointInLoop,
  primitiveBounds,
  toCurveContours,
  toCurveRegion,
  type PlaneBounds,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  csgScene,
  expectBooleanCase,
  primitiveArea,
  requestFor,
  runBooleanOk,
  type CaseSpec,
  type CsgRequest,
  type OkRun,
} from './csg-corpus';
import { expectCubicCase, type CubicSpec } from './csg-cubic-corpus';

/**
 * ─── LANDMARK: CSG PAPER ORACLE ───────────────────────────────────────────
 * Независимый dev-оракул CSG на Paper.js: геометрия операндов строится из
 * мировых контуров S0 (`toCurveContours` → `contoursToSvgD`), булевы операции
 * считает Paper, а площадь/bbox/число компонент и дырок сверяются с нашим
 * результатом. Только тесты: `paper` — devDependency, в `src/` не входит.
 *
 * Почему результат Paper — независимая проверка: наш CSG сам разбивает
 * границы в узлах, классифицирует стороны предикатом и собирает петли;
 * Paper решает ту же задачу своим алгоритмом по SVG-контурам. Совпадать
 * должны площадь, габариты и топология (число внешних контуров и дырок), а не
 * координаты петель: строгий A/C и подкуски кривых проверяет корпус, здесь —
 * геометрическая сводка.
 *
 * Почему SVG-`d` строится в масштабе `ORACLE_SCALE`, а не 1: `contoursToSvgD`
 * округляет координаты и радиусы до 0.01. У диагональной полуокружности
 * (концы не на оси) такое округление укорачивает хорду, а Paper восстанавливает
 * центр дуги из концов и радиусов — сдвиг центра растёт как корень из
 * дефицита хорды и доходит до ~0.1 клетки, размывая площадь и bbox. В
 * масштабе 1e6 то же округление — 1e-6 клетки: сдвиг центра и ошибка площади
 * падают до собственной погрешности аппроксимации дуг Paper (дуги он переводит
 * в кубики, ~0.028% площади), а равномерный масштаб не меняет топологию и
 * отношение площадей. Площадь и bbox делятся обратно на `ORACLE_SCALE` и
 * `ORACLE_SCALE²`.
 *
 * Почему evenodd-операнд собирается XOR-ом контуров: Paper заливает
 * CompoundPath по правилу ненулевого обхода, а `path`/`polygon` с дырками и
 * островами в сцене — evenodd. Вложенный контур с той же ориентацией Paper
 * сложил бы с внешним, а не вычел; `exclude` по очереди контуров даёт ровно
 * симметрическую разность (evenodd) для любой вложенности, включая остров в
 * дырке.
 *
 * Почему сводка нашего результата считается здесь, а не берётся из CSG:
 * площадь — часть проверяемого контракта, поэтому она считается по
 * evenodd-глубине контуров (`primitiveArea` из корпуса), `components` — по
 * числу примитивов результата (маппинг отдаёт по примитиву на компонент,
 * остров — отдельным примитивом), `holes` — по нечётной глубине контуров
 * `path` и по `polygon.holes`. Так вложенность и острова учитываются без
 * доверия внутренним счётчикам CSG.
 */

// ─── Масштаб и допуски ──────────────────────────────────────────────────────

/**
 * Масштаб SVG-`d` для Paper: 1e6 даёт точность координат 1e-6 клетки —
 * на два порядка меньше погрешности аппроксимации дуг и на порядки меньше
 * допусков (см. шапку).
 */
export const ORACLE_SCALE = 1_000_000;

/**
 * Допуски L/A-сравнения с Paper. Замеры на корпусе и fuzz: максимум |ΔS| =
 * 9.3e-3 (площадь 33), максимум относительной 3.8e-4, это ошибка кубической
 * аппроксимации дуг Paper (~2.8e-4 площади фигуры с дугами; у чистых L
 * расхождение ~1e-15). Абсолютный 1e-2 покрывает малые фигуры, относительный
 * 1e-3 даёт запас ~2.5x к худшей относительной и ~4.5x к худшей абсолютной
 * ошибке, не «раздувая» допуск до сантиметра на маленькой площади.
 */
export const ORACLE_AREA_TOL = 1e-2;
export const ORACLE_AREA_REL_TOL = 1e-3;

/**
 * Допуск bbox: максимум по корпусу и fuzz — 3.4e-4 клетки (дуга с
 * экстремумом внутри кубика Paper даёт до ~8e-4 на повёрнутом эллипсе);
 * 2e-3 — запас с трёхкратным покрытием худшей теоретической ошибки дуги.
 */
export const ORACLE_BBOX_TOL = 2e-3;

/**
 * Допуски C-сравнения. Чистые кубики Paper считает точно (интеграл и
 * экстремумы по контрольным точкам): расхождение ~1e-9, bbox ~1e-11. Но в
 * C-кейсах есть A-дуги (`A+C path`, круг в `A+C ∪ круг`, дуги в fuzz), а их
 * Paper переводит в кубики: замеренный максимум |ΔS| = 5.9e-3 при площади 38
 * (1.5e-4 относительной). Поэтому площадь — 5e-3 + 3e-4 относительных (запас
 * ~2.8x к худшему замеру), bbox — те же 2e-3, что у L/A: экстремум дуги
 * внутри кубика может дать до ~8e-4. Для чистого C это заведомо щедро, зато
 * одна пара допусков на все C-кейсы и без подгонки под конкретный кейс.
 */
export const CUBIC_ORACLE_AREA_TOL = 5e-3;
export const CUBIC_ORACLE_AREA_REL_TOL = 3e-4;
export const CUBIC_ORACLE_BBOX_TOL = 2e-3;

/** Наборы допусков для табличных кейсов и fuzz: L/A и C. */
export const LA_ORACLE_TOLERANCE = {
  areaTol: ORACLE_AREA_TOL,
  areaRelTol: ORACLE_AREA_REL_TOL,
  bboxTol: ORACLE_BBOX_TOL,
} as const;

export const CUBIC_ORACLE_TOLERANCE = {
  areaTol: CUBIC_ORACLE_AREA_TOL,
  areaRelTol: CUBIC_ORACLE_AREA_REL_TOL,
  bboxTol: CUBIC_ORACLE_BBOX_TOL,
} as const;

/** Допуск инвариантов fuzz «union ≥ max», «difference ≤ base». */
export const ORACLE_INVARIANT_TOL = 1e-5;

// ─── Типы сводок и сравнения ────────────────────────────────────────────────

export interface OracleBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Сводка результата Paper: площадь, bbox и топология контуров. */
export interface OracleSummary {
  area: number;
  bounds: OracleBounds | null;
  /** Внешние контуры (положительная площадь); у острова в дырке — отдельный. */
  parts: number;
  /** Дырки (отрицательная площадь). */
  holes: number;
}

/** Сводка нашего результата по примитивам сцены. */
export interface SceneSummary {
  area: number;
  bounds: OracleBounds | null;
  components: number;
  holes: number;
}

export interface OracleCompareOptions {
  areaTol?: number;
  areaRelTol?: number;
  bboxTol?: number;
  /** Имя кейса для сообщений об ошибках. */
  label?: string;
  /** Уже выполненный прогон, чтобы не звать `booleanOperation` лишний раз. */
  run?: OkRun;
}

export interface OracleComparison {
  run: OkRun;
  actual: SceneSummary;
  oracle: OracleSummary;
}

// ─── Paper: область и сборка операндов ──────────────────────────────────────

let paperScope: paper.PaperScope | null = null;

/**
 * Один PaperScope на модуль (и на worker vitest): `setup` создаёт проект, без
 * него `new Path`/булевы операции не работают в headless-Node. `insertItems:
 * false` — операнды и результаты не должны копиться в активном слое.
 */
function scope(): paper.PaperScope {
  if (!paperScope) {
    paperScope = new paper.PaperScope();
    paperScope.setup(new paperScope.Size(1000, 1000));
    paperScope.settings.insertItems = false;
  }
  return paperScope;
}

/**
 * Paper-фигура примитива: каждый замкнутый контур — отдельный `Path` из
 * SVG-`d` (масштаб `ORACLE_SCALE`), затем XOR через `exclude` по evenodd.
 * Один контур остаётся `Path` без лишней оболочки CompoundPath.
 */
function operandItem(primitive: ScenePrimitive): paper.PathItem {
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (contours.length === 0) {
    throw new Error(
      `оракул: у ${primitive.kind} ${primitive.id} нет замкнутых контуров`,
    );
  }
  let item: paper.PathItem | null = null;
  for (const contour of contours) {
    const path = new (scope().Path)(contoursToSvgD([contour], ORACLE_SCALE));
    item = item === null ? path : item.exclude(path, { insert: false });
  }
  if (!item) {
    throw new Error(`оракул: не удалось собрать фигуру ${primitive.id}`);
  }
  return item;
}

/**
 * Сводка Paper-результата. У `Path` один внешний контур; у `CompoundPath`
 * знак площади ребёнка задаёт роль: положительный — внешний контур, странный —
 * дырка (Paper после булевых операций ориентирует их именно так). Площадь —
 * сумма знаковых площадей, взятая по модулю: так дырки вычитаются, а
 * вложенные острова складываются. Пустой результат (`isEmpty`) — нули без
 * bbox.
 */
function summaryOf(item: paper.PathItem): OracleSummary {
  if (item.isEmpty()) {
    return { area: 0, bounds: null, parts: 0, holes: 0 };
  }
  const pathCtor = scope().Path;
  const compoundCtor = scope().CompoundPath;
  let parts = 0;
  let holes = 0;
  let signedArea = 0;
  if (item instanceof compoundCtor) {
    for (const child of item.children) {
      if (!(child instanceof pathCtor)) {
        throw new Error('оракул: неожиданный тип ребёнка CompoundPath');
      }
      const area = child.area;
      if (area > 0) parts += 1;
      else if (area < 0) holes += 1;
      signedArea += area;
    }
  } else if (item instanceof pathCtor) {
    parts = 1;
    signedArea = item.area;
  } else {
    throw new Error('оракул: Paper вернул не Path/CompoundPath');
  }
  if (parts === 0 && holes === 0) {
    return { area: 0, bounds: null, parts: 0, holes: 0 };
  }
  const bounds = item.bounds;
  const scale = ORACLE_SCALE;
  return {
    area: Math.abs(signedArea) / (scale * scale),
    bounds: {
      x: bounds.x / scale,
      y: bounds.y / scale,
      w: bounds.width / scale,
      h: bounds.height / scale,
    },
    parts,
    holes,
  };
}

/**
 * Независимый оракул операции: merge — свёртка `unite` по операндам сцены;
 * subtract — база (`baseId` или нижняя выбранная) `subtract` остальных в
 * порядке сцены, как в `booleanOperation`. Операнды берутся из сцены по
 * `ids`; порядок для merge на геометрию не влияет.
 */
export function oracleSummary(
  scene: SceneRecord,
  request: CsgRequest,
): OracleSummary {
  const selected = new Set(request.ids);
  const operands = scene.primitives.filter((primitive) =>
    selected.has(primitive.id),
  );
  if (operands.length === 0) {
    throw new Error(`оракул: операнды [${request.ids.join(', ')}] не найдены`);
  }
  if (request.kind === 'merge') {
    let merged: paper.PathItem | null = null;
    for (const operand of operands) {
      const item = operandItem(operand);
      merged = merged === null ? item : merged.unite(item, { insert: false });
    }
    if (!merged) throw new Error('оракул: merge без операндов');
    return summaryOf(merged);
  }
  const baseId = request.baseId ?? operands[0].id;
  const base = operands.find((operand) => operand.id === baseId);
  if (!base) {
    throw new Error(`оракул: база ${baseId} не входит в операнды`);
  }
  let result = operandItem(base);
  for (const operand of operands) {
    if (operand.id === base.id) continue;
    result = result.subtract(operandItem(operand), { insert: false });
  }
  return summaryOf(result);
}

// ─── Сводка нашего результата ───────────────────────────────────────────────

function unionBounds(left: OracleBounds, right: PlaneBounds): OracleBounds {
  const minX = Math.min(left.x, right.x);
  const minY = Math.min(left.y, right.y);
  const maxX = Math.max(left.x + left.w, right.x + right.w);
  const maxY = Math.max(left.y + left.h, right.y + right.h);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Число дырок примитива: `polygon` хранит их явным списком, у `path` дырка —
 * контур нечётной evenodd-глубины. Глубина считается той же пробой внутренней
 * точки, что и площадь (`primitiveArea`), поэтому остров в дырке (глубина 2)
 * дыркой не считается, а его собственная площадь прибавляется.
 */
function primitiveHoles(primitive: ScenePrimitive): number {
  if (primitive.kind === 'polygon') return (primitive.holes ?? []).length;
  if (primitive.kind !== 'path') return 0;
  const region = toCurveRegion(primitive);
  if (!region) return 0;
  const loops = region.contours.map((contour) => contour.segments);
  const interiors = loops.map((segments) => loopInteriorPoint(segments));
  let holes = 0;
  for (let index = 0; index < loops.length; index += 1) {
    const point = interiors[index];
    if (!point) continue;
    let depth = 0;
    for (let other = 0; other < loops.length; other += 1) {
      if (other === index) continue;
      if (pointInLoop(point, loops[other])) depth += 1;
    }
    if (depth % 2 === 1) holes += 1;
  }
  return holes;
}

/**
 * Сводка нашего результата по примитивам: площадь (`primitiveArea` — evenodd
 * по контурам), bbox (объединение точных `primitiveBounds`), компоненты
 * (примитивы результата: маппинг отдаёт по примитиву на компонент) и дырки
 * (контуры нечётной глубины + `polygon.holes`).
 */
export function sceneSummary(
  primitives: readonly ScenePrimitive[],
): SceneSummary {
  let area = 0;
  let holes = 0;
  let bounds: OracleBounds | null = null;
  let components = 0;
  for (const primitive of primitives) {
    if (primitive.kind === 'label' || primitive.kind === 'polyline') continue;
    components += 1;
    area += primitiveArea(primitive);
    holes += primitiveHoles(primitive);
    const box = primitiveBounds(primitive);
    bounds = bounds
      ? unionBounds(bounds, box)
      : { x: box.x, y: box.y, w: box.w, h: box.h };
  }
  return { area, bounds, components, holes };
}

// ─── Сравнение с оракулом ───────────────────────────────────────────────────

function compareBounds(
  actual: OracleBounds | null,
  oracle: OracleBounds | null,
  tol: number,
  prefix: string,
): void {
  if (actual === null || oracle === null) {
    expectBothBounds(actual, oracle, prefix);
    return;
  }
  const diff = Math.max(
    Math.abs(actual.x - oracle.x),
    Math.abs(actual.y - oracle.y),
    Math.abs(actual.w - oracle.w),
    Math.abs(actual.h - oracle.h),
  );
  expect(
    diff,
    `${prefix}: bbox ${describeBounds(actual)} vs Paper ${describeBounds(
      oracle,
    )} (допуск ${tol})`,
  ).toBeLessThanOrEqual(tol);
}

function expectBothBounds(
  actual: OracleBounds | null,
  oracle: OracleBounds | null,
  prefix: string,
): void {
  expect(
    actual,
    `${prefix}: bbox результата ${describeBounds(
      actual,
    )} vs Paper ${describeBounds(oracle)}`,
  ).toEqual(oracle);
}

function describeBounds(bounds: OracleBounds | null): string {
  if (!bounds) return 'нет';
  const round = (value: number) => Number(value.toFixed(4));
  return `[x=${round(bounds.x)}, y=${round(bounds.y)}, w=${round(
    bounds.w,
  )}, h=${round(bounds.h)}]`;
}

/**
 * Сверка результата `booleanOperation` с Paper-оракулом: площадь (абсолютный
 * + относительный допуск), bbox, число компонент и дырок (точно). `run` можно
 * передать из уже выполненного корпусного прогона, чтобы не звать операцию
 * повторно; без него операция выполняется здесь и проверяются общие инварианты
 * (`runBooleanOk`). Сообщения называют кейс и оба значения — расхождение
 * должно читаться без отладчика.
 */
export function expectMatchesOracle(
  scene: SceneRecord,
  request: CsgRequest,
  options: OracleCompareOptions = {},
): OracleComparison {
  const run = options.run ?? runBooleanOk(scene, request);
  const actual = sceneSummary(run.results);
  const oracle = oracleSummary(scene, request);
  const areaTol = options.areaTol ?? ORACLE_AREA_TOL;
  const areaRelTol = options.areaRelTol ?? ORACLE_AREA_REL_TOL;
  const bboxTol = options.bboxTol ?? ORACLE_BBOX_TOL;
  const prefix = options.label
    ? `Paper-оракул «${options.label}»`
    : `Paper-оракул ${request.kind}`;

  expect(
    actual.components,
    `${prefix}: компонент ${actual.components}, Paper даёт ${oracle.parts}`,
  ).toBe(oracle.parts);
  expect(
    actual.holes,
    `${prefix}: дырок ${actual.holes}, Paper даёт ${oracle.holes}`,
  ).toBe(oracle.holes);
  const allowedArea =
    areaTol +
    areaRelTol * Math.max(Math.abs(actual.area), Math.abs(oracle.area));
  expect(
    Math.abs(actual.area - oracle.area),
    `${prefix}: площадь ${actual.area} vs Paper ${oracle.area} (допуск ${areaTol} + ${areaRelTol}·S = ${allowedArea})`,
  ).toBeLessThanOrEqual(allowedArea);
  compareBounds(actual.bounds, oracle.bounds, bboxTol, prefix);
  return { run, actual, oracle };
}

// ─── Табличные кейсы оракула ────────────────────────────────────────────────

export interface OracleCaseBase {
  name: string;
  shapes: ScenePrimitive[];
  kind?: 'merge' | 'subtract';
  /** Явная база вычитания: индекс в `shapes` или последний; иначе нижняя. */
  base?: number | 'last';
  areaTol?: number;
  areaRelTol?: number;
  bboxTol?: number;
}

export interface LaOracleCase extends OracleCaseBase {
  /** Ожидание маппинга и, где очевидно, аналитическая площадь (C1-корпус). */
  spec?: CaseSpec;
}

export interface CubicOracleCase extends OracleCaseBase {
  /** Ожидание маппинга и строгого C (C2-корпус). */
  spec?: CubicSpec;
}

function baseIdOf(entry: OracleCaseBase): string | undefined {
  if (entry.base === undefined) return undefined;
  const { shapes } = entry;
  return entry.base === 'last'
    ? shapes[shapes.length - 1].id
    : shapes[entry.base].id;
}

function toleranceOf(
  entry: OracleCaseBase,
  defaults: Required<
    Pick<OracleCaseBase, 'areaTol' | 'areaRelTol' | 'bboxTol'>
  >,
): Pick<OracleCompareOptions, 'areaTol' | 'areaRelTol' | 'bboxTol'> {
  return {
    areaTol: entry.areaTol ?? defaults.areaTol,
    areaRelTol: entry.areaRelTol ?? defaults.areaRelTol,
    bboxTol: entry.bboxTol ?? defaults.bboxTol,
  };
}

/**
 * Инварианты площадей fuzz: union не меньше любого операнда и не больше их
 * суммы, difference не больше базы и не отрицателен. Проверяются по нашей
 * сводке; расхождение с Paper ловит `expectMatchesOracle`.
 */
export function expectAreaInvariants(
  kind: 'merge' | 'subtract',
  shapes: readonly ScenePrimitive[],
  results: readonly ScenePrimitive[],
  label: string,
): void {
  const area = results.reduce((sum, item) => sum + primitiveArea(item), 0);
  const operandAreas = shapes.map((shape) => primitiveArea(shape));
  if (kind === 'merge') {
    expect(
      area + ORACLE_INVARIANT_TOL,
      `${label}: union меньше наибольшего операнда`,
    ).toBeGreaterThanOrEqual(Math.max(...operandAreas));
    expect(area, `${label}: union больше суммы операндов`).toBeLessThanOrEqual(
      operandAreas.reduce((sum, value) => sum + value, 0) +
        ORACLE_INVARIANT_TOL,
    );
  } else {
    expect(area, `${label}: difference больше базы`).toBeLessThanOrEqual(
      operandAreas[0] + ORACLE_INVARIANT_TOL,
    );
    expect(area, `${label}: отрицательная площадь`).toBeGreaterThanOrEqual(
      -ORACLE_INVARIANT_TOL,
    );
  }
}

/**
 * Кейс L/A: корпусный прогон (strict v7, детерминизм, строгий A, маппинг и
 * аналитика из `spec`) + сверка с Paper-оракулом на L/A-допусках.
 */
export function expectLaOracleCase(entry: LaOracleCase): OkRun {
  const scene = csgScene(entry.shapes);
  const request = requestFor(
    entry.shapes,
    entry.kind ?? 'merge',
    baseIdOf(entry),
  );
  const run = expectBooleanCase(scene, request, entry.spec ?? {});
  expectMatchesOracle(scene, request, {
    ...toleranceOf(entry, LA_ORACLE_TOLERANCE),
    run,
    label: entry.name,
  });
  return run;
}

/**
 * Кейс C: строгий кубический корпус (strict C, подкуски de Casteljau,
 * детерминизм, маппинг из `spec`) + сверка с Paper-оракулом на C-допусках.
 */
export function expectCubicOracleCase(entry: CubicOracleCase): OkRun {
  const scene = csgScene(entry.shapes);
  const request = requestFor(
    entry.shapes,
    entry.kind ?? 'merge',
    baseIdOf(entry),
  );
  const run = expectCubicCase(scene, request, entry.spec ?? {});
  expectMatchesOracle(scene, request, {
    ...toleranceOf(entry, CUBIC_ORACLE_TOLERANCE),
    run,
    label: entry.name,
  });
  return run;
}
