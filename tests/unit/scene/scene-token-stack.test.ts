import { describe, expect, it } from 'vitest';

import {
  planTokenPress,
  tokensAtPoint,
  type TokenPressModifiers,
} from '@/components/scene/scene-token-stack';
import type { SceneSelection, SceneToken } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE TOKEN STACK ──────────────────────────────────────────
 * Стопка перекрытых токенов: `tokensAtPoint` отдаёт их сверху вниз, обычный
 * клик перебирает по кругу, Alt+клик всегда идёт дальше, Shift/Ctrl и
 * групповой выбор стопку не перебирают. Drag при этом тянет выбранный токен,
 * если он в стопке.
 */

function token(
  id: string,
  x: number,
  y: number,
  size: 1 | 2 | 3 = 1,
): SceneToken {
  return {
    id,
    kind: 'enemy',
    label: id,
    x,
    y,
    size,
    visible: true,
    showHp: false,
  };
}

/**
 * Три перекрытых токена. Массив задан в порядке отрисовки (снизу вверх), а
 * глубина `y+size` и `x+size/2` совпадает с порядком массива, поэтому
 * «верхний» одинаков и для обратного порядка массива, и для сортировки по
 * глубине: тест не зависит от того, кто именно считает стопку.
 */
const BACK = token('tk_back', 4, 4);
const MID = token('tk_mid', 4.5, 4);
const FRONT = token('tk_front', 4, 4.5);
const STACK_SCENE = makeTestScene({ tokens: [BACK, MID, FRONT] });
const STACK_POINT = { x: 4.75, y: 4.75 };
const ALONE = token('tk_alone', 12, 10, 2);
const ALONE_SCENE = makeTestScene({ tokens: [BACK, MID, FRONT, ALONE] });
const PLAIN: TokenPressModifiers = {
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
};

function selectionOf(id: string): SceneSelection {
  return { kind: 'token', id };
}

describe('tokensAtPoint: порядок и границы', () => {
  it('возвращает токены под точкой сверху вниз', () => {
    expect(tokensAtPoint(STACK_SCENE, STACK_POINT).map((t) => t.id)).toEqual([
      'tk_front',
      'tk_mid',
      'tk_back',
    ]);
  });

  it('учитывает размер токена и включительные края', () => {
    expect(tokensAtPoint(ALONE_SCENE, { x: 11.5, y: 11.5 })).toHaveLength(0);
    expect(
      tokensAtPoint(ALONE_SCENE, { x: 13.5, y: 11.5 }).map((t) => t.id),
    ).toEqual(['tk_alone']);
    // Левый верхний угол и правый нижний край входят в прямоугольник.
    expect(
      tokensAtPoint(ALONE_SCENE, { x: 12, y: 10 }).map((t) => t.id),
    ).toContain('tk_alone');
    expect(
      tokensAtPoint(ALONE_SCENE, { x: 14, y: 12 }).map((t) => t.id),
    ).toEqual(['tk_alone']);
    // На границе двух соседей верхний — тот, что глубже/правее.
    expect(tokensAtPoint(STACK_SCENE, { x: 5, y: 4 }).map((t) => t.id)).toEqual(
      ['tk_mid', 'tk_back'],
    );
  });

  it('в пустом месте стопка пуста', () => {
    expect(tokensAtPoint(STACK_SCENE, { x: 20, y: 20 })).toEqual([]);
    expect(tokensAtPoint(makeTestScene(), STACK_POINT)).toEqual([]);
  });
});

describe('planTokenPress: обычный клик перебирает стопку по кругу', () => {
  it('первый клик выбирает верхний, следующие — по кругу', () => {
    const fromTop = planTokenPress(STACK_SCENE, STACK_POINT, null, PLAIN)!;
    expect(fromTop.press.id).toBe('tk_front');
    expect(fromTop.click?.id).toBe('tk_front');

    const fromFront = planTokenPress(
      STACK_SCENE,
      STACK_POINT,
      selectionOf('tk_front'),
      PLAIN,
    )!;
    expect(fromFront.press.id).toBe('tk_front');
    expect(fromFront.click?.id).toBe('tk_mid');

    const fromMid = planTokenPress(
      STACK_SCENE,
      STACK_POINT,
      selectionOf('tk_mid'),
      PLAIN,
    )!;
    expect(fromMid.press.id).toBe('tk_mid');
    expect(fromMid.click?.id).toBe('tk_back');

    const fromBack = planTokenPress(
      STACK_SCENE,
      STACK_POINT,
      selectionOf('tk_back'),
      PLAIN,
    )!;
    expect(fromBack.press.id).toBe('tk_back');
    expect(fromBack.click?.id).toBe('tk_front');
  });

  it('выбор вне стопки сбрасывает цикл на верхний токен', () => {
    const plan = planTokenPress(
      STACK_SCENE,
      STACK_POINT,
      selectionOf('tk_alone'),
      PLAIN,
    )!;
    expect(plan.press.id).toBe('tk_front');
    expect(plan.click?.id).toBe('tk_front');
  });

  it('одиночный токен выбирается без цикла', () => {
    const point = { x: 13, y: 11 };
    for (const selection of [null, selectionOf('tk_alone')]) {
      const plan = planTokenPress(ALONE_SCENE, point, selection, PLAIN)!;
      expect(plan.press.id).toBe('tk_alone');
      expect(plan.click?.id).toBe('tk_alone');
    }
  });

  it('пустое место — не токен', () => {
    expect(
      planTokenPress(STACK_SCENE, { x: 20, y: 20 }, null, PLAIN),
    ).toBeNull();
  });
});

