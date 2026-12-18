import { describe, expect, it } from 'vitest';

import {
  describeVertexHandles,
  hitTestVertexHandle,
  hitTestVertexTarget,
  moveVertexHandle,
  primitiveBounds,
  VERTEX_HANDLE_RADIUS_PX,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneRecord,
  type VertexHandleSet,
} from '@/lib/scene';

import { sceneWith } from '@tests/support/curve-ops-shapes';
import {
  pathPrimitive as affinePath,
  arcPrimitive,
  ellipsePrimitive,
  labelPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';
import { cubic, pathPrimitive, point } from '@tests/support/scene-knife-curves';
import { handleOf, primitiveOf } from '@tests/support/vertex-edit-shapes';

/**
 * Hit-test ручек: радиус в экранных px (`pxPerCell` переводит клетки в px),
 * ближайшая ручка и приоритеты при совпадении, приоритет ручки над телом,
 * мировые координаты под `matrix`, неподдерживаемые виды и вырожденные
 * параметры.
 */

const DESKTOP = { radiusPx: VERTEX_HANDLE_RADIUS_PX.desktop, pxPerCell: 32 };
const TOUCH = { radiusPx: VERTEX_HANDLE_RADIUS_PX.touch, pxPerCell: 32 };

function targetOf(
  record: SceneRecord,
  id: string,
  x: number,
  y: number,
  options = DESKTOP,
) {
  return hitTestVertexTarget(record, id, point(x, y), options);
}

describe('радиус в экранных px и выбор ручки', () => {
  it('радиус задан в px: масштаб pxPerCell переводит клетки в экранные пиксели', () => {
    expect(VERTEX_HANDLE_RADIUS_PX).toEqual({ desktop: 12, touch: 24 });
    const polygon = polygonPrimitive();
    const handles = describeVertexHandles(polygon).handles;
    // 0.3 клетки = 9.6 px при 32 px/клетку — в радиусе 12 px.
    const near = hitTestVertexHandle(handles, point(2.3, 2), DESKTOP);
    expect(near?.handle.id).toBe('poly:0:0');
    expect(near?.distancePx).toBeCloseTo(9.6, 9);
    // 0.4 клетки = 12.8 px — уже мимо desktop-радиуса.
    expect(hitTestVertexHandle(handles, point(2.4, 2), DESKTOP)).toBeNull();
    // Тот же мир при 16 px/клетку: 0.7 клетки = 11.2 px — попадание.
    expect(
      hitTestVertexHandle(handles, point(2.7, 2), {
        radiusPx: 12,
        pxPerCell: 16,
      })?.handle.id,
    ).toBe('poly:0:0');
    expect(hitTestVertexHandle(handles, point(2.7, 2), DESKTOP)).toBeNull();
    // Touch-радиус 24 px: 0.7 клетки = 22.4 px — попадание, 0.8 = 25.6 — нет.
    expect(hitTestVertexHandle(handles, point(2.7, 2), TOUCH)?.handle.id).toBe(
      'poly:0:0',
    );
    expect(hitTestVertexHandle(handles, point(2.8, 2), TOUCH)).toBeNull();
  });

  it('из нескольких ручек в радиусе выбирается ближайшая', () => {
    const polygon = polygonPrimitive();
    const handles = describeVertexHandles(polygon).handles;
    const hit = hitTestVertexHandle(handles, point(7.9, 2.1), DESKTOP);
    expect(hit?.handle.id).toBe('poly:0:1');
    expect(hit?.distancePx).toBeCloseTo(Math.hypot(0.1, 0.1) * 32, 9);
  });

  it('при совпадении ручек выигрывает приоритет: control над anchor, угол дуги над радиусом', () => {
    // c1 ровно в start: у якоря и контрольной точки одна позиция.
    const shape = pathPrimitive('sp_0000000040', [
      {
        closed: false,
        start: point(2, 2),
        segments: [cubic(2, 2, 5, 1, 6, 2)],
      },
    ]);
    const record = sceneWith(shape);
    const set = describeVertexHandles(shape);
    expect(handleOf(set, 'path:0:control:0:c1').world).toEqual(point(2, 2));
    const hit = targetOf(record, shape.id, 2.05, 2.05);
    expect(hit?.kind).toBe('handle');
    if (hit?.kind !== 'handle') return;
    expect(hit.handle.id).toBe('path:0:control:0:c1');
    // Перетаскивание этой ручки двигает c1, а не start.
    const moved = moveVertexHandle(record, shape.id, hit.handle.id, {
      x: 2.4,
      y: 2.3,
    });
    const result = primitiveOf(moved, shape.id) as ScenePathPrimitive;
    expect(result.contours[0].start).toEqual(point(2, 2));
    expect(result.contours[0].segments[0]).toMatchObject({
      type: 'C',
      c1x: 2.4,
      c1y: 2.3,
    });
  });

  it('дуга: конец на оси совпадает с ручкой радиуса — приоритет у конца', () => {
    const aligned = (start: number, end: number) =>
      arcPrimitive({
        cx: 10,
        cy: 8,
        rx: 4,
        ry: 2,
        start,
        end,
        closed: false,
        width: undefined,
      });
    // start=0° → (14;8) совпадает с rx; end=90° → (10;10) совпадает с ry.
    const coincident = aligned(0, 90);
    const set = describeVertexHandles(coincident);
    expect(handleOf(set, 'arc:start').world).toEqual(point(14, 8));
    expect(handleOf(set, 'arc:rx').world).toEqual(point(14, 8));
    expect(handleOf(set, 'arc:end').world).toEqual(point(10, 10));
    expect(handleOf(set, 'arc:ry').world).toEqual(point(10, 10));
    expect(
      hitTestVertexHandle(set.handles, point(14.05, 8.02), DESKTOP)?.handle.id,
    ).toBe('arc:start');
    expect(
      hitTestVertexHandle(set.handles, point(10.02, 10.05), DESKTOP)?.handle.id,
    ).toBe('arc:end');

    // Когда концы не на осях, ручки радиусов доступны отдельно.
    const distinct = aligned(30, 120);
    const distinctSet = describeVertexHandles(distinct);
    expect(
      hitTestVertexHandle(distinctSet.handles, point(14.02, 8.02), DESKTOP)
        ?.handle.id,
    ).toBe('arc:rx');
    expect(
      hitTestVertexHandle(distinctSet.handles, point(10.02, 10.02), DESKTOP)
        ?.handle.id,
    ).toBe('arc:ry');
  });
});

describe('приоритет ручки над телом', () => {
  it('полигон: ручка у вершины важнее заливки; внутри и вне — тело или null', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    // (2.1;2.1) внутри полигона и в 4.5 px от вершины (2;2).
    const onVertex = targetOf(source, polygon.id, 2.1, 2.1);
    expect(onVertex?.kind).toBe('handle');
    if (onVertex?.kind === 'handle') {
      expect(onVertex.handle.id).toBe('poly:0:0');
      expect(onVertex.distancePx).toBeCloseTo(Math.hypot(0.1, 0.1) * 32, 9);
    }
    // (3.2;4) вне дырки, но внутри внешнего кольца — тело.
    const body = targetOf(source, polygon.id, 3.2, 4);
    expect(body?.kind).toBe('body');
    if (body?.kind === 'body') expect(body.primitive).toBe(polygon);
    // Вершина дырки тоже ручка и перекрывает тело/границу дырки.
    const onHoleVertex = targetOf(source, polygon.id, 4.05, 3.05);
    expect(onHoleVertex?.kind).toBe('handle');
    if (onHoleVertex?.kind === 'handle') {
      expect(onHoleVertex.handle.id).toBe('poly:1:0');
    }
    expect(targetOf(source, polygon.id, 10, 4)).toBeNull();
  });

  it('полилиния и дуга: тело по обводке, ручка перекрывает тело', () => {
    const polyline = polylinePrimitive();
    const lineSource = sceneWith(polyline);
    expect(targetOf(lineSource, polyline.id, 5, 4)?.kind).toBe('body');
    expect(targetOf(lineSource, polyline.id, 2.1, 2.05)?.kind).toBe('handle');

    const arc = arcPrimitive();
    const arcSource = sceneWith(arc);
    // Точка на дуге под 150° (внутри sweep 30…200): тело, не ручка.
    const angle = (150 * Math.PI) / 180;
    const onCurve = targetOf(
      arcSource,
      arc.id,
      8 + 4 * Math.cos(angle),
      8 + 2 * Math.sin(angle),
    );
    expect(onCurve?.kind).toBe('body');
    // Конец дуги лежит и на теле, и в радиусе ручки — выигрывает ручка.
    const startHandle = handleOf(describeVertexHandles(arc), 'arc:start');
    const onHandle = targetOf(
      arcSource,
      arc.id,
      startHandle.world.x + 0.05,
      startHandle.world.y,
    );
    expect(onHandle?.kind).toBe('handle');
    if (onHandle?.kind === 'handle') {
      expect(onHandle.handle.id).toBe('arc:start');
    }
  });

  it('под matrix тело и ручки проверяются в мире; мимо — null', () => {
    const polygon = polygonPrimitive({ matrix: ROTATE_30 });
    const source = sceneWith(polygon);
    const set = describeVertexHandles(polygon);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = (x: number, y: number) => ({
      x: a * x + c * y + e,
      y: b * x + d * y + f,
    });
    const handle = handleOf(set, 'poly:0:1');
    const onHandle = targetOf(
      source,
      polygon.id,
      handle.world.x + 0.05,
      handle.world.y - 0.05,
    );
    expect(onHandle?.kind).toBe('handle');
    if (onHandle?.kind === 'handle')
      expect(onHandle.handle.id).toBe('poly:0:1');
    // Локальная точка (3.2;4) внутри внешнего кольца мимо дырки → тело в мире.
    const inside = world(3.2, 4);
    const body = targetOf(source, polygon.id, inside.x, inside.y);
    expect(body?.kind).toBe('body');
    const far = world(30, 30);
    expect(targetOf(source, polygon.id, far.x, far.y)).toBeNull();
  });

  it('path под matrix: якорь и контрольная C — ручки, точка на кривой — тело', () => {
    const shape = affinePath({ matrix: ROTATE_30 });
    const source = sceneWith(shape);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = (x: number, y: number) => ({
      x: a * x + c * y + e,
      y: b * x + d * y + f,
    });
    const anchor = handleOf(describeVertexHandles(shape), 'path:0:anchor:1');
    const onAnchor = targetOf(source, shape.id, anchor.world.x, anchor.world.y);
    expect(onAnchor?.kind).toBe('handle');
    if (onAnchor?.kind === 'handle') {
      expect(onAnchor.handle.id).toBe('path:0:anchor:1');
    }
    const control = handleOf(
      describeVertexHandles(shape),
      'path:0:control:1:c1',
    );
    const onControl = targetOf(
      source,
      shape.id,
      control.world.x + 0.1,
      control.world.y,
    );
    expect(onControl?.kind).toBe('handle');
    if (onControl?.kind === 'handle') {
      expect(onControl.handle.id).toBe('path:0:control:1:c1');
    }
    // Середина кубики C (t=0.5) в локальных координатах → мир: тело.
    const mid = world(9.3125, 3.75);
    expect(targetOf(source, shape.id, mid.x, mid.y)?.kind).toBe('body');
  });

  it('arc под matrix: центр и радиус — ручки в мире, точка дуги — тело', () => {
    const shape = arcPrimitive({ matrix: ROTATE_30 });
    const source = sceneWith(shape);
    const set = describeVertexHandles(shape);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = (x: number, y: number) => ({
      x: a * x + c * y + e,
      y: b * x + d * y + f,
    });
    const center = handleOf(set, 'arc:center');
    const onCenter = targetOf(
      source,
      shape.id,
      center.world.x + 0.05,
      center.world.y + 0.05,
    );
    expect(onCenter?.kind).toBe('handle');
    if (onCenter?.kind === 'handle')
      expect(onCenter.handle.id).toBe('arc:center');
    const rx = handleOf(set, 'arc:rx');
    const onRx = targetOf(source, shape.id, rx.world.x, rx.world.y);
    expect(onRx?.kind).toBe('handle');
    if (onRx?.kind === 'handle') expect(onRx.handle.id).toBe('arc:rx');
    const angle = (150 * Math.PI) / 180;
    const onCurve = world(8 + 4 * Math.cos(angle), 8 + 2 * Math.sin(angle));
    expect(targetOf(source, shape.id, onCurve.x, onCurve.y)?.kind).toBe('body');
  });

  it('rect/ellipse/label ручек не получают: только тело', () => {
    const shapes: ScenePrimitive[] = [
      rectPrimitive(),
      ellipsePrimitive(),
      labelPrimitive(),
    ];
    for (const shape of shapes) {
      const set: VertexHandleSet = describeVertexHandles(shape);
      expect(set.kind).toBe('none');
      expect(set.editable).toBe(false);
      expect(set.handles).toEqual([]);
      expect(set.bounds).toEqual(primitiveBounds(shape));
    }
    const rectSource = sceneWith(rectPrimitive());
    expect(targetOf(rectSource, 'sp_0000000001', 7, 5.5)?.kind).toBe('body');
    expect(targetOf(rectSource, 'sp_0000000001', 4.05, 4.05)?.kind).toBe(
      'body',
    );
    expect(targetOf(rectSource, 'sp_0000000001', 20, 15)).toBeNull();
    const ellipseSource = sceneWith(ellipsePrimitive());
    expect(targetOf(ellipseSource, 'sp_0000000002', 8, 8)?.kind).toBe('body');
    expect(targetOf(ellipseSource, 'sp_0000000002', 20, 15)).toBeNull();
    const labelSource = sceneWith(labelPrimitive());
    const onLabel = targetOf(labelSource, 'sp_0000000007', 2.1, 2.1);
    expect(onLabel?.kind).toBe('body');
  });
});

