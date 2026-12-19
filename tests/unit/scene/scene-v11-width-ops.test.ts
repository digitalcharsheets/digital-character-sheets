import { describe, expect, it } from 'vitest';

import {
  copySceneSelectionToJson,
  describeVertexHandles,
  duplicatePrimitives,
  instantiateUserTemplate,
  nudgeVertexHandle,
  pasteSceneClipboard,
  rotateTarget,
  selectionFromIds,
  transformTarget,
  updatePolylineWidth,
  userTemplateFromScene,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  KNIFE_WALL_RECT,
  point,
  splitWallAt,
} from '@tests/support/scene-knife-curves';
import {
  widthClosedArc as closedArc,
  widthEllipse as ellipse,
  widthPolygon as polygon,
  widthRect as rect,
} from '@tests/support/scene-v11-width';

/**
 * R-11 / scene v11: `updatePolylineWidth` для всех фигур (шаг 0.05, клэмп,
 * no-op для метки/чужого id) и сохранение `width` трансформом, вершинами,
 * дубликатом, буфером, пользовательским шаблоном и ножом. Валидация, границы
 * и рендер — в `scene-v11-width.test.ts`.
 */

describe('updatePolylineWidth: все фигуры, шаг 0.05 и клэмп', () => {
  it('устанавливает width rect/ellipse/polygon/polyline/arc/path', () => {
    const shapes: Array<Record<string, unknown> & { id: string }> = [
      rect() as Record<string, unknown> & { id: string },
      ellipse() as Record<string, unknown> & { id: string },
      polygon() as Record<string, unknown> & { id: string },
      closedArc() as Record<string, unknown> & { id: string },
      closedArc({ id: 'sp_0000000005', closed: false }) as Record<
        string,
        unknown
      > & { id: string },
      {
        id: 'sp_0000000006',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
        ],
      },
      {
        id: 'sp_0000000007',
        kind: 'path',
        role: 'wall',
        opacity: 1,
        fillRule: 'evenodd',
        contours: [
          {
            closed: false,
            start: { x: 1, y: 1 },
            segments: [{ type: 'L', x: 5, y: 1 }],
          },
        ],
      },
    ];
    let scene = makeTestScene({
      primitives: shapes as unknown as SceneShapePrimitive[],
    });
    for (const shape of shapes) {
      scene = updatePolylineWidth(scene, shape.id, 0.37);
      const updated = scene.primitives.find((item) => item.id === shape.id)!;
      expect(updated, shape.id).toMatchObject({ width: 0.35 });
    }
  });

  it('клэмп 0.1…2, округление к шагу 0.05, нечисловой ввод — максимум', () => {
    const source = makeTestScene({
      primitives: [polygon() as unknown as SceneShapePrimitive],
    });
    const id = 'sp_0000000003';
    const widthOf = (value: number) =>
      (
        updatePolylineWidth(source, id, value).primitives[0] as {
          width?: number;
        }
      ).width;
    expect(widthOf(1.26)).toBe(1.25);
    expect(widthOf(1.28)).toBe(1.3);
    expect(widthOf(0.01)).toBe(0.1);
    expect(widthOf(-5)).toBe(0.1);
    expect(widthOf(99)).toBe(2);
    expect(widthOf(Number.NaN)).toBe(2);
  });

  it('метка и чужой id — no-op; остальные примитивы не меняются', () => {
    const label = {
      id: 'sp_0000000007',
      kind: 'label',
      x: 2,
      y: 2,
      text: 'Метка',
      opacity: 1,
    };
    const source = makeTestScene({
      primitives: [
        label,
        rect({ id: 'sp_0000000008', width: 0.5 }),
      ] as unknown as SceneShapePrimitive[],
    });
    expect(updatePolylineWidth(source, label.id, 1.5)).toEqual(source);
    expect(updatePolylineWidth(source, 'sp_0000000099', 1.5)).toEqual(source);
    const updated = updatePolylineWidth(source, 'sp_0000000008', 1.5);
    expect(updated.primitives[0]).toBe(source.primitives[0]);
    expect(updated.primitives[1]).toMatchObject({ width: 1.5 });
  });
});

describe('width сохраняется операциями редактора', () => {
  const widePolygon = polygon({
    id: 'sp_0000000011',
    width: 0.75,
  }) as unknown as SceneShapePrimitive;
  const wideRect = rect({
    id: 'sp_0000000012',
    width: 0.5,
  }) as unknown as SceneShapePrimitive;

  it('трансформ (поворот) сохраняет width у rect и polygon', () => {
    const source = makeTestScene({ primitives: [wideRect, widePolygon] });
    for (const id of [wideRect.id, widePolygon.id]) {
      const target = transformTarget(source, selectionFromIds([id], []))!;
      const rotated = rotateTarget(source, target, 90);
      expect(
        rotated.primitives.find((item) => item.id === id),
        id,
      ).toMatchObject({ width: id === wideRect.id ? 0.5 : 0.75 });
    }
  });

  it('vertex-edit полигона сохраняет width', () => {
    const source = makeTestScene({ primitives: [widePolygon] });
    const handle = describeVertexHandles(widePolygon).handles[0];
    const moved = nudgeVertexHandle(source, widePolygon.id, handle.id, 0.5, 0);
    expect(moved.primitives[0]).toMatchObject({
      id: widePolygon.id,
      width: 0.75,
    });
  });

  it('дубликат и буфер сохраняют width', () => {
    const source = makeTestScene({ primitives: [wideRect, widePolygon] });
    const dup = duplicatePrimitives(source, [wideRect.id, widePolygon.id]);
    expect(
      dup.scene.primitives
        .filter((item) => dup.ids.includes(item.id))
        .map((item) => 'width' in item && item.width),
    ).toEqual([0.5, 0.75]);

    const clipboard = copySceneSelectionToJson(
      source,
      selectionFromIds([widePolygon.id], []),
    );
    const pasted = pasteSceneClipboard(source, clipboard);
    expect(pasted.ok).toBe(true);
    if (!pasted.ok) return;
    expect(
      pasted.scene.primitives.find(
        (item) => item.id === pasted.primitiveIds[0],
      ),
    ).toMatchObject({ kind: 'polygon', width: 0.75 });
  });

  it('пользовательский шаблон сохраняет width', () => {
    const source = makeTestScene({ primitives: [wideRect, widePolygon] });
    const template = userTemplateFromScene(source, { name: 'Широкие' });
    const payload = instantiateUserTemplate(template);
    expect(
      payload.primitives.map((item) => 'width' in item && item.width),
    ).toEqual([0.5, 0.75]);
    expect(payload.primitives[0].kind).toBe('rect');
  });

  it('нож: wall rect с width 0.5 даёт части той же толщины', () => {
    const wall = { ...KNIFE_WALL_RECT, width: 0.5 };
    const result = splitWallAt(wall, point(6, 0), point(6, 16))!;
    expect(result).not.toBeNull();
    const created = result.scene.primitives.filter((item) =>
      result.createdIds.includes(item.id),
    );
    expect(created.length).toBeGreaterThan(0);
    for (const part of created) expect(part).toMatchObject({ width: 0.5 });
  });
});
