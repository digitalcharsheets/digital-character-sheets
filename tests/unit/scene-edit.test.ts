import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  clampScenePoint,
  clampSceneToGrid,
  duplicatePrimitive,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  movePrimitiveInGrid,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  removePrimitive,
  removeToken,
  reorderPrimitive,
  snapCell,
  tokenAtPoint,
  updateLabelText,
  updateShapeGeometry,
  updateShapeLabel,
  updateShapeOpacity,
  updateShapeRole,
  updateToken,
} from '@/lib/parties/scene-edit';
import type {
  SceneGrid,
  SceneRecord,
  SceneShapePrimitive,
} from '@/lib/parties/scene-types';

const GRID: SceneGrid = { cols: 24, rows: 16, unit: 'ft', size: 5 };

function scene(): SceneRecord {
  return {
    v: 2,
    id: 'sc_AAAAAAAAAA',
    name: 'Тест',
    grid: GRID,
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    rev: 1,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
  };
}

describe('привязка и создание фигур', () => {
  it('привязывает к половине клетки и держит точку в сетке', () => {
    expect(snapCell(1.26)).toBe(1.5);
    expect(snapCell(1.24)).toBe(1);
    expect(clampScenePoint({ x: -3, y: 40 }, GRID)).toEqual({ x: 0, y: 16 });
  });

  it('строит прямоугольник и эллипс из протяжки', () => {
    const rect = makeRect(GRID, { x: 5, y: 5 }, { x: 2, y: 3 }, 'floor');
    expect(rect).toMatchObject({
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 2,
      y: 3,
      w: 3,
      h: 2,
    });
    const ellipse = makeEllipse(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'water');
    expect(ellipse).toMatchObject({
      kind: 'ellipse',
      role: 'water',
      cx: 4,
      cy: 4,
      rx: 2,
      ry: 2,
    });
    expect(
      makeRect(GRID, { x: 1, y: 1 }, { x: 1.2, y: 1.2 }, 'floor'),
    ).toBeNull();
  });

  it('строит полигон, линию и метку', () => {
    const polygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
        { x: 5, y: 4 },
      ],
      'hazard',
    );
    expect(polygon).toMatchObject({ kind: 'polygon', role: 'hazard' });
    const line = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 4, y: 2 },
      ],
      'wall',
    );
    expect(line).toMatchObject({ kind: 'polyline', role: 'wall' });
    expect(makeLabel(GRID, { x: 3, y: 3 }, 'Мост')).toMatchObject({
      kind: 'label',
      text: 'Мост',
      opacity: 1,
    });
  });

  it('создаёт токен размером 1/2/3 и не выпускает за край', () => {
    for (const size of [1, 2, 3] as const) {
      const token = makeToken(
        GRID,
        { x: 100, y: 100 },
        {
          label: 'Тролль',
          kind: 'enemy',
          size,
        },
      );
      expect(token.size).toBe(size);
      expect(token.x).toBe(GRID.cols - size);
      expect(token.y).toBe(GRID.rows - size);
    }
  });
});

describe('габариты и попадание', () => {
  it('считает габариты всех видов фигур', () => {
    expect(
      primitiveBounds(makeRect(GRID, { x: 2, y: 3 }, { x: 6, y: 5 }, 'floor')!),
    ).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    expect(
      primitiveBounds(
        makeEllipse(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'water')!,
      ),
    ).toEqual({ x: 2, y: 2, w: 4, h: 4 });
    const label = primitiveBounds(makeLabel(GRID, { x: 5, y: 4 }, 'Мост'));
    expect(label.x).toBeLessThan(5);
    expect(label.x + label.w).toBeGreaterThan(5);
  });

  it('находит верхнюю фигуру и линию с допуском', () => {
    const base = makeRect(GRID, { x: 0, y: 0 }, { x: 4, y: 4 }, 'floor')!;
    const top = { ...base, id: 'sp_AAAAAAAAAA' };
    const withShapes = addPrimitive(addPrimitive(scene(), base), top);
    expect(primitiveAtPoint(withShapes, { x: 2, y: 2 })?.id).toBe(
      'sp_AAAAAAAAAA',
    );
    expect(primitiveAtPoint(withShapes, { x: 10, y: 10 })).toBeNull();

    const line = makePolyline(
      [
        { x: 1, y: 10 },
        { x: 9, y: 10 },
      ],
      'wall',
    );
    const withLine = addPrimitive(scene(), line);
    expect(primitiveAtPoint(withLine, { x: 5, y: 10.2 }, 0.25)?.id).toBe(
      line.id,
    );
    expect(primitiveAtPoint(withLine, { x: 5, y: 12 }, 0.25)).toBeNull();

    const ellipse = makeEllipse(GRID, { x: 5, y: 5 }, { x: 9, y: 9 }, 'water')!;
    const withEllipse = addPrimitive(scene(), ellipse);
    expect(primitiveAtPoint(withEllipse, { x: 7, y: 7 })?.id).toBe(ellipse.id);
    expect(primitiveAtPoint(withEllipse, { x: 5.1, y: 5.1 })).toBeNull();
  });
});

describe('перемещение, слои и дубли', () => {
  it('двигает фигуру с привязкой и не выпускает за сетку', () => {
    const shape = makeRect(GRID, { x: 1, y: 1 }, { x: 21, y: 9 }, 'floor')!;
    const source = addPrimitive(scene(), shape);
    const moved = movePrimitiveInGrid(source, shape.id, 1.2, 0.3);
    expect(primitiveBounds(moved.primitives[0])).toMatchObject({
      x: 2,
      y: 1.5,
    });
    expect(source.primitives[0]).toBe(shape);
    const clamped = movePrimitiveInGrid(source, shape.id, 10, 0);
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

    const duplicated = duplicatePrimitive(source, first.id);
    expect(duplicated.primitives).toHaveLength(3);
    expect(duplicated.primitives[2].id).not.toBe(first.id);
    expect(primitiveBounds(duplicated.primitives[2])).toMatchObject({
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
