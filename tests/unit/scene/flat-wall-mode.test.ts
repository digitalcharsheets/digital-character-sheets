import { describe, expect, it } from 'vitest';

import { SCENE_PALETTE, type SceneShapePrimitive } from '@/lib/scene';

import {
  flatMarkup,
  primitiveBlock,
  texturedFlatMarkup,
  texturedSurfaces,
} from '@tests/support/curve-render-shapes';

const AREA_RECT: SceneShapePrimitive = {
  id: 'sp_AREA000001',
  kind: 'rect',
  role: 'wall',
  opacity: 0.8,
  wallMode: 'area',
  x: 1,
  y: 1,
  w: 6,
  h: 0.5,
  width: 1.5,
  dash: true,
  dashSpacing: 3,
};

const LINE_RECT: SceneShapePrimitive = {
  id: 'sp_LINE000001',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  wallMode: 'line',
  x: 1,
  y: 4,
  w: 6,
  h: 0.5,
  width: 1.5,
  dash: true,
  dashSpacing: 3,
};

const AREA_POLYGON: SceneShapePrimitive = {
  id: 'sp_AREA000002',
  kind: 'polygon',
  role: 'wall',
  opacity: 1,
  wallMode: 'area',
  points: [
    { x: 1, y: 7 },
    { x: 7, y: 7 },
    { x: 7, y: 12 },
    { x: 1, y: 12 },
  ],
  holes: [
    [
      { x: 3, y: 9 },
      { x: 5, y: 9 },
      { x: 5, y: 11 },
      { x: 3, y: 11 },
    ],
  ],
};

const LINE_POLYGON: SceneShapePrimitive = {
  id: 'sp_LINE000002',
  kind: 'polygon',
  role: 'wall',
  opacity: 1,
  wallMode: 'line',
  points: [
    { x: 10, y: 7 },
    { x: 16, y: 7 },
    { x: 16, y: 12 },
    { x: 10, y: 12 },
  ],
};

describe('flat: mode-aware заливка стен', () => {
  it('off: area — цвет стены и контур по дефолту 0.24, line — контур с width', () => {
    const markup = flatMarkup([AREA_RECT, LINE_RECT]);
    const area = primitiveBlock(markup, AREA_RECT.id);
    expect(area).toContain(`fill="${SCENE_PALETTE.wall}"`);
    expect(area).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(area).toContain('stroke-width="9.6"');
    expect(area).toContain('stroke-dasharray="28.8 28.8"');
    expect(area).toContain('opacity="0.8"');

    const line = primitiveBlock(markup, LINE_RECT.id);
    expect(line).toContain('fill="none"');
    expect(line).toContain('stroke-width="60"');
    expect(line).toContain('stroke-dasharray="180 180"');
  });

  it('area poly с дыркой — evenodd-заливка; line poly — контур', () => {
    const markup = flatMarkup([AREA_POLYGON, LINE_POLYGON]);
    const area = primitiveBlock(markup, AREA_POLYGON.id);
    expect(area).toContain(`fill="${SCENE_PALETTE.wall}"`);
    expect(area).toContain('fill-rule="evenodd"');
    expect(area).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    const line = primitiveBlock(markup, LINE_POLYGON.id);
    expect(line).toContain('fill="none"');
  });

  it('texture soft: area получает wall-паттерн, line — нет', () => {
    const markup = texturedFlatMarkup(
      [AREA_RECT, LINE_RECT, AREA_POLYGON, LINE_POLYGON],
      'soft',
    );
    const area = primitiveBlock(markup, AREA_RECT.id);
    expect(texturedSurfaces(area)).toEqual(['wall']);
    expect(area).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    const line = primitiveBlock(markup, LINE_RECT.id);
    expect(line).toContain('fill="none"');
    expect(texturedSurfaces(line)).toEqual([]);
    expect(primitiveBlock(markup, AREA_POLYGON.id)).toContain(
      'fill-rule="evenodd"',
    );
    expect(texturedSurfaces(primitiveBlock(markup, AREA_POLYGON.id))).toEqual([
      'wall',
    ]);
    expect(texturedSurfaces(primitiveBlock(markup, LINE_POLYGON.id))).toEqual(
      [],
    );
  });

  it('matrix и skew: area-заливка следует мировой геометрии', () => {
    const matrixed: SceneShapePrimitive = {
      ...AREA_RECT,
      matrix: [1, 0, 0, 1, 0.5, 0],
    };
    const matrixMarkup = texturedFlatMarkup([matrixed], 'strong');
    const matrixBlock = primitiveBlock(matrixMarkup, AREA_RECT.id);
    expect(texturedSurfaces(matrixBlock)).toEqual(['wall']);
    expect(matrixBlock).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    expect(matrixBlock).toContain('stroke-width="9.6"');

    const skew = primitiveBlock(
      texturedFlatMarkup([AREA_RECT], 'off', { view: 'skew' }),
      AREA_RECT.id,
    );
    expect(skew).toContain(`fill="${SCENE_PALETTE.wall}"`);
  });
});
