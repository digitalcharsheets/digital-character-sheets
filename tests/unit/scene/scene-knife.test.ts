import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  groupPrimitives,
  makeEllipse,
  makeLabel,
  makePath,
  makeRect,
  parseSceneValue,
  pathToSvgD,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE KNIFE ────────────────────────────────────────────────
 * Нож: бесконечная прямая через a–b режет замкнутые не-стены (rect, polygon,
 * closed path) на полигоны, а заполненный эллипс — на две плавные
 * `path`-половины; дырки, стиль, группа и подпись сохраняются; открытые
 * не-стены и метки не трогаются. Стены (открытые части, дуги, проёмы) — в
 * `scene-knife-walls.test.ts` и `scene-knife-window.test.ts`, поиск
 * пересечённых отрезком — в `scene-knife-crossed.test.ts`.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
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
const CIRCLE = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000003',
};

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

/** Только полигоны результата: у них есть `points`/`holes`. */
type PolygonPrimitive = Extract<SceneShapePrimitive, { kind: 'polygon' }>;

function polygons(record: SceneRecord): PolygonPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is PolygonPrimitive => primitive.kind === 'polygon',
  );
}

/** Все вершины результата лежат на сетке 0.5. */
function expectSnapped(record: SceneRecord): void {
  for (const primitive of record.primitives) {
    if (!('points' in primitive)) continue;
    for (const vertex of primitive.points) {
      expect(Number.isInteger(vertex.x * 2)).toBe(true);
      expect(Number.isInteger(vertex.y * 2)).toBe(true);
    }
  }
}

describe('splitClosedPrimitivesByLine: квадрат и круг', () => {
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
    expect(() => parseSceneValue(result.scene, null, true)).not.toThrow();
  });

  it('подпись уходит большей части, а не первой', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(SQUARE),
      [SQUARE.id],
      point(3, 0),
      point(3, 12),
    )!;
    const parts = polygons(result.scene);
    expect(primitiveBounds(parts[0])).toMatchObject({ x: 2, w: 1 });
    expect(primitiveBounds(parts[1])).toMatchObject({ x: 3, w: 7 });
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Зал');
  });

  it('режет круг пополам на плавные замкнутые path-половины, а не 32-угольник', () => {
    const source = sceneWith(CIRCLE);
    const result = splitClosedPrimitivesByLine(
      source,
      [CIRCLE.id],
      point(0, 8),
      point(16, 8),
    )!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([CIRCLE.id]);
    // Половины — замкнутые кривые: дуга плавная (Catmull-Rom → Безье), хорда
    // прямая; polygon-блоков и 32-угольной лестницы нет.
    expect(polygons(result.scene)).toHaveLength(0);
    const parts = result.scene.primitives.filter(
      (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
    );
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.id)).toEqual(result.createdIds);
    for (const part of parts) {
      expect(part.closed).toBe(true);
      expect(part.role).toBe('water');
      expect(part.points.length).toBeGreaterThanOrEqual(12);
      expect(part).not.toHaveProperty('width');
      expect(pathToSvgD(part)).toContain(' C ');
    }
    // Прямая y=8: положительная сторона (низ) первая, затем верх.
    const [bottom, top] = parts.map(primitiveBounds);
    expect(bottom.y).toBeGreaterThan(7.9);
    expect(bottom.y + bottom.h).toBeLessThan(11.2);
    expect(bottom.y + bottom.h / 2).toBeCloseTo(9.5, 0);
    expect(top.y).toBeGreaterThan(4.8);
    expect(top.y + top.h).toBeLessThan(8.1);
    expect(top.y + top.h / 2).toBeCloseTo(6.5, 0);
    expect(bottom.x).toBeCloseTo(top.x, 5);
    // Точки дуги (кроме хорды на y=8) лежат около окружности, а не ступенькой.
    for (const part of parts) {
      for (const anchor of part.points) {
        if (Math.abs(anchor.y - 8) < 1e-9) continue;
        const radius = Math.hypot(anchor.x - 8, anchor.y - 8);
        expect(radius).toBeGreaterThan(2.5);
        expect(radius).toBeLessThan(3.3);
      }
    }
    expectSnapped(result.scene);
    expect(() => parseSceneValue(result.scene, null, true)).not.toThrow();
  });
});