describe('вырожденные параметры и допуск тела', () => {
  it('неположительный/нечисловой радиус или масштаб — ручек нет, тело остаётся', () => {
    const polygon = polygonPrimitive();
    const source = sceneWith(polygon);
    const handles = describeVertexHandles(polygon).handles;
    const bad = [
      { radiusPx: 0, pxPerCell: 32 },
      { radiusPx: -12, pxPerCell: 32 },
      { radiusPx: Number.NaN, pxPerCell: 32 },
      { radiusPx: 12, pxPerCell: 0 },
      { radiusPx: 12, pxPerCell: -1 },
      { radiusPx: 12, pxPerCell: Number.NaN },
    ];
    for (const options of bad) {
      expect(
        hitTestVertexHandle(handles, point(2.05, 2.05), options),
      ).toBeNull();
      const target = hitTestVertexTarget(
        source,
        polygon.id,
        point(2.12, 2.12),
        options,
      );
      expect(target?.kind).toBe('body');
    }
    expect(hitTestVertexHandle([], point(2.05, 2.05), DESKTOP)).toBeNull();
    expect(
      hitTestVertexTarget(source, polygon.id, point(Number.NaN, 2), DESKTOP),
    ).toBeNull();
    expect(
      hitTestVertexTarget(source, 'sp_NOPE00000', point(2, 2), DESKTOP),
    ).toBeNull();
  });

  it('bodyTolerance задаёт допуск тела в клетках; ручки от него не зависят', () => {
    const polyline = polylinePrimitive();
    const source = sceneWith(polyline);
    // Точка в ~0.42 клетки от линии (2;2)–(8;6), но далеко от её концов.
    const farHandle = { x: 5, y: 4.5 };
    expect(
      hitTestVertexTarget(source, polyline.id, farHandle, {
        ...DESKTOP,
        bodyTolerance: 0.25,
      }),
    ).toBeNull();
    const withTolerance = hitTestVertexTarget(source, polyline.id, farHandle, {
      ...DESKTOP,
      bodyTolerance: 0.5,
    });
    expect(withTolerance?.kind).toBe('body');
    // Ручка у конца остаётся ручкой при любом bodyTolerance.
    const nearVertex = hitTestVertexTarget(
      source,
      polyline.id,
      point(2.1, 2.05),
      { ...DESKTOP, bodyTolerance: 0 },
    );
    expect(nearVertex?.kind).toBe('handle');
  });
});
