import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  countScenePoints,
  mergePrimitives,
  SCENE_LIMITS,
  subtractFromPrimitives,
  subtractPrimitives,
} from '@/lib/scene';

import {
  budgetFitCase,
  budgetOverflowCase,
  contoursLimitCase,
  expectBooleanCase,
  expectBooleanFailure,
  expectFailureWrappers,
  expectStrictScene,
  invalidOperandCases,
  oracleFoldArea,
  primitivesLimitCase,
  segmentsLimitCase,
  type FailureCase,
} from '@tests/support/csg-corpus';

/**
 * ─── LANDMARK: CSG CORPUS C1: ЛИМИТЫ И ОШИБКИ ─────────────────────────────
 * Отказы обязаны быть атомарными: причина `limit`/`invalid_operands`, сцена
 * не меняется ни на байт, `createdIds`/частичных примитивов нет, обёртки
 * возвращают `null`. Лимиты проверяются без прореживания и снапа: вход
 * валиден (strict v7) и укладывается в бюджет, а результат превышает ровно
 * один предел — 600 точек бюджета, 300 примитивов, 32 контура или 256
 * сегментов path. Отдельный кейс — успешный результат вплотную к бюджету:
 * он не должен отбрасываться и не теряет дуги.
 *
 * Лимит считается от остатка сцены: `maxPoints = 600 − точки не-операндов`,
 * `maxPrimitives = 300 − примитивы не-операндов`; операнды удаляются.
 */

describe('CSG C1: лимиты результата', () => {
  it('бюджет 600: остаток 580 + результат из 4 A (12 точек) укладывается', () => {
    const { scene, request, first, second } = budgetFitCase();
    expectStrictScene(scene);
    // 580 точек остатка + 8 у двух эллипсов-операндов = 588 ≤ 600.
    expect(countScenePoints(scene.primitives)).toBe(588);
    const oracle = oracleFoldArea('merge', [first, second]);
    expect(oracle.ok).toBe(true);
    if (!oracle.ok) return;
    const run = expectBooleanCase(scene, request, {
      area: oracle.area,
      kinds: ['path'],
      pathContours: [1],
      arcs: 4,
      lines: 0,
      cubes: 0,
    });
    // Результат не прорежен: 4 дуги и 12 точек бюджета; суммарно 592 ≤ 600.
    expect(countScenePoints(run.results)).toBe(12);
    expect(countScenePoints(run.scene.primitives)).toBe(592);
    expect(countScenePoints(run.scene.primitives)).toBeLessThanOrEqual(
      SCENE_LIMITS.totalPointsPerScene,
    );
    // Обёртка на том же входе тоже не отказывает.
    expect(mergePrimitives(scene, request.ids)).not.toBeNull();
  });

  const limitCases: {
    name: string;
    build: () => FailureCase;
    check: (failure: FailureCase) => void;
  }[] = [
    {
      name: 'бюджет 600: 4 дуги результата не влезают в остаток 10 точек',
      build: budgetOverflowCase,
      check: (failure) => {
        // Вход валиден: 590 точек остатка + 8 у двух эллипсов = 598.
        expect(countScenePoints(failure.scene.primitives)).toBe(598);
        expect(failure.scene.primitives).toHaveLength(12);
      },
    },
    {
      name: '>300 примитивов: 298 меток + 5 частей результата при остатке 2',
      build: primitivesLimitCase,
      check: (failure) => {
        expect(failure.scene.primitives).toHaveLength(
          SCENE_LIMITS.primitivesPerScene,
        );
        // 4 (rect) + 4 контура по 2 A (6 точек каждый) = 28.
        expect(countScenePoints(failure.scene.primitives)).toBe(28);
      },
    },
    {
      name: 'path >32 контуров: внешний контур + 32 круглые дырки',
      build: contoursLimitCase,
      check: (failure) => {
        // 4 (rect) + 32 × 6 (круг из двух A) = 196 точек; контуров 33.
        expect(countScenePoints(failure.scene.primitives)).toBe(196);
      },
    },
    {
      name: 'path >256 сегментов: две гребёнки по 63 зуба дают 508 L',
      build: segmentsLimitCase,
      check: (failure) => {
        // Вход в лимите: гребёнка 255 сегментов, база 4 точки, всего 516.
        expect(countScenePoints(failure.scene.primitives)).toBe(516);
        const segmentCounts = failure.scene.primitives
          .filter((primitive) => primitive.kind === 'path')
          .map((primitive) =>
            primitive.contours.reduce(
              (sum, contour) => sum + contour.segments.length,
              0,
            ),
          );
        expect(segmentCounts).toEqual([255, 255, 3]);
      },
    },
  ];

  it.each(limitCases)('$name → {ok:false, reason:limit}', (entry) => {
    const failure = entry.build();
    entry.check(failure);
    expectStrictScene(failure.scene);
    expectBooleanFailure(failure.scene, failure.request, 'limit');
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );

    expectFailureWrappers(failure);
  });
});

describe('CSG C1: невалидные операнды', () => {
  it.each(invalidOperandCases())('$name → invalid_operands', (failure) => {
    expectStrictScene(failure.scene);
    expectBooleanFailure(failure.scene, failure.request, 'invalid_operands');
    expect(canBoolean(failure.scene, failure.request.ids)).toBe(
      failure.canBoolean,
    );

    expectFailureWrappers(failure);
  });

  it('явная база вне ids не ломает subtractPrimitives без явной базы', () => {
    // Запрос с чужой базой отклоняется целиком, но старый вызов без baseId
    // по-прежнему вычитает из нижней выбранной фигуры — это не ошибка данных.
    const cases = invalidOperandCases();
    const badBase = cases.find(
      (item) => item.name === 'baseId не входит в ids',
    );
    expect(badBase).toBeDefined();
    if (!badBase) return;
    expect(
      subtractFromPrimitives(
        badBase.scene,
        badBase.request.baseId,
        badBase.request.ids,
      ),
    ).toBeNull();
    const ok = subtractPrimitives(badBase.scene, badBase.request.ids);
    expect(ok).not.toBeNull();
  });
});
