import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  clampSceneToGrid,
  clearScenePrimitives,
  duplicatePrimitives,
  insertPrimitives,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  movePrimitivesInGrid,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  removePrimitive,
  removeToken,
  reorderPrimitive,
  resizePrimitiveInGrid,
  scenePointCount,
  sceneWithinLimits,
  tokenAtPoint,
  updateLabelSize,
  updateLabelText,
  updatePolylineWidth,
  updateShapeGeometry,
  updateShapeLabel,
  updateShapeOpacity,
  updateShapeRole,
  updateToken,
  updateTokenManualVitals,
} from '@/lib/parties/scene-edit';
import type { SceneShapePrimitive } from '@/lib/parties/scene-types';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('перемещение, слои и дубли', () => {
  it('двигает фигуру с привязкой и не выпускает за сетку', () => {
    const shape = makeRect(GRID, { x: 1, y: 1 }, { x: 21, y: 9 }, 'floor')!;
    const source = addPrimitive(scene(), shape);
    const moved = movePrimitivesInGrid(source, [shape.id], 1.2, 0.3);
    expect(primitiveBounds(moved.primitives[0])).toMatchObject({
      x: 2,
      y: 1.5,
    });
    expect(source.primitives[0]).toBe(shape);
    const clamped = movePrimitivesInGrid(source, [shape.id], 10, 0);
    const bounds = primitiveBounds(clamped.primitives[0]);
    expect(bounds.x + bounds.w).toBe(24);
  });

  it('переставляет слои и дублирует со сдвигом', () => {
    const first = makeRect(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!;
    const second = makeRect(GRID, { x: 4, y: 4 }, { x: 6, y: 6 }, 'wall')!;
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const forward = reorderPrimitive(source, first.id, 'forward');
    expect(forward.primitives[1].id).toBe(first.id);
    expect(reorderPrimitive(forward, first.id, 'forward')).toBe(forward);

    const duplicated = duplicatePrimitives(source, [first.id]);
    expect(duplicated.scene.primitives).toHaveLength(3);
    expect(duplicated.scene.primitives[2].id).toBe(duplicated.ids[0]);
    expect(duplicated.scene.primitives[2].id).not.toBe(first.id);
    expect(primitiveBounds(duplicated.scene.primitives[2])).toMatchObject({
      x: 1.5,
      y: 1.5,
    });
  });

  it('перемещает и удаляет токены', () => {
    const token = makeToken(GRID, { x: 3, y: 3 }, { label: 'Гоблин' });
    const withToken = addToken(scene(), token);
    expect(tokenAtPoint(withToken, { x: 3.5, y: 3.5 })?.id).toBe(token.id);
    const moved = moveToken(withToken, token.id, { x: 20, y: 20 });
    expect(moved.tokens[0]).toMatchObject({ x: 20, y: 15 });
    const resized = updateToken(withToken, token.id, { size: 3 });
    expect(resized.tokens[0]).toMatchObject({ size: 3, x: 3, y: 3 });
    expect(removeToken(withToken, token.id).tokens).toHaveLength(0);
  });
});

describe('свойства фигур и клэмп сетки', () => {
  it('меняет роль, подпись и прозрачность', () => {
    const shape = makeRect(GRID, { x: 1, y: 1 }, { x: 4, y: 4 }, 'floor')!;
    const source = addPrimitive(scene(), shape);
    expect(
      updateShapeRole(source, shape.id, 'wall').primitives[0],
    ).toMatchObject({ role: 'wall' });
    expect(
      updateShapeLabel(source, shape.id, 'Мост').primitives[0],
    ).toMatchObject({ label: 'Мост' });
    expect(
      (
        updateShapeLabel(source, shape.id, ' ')
          .primitives[0] as SceneShapePrimitive
      ).label,
    ).toBeUndefined();
    expect(updateShapeOpacity(source, shape.id, 0).primitives[0].opacity).toBe(
      0.05,
    );
    expect(
      updateShapeOpacity(source, shape.id, 0.5).primitives[0].opacity,
    ).toBe(0.5);
  });

  it('редактирует геометрию прямоугольника и эллипса', () => {
    const rect = makeRect(GRID, { x: 1, y: 1 }, { x: 4, y: 4 }, 'floor')!;
    const ellipse = makeEllipse(GRID, { x: 4, y: 4 }, { x: 8, y: 8 }, 'water')!;
    let source = addPrimitive(addPrimitive(scene(), rect), ellipse);
    source = updateShapeGeometry(source, rect.id, { w: 100, h: 2 });
    const rectBounds = primitiveBounds(source.primitives[0]);
    expect(rectBounds.x + rectBounds.w).toBe(24);
    expect(primitiveBounds(source.primitives[0]).h).toBe(2);

    source = updateShapeGeometry(source, ellipse.id, { rx: 100, cx: 3 });
    const ellipseBounds = primitiveBounds(source.primitives[1]);
    expect(ellipseBounds.x).toBeGreaterThanOrEqual(0);
    expect(ellipseBounds.x + ellipseBounds.w).toBeLessThanOrEqual(24);
  });

  it('клэмпит сцену при уменьшении сетки', () => {
    const source = addToken(
      addPrimitive(
        scene(),
        makeRect(GRID, { x: 18, y: 12 }, { x: 23, y: 15 }, 'floor')!,
      ),
      makeToken(GRID, { x: 21, y: 13 }, { label: 'Волк', size: 2 }),
    );
    const clamped = clampSceneToGrid({
      ...source,
      grid: { ...GRID, cols: 12, rows: 8 },
    });
    const rectBounds = primitiveBounds(clamped.primitives[0]);
    expect(rectBounds.x).toBeGreaterThanOrEqual(0);
    expect(rectBounds.x + rectBounds.w).toBeLessThanOrEqual(12);
    expect(rectBounds.y + rectBounds.h).toBeLessThanOrEqual(8);
    expect(clamped.tokens[0].x).toBeLessThanOrEqual(10);
    expect(clamped.tokens[0].y).toBeLessThanOrEqual(6);
  });

  it('правит текст метки и удаляет примитивы', () => {
    const label = makeLabel(GRID, { x: 3, y: 4 }, 'Мост');
    const source = addPrimitive(scene(), label);
    expect(
      updateLabelText(source, label.id, 'Гнездо').primitives[0],
    ).toMatchObject({ text: 'Гнездо', x: 3 });
    expect(removePrimitive(source, label.id).primitives).toHaveLength(0);
  });
});

// Тип нужен, чтобы фикстуры выше проверялись как v2-фигуры.
const _shape: SceneShapePrimitive = makeRect(
  GRID,
  { x: 1, y: 1 },
  { x: 2, y: 2 },
  'decor',
)!;
void _shape;

describe('масштаб, группа и буфер', () => {
  it('тянет угол прямоугольника, не выпуская его за сетку', () => {
    const rect = makeRect(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'floor')!;
    const source = addPrimitive(scene(), rect);
    const resized = resizePrimitiveInGrid(source, rect.id, 'nw', {
      x: 4,
      y: 4,
    });
    expect(primitiveBounds(resized.primitives[0])).toEqual({
      x: 4,
      y: 4,
      w: 2,
      h: 2,
    });

    const clamped = resizePrimitiveInGrid(source, rect.id, 'se', {
      x: 100,
      y: 100,
    });
    const bounds = primitiveBounds(clamped.primitives[0]);
    expect(bounds.x + bounds.w).toBe(24);
    expect(bounds.y + bounds.h).toBe(16);

    // Минимальный размер — полклетки: угол не схлопывает фигуру в точку.
    const tiny = resizePrimitiveInGrid(source, rect.id, 'se', {
      x: 2.1,
      y: 2.1,
    });
    expect(primitiveBounds(tiny.primitives[0]).w).toBe(0.5);
    expect(primitiveBounds(tiny.primitives[0]).h).toBe(0.5);
  });

  it('тянет эллипс за угол через габаритную рамку', () => {
    const ellipse = makeEllipse(GRID, { x: 4, y: 4 }, { x: 8, y: 8 }, 'water')!;
    const source = addPrimitive(scene(), ellipse);
    const resized = resizePrimitiveInGrid(source, ellipse.id, 'se', {
      x: 10,
      y: 6,
    });
    expect(resized.primitives[0]).toMatchObject({
      kind: 'ellipse',
      cx: 7,
      cy: 5,
      rx: 3,
      ry: 1,
    });
  });

  it('перемещает группу с общим клэмпом у края', () => {
    const first = makeRect(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!;
    const second = makeRect(GRID, { x: 20, y: 1 }, { x: 23, y: 3 }, 'wall')!;
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const moved = movePrimitivesInGrid(source, [first.id, second.id], 4, 1.2);
    const right = primitiveBounds(moved.primitives[1]);
    expect(right.x + right.w).toBe(24);
    expect(primitiveBounds(moved.primitives[0]).y).toBe(2);
    expect(primitiveBounds(moved.primitives[1]).y).toBe(2);
  });

  it('вставляет копии из буфера с новыми id', () => {
    const rect = makeRect(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!;
    const source = addPrimitive(scene(), rect);
    const { scene: next, ids } = insertPrimitives(source, [rect, rect]);
    expect(next.primitives).toHaveLength(3);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain(rect.id);
    expect(primitiveBounds(next.primitives[1])).toEqual(primitiveBounds(rect));
  });

  it('дублирует с прозрачностью, дыркой и сдвигом', () => {
    const polygon = {
      ...makePolygon(
        [
          { x: 2, y: 2 },
          { x: 8, y: 2 },
          { x: 8, y: 8 },
          { x: 2, y: 8 },
        ],
        'water',
      ),
      opacity: 0.6,
      holes: [
        [
          { x: 4, y: 4 },
          { x: 6, y: 4 },
          { x: 6, y: 6 },
        ],
      ],
    };
    const source = addPrimitive(scene(), polygon);
    const { scene: next, ids } = duplicatePrimitives(source, [polygon.id]);
    expect(ids).toHaveLength(1);
    const copy = next.primitives[1];
    expect(copy.kind).toBe('polygon');
    if (copy.kind !== 'polygon') return;
    expect(copy.opacity).toBe(0.6);
    expect(copy.holes).toHaveLength(1);
    expect(primitiveBounds(copy)).toMatchObject({ x: 2.5, y: 2.5 });
  });

  it('не выбирает точку внутри вырезанной дырки', () => {
    const polygon = {
      ...makePolygon(
        [
          { x: 2, y: 2 },
          { x: 10, y: 2 },
          { x: 10, y: 10 },
          { x: 2, y: 10 },
        ],
        'floor',
      ),
      holes: [
        [
          { x: 5, y: 5 },
          { x: 8, y: 5 },
          { x: 8, y: 8 },
          { x: 5, y: 8 },
        ],
      ],
    };
    const source = addPrimitive(scene(), polygon);
    expect(primitiveAtPoint(source, { x: 6, y: 6 })).toBeNull();
    expect(primitiveAtPoint(source, { x: 3, y: 3 })?.id).toBe(polygon.id);
  });
});

describe('толщина линии и ручные виталии', () => {
  it('меняет толщину полилинии с шагом 0.05 и клэмпом', () => {
    const polyline = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
      ],
      'wall',
    );
    const source = addPrimitive(scene(), polyline);
    const thick = updatePolylineWidth(source, polyline.id, 0.37);
    expect(thick.primitives[0]).toMatchObject({ width: 0.35 });
    const clamped = updatePolylineWidth(source, polyline.id, 99);
    expect(clamped.primitives[0]).toMatchObject({ width: 2 });
    // Толщина не появляется у полигонов.
    const polygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
        { x: 5, y: 3 },
      ],
      'wall',
    );
    const withPolygon = addPrimitive(scene(), polygon);
    expect(
      updatePolylineWidth(withPolygon, polygon.id, 1).primitives[0],
    ).not.toHaveProperty('width');
  });

  it('правит ручные виталии токена, держа 0 ≤ current ≤ max', () => {
    const token = makeToken(GRID, { x: 3, y: 3 }, { label: 'Raider' });
    const source = addToken(scene(), token);
    let next = updateTokenManualVitals(source, token.id, {
      current: 7,
      max: 12,
    });
    expect(next.tokens[0].manualVitals).toEqual({ current: 7, max: 12 });

    next = updateTokenManualVitals(next, token.id, { max: 5 });
    expect(next.tokens[0].manualVitals).toEqual({ current: 5, max: 5 });

    next = updateTokenManualVitals(next, token.id, {
      current: 99,
      max: 100,
    });
    expect(next.tokens[0].manualVitals).toEqual({ current: 99, max: 100 });
    expect(
      updateTokenManualVitals(next, token.id, { current: -5 }).tokens[0]
        .manualVitals,
    ).toEqual({ current: 0, max: 100 });
  });
});

