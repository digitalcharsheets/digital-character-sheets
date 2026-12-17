import { describe, expect, it } from 'vitest';

import {
  groupPrimitives,
  makeEllipse,
  makeLabel,
  makePath,
  makeRect,
  pathToSvgD,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  expectValidScene,
  point,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: FILLS (OLD SHAPES + PATH) ─────────────────────
 * Нож: бесконечная прямая через a–b режет замкнутые не-стены. Старые
 * rect/polygon остаются `polygon` с привязкой к 0.5 (как раньше), замкнутый
 * v7 `path` — замкнутым `path` (C сохраняются, дырки/части, точные концы).
 * Дырки, стиль, группа и подпись сохраняются; открытые не-стены и метки не
 * трогаются. Круги/эллипсы (→ `arc`) — в `scene-knife-ellipse.test.ts`,
 * `path`-контуры — в `scene-knife-curves.test.ts`, стены — в
 * `scene-knife-walls.test.ts` и `scene-knife-open-walls.test.ts`.
 */

const POLYGON = /^sp_[0-9A-HJKMNP-TV-Z]{10}$/;

const SQUARE: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'floor')!,
  id: 'sp_0000000001',
  label: 'Зал',
  dash: true,
  dashSpacing: 3,
  opacity: 0.7,
};
const OTHER: SceneShapePrimitive = {
  ...makeRect(GRID, point(12, 2), point(16, 6), 'wall')!,
  id: 'sp_0000000002',
};
const CIRCLE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000003',
};

/** Только полигоны результата: у них есть `points`/`holes`. */
type PolygonPrimitive = Extract<SceneShapePrimitive, { kind: 'polygon' }>;

function polygons(record: SceneRecord): PolygonPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is PolygonPrimitive => primitive.kind === 'polygon',
  );
}

function arcs(record: SceneRecord): SceneArcPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is SceneArcPrimitive => primitive.kind === 'arc',
  );
}

function paths(record: SceneRecord): ScenePathPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

/** Все вершины старых фигур результата лежат на сетке 0.5. */
function expectSnapped(record: SceneRecord): void {
  for (const primitive of record.primitives) {
    if (!('points' in primitive)) continue;
    for (const vertex of primitive.points) {
      expect(Number.isInteger(vertex.x * 2)).toBe(true);
      expect(Number.isInteger(vertex.y * 2)).toBe(true);
    }
  }
}

function splitOne(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive),
    [primitive.id],
    a,
    b,
  );
}

