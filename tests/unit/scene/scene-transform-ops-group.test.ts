import { describe, expect, it } from 'vitest';

import {
  applyMatrix,
  groupPrimitives,
  makeLabel,
  primitiveWorldBounds,
  resizeTarget,
  sceneWithinWorldBounds,
  transformTarget,
  type SceneMatrix,
  type SceneSelection,
} from '@/lib/scene';

import {
  A,
  B,
  expectMatrix,
  expectPoint,
  groupOf,
  LABEL,
  polygon,
  primitiveOf,
  rect,
  sceneWith,
  select,
  TRANSFORM_GRID,
} from '@tests/support/transform-ops';

/**
 * Resize полной группы в мировых осях (`D = T(A)·S·T(−A)`, `M_i' = D ∘ M_i`),
 * Shift-равномерность, shear повёрнутого участника и мировые границы холста
 * (`sceneWithinWorldBounds`).
 */

const groupPair = () => sceneWith(rect(A, 10, 6, 2, 2), rect(B, 12, 6, 2, 2));

describe('resizeTarget: группа в мировых осях', () => {
  it("D = T(A)·S·T(−A), M_i' = D ∘ M_i, groupId не меняется", () => {
    const grouped = groupPrimitives(groupPair(), [A, B])!;
    const groupId = groupOf(grouped, A)!;
    const target = transformTarget(grouped, select(A, B))!;
    // AABB 10..14 × 6..8; якорь nw (10,6); точка (20,12): sx=2.5, sy=3.
    const resized = resizeTarget(grouped, target, 'se', { x: 20, y: 12 });
    expect(resized).not.toBe(grouped);
    for (const id of [A, B]) {
      expectMatrix(primitiveOf(resized, id).matrix, [2.5, 0, 0, 3, -15, -12]);
      expect(groupOf(resized, id)).toBe(groupId);
    }
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expectPoint({ x: bounds.x, y: bounds.y }, 10, 6);
    expect(bounds.w).toBeCloseTo(5, 6);
    expect(bounds.h).toBeCloseTo(6, 6);
  });

  it('Shift: равномерный масштаб без shear по осям с ненулевым extent', () => {
    const grouped = groupPrimitives(groupPair(), [A, B])!;
    const target = transformTarget(grouped, select(A, B))!;
    // Точка (16,10): sx = 1.5, sy = 2 → f = 2 (Y ушёл дальше).
    const resized = resizeTarget(
      grouped,
      target,
      'se',
      { x: 16, y: 10 },
      { uniform: true },
    );
    for (const id of [A, B]) {
      expectMatrix(primitiveOf(resized, id).matrix, [2, 0, 0, 2, -10, -6]);
    }
  });

  it('без Shift повёрнутый участник получает аффинный shear', () => {
    // B повёрнут на 45° вокруг своего центра (13, 7): колонки не ортогональны
    // после мирового масштаба 2×1.5.
    const rotated = rect(
      B,
      12,
      6,
      2,
      2,
      [0.707107, 0.707107, -0.707107, 0.707107, 8.757359, -7.142136],
    );
    const grouped = groupPrimitives(sceneWith(rect(A, 10, 6, 2, 2), rotated), [
      A,
      B,
    ])!;
    const groupId = groupOf(grouped, A)!;
    const target = transformTarget(grouped, select(A, B))!;
    if (target.kind !== 'group') throw new Error('expected group');
    const { x, y, w, h } = target.worldBounds;
    const resized = resizeTarget(grouped, target, 'se', {
      x: x + w * 2,
      y: y + h * 1.5,
    });
    const d: SceneMatrix = [2, 0, 0, 1.5, -x, -0.5 * y];
    expectMatrix(primitiveOf(resized, A).matrix, d);
    const b = primitiveOf(resized, B).matrix!;
    // Shear: скалярное произведение колонок линейной части ненулевое.
    expect(Math.abs(b[0] * b[2] + b[1] * b[3])).toBeGreaterThan(0.1);
    // D ∘ M_B — та же композиция, что у ops: проверяем по точке-якорю;
    // матрица округляется до 1e-6, поэтому на точке (13,7) допуск 1e-4.
    const anchor = applyMatrix(b, { x: 13, y: 7 });
    const expected = applyMatrix(
      d,
      applyMatrix(primitiveOf(grouped, B).matrix!, { x: 13, y: 7 }),
    );
    expect(anchor.x).toBeCloseTo(expected.x, 4);
    expect(anchor.y).toBeCloseTo(expected.y, 4);
    expect(groupOf(resized, B)).toBe(groupId);
    const bounds = primitiveWorldBounds(primitiveOf(resized, B));
    expect(bounds.x + bounds.w).toBeLessThanOrEqual(TRANSFORM_GRID.cols + 1e-6);
  });

  it('группа за краем холста: resize останавливается на исходной сцене', () => {
    const edge = sceneWith(rect(A, 20, 6, 2, 2), rect(B, 22, 6, 2, 2));
    const grouped = groupPrimitives(edge, [A, B])!;
    const target = transformTarget(grouped, select(A, B))!;
    // Якорь nw (20,6), точка (30,12): sx=2.5 → x до 30 > 24.
    expect(resizeTarget(grouped, target, 'se', { x: 30, y: 12 })).toBe(grouped);
  });
});

