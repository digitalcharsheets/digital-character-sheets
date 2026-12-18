import { describe, expect, it } from 'vitest';

import {
  DIORAMA_CELL_PX,
  dioramaLabels,
  dioramaViewBox,
  isoProject,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  AFFINE_WALL_RECT,
  affineDioramaMarkup,
  affineModel,
  attrValue,
  dioramaRectShape,
  imagePoint,
  multiplyMatrices,
  rotateMatrix,
  scaleMatrix,
  skewXMatrix,
  textTagByContent,
  translateMatrix,
} from '@tests/support/scene-affine-render';

/**
 * ─── LANDMARK: AFFINE DIORAMA LABELS / VIEWBOX ────────────────────────────
 * В диораме подпись остаётся билбордом: якорь — мировой образ точки, кегль
 * и `letter-spacing` умножаются на `scaleX` образа, поворот и наклон на
 * глифы не переносятся. Зоновая подпись — горизонтально в центре мирового
 * AABB фигуры. `dioramaViewBox` считает кадр по мировым стенам и подписям.
 */

const T = DIORAMA_CELL_PX;

describe('диорама: подписи с матрицей', () => {
  it('метка с матрицей — билборд: мировой якорь, кегль × scaleX, без поворота', () => {
    const matrix = multiplyMatrices(
      translateMatrix(4, 3),
      multiplyMatrices(
        rotateMatrix(90, { x: 6, y: 6 }),
        scaleMatrix(2, 1, { x: 6, y: 6 }),
      ),
    );
    const label: ScenePrimitive = {
      id: 'sp_T',
      kind: 'label',
      x: 6,
      y: 6,
      text: 'Tower',
      opacity: 1,
      matrix,
    };
    const [built] = dioramaLabels(affineModel([label]));
    const anchor = imagePoint(matrix, { x: 6, y: 6 });
    const projected = isoProject(anchor.x, anchor.y);
    expect(built.x).toBeCloseTo(projected.x, 6);
    expect(built.y).toBeCloseTo(projected.y, 6);
    expect(built.fontSize).toBeCloseTo(T * 0.3 * 2, 6);
    expect(built.letterSpacing).toBeCloseTo(T * 0.04 * 2, 6);
    const tag = textTagByContent(affineDioramaMarkup([label]), 'Tower');
    expect(attrValue(tag, 'x')).toBe(
      String(Math.round(projected.x * 100) / 100),
    );
    expect(attrValue(tag, 'y')).toBe(
      String(Math.round(projected.y * 100) / 100),
    );
    expect(attrValue(tag, 'font-size')).toBe('24');
    // Поворота/наклона у билборда нет — только атрибуты текста.
    expect(tag).not.toContain('transform=');
  });

  it('skew-метка: якорь — образ точки, кегль не меняется, наклона нет', () => {
    const matrix = skewXMatrix(30, { x: 10, y: 8 });
    const label: ScenePrimitive = {
      id: 'sp_T',
      kind: 'label',
      x: 10,
      y: 8,
      text: 'Hall',
      opacity: 1,
      matrix,
    };
    const [built] = dioramaLabels(affineModel([label]));
    // skew вокруг самого якоря: anchor = (10;8), scaleX = 1.
    const projected = isoProject(10, 8);
    expect(built.x).toBeCloseTo(projected.x, 6);
    expect(built.y).toBeCloseTo(projected.y, 6);
    expect(built.fontSize).toBeCloseTo(T * 0.3, 6);
    expect(built.letterSpacing).toBeCloseTo(T * 0.04, 6);
    const tag = textTagByContent(affineDioramaMarkup([label]), 'Hall');
    expect(tag).not.toContain('transform=');
  });

  it('отражение не зеркалит подпись: якорь отражён, кегль прежний', () => {
    const matrix = scaleMatrix(-1, 1, { x: 8, y: 8 });
    const label: ScenePrimitive = {
      id: 'sp_T',
      kind: 'label',
      x: 10,
      y: 8,
      text: 'Hall',
      opacity: 1,
      matrix,
    };
    const [built] = dioramaLabels(affineModel([label]));
    // (10;8) → (6;8); scaleX = 1 → кегль без изменений, текста-зеркала нет.
    const projected = isoProject(6, 8);
    expect(built.x).toBeCloseTo(projected.x, 6);
    expect(built.y).toBeCloseTo(projected.y, 6);
    expect(built.fontSize).toBeCloseTo(T * 0.3, 6);
    const tag = textTagByContent(affineDioramaMarkup([label]), 'Hall');
    expect(tag).not.toContain('scale(-');
  });

  it('зоновая подпись — горизонтально в центре мирового AABB фигуры', () => {
    const floor = dioramaRectShape(
      { label: 'Hall' },
      rotateMatrix(90, { x: 7, y: 5.5 }),
    );
    const [zone] = dioramaLabels(affineModel([floor]));
    const center = isoProject(7, 5.5);
    expect(zone.kind).toBe('zone');
    expect(zone.x).toBeCloseTo(center.x, 6);
    expect(zone.y).toBeCloseTo(center.y, 6);
    expect(zone.fontSize).toBeCloseTo(T * 0.26, 6);
    const tag = textTagByContent(affineDioramaMarkup([floor]), 'Hall');
    expect(tag).not.toContain('transform=');
    expect(attrValue(tag, 'text-anchor')).toBe('middle');
  });
});

describe('диорама: dioramaViewBox с трансформированными фигурами', () => {
  it('identity-кадр прежний, стена в углу и метка в (0;0) расширяют кадр', () => {
    // Кадр по сетке 24×16 и марже 14 px.
    expect(dioramaViewBox(affineModel([AFFINE_WALL_RECT]))).toBe(
      '-568.26 -14 1413.64 828',
    );
    // Стена, сдвинутая в угол (0;0): верх куба на z=1 поднимается к y=-44.8.
    const originWall = {
      ...AFFINE_WALL_RECT,
      matrix: translateMatrix(-4, -5),
    };
    const wallBox = dioramaViewBox(affineModel([originWall]))
      .split(' ')
      .map(Number);
    const topY = isoProject(-0.12, -0.12, 1).y;
    expect(topY).toBeCloseTo(-44.8, 6);
    expect(wallBox[1]).toBeCloseTo(topY - 14, 2);
    expect(wallBox[3]).toBeCloseTo(800 - topY + 28, 2);
    // Метка, перенесённая матрицей в (0;0), выходит текстом за верх кадра.
    const label: ScenePrimitive = {
      id: 'sp_T',
      kind: 'label',
      x: 6,
      y: 6,
      text: 'Hall',
      opacity: 1,
      matrix: translateMatrix(-6, -6),
    };
    expect(dioramaViewBox(affineModel([label]))).toBe(
      '-568.26 -50 1413.64 864',
    );
    const identityLabel: ScenePrimitive = {
      id: 'sp_T',
      kind: 'label',
      x: 6,
      y: 6,
      text: 'Hall',
      opacity: 1,
    };
    expect(dioramaViewBox(affineModel([identityLabel]))).toBe(
      '-568.26 -14 1413.64 828',
    );
  });
});