describe('splitClosedPrimitivesByLine: квадрат и старые полигоны', () => {
  it('режет квадрат пополам, сохраняет стиль и отдаёт подпись первой части', () => {
    const source = sceneWith(SQUARE);
    const result = splitClosedPrimitivesByLine(
      source,
      [SQUARE.id],
      point(6, 0),
      point(6, 12),
    )!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([SQUARE.id]);
    expect(result.createdIds).toHaveLength(2);
    expect(result.createdIds.every((id) => POLYGON.test(id))).toBe(true);

    const parts = polygons(result.scene);
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.id)).toEqual(result.createdIds);
    // Прямая x=6: положительная сторона (слева) идёт первой.
    expect(primitiveBounds(parts[0])).toEqual({ x: 2, y: 2, w: 4, h: 8 });
    expect(primitiveBounds(parts[1])).toEqual({ x: 6, y: 2, w: 4, h: 8 });
    // Площади равны — подпись остаётся у первой части.
    expect(parts[0].label).toBe('Зал');
    expect(parts[1].label).toBeUndefined();
    for (const part of parts) {
      expect(part).toMatchObject({
        kind: 'polygon',
        role: 'floor',
        opacity: 0.7,
        dash: true,
        dashSpacing: 3,
      });
    }
    // Оригинал исчез, части встали на его место (первый примитив сцены).
    expect(result.scene.primitives[0].id).toBe(parts[0].id);
    expect(
      result.scene.primitives.some((primitive) => primitive.id === SQUARE.id),
    ).toBe(false);
    expectSnapped(result.scene);
    expectValidScene(result.scene);
  });

  it('подпись уходит большей части, а не первой', () => {
    const result = splitOne(SQUARE, point(3, 0), point(3, 12))!;
    const parts = polygons(result.scene);
    expect(primitiveBounds(parts[0])).toMatchObject({ x: 2, w: 1 });
    expect(primitiveBounds(parts[1])).toMatchObject({ x: 3, w: 7 });
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Зал');
  });

  it('сохраняет дырку у части, которой она принадлежит', () => {
    const donut: SceneShapePrimitive = {
      id: 'sp_0000000004',
      kind: 'polygon',
      role: 'water',
      opacity: 1,
      points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
      holes: [[point(7, 7), point(9, 7), point(9, 9), point(7, 9)]],
    };
    const result = splitOne(donut, point(4, 0), point(4, 14))!;
    const parts = polygons(result.scene);
    expect(parts).toHaveLength(2);
    expect(primitiveBounds(parts[0])).toMatchObject({ x: 2, w: 2 });
    expect(parts[0].holes).toBeUndefined();
    expect(primitiveBounds(parts[1])).toMatchObject({ x: 4, w: 8 });
    expect(parts[1].holes).toHaveLength(1);
    expect(parts[1].holes?.[0]).toHaveLength(4);
    expectSnapped(result.scene);
    expectValidScene(result.scene);
  });

  it('режет несколько фигур за один проход и вставляет части на их места', () => {
    // Квадрат [2,10]² и круг (8,8) r=3: квадрат — два polygon, круг — две arc.
    const source = sceneWith(SQUARE, CIRCLE);
    const result = splitClosedPrimitivesByLine(
      source,
      [SQUARE.id, CIRCLE.id],
      point(8, 0),
      point(8, 16),
    )!;
    expect(result.cutIds).toEqual([SQUARE.id, CIRCLE.id]);
    expect(result.createdIds).toHaveLength(4);
    const created = result.scene.primitives.filter((primitive) =>
      result.createdIds.includes(primitive.id),
    );
    expect(result.scene.primitives[0].id).toBe(result.createdIds[0]);
    expect(result.scene.primitives[1].id).toBe(result.createdIds[1]);
    // Квадрат: слева [2,8] и справа [8,10] (polygon, 0.5).
    expect(primitiveBounds(created[0])).toMatchObject({ x: 2, w: 6 });
    expect(primitiveBounds(created[1])).toMatchObject({ x: 8, w: 2 });
    expect(created[0].kind).toBe('polygon');
    expect(created[1].kind).toBe('polygon');
    // Круг: две закрытые дуги с точными углами (левая положительная первая).
    expect(created[2]).toMatchObject({
      kind: 'arc',
      closed: true,
      role: 'water',
      start: 90,
      end: 270,
    });
    expect(created[3]).toMatchObject({
      kind: 'arc',
      closed: true,
      role: 'water',
      start: 270,
      end: 450,
    });
    expect(arcs(result.scene)).toHaveLength(2);
    expectSnapped(result.scene);
    expectValidScene(result.scene);
  });
});

