import { describe, expect, it } from 'vitest';

import {
  makeEllipse,
  makeLabel,
  makePolyline,
  makeRect,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcLengthOf,
  createdArcs,
  createdPolylines as createdShapes,
  KNIFE_WALL_DONUT as DONUT,
  expectValidScene as expectValid,
  point,
  sceneWith,
  KNIFE_WALL_RECT as WALL_RECT,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW LIMITS ─────────────────────────────────
 * Границы режима «Окно»: `windowSize` зажимается в 0.5…5 (по умолчанию 1)
 * и для стен, и для заливок; слишком большой проём не съедает стену молча;
 * дырка polygon-стены остаётся обводкой; дверь, метка и открытая не-стена не
 * трогаются, а заливка режется щелью. Вырожденные входы — `null`.
 */

const WALL = 'wall' as const;

const SMALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(3, 3), WALL)!,
  wallMode: 'line' as const,
  id: 'sp_0000000012',
};
const SMALL_WALL_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(7, 7), point(9, 9), WALL)!,
  wallMode: 'line' as const,
  id: 'sp_0000000013',
};
const FLOOR_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(8, 8), 'floor')!,
  id: 'sp_0000000018',
  label: 'Пол',
};
const DOOR_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(10, 2), point(14, 8), 'door')!,
  id: 'sp_0000000007',
  label: 'Дверь',
};

describe('window: размеры и границы (windowSize 0.5…5, по умолчанию 1)', () => {
  it('windowSize зажимается для прямоугольной стены, большой проём не съедает стену', () => {
    const gapFor = (options: { windowSize?: number }): number => {
      const result = splitClosedPrimitivesByLine(
        sceneWith(WALL_RECT),
        [WALL_RECT.id],
        point(6, 0.5),
        point(6, 4),
        { mode: 'window', ...options },
      )!;
      // Проём на верхней стороне: расстояние между концами открытой части.
      const [part] = createdShapes(result);
      const first = part.points[0];
      const last = part.points[part.points.length - 1];
      return Math.hypot(first.x - last.x, first.y - last.y);
    };
    expect(gapFor({ windowSize: 0.1 })).toBeCloseTo(0.5, 5);
    expect(gapFor({ windowSize: 10 })).toBeCloseTo(5, 5);
    expect(gapFor({ windowSize: Number.NaN })).toBeCloseTo(1, 5);
    expect(gapFor({})).toBeCloseTo(1, 5);
    // Проём больше периметра съедает стену целиком — она не меняется.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(SMALL_RECT),
        [SMALL_RECT.id],
        point(2.5, 1),
        point(2.5, 3),
        { mode: 'window', windowSize: 5 },
      ),
    ).toBeNull();
  });

  it('windowSize зажимается для круглой стены: проём ровно 0.5…5 по дуге', () => {
    const perimeter = 2 * Math.PI * 3;
    const gapFor = (windowSize: number): number => {
      const ellipse = {
        ...makeEllipse(GRID, point(5, 5), point(11, 11), WALL)!,
        wallMode: 'line' as const,
        id: 'sp_0000000020',
      };
      const result = splitClosedPrimitivesByLine(
        sceneWith(ellipse),
        [ellipse.id],
        point(4, 8),
        point(8, 8),
        { mode: 'window', windowSize },
      )!;
      const [arc] = createdArcs(result);
      return perimeter - arcLengthOf(arc);
    };
    expect(gapFor(0.1)).toBeCloseTo(0.5, 6);
    expect(gapFor(10)).toBeCloseTo(5, 6);
    expect(gapFor(Number.NaN)).toBeCloseTo(1, 6);
    expect(gapFor(1)).toBeCloseTo(1, 6);
  });

  it('windowSize зажимается для заливки: ширина щели 0.5…5', () => {
    // Горизонтальная полоса через центр прямоугольника [2,10]²: щель делит
    // его на верхнюю и нижнюю части; зазор между ними равен windowSize.
    const gapFor = (windowSize: number): number => {
      const result = splitClosedPrimitivesByLine(
        sceneWith(FLOOR_RECT),
        [FLOOR_RECT.id],
        point(0, 5),
        point(16, 5),
        { mode: 'window', windowSize },
      )!;
      const created = result.scene.primitives.filter((primitive) =>
        result.createdIds.includes(primitive.id),
      );
      expect(created).toHaveLength(2);
      const bounds = created
        .map((primitive) => primitiveBounds(primitive))
        .sort((left, right) => left.y - right.y);
      return bounds[1].y - (bounds[0].y + bounds[0].h);
    };
    expect(gapFor(0.1)).toBeCloseTo(0.5, 6);
    expect(gapFor(10)).toBeCloseTo(5, 6);
    expect(gapFor(Number.NaN)).toBeCloseTo(1, 6);
    expect(gapFor(2)).toBeCloseTo(2, 6);
  });

  it('проём больше периметра съедает маленькую круглую стену — она не меняется', () => {
    // Круг r=1: отрезок через обе стороны, проём 5 перекрывает всю окружность.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(SMALL_WALL_ELLIPSE),
        [SMALL_WALL_ELLIPSE.id],
        point(8, 6.5),
        point(8, 9.5),
        { mode: 'window', windowSize: 5 },
      ),
    ).toBeNull();
  });

  it('щель, съевшая заливку целиком, не удаляет фигуру (no-op)', () => {
    // Маленький пол 2×2 целиком накрыт полосой ширины 5.
    const tiny: SceneShapePrimitive = {
      ...makeRect(GRID, point(3, 3), point(5, 5), 'floor')!,
      id: 'sp_0000000021',
    };
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(tiny),
        [tiny.id],
        point(4, 0),
        point(4, 10),
        { mode: 'window', windowSize: 5 },
      ),
    ).toBeNull();
    // Мимо заливки — тоже no-op.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(FLOOR_RECT),
        [FLOOR_RECT.id],
        point(12, 0),
        point(12, 10),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
  });
});

