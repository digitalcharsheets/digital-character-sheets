import { describe, expect, it } from 'vitest';

import {
  dioramaObjects,
  isoProject,
  type DioramaPoint,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  modelFor,
  point,
  polygonContour,
} from '@tests/support/curve-render-shapes';
import {
  STROKE_WIDTH_IDS as ID,
  STROKE_WIDTH_EXPECTED,
  STROKE_WIDTH_PRIMITIVES,
} from '@tests/support/scene-stroke-width';

/**
 * ─── LANDMARK: CURVED WALL JOINS (UI-11) ──────────────────────────────────
 * Толстые кривые стены (`width` 1.2) в диораме: осевой куб `width×width` в
 * вершине не попадал в стык и выступал по диагоналям — внешняя кромка
 * эллипса/дуги шла «пилой». Гладкие вершины кривых теперь получают
 * miter-клинья (`join:`), резкие углы (стык дуги с хордой) и прямые стены
 * (rect, polygon, polyline, path из `L`) сохраняют прежние кубы (`cube:`),
 * а призмы рёбер не изменились — толщина 0.24 осталась прежней.
 *
 * Метрика гладкости: для верхних граней в полосе эллипса считаем
 * нормированный радиус `q` относительно внешнего офсета `(rx+h, ry+h)`:
 * miter держит q ≤ 1.01, осевые кубы давали до 1.11.
 */

const CELL = 40;
const COS30 = Math.cos(Math.PI / 6);
const SMOOTH = STROKE_WIDTH_EXPECTED.curveSmooth;

function primitive(id: string): SceneShapePrimitive {
  const found = STROKE_WIDTH_PRIMITIVES.find((item) => item.id === id);
  if (!found || found.kind === 'label') throw new Error(`нет фигуры ${id}`);
  return found;
}

function wallsOf(primitives: ScenePrimitive[]): DioramaWallObject[] {
  return dioramaObjects(modelFor(primitives)).filter(
    (object): object is DioramaWallObject => object.kind === 'wall',
  );
}

/** Экранная точка верхней грани (z=1) → мировые клетки (обратная изометрия). */
function unprojectTop(pointOnTop: DioramaPoint): { x: number; y: number } {
  const u = pointOnTop.x / (COS30 * CELL);
  const v = (pointOnTop.y + CELL) / (CELL * 0.5);
  return { x: (u + v) / 2, y: (v - u) / 2 };
}

function topWorldPoints(
  wall: DioramaWallObject,
): Array<{ x: number; y: number }> {
  return wall.faces
    .filter((face) => face.kind === 'top')
    .flatMap((face) => face.points.map(unprojectTop));
}

/** Верхняя грань объекта (у призмы/куба/клина она одна). */
function topPoints(wall: DioramaWallObject): DioramaPoint[] {
  return wall.faces.find((face) => face.kind === 'top')?.points ?? [];
}

/** Есть ли у верхней грани вершина в мировой точке (допуск — округление сотых). */
function hasTopPoint(
  wall: DioramaWallObject,
  x: number,
  y: number,
  tolerance = 0.011,
): boolean {
  const expected = isoProject(x, y, 1);
  return topPoints(wall).some(
    (corner) =>
      Math.hypot(corner.x - expected.x, corner.y - expected.y) <= tolerance,
  );
}

function vertexOfJoin(wall: DioramaWallObject): { x: number; y: number } {
  const match = /^join:(-?\d+):(-?\d+)/u.exec(wall.id);
  if (!match) throw new Error(`не join: ${wall.id}`);
  return { x: Number(match[1]) / 1000, y: Number(match[2]) / 1000 };
}

function ellipseQ(
  world: { x: number; y: number },
  ellipse: { cx: number; cy: number; rx: number; ry: number },
  halfWidth: number,
): number {
  return Math.hypot(
    (world.x - ellipse.cx) / (ellipse.rx + halfWidth),
    (world.y - ellipse.cy) / (ellipse.ry + halfWidth),
  );
}

describe('толстый эллипс 1.2: miter-стыки вместо «пилы»', () => {
  const ellipse = SMOOTH.ellipse;
  const walls = wallsOf([primitive(ID.ellipseThick)]);
  const prisms = walls.filter((wall) =>
    wall.id.startsWith(`${ID.ellipseThick}:`),
  );
  const joins = walls.filter((wall) => wall.id.startsWith('join:'));
  const cubes = walls.filter((wall) => wall.id.startsWith('cube:'));

  it('все гладкие вершины — miter-клинья, осевых кубов нет', () => {
    expect(prisms).toHaveLength(40);
    expect(joins).toHaveLength(SMOOTH.ellipseJoins.thick);
    expect(cubes).toHaveLength(0);
  });

  it('внешняя кромка держится внешнего офсета: q ≤ 1.02 и доходит до него', () => {
    const qs = walls
      .flatMap(topWorldPoints)
      .map((world) => ellipseQ(world, ellipse, ellipse.halfWidth));
    const maxQ = Math.max(...qs);
    expect(
      maxQ,
      'q внешнего офсета (осевые кубы давали 1.11)',
    ).toBeLessThanOrEqual(SMOOTH.maxOffsetQ);
    expect(maxQ, 'контур доходит до внешнего офсета').toBeGreaterThanOrEqual(
      SMOOTH.minOffsetQ,
    );
    // Внутренняя сторона кольца тоже на месте (q < 0.8).
    expect(Math.min(...qs)).toBeLessThan(0.8);
  });

  it('miter-клин не выходит за предел 1/cos(30°) от вершины', () => {
    for (const join of joins) {
      const vertex = vertexOfJoin(join);
      const distances = topWorldPoints(join).map((world) =>
        Math.hypot(world.x - vertex.x, world.y - vertex.y),
      );
      for (const distance of distances) {
        expect(distance, `${join.id}: радиус клина`).toBeLessThanOrEqual(
          ellipse.halfWidth * 1.17,
        );
      }
      expect(
        Math.max(...distances),
        `${join.id}: внешняя точка на половине толщины`,
      ).toBeGreaterThanOrEqual(ellipse.halfWidth * 0.99);
    }
  });
});

