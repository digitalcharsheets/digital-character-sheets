import { describe, expect, it } from 'vitest';

import {
  groupSelectionFlags,
  isMixedSelection,
  resolveGroupedMarqueeSelection,
} from '@/components/scene/scene-group-selection';
import {
  canSelectTokenGroup,
  expandSelectionToSelectedTokenGroups,
  sameSelection,
  selectedTokenGroup,
  toggleTokenGroupInSelection,
  tokenClickSelection,
} from '@/components/scene/scene-token-group-selection';
import {
  groupTokens,
  selectionFromIds,
  type SceneSelection,
} from '@/lib/scene';

import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  RECT_A,
  RECT_B,
  RECT_SELECTION,
  SINGLE_T1,
  T1,
  T2,
  T3,
  T4,
  TOKEN_GROUP_ID,
} from '@tests/support/scene-token-group-ui';

/**
 * ─── LANDMARK: SCENE TOKEN GROUP SELECTION ────────────────────────────────
 * Семантика токен-групп без DOM: инспектор и меню получают состав группы,
 * клик по одиночному токену выбирает группу, Ctrl/Alt — одиночный, Shift
 * переключает группу (Ctrl+Shift — токен), рамка расширяет задетых до групп,
 * «Выбрать группу» расширяет частичное выделение. Жесты стопки и drag — в
 * `scene-token-group-press.test.ts`.
 */

describe('selectedTokenGroup и «Выбрать группу»', () => {
  it('одиночный участник и полный состав дают одну группу с complete', () => {
    expect(selectedTokenGroup(GROUPED_SCENE, SINGLE_T1)).toMatchObject({
      groupId: TOKEN_GROUP_ID,
      complete: false,
    });
    expect(
      selectedTokenGroup(GROUPED_SCENE, SINGLE_T1)?.members.map((t) => t.id),
    ).toEqual([T1.id, T2.id]);
    expect(selectedTokenGroup(GROUPED_SCENE, GROUP_SELECTION)).toMatchObject({
      groupId: TOKEN_GROUP_ID,
      complete: true,
    });
    // Примитивы в смешанном выделении не мешают показать группу токенов.
    expect(
      selectedTokenGroup(GROUPED_SCENE, selectionFromIds([RECT_A.id], [T1.id])),
    ).toMatchObject({ groupId: TOKEN_GROUP_ID, complete: false });
  });

  it('токен вне группы, разные группы и пустое выделение — null', () => {
    expect(
      selectedTokenGroup(GROUPED_SCENE, { kind: 'token', id: T3.id }),
    ).toBeNull();
    expect(selectedTokenGroup(GROUPED_SCENE, null)).toBeNull();
    expect(selectedTokenGroup(GROUPED_SCENE, RECT_SELECTION)).toBeNull();
    const otherGroup = groupTokens(GROUPED_SCENE, [T3.id, T4.id])!;
    expect(
      selectedTokenGroup(otherGroup, selectionFromIds([], [T1.id, T3.id])),
    ).toBeNull();
  });

  it('canSelectTokenGroup истинно только когда расширение что-то добавляет', () => {
    expect(canSelectTokenGroup(GROUPED_SCENE, SINGLE_T1)).toBe(true);
    expect(canSelectTokenGroup(GROUPED_SCENE, GROUP_SELECTION)).toBe(false);
    expect(
      canSelectTokenGroup(GROUPED_SCENE, { kind: 'token', id: T3.id }),
    ).toBe(false);
    expect(canSelectTokenGroup(GROUPED_SCENE, null)).toBe(false);
    expect(canSelectTokenGroup(GROUPED_SCENE, RECT_SELECTION)).toBe(false);
    expect(
      canSelectTokenGroup(
        GROUPED_SCENE,
        selectionFromIds([RECT_A.id], [T1.id]),
      ),
    ).toBe(true);
  });

  it('expandSelectionToSelectedTokenGroups расширяет только токены', () => {
    expect(
      expandSelectionToSelectedTokenGroups(
        GROUPED_SCENE,
        selectionFromIds([RECT_A.id], [T1.id]),
      ),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T1.id, T2.id],
    });
    const already = GROUP_SELECTION;
    expect(expandSelectionToSelectedTokenGroups(GROUPED_SCENE, already)).toBe(
      already,
    );
  });
});

