import { describe, expect, it } from 'vitest';

import {
  makePath,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  expectValidScene,
  pathSegments,
  point,
  rectContour,
  sceneWith,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON FILLS (CUBIC / STRAIGHT PATH) ───────
 * `path`-заливка с кубиками под «Окном» временно уплотняется адаптивно
 * (стрелка 0.01 клетки) и вычитает полосу через `polygon-clipping`: результат
 * — только L-контуры `path` (off-grid), кубики/дуги в нём не сохраняются —
 * осознанный компромисс до точного CSG. Щель может давать дырку или делить
 * заливку на части; открытые контуры исходного `path` переносятся как есть.
 * `path` только из L режется ядром и остаётся `path` (не `polygon`).
 */

const ROLE_HAZARD = 'hazard' as const;
const GROUP = 'grp_0000000004';

function createdPaths(
  result: SplitClosedPrimitivesResult,
): ScenePathPrimitive[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter(
    (primitive): primitive is ScenePathPrimitive =>
      primitive.kind === 'path' && created.has(primitive.id),
  );
}

function windowFill(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive),
    [primitive.id],
    a,
    b,
    { mode: 'window', windowSize },
  );
}

function typesOf(part: ScenePathPrimitive): string[] {
  return pathSegments(part).map((segment) => segment.type);
}

/** Замкнутый C-контур из makePath (округлый квадрат 4..12 × 4..12). */
function cubicSquare(): ScenePathPrimitive {
  const base = makePath(
    GRID,
    [point(4, 4), point(12, 4), point(12, 12), point(4, 12)],
    {
      role: ROLE_HAZARD,
      closed: true,
      label: 'Топь',
      opacity: 0.7,
    },
  );
  return {
    ...base,
    id: 'sp_0000000001',
    width: 0.4,
    dash: true,
    groupId: GROUP,
  };
}

