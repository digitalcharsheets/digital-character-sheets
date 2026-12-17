import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LOCATION_CANVAS,
  legacyLocationCanvas,
  LOCATION_CANVAS_MAX,
  LOCATION_CANVAS_MIN,
  LOCATION_CANVAS_PRESETS,
  type PartyLocationCanvas,
} from '@/lib/parties';
import {
  DEFAULT_GRID,
  SCENE_GRID_PRESETS,
  SCENE_LIMITS,
  type SceneGrid,
} from '@/lib/scene';

/**
 * Контракт фиксированного холста: пресеты локации и сцены, пределы и
 * легаси-холст по bbox (party v3 и экспорт 5.0–5.2).
 */

describe('пресеты холста локации', () => {
  it('дефолт 48×32 и пресеты 48×32 / 72×48', () => {
    expect(DEFAULT_LOCATION_CANVAS).toEqual({ cols: 48, rows: 32 });
    expect(LOCATION_CANVAS_PRESETS).toEqual([
      { cols: 48, rows: 32 },
      { cols: 72, rows: 48 },
    ]);
    expect(LOCATION_CANVAS_PRESETS[0]).toEqual(DEFAULT_LOCATION_CANVAS);
    for (const preset of LOCATION_CANVAS_PRESETS) {
      expect(Number.isInteger(preset.cols)).toBe(true);
      expect(Number.isInteger(preset.rows)).toBe(true);
      expect(preset.cols).toBeGreaterThanOrEqual(LOCATION_CANVAS_MIN);
      expect(preset.cols).toBeLessThanOrEqual(LOCATION_CANVAS_MAX);
      expect(preset.rows).toBeGreaterThanOrEqual(LOCATION_CANVAS_MIN);
      expect(preset.rows).toBeLessThanOrEqual(LOCATION_CANVAS_MAX);
    }
  });

  it('пределы 8…480 согласованы со SCENE_LIMITS', () => {
    expect([LOCATION_CANVAS_MIN, LOCATION_CANVAS_MAX]).toEqual([8, 480]);
    expect(SCENE_LIMITS.locationCanvasMin).toBe(LOCATION_CANVAS_MIN);
    expect(SCENE_LIMITS.locationCanvasMax).toBe(LOCATION_CANVAS_MAX);
  });
});

describe('пресеты размера сцены', () => {
  it('24×16 (дефолт), 24×24 и 16×12; DEFAULT_GRID не меняется', () => {
    expect(SCENE_GRID_PRESETS).toEqual([
      { cols: 24, rows: 16 },
      { cols: 24, rows: 24 },
      { cols: 16, rows: 12 },
    ]);
    expect(SCENE_GRID_PRESETS[0]).toMatchObject({
      cols: DEFAULT_GRID.cols,
      rows: DEFAULT_GRID.rows,
    });
    expect(DEFAULT_GRID).toEqual({ cols: 24, rows: 16, unit: 'm', size: 1 });
    // Пресет — только размер: сетку сцены собирают с unit/size локации.
    const grid: SceneGrid = { ...SCENE_GRID_PRESETS[1], unit: 'ft', size: 5 };
    expect(grid).toEqual({ cols: 24, rows: 24, unit: 'ft', size: 5 });
  });
});

describe('legacyLocationCanvas', () => {
  it('пустая локация — 48×32, малый bbox не уменьшает дефолт', () => {
    expect(legacyLocationCanvas([])).toEqual({ cols: 48, rows: 32 });
    expect(legacyLocationCanvas([{ x: 0, y: 0, cols: 24, rows: 16 }])).toEqual({
      cols: 48,
      rows: 32,
    });
    // bbox 40×20 по-прежнему влезает в дефолтный холст.
    expect(
      legacyLocationCanvas([
        { x: 0, y: 0, cols: 24, rows: 16 },
        { x: 16, y: 4, cols: 24, rows: 16 },
      ]),
    ).toEqual({ cols: 48, rows: 32 });
  });

  it('bbox больше дефолта расширяет холст по размещённым сценам', () => {
    const canvas: PartyLocationCanvas = legacyLocationCanvas([
      { x: 0, y: 0, cols: 24, rows: 16 },
      { x: 48, y: 0, cols: 24, rows: 16 },
      { x: 24, y: 16, cols: 24, rows: 24 },
    ])!;
    expect(canvas).toEqual({ cols: 72, rows: 40 });
    // Сцены вплотную к правому/нижнему краю дают ровно bbox.
    expect(
      legacyLocationCanvas([{ x: 40, y: 20, cols: 24, rows: 16 }]),
    ).toEqual({ cols: 64, rows: 36 });
  });

  it('bbox больше предела 480 и битые прямоугольники — null (fail closed)', () => {
    expect(
      legacyLocationCanvas([{ x: 470, y: 0, cols: 24, rows: 16 }]),
    ).toBeNull();
    expect(
      legacyLocationCanvas([{ x: 0, y: 470, cols: 24, rows: 16 }]),
    ).toBeNull();
    // Ровно 480 — ещё допустимый холст; 481 — уже нет.
    expect(
      legacyLocationCanvas([{ x: 456, y: 0, cols: 24, rows: 16 }]),
    ).toEqual({ cols: 480, rows: 32 });
    expect(
      legacyLocationCanvas([{ x: 457, y: 0, cols: 24, rows: 16 }]),
    ).toBeNull();
    expect(
      legacyLocationCanvas([{ x: -1, y: 0, cols: 24, rows: 16 }]),
    ).toBeNull();
    expect(
      legacyLocationCanvas([{ x: 0, y: 0.5, cols: 24, rows: 16 }]),
    ).toBeNull();
    expect(
      legacyLocationCanvas([{ x: 0, y: 0, cols: 0, rows: 16 }]),
    ).toBeNull();
    expect(
      legacyLocationCanvas([{ x: 0, y: 0, cols: 24, rows: 2.5 }]),
    ).toBeNull();
  });
});