describe('лимиты и очистка карты', () => {
  it('считает точки контуров, дырок и прямоугольников как сервер', () => {
    const rect = makeRect(GRID, { x: 1, y: 1 }, { x: 3, y: 3 }, 'floor')!;
    const polygon = {
      ...makePolygon(
        [
          { x: 2, y: 2 },
          { x: 8, y: 2 },
          { x: 8, y: 8 },
          { x: 2, y: 8 },
        ],
        'water',
      ),
      holes: [
        [
          { x: 4, y: 4 },
          { x: 6, y: 4 },
          { x: 6, y: 6 },
        ],
      ],
    };
    const source = addPrimitive(addPrimitive(scene(), rect), polygon);
    expect(scenePointCount(source)).toBe(4 + 4 + 3);
    expect(sceneWithinLimits(source)).toBe(true);
    expect(clearScenePrimitives(source).primitives).toHaveLength(0);
    expect(clearScenePrimitives(source).tokens).toHaveLength(0);
  });
});

describe('метки: размер и перетаскивание', () => {
  it('меняет размер метки и масштабирует её угловой ручкой', () => {
    const label = makeLabel(GRID, { x: 5, y: 5 }, 'Мост');
    const source = addPrimitive(scene(), label);
    const bigger = updateLabelSize(source, label.id, 2);
    expect(bigger.primitives[0]).toMatchObject({ size: 2 });
    expect(updateLabelSize(source, label.id, 99).primitives[0]).toMatchObject({
      size: 3,
    });
    expect(updateLabelSize(source, label.id, 0.1).primitives[0]).toMatchObject({
      size: 0.5,
    });

    const resized = resizePrimitiveInGrid(source, label.id, 'se', {
      x: 8,
      y: 8,
    });
    expect(
      (resized.primitives[0] as { size?: number }).size ?? 1,
    ).toBeGreaterThan(1);

    const moved = movePrimitivesInGrid(source, [label.id], 1, 1);
    expect(moved.primitives[0]).toMatchObject({ x: 6, y: 6 });
  });
});