describe('тонкая кривая 0.24: призмы прежние, стыки гладкие', () => {
  const ellipse = { ...SMOOTH.ellipse, cx: 20, halfWidth: 0.12 };
  const walls = wallsOf([primitive(ID.ellipseThin)]);
  const joins = walls.filter((wall) => wall.id.startsWith('join:'));
  const cubes = walls.filter((wall) => wall.id.startsWith('cube:'));

  it('толщина призмы 0.24 не изменилась: половина 0.12 от ребра', () => {
    const edge = walls.find((wall) => wall.id === `${ID.ellipseThin}:s0`);
    expect(edge, 'призма первого ребра').toBeDefined();
    const thin = primitive(ID.ellipseThin);
    if (thin.kind !== 'ellipse') throw new Error('эллипс');
    const steps = 40;
    const start = { x: thin.cx + thin.rx, y: thin.cy };
    const angle = (Math.PI * 2) / steps;
    const end = {
      x: thin.cx + thin.rx * Math.cos(angle),
      y: thin.cy + thin.ry * Math.sin(angle),
    };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    for (const world of topWorldPoints(edge!)) {
      const distance = Math.abs(
        (dx * (world.y - start.y) - dy * (world.x - start.x)) / length,
      );
      expect(distance, 'половина толщины 0.12').toBeCloseTo(0.12, 2);
    }
  });

  it('гладкие стыки — miter (`join:`), кубов нет; q ≤ 1.02', () => {
    expect(joins).toHaveLength(SMOOTH.ellipseJoins.thin);
    expect(cubes).toHaveLength(0);
    const qs = walls
      .flatMap(topWorldPoints)
      .map((world) => ellipseQ(world, ellipse, ellipse.halfWidth));
    expect(Math.max(...qs)).toBeLessThanOrEqual(SMOOTH.maxOffsetQ);
  });
});

describe('закрытая дуга 1.2: гладкие вершины miter, резкие углы — кубы', () => {
  const walls = wallsOf([primitive(ID.arcThick)]);
  const joins = walls.filter((wall) => wall.id.startsWith('join:'));
  const cubes = walls.filter((wall) => wall.id.startsWith('cube:'));
  const halfWidth = 0.6;

  it('20 гладких стыков и 2 куба на стыке дуги с хордой', () => {
    expect(joins).toHaveLength(SMOOTH.arcJoins.thick);
    expect(cubes).toHaveLength(SMOOTH.arcSharpCubes);
    // Концы дуги (16; 8.5) и (21; 8.5): угол 90°, поэтому осевые кубы прежние.
    const sharp = walls.filter(
      (wall) => wall.id === 'cube:16000:8500' || wall.id === 'cube:21000:8500',
    );
    expect(sharp).toHaveLength(SMOOTH.arcSharpCubes);
    expect(hasTopPoint(sharp[0], 16 - halfWidth, 8.5 - halfWidth)).toBe(true);
    expect(hasTopPoint(sharp[0], 16 + halfWidth, 8.5 + halfWidth)).toBe(true);
  });

  it('miter-клинья дуги не выходят за предел 1/cos(30°)', () => {
    for (const join of joins) {
      const vertex = vertexOfJoin(join);
      const distances = topWorldPoints(join).map((world) =>
        Math.hypot(world.x - vertex.x, world.y - vertex.y),
      );
      expect(Math.max(...distances), join.id).toBeLessThanOrEqual(
        halfWidth * 1.17,
      );
    }
  });
});

describe('прямые стены: прежние осевые кубы, miter не появляется', () => {
  const straight = [
    primitive(ID.rectThick),
    primitive(ID.polygonThick),
    {
      id: 'sp_straight_path',
      kind: 'path',
      role: 'wall',
      opacity: 1,
      width: 1.2,
      fillRule: 'evenodd',
      wallMode: 'line',
      contours: [
        polygonContour([
          point(10, 10),
          point(14, 10),
          point(14, 13),
          point(10, 13),
        ]),
      ],
    } satisfies SceneShapePrimitive,
  ];

  it('rect/polygon/path из L: кубы, ноль join-объектов', () => {
    const walls = wallsOf(straight);
    expect(walls.filter((wall) => wall.id.startsWith('join:'))).toHaveLength(0);
    expect(
      walls.filter((wall) => wall.id.startsWith('cube:')).length,
    ).toBeGreaterThanOrEqual(4 + 5 + 4);
  });

  it('rect 1.2: углы кубов на (±0.6; ±0.6) вокруг вершины', () => {
    const walls = wallsOf([primitive(ID.rectThick)]);
    const cube = walls.find((wall) => wall.id === 'cube:2000:2000');
    expect(cube, 'куб вершины (2; 2)').toBeDefined();
    expect(hasTopPoint(cube!, 2 - 0.6, 2 - 0.6)).toBe(true);
    expect(hasTopPoint(cube!, 2 + 0.6, 2 + 0.6)).toBe(true);
  });

  it('прямая polyline: два куба-торца', () => {
    const line: SceneShapePrimitive = {
      id: 'sp_straight_line',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      width: 0.24,
      points: [point(2, 8), point(6, 8)],
    };
    const walls = wallsOf([line]);
    expect(walls.filter((wall) => wall.id.startsWith('join:'))).toHaveLength(0);
    expect(walls.filter((wall) => wall.id.startsWith('cube:'))).toHaveLength(2);
  });
});
