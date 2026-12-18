import { describe, expect, it } from 'vitest';

import {
  addToken,
  groupPrimitives,
  hasTransformMatrix,
  makeToken,
  primitiveHasMatrix,
  primitiveWorldBounds,
  resetPrimitiveTransform,
  rotateTarget,
  rotationAngleForDrag,
  transformFrame,
  transformTarget,
} from '@/lib/scene';

import {
  A,
  B,
  C,
  D,
  expectMatrix,
  expectPoint,
  groupOf,
  primitiveOf,
  rect,
  sceneWith,
  select,
  TOKEN,
} from '@tests/support/transform-ops';

/**
 * Чистые жесты трансформации (`ops/transform.ts`): выбор цели, рамка/ручка
 * поворота, поворот одиночной фигуры и группы, сброс. Resize — в
 * `scene-transform-ops-resize.test.ts` и `scene-transform-ops-group.test.ts`,
 * числовые поля — в `scene-transform-ops-numeric.test.ts`, группа после
 * трансформа (разгруппировка/копия) — в `scene-group.test.ts`.
 */

const groupOfPair = () => sceneWith(rect(A, 10, 7, 2, 2), rect(B, 12, 7, 2, 2));

describe('transformTarget: цель по выделению', () => {
  it('одиночная фигура без группы — single с локальными/мировыми границами', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3), rect(B, 8, 2, 2, 2));
    const target = transformTarget(scene, select(A));
    expect(target?.kind).toBe('single');
    if (target?.kind !== 'single') return;
    expect(target.primitive.id).toBe(A);
    expect(target.matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(target.localBounds).toEqual({ x: 2, y: 2, w: 4, h: 3 });
    expect(target.worldBounds).toEqual({ x: 2, y: 2, w: 4, h: 3 });
    expect(target.center).toEqual({ x: 4, y: 3.5 });
  });

  it('полная группа — group с объединённым AABB и центром', () => {
    const scene = sceneWith(
      rect(A, 2, 2, 4, 3),
      rect(B, 8, 2, 2, 2),
      rect(C, 14, 10, 2, 2),
    );
    const grouped = groupPrimitives(scene, [A, B])!;
    const target = transformTarget(grouped, select(A, B));
    expect(target?.kind).toBe('group');
    if (target?.kind !== 'group') return;
    expect(target.primitives.map((primitive) => primitive.id)).toEqual([A, B]);
    expect(target.worldBounds).toEqual({ x: 2, y: 2, w: 8, h: 3 });
    expect(target.center).toEqual({ x: 6, y: 3.5 });
  });

  it('одиночный участник группы, неполная/смешанная выборка и токены — null', () => {
    const scene = sceneWith(
      rect(A, 2, 2, 4, 3),
      rect(B, 8, 2, 2, 2),
      rect(C, 14, 10, 2, 2),
    );
    const grouped = groupPrimitives(scene, [A, B])!;
    const withToken = addToken(
      grouped,
      makeToken(scene.grid, { x: 20, y: 12 }, { label: 'T' }),
    );
    expect(transformTarget(grouped, select(A))).toBeNull();
    expect(transformTarget(grouped, select(A, C))).toBeNull();
    expect(transformTarget(grouped, select(A, B, C))).toBeNull();
    expect(transformTarget(grouped, select(C, D))).toBeNull();
    expect(transformTarget(grouped, select('sp_ZZZZZZZZZZ'))).toBeNull();
    expect(transformTarget(grouped, select(A, 'sp_ZZZZZZZZZZ'))).toBeNull();
    expect(transformTarget(withToken, select(A, B, TOKEN))).toBeNull();
    expect(transformTarget(withToken, { kind: 'token', id: TOKEN })).toBeNull();
    expect(
      transformTarget(withToken, {
        kind: 'mixed',
        primitiveIds: [A, B],
        tokenIds: [TOKEN],
      }),
    ).toBeNull();
    expect(transformTarget(grouped, null)).toBeNull();
  });
});

