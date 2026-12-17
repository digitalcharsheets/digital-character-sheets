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
  expectPathResult,
  expectValidScene,
  lPath,
  nextPrimitiveId,
  pathArea,
  paths,
  point,
  rect,
  sceneWith,
  singlePathResult,
  subtractFromBase,
  totalPathArea,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * Временный Boolean для v7-`path`: операнд с `path` уплотняется ядром
 * кривых, evenodd-контуры складываются через `xor`, результат — off-grid
 * `path` из замкнутых `L`-контуров: одна связная часть — один `path`, дырки —
 * внутренние контуры. Старые операнды (rect/ellipse/polygon) идут прежним
 * путём и проверяются в `scene-boolean*.test.ts`.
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

  it('объединяет замкнутый path с прямоугольником в один path', () => {
    const PATH = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const RECT = {
      ...rect(5, 5, 6, 6, 'hazard'),
      label: 'Зал',
    };
    const merged = mergePrimitives(sceneWith(PATH, RECT), [PATH.id, RECT.id])!;
    expect(merged).not.toBeNull();
    expect(merged.primitives).toHaveLength(1);
    const result = expectPathResult(merged.primitives[0]);
    // Стиль и подпись — с верхней фигуры (RECT), как у старых операндов.
    expect(result).toMatchObject({
      role: 'hazard',
      label: 'Зал',
    });
    expect(result.id).not.toBe(PATH.id);
    expect(result.id).not.toBe(RECT.id);
    // 6×6 + 6×6 − 3×3 = 63.
    expect(pathArea(result)).toBeCloseTo(63, 6);
    expectValidScene(merged);
  });

  it('объединяет две замкнутые кривые и сохраняет их форму', () => {
    const first = lPath([SQUARE], { role: 'water' });
    const second = lPath(
      [[point(6, 6), point(12, 6), point(12, 12), point(6, 12)]],
      { role: 'floor' },
    );
    const merged = mergePrimitives(sceneWith(first, second), [
      first.id,
      second.id,
    ])!;
    expect(paths(merged)).toHaveLength(1);
    // 36 + 36 − 2×2 = 68.
    expect(totalPathArea(merged)).toBeCloseTo(68, 6);
    expectValidScene(merged);
  });

  it('вычитает path из path: дырка становится внутренним контуром', () => {
    const base = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const clip = rect(5, 5, 2, 2, 'hazard');
    const result = subtractFromBase(base, clip)!;
    const shape = singlePathResult(result);
    expect(shape.contours).toHaveLength(2);
    expect(shape.role).toBe('hazard');
    expect(shape.label).toBeUndefined();
    // Квадрат 6×6 минус вырез 2×2 внутри = 32.
    expect(pathArea(shape)).toBeCloseTo(32, 6);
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
    const shape = singlePathResult(result);
    expect(shape).toMatchObject({
      role: 'water',
      label: 'Озеро',
      dash: true,
      dashSpacing: 3,
    });
    expect(shape.contours).toHaveLength(2);
    expect(pathArea(shape)).toBeCloseTo(60, 6);
    expectValidScene(result);
  });

  it('явная база path: вычитает прямоугольник и сохраняет подпись верхнего', () => {
    const base = lPath([SQUARE], { role: 'water', label: 'Озеро' });
    const clip = { ...rect(5, 5, 2, 2, 'hazard'), label: 'Зал' };
    const result = subtractFromPrimitives(sceneWith(base, clip), base.id, [
      clip.id,
      base.id,
    ])!;
    const shape = expectPathResult(result.primitives[0]);
    expect(shape).toMatchObject({ role: 'hazard', label: 'Зал' });
    // База 6×6, вырез 2×2 внутри → 32.
    expect(pathArea(shape)).toBeCloseTo(32, 6);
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
    expect(paths(mergedTriple)[0].groupId).toBe(groupId);
  });

  it('пустой результат вычитания и сбой геометрии дают null', () => {
    const inner = lPath(
      [[point(5, 5), point(7, 5), point(7, 7), point(5, 7)]],
      { role: 'water' },
    );
    const cover = rect(2, 2, 10, 10, 'floor');
    const source = sceneWith(inner, cover);
    // База целиком внутри вырезающего прямоугольника: пусто → null и тост.
    expect(canBoolean(source, [inner.id, cover.id])).toBe(true);
    expect(subtractPrimitives(source, [inner.id, cover.id])).toBeNull();
    expect(
      subtractFromPrimitives(source, inner.id, [inner.id, cover.id]),
    ).toBeNull();
    // Исходная сцена не тронута.
    expect(source.primitives).toHaveLength(2);

    // Вырожденная дуга внутри замкнутого контура: кольца нет → сбой → null.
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
});
