import { describe, expect, it } from 'vitest';

import { withoutIds } from '@tests/support/csg-corpus';
import {
  expectCubicCase,
  v6CatmullRomScene,
} from '@tests/support/csg-cubic-corpus';
import {
  CUBIC_ORACLE_TOLERANCE,
  expectAreaInvariants,
  expectCubicOracleCase,
  expectMatchesOracle,
  type CubicOracleCase,
} from '@tests/support/csg-oracle';
import {
  CUBIC_ORACLE_CASES,
  generateCubicOracleFuzzCases,
  type CubicOracleFuzzCase,
} from '@tests/support/csg-oracle-shapes';

/**
 * ─── LANDMARK: CSG PAPER ORACLE (C) ───────────────────────────────────────
 * Сверка невырожденного C-корпуса (кубические `path`, S-полоса, A+C,
 * Catmull-Rom из v6-миграции, смешанный L+C path) с Paper.js-оракулом:
 * площадь, bbox, число компонент и дырок. Строгий C (подкуски de Casteljau,
 * отсутствие хорд/32-угольников) и маппинг проверяет `expectCubicOracleCase`
 * поверх C2-корпуса; оракул добавляет независимую площадь и топологию.
 *
 * У C допуски узкие (площадь 5e-3 + 3e-4 относительных, bbox 2e-3): чистые
 * кубики Paper считает точно, а запас нужен на A-дуги в `A+C` и круге,
 * которые Paper переводит в кубики; SVG-`d` строится в масштабе 1e6 (см.
 * шапку `tests/support/csg-oracle.ts`). Касания и совпадения кубик — этап 4.3.
 */

describe('CSG Paper-оракул: C-корпус (площадь, bbox, компоненты, дырки)', () => {
  it.each(CUBIC_ORACLE_CASES)('$name', (entry: CubicOracleCase) => {
    expectCubicOracleCase(entry);
  });

  it('v6-мигрированный Catmull-Rom path ∪ прямоугольник: C и Paper-оракул', () => {
    const migrated = v6CatmullRomScene();
    const migratedPath = migrated.primitives.find(
      (primitive) => primitive.kind === 'path',
    );
    expect(migratedPath, 'в v6-сцене должен быть path').toBeDefined();
    if (!migratedPath) return;
    const request = {
      kind: 'merge' as const,
      ids: migrated.primitives.map((primitive) => primitive.id),
    };
    const spec = {
      kinds: ['path' as const],
      pathContours: [1],
      minCubes: 4,
      arcs: 0,
    };
    const run = expectCubicCase(migrated, request, spec);
    expectMatchesOracle(migrated, request, {
      ...CUBIC_ORACLE_TOLERANCE,
      run,
      label: 'v6-мигрированный Catmull-Rom path ∪ rect',
    });
  });
});

// ─── Fuzz C: детерминированное подмножество ─────────────────────────────────

/** Seed и число C-кейсов подмножества (12 L/A + 6 C = 18, в пределах 12–20). */
const CUBIC_FUZZ_SEED = 0x0c5ac0b1;
const CUBIC_FUZZ_COUNT = 6;
const CUBIC_FUZZ_CASES = generateCubicOracleFuzzCases(
  CUBIC_FUZZ_SEED,
  CUBIC_FUZZ_COUNT,
);
const CUBIC_FUZZ_FAMILIES = ['rect', 'ellipse', 'arc', 'pathL', 'blob'];

/** Fuzz-снимок без случайных id: геометрия и параметры, но не `sp_…`. */
function fuzzSnapshot(
  cases: readonly CubicOracleFuzzCase[],
): Record<string, unknown>[] {
  return cases.map((kase) => ({
    id: kase.id,
    kind: kase.kind,
    families: kase.families,
    shapes: withoutIds(kase.shapes),
  }));
}

describe('CSG Paper-оракул: fuzz C (детерминированный PRNG)', () => {
  it('генератор детерминирован, покрывает семейства и якоря C', () => {
    const cases = generateCubicOracleFuzzCases(
      CUBIC_FUZZ_SEED,
      CUBIC_FUZZ_COUNT,
    );
    expect(cases).toHaveLength(CUBIC_FUZZ_COUNT);
    expect(CUBIC_FUZZ_COUNT).toBeGreaterThanOrEqual(5);
    expect(CUBIC_FUZZ_COUNT).toBeLessThanOrEqual(8);
    // id примитивов новые, поэтому сравниваем геометрию без id.
    expect(
      fuzzSnapshot(
        generateCubicOracleFuzzCases(CUBIC_FUZZ_SEED, CUBIC_FUZZ_COUNT),
      ),
    ).toEqual(fuzzSnapshot(cases));
    expect(cases.map((kase) => kase.id)).toEqual(
      Array.from(
        { length: CUBIC_FUZZ_COUNT },
        (_, index) => `oracle-cubic-fuzz-${index + 1}`,
      ),
    );
    const families = new Set(cases.flatMap((kase) => kase.families));
    for (const family of CUBIC_FUZZ_FAMILIES) {
      expect(families.has(family), `нет семейства ${family}`).toBe(true);
    }
    // Якорь (первый операнд) — C-фигура: blob или S-полоса.
    expect(families.has('cubicBlob')).toBe(true);
    expect(families.has('cubicS')).toBe(true);
    expect(new Set(cases.map((kase) => kase.kind))).toEqual(
      new Set(['merge', 'subtract']),
    );
    for (const kase of cases) {
      expect(kase.shapes.length).toBeGreaterThanOrEqual(2);
      expect(kase.shapes.length).toBeLessThanOrEqual(3);
      expect(['cubicBlob', 'cubicS']).toContain(kase.families[0]);
    }
  });

  it.each(CUBIC_FUZZ_CASES)(
    '$id ($kind, $families): площадь/bbox/топология против Paper, строгий C и инварианты',
    (kase: CubicOracleFuzzCase) => {
      const run = expectCubicOracleCase({
        name: kase.id,
        shapes: kase.shapes,
        kind: kase.kind,
        spec: { minCubes: 1 },
      });
      expect(
        run.results.length,
        `${kase.id}: пустой результат не должен попадать в fuzz-подмножество`,
      ).toBeGreaterThan(0);
      expectAreaInvariants(kase.kind, kase.shapes, run.results, kase.id);
    },
  );
});
