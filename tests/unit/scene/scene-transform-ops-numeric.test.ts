import { describe, expect, it } from 'vitest';

import {
  applyNumericTransform,
  decomposeSceneMatrix,
  groupPrimitives,
  type TransformFields,
} from '@/lib/scene';

import {
  A,
  B,
  expectMatrix,
  groupOf,
  primitiveOf,
  rect,
  sceneWith,
  select,
} from '@tests/support/transform-ops';

/**
 * Числовые поля «Трансформация» (`applyNumericTransform`): одиночная фигура —
 * абсолютные угол/масштаб/наклон относительно локальной геометрии, группа —
 * относительная команда в мировых осях вокруг центра AABB. Проверяются
 * формулы `R·S·K`, сохранение отражения, нейтраль, ошибки `invalid`/`bounds`
 * без изменения сцены и `groupId`.
 */

const NEUTRAL: TransformFields = {
  angle: 0,
  scaleX: 100,
  scaleY: 100,
  skewX: 0,
};

describe('applyNumericTransform: одиночная фигура', () => {
  it('угол 90° — поворот вокруг центра мирового AABB', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const result = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      angle: 90,
    });
    expect(result.ok).toBe(true);
    expect(result.scene).not.toBe(scene);
    expectMatrix(primitiveOf(result.scene, A).matrix, [0, 1, -1, 0, 7.5, -0.5]);
    // Локальная геометрия не переписана.
    expect(primitiveOf(result.scene, A)).toMatchObject({
      kind: 'rect',
      x: 2,
      y: 2,
      w: 4,
      h: 3,
    });
  });

  it('абсолютные поля: угол 0 на повёрнутой фигуре снимает матрицу', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const rotated = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      angle: 90,
    }).scene;
    // Текущие поля повёрнутой фигуры — 90/100/100/0: повторное применение
    // ничего не меняет и не создаёт лишний undo.
    const same = applyNumericTransform(rotated, select(A), {
      ...NEUTRAL,
      angle: 90,
    });
    expect(same).toEqual({ scene: rotated, ok: true });
    expect(same.scene).toBe(rotated);
    // Угол 0 возвращает локальную форму (identity опускается).
    const reset = applyNumericTransform(rotated, select(A), NEUTRAL);
    expect(reset.ok).toBe(true);
    expect(primitiveOf(reset.scene, A).matrix).toBeUndefined();
    expect(primitiveOf(reset.scene, A)).toEqual(primitiveOf(scene, A));
  });

  it('масштаб 200% и комбинация с поворотом', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const scaled = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      scaleX: 200,
      scaleY: 200,
    });
    expect(scaled.ok).toBe(true);
    expectMatrix(primitiveOf(scaled.scene, A).matrix, [2, 0, 0, 2, -4, -3.5]);

    const rotatedScaled = applyNumericTransform(
      sceneWith(rect(B, 4, 4, 4, 3)),
      select(B),
      { ...NEUTRAL, angle: 90, scaleX: 200, scaleY: 200 },
    );
    expect(rotatedScaled.ok).toBe(true);
    expectMatrix(
      primitiveOf(rotatedScaled.scene, B).matrix,
      [0, 2, -2, 0, 17, -6.5],
    );
  });

  it('наклон 30°: K(α) вокруг центра, декомпозиция возвращает α', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const result = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      skewX: 30,
    });
    expect(result.ok).toBe(true);
    const matrix = primitiveOf(result.scene, A).matrix!;
    // Перенос считается уже из округлённой линейной части: e = −tan(α)·3.5.
    expectMatrix(matrix, [1, 0, 0.57735, 1, -2.020725, 0]);
    const parts = decomposeSceneMatrix(matrix);
    expect(parts.angle).toBeCloseTo(0, 6);
    // Матрица округляется до 1e-6, поэтому α восстанавливается с точностью ~1e-5°.
    expect(parts.skewX).toBeCloseTo(30, 3);
    expect(parts.scaleX).toBeCloseTo(1, 6);
    expect(parts.scaleY).toBeCloseTo(1, 6);
    // Нейтральный наклон снимает матрицу.
    const flat = applyNumericTransform(result.scene, select(A), NEUTRAL);
    expect(flat.ok).toBe(true);
    expect(primitiveOf(flat.scene, A).matrix).toBeUndefined();
  });

  it('отражение сохраняется: sySign из матрицы, UI задаёт |scaleY|', () => {
    // Отражение по X: x' = 12 − x; локальный rect (2,2,6,3) → мир 4..10 × 2..5.
    const scene = sceneWith(rect(A, 2, 2, 6, 3, [-1, 0, 0, 1, 12, 0]));
    // Текущие поля отражённой фигуры: angle=180, scaleY=100 (по модулю).
    const same = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      angle: 180,
    });
    expect(same).toEqual({ scene, ok: true });
    expect(same.scene).toBe(scene);

    const doubled = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      angle: 180,
      scaleX: 200,
    });
    expect(doubled.ok).toBe(true);
    const matrix = primitiveOf(doubled.scene, A).matrix!;
    expectMatrix(matrix, [-2, 0, 0, 1, 17, 0]);
    // det < 0 — отражение сохранено; декомпозиция даёт отрицательный scaleY.
    expect(matrix[0] * matrix[3] - matrix[1] * matrix[2]).toBeCloseTo(-2, 6);
    expect(decomposeSceneMatrix(matrix).scaleY).toBeLessThan(0);
  });

  it('некорректные поля — invalid без изменения сцены', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const cases: TransformFields[] = [
      { ...NEUTRAL, scaleX: 0 },
      { ...NEUTRAL, scaleY: 0 },
      { ...NEUTRAL, scaleX: 10_001 },
      { ...NEUTRAL, scaleY: -100 },
      { ...NEUTRAL, skewX: 90 },
      { ...NEUTRAL, skewX: -90 },
      { ...NEUTRAL, angle: 3_601 },
      { ...NEUTRAL, angle: Number.NaN },
      { ...NEUTRAL, scaleX: Number.POSITIVE_INFINITY },
    ];
    for (const fields of cases) {
      const result = applyNumericTransform(scene, select(A), fields);
      expect(result).toEqual({ scene, ok: false, reason: 'invalid' });
      expect(result.scene).toBe(scene);
    }
  });

  it('нет цели (множественное/участник группы) — invalid', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3), rect(B, 8, 2, 2, 2));
    expect(applyNumericTransform(scene, select(A, B), NEUTRAL)).toEqual({
      scene,
      ok: false,
      reason: 'invalid',
    });
    const grouped = groupPrimitives(scene, [A, B])!;
    expect(applyNumericTransform(grouped, select(A), NEUTRAL)).toEqual({
      scene: grouped,
      ok: false,
      reason: 'invalid',
    });
  });

  it('выход за холст — bounds без изменения сцены', () => {
    // У верхнего края поворот на 90° выводит фигуру за холст.
    const scene = sceneWith(rect(A, 2, 0.5, 6, 3));
    const result = applyNumericTransform(scene, select(A), {
      ...NEUTRAL,
      angle: 90,
    });
    expect(result).toEqual({ scene, ok: false, reason: 'bounds' });
    expect(result.scene).toBe(scene);
  });
});

