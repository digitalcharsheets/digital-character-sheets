import { describe, expect, it } from 'vitest';

import {
  DIORAMA_CELL_PX,
  dioramaGridPath,
  dioramaLabelAnchor,
  dioramaPrimitivePoints,
  dioramaViewBox,
  estimateLabelWidth,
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
    texture: 'off',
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
    // Стены и двери рисуются, поэтому их подписи не теряются: якорь — центр
    // bounds, как у плоской карты; это касается всех wall-форм, не только
    // полилинии.
    expect(
      dioramaLabelAnchor({
        id: 'sp_wall',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
        label: 'Стена',
      }),
    ).toEqual(isoProject(1, 0));
    expect(
      dioramaLabelAnchor({
        id: 'sp_wall_rect',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 2,
        y: 3,
        w: 4,
        h: 2,
        label: 'Стена',

        wallMode: 'line',
      }),
    ).toEqual(isoProject(4, 4));
    expect(
      dioramaLabelAnchor({
        id: 'sp_door',
        kind: 'polyline',
        role: 'door',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 4, y: 2 },
        ],
        label: 'Дверь',
      }),
    ).toEqual(isoProject(3, 2));
    // Без подписи якоря нет.
    expect(
      dioramaLabelAnchor({
        id: 'sp_wall',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
      }),
    ).toBeNull();
  });

  it('viewBox расширяется под длинную подпись токена у края карты', () => {
    const tokenAt = (label: string): SceneRenderModel =>
      model({
        tokens: [
          {
            id: 'tk_1',
            kind: 'npc',
            label,
            x: 0,
            y: 15,
            size: 1,
            visible: true,
            showHp: false,
            presentation: { color: '#2f7d5c', initials: 'А' },
          },
        ],
      });
    const longLabel = 'Очень длинное имя токена';
    const [shortX] = viewBox(dioramaViewBox(tokenAt('А')));
    const [longX, , longWidth] = viewBox(dioramaViewBox(tokenAt(longLabel)));
    const anchor = isoProject(0.5, 15.5);
    const estimated = estimateLabelWidth(longLabel, DIORAMA_CELL_PX * 0.42);

    // Короткая подпись помещается в прежний запас, длинная расширяет кадр.
    expect(longX).toBeLessThan(shortX);
    expect(longX).toBeLessThanOrEqual(anchor.x - estimated / 2);
    expect(longX + longWidth).toBeGreaterThanOrEqual(anchor.x + estimated / 2);
  });

  it('viewBox учитывает ширину длинной подписи зоны у края', () => {
    const text = 'Очень длинная подпись зоны у края';
    const scene = model({
      primitives: [
        {
          id: 'sp_zone',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 20,
          y: 0,
          w: 4,
          h: 2,
          label: text,
        },
      ],
    });
    const [x, , width] = viewBox(dioramaViewBox(scene));
    const anchor = isoProject(22, 1);
    const estimated = estimateLabelWidth(text, DIORAMA_CELL_PX * 0.26);
    expect(x + width).toBeGreaterThanOrEqual(anchor.x + estimated / 2);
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
