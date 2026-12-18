import { describe, expect, it } from 'vitest';

import { applyMatrix } from '@/lib/scene';

import { flatMarkup, groupBlock } from '@tests/support/curve-render-shapes';
import {
  AFFINE_CELL,
  attrValue,
  expectTransform,
  imagePoints,
  labelShape,
  multiplyMatrices,
  rectShape,
  rotateMatrix,
  scaleMatrix,
  skewXMatrix,
  textTagByContent,
  translateMatrix,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: AFFINE RENDER LABELS ───────────────────────────────────────
 * Подписи плоской карты с матрицей: мировой якорь `M·(x, y)`, поворот вокруг
 * якоря, масштаб по осям без skew и без зеркала глифов, прижатие к краям и
 * разводка по мировому AABB; зоновые подписи остаются горизонтальными в
 * центре мирового AABB фигуры.
 */

const CELL = AFFINE_CELL;
const PIVOT = { x: 10, y: 8 };

describe('SceneSvg: подписи с матрицей', () => {
  it('поворот 30°: мировой якорь и rotate вокруг него, кегль не меняется', () => {
    const tag = textTagByContent(
      flatMarkup([labelShape(rotateMatrix(30, PIVOT))]),
      'Hello',
    );
    expect(attrValue(tag, 'x')).toBe('400');
    expect(attrValue(tag, 'y')).toBe('320');
    expect(attrValue(tag, 'font-size')).toBe('12');
    expect(attrValue(tag, 'letter-spacing')).toBe('1.6');
    expect(attrValue(tag, 'transform')).toBe('rotate(30 400 320)');
    expectTransform(
      attrValue(tag, 'transform'),
      rotateMatrix(30, { x: 400, y: 320 }),
    );
  });

  it('равномерный масштаб 2: кегль и letter-spacing ×2, transform не нужен', () => {
    const tag = textTagByContent(
      flatMarkup([labelShape(scaleMatrix(2, 2, PIVOT))]),
      'Hello',
    );
    expect(attrValue(tag, 'x')).toBe('400');
    expect(attrValue(tag, 'font-size')).toBe('24');
    expect(attrValue(tag, 'letter-spacing')).toBe('3.2');
    expect(attrValue(tag, 'transform')).toBeUndefined();
  });

  it('неравномерный масштаб (2;0.5): кегль ×0.5, горизонталь — scale(4;1)', () => {
    const tag = textTagByContent(
      flatMarkup([labelShape(scaleMatrix(2, 0.5, PIVOT))]),
      'Hello',
    );
    expect(attrValue(tag, 'font-size')).toBe('6');
    expect(attrValue(tag, 'letter-spacing')).toBe('0.8');
    expect(attrValue(tag, 'transform')).toBe(
      'translate(400 320) scale(4 1) translate(-400 -320)',
    );
    // Глифы растянуты по X в 4 раза (6·4 = 12·2) и сжаты по Y в 0.5.
    expectTransform(
      attrValue(tag, 'transform'),
      scaleMatrix(4, 1, { x: 400, y: 320 }),
    );
  });

  it('skew не переносится на глифы; якорь — образ точки', () => {
    const tag = textTagByContent(
      flatMarkup([labelShape(skewXMatrix(30, PIVOT))]),
      'Hello',
    );
    expect(attrValue(tag, 'x')).toBe('400');
    expect(attrValue(tag, 'y')).toBe('320');
    expect(attrValue(tag, 'font-size')).toBe('12');
    expect(attrValue(tag, 'transform')).toBeUndefined();
  });

  it('отражение: поворот 180° без зеркала глифов (|scaleY|)', () => {
    const tag = textTagByContent(
      flatMarkup([labelShape(scaleMatrix(-1, 1, PIVOT))]),
      'Hello',
    );
    expect(attrValue(tag, 'x')).toBe('400');
    expect(attrValue(tag, 'font-size')).toBe('12');
    expect(attrValue(tag, 'transform')).toBe('rotate(180 400 320)');
    expect(attrValue(tag, 'transform')).not.toContain('scale(-');
  });

  it('перенос: якорь = applyMatrix, тем же кеглем и без transform', () => {
    const matrix = translateMatrix(4, 3);
    const tag = textTagByContent(flatMarkup([labelShape(matrix)]), 'Hello');
    const anchor = applyMatrix(matrix, { x: 10, y: 8 });
    expect(attrValue(tag, 'x')).toBe(String(anchor.x * CELL));
    expect(attrValue(tag, 'y')).toBe(String(anchor.y * CELL));
    expect(attrValue(tag, 'font-size')).toBe('12');
    expect(attrValue(tag, 'transform')).toBeUndefined();
  });

  it('прижатие к краям считается по мировому AABB повёрнутой подписи', () => {
    // Правый край: якорь (23.5;8) → x=940, половина рамки 30 px, отступ 3.2.
    const right = textTagByContent(
      flatMarkup([labelShape(translateMatrix(1.5, 0), { x: 22, y: 8 })]),
      'Hello',
    );
    expect(Number(attrValue(right, 'x'))).toBeCloseTo(926.8, 2);
    expect(Number(attrValue(right, 'y'))).toBeCloseTo(320, 2);
    // Нижний край: (12;16.5) → y=660, половина высоты рамки 12 px.
    const bottom = textTagByContent(
      flatMarkup([labelShape(translateMatrix(0, 1.5), { x: 12, y: 15 })]),
      'Hello',
    );
    expect(Number(attrValue(bottom, 'y'))).toBeCloseTo(624.8, 2);
    // Левый верхний угол: рамка повёрнута на 30° вокруг (0.5;0.5), после
    // сдвига её мировой AABB начинается ровно на отступе 3.2 px.
    const matrix = rotateMatrix(30, { x: 0.5, y: 0.5 });
    const edge = textTagByContent(
      flatMarkup([labelShape(matrix, { x: 0, y: 0 })]),
      'Hello',
    );
    const anchor = applyMatrix(matrix, { x: 0, y: 0 });
    const halfWidth = 1.5 / 2;
    const halfHeight = 0.6 / 2;
    const rad = (30 * Math.PI) / 180;
    const halfX =
      Math.abs(Math.cos(rad)) * halfWidth +
      Math.abs(Math.sin(rad)) * halfHeight;
    const halfY =
      Math.abs(Math.sin(rad)) * halfWidth +
      Math.abs(Math.cos(rad)) * halfHeight;
    const x = Number(attrValue(edge, 'x'));
    const y = Number(attrValue(edge, 'y'));
    expect(x - halfX * CELL).toBeCloseTo(3.2, 2);
    expect(y - halfY * CELL).toBeCloseTo(3.2, 2);
    expect(x).toBeCloseTo(
      (anchor.x + (3.2 - (anchor.x - halfX) * CELL) / CELL) * CELL,
      2,
    );
  });

  it('рамка шире карты центрируется, а не уезжает за край', () => {
    // Масштаб 20: рамка 1.5·20 = 30 клеток (1200 px) шире карты 960 px.
    const tag = textTagByContent(
      flatMarkup([
        labelShape(scaleMatrix(20, 1, { x: 18, y: 8 }), { x: 18, y: 8 }),
      ]),
      'Hello',
    );
    expect(Number(attrValue(tag, 'x'))).toBeCloseTo(480, 2);
    expect(Number(attrValue(tag, 'y'))).toBeCloseTo(320, 2);
  });

  it('declutter и выноска: сдвиг по мировому AABB, линия от мирового якоря', () => {
    const first = labelShape(rotateMatrix(90, { x: 12, y: 8 }), {
      id: 'sp_T1',
      x: 12,
      y: 8,
      text: 'Rotated',
    });
    const second = labelShape(translateMatrix(0.25, 0), {
      id: 'sp_T2',
      x: 12,
      y: 8,
      text: 'Plain',
    });
    const markup = flatMarkup([first, second]);
    const moved = textTagByContent(markup, 'Plain');
    const stayed = textTagByContent(markup, 'Rotated');
    // Повёрнутая рамка 24×60 px заняла место; Plain (60×24) уходит вниз на
    // шаг 24+4 → 376, а не на кегельный шаг.
    expect(attrValue(moved, 'y')).toBe('376');
    expect(attrValue(moved, 'data-label-moved')).toBe('true');
    expect(attrValue(stayed, 'data-label-moved')).toBeUndefined();
    const leader = /<line data-testid="zone-label-leader"[^>]*>/u.exec(
      groupBlock(markup, 'data-layer="labels"'),
    )?.[0];
    expect(leader).toBeDefined();
    expect(attrValue(leader ?? '', 'data-label-for')).toBe('sp_T2');
    expect(attrValue(leader ?? '', 'x1')).toBe('490');
    expect(attrValue(leader ?? '', 'y1')).toBe('320');
    expect(attrValue(leader ?? '', 'y2')).toBe('363');
  });
});

describe('SceneSvg: зоновые подписи с матрицей', () => {
  it('подпись зоны — горизонтально в центре мирового AABB', () => {
    const turned = rectShape(rotateMatrix(90, { x: 7, y: 5.5 }), {
      id: 'sp_Z1',
      label: 'Zone',
    });
    const tag = textTagByContent(flatMarkup([turned]), 'Zone');
    expect(attrValue(tag, 'x')).toBe('280');
    expect(attrValue(tag, 'y')).toBe('220');
    expect(attrValue(tag, 'font-size')).toBe('9.6');
    expect(attrValue(tag, 'transform')).toBeUndefined();
  });

  it('центр AABB не равен локальному центру: поворот 30° и сдвиг', () => {
    const matrix = multiplyMatrices(
      translateMatrix(6, 6),
      rotateMatrix(30, { x: 0, y: 0 }),
    );
    const corners = imagePoints(matrix, [
      { x: 2, y: 3 },
      { x: 6, y: 3 },
      { x: 6, y: 5 },
      { x: 2, y: 5 },
    ]);
    const xs = corners.map((point) => point.x);
    const ys = corners.map((point) => point.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const off = rectShape(matrix, {
      id: 'sp_Z2',
      x: 2,
      y: 3,
      w: 4,
      h: 2,
      label: 'Off',
    });
    const tag = textTagByContent(flatMarkup([off]), 'Off');
    expect(Number(attrValue(tag, 'x'))).toBeCloseTo(cx * CELL, 2);
    expect(Number(attrValue(tag, 'y'))).toBeCloseTo(cy * CELL, 2);
    expect(attrValue(tag, 'transform')).toBeUndefined();
  });
});