describe('applyNumericTransform: группа (относительно, вокруг центра AABB)', () => {
  const groupPair = () =>
    groupPrimitives(sceneWith(rect(A, 10, 7, 2, 2), rect(B, 12, 7, 2, 2)), [
      A,
      B,
    ])!;

  it("D = T(P)·R·S·K·T(−P), M_i' = D ∘ M_i, groupId сохранён", () => {
    const grouped = groupPair();
    const groupId = groupOf(grouped, A)!;
    // P = (12, 8); R90·S(2,2) = [[0,-2],[2,0]] → D = [0, 2, -2, 0, 28, -16].
    const result = applyNumericTransform(grouped, select(A, B), {
      angle: 90,
      scaleX: 200,
      scaleY: 200,
      skewX: 0,
    });
    expect(result.ok).toBe(true);
    expect(result.scene).not.toBe(grouped);
    for (const id of [A, B]) {
      expectMatrix(
        primitiveOf(result.scene, id).matrix,
        [0, 2, -2, 0, 28, -16],
      );
      expect(groupOf(result.scene, id)).toBe(groupId);
    }
  });

  it('нейтраль 0/100/100/0 — identity, сцена не меняется', () => {
    const grouped = groupPair();
    const result = applyNumericTransform(grouped, select(A, B), NEUTRAL);
    expect(result).toEqual({ scene: grouped, ok: true });
    expect(result.scene).toBe(grouped);
  });

  it('поля относительные: повторное применение накапливает трансформ', () => {
    const grouped = groupPair();
    const once = applyNumericTransform(grouped, select(A, B), {
      ...NEUTRAL,
      angle: 90,
    });
    expect(once.ok).toBe(true);
    // После поворота на 90° центр группы остаётся (12, 8); ещё 90° — 180°.
    const twice = applyNumericTransform(once.scene, select(A, B), {
      ...NEUTRAL,
      angle: 90,
    });
    expect(twice.ok).toBe(true);
    expectMatrix(primitiveOf(twice.scene, A).matrix, [-1, 0, 0, -1, 24, 16]);
    expect(primitiveOf(twice.scene, B).matrix).toEqual(
      primitiveOf(twice.scene, A).matrix,
    );
  });

  it('масштаб группы за пределы холста — bounds без изменения сцены', () => {
    const grouped = groupPrimitives(
      sceneWith(rect(A, 16, 6, 2, 2), rect(B, 18, 6, 2, 2)),
      [A, B],
    )!;
    // P = (18, 7); 400% вокруг центра: x' = 4x − 54 → 16→10, 20→26 > 24.
    const result = applyNumericTransform(grouped, select(A, B), {
      ...NEUTRAL,
      scaleX: 400,
      scaleY: 400,
    });
    expect(result).toEqual({ scene: grouped, ok: false, reason: 'bounds' });
    expect(result.scene).toBe(grouped);
  });
});
