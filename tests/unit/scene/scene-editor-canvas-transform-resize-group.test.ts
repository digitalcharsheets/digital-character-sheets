// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  rotateTarget,
  sceneWithinWorldBounds,
  transformTarget,
  type ScenePoint,
  type SceneRecord,
} from '@/lib/scene';

import {
  compose,
  frameFor,
  pointerAt,
  pressEscape,
  renderTransformCanvas,
  roundMatrix,
  scaleAbout,
  scaleAboutMatrix,
  stubTransformCanvas,
} from '@tests/support/scene-transform-canvas';
import {
  A,
  B,
  expectMatrix,
  primitiveOf,
  rect,
  sceneWith,
  select,
} from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS TRANSFORM RESIZE GROUP ────────────────────────
 * Масштаб полной группы ручками: мировые оси вокруг противоположного угла
 * AABB, `M_i′ = D ∘ M_i`; без Shift повёрнутый участник получает аффинный
 * shear, Shift — равномерный масштаб без shear. У границы холста жест
 * останавливается на последнем допустимом кадре; Escape/pointercancel и
 * увеличенный тач-допуск ручек — здесь же.
 */

const GROUP_ID = 'grp_AAAAAAAAAA';

/** Группа из повёрнутого на 45° квадрата и обычного прямоугольника. */
function shearGroupScene(): SceneRecord {
  const base = sceneWith(rect(A, 2, 2, 2, 2));
  const rotated = rotateTarget(base, transformTarget(base, select(A))!, 45);
  return sceneWith(
    { ...primitiveOf(rotated, A), groupId: GROUP_ID },
    { ...rect(B, 6, 2, 2, 2), groupId: GROUP_ID },
  );
}

function edgeGroupScene(): SceneRecord {
  return sceneWith(
    { ...rect(A, 18, 2, 2, 2), groupId: GROUP_ID },
    { ...rect(B, 20, 2, 2, 2), groupId: GROUP_ID },
  );
}

beforeEach(() => {
  stubTransformCanvas();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface ShearGroupDrag {
  scene: SceneRecord;
  next: SceneRecord;
  anchor: ScenePoint;
  dragged: ScenePoint;
  target: ScenePoint;
}

/** Протяжка угла se группы с повёрнутым участником на +2 клетки по X. */
function dragShearGroupCorner(shiftKey = false): ShearGroupDrag {
  const scene = shearGroupScene();
  const { onChange } = renderTransformCanvas(scene, {
    selection: select(A, B),
  });
  const frame = frameFor(scene, select(A, B));
  const anchor = frame.corners.nw;
  const dragged = frame.corners.se;
  const target = { x: dragged.x + 2, y: dragged.y };
  pointerAt('down', dragged.x, dragged.y);
  pointerAt('move', target.x, target.y, shiftKey ? { shiftKey: true } : {});
  pointerAt('up', target.x, target.y);
  expect(onChange).toHaveBeenCalledTimes(1);
  return {
    scene,
    next: onChange.mock.calls[0][0] as SceneRecord,
    anchor,
    dragged,
    target,
  };
}

describe('SceneCanvas: resize группы', () => {
  it('без Shift: мировые оси, M_i′ = D ∘ M_i, повёрнутый участник получает shear', () => {
    const { scene, next, anchor, dragged, target } = dragShearGroupCorner();
    const rawX = (target.x - anchor.x) / (dragged.x - anchor.x);
    const rawY = (target.y - anchor.y) / (dragged.y - anchor.y);
    expect(rawY).toBeCloseTo(1, 6);
    // Сырой D (перенос не округлён) — им ядро умножает матрицу участника;
    // в запись B попадает его округлённая версия.
    const rawD = scaleAboutMatrix(anchor, rawX, rawY);
    const D = roundMatrix(rawD);
    const originalA = primitiveOf(scene, A);
    const nextA = primitiveOf(next, A);
    const nextB = primitiveOf(next, B);
    // B без матрицы — получает чистый D; A — D ∘ M_A. Оракул D сверяется с
    // запасом 1e-5: точка указателя проходит roundtrip client→cell.
    nextB.matrix!.forEach((value, index) =>
      expect(value).toBeCloseTo(D[index], 5),
    );
    expectMatrix(nextA.matrix, compose(rawD, originalA.matrix!));
    // Shear: b/d (повёрнутая часть) не масштабируются, a/c — масштабируются.
    expect(nextA.matrix![1]).toBeCloseTo(originalA.matrix![1], 6);
    expect(nextA.matrix![3]).toBeCloseTo(originalA.matrix![3], 6);
    expect(nextA.matrix![0] / originalA.matrix![0]).toBeCloseTo(rawX, 5);
    expect(nextA.groupId).toBe(GROUP_ID);
    expect(nextB.groupId).toBe(GROUP_ID);
    expect(sceneWithinWorldBounds(next)).toBe(true);
  });

  it('Shift: один масштаб по осям, shear у повёрнутого участника не появляется', () => {
    const { scene, next, anchor, dragged, target } = dragShearGroupCorner(true);
    const factor = (target.x - anchor.x) / (dragged.x - anchor.x);
    const rawD = scaleAboutMatrix(anchor, factor, factor);
    const expectedD = roundMatrix(rawD);
    const nextA = primitiveOf(next, A);
    const nextB = primitiveOf(next, B);
    nextB.matrix!.forEach((value, index) =>
      expect(value).toBeCloseTo(expectedD[index], 5),
    );
    expectMatrix(nextA.matrix, compose(rawD, primitiveOf(scene, A).matrix!));
    // Равномерный масштаб сохраняет ортогональность столбцов: shear нет.
    const [a, b, c, d] = nextA.matrix!;
    expect(a * c + b * d).toBeCloseTo(0, 5);
    expect(nextA.groupId).toBe(GROUP_ID);
    expect(nextB.groupId).toBe(GROUP_ID);
    expect(sceneWithinWorldBounds(next)).toBe(true);
  });

  it('у правого края: невалидный ход останавливает жест на последнем валидном', () => {
    const scene = edgeGroupScene();
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A, B),
    });
    const frame = frameFor(scene, select(A, B));
    const start = frame.corners.se;
    expect(start).toEqual({ x: 22, y: 4 });
    pointerAt('down', start.x, start.y);
    pointerAt('move', 23, 4);
    // Валидный кадр: группа 18…23 × 2…4.
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('720,80 920,80 920,160 720,160');
    // (26, 4) выводит группу за холст: превью остаётся на последнем валидном.
    pointerAt('move', 26, 4);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('720,80 920,80 920,160 720,160');
    expect(onChange).not.toHaveBeenCalled();
    pointerAt('up', 26, 4);
    expect(onChange).toHaveBeenCalledTimes(1);

    const next = onChange.mock.calls[0][0] as SceneRecord;
    const expected = scaleAbout({ x: 18, y: 2 }, 1.25, 1);
    expectMatrix(primitiveOf(next, A).matrix, expected);
    expectMatrix(primitiveOf(next, B).matrix, expected);
    expect(sceneWithinWorldBounds(next)).toBe(true);
    expect(primitiveOf(next, A).groupId).toBe(GROUP_ID);
  });
});

