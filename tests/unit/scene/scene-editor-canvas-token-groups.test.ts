// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  RECT_A,
  SINGLE_T1,
  T1,
  T2,
  T3,
} from '@tests/support/scene-token-group-ui';
import {
  cleanupCanvasDom,
  click,
  installCanvasDom,
  pointer,
  renderTokenCanvas,
  selectedTokenCount,
} from '@tests/support/scene-token-groups-canvas';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS TOKEN GROUPS ──────────────────────────────────
 * Группы токенов в канвасе: одиночный клик выбирает группу, Ctrl/Cmd (и Alt)
 * — один токен, Shift переключает группу (Ctrl+Shift — токен), стопка
 * перебирает одиночные токены, рамка расширяет задетых до полных групп.
 * Drag, ручки и меню — в `scene-editor-canvas-token-groups-menu.test.ts`.
 * Фикстура — `GROUPED_SCENE` (T1+T2 в группе; T3/T4 и прямоугольники вне).
 */

beforeEach(() => {
  installCanvasDom();
});

afterEach(() => {
  cleanupCanvasDom();
});

/** T1 и T2 (одна группа) совмещены в (1,1); верхний в стопке — T2. */
const STACK_SCENE: SceneRecord = {
  ...GROUPED_SCENE,
  tokens: GROUPED_SCENE.tokens.map((token) =>
    token.id === T2.id ? { ...token, x: 1, y: 1 } : token,
  ),
};

describe('клик по токену и группе', () => {
  it('одиночный токен выбирает группу, Ctrl/Cmd и Alt — только его', () => {
    const first = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5);
    expect(first.onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);
    expect(selectedTokenCount()).toBe(2);

    cleanupCanvasDom();
    installCanvasDom();
    const ctrl = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5, { ctrlKey: true });
    expect(ctrl.onSelect).toHaveBeenLastCalledWith(SINGLE_T1);
    expect(selectedTokenCount()).toBe(1);

    cleanupCanvasDom();
    installCanvasDom();
    const alt = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5, { altKey: true });
    expect(alt.onSelect).toHaveBeenLastCalledWith(SINGLE_T1);

    cleanupCanvasDom();
    installCanvasDom();
    const meta = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5, { metaKey: true });
    expect(meta.onSelect).toHaveBeenLastCalledWith(SINGLE_T1);
  });

  it('Shift переключает группу целиком, Ctrl+Shift — отдельный токен', () => {
    const added = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5, { shiftKey: true });
    expect(added.onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);

    cleanupCanvasDom();
    installCanvasDom();
    const removed = renderTokenCanvas(GROUPED_SCENE, {
      initialSelection: GROUP_SELECTION,
    });
    click(1.5, 1.5, { shiftKey: true });
    expect(removed.onSelect).toHaveBeenLastCalledWith(null);

    cleanupCanvasDom();
    installCanvasDom();
    const single = renderTokenCanvas(GROUPED_SCENE);
    click(1.5, 1.5, { shiftKey: true, ctrlKey: true });
    expect(single.onSelect).toHaveBeenLastCalledWith(SINGLE_T1);

    cleanupCanvasDom();
    installCanvasDom();
    const plain = renderTokenCanvas(GROUPED_SCENE);
    click(5.5, 1.5, { shiftKey: true });
    expect(plain.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T3.id,
    });
  });

  it('Shift+клик по фигуре при выбранном токене даёт mixed-выбор', () => {
    const { onSelect } = renderTokenCanvas(GROUPED_SCENE, {
      initialSelection: { kind: 'token', id: T3.id },
    });
    click(2, 7, { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T3.id],
    });
  });
});

describe('стопка с токен-группой', () => {
  it('обычный клик и Alt перебирают одиночные токены, Ctrl — одиночный', () => {
    const plain = renderTokenCanvas(STACK_SCENE);
    click(1.5, 1.5);
    expect(plain.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T2.id,
    });
    expect(selectedTokenCount()).toBe(1);
    click(1.5, 1.5);
    expect(plain.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T1.id,
    });
    expect(plain.onSelect).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'mixed' }),
    );

    cleanupCanvasDom();
    installCanvasDom();
    const alt = renderTokenCanvas(STACK_SCENE);
    click(1.5, 1.5, { altKey: true });
    expect(alt.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T1.id,
    });

    cleanupCanvasDom();
    installCanvasDom();
    const ctrl = renderTokenCanvas(STACK_SCENE);
    click(1.5, 1.5, { ctrlKey: true });
    expect(ctrl.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T2.id,
    });
  });

  it('Shift в стопке переключает группу верхнего токена', () => {
    const { onSelect } = renderTokenCanvas(STACK_SCENE);
    click(1.5, 1.5, { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);
    expect(selectedTokenCount()).toBe(2);
  });

  it('выбранная группа не сужается обычным кликом по стопке', () => {
    const { onSelect } = renderTokenCanvas(STACK_SCENE, {
      initialSelection: GROUP_SELECTION,
    });
    click(1.5, 1.5);
    expect(onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);
  });
});

describe('рамка с токен-группами', () => {
  it('задетый участник расширяется до полной группы', () => {
    const { onSelect } = renderTokenCanvas(GROUPED_SCENE, { tool: 'marquee' });
    pointer('down', 0.5, 0.5);
    pointer('move', 2, 2);
    pointer('up', 2, 2);
    expect(onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);
  });

  it('Shift добавляет группу к токену, Alt вычитает группу', () => {
    const added = renderTokenCanvas(GROUPED_SCENE, {
      tool: 'marquee',
      initialSelection: { kind: 'token', id: T3.id },
    });
    pointer('down', 0.5, 0.5);
    pointer('move', 2, 2);
    pointer('up', 2, 2, { shiftKey: true });
    expect(added.onSelect).toHaveBeenLastCalledWith({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T3.id, T1.id, T2.id],
    });

    cleanupCanvasDom();
    installCanvasDom();
    const removed = renderTokenCanvas(GROUPED_SCENE, {
      tool: 'marquee',
      initialSelection: {
        kind: 'mixed',
        primitiveIds: [],
        tokenIds: [T1.id, T2.id, T3.id],
      },
    });
    pointer('down', 0.5, 0.5);
    pointer('move', 2, 2);
    pointer('up', 2, 2, { altKey: true });
    expect(removed.onSelect).toHaveBeenLastCalledWith({
      kind: 'token',
      id: T3.id,
    });
  });
});
