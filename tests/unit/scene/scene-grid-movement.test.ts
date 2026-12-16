import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  duplicatePrimitives,
  makeLabel,
  makeToken,
  movePrimitivesInGrid,
  parseSceneValue,
  primitiveBounds,
  translateSelectionInGrid,
  updateLabelSize,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Перемещение и дубликат не должны создавать координаты вне сетки 0.5 или за
 * пределами карты. Габариты текста метки для этого не подходят: допустимая
 * метка у края имеет текст шире карты, и clamp по нему давал сдвиги вида
 * 0.75 или уводил точку в минус.
 */

function accepts(sceneValue: ReturnType<typeof scene>): boolean {
  try {
    parseSceneValue(sceneValue, null, true);
    return true;
  } catch {
    return false;
  }
}

describe('метка: сдвиг и дубликат держат точку на сетке', () => {
  it('сдвиг к левому краю даёт 0, а не 0.75', () => {
    const label = makeLabel(GRID, { x: 5, y: 5 }, 'Hello');
    const source = addPrimitive(scene(), label);
    const moved = movePrimitivesInGrid(source, [label.id], -10, 0);
    expect(moved.primitives[0]).toMatchObject({ x: 0, y: 5 });
    expect(accepts(moved)).toBe(true);
  });

  it('сдвиг к правому краю остаётся кратным 0.5', () => {
    const label = makeLabel(GRID, { x: 23, y: 5 }, 'Hello');
    const source = addPrimitive(scene(), label);
    const moved = movePrimitivesInGrid(source, [label.id], 1, 0);
    expect(moved.primitives[0]).toMatchObject({ x: 24, y: 5 });
    expect(accepts(moved)).toBe(true);
  });

  it('широкая метка не уезжает в отрицательную координату', () => {
    const label = makeLabel(GRID, { x: 0, y: 5 }, 'x'.repeat(80));
    const withLabel = addPrimitive(scene(), label);
    const wide = updateLabelSize(withLabel, label.id, 3);
    const moved = movePrimitivesInGrid(wide, [label.id], -5, 0);
    const point = moved.primitives[0];
    expect(point.kind).toBe('label');
    if (point.kind === 'label') {
      expect(point.x).toBe(0);
      expect(point.y).toBe(5);
    }
    expect(accepts(moved)).toBe(true);
  });

  it('дубликат широкой метки у правого края остаётся внутри сетки', () => {
    const label = makeLabel(GRID, { x: 24, y: 5 }, 'x'.repeat(80));
    const source = addPrimitive(scene(), label);
    const { scene: next } = duplicatePrimitives(source, [label.id]);
    const copy = next.primitives[1];
    expect(copy.kind).toBe('label');
    if (copy.kind !== 'label') return;
    expect(copy.x).toBeGreaterThanOrEqual(0);
    expect(copy.x).toBeLessThanOrEqual(GRID.cols);
    expect(Number.isInteger(copy.x * 2)).toBe(true);
    expect(accepts(next)).toBe(true);
  });
});

describe('групповой сдвиг с меткой', () => {
  it('не ломает шаг 0.5 у метки и токена', () => {
    const label = makeLabel(GRID, { x: 5, y: 5 }, 'Hello');
    const token = makeToken(GRID, { x: 8, y: 5 }, { label: 'Страж' });
    const source = addToken(addPrimitive(scene(), label), token);
    const selection = {
      kind: 'mixed' as const,
      primitiveIds: [label.id],
      tokenIds: [token.id],
    };
    const moved = translateSelectionInGrid(source, selection, -100, -100);
    const movedLabel = moved.primitives[0];
    const movedToken = moved.tokens[0];
    expect(movedLabel).toMatchObject({ x: 0, y: 0 });
    expect(movedToken).toMatchObject({ x: 3, y: 0 });
    expect(accepts(moved)).toBe(true);
  });
});

describe('legacy-габариты вне сетки: сдвиг в обе стороны', () => {
  /** Эллипс с ry = 1.8: габарит по y — 4.2…7.8, границы не на сетке. */
  function legacyEllipseScene() {
    const legacy = {
      id: 'sp_AAAAAAAAAA',
      kind: 'ellipse' as const,
      role: 'water' as const,
      opacity: 1,
      cx: 8,
      cy: 6,
      rx: 2.5,
      ry: 1.8,
    };
    return { legacy, source: addPrimitive(scene(), legacy) };
  }

  it('вниз упирается в нижний край, а не уезжает вверх', () => {
    const { legacy, source } = legacyEllipseScene();
    const moved = movePrimitivesInGrid(source, [legacy.id], 0, 100);
    const bounds = primitiveBounds(moved.primitives[0]);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(GRID.rows);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    // cy вырос до 14: нижняя граница 15.8 ≤ 16.
    expect(moved.primitives[0]).toMatchObject({ cy: 14 });
    const parsed = parseSceneValue(moved, null, true, { legacy: source });
    expect(parsed.primitives[0]).toMatchObject({ ry: 1.8 });
  });

  it('вверх упирается в верхний край', () => {
    const { legacy, source } = legacyEllipseScene();
    const moved = movePrimitivesInGrid(source, [legacy.id], 0, -100);
    const bounds = primitiveBounds(moved.primitives[0]);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(GRID.rows);
    expect(moved.primitives[0]).toMatchObject({ cy: 2 });
  });

  it('групповой сдвиг с legacy-эллипсом и токеном идёт в заданную сторону', () => {
    const { legacy, source } = legacyEllipseScene();
    const token = makeToken(GRID, { x: 8, y: 8 }, { label: 'Страж' });
    const withToken = addToken(source, token);
    const selection = {
      kind: 'mixed' as const,
      primitiveIds: [legacy.id],
      tokenIds: [token.id],
    };
    const down = translateSelectionInGrid(withToken, selection, 0, 100);
    // Габарит группы: эллипс 4.2…7.8, токен 8…9; вниз помещается 7 клеток.
    expect(down.primitives[0]).toMatchObject({ cy: 13 });
    expect(down.tokens[0]).toMatchObject({ y: 15 });
    expect(primitiveBounds(down.primitives[0]).y).toBeGreaterThanOrEqual(0);
    expect(
      primitiveBounds(down.primitives[0]).y +
        primitiveBounds(down.primitives[0]).h,
    ).toBeLessThanOrEqual(GRID.rows);

    const up = translateSelectionInGrid(withToken, selection, 0, -100);
    expect(up.primitives[0]).toMatchObject({ cy: 2 });
    expect(up.tokens[0]).toMatchObject({ y: 4 });
  });

  it('дубликат legacy-эллипса у нижнего края остаётся в сетке', () => {
    const { legacy, source } = legacyEllipseScene();
    const atBottom = movePrimitivesInGrid(source, [legacy.id], 0, 100);
    const { scene: next } = duplicatePrimitives(atBottom, [legacy.id]);
    const copy = next.primitives[1];
    const bounds = primitiveBounds(copy);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(GRID.rows);
  });
});
