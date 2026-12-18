import { describe, expect, it } from 'vitest';

import {
  contoursToSvgD,
  SCENE_PALETTE,
  toWorldContours,
  type ScenePrimitive,
} from '@/lib/scene';

import { flatMarkup } from '@tests/support/curve-render-shapes';
import {
  AFFINE_CELL,
  AFFINE_IDENTITY,
  AFFINE_PIVOT,
  arcPathShape,
  arcShape,
  attrValue,
  blockOf,
  cubicD,
  cubicPathShape,
  dOf,
  ellipseShape,
  imagePoint,
  imagePoints,
  lineD,
  polygonShape,
  polylineShape,
  rectShape,
  ringD,
  rotateMatrix,
  scaleMatrix,
  skewXMatrix,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: FLAT/SKEW AFFINE RENDER ────────────────────────────────────
 * Плоская карта и скос для фигур с `matrix`: world-путь из `toWorldContours`
 * (`L`/`C`/`A` остаются собой, дуги под skew — всё ещё `A`), evenodd-дырки,
 * подписи/зоны — в отдельных файлах (`scene-affine-render-labels`,
 * `scene-affine-render-styles`). Без матрицы разметка прежняя: identity-
 * элементы (`rect`/`ellipse`/`polygon`/`polyline`) и прежние координаты.
 */

const CELL = AFFINE_CELL;
const LOCAL_RECT = [
  { x: 4, y: 4 },
  { x: 10, y: 4 },
  { x: 10, y: 7 },
  { x: 4, y: 7 },
];

describe('SceneSvg: identity-ветка не меняется', () => {
  it('явная identity даёт ту же разметку, что отсутствие matrix, в flat и skew', () => {
    const shapes: ScenePrimitive[] = [
      rectShape(),
      ellipseShape(),
      polygonShape(),
      polylineShape(),
      arcShape(),
      cubicPathShape(),
    ];
    const explicit = shapes.map((primitive) => ({
      ...primitive,
      matrix: AFFINE_IDENTITY,
    }));
    for (const view of ['flat', 'skew'] as const) {
      expect(flatMarkup(explicit, view)).toBe(flatMarkup(shapes, view));
    }
  });

  it('без matrix рисуются прежние элементы rect/ellipse/polygon/polyline', () => {
    const plainPolygon = polygonShape(undefined, {
      id: 'sp_P0',
      holes: undefined,
    });
    const markup = flatMarkup([
      rectShape(),
      ellipseShape(),
      plainPolygon,
      polygonShape(),
      polylineShape(),
    ]);
    expect(markup).toContain('<rect x="160" y="160" width="240" height="120"');
    expect(markup).toContain('<ellipse cx="240" cy="240" rx="120" ry="40"');
    expect(blockOf(plainPolygon, markup)).toContain('<polygon points="');
    expect(blockOf(polygonShape(), markup)).toContain('fill-rule="evenodd"');
    expect(blockOf(polylineShape(), markup)).toContain('<polyline points="');
  });
});

describe('SceneSvg: rect/polygon/polyline по мировым контурам', () => {
  it('rect с поворотом 90° вокруг центра — точный world-путь из примера v8', () => {
    // Матрица из §5.1: поворот 6×3 вокруг (7;5.5) на 90°.
    const block = blockOf(rectShape([0, 1, -1, 0, 12.5, -1.5]));
    expect(block).not.toContain('<rect');
    expect(dOf(block)).toBe(
      'M 340 100 L 340 340 L 220 340 L 220 100 L 340 100 Z',
    );
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(block).not.toContain('stroke="');
  });

  it('поворот 30°/180° и skew — L-путь по образам углов, без C/A', () => {
    for (const matrix of [
      rotateMatrix(30, AFFINE_PIVOT),
      rotateMatrix(180, AFFINE_PIVOT),
      skewXMatrix(30, AFFINE_PIVOT),
    ]) {
      const block = blockOf(rectShape(matrix));
      expect(dOf(block)).toBe(ringD(imagePoints(matrix, LOCAL_RECT)));
      expect(dOf(block)).not.toContain(' C ');
      expect(dOf(block)).not.toContain(' A ');
    }
  });

  it('отражение: образ углов совпадает с зеркальной матрицей', () => {
    for (const matrix of [
      scaleMatrix(-1, 1, AFFINE_PIVOT),
      scaleMatrix(1, -1, AFFINE_PIVOT),
    ]) {
      expect(dOf(blockOf(rectShape(matrix)))).toBe(
        ringD(imagePoints(matrix, LOCAL_RECT)),
      );
    }
  });

  it('polygon с дыркой: один evenodd-путь по мировым кольцам', () => {
    const matrix = rotateMatrix(90, { x: 4, y: 4 });
    const outer = [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 6, y: 6 },
      { x: 2, y: 6 },
    ];
    const hole = [
      { x: 3, y: 3 },
      { x: 5, y: 3 },
      { x: 5, y: 5 },
      { x: 3, y: 5 },
    ];
    const block = blockOf(polygonShape(matrix));
    expect(block).not.toContain('<polygon');
    expect(block.match(/<path /gu)).toHaveLength(1);
    expect(dOf(block)).toBe(
      `${ringD(imagePoints(matrix, outer))} ${ringD(imagePoints(matrix, hole))}`,
    );
    expect(block).toContain('fill-rule="evenodd"');
  });

  it('polyline: открытый мировой путь без Z, заливки нет', () => {
    const matrix = rotateMatrix(90, { x: 4, y: 4 });
    const points = [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 8, y: 6 },
    ];
    const block = blockOf(polylineShape(matrix));
    expect(block).not.toContain('<polyline');
    expect(dOf(block)).toBe(lineD(imagePoints(matrix, points)));
    expect(dOf(block)).not.toContain('Z');
    expect(block).toContain('fill="none"');
    expect(block).toContain(`stroke="${SCENE_PALETTE.water}"`);
  });

  it('world-путь совпадает с contoursToSvgD(toWorldContours) для всех видов', () => {
    const matrix = skewXMatrix(20, { x: 8, y: 8 });
    for (const primitive of [
      rectShape(matrix),
      ellipseShape(matrix),
      arcShape(matrix),
      arcPathShape(matrix),
      polygonShape(matrix),
      polylineShape(matrix),
      cubicPathShape(matrix),
    ]) {
      expect(dOf(blockOf(primitive))).toBe(
        contoursToSvgD(toWorldContours(primitive), CELL),
      );
    }
  });
});

