import { describe, expect, it } from 'vitest';

import { withoutIds } from '@tests/support/csg-corpus';
import {
  expectAreaInvariants,
  expectLaOracleCase,
  type LaOracleCase,
} from '@tests/support/csg-oracle';
import {
  generateLaOracleFuzzCases,
  LA_ORACLE_CASES,
  type LaOracleFuzzCase,
} from '@tests/support/csg-oracle-shapes';

/**
 * ─── LANDMARK: CSG PAPER ORACLE (L/A) ─────────────────────────────────────
 * Сверка невырожденного L/A-корпуса с независимым Paper.js-оракулом:
 * площадь, bbox, число компонент и дырок. Аналитика и строгий A/маппинг
 * проверяются обычным корпусным прогоном (`expectLaOracleCase`), оракул
 * добавляет независимую площадь и топологию.
 *
 * Кейсы подобраны без касаний, совпадений рёбер и самопересечений: это
 * предмет этапа 4.3. Отдельные кейсы покрывают evenodd-операнды (полигон с
 * дыркой, path из нескольких окружностей, кольцо с островом), потому что
 * Paper заливает CompoundPath по ненулевому обходу и такой операнд требует
 * XOR-сборки (см. `csg-oracle.ts`). Допуски и их обоснование — в шапке
 * `tests/support/csg-oracle.ts`.
 */

describe('CSG Paper-оракул: L/A-корпус (площадь, bbox, компоненты, дырки)', () => {
  it.each(LA_ORACLE_CASES)('$name', (entry: LaOracleCase) => {
    expectLaOracleCase(entry);
  });
});

// ─── Fuzz L/A: детерминированное подмножество ───────────────────────────────

/** Seed и число кейсов подмножества fuzz; генератор — в `csg-oracle-shapes`. */
const LA_FUZZ_SEED = 0x0c5a0a11;
const LA_FUZZ_COUNT = 12;
const LA_FUZZ_CASES = generateLaOracleFuzzCases(LA_FUZZ_SEED, LA_FUZZ_COUNT);
const LA_FUZZ_FAMILIES = ['rect', 'ellipse', 'arc', 'pathL'];

/** Fuzz-снимок без случайных id: геометрия и параметры, но не `sp_…`. */
function fuzzSnapshot(
  cases: readonly LaOracleFuzzCase[],
): Record<string, unknown>[] {
  return cases.map((kase) => ({
    id: kase.id,
    kind: kase.kind,
    families: kase.families,
    shapes: withoutIds(kase.shapes),
  }));
}

describe('CSG Paper-оракул: fuzz L/A (детерминированный PRNG)', () => {
  it('генератор детерминирован, покрывает семейства и не даёт вырожденных кейсов', () => {
    const cases = generateLaOracleFuzzCases(LA_FUZZ_SEED, LA_FUZZ_COUNT);
    expect(cases).toHaveLength(LA_FUZZ_COUNT);
    expect(LA_FUZZ_COUNT).toBeGreaterThanOrEqual(12);
    expect(LA_FUZZ_COUNT).toBeLessThanOrEqual(20);
    // Без Math.random: повторный вызов с тем же seed даёт ту же геометрию
    // (id примитивов новые, поэтому сравниваем снимок без id).
    expect(
      fuzzSnapshot(generateLaOracleFuzzCases(LA_FUZZ_SEED, LA_FUZZ_COUNT)),
    ).toEqual(fuzzSnapshot(cases));
    expect(cases.map((kase) => kase.id)).toEqual(
      Array.from(
        { length: LA_FUZZ_COUNT },
        (_, index) => `oracle-la-fuzz-${index + 1}`,
      ),
    );
    const families = new Set(cases.flatMap((kase) => kase.families));
    for (const family of LA_FUZZ_FAMILIES) {
      expect(families.has(family), `нет семейства ${family}`).toBe(true);
    }
    expect(new Set(cases.map((kase) => kase.kind))).toEqual(
      new Set(['merge', 'subtract']),
    );
    for (const kase of cases) {
      expect(kase.shapes.length).toBeGreaterThanOrEqual(2);
      expect(kase.shapes.length).toBeLessThanOrEqual(3);
    }
  });

  it.each(LA_FUZZ_CASES)(
    '$id ($kind, $families): площадь/bbox/топология против Paper и инварианты',
    (kase: LaOracleFuzzCase) => {
      const run = expectLaOracleCase({
        name: kase.id,
        shapes: kase.shapes,
        kind: kase.kind,
      });
      // Пустой результат и отказ — не предмет этого подмножества; генератор
      // подбирает перекрывающиеся фигуры, поэтому кейс обязан быть непустым.
      expect(
        run.results.length,
        `${kase.id}: пустой результат не должен попадать в fuzz-подмножество`,
      ).toBeGreaterThan(0);
      expectAreaInvariants(kase.kind, kase.shapes, run.results, kase.id);
    },
  );
});
