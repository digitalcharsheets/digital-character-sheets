import { describe, it } from 'vitest';

import {
  AFFINE_MATRICES,
  checkFillSplit,
  checkKnifeBenchmark,
  checkKnifeEligibility,
  checkKnifeErrors,
  checkKnifeIdentity,
  checkKnifeTargeting,
  checkWallSplit,
  checkWindowFill,
  checkWindowWall,
} from '@tests/support/affine-scene';

/**
 * ─── LANDMARK: AFFINE KNIFE CORPUS (T4) ───────────────────────────────────
 * Независимый корпус ножа в мировых координатах: Split/Window стен и
 * заливок на трансформированных операндах, таргетинг без выделения,
 * `isKnifeEligible`, ошибки/отмена, identity-регресс и замер 10 операндов.
 *
 * Ожидания — только через `affine-oracle.ts`: длина выреза = полный контур
 * минус сумма длин частей, концы проёма — шаг по мировой границе на `w/2`
 * (`oracleWalkBoundary`/`oracleAngleAtArcLength`), концы разреза — точные
 * точки пересечения, площади и membership — по `M⁻¹`; strict arcs/cubics и
 * мир без `matrix` проверяются строгим разбором. Тела сценариев — в
 * `tests/support/affine-scene.ts`, чтобы файл оставался ≤400 строк.
 */

const WALL_KINDS = [
  'circle',
  'ellipse',
  'arc',
  'rect',
  'circlePath',
  'cubic',
] as const;
const FILL_KINDS = [
  'circle',
  'rect',
  'trapezoid',
  'closedArc',
  'circlePath',
  'cubic',
] as const;
const WINDOW_WALL_KINDS = [
  'circle',
  'rect',
  'circlePath',
  'arc',
  'cubic',
] as const;
/** Матрицы без неравномерного масштаба 2×0.5 (индекс 4): полоса 3 клетки не съедает фигуру. */
const pick = (indices: readonly number[]) =>
  indices.map((index) => AFFINE_MATRICES[index]);
const NO_NONUNIFORM = pick([0, 1, 2, 3, 5, 6, 7]);
const ROTATION_AND_REFLECTION = pick([0, 1, 2, 6, 7]);

describe('split: стены на трансформированных операндах', () => {
  const cases = WALL_KINDS.flatMap((kind) =>
    AFFINE_MATRICES.map(([name, matrix]) => [kind, name, matrix] as const),
  );
  it.each(cases)('%s — %s', (kind, _name, matrix) => {
    checkWallSplit(kind, matrix);
  });
});

describe('split: заливки на трансформированных операндах', () => {
  const cases = FILL_KINDS.flatMap((kind) =>
    AFFINE_MATRICES.map(([name, matrix]) => [kind, name, matrix] as const),
  );
  it.each(cases)('%s — %s', (kind, _name, matrix) => {
    checkFillSplit(kind, matrix);
  });
});

describe('window: стены 1/2/3 клетки по мировой длине', () => {
  for (const kind of WINDOW_WALL_KINDS) {
    it.each(AFFINE_MATRICES)(`${kind} — %s`, (_name, matrix) => {
      for (const size of [1, 2, 3]) checkWindowWall(kind, matrix, size);
    });
  }
});

describe('window: заливки 1/2/3 клетки по мировой длине', () => {
  for (const kind of ['circle', 'circlePath', 'rect'] as const) {
    it.each(AFFINE_MATRICES)(`${kind} — %s (1/2 клетки)`, (_name, matrix) => {
      for (const size of [1, 2]) checkWindowFill(kind, matrix, size);
    });
    it.each(NO_NONUNIFORM)(`${kind} — %s (3 клетки)`, (_name, matrix) => {
      checkWindowFill(kind, matrix, 3);
    });
  }
  it.each(NO_NONUNIFORM)('trapezoid — %s (1/2/3 клетки)', (_name, matrix) => {
    for (const size of [1, 2, 3]) checkWindowFill('trapezoid', matrix, size);
  });
  it.each(ROTATION_AND_REFLECTION)(
    'closedArc — %s (1 клетка)',
    (_name, matrix) => {
      checkWindowFill('closedArc', matrix, 1);
    },
  );
});

describe('таргетинг без выделения и isKnifeEligible', () => {
  it('closed/knifePrimitiveIdsCrossedBySegment: мировые сегменты, конец внутри, промах', () => {
    checkKnifeTargeting();
  });
  it('isKnifeEligible на трансформированных: стены/заливки/дверь/открытые/метка', () => {
    checkKnifeEligibility();
  });
});

describe('ошибки и отмена без частичных правок', () => {
  it('вырожденный отрезок/промах/касание → null; частичный no-op; geometry-сбой целиком', () => {
    checkKnifeErrors();
  });
});

describe('identity-регресс: без matrix и с явной identity одинаково', () => {
  it('4 случая Split/Window: тот же результат; v7-числа не изменились', () => {
    checkKnifeIdentity();
  });
});

describe('замер ножа: 5–10 трансформированных операндов', () => {
  it('10 операндов: split и window 2 клетки, 7 прогонов, медиана/максимум', () => {
    checkKnifeBenchmark();
  });
});
