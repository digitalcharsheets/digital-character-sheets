import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  DIORAMA_CELL_PX,
  dioramaObjects,
  dioramaViewBox,
  isoProject,
  toRenderModelFromRecord,
  type DioramaPoint,
  type DioramaWallObject,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: DIORAMA WALLS ──────────────────────────────────────────────
 * Все wall-фигуры — объёмные стены одной высоты, прочие роли плоские; `dash`
 * стены даёт пунктир видимых кромок. Здесь — контуры, торцы, толщина и слои.
 */

const CELL = DIORAMA_CELL_PX;
/** Половина толщины стены по умолчанию (0.24 клетки) — как у полилинии. */
const HALF_WALL = 0.12;

const point = (x: number, y: number): ScenePoint => ({ x, y });

/** Все стены касаются верхнего края: экструзия выходит выше плоской фигуры. */
const WALL_RECT: SceneShapePrimitive = {
  id: 'w_rect',
  kind: 'rect',
  role: 'wall',
  opacity: 0.8,
  x: 0,
  y: 0,
  w: 4,
  h: 3,
  dash: true,
  wallMode: 'line',
};

const WALL_POLYGON: SceneShapePrimitive = {
  id: 'w_polygon',
  kind: 'polygon',
  role: 'wall',
  opacity: 1,
  points: [point(0, 0), point(6, 0), point(6, 6), point(0, 6)],
  holes: [[point(2, 2), point(4, 2), point(4, 4), point(2, 4)]],
  dash: true,
  wallMode: 'line',
};

const WALL_ELLIPSE: SceneShapePrimitive = {
  id: 'w_ellipse',
  kind: 'ellipse',
  role: 'wall',
  opacity: 1,
  cx: 2,
  cy: 1,
  rx: 2,
  ry: 1,
  dash: true,
  wallMode: 'line',
};

const WALL_POLYLINE: SceneShapePrimitive = {
  id: 'w_polyline',
  kind: 'polyline',
  role: 'wall',
  width: 0.5,
  opacity: 1,
  points: [point(0, 0), point(4, 0)],
  dash: true,
};

const WALL_SHAPES: SceneShapePrimitive[] = [
  WALL_RECT,
  WALL_POLYGON,
  WALL_ELLIPSE,
  WALL_POLYLINE,
];
function model(primitives: ScenePrimitive[]): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene({ primitives }));
}
function render(primitives: ScenePrimitive[]): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: model(primitives) }),
  );
}
/** Слой разметки по `data-layer`: от его начала до следующего слоя. */
function layer(markup: string, name: string): string {
  const start = markup.indexOf(`data-layer="${name}"`);
  expect(start).toBeGreaterThan(-1);
  const end = markup.indexOf('data-layer="', start + 1);
  return markup.slice(start, end === -1 ? undefined : end);
}

function wallObjects(scene: SceneRenderModel): DioramaWallObject[] {
  return dioramaObjects(scene).filter(
    (object): object is DioramaWallObject => object.kind === 'wall',
  );
}

/** Ожидаемый верх призмы ребра `a→b` на z=1 с половиной толщины `halfWidth`. */
function boxTop(
  a: ScenePoint,
  b: ScenePoint,
  halfWidth = HALF_WALL,
): DioramaPoint[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const vx = -uy;
  const vy = ux;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const halfLength = length / 2;
  return [
    point(
      cx - ux * halfLength - vx * halfWidth,
      cy - uy * halfLength - vy * halfWidth,
    ),
    point(
      cx + ux * halfLength - vx * halfWidth,
      cy + uy * halfLength - vy * halfWidth,
    ),
    point(
      cx + ux * halfLength + vx * halfWidth,
      cy + uy * halfLength + vy * halfWidth,
    ),
    point(
      cx - ux * halfLength + vx * halfWidth,
      cy - uy * halfLength + vy * halfWidth,
    ),
  ].map((corner) => isoProject(corner.x, corner.y, 1));
}

function expectTop(wall: DioramaWallObject, expected: DioramaPoint[]): void {
  const points = wall.faces.find((face) => face.kind === 'top')?.points ?? [];
  expect(points).toHaveLength(expected.length);
  expected.forEach((expectedPoint, index) => {
    expect(points[index].x).toBeCloseTo(expectedPoint.x, 6);
    expect(points[index].y).toBeCloseTo(expectedPoint.y, 6);
  });
}

