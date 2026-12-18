import { describe, expect, it } from 'vitest';

import {
  booleanOperation,
  canBoolean,
  isClosedPrimitive,
  parseSceneValue,
  type BooleanOperationRequest,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  expectedArea,
  expectWorldResult,
  operandCircle,
  operandRect,
  operandRotatedArcPath,
  resultArea,
  runBooleanOrThrow,
  sceneOf,
} from '@tests/support/affine-csg';
import { rect } from '@tests/support/curve-ops-shapes';
import {
  arcPrimitive,
  pathPrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';

/**
 * Ошибки мирового CSG и контракт `boolean.ts`: невалидные/вырожденные
 * операнды, результат вне сетки и лимит точек сцены отказывают с причиной и
 * не мутируют сцену; стиль/порядок/`groupId`/подпись/`width` наследуются как
 * в v7, результат — identity в мире.
 */

function snapshot(scene: SceneRecord): string {
  return JSON.stringify(scene);
}

function expectFailure(
  scene: SceneRecord,
  request: BooleanOperationRequest,
  reason: 'invalid_operands' | 'degenerate' | 'numeric' | 'limit',
): void {
  const before = snapshot(scene);
  const result = booleanOperation(scene, request);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.reason).toBe(reason);
  expect(snapshot(scene)).toBe(before);
}

