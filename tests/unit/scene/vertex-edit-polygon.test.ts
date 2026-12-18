import { describe, expect, it } from 'vitest';

import {
  addVertexAt,
  deleteVertexHandle,
  describeVertexHandles,
  moveVertexHandle,
  nudgeVertexHandle,
  primitiveBounds,
  primitiveContainsPoint,
  type ScenePrimitive,
} from '@/lib/scene';

import { point, sceneWith } from '@tests/support/curve-ops-shapes';
import {
  polygonPrimitive,
  polylinePrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';
import {
  expectStrictVertexScene,
  handleOf,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * polygon/polyline в vertex editing: дескриптор вершин (включая дырки),
 * перетаскивание со snap 0.5 и клэмпом, legacy off-grid (двигается только
 * выбранная вершина), добавление на ребро, удаление с минимумами, матрица
 * v8 (ручки в мире, обратный перевод указателя), неизменяемость и один
 * новый `SceneRecord` на вызов.
 */

type PolygonPrimitive = Extract<ScenePrimitive, { kind: 'polygon' }>;

function squareWithoutHoles(): PolygonPrimitive {
  return {
    id: 'sp_0000000009',
    kind: 'polygon',
    role: 'floor',
    opacity: 1,
    points: [point(2, 2), point(8, 2), point(8, 6), point(2, 6)],
  };
}

describe('дескриптор и перетаскивание вершин', () => {
  it('полигон отдаёт вершины внешнего кольца и дырок в мировых координатах', () => {
    const polygon = polygonPrimitive();
    const set = describeVertexHandles(polygon);
    expect(set.kind).toBe('polygon');
    expect(set.editable).toBe(true);
    expect(set.handles.map((handle) => handle.id)).toEqual([
      'poly:0:0',
      'poly:0:1',
      'poly:0:2',
      'poly:0:3',
      'poly:1:0',
      'poly:1:1',
      'poly:1:2',
      'poly:1:3',
    ]);
    expect(handleOf(set, 'poly:0:2')).toMatchObject({
      kind: 'vertex',
      ring: 0,
      index: 2,
      local: { x: 8, y: 6 },
      world: { x: 8, y: 6 },
    });
    expect(handleOf(set, 'poly:1:0')).toMatchObject({
      kind: 'vertex',
      ring: 1,
      index: 0,
      local: { x: 4, y: 3 },
    });
    expect(set.bounds).toEqual(primitiveBounds(polygon));
    expect(set.pathArcs).toEqual([]);
  });

  it('перетаскивание вершины снапит к 0.5 и клэмпит в сетку; исходник не мутирован', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    const moved = moveVertexHandle(source, polygon.id, 'poly:0:2', {
      x: 5.3,
      y: 4.2,
    });
    expect(moved).not.toBe(source);
    const result = primitiveOf(moved, polygon.id);
    expect(result).not.toBe(polygon);
    expect(result.kind === 'polygon' && result.points[2]).toEqual(
      point(5.5, 4),
    );
    // Остальные вершины и дырка остались как были, исходник не изменился.
    expect(result.kind === 'polygon' && result.points[0]).toEqual(point(2, 2));
    expect(polygon.kind === 'polygon' && polygon.points[2]).toEqual(
      point(8, 6),
    );
    expect(moved.rev).toBe(source.rev);
    expect(moved.updatedAt).toBe(source.updatedAt);
    expect(moved.name).toBe(source.name);
    expectStrictVertexScene(moved);

    const clamped = moveVertexHandle(source, polygon.id, 'poly:0:2', {
      x: -3,
      y: 30,
    });
    const clampedPolygon = primitiveOf(clamped, polygon.id);
    expect(
      clampedPolygon.kind === 'polygon' && clampedPolygon.points[2],
    ).toEqual(point(0, 16));
    expectStrictVertexScene(clamped);

    // Повторный вызов в ту же точку — no-op: исходный документ без нового шага undo.
    const same = moveVertexHandle(source, polygon.id, 'poly:0:0', {
      x: 2.2,
      y: 2.2,
    });
    expect(same).toBe(source);
  });

  it('вершина дырки двигается отдельно от внешнего кольца', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    const moved = moveVertexHandle(source, polygon.id, 'poly:1:2', {
      x: 6.3,
      y: 5.2,
    });
    const result = primitiveOf(moved, polygon.id);
    expect(result.kind).toBe('polygon');
    if (result.kind !== 'polygon') return;
    expect(result.points).toEqual([
      point(2, 2),
      point(8, 2),
      point(8, 6),
      point(2, 6),
    ]);
    expect(result.holes?.[0]?.[2]).toEqual(point(6.5, 5));
    expect(result.holes?.[0]?.[0]).toEqual(point(4, 3));
    expectStrictVertexScene(moved);
  });

  it('legacy off-grid: двигается и снапится только выбранная вершина, PATCH с legacy проходит', () => {
    const legacy: PolygonPrimitive = {
      ...squareWithoutHoles(),
      points: [point(2.3, 2.1), point(8, 2), point(8.6, 6.2), point(2, 6)],
    };
    const source = sceneWith(legacy);
    const moved = moveVertexHandle(source, legacy.id, 'poly:0:0', {
      x: 3.2,
      y: 2.4,
    });
    const result = primitiveOf(moved, legacy.id);
    expect(result.kind).toBe('polygon');
    if (result.kind !== 'polygon') return;
    expect(result.points[0]).toEqual(point(3, 2.5));
    expect(result.points[1]).toEqual(point(8, 2));
    expect(result.points[2]).toEqual(point(8.6, 6.2));
    expect(result.points[3]).toEqual(point(2, 6));
    // Новый PATCH без legacy-допуска отверг бы неизменённые off-grid вершины,
    // а с текущей записью — принимает: legacy-полигон не блокирует сохранение.
    expectStrictVertexScene(moved, source);
    expect(result.points[0]).toEqual(point(3, 2.5));

    // Перемещение уже снапнутой вершины не трогает чужие off-grid координаты.
    const second = moveVertexHandle(source, legacy.id, 'poly:0:1', {
      x: 8.4,
      y: 2.2,
    });
    const secondPolygon = primitiveOf(second, legacy.id);
    expect(secondPolygon.kind === 'polygon' && secondPolygon.points[1]).toEqual(
      point(8.5, 2),
    );
    expect(secondPolygon.kind === 'polygon' && secondPolygon.points[0]).toEqual(
      point(2.3, 2.1),
    );
    expectStrictVertexScene(second, source);
  });

  it('матрица v8: ручки в мире, указатель переводится обратно, локальная сетка 0.5 сохраняется', () => {
    const polygon = polygonPrimitive({ matrix: ROTATE_30 });
    const source = sceneWith(polygon);
    const set = describeVertexHandles(polygon);
    const handle = handleOf(set, 'poly:0:2');
    expect(set.matrix).toEqual(ROTATE_30);
    expect(handle.local).toEqual(point(8, 6));
    expect(handle.world.x).toBeCloseTo(0.866025 * 8 - 0.5 * 6 + 8.937822, 9);
    expect(handle.world.y).toBeCloseTo(0.5 * 8 + 0.866025 * 6 - 1.356406, 9);
    expect(set.bounds).toEqual(primitiveBounds(polygon));

    // Указатель в мире для локальной цели (7.3; 5.2) → снап локально (7.5; 5).
    const [a, b, c, d, e, f] = ROTATE_30;
    const target = {
      x: a * 7.3 + c * 5.2 + e,
      y: b * 7.3 + d * 5.2 + f,
    };
    const moved = moveVertexHandle(source, polygon.id, 'poly:0:2', target);
    const result = primitiveOf(moved, polygon.id);
    expect(result.kind).toBe('polygon');
    if (result.kind !== 'polygon') return;
    expect(result.points[2]).toEqual(point(7.5, 5));
    expect(result.matrix).toEqual(ROTATE_30);
    expectStrictVertexScene(moved);

    // Новая ручка — снова в мире: матрица × новая локальная точка.
    const nextHandle = handleOf(describeVertexHandles(result), 'poly:0:2');
    expect(nextHandle.local).toEqual(point(7.5, 5));
    expect(nextHandle.world.x).toBeCloseTo(a * 7.5 + c * 5 + e, 9);
    expect(nextHandle.world.y).toBeCloseTo(b * 7.5 + d * 5 + f, 9);

    // Указатель ровно в текущей мировой ручке — обратный перевод даёт ту же
    // локальную вершину; после snap это no-op.
    const same = moveVertexHandle(
      source,
      polygon.id,
      'poly:0:0',
      handleOf(describeVertexHandles(polygon), 'poly:0:0').world,
    );
    expect(same).toBe(source);
  });
});

