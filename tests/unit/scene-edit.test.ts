import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  clampScenePoint,
  clampSceneToGrid,
  makeLabel,
  makeShape,
  makeToken,
  movePrimitiveInGrid,
  moveToken,
  primitiveAtPoint,
  primitiveBounds,
  rectPoints,
  removePrimitive,
  removeToken,
  snapCell,
  tokenAtPoint,
  updateLabelText,
  updatePrimitive,
  updateToken,
} from '@/lib/parties/scene-edit';
import type { SceneRecord } from '@/lib/parties/scene-types';

/**
 * Чистая логика редактора: привязка 0.5, прямоугольник из протяжки, клэмп при
 * уменьшении сетки, неизменяемые мутации и попадание в токен. Сервер повторит
 * проверки, но редактор не должен позволять собрать заведомо невалидную сцену.
 */

const GRID = { cols: 24, rows: 16, unit: 'ft', size: 5 } as const;

function scene(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return {
    v: 1,
    id: 'sc_0123456789',
    name: 'Мост',
    grid: GRID,
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    rev: 1,
    createdAt: '2026-06-01T12:00:00.000Z',
    updatedAt: '2026-06-01T12:00:00.000Z',
    ...overrides,
  };
}

describe('привязка и точки', () => {
  it('округляет до половины клетки', () => {
    expect(snapCell(0)).toBe(0);
    expect(snapCell(0.24)).toBe(0);
    expect(snapCell(0.26)).toBe(0.5);
    expect(snapCell(3.74)).toBe(3.5);
    expect(snapCell(3.76)).toBe(4);
  });

  it('клэмпит точку в сетку', () => {
    expect(clampScenePoint({ x: -2, y: 99 }, GRID)).toEqual({ x: 0, y: 16 });
    expect(clampScenePoint({ x: 23.8, y: 0.2 }, GRID)).toEqual({
      x: 24,
      y: 0,
    });
  });
});

describe('прямоугольник из протяжки', () => {
  it('строит четыре точки независимо от направления', () => {
    expect(rectPoints({ x: 1, y: 1 }, { x: 4, y: 3 }, GRID)).toEqual([
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      { x: 4, y: 3 },
      { x: 1, y: 3 },
    ]);
    expect(rectPoints({ x: 4, y: 3 }, { x: 1, y: 1 }, GRID)).toEqual([
      { x: 1, y: 1 },
      { x: 4, y: 1 },
      { x: 4, y: 3 },
      { x: 1, y: 3 },
    ]);
  });

  it('не создаёт фигуру из клика', () => {
    expect(rectPoints({ x: 2, y: 2 }, { x: 2.1, y: 2.1 }, GRID)).toBeNull();
    expect(rectPoints({ x: 2, y: 2 }, { x: 2.5, y: 2 }, GRID)).toBeNull();
  });

  it('клэмпит протяжку за краем сетки', () => {
    expect(rectPoints({ x: 22, y: 14 }, { x: 99, y: 99 }, GRID)).toEqual([
      { x: 22, y: 14 },
      { x: 24, y: 14 },
      { x: 24, y: 16 },
      { x: 22, y: 16 },
    ]);
  });
});

describe('примитивы и токены', () => {
  it('добавляет, правит и удаляет примитив без мутации исходной сцены', () => {
    const base = scene();
    const withShape = addPrimitive(
      base,
      makeShape('wall', [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
      ]),
    );
    expect(base.primitives).toHaveLength(0);
    expect(withShape.primitives).toHaveLength(1);
    const id = withShape.primitives[0].id;
    const labelled = updatePrimitive(withShape, id, { label: 'Стена' });
    expect(labelled.primitives[0]).toMatchObject({ id, label: 'Стена' });
    expect(labelled.primitives[0].id).toBe(id);
    expect(labelled.primitives[0].id).toMatch(/^sp_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(removePrimitive(labelled, id).primitives).toEqual([]);
  });

  it('создаёт метку с текстом и привязкой', () => {
    const label = makeLabel(GRID, { x: 1.2, y: 2.3 }, 'Мост');
    expect(label).toMatchObject({ type: 'label', x: 1, y: 2.5, text: 'Мост' });
    expect(label.id).toMatch(/^sp_[0-9A-HJKMNP-TV-Z]{10}$/);
  });

  it('создаёт токен и держит его внутри сетки при size 2', () => {
    const token = makeToken(
      GRID,
      { x: 23.8, y: 15.9 },
      {
        kind: 'pc',
        label: 'Кай',
        size: 2,
        memberId: 'm_0123456789',
      },
    );
    expect(token).toMatchObject({
      kind: 'pc',
      x: 22,
      y: 14,
      size: 2,
      visible: true,
      showHp: false,
      memberId: 'm_0123456789',
    });
    expect(token.id).toMatch(/^tk_[0-9A-HJKMNP-TV-Z]{10}$/);
  });

  it('смена размера не выносит токен за край', () => {
    const small = makeToken(GRID, { x: 22, y: 14 }, { label: 'Огр' });
    const withToken = addToken(scene(), small);
    const grown = updateToken(withToken, small.id, { size: 2 });
    expect(grown.tokens[0]).toMatchObject({ x: 22, y: 14, size: 2 });
    const atEdge = addToken(scene(), { ...small, x: 24, y: 16 });
    expect(updateToken(atEdge, small.id, { size: 2 }).tokens[0]).toMatchObject({
      x: 22,
      y: 14,
    });
  });

  it('перемещает токен с привязкой и клэмпом', () => {
    const token = makeToken(GRID, { x: 0, y: 0 }, { label: 'Враг' });
    const withToken = addToken(scene(), token);
    const moved = moveToken(withToken, token.id, { x: 3.3, y: 99 });
    expect(moved.tokens[0]).toMatchObject({ x: 3.5, y: 15 });
    expect(withToken.tokens[0]).toMatchObject({ x: 0, y: 0 });
    expect(removeToken(moved, token.id).tokens).toEqual([]);
  });

  it('находит верхний токен под точкой', () => {
    const bottom = makeToken(GRID, { x: 2, y: 2 }, { label: 'Пол' });
    const top = makeToken(
      GRID,
      { x: 2, y: 2 },
      {
        label: 'Сверху',
        size: 2,
      },
    );
    const s = addToken(addToken(scene(), bottom), top);
    expect(tokenAtPoint(s, { x: 2.5, y: 2.5 })?.id).toBe(top.id);
    expect(tokenAtPoint(s, { x: 3.5, y: 3.5 })?.id).toBe(top.id);
    expect(tokenAtPoint(s, { x: 10, y: 10 })).toBeNull();
  });
});

describe('уменьшение сетки', () => {
  it('клэмпит контуры, подписи и токены в новую сетку', () => {
    const token = makeToken(GRID, { x: 10, y: 8 }, { label: 'Враг', size: 2 });
    const shape = makeShape('floor', [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 14 },
      { x: 0, y: 14 },
    ]);
    const label = makeLabel(GRID, { x: 20, y: 14 }, 'Край');
    const source = addToken(
      addPrimitive(addPrimitive(scene(), shape), label),
      token,
    );

    const clamped = clampSceneToGrid({
      ...source,
      grid: { ...GRID, cols: 8, rows: 6 },
    });
    const shapePoints = clamped.primitives[0];
    expect(shapePoints.type).not.toBe('label');
    if (shapePoints.type !== 'label') {
      expect(
        shapePoints.points.every((point) => point.x <= 8 && point.y <= 6),
      ).toBe(true);
    }
    const labelPrimitive = clamped.primitives[1];
    expect(labelPrimitive.type).toBe('label');
    if (labelPrimitive.type === 'label') {
      expect(labelPrimitive.x).toBe(8);
      expect(labelPrimitive.y).toBe(6);
    }
    expect(clamped.tokens[0]).toMatchObject({ x: 6, y: 4, size: 2 });
  });
});