describe('ошибки мирового CSG: сцена не мутируется', () => {
  it('невалидные операнды: метка, полилиния, открытая дуга, открытый path', () => {
    const base = operandCircle('sp_A000000001', ROTATE_30);
    const cases: ScenePrimitive[] = [
      {
        id: 'sp_A000000002',
        kind: 'label',
        x: 8,
        y: 8,
        text: 'Зона',
        opacity: 1,
        matrix: ROTATE_30,
      },
      {
        id: 'sp_A000000002',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 6, y: 6 },
          { x: 10, y: 10 },
        ],
        width: 0.4,
        matrix: ROTATE_30,
      },
      {
        ...arcPrimitive({ closed: false, matrix: ROTATE_30 }),
        id: 'sp_A000000002',
      },
      {
        ...pathPrimitive({
          matrix: ROTATE_30,
          contours: [
            {
              closed: false,
              start: { x: 4, y: 6 },
              segments: [{ type: 'L', x: 8, y: 6 }],
            },
          ],
        }),
        id: 'sp_A000000002',
      },
    ];
    for (const other of cases) {
      expect(isClosedPrimitive(other), `${other.kind} не область`).toBe(false);
      const scene = sceneOf(base, other);
      expect(canBoolean(scene, [base.id, other.id])).toBe(false);
      expectFailure(
        scene,
        { kind: 'merge', ids: [base.id, other.id] },
        'invalid_operands',
      );
    }
  });

  it('один операнд, неизвестный id и baseId вне ids → invalid_operands', () => {
    const base = operandCircle('sp_A000000001', ROTATE_30);
    const cut = operandRect('sp_A000000002', ROTATE_30, {
      x: 7,
      y: 7,
      w: 2,
      h: 2,
    });
    const scene = sceneOf(base, cut);
    expectFailure(scene, { kind: 'merge', ids: [base.id] }, 'invalid_operands');
    expectFailure(
      scene,
      { kind: 'merge', ids: [base.id, 'sp_ZZZZZZZZZZ'] },
      'invalid_operands',
    );
    expectFailure(
      scene,
      { kind: 'subtract', ids: [base.id, cut.id], baseId: 'sp_ZZZZZZZZZZ' },
      'invalid_operands',
    );
  });

  it('вырожденный замкнутый path (нулевая площадь) → invalid_operands', () => {
    const base = operandCircle('sp_A000000001', ROTATE_30);
    const degenerate: ScenePrimitive = {
      id: 'sp_A000000002',
      kind: 'path',
      role: 'floor',
      opacity: 1,
      fillRule: 'evenodd',
      matrix: ROTATE_30,
      contours: [
        {
          closed: true,
          start: { x: 4, y: 4 },
          segments: [
            { type: 'L', x: 8, y: 4 },
            { type: 'L', x: 4, y: 4 },
          ],
        },
      ],
    };
    // План пропускает замкнутый path, но ядро видит нулевые габариты/площадь.
    expect(isClosedPrimitive(degenerate)).toBe(true);
    const scene = sceneOf(base, degenerate);
    expectFailure(
      scene,
      { kind: 'merge', ids: [base.id, degenerate.id] },
      'invalid_operands',
    );
  });

  it('операнд с матрицей выводит результат за сетку → degenerate, без снапа', () => {
    // Локально круг (20, 8) r=2 валиден (рамка 18…22 на 0.5), но сдвиг +4
    // уводит мир в x 22…26 > cols: маппинг обязан отказать, а не обрезать.
    const circle = operandCircle('sp_A000000001', [1, 0, 0, 1, 4, 0], {
      cx: 20,
      cy: 8,
      r: 2,
    });
    const inner = operandRect('sp_A000000002', [1, 0, 0, 1, 4, 0], {
      x: 19.5,
      y: 7.5,
      w: 1,
      h: 1,
    });
    const scene = sceneOf(circle, inner);
    expectFailure(
      scene,
      { kind: 'subtract', ids: [circle.id, inner.id] },
      'degenerate',
    );
  });

  it('лимит точек сцены (totalPointsPerScene) → limit, сцена не мутируется', () => {
    // 148 квадратов = 592 точки + два эллипса-операнда = 600 (ровно лимит).
    // После удаления операндов свободно 8 точек, а кольцо из двух A-контуров
    // требует 12 → отказ `limit`.
    const fillers: ScenePrimitive[] = [];
    for (let index = 0; index < 148; index += 1) {
      const x = (index % 24) * 0.5;
      const y = Math.floor(index / 24) * 0.5;
      fillers.push({
        id: `sp_F${String(index).padStart(9, '0')}`,
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x,
        y,
        w: 0.5,
        h: 0.5,
      });
    }
    const base = operandCircle('sp_A000000001', ROTATE_30, { r: 3 });
    const cut = operandCircle('sp_A000000002', ROTATE_30, { r: 1.5 });
    const scene = sceneOf(...fillers, base, cut);
    expect(() => parseSceneValue(scene, null, false)).not.toThrow();
    expectFailure(scene, { kind: 'subtract', ids: [base.id, cut.id] }, 'limit');
  });

  it('замкнутые matrix-операнды проходят canBoolean/isClosedPrimitive', () => {
    const base = operandCircle('sp_A000000001', ROTATE_30);
    const cut = operandRect('sp_A000000002', ROTATE_30, {
      x: 7,
      y: 7,
      w: 2,
      h: 2,
    });
    const closedArc = {
      ...arcPrimitive({ closed: true, matrix: ROTATE_30 }),
      id: 'sp_A000000003',
    };
    expect(isClosedPrimitive(base)).toBe(true);
    expect(isClosedPrimitive(cut)).toBe(true);
    expect(isClosedPrimitive(closedArc)).toBe(true);
    const scene = sceneOf(base, cut, closedArc);
    expect(canBoolean(scene, [base.id, cut.id])).toBe(true);
    expect(canBoolean(scene, [base.id, closedArc.id])).toBe(true);
  });
});