describe('SceneSvg: strict arcs и path под матрицей', () => {
  it('ellipse: поворот 90° даёт A с rx/ry/rotation по SVD, без L/C', () => {
    const block = blockOf(ellipseShape(rotateMatrix(90, { x: 6, y: 6 })));
    expect(block).not.toContain('<ellipse');
    expect(dOf(block)).toBe(
      'M 240 360 A 120 40 90 0 1 240 120 A 120 40 90 0 1 240 360 Z',
    );
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.water}"`);
    expect(dOf(block)).not.toContain(' L ');
    expect(dOf(block)).not.toContain(' C ');
  });

  it('ellipse: неравномерный масштаб и skew меняют полуоси, дуга остаётся A', () => {
    const scaled = blockOf(ellipseShape(scaleMatrix(2, 0.5, { x: 6, y: 6 })));
    expect(dOf(scaled)).toBe(
      'M 480 240 A 240 20 0 0 1 0 240 A 240 20 0 0 1 480 240 Z',
    );
    // B = skewX(30°)·diag(3,1): σ ≈ 3.0615/0.98 клетки, φ ≈ 3.94°.
    const skewed = blockOf(ellipseShape(skewXMatrix(30, { x: 6, y: 6 })));
    const arcs = [
      ...dOf(skewed).matchAll(/A ([\d.]+) ([\d.]+) (-?[\d.]+) ([01]) ([01])/gu),
    ];
    expect(arcs).toHaveLength(2);
    for (const arc of arcs) {
      expect(Number(arc[1])).toBeCloseTo(122.46, 1);
      expect(Number(arc[2])).toBeCloseTo(39.2, 1);
      expect(Number(arc[3])).toBeCloseTo(3.94, 1);
    }
    expect(dOf(skewed)).not.toContain(' C ');
  });

  it('открытая дуга: A без L/Z, поворот 90° и отражение (sweep сохраняется)', () => {
    const rotated = blockOf(arcShape(rotateMatrix(90, { x: 8, y: 8 })));
    expect(dOf(rotated)).toBe('M 320 440 A 120 80 90 0 1 320 200');
    expect(rotated).toContain('fill="none"');
    expect(rotated).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(rotated).toContain('stroke-width="9.6"');
    // Отражение по Y: образ идёт от образа конца к образу начала, sweep=1.
    const reflected = blockOf(arcShape(scaleMatrix(1, -1, { x: 8, y: 8 })));
    expect(dOf(reflected)).toBe('M 200 320 A 120 80 0 0 1 440 320');
  });

  it('largeArc сохраняется: отражённая дуга 0…270° — большая, sweep=1', () => {
    const block = blockOf(
      arcShape(scaleMatrix(1, -1, { x: 8, y: 8 }), { end: 270 }),
    );
    expect(dOf(block)).toBe('M 320 400 A 120 80 0 1 1 440 320');
  });

  it('замкнутая дуга-пол: A + хорда L + Z и заливка ролью', () => {
    const block = blockOf(
      arcShape(rotateMatrix(90, { x: 8, y: 8 }), {
        closed: true,
        role: 'floor',
      }),
    );
    expect(dOf(block)).toBe('M 320 440 A 120 80 90 0 1 320 200 L 320 440 Z');
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(block).not.toContain('stroke="');
  });

  it('path с C: контрольные точки — образы матрицы, без A', () => {
    const matrix = rotateMatrix(90, { x: 5, y: 5 });
    const block = blockOf(cubicPathShape(matrix));
    const expected = cubicD(
      imagePoint(matrix, { x: 2, y: 6 }),
      imagePoint(matrix, { x: 3, y: 2 }),
      imagePoint(matrix, { x: 6, y: 2 }),
      imagePoint(matrix, { x: 8, y: 6 }),
    );
    expect(dOf(block)).toBe(expected);
    expect(block).toContain('fill="none"');
    expect(dOf(block)).not.toContain(' A ');
  });

  it('path с A: дуга остаётся A с rotation 90° и хордой', () => {
    const block = blockOf(arcPathShape(rotateMatrix(90, { x: 5, y: 8 })));
    expect(dOf(block)).toBe('M 200 200 A 120 120 90 0 1 200 440 L 200 200 Z');
    expect(block).toContain('fill-rule="evenodd"');
    expect(block).toContain(`fill="${SCENE_PALETTE.water}"`);
  });

  it('смешанный path: замкнутый слой с evenodd, открытый — stroke-only', () => {
    const matrix = rotateMatrix(90, { x: 5, y: 5 });
    const mixed: ScenePrimitive = {
      id: 'sp_M',
      kind: 'path',
      role: 'floor',
      fillRule: 'evenodd',
      opacity: 1,
      contours: [
        {
          closed: true,
          start: { x: 2, y: 2 },
          segments: [
            { type: 'L', x: 4, y: 2 },
            { type: 'L', x: 4, y: 4 },
            { type: 'L', x: 2, y: 4 },
          ],
        },
        {
          closed: false,
          start: { x: 5, y: 2 },
          segments: [
            { type: 'L', x: 7, y: 2 },
            { type: 'L', x: 7, y: 4 },
          ],
        },
      ],
      matrix,
    };
    const block = blockOf(mixed);
    expect(block.match(/<path /gu)).toHaveLength(2);
    const closedD = ringD(
      imagePoints(matrix, [
        { x: 2, y: 2 },
        { x: 4, y: 2 },
        { x: 4, y: 4 },
        { x: 2, y: 4 },
      ]),
    );
    const openD = lineD(
      imagePoints(matrix, [
        { x: 5, y: 2 },
        { x: 7, y: 2 },
        { x: 7, y: 4 },
      ]),
    );
    expect(block).toContain(
      `d="${closedD}" fill-rule="evenodd" fill="${SCENE_PALETTE.floor}"`,
    );
    expect(block).toContain(
      `d="${openD}" fill="none" stroke="${SCENE_PALETTE.floor}"`,
    );
  });
});

describe('SceneSvg: рамка выделения matrix-фигуры', () => {
  it('остаётся мировым AABB (pad 0.12 клетки), без новых жестов', () => {
    const markup = flatMarkup(
      [rectShape(rotateMatrix(90, { x: 7, y: 5.5 }), { id: 'sp_R90' })],
      'flat',
      ['sp_R90'],
    );
    const selection = /<rect data-testid="primitive-selection"[^>]*>/u.exec(
      markup,
    )?.[0];
    expect(selection).toBeDefined();
    const pad = CELL * 0.12;
    expect(Number(attrValue(selection ?? '', 'x'))).toBeCloseTo(
      5.5 * CELL - pad,
      4,
    );
    expect(Number(attrValue(selection ?? '', 'y'))).toBeCloseTo(
      2.5 * CELL - pad,
      4,
    );
    expect(Number(attrValue(selection ?? '', 'width'))).toBeCloseTo(
      3 * CELL + pad * 2,
      4,
    );
    expect(Number(attrValue(selection ?? '', 'height'))).toBeCloseTo(
      6 * CELL + pad * 2,
      4,
    );
  });
});
