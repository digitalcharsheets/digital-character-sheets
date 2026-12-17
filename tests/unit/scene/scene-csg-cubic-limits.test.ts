import { describe, expect, it } from 'vitest';

import { canBoolean, countScenePoints, mergePrimitives } from '@/lib/scene';

import { expectStrictScene } from '@tests/support/csg-corpus';
import {
  countCubicSegments,
  countPathSegments,
  CUBIC_LIMIT_CASES,
  CUBIC_PETALS_FIT,
  cubicBudgetFitCase,
  cubicPetalFitCase,
  expectCubicCase,
  expectCubicFailure,
  invalidCubicOperandCases,
} from '@tests/support/csg-cubic-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C2: ЛИМИТЫ И ОШИБКИ ─────────────────────────────
 * C-сцены упираются в те же пределы v7, что и L/A: бюджет 600 (якоря + 2×A;
 * контрольные точки C не считаются), 300 примитивов, 256 сегментов `path`.
 * Отказ обязан быть атомарным: причина `limit`/`invalid_operands`, сцена не
 * меняется ни на байт, `createdIds`/частичных примитивов нет, обёртки
 * возвращают `null`. Никакого прореживания/слияния «чтобы влезло»: 128
 * C-лепестков требуют 257 сегментов (127 — 255), и кейс на лимит подобран
 * так, чтобы результат действительно превышал 256 и после слияния соседних C
 * (граница чередует дуги круга и лепестков — сливать нечего).
 *
 * Граница сегментного лимита проверяется с двух сторон: 127 лепестков дают
 * ровно 255 сегментов (успех, бюджет 255 ≤ 600), 128 — 257 (`limit`).
 */

const budgetFit = cubicBudgetFitCase();

const PETAL_FIT_DESCRIPTION =
  '127 C-лепестков × C-круг: 255 сегментов впритык к 256 — успех';

describe('CSG C2: лимиты результата', () => {
  it('бюджет 600: остаток 590 + blob ∪ rect-полоса (10 якорей) укладывается впритык', () => {
    const { scene, request } = budgetFit;
    expectStrictScene(scene);
    // 590 точек остатка + blob (4 якоря) + rect (4 точки) = 598.
    expect(countScenePoints(scene.primitives)).toBe(598);
    const run = expectCubicCase(scene, request, {
      kinds: ['path'],
      pathContours: [1],
      minCubes: 4,
      oracle: true,
    });
    // Результат не прорежен: 4 C и 6 L = 10 якорей; сцена — ровно 600 точек.
    expect(countPathSegments(run.results)).toBe(10);
    expect(countCubicSegments(run.results)).toBe(4);
    expect(countScenePoints(run.scene.primitives)).toBe(600);
    expect(run.scene.primitives).toHaveLength(11);
    expect(mergePrimitives(scene, request.ids)).not.toBeNull();
  });

  it.each(CUBIC_LIMIT_CASES)('$name → {ok:false, reason:limit}', (entry) => {
    const failure = entry.build();
    entry.check(failure);
    expectCubicFailure(failure, 'limit');
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );
  });

  it(PETAL_FIT_DESCRIPTION, () => {
    const { scene, request } = cubicPetalFitCase();
    expectStrictScene(scene);
    // C-контрольные не в бюджете: 4 якоря круга + 127 вершин лепестков.
    expect(countScenePoints(scene.primitives)).toBe(4 + CUBIC_PETALS_FIT);
    const run = expectCubicCase(scene, request, {
      kinds: ['path'],
      pathContours: [1],
      minCubes: 250,
      oracle: true,
    });
    // 127 лепестков × 2 сегмента + 1 = 255; всё это C-подкуски операндов.
    expect(countPathSegments(run.results)).toBe(255);
    expect(countCubicSegments(run.results)).toBe(255);
    expect(countScenePoints(run.scene.primitives)).toBe(255);
  });
});

describe('CSG C2: невалидные операнды', () => {
  it.each(invalidCubicOperandCases())('$name → invalid_operands', (failure) => {
    expectCubicFailure(failure, 'invalid_operands');
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );
  });
});
