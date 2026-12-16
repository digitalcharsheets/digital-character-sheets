import { describe, expect, it } from 'vitest';

import {
  DIORAMA_CELL_PX,
  dioramaHpArcPath,
  dioramaObjects,
  dioramaViewBox,
  isoProject,
  toRenderModelFromRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

const CELL = DIORAMA_CELL_PX;
const COS30 = Math.cos(Math.PI / 6);

function model(
  overrides: Parameters<typeof makeTestScene>[0] = {},
): SceneRenderModel {
  return toRenderModelFromRecord(makeTestScene(overrides));
}

function ids(scene: SceneRenderModel): string[] {
  return dioramaObjects(scene).map((object) => object.id);
}

describe('объекты диорамы: стены и стендики', () => {
  it('полилиния-стена даёт призмы отрезков и кубы вершин с верхом на z=1', () => {
    const scene = model({
      primitives: [
        {
          id: 'sp_wall',
          kind: 'polyline',
          role: 'wall',
          width: 0.5,
          opacity: 0.8,
          points: [
            { x: 2, y: 2 },
            { x: 6, y: 2 },
          ],
        },
      ],
    });
    const objects = dioramaObjects(scene);
    expect(objects).toHaveLength(3);
    const segment = objects.find((object) => object.id === 'sp_wall:s0');
    expect(segment?.kind).toBe('wall');
    if (!segment || segment.kind !== 'wall') throw new Error('нет призмы');
    expect(segment.opacity).toBe(0.8);
    expect(segment.depth).toBe(6);
    const top = segment.faces.find((face) => face.kind === 'top');
    expect(top?.points).toHaveLength(4);
    // Верх поднят ровно на одну клетку: угол призмы (2; 2−0.25) на z=1.
    expect(top?.points[0]).toEqual(isoProject(2, 1.75, 1));
    expect(top?.points[1]).toEqual(isoProject(6, 1.75, 1));
    // Видны только обращённые к камере боковины, плюс верх.
    expect(segment.faces.length).toBeGreaterThanOrEqual(2);
    for (const face of segment.faces) {
      expect(face.points).toHaveLength(4);
      for (const point of face.points) {
        expect(Number.isFinite(point.x)).toBe(true);
        expect(Number.isFinite(point.y)).toBe(true);
      }
    }

    // Кубы в вершинах (0.5×0.5) закрывают торцы и стыки.
    expect(objects.map((object) => object.id)).toEqual(
      expect.arrayContaining(['cube:2000:2000', 'cube:6000:2000']),
    );
    const cube = objects.find((object) => object.id === 'cube:2000:2000');
    expect(cube?.kind).toBe('wall');
    if (cube && cube.kind === 'wall') {
      expect(cube.depth).toBe(4);
      expect(cube.faces.some((face) => face.kind === 'top')).toBe(true);
    }
  });

  it('общие вершины двух стен дают один куб, а не дубль', () => {
    const scene = model({
      primitives: [
        {
          id: 'sp_wall_a',
          kind: 'polyline',
          role: 'wall',
          opacity: 1,
          points: [
            { x: 2, y: 2 },
            { x: 4, y: 2 },
          ],
        },
        {
          id: 'sp_wall_b',
          kind: 'polyline',
          role: 'wall',
          opacity: 1,
          points: [
            { x: 4, y: 2 },
            { x: 4, y: 5 },
          ],
        },
      ],
    });
    const cubeIds = dioramaObjects(scene)
      .map((object) => object.id)
      .filter((id) => id.startsWith('cube:'));
    expect(new Set(cubeIds).size).toBe(cubeIds.length);
    expect(cubeIds).toHaveLength(3);
  });

  it('стендик: база от центра токена, карточка над базой, подпись под ней', () => {
    const scene = model({
      tokens: [
        {
          id: 'tk_1',
          kind: 'pc',
          label: 'Mira Voss',
          x: 2,
          y: 3,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    });
    const object = dioramaObjects(scene).find((item) => item.kind === 'token');
    if (!object || object.kind !== 'token') throw new Error('нет стендика');
    const tokenGeometry = object.geometry;
    const center = isoProject(2.5, 3.5);
    expect(tokenGeometry.base.cx).toBeCloseTo(center.x, 6);
    expect(tokenGeometry.base.cy).toBeCloseTo(center.y, 6);
    const basePx = CELL * 0.4 + CELL * 0.12;
    expect(tokenGeometry.base.rx).toBeCloseTo(basePx * Math.SQRT2 * COS30, 6);
    expect(tokenGeometry.base.ry).toBeCloseTo(basePx * Math.SQRT2 * 0.5, 6);
    expect(tokenGeometry.hp.rx).toBeGreaterThan(tokenGeometry.base.rx);
    expect(tokenGeometry.turn.rx).toBeLessThan(tokenGeometry.hp.rx);
    expect(tokenGeometry.card.width).toBeCloseTo(CELL * 0.8, 6);
    expect(tokenGeometry.card.y + tokenGeometry.card.height).toBeLessThan(
      tokenGeometry.base.cy,
    );
    expect(tokenGeometry.initials.y).toBeGreaterThan(tokenGeometry.card.y);
    expect(tokenGeometry.initials.y).toBeLessThan(
      tokenGeometry.card.y + tokenGeometry.card.height,
    );
    expect(tokenGeometry.label.y).toBeGreaterThan(tokenGeometry.base.cy);
    expect(tokenGeometry.label.fontSize).toBeCloseTo(CELL * 0.42, 6);
  });

  it('HP-дуга: явный path от верхней точки, длина растёт с долей HP', () => {
    const scene = model({
      tokens: [
        {
          id: 'tk_1',
          kind: 'pc',
          label: 'Mira Voss',
          x: 2,
          y: 3,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    });
    const token = dioramaObjects(scene).find((item) => item.kind === 'token');
    if (!token || token.kind !== 'token') throw new Error('нет стендика');
    const ring = token.geometry.hp;
    const half = dioramaHpArcPath(ring, 0.5);
    const start = /^M ([\d.-]+) ([\d.-]+)/.exec(half);
    expect(start).not.toBeNull();
    expect(Number(start![1])).toBeCloseTo(ring.cx, 2);
    expect(Number(start![2])).toBeCloseTo(ring.cy - ring.ry, 2);
    expect(half.match(/ L /g)).toHaveLength(24);
    const full = dioramaHpArcPath(ring, 1);
    expect(full.match(/ L /g)).toHaveLength(48);
    expect(dioramaHpArcPath(ring, 0)).not.toContain('NaN');
  });

  it('сортировка: глубина x+y, при равенстве — id; скрытые не в объектах', () => {
    const scene = model({
      primitives: [
        {
          id: 'sp_wall',
          kind: 'polyline',
          role: 'wall',
          opacity: 1,
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
          ],
        },
      ],
      tokens: [
        {
          id: 'tk_hidden',
          kind: 'enemy',
          label: 'Скрытый',
          x: 0,
          y: 0,
          size: 1,
          visible: false,
          showHp: false,
        },
        {
          id: 'tk_zero',
          kind: 'npc',
          label: 'Ноль',
          x: 0,
          y: 0,
          size: 1,
          visible: true,
          showHp: false,
        },
        // Центр (0.5, 2.5), глубина 3.
        {
          id: 'tk_b',
          kind: 'npc',
          label: 'Б',
          x: 0,
          y: 2,
          size: 1,
          visible: true,
          showHp: false,
        },
        // Центр (2.5, 0.5), глубина 3 — tie с tk_b, решает id.
        {
          id: 'tk_c',
          kind: 'npc',
          label: 'В',
          x: 2,
          y: 0,
          size: 1,
          visible: true,
          showHp: false,
        },
        // Центр (2, 2), глубина 4 — tie с кубом в (4,0), решает id.
        {
          id: 'tk_a',
          kind: 'npc',
          label: 'А',
          x: 1.5,
          y: 1.5,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    });
    expect(ids(scene)).toEqual([
      'cube:0:0',
      'tk_zero',
      'sp_wall:s0',
      'tk_b',
      'tk_c',
      'cube:4000:0',
      'tk_a',
    ]);
    expect(ids(scene)).not.toContain('tk_hidden');
  });

  it('скрытый токен не влияет на кадр; видимый — расширяет его', () => {
    const base = makeTestScene();
    const hidden = makeTestScene({
      tokens: [
        {
          id: 'tk_hidden',
          kind: 'enemy',
          label: 'Скрытый',
          x: 23,
          y: 15,
          size: 3,
          visible: false,
          showHp: false,
        },
      ],
    });
    const visible = makeTestScene({
      tokens: [
        {
          id: 'tk_visible',
          kind: 'pc',
          label: 'Видимый',
          x: 23,
          y: 15,
          size: 3,
          visible: true,
          showHp: false,
        },
      ],
    });
    expect(dioramaViewBox(model(hidden))).toBe(dioramaViewBox(model(base)));
    expect(dioramaViewBox(model(visible))).not.toBe(
      dioramaViewBox(model(base)),
    );
    expect(dioramaObjects(model(hidden))).toHaveLength(0);
    expect(dioramaObjects(model(visible))).toHaveLength(1);
  });
});
