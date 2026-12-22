// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GmRunTokenPanel } from '@/components/parties/gm-run-token-panel';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { SceneRunCanvas } from '@/components/scene/scene-run-canvas';
import { addToken, type SceneRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  SINGLE_T1,
  T1,
  T2,
  T3,
  T4,
  TOKEN_GROUP_ID,
} from '@tests/support/scene-token-group-ui';
import {
  CANVAS_VIEW,
  cleanupCanvasDom,
  click,
  drag,
  installCanvasDom,
  selectedTokenCount,
} from '@tests/support/scene-token-groups-canvas';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/components/scene/properties/turns-panel', async () => {
  const { createElement: h } = await import('react');
  return { SceneTurnsPanel: () => h('div', { 'data-testid': 'turns-mock' }) };
});

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS IN GM-RUN ───────────────────────────────
 * Экран ведения: клик по одиночному токену выбирает группу, Ctrl/Cmd — один
 * токен, стопка перебирает одиночные, групповой drag двигает всех с общим
 * клэмпом и одним `onChange`; readOnly не выбирает и не двигает. Панель
 * ведения подсказывает «Группа (N)», но не даёт кнопок группировки.
 */

beforeEach(() => {
  installCanvasDom();
});

afterEach(() => {
  cleanupCanvasDom();
});

function RunHarness({
  scene,
  readOnly = false,
  onChange = vi.fn(),
}: {
  scene: SceneRecord;
  readOnly?: boolean;
  onChange?: (scene: SceneRecord) => void;
}) {
  const [selection, setSelection] = useState<SceneSelection>(null);
  const selected =
    selection === null
      ? 'none'
      : selection.kind === 'token'
        ? selection.id
        : selection.kind === 'mixed'
          ? selection.tokenIds.join(',')
          : 'primitive';
  return createElement(
    'div',
    null,
    createElement('output', { 'data-testid': 'run-selected' }, selected),
    createElement(SceneRunCanvas, {
      scene,
      selection,
      view: CANVAS_VIEW,
      readOnly,
      onChange,
      onSelect: setSelection,
      onViewChange: vi.fn(),
    }),
  );
}

function edgeScene(): SceneRecord {
  let scene = makeTestScene();
  scene = addToken(scene, { ...T1, x: 2, y: 4, groupId: TOKEN_GROUP_ID });
  scene = addToken(scene, { ...T2, x: 22, y: 4, groupId: TOKEN_GROUP_ID });
  return scene;
}

describe('канвас ведения: выбор и перенос токен-групп', () => {
  it('одиночный клик выбирает группу, Ctrl/Cmd — один токен', () => {
    render(createElement(RunHarness, { scene: GROUPED_SCENE }));
    click(1.5, 1.5);
    expect(screen.getByTestId('run-selected')).toHaveTextContent(
      `${T1.id},${T2.id}`,
    );
    expect(selectedTokenCount()).toBe(2);

    cleanupCanvasDom();
    installCanvasDom();
    render(createElement(RunHarness, { scene: GROUPED_SCENE }));
    click(1.5, 1.5, { ctrlKey: true });
    expect(screen.getByTestId('run-selected')).toHaveTextContent(T1.id);
    expect(selectedTokenCount()).toBe(1);
  });

  it('стопка перебирает одиночные токены и не разворачивает группу', () => {
    const stackScene: SceneRecord = {
      ...GROUPED_SCENE,
      tokens: GROUPED_SCENE.tokens.map((token) =>
        token.id === T2.id ? { ...token, x: 1, y: 1 } : token,
      ),
    };
    render(createElement(RunHarness, { scene: stackScene }));
    click(1.5, 1.5);
    expect(screen.getByTestId('run-selected')).toHaveTextContent(T2.id);
    click(1.5, 1.5);
    expect(screen.getByTestId('run-selected')).toHaveTextContent(T1.id);
    expect(selectedTokenCount()).toBe(1);
  });

  it('групповой drag двигает всех с общим клэмпом и одним onChange', () => {
    const onChange = vi.fn();
    render(createElement(RunHarness, { scene: edgeScene(), onChange }));
    drag([2.5, 4.5], [5.5, 4.5]);
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens.map((item) => [item.id, item.x, item.y])).toEqual([
      [T1.id, 3, 4],
      [T2.id, 23, 4],
    ]);
  });

  it('Ctrl+drag двигает только один токен группы', () => {
    const onChange = vi.fn();
    render(createElement(RunHarness, { scene: edgeScene(), onChange }));
    drag([2.5, 4.5], [4.5, 4.5], { ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens.map((item) => [item.id, item.x])).toEqual([
      [T1.id, 4],
      [T2.id, 22],
    ]);
  });

  it('readOnly: клик не выбирает и не двигает токены', () => {
    const onChange = vi.fn();
    render(
      createElement(RunHarness, {
        scene: GROUPED_SCENE,
        readOnly: true,
        onChange,
      }),
    );
    click(1.5, 1.5);
    expect(screen.getByTestId('run-selected')).toHaveTextContent('none');
    expect(selectedTokenCount()).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });
});

