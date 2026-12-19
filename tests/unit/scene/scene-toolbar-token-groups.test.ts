// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { groupSelectionFlags } from '@/components/scene/scene-group-selection';

import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  RECT_A,
  SINGLE_T1,
  T3,
  T4,
} from '@tests/support/scene-token-group-ui';
import { renderToolbar } from '@tests/support/scene-toolbar-props';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE TOOLBAR TOKEN GROUPS ─────────────────────────────────
 * Вторая строка тулбара для токен-групп: подсказка «Группа (N)», доступность
 * «Сгруппировать»/«Разгруппировать», отдельная подсказка и выключенные
 * кнопки при смешанном выборе, отсутствие второй строки в readOnly.
 */

const MIXED: SceneSelection = {
  kind: 'mixed',
  primitiveIds: [RECT_A.id],
  tokenIds: [T3.id],
};

function renderWithSelection(selection: SceneSelection, extra = {}) {
  const flags = groupSelectionFlags(GROUPED_SCENE, selection);
  return renderToolbar({
    scene: GROUPED_SCENE,
    selection,
    canGroup: flags.canGroup,
    canUngroup: flags.canUngroup,
    ...extra,
  });
}

afterEach(() => {
  cleanup();
});

describe('тулбар: токен-группы', () => {
  it('выбранная группа показывает «Группа (N)», группировка disabled, разгруппировка активна', () => {
    renderWithSelection(GROUP_SELECTION);
    expect(screen.getByTestId('scene-token-group-hint')).toHaveTextContent(
      'scenes.tokenGroupLabel',
    );
    expect(screen.getByTestId('scene-group-selection')).toBeDisabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toBeEnabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toHaveAttribute(
      'title',
      'scenes.tokenGroupHint',
    );
    expect(screen.getByTestId('scene-group-selection')).toHaveAttribute(
      'title',
      'scenes.tokenGroupHint',
    );
    expect(screen.queryByTestId('scene-group-mixed-hint')).toBeNull();
  });

  it('одиночный участник группы: подсказка группы и активная разгруппировка', () => {
    renderWithSelection(SINGLE_T1);
    expect(screen.getByTestId('scene-token-group-hint')).toHaveTextContent(
      'scenes.tokenGroupLabel',
    );
    expect(screen.getByTestId('scene-group-selection')).toBeDisabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toBeEnabled();
  });

  it('две несгруппированные токен-пары: группировка активна, подсказки группы нет', () => {
    renderWithSelection({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T3.id, T4.id],
    });
    expect(screen.getByTestId('scene-group-selection')).toBeEnabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toBeDisabled();
    expect(screen.queryByTestId('scene-token-group-hint')).toBeNull();
    expect(screen.getByTestId('scene-group-selection')).toHaveAttribute(
      'title',
      'scenes.tokenGroupHint',
    );
  });

  it('смешанный выбор: вторая строка объясняет отказ, кнопки выключены', () => {
    renderWithSelection(MIXED);
    const hint = screen.getByTestId('scene-group-mixed-hint');
    expect(hint).toHaveTextContent('scenes.groupMixedHint');
    const group = screen.getByTestId('scene-group-selection');
    const ungroup = screen.getByTestId('scene-ungroup-selection');
    expect(group).toBeDisabled();
    expect(ungroup).toBeDisabled();
    expect(group).toHaveAttribute('title', 'scenes.groupMixedHint');
    expect(ungroup).toHaveAttribute('title', 'scenes.groupMixedHint');
    expect(screen.queryByTestId('scene-token-group-hint')).toBeNull();
  });

  it('readOnly: второй строки и подсказок группы нет', () => {
    renderWithSelection(GROUP_SELECTION, { readOnly: true });
    expect(screen.queryByTestId('scene-toolbar-context')).toBeNull();
    expect(screen.queryByTestId('scene-token-group-hint')).toBeNull();
    expect(screen.queryByTestId('scene-group-selection')).toBeNull();
  });

  it('без сцены подсказка группы не показывается (тесты тулбара без scene)', () => {
    renderToolbar({
      selection: GROUP_SELECTION,
      canGroup: false,
      canUngroup: true,
    });
    expect(screen.queryByTestId('scene-token-group-hint')).toBeNull();
    expect(screen.getByTestId('scene-group-selection')).toBeDisabled();
  });
});