describe('planTokenPress: Alt, Shift и групповая выборка', () => {
  it('Alt+клик всегда идёт к следующему токену', () => {
    const alt = { ...PLAIN, altKey: true };
    const cases: Array<[SceneSelection, string]> = [
      [selectionOf('tk_front'), 'tk_mid'],
      [selectionOf('tk_mid'), 'tk_back'],
      [selectionOf('tk_back'), 'tk_front'],
    ];
    for (const [selection, expected] of cases) {
      const plan = planTokenPress(STACK_SCENE, STACK_POINT, selection, alt)!;
      expect(plan.press.id, expected).toBe(expected);
      expect(plan.click?.id, expected).toBe(expected);
    }
  });

  it('Alt+клик без выбранного в стопке идёт за верхний токен, а не на верхний', () => {
    const alt = { ...PLAIN, altKey: true };
    for (const selection of [null, selectionOf('tk_alone')]) {
      const plan = planTokenPress(STACK_SCENE, STACK_POINT, selection, alt)!;
      expect(plan.press.id).toBe('tk_mid');
      expect(plan.click?.id).toBe('tk_mid');
    }
  });

  it('Alt+клик по одиночному токену остаётся этим токеном', () => {
    const alt = { ...PLAIN, altKey: true };
    const plan = planTokenPress(
      ALONE_SCENE,
      { x: 13, y: 11 },
      selectionOf('tk_front'),
      alt,
    )!;
    expect(plan.press.id).toBe('tk_alone');
    expect(plan.click?.id).toBe('tk_alone');
  });

  it('Shift+клик не перебирает стопку: выбор решает toggle в pressToken', () => {
    const shift = { ...PLAIN, shiftKey: true };
    const plan = planTokenPress(
      STACK_SCENE,
      STACK_POINT,
      selectionOf('tk_front'),
      shift,
    )!;
    expect(plan.press.id).toBe('tk_front');
    expect(plan.click).toBeNull();
  });

  it('Ctrl/Meta+клик не перебирает стопку', () => {
    for (const modifier of ['ctrlKey', 'metaKey'] as const) {
      const plan = planTokenPress(
        STACK_SCENE,
        STACK_POINT,
        selectionOf('tk_front'),
        { ...PLAIN, [modifier]: true },
      )!;
      expect(plan.press.id).toBe('tk_front');
      expect(plan.click).toBeNull();
    }
  });

  it('групповая выборка не рушится обычным кликом по стопке', () => {
    const group: SceneSelection = {
      kind: 'mixed',
      primitiveIds: ['sp_1'],
      tokenIds: ['tk_front', 'tk_mid'],
    };
    const plan = planTokenPress(STACK_SCENE, STACK_POINT, group, PLAIN)!;
    expect(plan.press.id).toBe('tk_front');
    expect(plan.click).toBeNull();
  });

  it('Alt в группе всё же перебирает стопку от выбранного в ней токена', () => {
    const group: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: ['tk_back', 'tk_mid'],
    };
    const plan = planTokenPress(STACK_SCENE, STACK_POINT, group, {
      ...PLAIN,
      altKey: true,
    })!;
    // Верхний выбранный в стопке — mid, следующий за ним — back.
    expect(plan.press.id).toBe('tk_back');
    expect(plan.click?.id).toBe('tk_back');
  });
});

describe('тач-допуск: касание рядом с токеном', () => {
  it('без допуска промахивается, с допуском берёт ближайший токен', () => {
    // ALONE: квадрат 2×2 в (12,10)–(14,12). Точка (14.5, 11) — в 0.5 клетки.
    const near = { x: 14.5, y: 11 };
    expect(planTokenPress(ALONE_SCENE, near, null, PLAIN)).toBeNull();
    expect(planTokenPress(ALONE_SCENE, near, null, PLAIN, 0)).toBeNull();
    const plan = planTokenPress(ALONE_SCENE, near, null, PLAIN, 0.75)!;
    expect(plan.press.id).toBe('tk_alone');
    expect(plan.pressSelection).toEqual({ kind: 'token', id: 'tk_alone' });
    // Ровно на границе допуска — ещё попадание, дальше — промах.
    expect(
      planTokenPress(ALONE_SCENE, { x: 14.75, y: 11 }, null, PLAIN, 0.75)!.press
        .id,
    ).toBe('tk_alone');
    expect(
      planTokenPress(ALONE_SCENE, { x: 14.9, y: 11 }, null, PLAIN, 0.75),
    ).toBeNull();
    // Точное попадание важнее соседнего: центр ALONE — по-прежнему ALONE.
    expect(
      planTokenPress(ALONE_SCENE, { x: 13.5, y: 11.5 }, null, PLAIN, 0.75)!
        .press.id,
    ).toBe('tk_alone');
    // Из стопки ближайший — MID (0.8 клетки; FRONT/BACK — 1.3).
    expect(
      planTokenPress(STACK_SCENE, { x: 6.3, y: 4.5 }, null, PLAIN, 1)!.press.id,
    ).toBe('tk_mid');
  });
});
