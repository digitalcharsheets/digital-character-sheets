import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import {
  computeDioramaOcclusion,
  dioramaObjects,
  isoProject,
  toRenderModelFromRecord,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneShapePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

const AREA_RECT: SceneShapePrimitive = {
  id: 'sp_AREA000001',
  kind: 'rect',
  role: 'wall',
  wallMode: 'area',
  opacity: 0.9,
  x: 1,
  y: 1,
  w: 8,
  h: 0.5,
  width: 1.5,
  dash: true,
  dashSpacing: 2,
};

const AREA_POLYGON: SceneShapePrimitive = {
  id: 'sp_AREA000002',
  kind: 'polygon',
  role: 'wall',
  opacity: 1,
  wallMode: 'area',
  points: [
    { x: 1, y: 1 },
    { x: 7, y: 1 },
    { x: 7, y: 7 },
    { x: 1, y: 7 },
  ],
  holes: [
    [
      { x: 3, y: 3 },
      { x: 5, y: 3 },
      { x: 5, y: 5 },
      { x: 3, y: 5 },
    ],
  ],
};

const AREA_COLUMN: SceneShapePrimitive = {
  id: 'sp_AREA000003',
  kind: 'ellipse',
  role: 'wall',
  opacity: 1,
  wallMode: 'area',
  cx: 16,
  cy: 10,
  rx: 2,
  ry: 2,
};

const WALL: SceneShapePrimitive = {
  id: 'sp_AREA000004',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  wallMode: 'area',
  x: 4,
  y: 5,
  w: 4,
  h: 1,
};

function model(primitives: ScenePrimitive[], tokens: SceneToken[] = []) {
  return toRenderModelFromRecord(makeTestScene({ primitives, tokens }));
}

function walls(primitives: ScenePrimitive[]): DioramaWallObject[] {
  return dioramaObjects(model(primitives)).filter(
    (object): object is DioramaWallObject => object.kind === 'wall',
  );
}

function token(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

describe('диорама: area-стена', () => {
  it('rect — одно тело с верхом и боковинами, без line-кубов; dash игнорирует width', () => {
    const objects = walls([AREA_RECT]);
    expect(objects).toHaveLength(1);
    const wall = objects[0];
    expect(wall.id).toBe(AREA_RECT.id);
    expect(wall.opacity).toBe(0.9);
    expect(wall.faces.some((face) => face.kind === 'top')).toBe(true);
    expect(wall.faces.some((face) => face.kind === 'side-x')).toBe(true);
    expect(wall.faces.some((face) => face.kind === 'side-y')).toBe(true);
    expect(wall.faces.filter((face) => face.kind === 'top')).toHaveLength(1);
    expect(wall.id).not.toContain(':s0');
    expect(wall.occluder.halfWidth).toBe(0);
    expect(wall.occluder.nx).toBeDefined();
    expect(wall.occluder.ny).toBeDefined();
    expect(wall.occluder.area).toHaveLength(1);
    expect(wall.dash).toBeDefined();
    expect(wall.dash?.dashArray).toBe('19.2 19.2');
    expect(wall.dash?.strokeWidth).toBe(4);
    const top = wall.faces.find((face) => face.kind === 'top')!;
    expect(top.points).toEqual(
      [
        { x: 1, y: 1 },
        { x: 9, y: 1 },
        { x: 9, y: 1.5 },
        { x: 1, y: 1.5 },
      ].map((point) => isoProject(point.x, point.y, 1)),
    );
  });

  it('polygon с дыркой: верх хранит дырку и рисуется one path с evenodd', () => {
    const objects = walls([AREA_POLYGON]);
    expect(objects).toHaveLength(1);
    const wall = objects[0];
    const top = wall.faces.find((face) => face.kind === 'top')!;
    expect(top.points).toHaveLength(4);
    expect(top.holes).toHaveLength(1);
    expect(top.holes?.[0]).toHaveLength(4);
    const markup = renderToStaticMarkup(
      createElement(DioramaSvg, { scene: model([AREA_POLYGON]) }),
    );
    expect(markup).toContain(`data-wall-id="${AREA_POLYGON.id}"`);
    expect(markup).toMatch(
      new RegExp(`data-wall-face="top"[^>]*fill-rule="evenodd"`, 'u'),
    );
  });

  it('колонна-эллипс — одно тело без нормали occluder, но с площадью', () => {
    const objects = walls([AREA_COLUMN]);
    expect(objects).toHaveLength(1);
    const wall = objects[0];
    expect(wall.id).toBe(AREA_COLUMN.id);
    expect(wall.faces.some((face) => face.kind === 'top')).toBe(true);
    expect(wall.occluder.nx).toBeUndefined();
    expect(wall.occluder.ny).toBeUndefined();
    expect(wall.occluder.area).toHaveLength(1);
  });
});

describe('диорама: D94 для area-стены', () => {
  function order(tokens: SceneToken[], mode: 'cinematic' | 'tactical') {
    const objects = dioramaObjects(model([WALL], tokens));
    return computeDioramaOcclusion(objects, { mode }).order;
  }

  const BEHIND = token({ id: 'tk_behind', x: 5.5, y: 4.5 });
  const FRONT = token({ id: 'tk_front', x: 5.5, y: 5.75 });
  const ON = token({ id: 'tk_on', x: 5, y: 5 });

  it('токен за стеной и на площади уходит под стену', () => {
    const behind = order([BEHIND], 'cinematic');
    expect(behind.indexOf(BEHIND.id)).toBeLessThan(behind.indexOf(WALL.id));
    const on = order([ON], 'cinematic');
    expect(on.indexOf(ON.id)).toBeLessThan(on.indexOf(WALL.id));
  });

  it('токен перед стеной остаётся поверх', () => {
    const front = order([FRONT], 'cinematic');
    expect(front.indexOf(WALL.id)).toBeLessThan(front.indexOf(FRONT.id));
  });

  it('area-стена остаётся одним объектом для ауры focused-токена', () => {
    const objects = dioramaObjects(model([WALL], [BEHIND]));
    const occ = computeDioramaOcclusion(objects, {
      mode: 'cinematic',
      focusTokenIds: [BEHIND.id],
    });
    expect(occ.order.filter((id) => id === WALL.id)).toHaveLength(1);
    expect(occ.auraWallIds).toContain(WALL.id);
    expect(occ.walls[WALL.id]).toBeDefined();
  });

  it('tactical сохраняет базовый порядок', () => {
    const objects = dioramaObjects(model([WALL], [BEHIND]));
    const tactical = computeDioramaOcclusion(objects, {
      mode: 'tactical',
    }).order;
    expect(tactical).toEqual(objects.map((object) => object.id));
  });
});
