import { describe, expect, it } from 'vitest';

import {
  advanceTransformDrag,
  beginTransformDrag,
  finishTransformDrag,
  isTransformDrag,
  nextTransformPreview,
} from '@/components/scene/scene-canvas-transform';
import { transformTarget, type SceneRecord } from '@/lib/scene';

import {
  compose,
  frameFor,
  orbit,
  rotationAbout,
  scaleAbout,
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

/**
 * ─── LANDMARK: SCENE TRANSFORM GESTURES ───────────────────────────────────
 * Чистая логика жестов без DOM: расчёт кадров rotate/resize от сцены на
 * старте жеста, Shift (15° / равномерно), останов у границы холста и итог
 * жеста для одного `onChange`. Hit-test ручек и гейтинг оверлея — в
 * `scene-editor-canvas-transform-overlay`.
 */

function rotateScene(): SceneRecord {
  return sceneWith(rect(A, 2, 2, 4, 4));
}

function bottomEdgeScene(): SceneRecord {
  return sceneWith(rect(A, 2, 14.5, 4, 1));
}

describe('rotate: кадры жеста, Shift, сброс и останов', () => {
  it('90° вокруг центра: матрица, принятый кадр и один итог', () => {
    const scene = rotateScene();
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const start = frame.rotateHandle;
    const drag = beginTransformDrag(
      scene,
      transformTarget(scene, selection)!,
      frame,
      start,
      'rotate',
    );
    expect(isTransformDrag(drag)).toBe(true);
    expect(finishTransformDrag(drag, null)).toBeNull();
    expect(finishTransformDrag(drag, scene)).toBeNull();

    const target = orbit(frame.center, start, 90);
    const result = nextTransformPreview(drag, target);
    expect(result.accepted).toBe(true);
    expect(result.reset).toBe(false);
    expect(result.snapDegrees).toBeUndefined();
    expect(result.angle).toBeCloseTo(90, 6);
    // Прямоугольник 2…6 × 2…6, центр (4, 4): D = T(P)·R(90°)·T(−P).
    expectMatrix(primitiveOf(result.preview, A).matrix, [0, 1, -1, 0, 8, 0]);
    expect(finishTransformDrag(drag, result.preview)).toBe(result.preview);

    const advanced = advanceTransformDrag(drag, result);
    expect(advanced.current).toBe(result.preview);
    expect(advanced.angle).toBeCloseTo(90, 6);
  });

  it('Shift даёт шаг 15° от начала; snap:false — свободный угол', () => {
    const scene = rotateScene();
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const start = frame.rotateHandle;
    const drag = beginTransformDrag(
      scene,
      transformTarget(scene, selection)!,
      frame,
      start,
      'rotate',
    );
    const free = nextTransformPreview(drag, orbit(frame.center, start, 22));
    expect(free.angle).toBeCloseTo(22, 6);
    expect(free.snapDegrees).toBeUndefined();

    const snapped = nextTransformPreview(drag, orbit(frame.center, start, 22), {
      shift: true,
    });
    expect(snapped.snapDegrees).toBe(15);
    expect(snapped.angle).toBe(15);
    expectMatrix(
      primitiveOf(snapped.preview, A).matrix,
      rotationAbout(frame.center, 15),
    );

    const unsnapped = nextTransformPreview(
      drag,
      orbit(frame.center, start, 22),
      {
        shift: true,
        snap: false,
      },
    );
    expect(unsnapped.snapDegrees).toBeUndefined();
    expect(unsnapped.angle).toBeCloseTo(22, 6);
  });

  it('возврат к началу сбрасывает кадр, полный оборот — исходная сцена', () => {
    const scene = rotateScene();
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const start = frame.rotateHandle;
    const target = transformTarget(scene, selection)!;
    const drag = beginTransformDrag(scene, target, frame, start, 'rotate');

    const away = nextTransformPreview(drag, orbit(frame.center, start, 45));
    const advanced = advanceTransformDrag(drag, away);
    expect(advanced.current).toBe(away.preview);

    const back = nextTransformPreview(advanced, start);
    expect(back.preview).toBe(scene);
    expect(back.reset).toBe(true);
    expect(back.accepted).toBe(false);
    expect(back.angle).toBe(0);
    expect(advanceTransformDrag(advanced, back).current).toBeNull();

    const fullTurn = nextTransformPreview(
      drag,
      orbit(frame.center, start, 360),
    );
    expect(fullTurn.preview).toBe(scene);
    expect(fullTurn.reset).toBe(true);
  });

  it('у границы холста: невалидный ход останавливает жест на последнем валидном', () => {
    // Прямоугольник у нижнего края: 10° ещё в холсте, 30° уже выходит за низ.
    const scene = bottomEdgeScene();
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const start = frame.rotateHandle;
    const target = transformTarget(scene, selection)!;

    const rejectedFirst = nextTransformPreview(
      beginTransformDrag(scene, target, frame, start, 'rotate'),
      orbit(frame.center, start, 30),
    );
    expect(rejectedFirst.accepted).toBe(false);
    expect(rejectedFirst.reset).toBe(false);
    expect(rejectedFirst.preview).toBe(scene);
    expect(rejectedFirst.angle).toBeUndefined();
    expect(
      finishTransformDrag(
        beginTransformDrag(scene, target, frame, start, 'rotate'),
        rejectedFirst.preview,
      ),
    ).toBeNull();

    const first = beginTransformDrag(scene, target, frame, start, 'rotate');
    const valid = nextTransformPreview(first, orbit(frame.center, start, 10));
    expect(valid.accepted).toBe(true);
    expectMatrix(
      primitiveOf(valid.preview, A).matrix,
      rotationAbout(frame.center, 10),
    );
    const advanced = advanceTransformDrag(first, valid);

    const rejected = nextTransformPreview(
      advanced,
      orbit(frame.center, start, 30),
    );
    expect(rejected.accepted).toBe(false);
    expect(rejected.reset).toBe(false);
    expect(rejected.preview).toBe(advanced.current);
    expect(rejected.angle).toBeCloseTo(10, 6);
    expect(finishTransformDrag(advanced, rejected.preview)).toBe(
      advanced.current,
    );
  });
});

describe('resize: точка ручки, останов у границы и Shift', () => {
  it('нажатие мимо угла не даёт прыжка: точка считается от угла рамки', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const target = transformTarget(scene, selection)!;
    const corner = frame.corners.se;

    const exact = nextTransformPreview(
      beginTransformDrag(scene, target, frame, corner, 'se'),
      { x: 8, y: 8 },
    );
    expect(exact.accepted).toBe(true);
    expect(primitiveOf(exact.preview, A)).toMatchObject({
      x: 2,
      y: 2,
      w: 6,
      h: 6,
    });
    expect(primitiveOf(exact.preview, A).matrix).toBeUndefined();

    // Нажали на 0.3 клетки правее/ниже угла и сдвинули на те же 2 клетки:
    // результат тот же, что при точном нажатии на угол.
    const offCorner = { x: corner.x + 0.3, y: corner.y + 0.3 };
    const shifted = nextTransformPreview(
      beginTransformDrag(scene, target, frame, offCorner, 'se'),
      { x: corner.x + 2.3, y: corner.y + 2.3 },
    );
    expect(shifted.accepted).toBe(true);
    expect(primitiveOf(shifted.preview, A)).toMatchObject({
      x: 2,
      y: 2,
      w: 6,
      h: 6,
    });
  });

  it('клик по ручке без сдвига не меняет сцену и не даёт onChange', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const drag = beginTransformDrag(
      scene,
      transformTarget(scene, selection)!,
      frame,
      frame.corners.se,
      'se',
    );
    expect(isTransformDrag(drag)).toBe(true);
    const result = nextTransformPreview(drag, frame.corners.se);
    expect(result.preview).not.toBe(scene);
    // Содержимое совпало с исходным (снап вернул ту же геометрию) — onChange нет.
    expect(finishTransformDrag(drag, result.preview)).toBeNull();
  });

  it('группа у правого края: невалидный кадр не перезаписывает последний валидный', () => {
    const scene = sceneWith(
      { ...rect(A, 18, 2, 2, 2), groupId: 'grp_AAAAAAAAAA' },
      { ...rect(B, 20, 2, 2, 2), groupId: 'grp_AAAAAAAAAA' },
    );
    const selection = select(A, B);
    const frame = frameFor(scene, selection);
    const target = transformTarget(scene, selection)!;
    const drag = beginTransformDrag(
      scene,
      target,
      frame,
      frame.corners.se,
      'se',
    );

    // Валидный ход: se (22,4) → (23,4), масштаб x = 1.25 вокруг nw (18,2).
    const valid = nextTransformPreview(drag, { x: 23, y: 4 });
    expect(valid.accepted).toBe(true);
    const expected = scaleAbout({ x: 18, y: 2 }, 1.25, 1);
    expectMatrix(primitiveOf(valid.preview, A).matrix, expected);
    expectMatrix(primitiveOf(valid.preview, B).matrix, expected);
    const advanced = advanceTransformDrag(drag, valid);

    // (26,4) даёт x = 2 и выводит группу за холст (26 > 24) — останов.
    const rejected = nextTransformPreview(advanced, { x: 26, y: 4 });
    expect(rejected.accepted).toBe(false);
    expect(rejected.reset).toBe(false);
    expect(rejected.preview).toBe(advanced.current);
    expectMatrix(primitiveOf(rejected.preview, B).matrix, expected);
    expect(finishTransformDrag(advanced, rejected.preview)).toBe(
      advanced.current,
    );
  });

  it('Shift при resize группы — равномерный масштаб без shear', () => {
    const scene = sceneWith(
      { ...rect(A, 18, 2, 2, 2), groupId: 'grp_AAAAAAAAAA' },
      { ...rect(B, 20, 2, 2, 2), groupId: 'grp_AAAAAAAAAA' },
    );
    const selection = select(A, B);
    const frame = frameFor(scene, selection);
    const drag = beginTransformDrag(
      scene,
      transformTarget(scene, selection)!,
      frame,
      frame.corners.se,
      'se',
    );
    // Сырые масштабы 1.25 и 1 → Shift берёт отклонение по X: f = 1.25.
    const result = nextTransformPreview(drag, { x: 23, y: 4 }, { shift: true });
    expect(result.accepted).toBe(true);
    const expected = scaleAbout({ x: 18, y: 2 }, 1.25, 1.25);
    expectMatrix(primitiveOf(result.preview, A).matrix, expected);
    expectMatrix(primitiveOf(result.preview, B).matrix, expected);
  });

  it('композиция: resize поверх повёрнутого участника даёт ожидаемую матрицу', () => {
    const scene = sceneWith(
      rect(A, 2, 2, 4, 4, rotationAbout({ x: 4, y: 4 }, 90)),
    );
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const target = transformTarget(scene, selection)!;
    const drag = beginTransformDrag(
      scene,
      target,
      frame,
      frame.corners.ne,
      'ne',
    );
    // ne (6,6) → (8,6): в локальных осях это sx=1, sy=1.5 вокруг sw (2,6).
    const result = nextTransformPreview(drag, { x: 8, y: 6 });
    expect(result.accepted).toBe(true);
    const local = scaleAbout({ x: 2, y: 6 }, 1, 1.5);
    const expected = compose(primitiveOf(scene, A).matrix!, local);
    expectMatrix(primitiveOf(result.preview, A).matrix, expected);
    // Локальная геометрия не изменилась.
    expect(primitiveOf(result.preview, A)).toMatchObject({
      x: 2,
      y: 2,
      w: 4,
      h: 4,
    });
  });
});