describe('transformFrame: углы и ручка поворота', () => {
  it('одиночная identity-фигура: углы localBounds, ручка над верхом', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const frame = transformFrame(transformTarget(scene, select(A))!);
    expect(frame.kind).toBe('single');
    expect(frame.corners).toEqual({
      nw: { x: 2, y: 2 },
      ne: { x: 6, y: 2 },
      se: { x: 6, y: 5 },
      sw: { x: 2, y: 5 },
    });
    expectPoint(frame.rotateHandle, 4, 1.4);
    expect(frame.center).toEqual({ x: 4, y: 3.5 });
  });

  it('одиночная с матрицей: ориентированная рамка и ручка в локальных осях', () => {
    // Пример §5.1: прямоугольник 6×3 повёрнут на 90° вокруг центра (7, 5.5).
    const scene = sceneWith(rect(A, 4, 4, 6, 3, [0, 1, -1, 0, 12.5, -1.5]));
    const frame = transformFrame(transformTarget(scene, select(A))!);
    expectPoint(frame.corners.nw, 8.5, 2.5);
    expectPoint(frame.corners.ne, 8.5, 8.5);
    expectPoint(frame.corners.se, 5.5, 8.5);
    expectPoint(frame.corners.sw, 5.5, 2.5);
    // Локальная точка (cx, y − 0.6) = (7, 3.4) → M·(7, 3.4) = (9.1, 5.5).
    expectPoint(frame.rotateHandle, 9.1, 5.5);
    expectPoint(frame.center, 7, 5.5);
  });

  it('отражённая фигура: ручка идёт вдоль локальной −y', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3, [1, 0, 0, -1, 0, 5]));
    const frame = transformFrame(transformTarget(scene, select(A))!);
    // Локальная точка (4, 1.4); отражение по y: y' = 5 − y = 3.6.
    expectPoint(frame.rotateHandle, 4, 3.6);
    expectPoint(frame.corners.nw, 2, 3);
    expectPoint(frame.corners.sw, 2, 0);
  });

  it('группа: мировой AABB и ручка над его верхней стороной', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3), rect(B, 8, 2, 2, 2));
    const grouped = groupPrimitives(scene, [A, B])!;
    const frame = transformFrame(transformTarget(grouped, select(A, B))!);
    expect(frame.kind).toBe('group');
    expect(frame.corners).toEqual({
      nw: { x: 2, y: 2 },
      ne: { x: 10, y: 2 },
      se: { x: 10, y: 5 },
      sw: { x: 2, y: 5 },
    });
    expectPoint(frame.rotateHandle, 6, 1.4);
    expectPoint(frame.center, 6, 3.5);
  });
});

describe('rotationAngleForDrag', () => {
  it('дельта в градусах, канон (−180, 180] и шаг 15°', () => {
    const pivot = { x: 0, y: 0 };
    expect(rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: 0, y: 1 })).toBe(
      90,
    );
    expect(rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: 0, y: -1 })).toBe(
      -90,
    );
    expect(rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: -1, y: 0 })).toBe(
      180,
    );
    expect(rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: 1, y: 0 })).toBe(0);
    expect(
      rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: 0.4, y: 0.9 }),
    ).toBeCloseTo(66.0375, 3);
    expect(
      rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: 0.4, y: 0.9 }, true),
    ).toBe(60);
    // −179.94° после шага 15° — это −180 → канон 180.
    expect(
      rotationAngleForDrag(pivot, { x: 1, y: 0 }, { x: -1, y: -0.001 }, true),
    ).toBe(180);
    expect(
      rotationAngleForDrag(
        { x: Number.NaN, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
      ),
    ).toBe(0);
  });
});

describe('rotateTarget: одиночная фигура', () => {
  it('поворот 90° вокруг центра мирового AABB даёт точную матрицу', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const rotated = rotateTarget(scene, transformTarget(scene, select(A))!, 90);
    expect(rotated).not.toBe(scene);
    expectMatrix(primitiveOf(rotated, A).matrix, [0, 1, -1, 0, 7.5, -0.5]);
    // Мир — образ локального прямоугольника; центр (4, 3.5) на месте.
    const bounds = primitiveWorldBounds(primitiveOf(rotated, A));
    expect(bounds.x).toBeCloseTo(2.5, 6);
    expect(bounds.y).toBeCloseTo(1.5, 6);
    expect(bounds.w).toBeCloseTo(3, 6);
    expect(bounds.h).toBeCloseTo(4, 6);
  });

  it('0°/360° и нечисловая дельта — та же сцена; невалидный мир — останов', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const target = transformTarget(scene, select(A))!;
    expect(rotateTarget(scene, target, 0)).toBe(scene);
    expect(rotateTarget(scene, target, 360)).toBe(scene);
    expect(rotateTarget(scene, target, Number.NaN)).toBe(scene);

    // У верхнего края поворот на 90° выводит фигуру за холст — сцена та же.
    const edge = sceneWith(rect(B, 2, 0.5, 6, 3));
    expect(rotateTarget(edge, transformTarget(edge, select(B))!, 90)).toBe(
      edge,
    );
  });

  it('повторный поворот композируется с округлением 1e-6', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    let current = scene;
    for (let index = 0; index < 4; index += 1) {
      current = rotateTarget(current, transformTarget(current, select(A))!, 90);
    }
    // Четыре четверти оборота возвращают локальную форму без матрицы.
    expect(primitiveOf(current, A).matrix).toBeUndefined();
    expect(primitiveOf(current, A)).toMatchObject({
      kind: 'rect',
      x: 2,
      y: 2,
      w: 4,
      h: 3,
    });
  });
});