describe('SceneCanvas: отмена resize и тач-допуск', () => {
  it('Escape и pointercancel отменяют resize без onChange и возвращают рамку', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const first = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 6, 6);
    pointerAt('move', 8, 8);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 320,80 320,320 80,320');
    pressEscape();
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 240,80 240,240 80,240');
    pointerAt('up', 8, 8);
    expect(first.onChange).not.toHaveBeenCalled();
    cleanup();

    const second = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 6, 6);
    pointerAt('move', 8, 8);
    pointerAt('cancel', 8, 8);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 240,80 240,240 80,240');
    pointerAt('up', 8, 8);
    expect(second.onChange).not.toHaveBeenCalled();
  });

  it('тач получает увеличенный допуск ручки, мышь — нет', () => {
    const scene = sceneWith(rect(A, 10, 10, 4, 4));
    // Мышь: 0.5 клетки от угла — мимо ручки (допуск 0.45), уходит в рамку.
    const mouse = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 9.5, 10, { pointerType: 'mouse' });
    pointerAt('move', 8.5, 10, { pointerType: 'mouse' });
    pointerAt('up', 8.5, 10, { pointerType: 'mouse' });
    expect(mouse.onChange).not.toHaveBeenCalled();
    expect(mouse.onSelect).toHaveBeenCalled();
    cleanup();

    // Палец: тот же промах 0.5 попадает в ручку nw (допуск 0.6) и тянет угол.
    const touch = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 9.5, 10, { pointerType: 'touch' });
    pointerAt('move', 8.5, 10, { pointerType: 'touch' });
    pointerAt('up', 8.5, 10, { pointerType: 'touch' });
    expect(touch.onChange).toHaveBeenCalledTimes(1);
    expect(
      primitiveOf(touch.onChange.mock.calls[0][0] as SceneRecord, A),
    ).toMatchObject({ x: 9, y: 10, w: 5, h: 4 });
    expect(touch.onSelect).not.toHaveBeenCalled();
  });
});
