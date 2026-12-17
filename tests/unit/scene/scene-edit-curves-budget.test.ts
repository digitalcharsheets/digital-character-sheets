import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  countPrimitivePoints,
  groupPrimitives,
  makePolygon,
  primitiveBounds,
  resizePrimitiveInGrid,
  scenePointCount,
  sceneWithinLimits,
  updateShapeGeometry,
} from '@/lib/scene';

import {
  arc,
  line,
  path,
  point,
  rect,
  sceneWith,
} from '@tests/support/curve-ops-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';

/**
 * Бюджет точек v7: `arc` = 1, `path` = якоря + 2×A (контрольные `C` не
 * считаются) — тот же расчёт, что у серверной валидации; лимит 600. Плюс
 * `arc`/`path`/группы не масштабируются ручками и не правятся как rect/ellipse.
 */

describe('бюджет точек и масштаб', () => {
  it('countPrimitivePoints: arc=1, path = якоря + 2×A, C не считаются', () => {
    const a = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    expect(countPrimitivePoints(a)).toBe(1);

    // Замкнутый треугольник: start + 2 L → 3 якоря.
    const triangle = path([
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8)],
      },
    ]);
    expect(countPrimitivePoints(triangle)).toBe(3);

    // Замкнутый контур с A и замыкающим L: 2 якоря + 2×A = 4.
    const arcContour = path([
      {
        closed: true,
        start: point(4, 8),
        segments: [
          {
            type: 'A',
            rx: 4,
            ry: 4,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 12,
            y: 8,
          },
          line(4, 8),
        ],
      },
    ]);
    expect(countPrimitivePoints(arcContour)).toBe(4);

    // C-контрольные точки бюджет не увеличивают: 2 якоря на сегмент.
    const curve = path([
      {
        closed: false,
        start: point(2, 2),
        segments: [
          { type: 'C', c1x: 3, c1y: 1, c2x: 4, c2y: 1, x: 5, y: 2 },
          { type: 'C', c1x: 6, c1y: 1, c2x: 7, c2y: 1, x: 8, y: 2 },
        ],
      },
    ]);
    expect(countPrimitivePoints(curve)).toBe(3);
  });

  it('scenePointCount совпадает с серверным helper и держит лимит 600', () => {
    let source = scene();
    for (let index = 0; index < 149; index += 1) {
      source = addPrimitive(source, rect(0, 0, 1, 1, 'floor'));
    }
    // 149×4 = 596; треугольник 3 + дуга 1 = 600.
    const triangle = path([
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8)],
      },
    ]);
    const a = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    source = addPrimitive(addPrimitive(source, triangle), a);
    expect(scenePointCount(source)).toBe(600);
    expect(
      source.primitives.reduce(
        (sum, primitive) => sum + countPrimitivePoints(primitive),
        0,
      ),
    ).toBe(600);
    expect(sceneWithinLimits(source)).toBe(true);

    // Ещё одна дуга → 601: сцена не проходит бюджет.
    source = addPrimitive(
      source,
      arc({ cx: 16, cy: 8, rx: 3, ry: 3, start: 0, end: 180, closed: false }),
    );
    expect(scenePointCount(source)).toBe(601);
    expect(sceneWithinLimits(source)).toBe(false);
  });

  it('arc/path не масштабируются ручками и не правятся как rect/ellipse', () => {
    const a = arc({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
    });
    const p = path([
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8)],
      },
    ]);
    const source = sceneWith(a, p);
    expect(resizePrimitiveInGrid(source, a.id, 'se', point(12, 12))).toBe(
      source,
    );
    expect(resizePrimitiveInGrid(source, p.id, 'se', point(12, 12))).toBe(
      source,
    );
    expect(updateShapeGeometry(source, a.id, { cx: 2 })).toBe(source);
    expect(updateShapeGeometry(source, p.id, { x: 2 })).toBe(source);
    // Группа тоже не масштабируется.
    const grouped = groupPrimitives(source, [a.id, p.id])!;
    expect(resizePrimitiveInGrid(grouped, a.id, 'se', point(12, 12))).toBe(
      grouped,
    );
  });

  it('makePolygon по-прежнему не участвует в масштабе и габаритах path-логики', () => {
    const polygon = makePolygon(
      [point(2, 2), point(8, 2), point(8, 8)],
      'floor',
    );
    const source = sceneWith(polygon);
    const bounds = primitiveBounds(source.primitives[0]);
    expect(bounds).toEqual({ x: 2, y: 2, w: 6, h: 6 });
    // rect/polygon по-прежнему масштабируются (кривые — нет).
    const block = rect(2, 2, 4, 4, 'floor');
    const withBlock = sceneWith(block);
    const resized = resizePrimitiveInGrid(
      withBlock,
      block.id,
      'se',
      point(8, 8),
    );
    expect(primitiveBounds(resized.primitives[0])).toEqual({
      x: 2,
      y: 2,
      w: 6,
      h: 6,
    });
  });
});
