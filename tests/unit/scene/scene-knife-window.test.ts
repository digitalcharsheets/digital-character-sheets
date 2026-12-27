import { describe, expect, it } from 'vitest';

import {
  makeEllipse,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcLengthOf,
  arcPoint,
  createdArcs,
  createdPolylines as createdShapes,
  expectBoundsClose,
  expectValidResult as expectValidate,
  expectValidScene,
  point,
  sceneWith,
  KNIFE_WALL_ELLIPSE as WALL_ELLIPSE,
  KNIFE_WALL_RECT as WALL_RECT,
  windowWallAt as windowWall,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON WALLS ───────────────────────────────
 * Режим «Окно» для стен: конечный отрезок a–b пересекает стену, в каждом
 * пересечении вырезается участок длиной `windowSize` клеток по длине контура
 * (по половине в обе стороны; перекрытия объединяются), остаток становится
 * открытыми частями.
 *
 * Круглая стена (`ellipse`) даёт ровную открытую `arc` (C-образную) с
 * точными углами; отрезок через обе стороны — две дуги с двумя проёмами.
 * Прямоугольная стена по-прежнему даёт открытые `polyline` с привязкой к
 * 0.5. Открытые и кривые стены — в `scene-knife-window-open.test.ts`,
 * заливки — в `scene-knife-window-fills*.test.ts`.
 */

const WALL = 'wall' as const;

describe('window: круглая стена (ellipse) → открытая arc с проёмом', () => {
  // Проём 2 клетки вокруг точки (5,8): на окружности r=3 это ±1/3 рад ≈ ±19.1°.
  const GAP_DEG = (1 / 3) * (180 / Math.PI);
  const PERIMETER = 2 * Math.PI * 3;

  it('вырезает проём в круглой стене: одна открытая дуга без «волн»', () => {
    const source = sceneWith(WALL_ELLIPSE);
    // Отрезок снаружи (4,8) внутрь (8,8) пересекает контур один раз — в (5,8).
    const result = windowWall(WALL_ELLIPSE, point(4, 8), point(8, 8), 2)!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([WALL_ELLIPSE.id]);
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(1);
    const [arc] = arcs;
    expect(arc).toMatchObject({
      kind: 'arc',
      role: WALL,
      opacity: 0.8,
      dash: true,
      dashSpacing: 2,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      closed: false,
      width: 0.24,
      label: 'Башня',
    });
    // Остаток окружности: от 180°+19.1° по часовой до 180°−19.1°+360°.
    expect(arc.start).toBeCloseTo(180 + GAP_DEG, 9);
    expect(arc.end).toBeCloseTo(540 - GAP_DEG, 9);
    expect(arcLengthOf(arc)).toBeCloseTo(PERIMETER - 2, 6);
    // Концы проёма — точные точки на окружности (off-grid), не на 0.5.
    const from = arcPoint(arc, arc.start);
    const to = arcPoint(arc, arc.end);
    expect(from.x).toBeCloseTo(8 - 3 * Math.cos(1 / 3), 9);
    expect(from.y).toBeCloseTo(8 - 3 * Math.sin(1 / 3), 9);
    expect(to.x).toBeCloseTo(8 - 3 * Math.cos(1 / 3), 9);
    expect(to.y).toBeCloseTo(8 + 3 * Math.sin(1 / 3), 9);
    expect(Number.isInteger(from.x * 2)).toBe(false);
    // Разрыв ровно 2 клетки по дуге: кратчайшая дуга между концами.
    const gapDeg = 360 - (arc.end - arc.start);
    expect(((gapDeg * Math.PI) / 180) * 3).toBeCloseTo(2, 6);
    // Габариты: ось X (180°) в проём не входит, поэтому левый край — концы.
    expectBoundsClose(primitiveBounds(arc), {
      x: from.x,
      y: 5,
      w: 11 - from.x,
      h: 6,
    });
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValidScene(result.scene);
    expect(source.primitives).toEqual([WALL_ELLIPSE]);
  });

  it('длина проёма растёт с windowSize 1/2/3', () => {
    const gaps: number[] = [];
    for (const windowSize of [1, 2, 3]) {
      const result = windowWall(
        WALL_ELLIPSE,
        point(4, 8),
        point(8, 8),
        windowSize,
      )!;
      const arcs = createdArcs(result);
      expect(arcs).toHaveLength(1);
      const arc = arcs[0];
      const gap = PERIMETER - arcLengthOf(arc);
      expect(gap).toBeCloseTo(windowSize, 6);
      const halfGap = (windowSize / 2) * GAP_DEG;
      expect(arc.start).toBeCloseTo(180 + halfGap, 6);
      expect(arc.end).toBeCloseTo(540 - halfGap, 6);
      gaps.push(gap);
      expectValidScene(result.scene);
    }
    expect(gaps[0]).toBeLessThan(gaps[1]);
    expect(gaps[1]).toBeLessThan(gaps[2]);
  });

  it('отрезок поперёк обеих сторон — две дуги и два проёма', () => {
    const result = windowWall(WALL_ELLIPSE, point(2, 8), point(14, 8), 2)!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    for (const arc of arcs) {
      expect(arc.closed).toBe(false);
      expect(arc.role).toBe(WALL);
      expect(arc.width).toBe(0.24);
      expect(arcLengthOf(arc)).toBeCloseTo(PERIMETER / 2 - 2, 6);
    }
    // Проёмы вокруг (11,8) [0°] и (5,8) [180°]: нижняя и верхняя дуги.
    const [bottom, top] = arcs;
    expect(bottom.start).toBeCloseTo(GAP_DEG, 6);
    expect(bottom.end).toBeCloseTo(180 - GAP_DEG, 6);
    expect(top.start).toBeCloseTo(180 + GAP_DEG, 6);
    expect(top.end).toBeCloseTo(360 - GAP_DEG, 6);
    // Подпись — ровно у одной, самой длинной части (здесь равны — у первой).
    expect(arcs.filter((arc) => arc.label === 'Башня')).toHaveLength(1);
    expect(bottom.label).toBe('Башня');
    expect(top.label).toBeUndefined();
    expectValidScene(result.scene);
  });

  it('перекрывающиеся проёмы объединяются: узкий — две дуги, широкий — одна', () => {
    // Малая круглая стена r=1: хорда y=8.5 пересекает окружность на 30° и 150°.
    const small: SceneShapePrimitive = {
      ...makeEllipse(GRID, point(7, 7), point(9, 9), WALL)!,
      wallMode: 'line',
      id: 'sp_0000000021',
    };
    const half = 1.5;
    const posA = Math.PI / 6;
    const posB = (5 * Math.PI) / 6;
    // Проём 1: два разнесённых проёма — две дуги.
    const narrow = windowWall(small, point(4, 8.5), point(12, 8.5), 1)!;
    expect(createdArcs(narrow)).toHaveLength(2);
    // Проём 3: проёмы вокруг 30° и 150° перекрываются и сливаются в один;
    // остаётся одна дуга от posB+half до 2π+posA−half.
    const wide = windowWall(small, point(4, 8.5), point(12, 8.5), 3)!;
    const arcs = createdArcs(wide);
    expect(arcs).toHaveLength(1);
    const arc = arcs[0];
    expect(arc.start).toBeCloseTo(((posB + half) * 180) / Math.PI, 6);
    expect(arc.end).toBeCloseTo(
      ((2 * Math.PI + posA - half) * 180) / Math.PI,
      6,
    );
    // Длина остатка = периметр минус объединённый проём (1.1888 при r=1).
    const remaining = 2 * Math.PI + posA - half - (posB + half);
    expect(arcLengthOf(arc)).toBeCloseTo(remaining, 6);
    expectValidScene(wide.scene);
  });

  it('отрезок внутри или мимо контура не режет круглую стену', () => {
    const source = sceneWith(WALL_ELLIPSE);
    // Внутри эллипса контур не задет.
    expect(windowWall(WALL_ELLIPSE, point(6, 6), point(7, 7), 1)).toBeNull();
    expect(windowWall(WALL_ELLIPSE, point(0, 0), point(1, 1), 1)).toBeNull();
    expect(windowWall(WALL_ELLIPSE, point(6, 6), point(6, 6), 1)).toBeNull();
    expect(
      splitClosedPrimitivesByLine(source, [], point(4, 8), point(8, 8), {
        mode: 'window',
        windowSize: 2,
      }),
    ).toBeNull();
  });
});

describe('window: прямоугольная стена (старое поведение, 0.5)', () => {
  it('вырезает проём в прямоугольной стене — открытый polyline', () => {
    const result = windowWall(WALL_RECT, point(6, 0.5), point(6, 4), 2)!;
    expect(result.cutIds).toEqual([WALL_RECT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.kind).toBe('polyline');
    expect(part.role).toBe(WALL);
    expect(part.width).toBe(0.24);
    expect(part.opacity).toBe(0.6);
    expect(part.dash).toBe(true);
    expect(part.dashSpacing).toBe(3);
    expect(part).not.toHaveProperty('closed');
    expect(part.label).toBe('Комната');
    // Верхняя сторона 2..10, проём вокруг x=6 длиной 2: (5,2)-(7,2).
    expect(part.points).toEqual([
      point(7, 2),
      point(10, 2),
      point(10, 10),
      point(2, 10),
      point(2, 2),
      point(5, 2),
    ]);
    expectValidate(result);
  });

  it('отрезок через обе стены — два открытых куска и два проёма', () => {
    const result = windowWall(WALL_RECT, point(1, 6), point(11, 6), 2)!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts[0].points).toEqual([
      point(10, 7),
      point(10, 10),
      point(2, 10),
      point(2, 7),
    ]);
    expect(parts[1].points).toEqual([
      point(2, 5),
      point(2, 2),
      point(10, 2),
      point(10, 5),
    ]);
    expect(parts[0].label).toBe('Комната');
    expect(parts[1].label).toBeUndefined();
    expectValidate(result);
  });

  it('отрезок внутри или мимо прямоугольной стены не режет её', () => {
    expect(windowWall(WALL_RECT, point(4, 4), point(6, 6), 1)).toBeNull();
    expect(windowWall(WALL_RECT, point(0, 0), point(1, 1), 1)).toBeNull();
  });
});