function renderPanel(selection: SceneSelection, readOnly = false): void {
  render(
    createElement(GmRunTokenPanel, {
      partyId: 'p_AAAAAAAAAA',
      scene: GROUPED_SCENE,
      selection,
      memberColors: {},
      readOnly,
      active: false,
      onSelectToken: vi.fn(),
      onSceneChange: vi.fn(),
      onShowActive: vi.fn(),
      onAddPlayer: vi.fn(),
    }),
  );
}

describe('панель ведения: подсказка группы без редактирования', () => {
  it('выбранная группа показывает «Группа (N)» и не даёт кнопок группировки', () => {
    renderPanel(GROUP_SELECTION);
    expect(screen.getByTestId('gm-run-token-group-hint')).toHaveTextContent(
      'scenes.tokenGroupLabel',
    );
    const editor = screen.getByTestId('gm-run-token-editor');
    expect(editor).toHaveTextContent('scenes.multiSelection');
    expect(screen.queryByTestId('token-group-ungroup')).toBeNull();
    expect(screen.queryByTestId('scene-group-actions')).toBeNull();
    expect(screen.queryByTestId('scene-select-group')).toBeNull();
  });

  it('одиночный участник группы: подсказка группы и per-token поля', () => {
    renderPanel(SINGLE_T1);
    expect(screen.getByTestId('gm-run-token-group-hint')).toHaveTextContent(
      'scenes.tokenGroupLabel',
    );
    expect(screen.getByTestId('gm-run-pos-x')).toBeEnabled();
    expect(screen.queryByTestId('token-group-select')).toBeNull();
    expect(screen.queryByTestId('token-group-ungroup')).toBeNull();
  });

  it('readOnly: подсказка группы остаётся, поля выключены', () => {
    renderPanel(GROUP_SELECTION, true);
    expect(screen.getByTestId('gm-run-token-group-hint')).toBeVisible();
    expect(screen.queryByTestId('token-group-ungroup')).toBeNull();
  });

  it('подсказка ведения упоминает группу в обеих локалях', async () => {
    const { enTranslations } = await import('@/lib/i18n/translations.en');
    const { ruTranslations } = await import('@/lib/i18n/translations.ru');
    expect(enTranslations['scenes.runCanvasHint']).toContain('selected group');
    expect(ruTranslations['scenes.runCanvasHint']).toContain(
      'выбранная группа',
    );
    // Планшетная подсказка не обещает клавиатуру/колесо: только тап,
    // перетаскивание пустого места и кнопки масштаба.
    expect(enTranslations['scenes.runCanvasHintTablet']).toContain(
      'Drag empty space to pan',
    );
    expect(enTranslations['scenes.runCanvasHintTablet']).toContain('zoom');
    expect(enTranslations['scenes.runCanvasHintTablet']).not.toMatch(
      /Ctrl|Cmd|Alt|middle button|wheel/i,
    );
    expect(enTranslations['scenes.runCanvasHintTablet']).not.toContain(
      'Space or',
    );
    expect(ruTranslations['scenes.runCanvasHintTablet']).toContain(
      'Пустое место — панорама',
    );
    expect(ruTranslations['scenes.runCanvasHintTablet']).toContain('масштаб');
    expect(ruTranslations['scenes.runCanvasHintTablet']).not.toMatch(
      /Ctrl|Cmd|Alt|Пробел|средн|колес/i,
    );
    expect(enTranslations['scenes.groupMixedHint']).toContain('cannot mix');
    expect(ruTranslations['scenes.groupMixedHint']).toContain(
      'не может смешивать',
    );
    // Токены T3/T4 остаются вне групп — фикстура не меняется панелью.
    expect(T3.groupId).toBeUndefined();
    expect(T4.groupId).toBeUndefined();
  });
});