describe('rotateTarget: группа', () => {
  it("M_i' = D ∘ M_i, groupId сохраняется, identity-участник получает D", () => {
    const grouped = groupPrimitives(groupOfPair(), [A, B])!;
    const groupId = groupOf(grouped, A)!;
    const rotated = rotateTarget(
      grouped,
      transformTarget(grouped, select(A, B))!,
      90,
    );
    expect(rotated).not.toBe(grouped);
    // P = (12, 8): D = [0, 1, -1, 0, 20, -4].
    for (const id of [A, B]) {
      expectMatrix(primitiveOf(rotated, id).matrix, [0, 1, -1, 0, 20, -4]);
      expect(groupOf(rotated, id)).toBe(groupId);
    }
    const a = primitiveWorldBounds(primitiveOf(rotated, A));
    expect(a.x).toBeCloseTo(11, 6);
    expect(a.y).toBeCloseTo(6, 6);
    expect(a.w).toBeCloseTo(2, 6);
    expect(a.h).toBeCloseTo(2, 6);
    // Центр группы после поворота на 90° остался (12, 8).
    const frame = transformFrame(transformTarget(rotated, select(A, B))!);
    expectPoint(frame.center, 12, 8);
  });

  it('участник с матрицей получает D ∘ M', () => {
    const grouped = groupPrimitives(
      sceneWith(
        rect(A, 10, 7, 2, 2),
        rect(B, 12, 7, 2, 2, [0, 1, -1, 0, 21, -5]),
      ),
      [A, B],
    )!;
    const rotated = rotateTarget(
      grouped,
      transformTarget(grouped, select(A, B))!,
      90,
    );
    expectMatrix(primitiveOf(rotated, A).matrix, [0, 1, -1, 0, 20, -4]);
    expectMatrix(primitiveOf(rotated, B).matrix, [-1, 0, 0, -1, 25, 17]);
    expect(groupOf(rotated, B)).toBe(groupOf(grouped, B));
  });
});

describe('resetPrimitiveTransform и матричные помощники', () => {
  it('снимает matrix у одиночной фигуры; без матрицы — та же сцена', () => {
    const original = sceneWith(rect(A, 2, 2, 4, 3), rect(B, 8, 2, 2, 2));
    const rotated = rotateTarget(
      original,
      transformTarget(original, select(A))!,
      90,
    );
    const reset = resetPrimitiveTransform(rotated, A);
    expect(reset).not.toBe(rotated);
    expect(primitiveOf(reset, A).matrix).toBeUndefined();
    expect(primitiveOf(reset, A)).toEqual(primitiveOf(original, A));
    expect(primitiveOf(reset, B)).toBe(primitiveOf(rotated, B));
    expect(resetPrimitiveTransform(reset, A)).toBe(reset);
    expect(resetPrimitiveTransform(reset, 'sp_ZZZZZZZZZZ')).toBe(reset);
  });

  it('hasTransformMatrix / primitiveHasMatrix: identity и отсутствие — false', () => {
    const plain = rect(A, 2, 2, 4, 3);
    const explicitIdentity = rect(B, 2, 2, 4, 3, [1, 0, 0, 1, 0, 0]);
    const rotated = rect(C, 2, 2, 4, 3, [0, 1, -1, 0, 7.5, -0.5]);
    expect(hasTransformMatrix(plain)).toBe(false);
    expect(hasTransformMatrix(explicitIdentity)).toBe(false);
    expect(hasTransformMatrix(rotated)).toBe(true);
    expect(primitiveHasMatrix(plain)).toBe(false);
    expect(primitiveHasMatrix(explicitIdentity)).toBe(false);
    expect(primitiveHasMatrix(rotated)).toBe(true);
  });
});
