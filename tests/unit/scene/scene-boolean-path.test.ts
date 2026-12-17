import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  groupPrimitives,
  isClosedPrimitive,
  makePath,
  mergePrimitives,
  subtractFromPrimitives,
  subtractPrimitives,
  type ScenePathPrimitive,
  type ScenePoint,
} from '@/lib/scene';

import {
  expectValidScene,
  lPath,
  nextPrimitiveId,
  pathArea,
  paths,
  point,
  polygonShapeArea,
  rect,
  sceneWith,
  subtractFromBase,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Boolean с v7-`path` без кубиков: L-контуры идут точным CSG. Вершины на 0.5
 * → компактный `polygon` с `holes`; off-grid вершины → `path` из L (без
 * снапа и прореживания). `path` с C-сегментами идёт тем же точным CSG и
 * проверяется в `scene-boolean-curves.test.ts` и `scene-boolean-cubic.test.ts`.
 */

const SQUARE: ScenePoint[] = [
  point(2, 2),
  point(8, 2),
  point(8, 8),
  point(2, 8),
];

describe('булевы операции: v7 path', () => {
  it('isClosedPrimitive и canBoolean понимают замкнутый path, но не открытый', () => {
    const closed = lPath([SQUARE]);
    const open = makePath(GRID, [point(1, 1), point(5, 5)], {
      role: 'wall',
      closed: false,
    });
    const mixed = lPath([SQUARE]);
    mixed.contours.push({
      closed: false,
      start: point(10, 10),
      segments: [{ type: 'L', x: 12, y: 10 }],
    });
    const RECT = rect(5, 5, 6, 6, 'hazard');
    expect(isClosedPrimitive(closed)).toBe(true);
    expect(isClosedPrimitive(mixed)).toBe(true);
    expect(isClosedPrimitive(open)).toBe(false);
    expect(canBoolean(sceneWith(closed, RECT), [closed.id, RECT.id])).toBe(
      true,
    );
    expect(canBoolean(sceneWith(closed, open), [closed.id, open.id])).toBe(
      false,
    );
    expect(canBoolean(sceneWith(closed, RECT), [closed.id])).toBe(false);
  });

  it('объединяет замкнутый L-path с прямоугольником в один polygon', () => {
    const PATH = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const RECT = {
      ...rect(5, 5, 6, 6, 'hazard'),
      label: 'Зал',
    };
    const merged = mergePrimitives(sceneWith(PATH, RECT), [PATH.id, RECT.id])!;
    expect(merged).not.toBeNull();
    expect(merged.primitives).toHaveLength(1);
    const result = merged.primitives[0];
    // Все вершины и пересечения на 0.5 (2, 5, 8, 11) → компактный `polygon`.
    expect(result.kind).toBe('polygon');
    if (result.kind !== 'polygon') return;
    // Стиль и подпись — с верхней фигуры (RECT), как у старых операндов.
    expect(result).toMatchObject({
      role: 'hazard',
      label: 'Зал',
    });
    expect(result.id).not.toBe(PATH.id);
    expect(result.id).not.toBe(RECT.id);
    // 6×6 + 6×6 − 3×3 = 63.
    expect(polygonShapeArea(result)).toBeCloseTo(63, 6);
    expectValidScene(merged);
  });

  it('объединяет две замкнутые L-кривые в один polygon', () => {
    const first = lPath([SQUARE], { role: 'water' });
    const second = lPath(
      [[point(6, 6), point(12, 6), point(12, 12), point(6, 12)]],
      { role: 'floor' },
    );
    const merged = mergePrimitives(sceneWith(first, second), [
      first.id,
      second.id,
    ])!;
    expect(merged.primitives).toHaveLength(1);
    expect(paths(merged)).toHaveLength(0);
    const shape = merged.primitives[0];
    expect(shape.kind).toBe('polygon');
    if (shape.kind !== 'polygon') return;
    // 36 + 36 − 2×2 = 68; стиль верхней (floor).
    expect(polygonShapeArea(shape)).toBeCloseTo(68, 6);
    expect(shape.role).toBe('floor');
    expectValidScene(merged);
  });

  it('вычитает path из path: дырка становится holes полигона', () => {
    const base = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const clip = rect(5, 5, 2, 2, 'hazard');
    const result = subtractFromBase(base, clip)!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape).toMatchObject({ kind: 'polygon', role: 'hazard' });
    if (shape.kind !== 'polygon') return;
    expect(shape.holes).toHaveLength(1);
    expect(shape.label).toBeUndefined();
    // Квадрат 6×6 минус вырез 2×2 внутри = 32.
    expect(polygonShapeArea(shape)).toBeCloseTo(32, 6);
    expectValidScene(result);
  });

  it('вычитает path из прямоугольника: стиль и подпись — с верхнего path', () => {
    const base = rect(2, 2, 8, 8, 'floor');
    const clip = lPath([[point(5, 5), point(7, 5), point(7, 7), point(5, 7)]], {
      role: 'water',
      label: 'Озеро',
      dash: true,
      dashSpacing: 3,
    });
    const result = subtractFromBase(base, clip)!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape).toMatchObject({
      kind: 'polygon',
      role: 'water',
      label: 'Озеро',
      dash: true,
      dashSpacing: 3,
    });
    if (shape.kind !== 'polygon') return;
    expect(shape.holes).toHaveLength(1);
    expect(polygonShapeArea(shape)).toBeCloseTo(60, 6);
    expectValidScene(result);
  });

  it('явная база path: вычитает прямоугольник и сохраняет подпись верхнего', () => {
    const base = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const clip = { ...rect(5, 5, 2, 2, 'hazard'), label: 'Зал' };
    const result = subtractFromPrimitives(sceneWith(base, clip), base.id, [
      clip.id,
      base.id,
    ])!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape).toMatchObject({
      kind: 'polygon',
      role: 'hazard',
      label: 'Зал',
    });
    if (shape.kind !== 'polygon') return;
    expect(shape.holes).toHaveLength(1);
    // База 6×6, вырез 2×2 внутри → 32.
    expect(polygonShapeArea(shape)).toBeCloseTo(32, 6);
    expectValidScene(result);
    // Неверная база (открытая кривая) — null.
    const open = makePath(GRID, [point(1, 1), point(5, 5)], {
      role: 'wall',
      closed: false,
    });
    expect(subtractFromBase(open, base)).toBeNull();
  });

  it('открытая кривая не участвует в булевых операциях', () => {
    const open = makePath(GRID, [point(2, 2), point(8, 8)], {
      role: 'wall',
      closed: false,
    });
    const RECT = rect(4, 4, 4, 4, 'floor');
    const source = sceneWith(RECT, open);
    expect(mergePrimitives(source, [RECT.id, open.id])).toBeNull();
    expect(subtractPrimitives(source, [RECT.id, open.id])).toBeNull();
    expect(canBoolean(source, [RECT.id, open.id])).toBe(false);
  });

  it('группа операндов: результат наследует группу и чистит одиночек', () => {
    const base = lPath([SQUARE], { role: 'water' });
    const clip = rect(5, 5, 2, 2, 'hazard');
    const paired = groupPrimitives(sceneWith(base, clip), [base.id, clip.id])!;
    const merged = mergePrimitives(paired, [base.id, clip.id])!;
    expect(
      merged.primitives.every((primitive) => primitive.groupId === undefined),
    ).toBe(true);

    // Третий участник группы остаётся — результат наследует groupId.
    const third = rect(14, 2, 2, 2, 'floor');
    const triple = groupPrimitives(sceneWith(base, clip, third), [
      base.id,
      clip.id,
      third.id,
    ])!;
    const groupId = triple.primitives.find(
      (primitive) => primitive.id === base.id,
    )!.groupId!;
    const mergedTriple = mergePrimitives(triple, [base.id, clip.id])!;
    const mergedShape = mergedTriple.primitives.find(
      (primitive) => primitive.id !== third.id,
    )!;
    expect(mergedShape.kind).toBe('polygon');
    expect(mergedShape.groupId).toBe(groupId);
  });

  it('пустой результат даёт сцену без операндов, сбой геометрии — null', () => {
    const inner = lPath(
      [[point(5, 5), point(7, 5), point(7, 7), point(5, 7)]],
      { role: 'water' },
    );
    const cover = rect(2, 2, 10, 10, 'floor');
    const source = sceneWith(inner, cover);
    // База целиком внутри вырезающего прямоугольника: пустой результат
    // легален — операнды удалены, новых фигур нет, сцена валидна.
    expect(canBoolean(source, [inner.id, cover.id])).toBe(true);
    const empty = subtractPrimitives(source, [inner.id, cover.id]);
    expect(empty).not.toBeNull();
    expect(empty!.primitives).toHaveLength(0);
    expectValidScene(empty!);
    const emptyFromBase = subtractFromPrimitives(source, inner.id, [
      inner.id,
      cover.id,
    ]);
    expect(emptyFromBase?.primitives).toHaveLength(0);
    // Исходная сцена не тронута.
    expect(source.primitives).toHaveLength(2);

    // Вырожденная дуга внутри замкнутого контура: региона нет → отказ → null.
    const broken: ScenePathPrimitive = {
      id: nextPrimitiveId(),
      kind: 'path',
      role: 'water',
      opacity: 1,
      fillRule: 'evenodd',
      contours: [
        {
          closed: true,
          start: point(5, 5),
          segments: [
            {
              type: 'A',
              rx: 0,
              ry: 0,
              rotation: 0,
              largeArc: false,
              sweep: false,
              x: 5,
              y: 5,
            },
          ],
        },
      ],
    };
    const other = rect(2, 2, 2, 2, 'floor');
    expect(isClosedPrimitive(broken)).toBe(true);
    expect(
      mergePrimitives(sceneWith(broken, other), [broken.id, other.id]),
    ).toBeNull();
  });

  it('off-grid L-path не снапится в polygon: остаётся path из L', () => {
    const off = lPath(
      [[point(2.2, 2), point(7.8, 2), point(7.8, 7), point(2.2, 7)]],
      { role: 'water' },
    );
    const block = rect(5, 4, 4, 4, 'hazard');
    const merged = mergePrimitives(sceneWith(off, block), [off.id, block.id])!;
    expect(merged.primitives).toHaveLength(1);
    const shape = merged.primitives[0];
    expect(shape.kind).toBe('path');
    if (shape.kind !== 'path') return;
    expect(shape).toMatchObject({ role: 'hazard', fillRule: 'evenodd' });
    const segments = shape.contours.flatMap((contour) => contour.segments);
    expect(segments.every((segment) => segment.type === 'L')).toBe(true);
    // 5.6×5 + 4×4 − 2.8×3 = 35.6; вершины off-grid (2.2, 7.8) не округлены.
    expect(pathArea(shape)).toBeCloseTo(35.6, 6);
    const xs = segments.flatMap((segment) =>
      segment.type === 'L' ? [segment.x] : [],
    );
    expect(
      xs.some((value) => Math.abs(value * 2 - Math.round(value * 2)) > 1e-9),
    ).toBe(true);
    expectValidScene(merged);
  });
});