describe('splitClosedPrimitivesByLine: дырки, кривые и несколько фигур', () => {
  it('сохраняет дырку у части, которой она принадлежит', () => {
    const donut: SceneShapePrimitive = {
      id: 'sp_0000000004',
      kind: 'polygon',
      role: 'water',
      opacity: 1,
      points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
      holes: [[point(7, 7), point(9, 7), point(9, 9), point(7, 9)]],
    };
    const result = splitClosedPrimitivesByLine(
      sceneWith(donut),
      [donut.id],
      point(4, 0),
      point(4, 14),
    )!;
    const parts = polygons(result.scene);
    expect(parts).toHaveLength(2);
    expect(primitiveBounds(parts[0])).toMatchObject({ x: 2, w: 2 });
    expect(parts[0].holes).toBeUndefined();
    expect(primitiveBounds(parts[1])).toMatchObject({ x: 4, w: 8 });
    expect(parts[1].holes).toHaveLength(1);
    expect(parts[1].holes?.[0]).toHaveLength(4);
    expectSnapped(result.scene);
    expect(() => parseSceneValue(result.scene, null, true)).not.toThrow();
  });

  it('режет замкнутую кривую в полигон, открытую — пропускает', () => {
    const closedPath: ScenePathPrimitive = makePath(
      GRID,
      [point(3, 3), point(9, 3), point(6, 9)],
      { role: 'hazard', closed: true, label: 'Топь' },
    );
    // Открытая не-стена: нож её не трогает (открытые стены режутся как стены).
    const openPath = makePath(GRID, [point(3, 12), point(9, 12)], {
      role: 'decor',
      closed: false,
    });
    const line = makeLabel(GRID, point(6, 12), 'Линия');
    const source = sceneWith(closedPath, openPath, line);
    const result = splitClosedPrimitivesByLine(
      source,
      [closedPath.id, openPath.id, line.id],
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
      result.scene.primitives.find((primitive) => primitive.id === line.id),
    ).toEqual(line);
    const parts = polygons(result.scene);
    expect(parts.every((part) => part.role === 'hazard')).toBe(true);
    expect(parts.some((part) => part.label === 'Топь')).toBe(true);
    expectSnapped(result.scene);
    expect(() => parseSceneValue(result.scene, null, true)).not.toThrow();
  });

  it('режет несколько фигур за один проход и вставляет части на их места', () => {
    const source = sceneWith(SQUARE, CIRCLE);
    const result = splitClosedPrimitivesByLine(
      source,
      [SQUARE.id, CIRCLE.id],
      point(8, 0),
      point(8, 16),
    )!;
    expect(result.cutIds).toEqual([SQUARE.id, CIRCLE.id]);
    expect(result.createdIds).toHaveLength(4);
    // Квадрат (2..10) → [2..8] + [8..10]; круг (cx=8) → две половины.
    const created = result.scene.primitives.filter(
      (primitive): primitive is SceneShapePrimitive =>
        primitive.kind !== 'label' && result.createdIds.includes(primitive.id),
    );
    expect(created).toHaveLength(4);
    expect(result.scene.primitives[0].id).toBe(result.createdIds[0]);
    expect(result.scene.primitives[1].id).toBe(result.createdIds[1]);
    expect(primitiveBounds(created[0])).toMatchObject({ x: 2, w: 6 });
    expect(primitiveBounds(created[1])).toMatchObject({ x: 8, w: 2 });
    expect(created[2]).toMatchObject({
      kind: 'path',
      closed: true,
      role: 'water',
    });
    expect(created[3]).toMatchObject({
      kind: 'path',
      closed: true,
      role: 'water',
    });
    expectSnapped(result.scene);
    expect(() => parseSceneValue(result.scene, null, true)).not.toThrow();
  });
});

describe('splitClosedPrimitivesByLine: границы и группы', () => {
  it('не трогает фигуру, если прямая её не пересекает', () => {
    const source = sceneWith(SQUARE);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [SQUARE.id],
        point(0, 0),
        point(0, 16),
      ),
    ).toBeNull();
    // Вдоль верхнего ребра: все точки по одну сторону, разрез не состоялся.
    expect(
      splitClosedPrimitivesByLine(
        source,
        [SQUARE.id],
        point(0, 2),
        point(16, 2),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(source, [], point(6, 0), point(6, 12)),
    ).toBeNull();
    // Совпавшие a и b не задают прямую.
    expect(
      splitClosedPrimitivesByLine(
        source,
        [SQUARE.id],
        point(6, 6),
        point(6, 6),
      ),
    ).toBeNull();
    // Только незамкнутые не-стены: полилиния и метка (открытые стены —
    // отдельный случай, см. scene-knife-walls.test.ts).
    const polyline: SceneShapePrimitive = {
      id: 'sp_0000000005',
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
    const result = splitClosedPrimitivesByLine(
      sceneWith(SQUARE),
      [SQUARE.id],
      point(2.2, 0),
      point(2.2, 16),
    )!;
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
