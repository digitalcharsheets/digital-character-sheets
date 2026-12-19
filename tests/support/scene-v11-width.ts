import { parseSceneValue, type SceneShapePrimitive } from '@/lib/scene';

import { withPrimitives } from './curve-validation-shapes';
import { makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: V11 WIDTH TEST SHAPES ──────────────────────────────────────
 * Фикстуры R-11/scene v11 для `scene-v11-width*.test.ts`: rect, ellipse,
 * polygon и замкнутая arc с необязательным `width`, разбор одной фигуры
 * строгим v11 и текст ошибки. Вынесено в support, чтобы тесты валидации,
 * операций и рендера не дублировали фабрики (`dedupe:check`).
 */

export const WIDTH_GRID = makeTestScene().grid;

export function widthRect(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    ...overrides,
  };
}

export function widthEllipse(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000002',
    kind: 'ellipse',
    role: 'water',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 2,
    ry: 1,
    ...overrides,
  };
}

export function widthPolygon(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000003',
    kind: 'polygon',
    role: 'hazard',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ],
    ...overrides,
  };
}

export function widthClosedArc(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000004',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 2,
    start: 180,
    end: 360,
    closed: true,
    ...overrides,
  };
}

/** Одна фигура через строгий v11-разбор сцены. */
export function parseWidthPrimitive(
  primitive: Record<string, unknown>,
): SceneShapePrimitive {
  const scene = parseSceneValue(withPrimitives(primitive), null, true);
  return scene.primitives[0] as SceneShapePrimitive;
}

/** Текст исключения разбора (ошибка обязательна). */
export function widthError(parse: () => unknown): string {
  try {
    parse();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('ожидалась ошибка');
}