describe('выбор и перемещение примитивов', () => {
  it('считает габариты контура и подписи', () => {
    expect(
      primitiveBounds(
        makeShape('floor', [
          { x: 2, y: 3 },
          { x: 6, y: 3 },
          { x: 6, y: 5 },
        ]),
      ),
    ).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    const label = primitiveBounds(makeLabel(GRID, { x: 5, y: 4 }, 'Мост'));
    expect(label.x).toBeLessThan(5);
    expect(label.x + label.w).toBeGreaterThan(5);
    expect(label.y).toBeLessThan(4);
  });

  it('находит верхний примитив под точкой и учитывает допуск', () => {
    const base = makeShape('floor', [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ]);
    const top = { ...base, id: 'sp_AAAAAAAAAA' };
    const sceneWithShapes = addPrimitive(addPrimitive(scene(), base), top);
    expect(primitiveAtPoint(sceneWithShapes, { x: 2, y: 2 })?.id).toBe(
      'sp_AAAAAAAAAA',
    );
    expect(primitiveAtPoint(sceneWithShapes, { x: 4.2, y: 2 })?.id).toBe(
      'sp_AAAAAAAAAA',
    );
    expect(primitiveAtPoint(sceneWithShapes, { x: 10, y: 10 })).toBeNull();
    expect(
      primitiveAtPoint(sceneWithShapes, { x: 4.1, y: 2 }, 0.2),
    ).not.toBeNull();
    expect(primitiveAtPoint(sceneWithShapes, { x: 4.5, y: 2 }, 0.2)).toBeNull();
  });

  it('двигает примитив с привязкой и не выпускает за сетку', () => {
    const shape = makeShape('floor', [
      { x: 1, y: 1 },
      { x: 21, y: 1 },
      { x: 21, y: 9 },
      { x: 1, y: 9 },
    ]);
    const source = addPrimitive(scene(), shape);
    const moved = movePrimitiveInGrid(source, shape.id, 1.2, 0.3);
    expect(moved.primitives[0]).not.toBe(shape);
    expect(moved.primitives[0].id).toBe(shape.id);
    const movedBounds = primitiveBounds(moved.primitives[0]);
    expect(movedBounds.x).toBe(2);
    expect(movedBounds.y).toBe(1.5);
    expect(source.primitives[0]).toBe(shape);

    // Сдвиг вправо упирается в край: правый край остаётся на cols.
    const clamped = movePrimitiveInGrid(source, shape.id, 10, 0);
    const clampedBounds = primitiveBounds(clamped.primitives[0]);
    expect(clampedBounds.x + clampedBounds.w).toBe(24);
  });

  it('двигает метку с привязкой и правит её текст', () => {
    const label = makeLabel(GRID, { x: 3, y: 4 }, 'Мост');
    const sceneWithLabel = addPrimitive(scene(), label);
    const movedLabel = movePrimitiveInGrid(sceneWithLabel, label.id, 1.2, -1);
    expect(movedLabel.primitives[0]).toMatchObject({ x: 4, y: 3 });
    const renamed = updateLabelText(movedLabel, label.id, 'Гнездо');
    expect(renamed.primitives[0]).toMatchObject({ text: 'Гнездо', x: 4 });
  });
});
