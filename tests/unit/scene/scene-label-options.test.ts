import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makeLabel,
  parseSceneValue,
  SCENE_LIMITS,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: NEW LABEL OPTIONS ──────────────────────────────────────────
 * Новая метка создаётся с опциями второй строки тулбара: размер текста
 * S/M/L (0.75/1/1.5) и прозрачность 100/75/50% (1/0.75/0.5). Значения
 * клэмпятся к лимитам сцены и проходят серверную валидацию.
 */

describe('makeLabel: размер и прозрачность', () => {
  it('без опций сохраняет прежний вид: opacity 1 и без поля size', () => {
    const label = makeLabel(TEST_SCENE_GRID, { x: 3.25, y: 4.25 }, 'Bridge');
    expect(label).toMatchObject({
      kind: 'label',
      x: 3.5,
      y: 4.5,
      text: 'Bridge',
      opacity: 1,
    });
    expect(label).not.toHaveProperty('size');
  });

  it('принимает пресеты S/M/L и 100/75/50%', () => {
    const small = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Small', {
      size: 0.75,
      opacity: 0.5,
    });
    expect(small).toMatchObject({ size: 0.75, opacity: 0.5 });
    const medium = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Medium', {
      size: 1,
      opacity: 0.75,
    });
    expect(medium).toMatchObject({ size: 1, opacity: 0.75 });
    const large = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Large', {
      size: 1.5,
      opacity: 1,
    });
    expect(large).toMatchObject({ size: 1.5, opacity: 1 });
  });

  it('клэмпит размер и прозрачность к лимитам сцены', () => {
    const tiny = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Tiny', {
      size: 0.1,
      opacity: 0,
    });
    expect(tiny.size).toBe(SCENE_LIMITS.labelSizeMin);
    expect(tiny.opacity).toBe(SCENE_LIMITS.opacityMin);

    const huge = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Huge', {
      size: 99,
      opacity: 5,
    });
    expect(huge.size).toBe(SCENE_LIMITS.labelSizeMax);
    expect(huge.opacity).toBe(SCENE_LIMITS.opacityMax);

    // Нечисловой ввод не должен записывать NaN в документ.
    const broken = makeLabel(TEST_SCENE_GRID, { x: 2, y: 2 }, 'Broken', {
      size: Number.NaN,
      opacity: Number.NaN,
    });
    expect(broken.size).toBe(1);
    expect(broken.opacity).toBe(1);
  });

  it('созданная метка проходит строгий разбор сцены', () => {
    const label = makeLabel(TEST_SCENE_GRID, { x: 3, y: 3 }, 'Zone', {
      size: 0.75,
      opacity: 0.5,
    });
    const scene = addPrimitive(makeTestScene(), label);
    expect(() => parseSceneValue(scene, null, true)).not.toThrow();
  });
});
