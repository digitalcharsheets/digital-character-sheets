import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  duplicatePrimitives,
  makeEllipse,
  makeRect,
  makeToken,
  primitiveBounds,
  resizePrimitiveInGrid,
  SCENE_LIMITS,
  updateToken,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE AUDIT FIXES ──────────────────────────────────────────
 * Правки по аудиту P0-017: минимум эллипса 1×1, дубликат у края сетки и
 * клэмп прозрачности токена — чтобы редактор не создавал несохраняемый
 * документ, который сервер отклоняет.
 */

describe('эллипс: минимум 1×1 клетка', () => {
  it('не создаёт эллипс из протяжки меньше клетки', () => {
    expect(
      makeEllipse(GRID, { x: 2, y: 2 }, { x: 2.5, y: 2.5 }, 'water'),
    ).toBeNull();
    expect(
      makeEllipse(GRID, { x: 2, y: 2 }, { x: 3, y: 2.5 }, 'water'),
    ).toBeNull();
    expect(
      makeEllipse(GRID, { x: 2, y: 2 }, { x: 3, y: 3 }, 'water'),
    ).toMatchObject({ kind: 'ellipse', rx: 0.5, ry: 0.5 });
  });

  it('resize не сжимает эллипс меньше 1×1', () => {
    const ellipse = makeEllipse(GRID, { x: 4, y: 4 }, { x: 8, y: 8 }, 'water')!;
    const source = addPrimitive(scene(), ellipse);
    const resized = resizePrimitiveInGrid(source, ellipse.id, 'se', {
      x: 4.5,
      y: 4.5,
    }).primitives[0];
    expect(resized.kind).toBe('ellipse');
    if (resized.kind === 'ellipse') {
      expect(resized.rx).toBeGreaterThanOrEqual(0.5);
      expect(resized.ry).toBeGreaterThanOrEqual(0.5);
      expect(resized.cx - resized.rx).toBeGreaterThanOrEqual(0);
      expect(resized.cy - resized.ry).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('дубликат фигуры у края сетки', () => {
  it('сдвигается внутрь, а не выезжает за границу', () => {
    const right = makeRect(GRID, { x: 20, y: 2 }, { x: 24, y: 4 }, 'floor')!;
    const source = addPrimitive(scene(), right);
    const copied = duplicatePrimitives(source, [right.id]).scene.primitives[1];
    const bounds = primitiveBounds(copied);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.w).toBeLessThanOrEqual(GRID.cols);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(GRID.rows);
    expect(bounds.x).toBe(19.5);
  });

  it('фигура во всю ширину остаётся в сетке (наложение допустимо)', () => {
    const wide = makeRect(GRID, { x: 0, y: 2 }, { x: 24, y: 4 }, 'floor')!;
    const source = addPrimitive(scene(), wide);
    const copied = duplicatePrimitives(source, [wide.id]).scene.primitives[1];
    expect(primitiveBounds(copied)).toEqual({ x: 0, y: 2.5, w: 24, h: 2 });
  });
});

describe('прозрачность токена', () => {
  it('клэмпится в 0.05…1, а NaN не попадает в документ', () => {
    const token = makeToken(
      GRID,
      { x: 4, y: 4 },
      { label: 'T', kind: 'enemy' },
    );
    const source = addToken(scene(), token);
    expect(
      updateToken(source, token.id, { opacity: 0 }).tokens[0].opacity,
    ).toBe(SCENE_LIMITS.opacityMin);
    expect(
      updateToken(source, token.id, { opacity: 2 }).tokens[0].opacity,
    ).toBe(SCENE_LIMITS.opacityMax);
    expect(
      updateToken(source, token.id, { opacity: Number.NaN }).tokens[0].opacity,
    ).toBe(SCENE_LIMITS.opacityMax);
  });
});