describe('клик и Shift-клик по токенам', () => {
  it('обычный клик берёт группу, single (Ctrl/Alt) — только токен', () => {
    expect(tokenClickSelection(GROUPED_SCENE, T1.id)).toEqual(GROUP_SELECTION);
    expect(tokenClickSelection(GROUPED_SCENE, T1.id, true)).toEqual(SINGLE_T1);
    expect(tokenClickSelection(GROUPED_SCENE, T3.id)).toEqual({
      kind: 'token',
      id: T3.id,
    });
  });

  it('Shift переключает группу целиком и сохраняет фигуры', () => {
    expect(
      toggleTokenGroupInSelection(GROUPED_SCENE, RECT_SELECTION, T1.id),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T1.id, T2.id],
    });
    expect(
      toggleTokenGroupInSelection(GROUPED_SCENE, GROUP_SELECTION, T2.id),
    ).toBeNull();
    expect(
      toggleTokenGroupInSelection(GROUPED_SCENE, GROUP_SELECTION, T2.id, true),
    ).toEqual({ kind: 'token', id: T1.id });
    expect(
      toggleTokenGroupInSelection(GROUPED_SCENE, RECT_SELECTION, T3.id),
    ).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T3.id],
    });
  });

  it('sameSelection сравнивает состав независимо от порядка и вида', () => {
    expect(sameSelection(GROUP_SELECTION, { ...GROUP_SELECTION })).toBe(true);
    expect(
      sameSelection(GROUP_SELECTION, selectionFromIds([], [T2.id, T1.id])),
    ).toBe(true);
    expect(sameSelection(SINGLE_T1, GROUP_SELECTION)).toBe(false);
    expect(sameSelection(null, null)).toBe(true);
    expect(sameSelection(null, SINGLE_T1)).toBe(false);
  });
});

describe('groupSelectionFlags: фигуры, токены и смешанный выбор', () => {
  it('токены: ≥2 несгруппированных — можно группировать', () => {
    const selection = selectionFromIds([], [T3.id, T4.id]);
    expect(groupSelectionFlags(GROUPED_SCENE, selection)).toEqual({
      canGroup: true,
      canUngroup: false,
    });
  });

  it('полная токен-группа: группировка no-op, разгруппировка доступна', () => {
    expect(groupSelectionFlags(GROUPED_SCENE, GROUP_SELECTION)).toEqual({
      canGroup: false,
      canUngroup: true,
    });
  });

  it('одиночный участник и частичная группа', () => {
    expect(groupSelectionFlags(GROUPED_SCENE, SINGLE_T1)).toEqual({
      canGroup: false,
      canUngroup: true,
    });
    // T1+T2 — группа, T3 вне неё: перегруппировка возможна.
    expect(
      groupSelectionFlags(
        GROUPED_SCENE,
        selectionFromIds([], [T1.id, T2.id, T3.id]),
      ),
    ).toEqual({ canGroup: true, canUngroup: true });
    expect(
      groupSelectionFlags(GROUPED_SCENE, { kind: 'token', id: T3.id }),
    ).toEqual({ canGroup: false, canUngroup: false });
  });

  it('смешанный выбор (фигуры + токены) — отказ для обеих операций', () => {
    const mixed = selectionFromIds([RECT_A.id, RECT_B.id], [T1.id]);
    expect(isMixedSelection(mixed)).toBe(true);
    expect(groupSelectionFlags(GROUPED_SCENE, mixed)).toEqual({
      canGroup: false,
      canUngroup: false,
    });
    expect(isMixedSelection(GROUP_SELECTION)).toBe(false);
    expect(isMixedSelection(RECT_SELECTION)).toBe(false);
    expect(isMixedSelection(selectionFromIds([], [T1.id, T2.id]))).toBe(false);
  });

  it('поведение фигур не изменилось', () => {
    expect(
      groupSelectionFlags(GROUPED_SCENE, {
        kind: 'primitive',
        ids: [RECT_A.id, RECT_B.id],
      }),
    ).toEqual({ canGroup: true, canUngroup: false });
  });
});

describe('рамка с токен-группами', () => {
  it('задетый участник расширяется до полной группы', () => {
    // Рамка ловит только T1 (1..2 × 1..2): T2 (3..4) снаружи.
    const selection = resolveGroupedMarqueeSelection(GROUPED_SCENE, null, {
      start: { x: 0.5, y: 0.5 },
      current: { x: 2, y: 2 },
    });
    expect(selection).toEqual(GROUP_SELECTION);
  });

  it('Shift добавляет группу к фигуре, Alt вычитает группу', () => {
    const added = resolveGroupedMarqueeSelection(
      GROUPED_SCENE,
      RECT_SELECTION,
      { start: { x: 0.5, y: 0.5 }, current: { x: 2, y: 2 } },
      { shiftKey: true },
    );
    expect(added).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T1.id, T2.id],
    });
    const removed = resolveGroupedMarqueeSelection(
      GROUPED_SCENE,
      selectionFromIds([RECT_A.id], [T1.id, T2.id]),
      { start: { x: 0.5, y: 0.5 }, current: { x: 2, y: 2 } },
      { altKey: true },
    );
    expect(removed).toEqual(RECT_SELECTION);
  });

  it('рамка, задевшая фигуру и токен, даёт mixed с полной группой', () => {
    const selection: SceneSelection = resolveGroupedMarqueeSelection(
      GROUPED_SCENE,
      null,
      { start: { x: 0.5, y: 0.5 }, current: { x: 4, y: 8 } },
    );
    expect(selection).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T1.id, T2.id],
    });
  });
});