describe('window: C-заливка → временный path из L (уплотнение)', () => {
  it('полоса от края внутрь: вырез без дырки, кубики уплотнены в L', () => {
    // Полоса x 7..9 от верха (y=0) до y=9 внутри заливки: вырез сверху.
    const result = windowFill(cubicSquare(), point(8, 0), point(8, 9), 2)!;
    expect(result).not.toBeNull();
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(1);
    expect(part.contours[0].closed).toBe(true);
    // Временный путь: только L, без C и A.
    const types = typesOf(part);
    expect(types.length).toBeGreaterThan(4);
    expect(types.every((type) => type === 'L')).toBe(true);
    // Геометрия щели: торец на y=9 между x=7 и x=9 — прямые участки.
    const xs = [
      part.contours[0].start.x,
      ...pathSegments(part).map((s) => s.x),
    ];
    const ys = [
      part.contours[0].start.y,
      ...pathSegments(part).map((s) => s.y),
    ];
    expect(ys.some((y) => Math.abs(y - 9) < 1e-6)).toBe(true);
    expect(xs.some((x) => Math.abs(x - 7) < 1e-6)).toBe(true);
    expect(xs.some((x) => Math.abs(x - 9) < 1e-6)).toBe(true);
    // Уплотнённые вершины дуг — дробные (off-grid).
    expect(xs.some((x) => !Number.isInteger(x * 2))).toBe(true);
    expect(part.role).toBe(ROLE_HAZARD);
    expect(part.opacity).toBe(0.7);
    expect(part.width).toBe(0.4);
    expect(part.dash).toBe(true);
    expect(part.label).toBe('Топь');
    expectValidScene(result.scene);
  });

  it('полоса целиком внутри даёт дырку-щель (два замкнутых L-контура)', () => {
    // Полоса x 7.5..8.5, y 7.5..8.5 внутри округлого квадрата.
    const result = windowFill(cubicSquare(), point(8, 7.5), point(8, 8.5), 1)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(2);
    expect(part.contours[0].closed).toBe(true);
    expect(part.contours[1].closed).toBe(true);
    for (const contour of part.contours) {
      expect(contour.segments.every((segment) => segment.type === 'L')).toBe(
        true,
      );
    }
    // Дырка — прямоугольник щели с квадратными торцами.
    const hole = part.contours[1];
    const holeXs = [hole.start.x, ...hole.segments.map((s) => s.x)];
    const holeYs = [hole.start.y, ...hole.segments.map((s) => s.y)];
    expect(Math.min(...holeXs)).toBeCloseTo(7.5, 6);
    expect(Math.max(...holeXs)).toBeCloseTo(8.5, 6);
    expect(Math.min(...holeYs)).toBeCloseTo(7.5, 6);
    expect(Math.max(...holeYs)).toBeCloseTo(8.5, 6);
    expect(part.label).toBe('Топь');
    expectValidScene(result.scene);
  });

  it('полоса поперёк всей заливки делит её на две части', () => {
    // Горизонтальная полоса y 7..9 насквозь: верхняя и нижняя части.
    const result = windowFill(cubicSquare(), point(0, 8), point(16, 8), 2)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      expect(typesOf(part).every((type) => type === 'L')).toBe(true);
      expect(part.width).toBe(0.4);
      expect(part.role).toBe(ROLE_HAZARD);
      // Две части — группа из двух участников не распадается.
      expect(part.groupId).toBe(GROUP);
    }
    // Верхняя часть выше нижней: подпись — ровно у одной (крупнейшей).
    const bounds = parts
      .map((part) => primitiveBounds(part))
      .sort((left, right) => left.y - right.y);
    expect(bounds[0].y).toBeLessThan(4.5);
    expect(bounds[0].y + bounds[0].h).toBeLessThanOrEqual(7.01);
    expect(bounds[1].y).toBeGreaterThanOrEqual(8.99);
    expect(bounds[1].y + bounds[1].h).toBeGreaterThan(11.5);
    expect(parts.filter((part) => part.label === 'Топь')).toHaveLength(1);
    expectValidScene(result.scene);
  });

  it('открытый контур path сохраняется при уплотнении заливки', () => {
    const openContour: ScenePathContour = {
      closed: false,
      start: point(14, 2),
      segments: [
        { type: 'L', x: 16, y: 2 },
        { type: 'L', x: 16, y: 4 },
      ],
    };
    const base = cubicSquare();
    const mixed: ScenePathPrimitive = {
      ...base,
      id: 'sp_0000000002',
      contours: [...base.contours, openContour],
    };
    const result = windowFill(mixed, point(8, 7.5), point(8, 8.5), 1)!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    // Два замкнутых контура (внешний + дырка) и открытая обводка.
    expect(part.contours).toHaveLength(3);
    const open = part.contours.find((contour) => !contour.closed)!;
    expect(open.start).toEqual(point(14, 2));
    expect(
      open.segments.map((segment) => ({
        type: segment.type,
        x: segment.x,
        y: segment.y,
      })),
    ).toEqual([
      { type: 'L', x: 16, y: 2 },
      { type: 'L', x: 16, y: 4 },
    ]);
    expectValidScene(result.scene);
  });

  it('полоса мимо C-заливки — no-op', () => {
    expect(
      windowFill(cubicSquare(), point(18, 0), point(18, 10), 2),
    ).toBeNull();
    expect(
      windowFill(cubicSquare(), point(0, 14), point(16, 14), 2),
    ).toBeNull();
  });
});

describe('window: path только из L — ядро, а не polygon', () => {
  it('полоса через квадрат-заливку path даёт path из L (не polygon)', () => {
    const square: ScenePathPrimitive = {
      id: 'sp_0000000003',
      kind: 'path',
      fillRule: 'evenodd',
      role: 'floor',
      opacity: 0.8,
      label: 'Площадка',
      contours: [rectContour(2, 2, 8, 8)],
    };
    const result = windowFill(square, point(0, 6), point(16, 6), 1)!;
    expect(result).not.toBeNull();
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      expect(typesOf(part).every((type) => type === 'L')).toBe(true);
      expect(part.role).toBe('floor');
      expect(part.opacity).toBe(0.8);
    }
    const bounds = parts
      .map((part) => primitiveBounds(part))
      .sort((left, right) => left.y - right.y);
    expect(bounds[0]).toMatchObject({ x: 2, y: 2, w: 8, h: 3.5 });
    expect(bounds[1]).toMatchObject({ x: 2, y: 6.5, w: 8, h: 3.5 });
    expect(parts.filter((part) => part.label === 'Площадка')).toHaveLength(1);
    expectValidScene(result.scene);
  });
});
