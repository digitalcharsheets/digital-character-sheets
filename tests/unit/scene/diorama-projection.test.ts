import { describe, expect, it } from 'vitest';

import {
  DIORAMA_CELL_PX,
  dioramaGridPath,
  dioramaLabelAnchor,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

const COS30 = Math.cos(Math.PI / 6);

function model(overrides: Partial<SceneRenderModel> = {}): SceneRenderModel {
  return {
    id: 'sc_AAAAAAAAAA',
    name: 'Тест',
    grid: TEST_SCENE_GRID,
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    rev: 1,
    ...overrides,
  };
}

function viewBox(value: string): number[] {
  const parts = value.split(' ').map(Number);
  expect(parts).toHaveLength(4);
  expect(parts.every(Number.isFinite)).toBe(true);
  return parts;
}

describe('проекция диорамы', () => {
  it('ISO 30°: оси, подъём и детерминизм', () => {
    expect(isoProject(0, 0)).toEqual({ x: 0, y: 0 });
    const alongX = isoProject(1, 0);
    expect(alongX.x).toBeCloseTo(COS30 * DIORAMA_CELL_PX, 6);
    expect(alongX.y).toBeCloseTo(0.5 * DIORAMA_CELL_PX, 6);
    const alongY = isoProject(0, 1);
    expect(alongY.x).toBeCloseTo(-COS30 * DIORAMA_CELL_PX, 6);
    expect(alongY.y).toBeCloseTo(0.5 * DIORAMA_CELL_PX, 6);
    // Высота поднимает точку вверх по экрану, не меняя x/y-проекцию.
    expect(isoProject(2, 3, 1)).toEqual({
      x: isoProject(2, 3).x,
      y: isoProject(2, 3).y - DIORAMA_CELL_PX,
    });
    expect(isoProject(2, 3)).toEqual(isoProject(2, 3));
  });

  it('строит точки пола, эллипса, полигона и линии; label — без точек', () => {
    expect(
      dioramaPrimitivePoints({
        id: 'sp_1',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 2,
        w: 3,
        h: 2,
      }),
    ).toEqual([
      isoProject(1, 2),
      isoProject(4, 2),
      isoProject(4, 4),
      isoProject(1, 4),
    ]);
    const ellipse = dioramaPrimitivePoints({
      id: 'sp_2',
      kind: 'ellipse',
      role: 'decor',
      opacity: 1,
      cx: 5,
      cy: 5,
      rx: 2,
      ry: 1,
    });
    expect(ellipse.length).toBeGreaterThanOrEqual(32);
    expect(ellipse[0]).toEqual(isoProject(7, 5));
    expect(
      dioramaPrimitivePoints({
        id: 'sp_3',
        kind: 'polyline',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 2, y: 1 },
        ],
      }),
    ).toEqual([isoProject(0, 0), isoProject(2, 1)]);
    expect(
      dioramaPrimitivePoints({
        id: 'sp_4',
        kind: 'label',
        x: 3,
        y: 3,
        text: 'Метка',
        opacity: 1,
      }),
    ).toEqual([]);
  });

  it('сетка — все линии по краям, без дублей и лишних сегментов', () => {
    const path = dioramaGridPath(3, 2);
    expect(path.match(/M /g)).toHaveLength(3 + 1 + 2 + 1);
    expect(path).toContain('M 0 0');
    expect(dioramaGridPath(0, 0)).not.toContain('NaN');
  });

  it('viewBox охватывает сетку и расширяется под подпись', () => {
    const empty = viewBox(dioramaViewBox(model()));
    const [vx, vy, vw, vh] = empty;
    for (const [x, y] of [
      [0, 0],
      [24, 0],
      [24, 16],
      [0, 16],
    ] as const) {
      const point = isoProject(x, y);
      expect(point.x).toBeGreaterThanOrEqual(vx);
      expect(point.x).toBeLessThanOrEqual(vx + vw);
      expect(point.y).toBeGreaterThanOrEqual(vy);
      expect(point.y).toBeLessThanOrEqual(vy + vh);
    }
    const labelAt = (x: number, y: number) =>
      viewBox(
        dioramaViewBox(
          model({
            primitives: [
              {
                id: 'sp_label',
                kind: 'label',
                x,
                y,
                text: 'Дальняя метка',
                opacity: 1,
              },
            ],
          }),
        ),
      );
    // Метка в дальнем углу расширяет кадр вниз, у правого края — вправо.
    expect(labelAt(24, 16)[3]).toBeGreaterThan(vh);
    expect(labelAt(24, 0)[2]).toBeGreaterThan(vw);
  });

  it('подпись зоны берётся из центра фигуры, метка — из своей точки', () => {
    const rect = {
      id: 'sp_rect',
      kind: 'rect' as const,
      role: 'floor' as const,
      opacity: 1,
      x: 1,
      y: 1,
      w: 10,
      h: 6,
      label: 'Зал',
    };
    expect(dioramaLabelAnchor(rect)).toEqual(isoProject(6, 4));
    expect(
      dioramaLabelAnchor({
        id: 'sp_label',
        kind: 'label',
        x: 3,
        y: 5,
        text: 'Метка',
        opacity: 1,
      }),
    ).toEqual(isoProject(3, 5));
    // Стены и двери пока не рисуются, их подписи не должны появляться.
    expect(
      dioramaLabelAnchor({
        id: 'sp_wall',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        label: 'Стена',
      }),
    ).toBeNull();
  });

  it('viewBox детерминирован для одинаковой сцены', () => {
    const scene = model({
      primitives: [
        {
          id: 'sp_floor',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 2,
          y: 2,
          w: 8,
          h: 5,
        },
      ],
    });
    expect(dioramaViewBox(scene)).toBe(dioramaViewBox(scene));
    expect(dioramaViewBox(model())).not.toContain('NaN');
    expect(makeTestScene().grid).toEqual(TEST_SCENE_GRID);
  });
});
