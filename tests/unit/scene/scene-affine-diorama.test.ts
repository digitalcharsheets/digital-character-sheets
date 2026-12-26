import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  DIORAMA_CELL_PX,
  dioramaObjects,
  dioramaPrimitiveContours,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  SCENE_PALETTE,
  type ScenePoint,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  dioramaMarkup,
  layerMarkup,
  modelFor,
  primitiveBlock,
  wallObjectsOf,
} from '@tests/support/curve-render-shapes';
import {
  AFFINE_WALL_RECT,
  affineDioramaMarkup,
  attrValue,
  denseAffineScene,
  dioramaRectShape,
  dioramaTopFace,
  expectPointsClose,
  imagePoint,
  imagePoints,
  invertAffine,
  multiplyMatrices,
  rotateMatrix,
  scaleMatrix,
  screenToWorld,
  squareContour,
  translateMatrix,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: AFFINE DIORAMA WORLD ───────────────────────────────────────
 * Диорама для фигур с матрицей: мировые контуры/сэмплы (`toWorldContours`),
 * экструзия стен по мировым рёбрам с `WALL_HEIGHT` и толщиной,
 * плотная сцена (240 фигур с матрицами) — замер. Подписи/viewBox и перекрытия/аура —
 * в `scene-affine-diorama-labels`/`scene-affine-diorama-occlusion`.
 */

const T = DIORAMA_CELL_PX;

describe('диорама: мировые контуры и сэмплы', () => {
  it('rect с матрицей: 4 мировых угла в изометрии, identity — прежние', () => {
    const matrix = rotateMatrix(90, { x: 7, y: 5.5 });
    const rotated = dioramaRectShape({}, matrix);
    const contours = dioramaPrimitiveContours(rotated);
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(true);
    const world = imagePoints(matrix, [
      { x: 4, y: 4 },
      { x: 10, y: 4 },
      { x: 10, y: 7 },
      { x: 4, y: 7 },
    ]);
    expectPointsClose(
      contours[0].points,
      world.map((point) => isoProject(point.x, point.y)),
    );
    expect(dioramaPrimitivePoints(rotated)).toEqual(contours[0].points);
    // Без матрицы — локальный обход (4 угла, isoProject).
    const plain = dioramaPrimitiveContours(dioramaRectShape());
    expect(plain[0].points[0]).toEqual(isoProject(4, 4));
    expect(plain[0].points).toHaveLength(4);
  });

  it('polygon с дыркой: мировые кольца (outer + hole), evenodd в разметке', () => {
    const matrix = rotateMatrix(30, { x: 6, y: 5 });
    const outer = [
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 8 },
      { x: 2, y: 8 },
    ];
    const hole = [
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      { x: 6, y: 6 },
      { x: 4, y: 6 },
    ];
    const primitive: ScenePrimitive = {
      id: 'sp_P',
      kind: 'polygon',
      role: 'floor',
      opacity: 1,
      points: outer,
      holes: [hole],
      matrix,
    };
    const contours = dioramaPrimitiveContours(primitive);
    expect(contours).toHaveLength(2);
    expect(contours.every((contour) => contour.closed)).toBe(true);
    expectPointsClose(
      contours[0].points,
      imagePoints(matrix, outer).map((p) => isoProject(p.x, p.y)),
    );
    expectPointsClose(
      contours[1].points,
      imagePoints(matrix, hole).map((p) => isoProject(p.x, p.y)),
    );
    expect(dioramaPrimitivePoints(primitive)).toEqual(
      contours.flatMap((contour) => contour.points),
    );
    const block = primitiveBlock(
      layerMarkup(dioramaMarkup([primitive]), 'floor'),
      'sp_P',
    );
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(block).not.toContain('<polygon');
    const d = attrValue(block, 'd') ?? '';
    expect(d.match(/M /gu)).toHaveLength(2);
    expect(d.match(/Z/gu)).toHaveLength(2);
  });

  it('ellipse с матрицей: сэмплы лежат на образе эллипса', () => {
    const matrix = multiplyMatrices(
      rotateMatrix(30, { x: 6, y: 6 }),
      scaleMatrix(2, 0.5, { x: 6, y: 6 }),
    );
    const primitive: ScenePrimitive = {
      id: 'sp_E',
      kind: 'ellipse',
      role: 'floor',
      opacity: 1,
      cx: 6,
      cy: 6,
      rx: 3,
      ry: 1,
      matrix,
    };
    const contour = dioramaPrimitiveContours(primitive)[0];
    expect(contour.closed).toBe(true);
    expect(contour.points.length).toBeGreaterThan(16);
    const inverse = invertAffine(matrix);
    for (const sample of contour.points) {
      const world = screenToWorld(sample);
      // world = M·local → local = M⁻¹·world.
      const local = {
        x: inverse[0] * world.x + inverse[2] * world.y + inverse[4],
        y: inverse[1] * world.x + inverse[3] * world.y + inverse[5],
      };
      const onEllipse = ((local.x - 6) / 3) ** 2 + ((local.y - 6) / 1) ** 2;
      expect(onEllipse).toBeCloseTo(1, 6);
    }
    // Начало мирового контура — образ локальной точки (9;6) дуги 0°.
    const start = imagePoint(matrix, { x: 9, y: 6 });
    expect(contour.points[0].x).toBeCloseTo(isoProject(start.x, start.y).x, 5);
    expect(contour.points[0].y).toBeCloseTo(isoProject(start.x, start.y).y, 5);
  });

  it('arc/path с матрицей: сэмплы по мировым контурам, отражение меняет начало', () => {
    const matrix = scaleMatrix(1, -1, { x: 8, y: 8 });
    const arc: ScenePrimitive = {
      id: 'sp_A',
      kind: 'arc',
      role: 'wall',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 2,
      start: 0,
      end: 180,
      closed: false,
      matrix,
    };
    const open = dioramaPrimitiveContours(arc);
    expect(open).toHaveLength(1);
    expect(open[0].closed).toBe(false);
    // LOD-уплотнение мировой дуги (0.35 px): 23 звена, 24 сэмпла.
    expect(open[0].points).toHaveLength(24);
    // Отражение: контур начинается в образе локального конца (5;8).
    const startImage = imagePoint(matrix, { x: 5, y: 8 });
    expect(open[0].points[0].x).toBeCloseTo(
      isoProject(startImage.x, startImage.y).x,
      6,
    );
    const pathMatrix = rotateMatrix(90, { x: 4, y: 4 });
    const path: ScenePrimitive = {
      id: 'sp_P',
      kind: 'path',
      role: 'floor',
      fillRule: 'evenodd',
      opacity: 1,
      contours: [squareContour(2, 2, 4)],
      matrix: pathMatrix,
    };
    const closed = dioramaPrimitiveContours(path);
    expect(closed[0].closed).toBe(true);
    const image = imagePoints(pathMatrix, [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 6, y: 6 },
      { x: 2, y: 6 },
    ]);
    expectPointsClose(
      closed[0].points,
      image.map((point) => isoProject(point.x, point.y)),
    );
  });
});

