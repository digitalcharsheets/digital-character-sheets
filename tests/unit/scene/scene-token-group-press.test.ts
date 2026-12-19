import { describe, expect, it } from 'vitest';

import {
  planTokenPress,
  type TokenPressModifiers,
} from '@/components/scene/scene-token-stack';
import type { SceneRecord, SceneSelection } from '@/lib/scene';

import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  PLAIN_MODIFIERS,
  SINGLE_T1,
  T1,
  T2,
  T3,
} from '@tests/support/scene-token-group-ui';

/**
 * ─── LANDMARK: SCENE TOKEN GROUP PRESS ────────────────────────────────────
 * `planTokenPress` и `tokenPress` для групп и стопки: одиночный клик по
 * участнику выбирает группу, Ctrl/Meta и Alt — один токен, Shift переключает
 * группу (Ctrl+Shift — токен); в стопке обычный клик и Alt перебирают
 * одиночные токены, Ctrl/Meta — одиночный без цикла, выбранная группа не
 * сужается. `tokenPress` решает, что тянется: группа целиком или один токен.
 */

function plan(
  selection: SceneSelection,
  modifiers: Partial<TokenPressModifiers> = {},
  point = { x: 1.5, y: 1.5 },
) {
  return planTokenPress(GROUPED_SCENE, point, selection, {
    ...PLAIN_MODIFIERS,
    ...modifiers,
  });
}

describe('planTokenPress: одиночный токен и группа', () => {
  const POINT_T1 = { x: 1.5, y: 1.5 };

  it('обычный клик по одиночному участнику выбирает группу и тянет её', () => {
    const a = plan(null, {}, POINT_T1)!;
    expect(a).toMatchObject({
      pressSelection: GROUP_SELECTION,
      clickSelection: GROUP_SELECTION,
      toggle: false,
    });
    expect(a.press.id).toBe(T1.id);
    expect(a.click?.id).toBe(T1.id);

    const b = plan(SINGLE_T1, {}, POINT_T1)!;
    expect(b.pressSelection).toEqual(GROUP_SELECTION);
    expect(b.clickSelection).toEqual(GROUP_SELECTION);
  });

  it('Ctrl/Meta и Alt по одиночному участнику — только этот токен', () => {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey'] as const) {
      const result = plan(GROUP_SELECTION, { [modifier]: true }, POINT_T1)!;
      expect(result.pressSelection, modifier).toEqual(SINGLE_T1);
      expect(result.press.id, modifier).toBe(T1.id);
    }
    for (const modifier of ['ctrlKey', 'metaKey'] as const) {
      const ctrl = plan(GROUP_SELECTION, { [modifier]: true }, POINT_T1)!;
      expect(ctrl.click, modifier).toBeNull();
      expect(ctrl.clickSelection, modifier).toBeNull();
    }
    const alt = plan(GROUP_SELECTION, { altKey: true }, POINT_T1)!;
    expect(alt.clickSelection).toEqual(SINGLE_T1);
    const ctrlFromNull = plan(null, { ctrlKey: true }, POINT_T1)!;
    expect(ctrlFromNull.click).toBeNull();
    expect(ctrlFromNull.clickSelection).toBeNull();
  });

  it('Shift переключает группу, Ctrl+Shift — только токен', () => {
    const shift = plan(null, { shiftKey: true }, POINT_T1)!;
    expect(shift).toMatchObject({
      pressSelection: GROUP_SELECTION,
      click: null,
      clickSelection: null,
      toggle: true,
    });
    const shiftAgain = plan(GROUP_SELECTION, { shiftKey: true }, POINT_T1)!;
    expect(shiftAgain.pressSelection).toBeNull();
    // Ctrl+Shift по участнику полной группы снимает только его.
    const ctrlShift = plan(
      GROUP_SELECTION,
      { shiftKey: true, ctrlKey: true },
      POINT_T1,
    )!;
    expect(ctrlShift.pressSelection).toEqual({ kind: 'token', id: T2.id });
    expect(ctrlShift.toggle).toBe(true);
    const ctrlShiftAdd = plan(
      null,
      { shiftKey: true, ctrlKey: true },
      POINT_T1,
    )!;
    expect(ctrlShiftAdd.pressSelection).toEqual(SINGLE_T1);
  });

  it('одиночный токен вне группы остаётся одиночным', () => {
    const point = { x: 5.5, y: 1.5 };
    const plain = plan(null, {}, point)!;
    expect(plain.pressSelection).toEqual({ kind: 'token', id: T3.id });
    expect(plain.clickSelection).toEqual({ kind: 'token', id: T3.id });
    const shift = plan(null, { shiftKey: true }, point)!;
    expect(shift.pressSelection).toEqual({ kind: 'token', id: T3.id });
    expect(shift.toggle).toBe(true);
  });
});

describe('planTokenPress: стопка с токен-группой', () => {
  // T1 и T2 (одна группа) совмещены в (1,1): под курсором два токена одной
  // группы; верхний — T2 (по id выше), T3 остаётся одиночным.
  const STACK_SCENE: SceneRecord = {
    ...GROUPED_SCENE,
    tokens: GROUPED_SCENE.tokens.map((token) =>
      token.id === T2.id ? { ...token, x: 1, y: 1 } : token,
    ),
  };
  const POINT = { x: 1.5, y: 1.5 };
  const planStack = (
    selection: SceneSelection,
    modifiers: Partial<TokenPressModifiers> = {},
  ) =>
    planTokenPress(STACK_SCENE, POINT, selection, {
      ...PLAIN_MODIFIERS,
      ...modifiers,
    });
  const top = planStack(null)!.candidates[0];

  it('обычный клик в стопке перебирает одиночные токены, Alt — следующий', () => {
    const plain = planStack(null)!;
    expect(plain.candidates.map((t) => t.id)).toEqual([T2.id, T1.id]);
    expect(plain.pressSelection).toEqual({ kind: 'token', id: T2.id });
    expect(plain.clickSelection).toEqual({ kind: 'token', id: T2.id });

    const next = planStack({ kind: 'token', id: T2.id })!;
    expect(next.click?.id).toBe(T1.id);
    expect(next.clickSelection).toEqual({ kind: 'token', id: T1.id });

    const alt = planStack({ kind: 'token', id: T2.id }, { altKey: true })!;
    expect(alt.pressSelection).toEqual({ kind: 'token', id: T1.id });
    expect(alt.clickSelection).toEqual({ kind: 'token', id: T1.id });
  });

  it('Ctrl/Cmd в стопке — одиночный верхний токен без перебора', () => {
    const ctrl = planStack({ kind: 'token', id: T1.id }, { ctrlKey: true })!;
    expect(ctrl.pressSelection).toEqual({ kind: 'token', id: top.id });
    expect(ctrl.click).toBeNull();
    expect(ctrl.clickSelection).toBeNull();
  });

  it('Shift в стопке переключает группу верхнего токена', () => {
    const shift = planStack(null, { shiftKey: true })!;
    expect(shift.press.id).toBe(top.id);
    expect(shift.pressSelection).toEqual(GROUP_SELECTION);
    expect(shift.toggle).toBe(true);
  });

  it('выбранная группа не сужается обычным кликом по стопке', () => {
    const result = planStack(GROUP_SELECTION)!;
    expect(result.pressSelection).toEqual(GROUP_SELECTION);
    expect(result.click).toBeNull();
    expect(result.clickSelection).toBeNull();
  });
});
