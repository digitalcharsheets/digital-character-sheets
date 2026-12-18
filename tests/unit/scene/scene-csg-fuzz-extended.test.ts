import { describe, expect, it } from 'vitest';

import type { SceneShapePrimitive } from '@/lib/scene';

import { withoutIds } from '@tests/support/csg-corpus';
import {
  expectStage4FuzzCase,
  generateStage4FuzzCases,
  STAGE4_FUZZ_CASES,
  STAGE4_FUZZ_COUNT,
  STAGE4_FUZZ_LABEL,
  STAGE4_FUZZ_RANDOM,
  STAGE4_FUZZ_SEED,
  type Stage4FuzzCase,
} from '@tests/support/csg-stage4';

/**
 * ─── LANDMARK: CSG C4: РАСШИРЕННЫЙ FUZZ N=2–4 ─────────────────────────────
 * Детерминированный fuzz (mulberry32, `STAGE4_FUZZ_SEED = 0x51cec4a4`):
 * 40 случайных кейсов + 8 фиксированных (касания, совпадения, N=3, baseId не
 * первым), всего 48. Семейства: rect, ellipse, arc, закрытая стена, L-path с
 * дыркой, polygon с дыркой, C-blob, S-кривая, A+C path; merge и subtract с
 * явной базой; часть операндов ставится в дальний кластер ради нескольких
 * частей и z-order. Генератор и инварианты — в `tests/support/csg-stage4.ts`.
 *
 * На каждом кейсе: strict v7 входа и результата, конечность, детерминизм
 * (повтор без ids), strict A/C и запрет подмены кривой, канонический старт
 * петель, `union ≥ max(operand)` и `≤ суммы`, `difference ≤ base` и `≥ 0`,
 * отсутствие лишних/потерянных операндов и нетронутый остаток сцены, метка
 * только у крупнейшей части, z-order по убыванию площади, простые петли
 * результата (S0 `selfIntersections`/`intersectSegments` по контурам),
 * подкуски de Casteljau для C. S0-оракул (`oracleFoldArea`/`booleanCurved`)
 * сверяет площадь на подмножестве: чётные случайные кейсы + весь
 * фиксированный хвост (28 из 48; покрыты все семейства, оба вида операций и
 * N=2–4).
 *
 * Почему `primitiveArea` здесь применима к операндам: fuzz не генерирует
 * самопересекающихся фигур (они в матрице дегенераций и сверяются с
 * оракулом), а все девять семейств задают простую evenodd-область.
 */

function topLabelOf(kase: Stage4FuzzCase): string | undefined {
  return (kase.shapes[kase.shapes.length - 1] as SceneShapePrimitive).label;
}

describe('CSG C4: расширенный fuzz (детерминированный PRNG)', () => {
  it('генератор: seed, 48 кейсов, семейства, N=2–4, baseId и подмножество оракула', () => {
    console.log(
      `[csg-stage4] fuzz: seed=0x${STAGE4_FUZZ_SEED.toString(16)}, cases=${STAGE4_FUZZ_COUNT} (${STAGE4_FUZZ_RANDOM} random + 8 fixed), oracle=${STAGE4_FUZZ_CASES.filter((kase) => kase.oracle).length}`,
    );
    expect(STAGE4_FUZZ_CASES).toHaveLength(STAGE4_FUZZ_COUNT);
    expect(STAGE4_FUZZ_COUNT).toBeGreaterThanOrEqual(40);
    expect(STAGE4_FUZZ_COUNT).toBeLessThanOrEqual(60);
    expect(STAGE4_FUZZ_CASES.map((kase) => kase.id)).toEqual(
      Array.from(
        { length: STAGE4_FUZZ_COUNT },
        (_, index) => `stage4-fuzz-${index + 1}`,
      ),
    );

    // Без Math.random: повторный вызов даёт ту же геометрию (ids случайны).
    const regenerated = generateStage4FuzzCases();
    expect(regenerated.map((kase) => kase.id)).toEqual(
      STAGE4_FUZZ_CASES.map((kase) => kase.id),
    );
    expect(
      regenerated.map((kase) => ({
        kind: kase.kind,
        baseIndex: kase.baseIndex,
        families: kase.families,
        oracle: kase.oracle,
        shapes: withoutIds(kase.shapes),
      })),
    ).toEqual(
      STAGE4_FUZZ_CASES.map((kase) => ({
        kind: kase.kind,
        baseIndex: kase.baseIndex,
        families: kase.families,
        oracle: kase.oracle,
        shapes: withoutIds(kase.shapes),
      })),
    );

    // Семейства, операции и размеры N=2–4 покрыты; у каждого кейса метка на
    // верхнем операнде, чтобы проверять «метка у крупнейшей».
    const families = new Set(
      STAGE4_FUZZ_CASES.flatMap((kase) => kase.families),
    );
    for (const family of [
      'rect',
      'ellipse',
      'arc',
      'wallL',
      'pathHole',
      'polygonWithHole',
      'cubicBlob',
      'cubicS',
      'aCPath',
    ]) {
      expect(families.has(family), `нет семейства ${family}`).toBe(true);
    }
    const merges = STAGE4_FUZZ_CASES.filter((kase) => kase.kind === 'merge');
    const subtracts = STAGE4_FUZZ_CASES.filter(
      (kase) => kase.kind === 'subtract',
    );
    expect(merges.length).toBeGreaterThan(0);
    expect(subtracts.length).toBeGreaterThan(0);
    for (const operandCount of [2, 3, 4]) {
      expect(
        STAGE4_FUZZ_CASES.filter((kase) => kase.shapes.length === operandCount)
          .length,
        `нет кейсов N=${operandCount}`,
      ).toBeGreaterThan(0);
    }
    for (const kase of STAGE4_FUZZ_CASES) {
      expect(kase.shapes.length).toBeGreaterThanOrEqual(2);
      expect(kase.shapes.length).toBeLessThanOrEqual(4);
      expect(topLabelOf(kase), `${kase.id}: метка на верхнем операнде`).toBe(
        STAGE4_FUZZ_LABEL,
      );
      if (kase.kind === 'subtract') {
        expect(kase.baseIndex).toBeGreaterThanOrEqual(0);
        expect(kase.baseIndex).toBeLessThan(kase.shapes.length);
      } else {
        expect(kase.baseIndex).toBe(0);
      }
    }
    // baseId не первым: фиксированный кейс 43 вычитает из второго круга.
    expect(
      STAGE4_FUZZ_CASES.some(
        (kase) => kase.kind === 'subtract' && kase.baseIndex === 1,
      ),
    ).toBe(true);

    // Подмножество оракула покрывает все семейства, оба вида операций и N=2–4.
    const oracleCases = STAGE4_FUZZ_CASES.filter((kase) => kase.oracle);
    expect(oracleCases.length).toBeLessThan(STAGE4_FUZZ_COUNT);
    expect(oracleCases.length).toBeGreaterThanOrEqual(20);
    const oracleFamilies = new Set(
      oracleCases.flatMap((kase) => kase.families),
    );
    for (const family of families) {
      expect(oracleFamilies.has(family), `оракул не покрыл ${family}`).toBe(
        true,
      );
    }
    for (const operandCount of [2, 3, 4]) {
      expect(
        oracleCases.some((kase) => kase.shapes.length === operandCount),
        `оракул не покрыл N=${operandCount}`,
      ).toBe(true);
    }
  });

  it.each(STAGE4_FUZZ_CASES)(
    '$id ($kind, $families): инварианты, простые петли, оракул на подмножестве',
    (kase: Stage4FuzzCase) => {
      expectStage4FuzzCase(kase);
    },
  );
});