describe('диорама: экструзия мировых стен', () => {
  it('повёрнутая wall-rect: рёбра и верх по мировым углам, высота 1 клетка', () => {
    const matrix = rotateMatrix(90, { x: 6, y: 5.5 });
    const wall = { ...AFFINE_WALL_RECT, matrix };
    const walls = wallObjectsOf(modelFor([wall]));
    expect(
      walls
        .filter((item) => item.id.startsWith('sp_wall:s'))
        .map((w) => w.id)
        .sort(),
    ).toEqual(['sp_wall:s0', 'sp_wall:s1', 'sp_wall:s2', 'sp_wall:s3']);
    // Мировые углы стены после поворота: (6.5;3.5), (6.5;7.5), (5.5;7.5),
    // (5.5;3.5); толщина 0.24 (половина 0.12) не масштабируется.
    const top = (points: [number, number][]) =>
      points.map(([x, y]) => isoProject(x, y, 1));
    const expectedTops: Record<string, ScenePoint[]> = {
      'sp_wall:s0': top([
        [6.62, 3.5],
        [6.62, 7.5],
        [6.38, 7.5],
        [6.38, 3.5],
      ]),
      'sp_wall:s1': top([
        [6.5, 7.62],
        [5.5, 7.62],
        [5.5, 7.38],
        [6.5, 7.38],
      ]),
      'sp_wall:s2': top([
        [5.38, 7.5],
        [5.38, 3.5],
        [5.62, 3.5],
        [5.62, 7.5],
      ]),
      'sp_wall:s3': top([
        [5.5, 3.38],
        [6.5, 3.38],
        [6.5, 3.62],
        [5.5, 3.62],
      ]),
    };
    for (const [id, expected] of Object.entries(expectedTops)) {
      const wallObject = walls.find((w) => w.id === id);
      expectPointsClose(dioramaTopFace(wallObject), expected);
      // Верх поднят ровно на клетку: боковины сохраняют экранный x.
      for (const face of wallObject?.faces ?? []) {
        if (face.kind === 'top') continue;
        expect(face.points[2].y).toBeCloseTo(face.points[1].y - T, 6);
        expect(face.points[2].x).toBeCloseTo(face.points[1].x, 6);
      }
    }
  });

  it('толщина не масштабируется: wall-polyline width 0.5 под scale 2', () => {
    const matrix = scaleMatrix(2, 2, { x: 4, y: 2 });
    const wall: ScenePrimitive = {
      id: 'sp_WL',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      width: 0.5,
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
      ],
      matrix,
    };
    const walls = wallObjectsOf(modelFor([wall]));
    const edge = walls.find((item) => item.id === 'sp_WL:s0');
    expect(edge).toBeDefined();
    // Образ ребра: (0;2) → (8;2); половина толщины — 0.25, а не 0.5.
    // Верхние углы: (0;1.75), (8;1.75), (8;2.25), (0;2.25) на z=1.
    expectPointsClose(
      dioramaTopFace(edge),
      [
        [0, 1.75],
        [8, 1.75],
        [8, 2.25],
        [0, 2.25],
      ].map(([x, y]) => isoProject(x, y, 1)),
    );
  });

  it('wall-polygon с дыркой: префиксы s / h0s, кубы мировых вершин', () => {
    const matrix = rotateMatrix(15, { x: 7, y: 6 });
    const wall: ScenePrimitive = {
      id: 'sp_WP',
      kind: 'polygon',
      role: 'wall',
      opacity: 1,
      wallMode: 'line',
      points: [
        { x: 4, y: 4 },
        { x: 10, y: 4 },
        { x: 10, y: 8 },
        { x: 4, y: 8 },
      ],
      holes: [
        [
          { x: 6, y: 5 },
          { x: 8, y: 5 },
          { x: 8, y: 7 },
          { x: 6, y: 7 },
        ],
      ],
      matrix,
    };
    const walls = wallObjectsOf(modelFor([wall]));
    const own = walls.filter((item) => item.id.startsWith('sp_WP:'));
    expect(own).toHaveLength(8);
    for (let index = 0; index < 4; index += 1) {
      expect(own.some((item) => item.id === `sp_WP:s${index}`)).toBe(true);
      expect(own.some((item) => item.id === `sp_WP:h0s${index}`)).toBe(true);
    }
    expect(own.some((item) => item.id === 'sp_WP:c1s0')).toBe(false);
  });

  it('разметка: matrix-фигуры на полу — мировые points/path, wall — объекты', () => {
    const floor = dioramaRectShape(
      { label: 'Hall' },
      rotateMatrix(90, { x: 7, y: 5.5 }),
    );
    const wall = { ...AFFINE_WALL_RECT, matrix: translateMatrix(0.5, 0) };
    const markup = affineDioramaMarkup([floor, wall]);
    expect(layerMarkup(markup, 'floor')).toContain(
      'data-primitive-id="sp_R90" data-primitive-kind="rect"',
    );
    expect(layerMarkup(markup, 'floor')).toContain('<polygon points="');
    expect(markup).not.toContain('<rect ');
    expect(markup).toContain('data-wall-id="sp_wall:s0"');
    expect(markup).not.toContain('data-primitive-id="sp_wall"');
  });
});

