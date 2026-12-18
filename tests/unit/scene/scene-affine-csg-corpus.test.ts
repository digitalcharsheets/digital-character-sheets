import { describe, it } from 'vitest';

import {
  AFFINE_MATRICES,
  checkArcPair,
  checkBenchmark,
  checkBowtieDegenerate,
  checkCirclePair,
  checkCircleStripParts,
  checkCollage,
  checkConcentricMerge,
  checkCubicCrossingRect,
  checkCubicInnerEllipse,
  checkCubicInnerRect,
  checkCubicMergeInnerRect,
  checkDonut,
  checkEllipsePair,
  checkIdentity,
  checkInvalidOperands,
  checkLimit,
  checkMultiSubtract,
  checkNestedCircles,
  checkOracleSelf,
  checkOutOfWorld,
  checkRotatedPathInnerCircle,
  checkRotatedPathMergeRect,
  checkStyleGroup,
  checkSubtractBaseId,
  checkTouchingCircles,
  COLLAGE_MATRICES,
  TOUCH_MATRICES,
} from '@tests/support/affine-scene';

/**
 * ─── LANDMARK: AFFINE CSG CORPUS (T4) ─────────────────────────────────────
 * Независимый корпус CSG в мировых координатах: операнды с `matrix`,
 * результат — identity в мире, strict arcs/cubics, ошибки без правок.
 * От `scene-affine-csg.test.ts` (t4-csg-dev) отличается и оракулом, и
 * кейсами: площади/форма/дуги сверяются с `affine-oracle.ts` (своя
 * арифметика, без `world-geometry`/CSG/маппинга), а не с `booleanComponents`.
 *
 * Сценарии и аналитические ожидания — в `tests/support/affine-scene.ts`
 * (как `scene-affine-checks.ts` этапа 2); здесь — декларативный список
 * кейсов, чтобы файл оставался ≤400 строк. Ожидания: круг−круг и
 * эллипс−эллипс — линза, дуга−дуга — квадрант/3/4 круга, кубика/эллипс —
 * `oracleArea` (Green точен для C) минус вложенная фигура; форма — предикат
 * `A∧¬B`/`A∨B` на сетке мировых проб вдали от границ.
 */

/** Подмножество `AFFINE_MATRICES` по индексам: 0 — 30°, 1 — 90°, 5 — skew, 6 — отражение X, 7 — диагональ. */
const pick = (indices: readonly number[]) =>
  indices.map((index) => AFFINE_MATRICES[index]);

describe('оракул: самопроверка на аналитике', () => {
  it('площадь, длина, обход дуги и membership сходятся с формулами', () => {
    checkOracleSelf();
  });
});

describe('круг − круг под аффинной матрицей', () => {
  it.each(AFFINE_MATRICES)('%s: линза, A−B и A∪B', (_name, matrix) => {
    checkCirclePair(matrix);
  });
});

describe('эллипс − эллипс под аффинной матрицей', () => {
  it.each(AFFINE_MATRICES)('%s: A−B и A∪B, канон A-дуг', (_name, matrix) => {
    checkEllipsePair(matrix);
  });
});

describe('замкнутая дуга − дуга под аффинной матрицей', () => {
  it.each(AFFINE_MATRICES)(
    '%s: вложенная (квадрант) и пересекающаяся (3/4 круга)',
    (_name, matrix) => {
      checkArcPair(matrix);
    },
  );
});

describe('кубика − прямоугольник/эллипс', () => {
  it.each(AFFINE_MATRICES)(
    '%s: блоб − внутренний rect (baseId, C и L)',
    (_name, matrix) => {
      checkCubicInnerRect(matrix);
    },
  );
  it.each(pick([0, 5, 6, 7]))(
    'блоб − внутренний эллипс (%s)',
    (_name, matrix) => {
      checkCubicInnerEllipse(matrix);
    },
  );
  it.each(pick([0, 5, 6]))(
    'блоб ∪ внутренний rect = блоб (%s)',
    (_name, matrix) => {
      checkCubicMergeInnerRect(matrix);
    },
  );
  it.each(pick([0, 5, 6]))(
    'блоб ± перекрывающий rect: C сохранены, форма по предикату (%s)',
    (_name, matrix) => {
      checkCubicCrossingRect(matrix);
    },
  );
});

describe('path A с rotation/skew/отражением', () => {
  it.each(AFFINE_MATRICES)(
    '%s: повёрнутый эллипс-path − внутренний круг',
    (_name, matrix) => {
      checkRotatedPathInnerCircle(matrix);
    },
  );
  it.each(pick([0, 5, 6, 7]))(
    'повёрнутый эллипс-path ∪ прямоугольник (%s)',
    (_name, matrix) => {
      checkRotatedPathMergeRect(matrix);
    },
  );
});

describe('дырки, вложенность, части и касания', () => {
  it.each(pick([0, 1, 5, 7]))(
    'кольцо: круг − внутренний круг, 2 контура (%s)',
    (_name, matrix) => {
      checkDonut(matrix);
    },
  );
  it.each(AFFINE_MATRICES)(
    '%s: merge вложенных кругов = внешний круг',
    (_name, matrix) => {
      checkNestedCircles(matrix);
    },
  );
  it.each(AFFINE_MATRICES)(
    '%s: круг − полоса = две равные части, подпись у первой',
    (_name, matrix) => {
      checkCircleStripParts(matrix);
    },
  );
  it.each(TOUCH_MATRICES)(
    '%s: внешнее касание двух кругов r=2',
    (_name, matrix) => {
      checkTouchingCircles(matrix);
    },
  );
});

describe('merge N=3–5, baseId и стиль/группа', () => {
  it.each(COLLAGE_MATRICES)(
    '%s: merge 5 непересекающихся фигур, z-order и подпись',
    (name, matrix) => {
      checkCollage(name, matrix);
    },
  );
  it.each(pick([0, 5, 7]))(
    'merge 3 концентрических кругов = внешний круг (%s)',
    (_name, matrix) => {
      checkConcentricMerge(matrix);
    },
  );
  it('subtract с baseId: уменьшаемое — явная база, стиль — с верхней выбранной', () => {
    checkSubtractBaseId();
  });
  it('несколько вычитаемых: круг − два внутренних круга → 3 контура, area = 7π', () => {
    checkMultiSubtract();
  });
  it('стиль/подпись/groupId/width: верхний выбранный; группа с третьим участником цела', () => {
    checkStyleGroup();
  });
});

describe('ошибки: отказ без правок и без частичного результата', () => {
  it('невалидные/открытые/вырожденные операнды → invalid_operands, сцена не тронута', () => {
    checkInvalidOperands();
  });
  it.each(AFFINE_MATRICES)(
    '%s: самопересечение bowtie ∪ rect → degenerate, сцена цела',
    (_name, matrix) => {
      checkBowtieDegenerate(matrix);
    },
  );
  it('выход за холст: merge/результат → отказ маппинга (degenerate); вычитаемое вне холста не в результате', () => {
    checkOutOfWorld();
  });
  it('лимит примитивов на трансформированных операндах: 4 части > 3 мест → limit, сцена цела', () => {
    checkLimit();
  });
});

describe('identity: без matrix и с явной identity эквивалентны', () => {
  it('полукруг−rect и кубика∪rect: тот же результат, v7-форма и strict', () => {
    checkIdentity();
  });
});

describe('замер 2–10 операндов', () => {
  it('merge 2/10 и subtract 10 трансформированных фигур: 7 прогонов, медиана/максимум', () => {
    checkBenchmark();
  });
});