describe('window: дырка полигона-стены и не-цели', () => {
  it('полигон-стена с дыркой: проём в контуре, дырка остаётся обводкой', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(DONUT),
      [DONUT.id],
      point(3, 1),
      point(3, 4),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result.cutIds).toEqual([DONUT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.kind === 'polyline')).toBe(true);
    expect(parts[0].points).toEqual([
      point(4, 2),
      point(12, 2),
      point(12, 12),
      point(2, 12),
      point(2, 2),
    ]);
    expect(parts[1].points).toEqual([
      point(6, 6),
      point(8, 6),
      point(8, 8),
      point(6, 8),
      point(6, 6),
    ]);
    expect(parts[0].label).toBe('Кольцо');
    expect(parts[1].label).toBeUndefined();
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValid(result.scene);
  });

  it('дверь, метка и открытая не-стена в «Окне» не режутся и не дают тоста-разреза', () => {
    const label = makeLabel(GRID, point(12, 12), 'Метка');
    const decor = makePolyline([point(2, 14), point(10, 14)], 'decor');
    const source = sceneWith(DOOR_RECT, label, decor);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [DOOR_RECT.id, label.id, decor.id],
        point(4, 0),
        point(4, 14),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
    // Дверь-заливка остаётся на месте, даже если отрезок её режет.
    expect(
      splitClosedPrimitivesByLine(
        source,
        [DOOR_RECT.id],
        point(0, 5),
        point(24, 5),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
  });

  it('в смешанной сцене заливка режется щелью, а дверь и метка остаются как были', () => {
    const label = makeLabel(GRID, point(12, 12), 'Метка');
    const source = sceneWith(FLOOR_RECT, DOOR_RECT, label);
    const result = splitClosedPrimitivesByLine(
      source,
      [FLOOR_RECT.id, DOOR_RECT.id, label.id],
      point(0, 5),
      point(24, 5),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result.cutIds).toEqual([FLOOR_RECT.id]);
    expect(result.createdIds).toHaveLength(2);
    expect(
      result.scene.primitives.find(
        (primitive) => primitive.id === DOOR_RECT.id,
      ),
    ).toEqual(DOOR_RECT);
    expect(
      result.scene.primitives.find((primitive) => primitive.id === label.id),
    ).toEqual(label);
    // Заливка разделена щелью ширины 2 на верхнюю и нижнюю части.
    const parts = result.scene.primitives.filter((primitive) =>
      result.createdIds.includes(primitive.id),
    );
    const bounds = parts
      .map((primitive) => primitiveBounds(primitive))
      .sort((left, right) => left.y - right.y);
    expect(bounds).toHaveLength(2);
    expect(bounds[0]).toMatchObject({ x: 2, y: 2, w: 6, h: 2 });
    expect(bounds[1]).toMatchObject({ x: 2, y: 6, w: 6, h: 2 });
    expectValid(result.scene);
  });

  it('вырожденный отрезок и пустые ids — null', () => {
    const source = sceneWith(WALL_RECT);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(6, 6),
        point(6, 6),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(Number.NaN, 0),
        point(6, 12),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(source, [], point(6, 0), point(6, 12), {
        mode: 'window',
      }),
    ).toBeNull();
  });
});