describe('добавление и удаление вершин', () => {
  it('добавляет вершину на внешнее ребро и на ребро дырки со snap 0.5', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    const added = addVertexAt(source, polygon.id, { x: 5, y: 2.2 });
    const result = primitiveOf(added, polygon.id);
    expect(result.kind).toBe('polygon');
    if (result.kind !== 'polygon') return;
    expect(result.points).toHaveLength(5);
    expect(result.points[1]).toEqual(point(5, 2));
    expect(result.points[0]).toEqual(point(2, 2));
    expect(result.points[2]).toEqual(point(8, 2));
    expect(result.holes?.[0]).toHaveLength(4);
    expectStrictVertexScene(added);

    // Ближайшее ребро — верхнее ребро дырки (4,3)–(6,3), а не внешнее (2,2)–(8,2).
    const holeAdded = addVertexAt(source, polygon.id, { x: 5, y: 3.2 });
    const holeResult = primitiveOf(holeAdded, polygon.id);
    expect(holeResult.kind === 'polygon' && holeResult.holes?.[0]).toEqual([
      point(4, 3),
      point(5, 3),
      point(6, 3),
      point(6, 5),
      point(4, 5),
    ]);
    expect(holeResult.kind === 'polygon' && holeResult.points).toHaveLength(4);
    expectStrictVertexScene(holeAdded);
  });

  it('polyline: вершина добавляется только на открытое ребро, без замыкающего', () => {
    const polyline = polylinePrimitive();
    const source = sceneWith(polyline);
    // Точка на середине (2,2)–(8,6): проекция (5;4) уже на сетке 0.5.
    const added = addVertexAt(source, polyline.id, { x: 5, y: 4.1 });
    const result = primitiveOf(added, polyline.id);
    expect(result.kind).toBe('polyline');
    if (result.kind !== 'polyline') return;
    expect(result.points).toEqual([point(2, 2), point(5, 4), point(8, 6)]);
    expect(result.width).toBe(0.4);
    expectStrictVertexScene(added);

    // Клик в существующем конце ребра ничего не добавляет.
    expect(addVertexAt(source, polyline.id, { x: 8.1, y: 6.05 })).toBe(source);
    // У открытой линии нет замыкающего ребра: клик у диагонали (8,6)–(2,2)
    // добавляет вершину на ближайшее реальное ребро — верхнее (2,2)–(8,2).
    const threePoint = polylinePrimitive({
      points: [point(2, 2), point(8, 2), point(8, 6)],
    });
    const openSource = sceneWith(threePoint);
    const openAdded = addVertexAt(openSource, threePoint.id, { x: 5, y: 4.2 });
    const openResult = primitiveOf(openAdded, threePoint.id);
    expect(openResult.kind === 'polyline' && openResult.points).toEqual([
      point(2, 2),
      point(5, 2),
      point(8, 2),
      point(8, 6),
    ]);
    expectStrictVertexScene(openAdded);
  });

  it('удаление вершины: полигон и дырки ≥ 3, линия ≥ 2; ниже минимума — no-op', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    const oneLess = deleteVertexHandle(source, polygon.id, 'poly:0:2');
    const afterOuter = primitiveOf(oneLess, polygon.id);
    expect(afterOuter.kind === 'polygon' && afterOuter.points).toEqual([
      point(2, 2),
      point(8, 2),
      point(2, 6),
    ]);
    expect(afterOuter.kind === 'polygon' && afterOuter.holes?.[0]).toHaveLength(
      4,
    );
    expectStrictVertexScene(oneLess);
    // Внешнее кольцо уже из трёх вершин: следующее удаление отклоняется.
    expect(deleteVertexHandle(oneLess, polygon.id, 'poly:0:0')).toBe(oneLess);

    const holeLess = deleteVertexHandle(source, polygon.id, 'poly:1:0');
    const afterHole = primitiveOf(holeLess, polygon.id);
    expect(afterHole.kind === 'polygon' && afterHole.holes?.[0]).toEqual([
      point(6, 3),
      point(6, 5),
      point(4, 5),
    ]);
    expect(afterHole.kind === 'polygon' && afterHole.points).toHaveLength(4);
    expectStrictVertexScene(holeLess);
    // Дырка из трёх вершин — минимум, дальше нельзя.
    expect(deleteVertexHandle(holeLess, polygon.id, 'poly:1:0')).toBe(holeLess);

    // Линия из двух вершин — минимум; из трёх удаление средней даёт две.
    const twoPoint = polylinePrimitive();
    const twoSource = sceneWith(twoPoint);
    expect(deleteVertexHandle(twoSource, twoPoint.id, 'poly:0:1')).toBe(
      twoSource,
    );
    const threePoint = polylinePrimitive({
      points: [point(2, 2), point(5, 4), point(8, 6)],
    });
    const threeSource = sceneWith(threePoint);
    const shortened = deleteVertexHandle(
      threeSource,
      threePoint.id,
      'poly:0:1',
    );
    const shortenedLine = primitiveOf(shortened, threePoint.id);
    expect(shortenedLine.kind === 'polyline' && shortenedLine.points).toEqual([
      point(2, 2),
      point(8, 6),
    ]);
    expectStrictVertexScene(shortened);
    expect(deleteVertexHandle(shortened, threePoint.id, 'poly:0:0')).toBe(
      shortened,
    );
  });

  it('неизвестный id/ручка и неподдерживаемый вид — исходный документ', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    expect(
      moveVertexHandle(source, 'sp_NOPE00000', 'poly:0:0', point(1, 1)),
    ).toBe(source);
    expect(moveVertexHandle(source, polygon.id, 'poly:9:0', point(1, 1))).toBe(
      source,
    );
    expect(deleteVertexHandle(source, polygon.id, 'poly:0:9')).toBe(source);
    expect(addVertexAt(source, 'sp_NOPE00000', point(1, 1))).toBe(source);
    // NaN-указатель не должен записывать NaN в геометрию.
    expect(
      moveVertexHandle(source, polygon.id, 'poly:0:0', {
        x: Number.NaN,
        y: 2,
      }),
    ).toBe(source);
  });
});