describe('стиль, порядок, группа и подпись результата под матрицей', () => {
  it('merge: стиль верхнего операнда, подпись у части, место вставки и группа', () => {
    const bottom = {
      ...rect(1, 1, 2, 2, 'floor'),
      id: 'sp_D000000001',
      label: 'Низ',
    };
    const top = {
      ...rect(18, 1, 2, 2, 'water'),
      id: 'sp_D000000004',
      label: 'Верх',
    };
    const base = operandCircle('sp_A000000001', ROTATE_30, {
      role: 'water',
      opacity: 0.7,
      label: 'Озеро',
      dash: true,
      dashSpacing: 2,
      groupId: 'grp_0000000001',
    });
    const inner = operandRect('sp_A000000002', ROTATE_30, {
      x: 7,
      y: 7,
      w: 2,
      h: 2,
      role: 'floor',
      opacity: 0.5,
      label: 'Квадрат',
      dash: false,
      dashSpacing: 3,
      groupId: 'grp_0000000001',
    });
    // Третий участник группы остаётся в сцене: группа результата сохраняется;
    // стиль и подпись — с верхнего выбранного операнда (прямоугольник).
    const extra = {
      ...rect(12, 12, 1, 1, 'floor'),
      id: 'sp_D000000005',
      groupId: 'grp_0000000001',
    };
    const source = sceneOf(bottom, base, inner, top, extra);
    const merged = booleanOperation(source, {
      kind: 'merge',
      ids: [base.id, inner.id],
    });
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    // Место вставки — позиция верхнего операнда; остальные фигуры и z-order целы.
    expect(merged.scene.primitives.map((primitive) => primitive.id)).toEqual([
      bottom.id,
      merged.createdIds[0],
      top.id,
      extra.id,
    ]);
    const shapes = merged.scene.primitives;
    expectWorldResult(shapes);
    expect(shapes[1]).toMatchObject({
      role: 'floor',
      opacity: 0.5,
      label: 'Квадрат',
      dash: false,
      dashSpacing: 3,
      groupId: 'grp_0000000001',
    });
    expect((shapes[1] as { width?: number }).width).toBeUndefined();
    expect(resultArea([shapes[1]])).toBeCloseTo(
      expectedArea('merge', [base, inner], ROTATE_30),
      5,
    );

    // Группа из одних операндов растворяется (как в v7).
    const alone = runBooleanOrThrow('merge', [base, inner]);
    expect(alone).toHaveLength(1);
    expect((alone[0] as { groupId?: string }).groupId).toBeUndefined();
    expect((alone[0] as { label?: string }).label).toBe('Квадрат');
  });

  it('subtract с явной baseId: база выбирается по id, стиль — с верхнего', () => {
    const base = operandCircle('sp_A000000001', ROTATE_30, {
      role: 'water',
      label: 'База',
    });
    const cut = operandRect('sp_A000000002', ROTATE_30, {
      x: 7,
      y: 7,
      w: 2,
      h: 2,
      role: 'floor',
      label: 'Вырез',
      opacity: 0.4,
    });
    const scene = sceneOf(base, cut);
    // Порядок ids обратный, но база задана явно — вычитается прямоугольник.
    const result = booleanOperation(scene, {
      kind: 'subtract',
      ids: [cut.id, base.id],
      baseId: base.id,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const shapes = result.scene.primitives;
    expect(shapes).toHaveLength(1);
    expectWorldResult(shapes);
    expect(resultArea(shapes)).toBeCloseTo(
      expectedArea('subtract', [base, cut], ROTATE_30),
      5,
    );
    expect(shapes[0]).toMatchObject({
      role: 'floor',
      opacity: 0.4,
      label: 'Вырез',
    });
    // Обратная база (прямоугольник минус круг) пуста — легальный пустой итог.
    const empty = booleanOperation(scene, {
      kind: 'subtract',
      ids: [base.id, cut.id],
      baseId: cut.id,
    });
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.scene.primitives).toHaveLength(0);
      expect(empty.createdIds).toEqual([]);
    }
  });

  it('width операнда не наследуется результатом (как в v7)', () => {
    const ellipse = {
      ...operandRotatedArcPath('sp_A000000001', ROTATE_30),
      width: 0.4,
    };
    const inner = operandRect('sp_A000000002', ROTATE_30, {
      x: 7.5,
      y: 7.5,
      w: 1,
      h: 1,
    });
    const result = runBooleanOrThrow('subtract', [ellipse, inner]);
    expect(result).toHaveLength(1);
    expectWorldResult(result);
    expect((result[0] as { width?: number }).width).toBeUndefined();
    expect(result[0].kind).toBe('path');
  });
});
