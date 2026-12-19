import { describe, expect, it } from 'vitest';

import {
  addVertexAtPoint,
  deleteVertexByHandle,
  nudgeVertexByHandle,
  setVertexArcFlags,
  vertexMenuState,
  vertexOverlayFor,
} from '@/components/scene/scene-vertex-edit';

import {
  polylinePrimitive,
  rectPrimitive,
} from '@tests/support/scene-affine-fixtures';
import {
  arcPathScene,
  arcScene,
  blockedArcPathScene,
  maxPointsPolygonScene,
  pathScene,
  polygonScene,
  triangleScene,
} from '@tests/support/scene-vertex-edit';
import { A, sceneWith, select } from '@tests/support/transform-ops';

/**
 * ─── LANDMARK: SCENE VERTEX EDIT MENU MODEL ───────────────────────────────
 * Чистая логика добавления по двойному клику (`maxDistance`), обёрток
 * удаления/стрелок/флагов `A` и доступности пунктов контекстного меню:
 * `canAdd`/`canDelete`/`canToggle*` считаются теми же ops, что и выполнение,
 * поэтому пункт гаснет ровно там, где операция была бы no-op.
 */

describe('addVertexAtPoint: двойной клик с гейтом maxDistance', () => {
  const options = { pxPerCell: 32, pointerType: 'mouse' };

  it('полигон: попадание в ребро добавляет вершину, мимо ребра — нет', () => {
    const scene = polygonScene();
    // Ребро (2,2)–(8,2): 0.1 клетки от него = 3.2 px < 16 px допуска.
    const added = addVertexAtPoint(scene, A, { x: 5, y: 2.1 }, options);
    expect(added).not.toBe(scene);
    const shape = added.primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    expect(shape.points).toEqual([
      { x: 2, y: 2 },
      { x: 5, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ]);
    // Середина полигона: до рёбер 2 клетки = 64 px > 16 px.
    expect(addVertexAtPoint(scene, A, { x: 5, y: 4 }, options)).toBe(scene);
  });

  it('ломаная и path: добавление на сегмент; arc — no-op', () => {
    const line = sceneWith(polylinePrimitive({ id: A }));
    const addedLine = addVertexAtPoint(line, A, { x: 5, y: 4.1 }, options);
    const lineShape = addedLine.primitives[0];
    if (lineShape.kind !== 'polyline') throw new Error('polyline');
    expect(lineShape.points).toEqual([
      { x: 2, y: 2 },
      { x: 5, y: 4 },
      { x: 8, y: 6 },
    ]);

    const path = pathScene();
    const addedPath = addVertexAtPoint(path, A, { x: 5, y: 6.1 }, options);
    expect(addedPath).not.toBe(path);
    const pathShape = addedPath.primitives[0];
    if (pathShape.kind !== 'path') throw new Error('path');
    expect(pathShape.contours[0].start).toEqual({ x: 2, y: 6 });
    expect(pathShape.contours[0].segments).toHaveLength(3);

    const arc = arcScene();
    expect(addVertexAtPoint(arc, A, { x: 11.46, y: 9 }, options)).toBe(arc);
  });

  it('matrix: допуск в экранных px переводится в локальные клетки', () => {
    // Масштаб ×2: ребро локально 2..8 → мир 4..16; 0.35 мира = 0.175 локально.
    const scene = polygonScene({ matrix: [2, 0, 0, 2, 0, 0] });
    // 0.35 мира = 11.2 px < 16 px → добавление.
    expect(addVertexAtPoint(scene, A, { x: 10, y: 4.35 }, options)).not.toBe(
      scene,
    );
    // 0.7 мира = 22.4 px > 16 px → мимо (локально 0.35 > 0.25).
    expect(addVertexAtPoint(scene, A, { x: 10, y: 4.7 }, options)).toBe(scene);
  });

  it('лимит 64 точки: добавление — no-op', () => {
    const points = Array.from({ length: 64 }, (_, index) => ({
      x: 2 + (index % 8) * 0.5,
      y: 2 + Math.floor(index / 8) * 0.5,
    }));
    const scene = polygonScene({ points, holes: [] });
    expect(addVertexAtPoint(scene, A, { x: 2.75, y: 2.1 }, options)).toBe(
      scene,
    );
  });
});

describe('удаление, стрелки и флаги A: обёртки ops', () => {
  it('nudge: 0.5 клетки, Shift — 2.5; no-op возвращает null', () => {
    const scene = polygonScene();
    const small = nudgeVertexByHandle(scene, A, 'poly:0:0', 1, 0, false);
    const smallShape = small?.primitives[0];
    if (!smallShape || smallShape.kind !== 'polygon') throw new Error('poly');
    expect(smallShape.points[0]).toEqual({ x: 2.5, y: 2 });

    const coarse = nudgeVertexByHandle(scene, A, 'poly:0:0', 0, 1, true);
    const coarseShape = coarse?.primitives[0];
    if (!coarseShape || coarseShape.kind !== 'polygon') throw new Error('poly');
    expect(coarseShape.points[0]).toEqual({ x: 2, y: 4.5 });
    expect(nudgeVertexByHandle(scene, A, 'poly:0:0', 0, 0, false)).toBeNull();
  });

  it('delete: полигон ниже минимума и arc — no-op', () => {
    const triangle = triangleScene();
    expect(deleteVertexByHandle(triangle, A, 'poly:0:0')).toBeNull();
    expect(deleteVertexByHandle(arcScene(), A, 'arc:center')).toBeNull();
    const square = polygonScene();
    const removed = deleteVertexByHandle(square, A, 'poly:0:1');
    const shape = removed?.primitives[0];
    if (!shape || shape.kind !== 'polygon') throw new Error('poly');
    expect(shape.points).toHaveLength(3);
  });

  it('setPathArcFlags: валидный toggle меняет флаг, тот же флаг — null', () => {
    const arcPath = arcPathScene();
    const toggled = setVertexArcFlags(arcPath, A, 0, 1, { largeArc: true });
    expect(toggled).not.toBeNull();
    const shape = toggled!.primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    const segment = shape.contours[0].segments[1];
    if (segment.type !== 'A') throw new Error('A');
    expect(segment.largeArc).toBe(true);
    expect(segment.sweep).toBe(true);
    expect(setVertexArcFlags(arcPath, A, 0, 1, { largeArc: false })).toBeNull();
  });
});

describe('vertexMenuState: доступность пунктов меню', () => {
  it('полигон: добавление по точке меню, удаление — только с выбранной ручкой', () => {
    const scene = polygonScene();
    const base = vertexMenuState(scene, select(A), {
      tool: 'select',
      selectedHandleId: null,
      worldPoint: { x: 5, y: 2.1 },
    })!;
    expect(base.primitiveId).toBe(A);
    expect(base.addPoint).toEqual({ x: 5, y: 2.1 });
    expect(base.canAdd).toBe(true);
    expect(base.canDelete).toBe(false);
    expect(base.deleteHandleId).toBeNull();
    expect(base.pathArcs).toEqual([]);

    const withHandle = vertexMenuState(scene, select(A), {
      tool: 'select',
      selectedHandleId: 'poly:0:0',
      worldPoint: null,
    })!;
    expect(withHandle.canAdd).toBe(true);
    expect(withHandle.addPoint).toEqual({ x: 5, y: 4 });
    expect(withHandle.canDelete).toBe(true);
    expect(withHandle.deleteHandleId).toBe('poly:0:0');
  });

  it('минимумы и лимиты: удаление/добавление гаснут там, где ops — no-op', () => {
    const triangle = triangleScene();
    expect(
      vertexMenuState(triangle, select(A), {
        tool: 'select',
        selectedHandleId: 'poly:0:0',
        worldPoint: null,
      })!.canDelete,
    ).toBe(false);
    expect(
      vertexMenuState(sceneWith(polylinePrimitive({ id: A })), select(A), {
        tool: 'select',
        selectedHandleId: 'poly:0:0',
        worldPoint: null,
      })!.canDelete,
    ).toBe(false);

    expect(
      vertexMenuState(maxPointsPolygonScene(), select(A), {
        tool: 'select',
        selectedHandleId: null,
        worldPoint: { x: 2.75, y: 2.1 },
      })!.canAdd,
    ).toBe(false);
  });

  it('path A: флаги доступны; невалидный полный эллипс — переключатель выключен', () => {
    const arcPath = arcPathScene();
    const info = vertexMenuState(arcPath, select(A), {
      tool: 'select',
      selectedHandleId: null,
      worldPoint: { x: 2, y: 6 },
    })!;
    expect(info.pathArcs).toHaveLength(1);
    expect(info.pathArcs[0]).toMatchObject({
      contour: 0,
      segment: 1,
      largeArc: false,
      sweep: true,
      canToggleLargeArc: true,
      canToggleSweep: true,
    });

    // Исходный полный эллипс в сетке, после смены флагов — уже нет.
    const blockedPath = blockedArcPathScene();
    const blocked = vertexMenuState(blockedPath, select(A), {
      tool: 'select',
      selectedHandleId: null,
      worldPoint: null,
    });
    expect(blocked).not.toBeNull();
    expect(blocked?.pathArcs[0].canToggleLargeArc).toBe(false);
    expect(blocked?.pathArcs[0].canToggleSweep).toBe(false);
  });

  it('arc, rect и не-«Выбор»: vertex-пунктов нет', () => {
    expect(
      vertexMenuState(arcScene(), select(A), {
        tool: 'select',
        selectedHandleId: null,
        worldPoint: null,
      }),
    ).toBeNull();
    expect(
      vertexMenuState(sceneWith(rectPrimitive({ id: A })), select(A), {
        tool: 'select',
        selectedHandleId: null,
        worldPoint: null,
      }),
    ).toBeNull();
    expect(
      vertexMenuState(polygonScene(), select(A), {
        tool: 'hand',
        selectedHandleId: 'poly:0:0',
        worldPoint: null,
      }),
    ).toBeNull();
  });
});

// Проверка, что `polygonScene` без дыр действительно даёт 4 ручки: дырки
// добавляют собственные вершины и не должны просачиваться в простые тесты.
describe('полигон без дырок', () => {
  it('четыре вершины — четыре ручки', () => {
    const overlay = vertexOverlayFor(polygonScene(), select(A), {
      tool: 'select',
    })!;
    expect(overlay.handles.map((handle) => handle.id)).toEqual([
      'poly:0:0',
      'poly:0:1',
      'poly:0:2',
      'poly:0:3',
    ]);
  });
});