describe('стрелки, габариты и попадание после правки', () => {
  it('nudge двигает вершину шагом локальной сетки 0.5 и упирается в край', () => {
    const polygon = squareWithoutHoles();
    const source = sceneWith(polygon);
    const nudged = nudgeVertexHandle(source, polygon.id, 'poly:0:2', 0.5, -0.5);
    const result = primitiveOf(nudged, polygon.id);
    expect(result.kind === 'polygon' && result.points[2]).toEqual(
      point(8.5, 5.5),
    );
    expectStrictVertexScene(nudged);

    // У края шаг обрезается клэмпом в сетку.
    const atEdge = nudgeVertexHandle(source, polygon.id, 'poly:0:0', -3, -3);
    const edgePolygon = primitiveOf(atEdge, polygon.id);
    expect(edgePolygon.kind === 'polygon' && edgePolygon.points[0]).toEqual(
      point(0, 0),
    );
    expect(nudgeVertexHandle(source, polygon.id, 'poly:0:0', 0, 0)).toBe(
      source,
    );
  });

  it('bounds и contains считаются по обновлённой геометрии', () => {
    const polygon = squareWithoutHoles();
    const source = sceneWith(polygon);
    const moved = moveVertexHandle(source, polygon.id, 'poly:0:2', {
      x: 10.2,
      y: 7.3,
    });
    const result = primitiveOf(moved, polygon.id);
    expect(primitiveBounds(result)).toEqual({ x: 2, y: 2, w: 8, h: 5.5 });
    expect(primitiveContainsPoint(result, point(9, 6.5))).toBe(true);
    expect(primitiveContainsPoint(polygon, point(9, 6.5))).toBe(false);
    expect(primitiveContainsPoint(result, point(9.5, 2.5))).toBe(false);
    // Ручка после переноса — в новой мировой точке, старая точка уже не ручка.
    const set = describeVertexHandles(result);
    expect(handleOf(set, 'poly:0:2').world).toEqual(point(10, 7.5));
    expect(set.bounds).toEqual(primitiveBounds(result));
  });
});