describe('splitClosedPrimitivesByLine: замкнутый path и открытые не-стены', () => {
  it('режет замкнутую кривую в path с C (de Casteljau), открытую и метку пропускает', () => {
    const closedPath: ScenePathPrimitive = {
      ...makePath(GRID, [point(3, 3), point(9, 3), point(6, 9)], {
        role: 'hazard',
        closed: true,
        label: 'Топь',
      }),
      id: 'sp_0000000005',
    };
    // Открытая не-стена: нож её не трогает (открытые стены режутся как стены).
    const openPath: ScenePathPrimitive = {
      ...makePath(GRID, [point(3, 12), point(9, 12)], {
        role: 'decor',
        closed: false,
      }),
      id: 'sp_0000000006',
    };
    const label = makeLabel(GRID, point(6, 12), 'Линия');
    const source = sceneWith(closedPath, openPath, label);
    const result = splitClosedPrimitivesByLine(
      source,
      [closedPath.id, openPath.id, label.id],
      point(6, 0),
      point(6, 14),
    )!;
    expect(result.cutIds).toEqual([closedPath.id]);
    expect(result.createdIds).toHaveLength(2);
    // Открытая кривая и метка остались как были.
    expect(
      result.scene.primitives.find((primitive) => primitive.id === openPath.id),
    ).toEqual(openPath);
    expect(
      result.scene.primitives.find((primitive) => primitive.id === label.id),
    ).toEqual(label);
    const parts = paths(result.scene).filter((part) =>
      result.createdIds.includes(part.id),
    );
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.kind).toBe('path');
      expect(part.role).toBe('hazard');
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      // Кубики остаются кубиками (de Casteljau); край разреза — прямая,
      // дуг и L-лестницы нет.
      const types = part.contours[0].segments.map((segment) => segment.type);
      expect(types).toContain('C');
      expect(types).not.toContain('A');
      expect(types.filter((type) => type === 'L')).toHaveLength(1);
      expect(pathToSvgD(part)).toContain(' C ');
      expect(part).not.toHaveProperty('width');
    }
    expect(parts.some((part) => part.label === 'Топь')).toBe(true);
    expect(parts.filter((part) => part.label === 'Топь')).toHaveLength(1);
    expectValidScene(result.scene);
  });

  it('не трогает фигуру, если прямая её не пересекает', () => {
    const source = sceneWith(SQUARE);
    expect(splitOne(SQUARE, point(0, 0), point(0, 16))).toBeNull();
    // Вдоль верхнего ребра: все точки по одну сторону, разрез не состоялся.
    expect(splitOne(SQUARE, point(0, 2), point(16, 2))).toBeNull();
    expect(
      splitClosedPrimitivesByLine(source, [], point(6, 0), point(6, 12)),
    ).toBeNull();
    // Совпавшие a и b не задают прямую.
    expect(splitOne(SQUARE, point(6, 6), point(6, 6))).toBeNull();
    // Только незамкнутые не-стены: полилиния и метка.
    const polyline: SceneShapePrimitive = {
      id: 'sp_0000000007',
      kind: 'polyline',
      role: 'decor',
      opacity: 1,
      points: [point(2, 6), point(10, 6)],
    };
    const label = makeLabel(GRID, point(6, 6), 'Метка');
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(polyline, label),
        [polyline.id, label.id],
        point(6, 0),
        point(6, 12),
      ),
    ).toBeNull();
  });

  it('если после привязки одна сторона схлопнулась — возвращает одну часть', () => {
    const result = splitOne(SQUARE, point(2.2, 0), point(2.2, 16))!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([SQUARE.id]);
    // Полоса 2…2.2 привязалась к нулевой ширине и отброшена; осталась
    // целая фигура, но уже как новый полигон.
    expect(result.createdIds).toHaveLength(1);
    const parts = polygons(result.scene);
    expect(parts).toHaveLength(1);
    expect(primitiveBounds(parts[0])).toEqual({ x: 2, y: 2, w: 8, h: 8 });
    expect(parts[0].label).toBe('Зал');
    expectSnapped(result.scene);
  });

  it('части сохраняют groupId, а группа не распадается', () => {
    let source = sceneWith(SQUARE, OTHER);
    source = groupPrimitives(source, [SQUARE.id, OTHER.id])!;
    const groupId = source.primitives.find(
      (primitive) => primitive.id === SQUARE.id,
    )!.groupId!;
    const result = splitClosedPrimitivesByLine(
      source,
      [SQUARE.id],
      point(6, 0),
      point(6, 12),
    )!;
    const parts = polygons(result.scene);
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(part.groupId).toBe(groupId);
    expect(
      result.scene.primitives.find((primitive) => primitive.id === OTHER.id)
        ?.groupId,
    ).toBe(groupId);
  });
});