describe('плотная сцена с матрицами: замер рендера', () => {
  it('240 фигур + 80 меток + 48 токенов: flat/skew/диорама без NaN и в бюджете', () => {
    const dense = denseAffineScene(240);
    expect(dense.primitiveCount).toBe(320);
    expect(dense.tokenCount).toBe(48);
    const render = (view: 'flat' | 'skew' | 'diorama') => {
      const element =
        view === 'diorama'
          ? createElement(DioramaSvg, { scene: dense.model })
          : createElement(SceneSvg, { scene: dense.model, view });
      const started = performance.now();
      const markup = renderToStaticMarkup(element);
      return { markup, ms: performance.now() - started };
    };
    // Прогрев JIT на той же модели, затем замер (в отчёт идут числа замера).
    render('flat');
    const flat = render('flat');
    const skew = render('skew');
    const diorama = render('diorama');
    const viewBoxStart = performance.now();
    const viewBox = dioramaViewBox(dense.model);
    const viewBoxMs = performance.now() - viewBoxStart;
    const objects = dioramaObjects(dense.model);
    console.log(
      `[affine-dense] primitives=${dense.primitiveCount} tokens=${dense.tokenCount} ` +
        `flat=${flat.ms.toFixed(1)}ms skew=${skew.ms.toFixed(1)}ms diorama=${diorama.ms.toFixed(1)}ms ` +
        `viewBox=${viewBoxMs.toFixed(1)}ms objects=${objects.length} ` +
        `sizes=${flat.markup.length}/${skew.markup.length}/${diorama.markup.length}`,
    );
    for (const markup of [flat.markup, skew.markup, diorama.markup]) {
      expect(markup).not.toContain('NaN');
      expect(markup.length).toBeGreaterThan(100_000);
    }
    // Мировые пути: у matrix-фигур нет локальных rect/ellipse-элементов.
    expect(flat.markup).toContain('data-primitive-kind="rect"');
    expect(flat.markup).not.toContain('<rect x="');
    expect(flat.markup).not.toContain('<ellipse ');
    expect(diorama.markup).toContain('data-wall-id="');
    expect(diorama.markup).toContain('data-testid="diorama-token"');
    expect(viewBox.split(' ').map(Number).every(Number.isFinite)).toBe(true);
    expect(objects.length).toBeGreaterThan(dense.tokenCount);
    // Щедрый потолок: на этой машине ~45/42/137 мс, запас на медленный CI.
    expect(flat.ms).toBeLessThan(5000);
    expect(skew.ms).toBeLessThan(5000);
    expect(diorama.ms).toBeLessThan(8000);
  });
});
