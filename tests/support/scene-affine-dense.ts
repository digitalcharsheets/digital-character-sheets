import { expect } from 'vitest';

import {
  primitiveWorldBounds,
  primitiveWorldContainsPoint,
  primitiveWorldMoveBounds,
  type SceneMatrix,
  type ScenePrimitive,
} from '@/lib/scene';

import { DEG } from '@tests/support/scene-affine-fixtures';

/**
 * Плотная сцена с матрицами для замера мировой геометрии: 300 фигур всех
 * видов (rect/ellipse/arc/path L+C/polygon/polyline/label) под разными
 * поворотами. Возвращает медиану/максимум проходов (мс), чтобы отчёт этапа
 * фиксировал реальные цифры; тест проверяет конечность bounds/hit.
 */

export interface DenseSceneStats {
  count: number;
  passes: number;
  medianMs: number;
  maxMs: number;
  primitives: ScenePrimitive[];
}

export function buildDenseAffineScene(count = 300): ScenePrimitive[] {
  const primitives: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const col = index % 20;
    const row = Math.floor(index / 20);
    const angle = ((index % 13) - 6) * 7 * DEG;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const matrix: SceneMatrix = [
      cos,
      sin,
      -sin,
      cos,
      col + 1.6,
      row * 1.05 + 1.6,
    ];
    const variant = index % 7;
    const id = `sp_${String(index).padStart(10, '0')}`;
    const base = { id, role: 'decor' as const, opacity: 1, matrix };
    if (variant === 0) {
      primitives.push({ ...base, kind: 'rect', x: 0, y: 0, w: 1, h: 1 });
    } else if (variant === 1) {
      primitives.push({
        ...base,
        kind: 'ellipse',
        cx: 0.5,
        cy: 0.5,
        rx: 0.5,
        ry: 0.5,
      });
    } else if (variant === 2) {
      primitives.push({
        ...base,
        kind: 'arc',
        cx: 0.5,
        cy: 0.5,
        rx: 0.5,
        ry: 0.5,
        start: 0,
        end: 200,
        closed: false,
        width: 0.3,
      });
    } else if (variant === 3) {
      primitives.push({
        ...base,
        kind: 'path',
        fillRule: 'evenodd',
        contours: [
          {
            closed: false,
            start: { x: 0, y: 0 },
            segments: [
              { type: 'L', x: 1, y: 0 },
              {
                type: 'C',
                c1x: 1.2,
                c1y: -0.4,
                c2x: 1.4,
                c2y: -0.4,
                x: 1.5,
                y: 0,
              },
            ],
          },
        ],
      });
    } else if (variant === 4) {
      primitives.push({
        ...base,
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 0.5, y: 1 },
        ],
      });
    } else if (variant === 5) {
      primitives.push({
        ...base,
        kind: 'polyline',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      });
    } else {
      primitives.push({
        ...base,
        kind: 'label',
        x: 0.5,
        y: 0.5,
        text: 'Метка',
      });
    }
  }
  return primitives;
}

/** Прогнать bounds/move bounds/hit по плотной сцене и вернуть статистику. */
export function measureDenseAffineScene(
  count = 300,
  passes = 9,
): DenseSceneStats {
  const primitives = buildDenseAffineScene(count);
  expect(primitives).toHaveLength(count);
  const timings: number[] = [];
  let checked = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    const started = performance.now();
    for (const primitive of primitives) {
      const bounds = primitiveWorldBounds(primitive);
      const move = primitiveWorldMoveBounds(primitive);
      expect(Number.isFinite(bounds.x + bounds.y + bounds.w + bounds.h)).toBe(
        true,
      );
      expect(Number.isFinite(move.x + move.y + move.w + move.h)).toBe(true);
      expect(
        primitiveWorldContainsPoint(primitive, { x: 10, y: 8 }),
      ).toBeTypeOf('boolean');
      checked += 1;
    }
    timings.push(performance.now() - started);
  }
  expect(checked).toBe(count * passes);
  const sorted = [...timings].sort((left, right) => left - right);
  return {
    count,
    passes,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    maxMs: sorted[sorted.length - 1],
    primitives,
  };
}
