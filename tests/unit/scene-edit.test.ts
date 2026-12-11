import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  clampScenePoint,
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  primitiveAtPoint,
  primitiveBounds,
  snapCell,
} from '@/lib/parties/scene-edit';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('привязка и создание фигур', () => {
  it('привязывает к половине клетки и держит точку в сетке', () => {
    expect(snapCell(1.26)).toBe(1.5);
    expect(snapCell(1.24)).toBe(1);
    expect(clampScenePoint({ x: -3, y: 40 }, GRID)).toEqual({ x: 0, y: 16 });
  });

  it('строит прямоугольник и эллипс из протяжки', () => {
    const rect = makeRect(GRID, { x: 5, y: 5 }, { x: 2, y: 3 }, 'floor');
    expect(rect).toMatchObject({
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 2,
      y: 3,
      w: 3,
      h: 2,
    });
    const ellipse = makeEllipse(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'water');
    expect(ellipse).toMatchObject({
      kind: 'ellipse',
      role: 'water',
      cx: 4,
      cy: 4,
      rx: 2,
      ry: 2,
    });
    expect(
      makeRect(GRID, { x: 1, y: 1 }, { x: 1.2, y: 1.2 }, 'floor'),
    ).toBeNull();
  });

  it('строит полигон, линию и метку', () => {
    const polygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
        { x: 5, y: 4 },
      ],
      'hazard',
    );
    expect(polygon).toMatchObject({ kind: 'polygon', role: 'hazard' });
    const line = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 4, y: 2 },
      ],
      'wall',
    );
    expect(line).toMatchObject({ kind: 'polyline', role: 'wall' });
    expect(makeLabel(GRID, { x: 3, y: 3 }, 'Мост')).toMatchObject({
      kind: 'label',
      text: 'Мост',
      opacity: 1,
    });
  });

  it('создаёт токен размером 1/2/3 и не выпускает за край', () => {
    for (const size of [1, 2, 3] as const) {
      const token = makeToken(
        GRID,
        { x: 100, y: 100 },
        {
          label: 'Тролль',
          kind: 'enemy',
          size,
        },
      );
      expect(token.size).toBe(size);
      expect(token.x).toBe(GRID.cols - size);
      expect(token.y).toBe(GRID.rows - size);
    }
  });
});

describe('габариты и попадание', () => {
  it('считает габариты всех видов фигур', () => {
    expect(
      primitiveBounds(makeRect(GRID, { x: 2, y: 3 }, { x: 6, y: 5 }, 'floor')!),
    ).toEqual({ x: 2, y: 3, w: 4, h: 2 });
    expect(
      primitiveBounds(
        makeEllipse(GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'water')!,
      ),
    ).toEqual({ x: 2, y: 2, w: 4, h: 4 });
    const label = primitiveBounds(makeLabel(GRID, { x: 5, y: 4 }, 'Мост'));
    expect(label.x).toBeLessThan(5);
    expect(label.x + label.w).toBeGreaterThan(5);
  });

  it('находит верхнюю фигуру и линию с допуском', () => {
    const base = makeRect(GRID, { x: 0, y: 0 }, { x: 4, y: 4 }, 'floor')!;
    const top = { ...base, id: 'sp_AAAAAAAAAA' };
    const withShapes = addPrimitive(addPrimitive(scene(), base), top);
    expect(primitiveAtPoint(withShapes, { x: 2, y: 2 })?.id).toBe(
      'sp_AAAAAAAAAA',
    );
    expect(primitiveAtPoint(withShapes, { x: 10, y: 10 })).toBeNull();

    const line = makePolyline(
      [
        { x: 1, y: 10 },
        { x: 9, y: 10 },
      ],
      'wall',
    );
    const withLine = addPrimitive(scene(), line);
    expect(primitiveAtPoint(withLine, { x: 5, y: 10.2 }, 0.25)?.id).toBe(
      line.id,
    );
    expect(primitiveAtPoint(withLine, { x: 5, y: 12 }, 0.25)).toBeNull();

    const ellipse = makeEllipse(GRID, { x: 5, y: 5 }, { x: 9, y: 9 }, 'water')!;
    const withEllipse = addPrimitive(scene(), ellipse);
    expect(primitiveAtPoint(withEllipse, { x: 7, y: 7 })?.id).toBe(ellipse.id);
    expect(primitiveAtPoint(withEllipse, { x: 5.1, y: 5.1 })).toBeNull();
  });
});
