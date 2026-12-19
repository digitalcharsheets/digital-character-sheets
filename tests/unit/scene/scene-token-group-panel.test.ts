// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScenePropertiesPanel } from '@/components/scene/properties/properties-panel';
import type { SceneSelection } from '@/components/scene/scene-editor-types';

import { panelProps } from '@tests/support/scene-properties-props';
import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  RECT_A,
  SINGLE_T1,
  T3,
} from '@tests/support/scene-token-group-ui';

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE TOKEN GROUP INSPECTOR ────────────────────────────────
 * Инспектор токен-групп: у одиночного участника — состав «Группа (N)» и
 * кнопки «Выбрать группу»/«Разгруппировать», у выбранной группы — подсказка
 * размера и действия группировки, у смешанного выбора — объяснение отказа,
 * в readOnly — подсказка без редактирования.
 */

function renderPanel(
  selection: SceneSelection,
  options: { readOnly?: boolean } = {},
) {
  const onSelectionChange = vi.fn();
  const onGroupSelection = vi.fn();
  const onUngroupSelection = vi.fn();
  render(
    createElement(ScenePropertiesPanel, {
      ...panelProps({
        targetScene: GROUPED_SCENE,
        value: selection,
        readOnly: options.readOnly ?? false,
      }),
      onSelectionChange,
      onGroupSelection,
      onUngroupSelection,
    }),
  );
  return { onSelectionChange, onGroupSelection, onUngroupSelection };
}

afterEach(() => {
  cleanup();
});

describe('инспектор: одиночный токен в группе', () => {
  it('показывает «Группа (N)», состав и кнопки выбора/разгруппировки', () => {
    const { onSelectionChange, onUngroupSelection } = renderPanel(SINGLE_T1);
    const info = screen.getByTestId('token-group-info');
    expect(info).toBeVisible();
    expect(info).toHaveAttribute('aria-label', 'scenes.tokenGroupAria');
    expect(screen.getByText('scenes.tokenGroupLabel')).toBeVisible();
    const members = screen.getByTestId('token-group-members');
    expect(members).toHaveTextContent('А');
    expect(members).toHaveTextContent('Б');
    const select = screen.getByTestId('token-group-select');
    const ungroup = screen.getByTestId('token-group-ungroup');
    expect(select).toBeEnabled();
    expect(ungroup).toBeEnabled();

    fireEvent.click(select);
    expect(onSelectionChange).toHaveBeenCalledWith(GROUP_SELECTION);
    fireEvent.click(ungroup);
    expect(onUngroupSelection).toHaveBeenCalledTimes(1);
  });

  it('у токена вне группы блока группы нет', () => {
    renderPanel({ kind: 'token', id: T3.id });
    expect(screen.queryByTestId('token-group-info')).toBeNull();
    expect(screen.queryByTestId('token-group-select')).toBeNull();
    expect(screen.queryByTestId('token-group-ungroup')).toBeNull();
  });

  it('readOnly: состав виден, кнопки группы выключены', () => {
    renderPanel(SINGLE_T1, { readOnly: true });
    expect(screen.getByTestId('token-group-info')).toBeVisible();
    expect(screen.getByTestId('token-group-select')).toBeDisabled();
    expect(screen.getByTestId('token-group-ungroup')).toBeDisabled();
  });
});

describe('инспектор: выбранная токен-группа', () => {
  it('показывает подсказку «Группа (N)», состав и доступность действий', () => {
    const { onUngroupSelection, onGroupSelection } =
      renderPanel(GROUP_SELECTION);
    expect(screen.getByTestId('scene-token-group-hint')).toHaveTextContent(
      'scenes.tokenGroupLabel',
    );
    expect(screen.getByText('А')).toBeVisible();
    expect(screen.getByText('Б')).toBeVisible();
    const group = screen.getByTestId('scene-group-apply');
    const ungroup = screen.getByTestId('scene-ungroup-apply');
    expect(group).toBeDisabled();
    expect(ungroup).toBeEnabled();
    expect(screen.queryByTestId('scene-select-group')).toBeNull();

    fireEvent.click(ungroup);
    expect(onUngroupSelection).toHaveBeenCalledTimes(1);
    expect(onGroupSelection).not.toHaveBeenCalled();
  });
});

describe('инспектор: смешанный выбор и readOnly', () => {
  it('смешанный выбор объясняет отказ и гасит группировку', () => {
    renderPanel({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T3.id],
    });
    expect(screen.getByTestId('scene-group-mixed-hint')).toHaveTextContent(
      'scenes.groupMixedHint',
    );
    expect(screen.getByTestId('scene-group-apply')).toBeDisabled();
    expect(screen.getByTestId('scene-ungroup-apply')).toBeDisabled();
    expect(screen.queryByTestId('scene-token-group-hint')).toBeNull();
    expect(screen.queryByTestId('scene-select-group')).toBeNull();
  });

  it('readOnly: подсказка группы видна, кнопки действий выключены', () => {
    renderPanel(GROUP_SELECTION, { readOnly: true });
    expect(screen.getByTestId('scene-token-group-hint')).toBeVisible();
    expect(screen.getByTestId('scene-group-apply')).toBeDisabled();
    expect(screen.getByTestId('scene-ungroup-apply')).toBeDisabled();
  });
});