/** Призма ребра: есть верх и видимые боковины, подъём ровно на клетку. */
function expectExtrudedBox(wall: DioramaWallObject): void {
  expect(wall.faces.filter((face) => face.kind === 'top')).toHaveLength(1);
  expect(wall.faces.length).toBeGreaterThanOrEqual(2);
  for (const face of wall.faces) {
    expect(face.points).toHaveLength(4);
    for (const facePoint of face.points) {
      expect(Number.isFinite(facePoint.x)).toBe(true);
      expect(Number.isFinite(facePoint.y)).toBe(true);
    }
  }
  for (const face of wall.faces) {
    if (face.kind === 'top') continue;
    const [baseA, baseB, liftedB, liftedA] = face.points;
    expect(liftedB.x).toBeCloseTo(baseB.x, 6);
    expect(liftedB.y).toBeCloseTo(baseB.y - CELL, 6);
    expect(liftedA.x).toBeCloseTo(baseA.x, 6);
    expect(liftedA.y).toBeCloseTo(baseA.y - CELL, 6);
  }
}

describe('объёмные стены диорамы', () => {
  it('wall-rect: четыре стороны по контуру, кубы в углах и painter order', () => {
    const wall = wallObjects(model([WALL_RECT]));
    expect(wall).toHaveLength(8); // 4 стороны + 4 угловых куба
    expect(wall.map((object) => object.id)).toEqual([
      'cube:0:0',
      'w_rect:s3',
      'w_rect:s0',
      'cube:0:3000',
      'cube:4000:0',
      'w_rect:s2',
      'w_rect:s1',
      'cube:4000:3000',
    ]);
    for (const object of wall) {
      expectExtrudedBox(object);
      expect(object.opacity).toBe(0.8);
    }
    const first = wall.find((object) => object.id === 'w_rect:s0')!;
    expect(first.depth).toBe(2);
    expect(first.faces.map((face) => face.kind)).toEqual([
      'side-x',
      'side-y',
      'top',
    ]);
    expectTop(first, boxTop(point(0, 0), point(4, 0)));
    expectTop(
      wall.find((object) => object.id === 'w_rect:s3')!,
      boxTop(point(0, 3), point(0, 0)),
    );
    const cube = wall.find((object) => object.id === 'cube:0:0')!;
    expect(cube.depth).toBe(0);
    expect(cube.faces.map((face) => face.kind).sort()).toEqual([
      'side-x',
      'side-y',
      'top',
    ]);
  });

  it('wall-polygon: внешний контур и дырки замкнуты, дырка тоже объёмная', () => {
    const wall = wallObjects(model([WALL_POLYGON]));
    expect(wall).toHaveLength(16); // 8 рёбер (4 внешних + 4 дырки) + 8 кубов
    expect(wall.map((object) => object.id)).toEqual(
      expect.arrayContaining([
        'w_polygon:s0',
        'w_polygon:s1',
        'w_polygon:s2',
        'w_polygon:s3',
        'w_polygon:h0s0',
        'w_polygon:h0s1',
        'w_polygon:h0s2',
        'w_polygon:h0s3',
        'cube:0:0',
        'cube:6000:0',
        'cube:6000:6000',
        'cube:0:6000',
        'cube:2000:2000',
        'cube:4000:2000',
        'cube:4000:4000',
        'cube:2000:4000',
      ]),
    );
    for (const object of wall) expectExtrudedBox(object);
    expectTop(
      wall.find((object) => object.id === 'w_polygon:s3')!,
      boxTop(point(0, 6), point(0, 0)),
    );
    expectTop(
      wall.find((object) => object.id === 'w_polygon:h0s0')!,
      boxTop(point(2, 2), point(4, 2)),
    );
  });

  it('wall-ellipse: замкнутый контур из сегментов и miter-стыки', () => {
    const wall = wallObjects(model([WALL_ELLIPSE]));
    const segments = wall.filter((object) =>
      object.id.startsWith('w_ellipse:s'),
    );
    const joins = wall.filter((object) => object.id.startsWith('join:'));
    expect(segments.length).toBeGreaterThanOrEqual(32);
    // Гладкие вершины эллипса — miter-клинья, осевых кубов нет.
    expect(joins).toHaveLength(segments.length);
    expect(wall.some((object) => object.id.startsWith('cube:'))).toBe(false);
    expect(wall).toHaveLength(segments.length * 2);
    for (const object of wall) expectExtrudedBox(object);
    // Контур идёт от (cx+rx; cy) в сторону +y в мировых осях.
    const step = (Math.PI * 2) / segments.length;
    const start = point(4, 1);
    const next = point(2 + 2 * Math.cos(step), 1 + Math.sin(step));
    expectTop(
      segments.find((object) => object.id === 'w_ellipse:s0')!,
      boxTop(start, next),
    );
    const lastAngle = step * (segments.length - 1);
    expectTop(
      segments.find(
        (object) => object.id === `w_ellipse:s${segments.length - 1}`,
      )!,
      boxTop(
        point(2 + 2 * Math.cos(lastAngle), 1 + Math.sin(lastAngle)),
        start,
      ),
    );
    for (const key of ['4000:1000', '0:1000', '2000:2000', '2000:0']) {
      expect(joins.some((object) => object.id === `join:${key}`)).toBe(true);
    }
  });

  it('wall-polyline: открытая ломаная с width, торцы только на концах', () => {
    const wall = wallObjects(model([WALL_POLYLINE]));
    expect(wall.map((object) => object.id).sort()).toEqual([
      'cube:0:0',
      'cube:4000:0',
      'w_polyline:s0',
    ]);
    for (const object of wall) expectExtrudedBox(object);
    expectTop(
      wall.find((object) => object.id === 'w_polyline:s0')!,
      boxTop(point(0, 0), point(4, 0), 0.25),
    );
    expect(wall.some((object) => object.id === 'w_polyline:s1')).toBe(false);
  });

  it('стены всех форм — в objects, а не на полу; dash стены — пунктир кромок', () => {
    const markup = render(WALL_SHAPES);
    const floor = layer(markup, 'floor');
    const objects = layer(markup, 'objects');
    expect(floor).not.toContain('data-primitive-id=');
    expect(markup).not.toContain('data-primitive-id=');
    // Wall-формы не плоские: их пунктир — рёбра видимых граней, не обводка пола.
    expect(floor).not.toContain('stroke-dasharray');
    expect(objects).toContain('data-wall-dash="true"');
    expect(objects).toContain('stroke-dasharray="19.2 19.2"');
    expect(objects).toContain('stroke-dasharray="40 40"');
    for (const wall of WALL_SHAPES) {
      expect(objects).toContain(`data-wall-id="${wall.id}:s0"`);
    }
    expect(objects).toContain('data-object-kind="wall"');
    expect(objects).toContain('opacity="0.8"');
    for (const face of ['top', 'side-x', 'side-y']) {
      expect(objects).toContain(`data-wall-face="${face}"`);
    }
    expect(markup).not.toContain('NaN');
  });

  it('door/water/hazard/decor остаются плоскими в любой форме', () => {
    const flat: SceneShapePrimitive[] = [
      {
        id: 'sp_door',
        kind: 'rect',
        role: 'door',
        opacity: 1,
        x: 2,
        y: 2,
        w: 3,
        h: 1,
      },
      {
        id: 'sp_water',
        kind: 'ellipse',
        role: 'water',
        opacity: 0.8,
        cx: 8,
        cy: 4,
        rx: 2,
        ry: 1,
      },
      {
        id: 'sp_hazard',
        kind: 'rect',
        role: 'hazard',
        opacity: 0.9,
        x: 12,
        y: 2,
        w: 2,
        h: 2,
      },
      {
        id: 'sp_decor',
        kind: 'polygon',
        role: 'decor',
        opacity: 1,
        points: [point(16, 2), point(20, 2), point(18, 5)],
      },
    ];
    const markup = render(flat);
    const floor = layer(markup, 'floor');
    const objects = layer(markup, 'objects');
    for (const primitive of flat) {
      expect(floor).toContain(`data-primitive-id="${primitive.id}"`);
      expect(objects).not.toContain(`data-primitive-id="${primitive.id}"`);
    }
    expect(markup).not.toContain('data-testid="diorama-wall"');
    expect(wallObjects(model(flat))).toHaveLength(0);
    // Пунктир по роли остаётся у двери и опасности; вода и декор — без него.
    expect(floor.match(/stroke-dasharray=/g) ?? []).toHaveLength(2);
    expect(markup).not.toContain('NaN');
  });

  it('viewBox охватывает экструзию стен всех форм и поднимается над плоской фигурой', () => {
    for (const shape of WALL_SHAPES) {
      const scene = model([shape]);
      const [vx, vy, vw, vh] = dioramaViewBox(scene).split(' ').map(Number);
      const wall = wallObjects(scene);
      expect(wall.length).toBeGreaterThan(0);
      for (const object of wall) {
        for (const face of object.faces) {
          for (const facePoint of face.points) {
            expect(facePoint.x).toBeGreaterThanOrEqual(vx);
            expect(facePoint.x).toBeLessThanOrEqual(vx + vw);
            expect(facePoint.y).toBeGreaterThanOrEqual(vy);
            expect(facePoint.y).toBeLessThanOrEqual(vy + vh);
          }
        }
      }
      const flat = dioramaViewBox(model([{ ...shape, role: 'decor' }]))
        .split(' ')
        .map(Number);
      // Верх стены на z=1 выходит выше плоской фигуры, поэтому кадр выше.
      expect(vy).toBeLessThan(flat[1]);
      expect(vh).toBeGreaterThan(flat[3]);
    }
  });
});
