import { describe, expect, it } from 'vitest';

import { transformOverlayFor } from '@/components/scene/scene-canvas-handles';
import {
  advanceVertexDrag,
  beginVertexDrag,
  finishVertexDrag,
  hitVertexHandle,
  nextVertexPreview,
  VERTEX_ADD_TOLERANCE_PX,
  VERTEX_NUDGE_COARSE_STEP,
  VERTEX_NUDGE_STEP,
  vertexHandleLabel,
  vertexNudgeStep,
  vertexOverlayFor,
  vertexPxPerCell,
  vertexRadiusPx,
} from '@/components/scene/scene-vertex-edit';
import {
  describeVertexHandles,
  parseSceneValue,
  primitiveAtPoint,
  type ScenePrimitive,
  type VertexHandle,
} from '@/lib/scene';

import {
  arcActualInsideFullOutside,
  arcPrimitive,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';
import {
  arcScene,
  firstHandle,
  pathScene,
  polygonScene,
} from '@tests/support/scene-vertex-edit';
import {
  VERTEX_CLICK,
  VERTEX_IDS,
  vertexSceneRecord,
} from '@tests/support/scene-vertex-visual';
import { A, B, C, rect, sceneWith, select } from '@tests/support/transform-ops';

/**
 * ─── LANDMARK: SCENE VERTEX EDIT (PURE) ───────────────────────────────────
 * Чистая логика UI правки вершин: гейт оверлея (кто получает ручки, кто
 * нет), hit-test по экранному радиусу, drag-превью от записи на старт жеста
 * (включая отказ за холстом и возврат к старту), добавление по двойному
 * клику с гейтом `maxDistance` и подписи a11y. Математика самих ops покрыта
 * `vertex-edit-*`; доступность пунктов меню — в `scene-vertex-edit-menu-model`.
 */

/** `t`, печатающий ключ и переменные: проверяет и ключ, и подстановку. */
const t = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;

describe('vertexOverlayFor: кому показывать ручки вершин', () => {
  it('одиночный polygon/polyline/path/arc (в т.ч. участник группы) — ручки', () => {
    const shapes: ScenePrimitive[] = [
      polygonPrimitive({ id: A }),
      polylinePrimitive({ id: A }),
      pathPrimitive({ id: A }),
      arcPrimitive({ id: A }),
      { ...polygonPrimitive({ id: A }), groupId: 'grp_AAAAAAAAAA' },
    ];
    for (const shape of shapes) {
      const scene = sceneWith(shape);
      const overlay = vertexOverlayFor(scene, select(A), { tool: 'select' });
      expect(overlay?.primitiveId, shape.kind).toBe(A);
      expect(overlay?.handles.length, shape.kind).toBeGreaterThan(0);
    }
  });

  it('rect/ellipse/label, группа, мультивыбор, токены, readOnly и не-«Выбор» — null', () => {
    const groupId = 'grp_AAAAAAAAAA';
    const scene = sceneWith(
      rectPrimitive({ id: A }),
      polygonPrimitive({ id: B, groupId }),
      rect(C, 2, 2, 2, 2),
    );
    const cases: Parameters<typeof vertexOverlayFor>[1][] = [
      null,
      select(A),
      select(A, B),
      { kind: 'mixed', primitiveIds: [B], tokenIds: ['tk_AAAAAAAAAA'] },
      { kind: 'token', id: 'tk_AAAAAAAAAA' },
    ];
    for (const selection of cases) {
      expect(
        vertexOverlayFor(scene, selection, { tool: 'select' }),
        JSON.stringify(selection),
      ).toBeNull();
    }
    // Одиночный rect/label ручек вершин не получают.
    expect(
      vertexOverlayFor(sceneWith(rectPrimitive({ id: A })), select(A), {
        tool: 'select',
      }),
    ).toBeNull();
    expect(
      vertexOverlayFor(sceneWith(polygonPrimitive({ id: A })), select(A), {
        tool: 'select',
        readOnly: true,
      }),
    ).toBeNull();
    for (const tool of [
      'hand',
      'marquee',
      'rect',
      'polygon',
      'knife',
    ] as const) {
      expect(
        vertexOverlayFor(sceneWith(polygonPrimitive({ id: A })), select(A), {
          tool,
        }),
        tool,
      ).toBeNull();
    }
  });

  it('transformOverlayFor отдаёт vertex-виды ручкам вершин, но не группе', () => {
    for (const shape of [
      polygonPrimitive({ id: A }),
      polylinePrimitive({ id: A }),
      pathPrimitive({ id: A }),
      arcPrimitive({ id: A }),
    ]) {
      expect(
        transformOverlayFor(sceneWith(shape), select(A), { tool: 'select' }),
        shape.kind,
      ).toBeNull();
    }
    // rect/ellipse/label остаются на resize/rotate.
    expect(
      transformOverlayFor(sceneWith(rectPrimitive({ id: A })), select(A), {
        tool: 'select',
      })?.target.kind,
    ).toBe('single');
    // Полная группа (в т.ч. с полигоном) — прежняя рамка трансформации.
    const groupId = 'grp_AAAAAAAAAA';
    const grouped = sceneWith(polygonPrimitive({ id: A, groupId }), {
      ...rect(B, 2, 2, 2, 2),
      groupId,
    });
    expect(
      transformOverlayFor(grouped, select(A, B), { tool: 'select' })?.target
        .kind,
    ).toBe('group');
  });
});

describe('экранные величины, hit-test и подписи ручек', () => {
  it('pxPerCell, радиус по типу указателя и шаг стрелок', () => {
    expect(vertexPxPerCell({ fit: 0.8 }, { zoom: 1.5 })).toBeCloseTo(48, 9);
    expect(vertexRadiusPx('mouse')).toBe(12);
    expect(vertexRadiusPx('touch')).toBe(24);
    expect(vertexRadiusPx('pen')).toBe(24);
    expect(vertexRadiusPx(undefined)).toBe(12);
    expect(vertexNudgeStep(false)).toBe(VERTEX_NUDGE_STEP);
    expect(vertexNudgeStep(true)).toBe(VERTEX_NUDGE_COARSE_STEP);
    expect(VERTEX_NUDGE_STEP).toBe(0.5);
    expect(VERTEX_NUDGE_COARSE_STEP).toBe(2.5);
    expect(VERTEX_ADD_TOLERANCE_PX.touch).toBeGreaterThan(
      VERTEX_ADD_TOLERANCE_PX.desktop,
    );
  });

  it('hitVertexHandle: радиус в px, тач шире мыши', () => {
    const overlay = vertexOverlayFor(polygonScene(), select(A), {
      tool: 'select',
    })!;
    // 0.3 клетки при 40 px/клетку = 12 px — на границе desktop-радиуса.
    expect(
      hitVertexHandle(
        overlay,
        { x: 2.25, y: 2 },
        {
          pxPerCell: 40,
          pointerType: 'mouse',
        },
      )?.handle.id,
    ).toBe('poly:0:0');
    expect(
      hitVertexHandle(
        overlay,
        { x: 2.35, y: 2 },
        {
          pxPerCell: 40,
          pointerType: 'mouse',
        },
      ),
    ).toBeNull();
    expect(
      hitVertexHandle(
        overlay,
        { x: 2.35, y: 2 },
        {
          pxPerCell: 40,
          pointerType: 'touch',
        },
      )?.handle.id,
    ).toBe('poly:0:0');
  });

  it('подписи: вершины/дырки/якоря/контрольные точки/дуга', () => {
    const polygon = describeVertexHandles(polygonPrimitive());
    const label = (handle: VertexHandle) => vertexHandleLabel(handle, t);
    const find = (handles: VertexHandle[], id: string) =>
      handles.find((item) => item.id === id)!;
    expect(label(find(polygon.handles, 'poly:0:0'))).toBe(
      'scenes.vertexHandleVertex {"index":1}',
    );
    expect(label(find(polygon.handles, 'poly:1:1'))).toBe(
      'scenes.vertexHandleHoleVertex {"hole":1,"index":2}',
    );

    const path = describeVertexHandles(pathPrimitive());
    expect(label(find(path.handles, 'path:0:anchor:0'))).toBe(
      'scenes.vertexHandleAnchor {"index":1}',
    );
    expect(label(find(path.handles, 'path:0:control:1:c1'))).toBe(
      'scenes.vertexHandleControl {"control":1,"segment":2}',
    );
    expect(label(find(path.handles, 'path:0:control:1:c2'))).toBe(
      'scenes.vertexHandleControl {"control":2,"segment":2}',
    );

    const arc = describeVertexHandles(arcPrimitive());
    expect(label(find(arc.handles, 'arc:center'))).toBe(
      'scenes.vertexHandleArcCenter',
    );
    expect(label(find(arc.handles, 'arc:rx'))).toBe(
      'scenes.vertexHandleArcRadius {"axis":"rx"}',
    );
    expect(label(find(arc.handles, 'arc:ry'))).toBe(
      'scenes.vertexHandleArcRadius {"axis":"ry"}',
    );
    expect(label(find(arc.handles, 'arc:start'))).toBe(
      'scenes.vertexHandleArcStart',
    );
    expect(label(find(arc.handles, 'arc:end'))).toBe(
      'scenes.vertexHandleArcEnd',
    );
  });
});

describe('drag ручки: превью от старта, отказ и возврат', () => {
  it('полигон: снап 0.5, каждый кадр от старта, возврат к ручке сбрасывает', () => {
    const scene = polygonScene();
    const handle = firstHandle(scene, 'poly:0:0');
    const drag = beginVertexDrag(scene, A, handle, { x: 2, y: 2 });
    const first = nextVertexPreview(drag, { x: 2.7, y: 2.3 });
    expect(first.accepted).toBe(true);
    expect(first.preview).not.toBe(scene);
    const moved = first.preview.primitives[0];
    if (moved.kind !== 'polygon') throw new Error('polygon');
    expect(moved.points[0]).toEqual({ x: 2.5, y: 2.5 });

    // Второй кадр — снова от исходной точки (2, 2), а не от (2.5, 2.5).
    const advanced = advanceVertexDrag(drag, first);
    const second = nextVertexPreview(advanced, { x: 4.2, y: 2.2 });
    const secondShape = second.preview.primitives[0];
    if (secondShape.kind !== 'polygon') throw new Error('polygon');
    expect(secondShape.points[0]).toEqual({ x: 4, y: 2 });

    // Указатель ушёл в исходную точку ручки: превью сброшено.
    const back = nextVertexPreview(advanced, { x: 2.05, y: 2.05 });
    expect(back.reset).toBe(true);
    expect(back.preview).toBe(scene);

    expect(finishVertexDrag(drag, null)).toBeNull();
    expect(finishVertexDrag(drag, scene)).toBeNull();
    expect(finishVertexDrag(drag, first.preview)).toBe(first.preview);
    expect(finishVertexDrag(drag, back.preview)).toBeNull();
  });

  it('path: контрольная точка двигается off-grid без снапа', () => {
    const scene = pathScene();
    const handle = firstHandle(scene, 'path:0:control:1:c1');
    expect(handle.local).toEqual({ x: 8.5, y: 3 });
    const drag = beginVertexDrag(scene, A, handle, handle.world);
    const result = nextVertexPreview(drag, {
      x: handle.world.x + 0.25,
      y: handle.world.y - 0.5,
    });
    expect(result.accepted).toBe(true);
    const moved = result.preview.primitives[0];
    if (moved.kind !== 'path') throw new Error('path');
    const cubic = moved.contours[0].segments[1];
    if (cubic.type !== 'C') throw new Error('C');
    expect(cubic.c1x).toBeCloseTo(8.75, 9);
    expect(cubic.c1y).toBeCloseTo(2.5, 9);
  });

  it('polygon под matrix: мировая дельта переводится обратной матрицей', () => {
    // Неравномерный масштаб 2×0.5: локальная вершина (2, 2) → мир (4, 1).
    const scene = polygonScene({ matrix: [2, 0, 0, 0.5, 0, 0] });
    const handle = firstHandle(scene, 'poly:0:0');
    expect(handle.world).toEqual({ x: 4, y: 1 });
    const drag = beginVertexDrag(scene, A, handle, handle.world);
    // Мировая дельта (1, 1) → локальная (0.5, 2) → снап: (2.5, 4).
    const result = nextVertexPreview(drag, { x: 5, y: 2 });
    expect(result.accepted).toBe(true);
    const moved = result.preview.primitives[0];
    if (moved.kind !== 'polygon') throw new Error('polygon');
    expect(moved.points[0]).toEqual({ x: 2.5, y: 4 });
    expect(moved.matrix).toEqual([2, 0, 0, 0.5, 0, 0]);
  });

  it('отказ за холстом останавливает на последнем валидном кадре, а не на старте', () => {
    // Дуга со сдвигом +10: полный эллипс в мире 14..22 × 6..10. Сдвиг центра
    // на +2 ещё в холсте (16..24), на +3 — уже 17..25 → ops отклоняет.
    const scene = arcScene({ matrix: [1, 0, 0, 1, 10, 0] });
    const handle = firstHandle(scene, 'arc:center');
    const drag = beginVertexDrag(scene, A, handle, handle.world);
    const valid = nextVertexPreview(drag, {
      x: handle.world.x + 2,
      y: handle.world.y,
    });
    expect(valid.accepted).toBe(true);
    const advanced = advanceVertexDrag(drag, valid);
    const rejected = nextVertexPreview(advanced, {
      x: handle.world.x + 3,
      y: handle.world.y,
    });
    expect(rejected.accepted).toBe(false);
    expect(rejected.reset).toBe(false);
    expect(rejected.preview).toBe(valid.preview);
    expect(finishVertexDrag(advanced, rejected.preview)).toBe(valid.preview);
  });

  it('полный эллипс вне холста: первый же кадр — no-op без сброса', () => {
    const shape = arcActualInsideFullOutside();
    const scene = sceneWith(shape);
    const handle = firstHandle(scene, 'arc:center');
    const drag = beginVertexDrag(scene, A, handle, handle.world);
    const result = nextVertexPreview(drag, {
      x: handle.world.x + 0.5,
      y: handle.world.y,
    });
    expect(result.accepted).toBe(false);
    expect(result.reset).toBe(false);
    expect(result.preview).toBe(scene);
  });

  it('матричный поворот: ручки в мире, drag двигает локальную вершину', () => {
    const scene = polygonScene({ matrix: ROTATE_30 });
    const overlay = vertexOverlayFor(scene, select(A), { tool: 'select' })!;
    expect(overlay.matrix).toEqual(ROTATE_30);
    const world = firstHandle(scene, 'poly:0:0').world;
    // Ручка не в локальной точке (2, 2), а в её мировом образе.
    expect(Math.hypot(world.x - 2, world.y - 2)).toBeGreaterThan(1);
  });
});

describe('визуальная фикстура vertex editing', () => {
  it('проходит strict-разбор, а точки клика попадают в свои фигуры', () => {
    const scene = vertexSceneRecord();
    expect(() => parseSceneValue(scene, null, true)).not.toThrow();
    const handleCounts = Object.fromEntries(
      [VERTEX_IDS.polygon, VERTEX_IDS.path, VERTEX_IDS.arc].map((id) => [
        id,
        describeVertexHandles(scene.primitives.find((item) => item.id === id)!)
          .handles.length,
      ]),
    );
    expect(handleCounts).toEqual({
      [VERTEX_IDS.polygon]: 5,
      [VERTEX_IDS.path]: 6,
      [VERTEX_IDS.arc]: 5,
    });
    for (const [point, id] of [
      [VERTEX_CLICK.polygonBody, VERTEX_IDS.polygon],
      [VERTEX_CLICK.pathBody, VERTEX_IDS.path],
      [VERTEX_CLICK.arcBody, VERTEX_IDS.arc],
    ] as const) {
      expect(primitiveAtPoint(scene, point, 0.2)?.id, id).toBe(id);
    }
  });
});
