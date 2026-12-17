import { describe, expect, it } from 'vitest';

import { clampSceneToGrid, primitiveBounds, svgArcCenter } from '@/lib/scene';

import {
  arc,
  line,
  path,
  point,
  sceneWith,
} from '@tests/support/curve-ops-shapes';
import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';

/**
 * `clampSceneToGrid` для `arc` и v7 `path`: фигура вписывается в новую сетку
 * подобием (сдвиг, а если не помещается — равномерное сжатие), а не
 * поштучным прижатием вершин: кривые и контрольные `C` не ломаются, полный
 * эллипс `arc`/`A` остаётся в сетке.
 */

describe('clampSceneToGrid: arc и v7 path', () => {
  it('clampSceneToGrid: arc вписывает полный эллипс, path — подобием', () => {
    // Дуга r=3 в (20,8) на 24×16 → сдвиг в 12×8: центр (9,5), радиусы те же.
    const bigArc = arc({
      cx: 20,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 0,
      end: 180,
      closed: true,
    });
    const shifted = clampSceneToGrid({
      ...sceneWith(bigArc),
      grid: { ...GRID, cols: 12, rows: 8 },
    }).primitives[0];
    expect(shifted).toMatchObject({ kind: 'arc', cx: 9, cy: 5, rx: 3, ry: 3 });

    // Эллипс 12×8 в сетке 8×6: равномерное сжатие 2/3 и сдвиг внутрь.
    const wideArc = arc({
      cx: 8,
      cy: 8,
      rx: 6,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    const scaled = clampSceneToGrid({
      ...sceneWith(wideArc),
      grid: { ...GRID, cols: 8, rows: 6 },
    }).primitives[0];
    if (scaled.kind !== 'arc') throw new Error('expected arc');
    expect(scaled.rx).toBeCloseTo(4, 9);
    expect(scaled.cx).toBeCloseTo(4, 9);
    expect(scaled.ry).toBeCloseTo(8 / 3, 9);
    expect(scaled.cy).toBeCloseTo(10 / 3, 9);
    const scaledBounds = primitiveBounds(scaled);
    expect(scaledBounds.x).toBeGreaterThanOrEqual(-1e-9);
    expect(scaledBounds.x + scaledBounds.w).toBeLessThanOrEqual(8 + 1e-9);
    expect(scaledBounds.y).toBeGreaterThanOrEqual(-1e-9);
    expect(scaledBounds.y + scaledBounds.h).toBeLessThanOrEqual(6 + 1e-9);

    // path: концы за краем, рамка помещается → сдвиг целиком (C не режется).
    const off = path([
      {
        closed: false,
        start: point(14, 9),
        segments: [
          { type: 'C', c1x: 15, c1y: 6, c2x: 18, c2y: 6, x: 20, y: 9 },
        ],
      },
    ]);
    const moved = clampSceneToGrid({
      ...sceneWith(off),
      grid: { ...GRID, cols: 12, rows: 8 },
    }).primitives[0];
    if (moved.kind !== 'path') throw new Error('expected path');
    expect(moved.contours[0].start).toEqual(point(6, 8));
    expect(moved.contours[0].segments[0]).toMatchObject({
      type: 'C',
      c1x: 7,
      c1y: 5,
      c2x: 10,
      c2y: 5,
      x: 12,
      y: 8,
    });

    // A-дуга на нижней границе: полный эллипс не влезает → сдвиг вверх.
    const bottomArc = path([
      {
        closed: false,
        start: point(2, 8),
        segments: [
          {
            type: 'A',
            rx: 4,
            ry: 4,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 10,
            y: 8,
          },
        ],
      },
    ]);
    const fitted = clampSceneToGrid({
      ...sceneWith(bottomArc),
      grid: { ...GRID, cols: 12, rows: 8 },
    }).primitives[0];
    if (fitted.kind !== 'path') throw new Error('expected path');
    expect(fitted.contours[0].start).toEqual(point(2, 4));
    expect(fitted.contours[0].segments[0]).toMatchObject({ x: 10, y: 4 });
    // Полный эллипс A-сегмента теперь в сетке 12×8.
    const fittedArc = svgArcCenter(
      point(2, 4),
      4,
      4,
      0,
      false,
      true,
      point(10, 4),
    )!;
    expect(fittedArc.cy - 4).toBeGreaterThanOrEqual(-1e-9);
    expect(fittedArc.cy + 4).toBeLessThanOrEqual(8 + 1e-9);

    // path шире сетки: равномерное сжатие (2…22 × 2…14 в 12×8 → 0.6).
    const huge = path([
      {
        closed: false,
        start: point(2, 2),
        segments: [line(22, 2), line(22, 14)],
      },
    ]);
    const compressed = clampSceneToGrid({
      ...sceneWith(huge),
      grid: { ...GRID, cols: 12, rows: 8 },
    }).primitives[0];
    if (compressed.kind !== 'path') throw new Error('expected path');
    const compressedStart = compressed.contours[0].start;
    expect(compressedStart.x).toBeCloseTo(0, 9);
    expect(compressedStart.y).toBeCloseTo(0.8, 9);
    expect(compressed.contours[0].segments[0]).toMatchObject({ type: 'L' });
    expect(compressed.contours[0].segments[1]).toMatchObject({ type: 'L' });
    const firstEnd = compressed.contours[0].segments[0];
    const secondEnd = compressed.contours[0].segments[1];
    if (firstEnd.type !== 'L' || secondEnd.type !== 'L') return;
    expect(firstEnd.x).toBeCloseTo(12, 9);
    expect(firstEnd.y).toBeCloseTo(0.8, 9);
    expect(secondEnd.x).toBeCloseTo(12, 9);
    expect(secondEnd.y).toBeCloseTo(8, 9);
  });

  it('clampSceneToGrid: control-точки C подрезаются только по допустимому запасу', () => {
    // В исходной сетке 24×16 запас C = 48; control x=40 допустим.
    const longControl = path([
      {
        closed: false,
        start: point(14, 2),
        segments: [
          { type: 'C', c1x: 40, c1y: 2, c2x: 40, c2y: 6, x: 20, y: 6 },
        ],
      },
    ]);
    const clamped = clampSceneToGrid({
      ...sceneWith(longControl),
      grid: { ...GRID, cols: 8, rows: 6 },
    }).primitives[0];
    if (clamped.kind !== 'path') throw new Error('expected path');
    // Анкоры сдвинуты в сетку 8×6; запас новой сетки 16 → control не дальше 24.
    expect(clamped.contours[0].start).toEqual(point(2, 2));
    const control = clamped.contours[0].segments[0];
    expect(control).toMatchObject({ type: 'C', c1x: 24, c2x: 24, x: 8, y: 6 });
  });
});