describe('sceneWithinWorldBounds: мировые границы холста', () => {
  it('проверяет примитивы с matrix; допуск 1e-4; метка — по якорю', () => {
    const inside = sceneWith(rect(A, 2, 2, 4, 3, [1, 0, 0, 1, 0.5, 0.5]));
    expect(sceneWithinWorldBounds(inside)).toBe(true);

    expect(
      sceneWithinWorldBounds(
        sceneWith(rect(A, 2, 2, 4, 3, [1, 0, 0, 1, -2.5, 0])),
      ),
    ).toBe(false);

    // Допуск 1e-4: −0.00005 внутри, −0.0002 уже выход.
    expect(
      sceneWithinWorldBounds(
        sceneWith(rect(A, 2, 2, 4, 3, [1, 0, 0, 1, -2.00005, 0])),
      ),
    ).toBe(true);
    expect(
      sceneWithinWorldBounds(
        sceneWith(rect(A, 2, 2, 4, 3, [1, 0, 0, 1, -2.0002, 0])),
      ),
    ).toBe(false);

    // Метка: якорь (24, 2) в холсте, длинный текст выступает — допустимо.
    const label = makeLabel(TRANSFORM_GRID, { x: 23, y: 2 }, 'Длинная подпись');
    expect(
      sceneWithinWorldBounds(
        sceneWith({ ...label, id: LABEL, matrix: [1, 0, 0, 1, 1, 0] }),
      ),
    ).toBe(true);
    expect(
      sceneWithinWorldBounds(
        sceneWith({ ...label, id: LABEL, matrix: [1, 0, 0, 1, 2, 0] }),
      ),
    ).toBe(false);
  });

  it('identity-примитивы пропускаются: их проверяют локальные правила v7', () => {
    // Полигон 20..26 локально выходит за холст, но без matrix мир не проверяется.
    const outOfCanvas = polygon(A, 20, 2, 6, 3);
    expect(sceneWithinWorldBounds(sceneWith(outOfCanvas))).toBe(true);
    const withIdentityMatrix = sceneWith({
      ...outOfCanvas,
      matrix: [1, 0, 0, 1, 0, 0],
    });
    expect(sceneWithinWorldBounds(withIdentityMatrix)).toBe(false);
  });

  it('невалидная матрица/NaN не проходят проверку', () => {
    const broken = sceneWith({
      ...rect(A, 2, 2, 4, 3),
      matrix: [Number.NaN, 0, 0, 1, 0, 0],
    });
    expect(sceneWithinWorldBounds(broken)).toBe(false);
  });
});

describe('resizeTarget: группа из фигур разных видов', () => {
  it("polygon + label: общий AABB, M_i' = D ∘ M_i, groupId сохранён", () => {
    const label = makeLabel(TRANSFORM_GRID, { x: 13, y: 7 }, 'Группа');
    const grouped = groupPrimitives(
      sceneWith(polygon(A, 10, 6, 2, 2), { ...label, id: LABEL }),
      [A, LABEL],
    )!;
    const groupId = groupOf(grouped, A)!;
    const target = transformTarget(grouped, select(A, LABEL))!;
    if (target.kind !== 'group') throw new Error('expected group');
    const anchor = {
      x: target.worldBounds.x,
      y: target.worldBounds.y,
    };
    // Точка на se мирового AABB: x-масштаб 1.5, y-масштаб 2.
    const resized = resizeTarget(grouped, target, 'se', {
      x: anchor.x + target.worldBounds.w * 1.5,
      y: anchor.y + target.worldBounds.h * 2,
    });
    const d = [1.5, 0, 0, 2, anchor.x * (1 - 1.5), anchor.y * (1 - 2)];
    for (const id of [A, LABEL]) {
      expectMatrix(primitiveOf(resized, id).matrix, d);
      expect(groupOf(resized, id)).toBe(groupId);
    }
    // Мир метки — образ её рамки; якорь сдвинут в мире по D.
    const bounds = primitiveWorldBounds(primitiveOf(resized, LABEL));
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.w).toBeLessThanOrEqual(TRANSFORM_GRID.cols);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(TRANSFORM_GRID.rows);
  });
});

// Типовая сверка: selection-хелпер принимает и mixed-вид (не цель).
const mixed: SceneSelection = {
  kind: 'mixed',
  primitiveIds: [A],
  tokenIds: ['tk_AAAAAAAAAA'],
};

describe('transformTarget: mixed не является целью', () => {
  it('смешанное выделение возвращает null', () => {
    expect(transformTarget(sceneWith(rect(A, 10, 6, 2, 2)), mixed)).toBeNull();
  });
});
