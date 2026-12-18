// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GmRunTokenPanel } from '@/components/parties/gm-run-token-panel';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { SceneRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => `t:${key}` }),
}));

vi.mock('@/components/scene/properties/turns-panel', async () => {
  const { createElement: h } = await import('react');
  return { SceneTurnsPanel: () => h('div', { 'data-testid': 'turns-mock' }) };
});

/**
 * ─── LANDMARK: GM RUN TOKEN PANEL VITALS ──────────────────────────────────
 * Панель ведения показывает живой HP связанного листа в строке списка и у
 * выбранного токена; ручные виталии несвязанных и fallback при недоступном
 * листе остаются как раньше, `showHp:false` и отсутствие провайдера не
 * раскрывают HP листа.
 */

const ROSTER: SceneRosterEntry[] = [
  {
    memberId: 'm_1',
    memberColor: '#0B7285',
    characterId: 'ch_1',
    characterName: 'Mira Voss',
    kind: 'pc',
    available: true,
    summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: '38/45' }] },
  },
  {
    memberId: 'm_2',
    memberColor: '#C92A2A',
    characterId: 'ch_2',
    characterName: 'Kael Rourke',
    kind: 'pc',
    available: true,
    summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: '20/45' }] },
  },
];

const SCENE: SceneRecord = makeTestScene({
  tokens: [
    {
      id: 'tk_mira',
      kind: 'pc',
      label: 'Mira Voss',
      x: 1,
      y: 1,
      size: 1,
      visible: true,
      showHp: true,
      memberId: 'm_1',
      characterId: 'ch_1',
      manualVitals: { current: 3, max: 10 },
    },
    {
      id: 'tk_kael',
      kind: 'pc',
      label: 'Kael Rourke',
      x: 2,
      y: 1,
      size: 1,
      visible: true,
      showHp: true,
      memberId: 'm_2',
      characterId: 'ch_2',
    },
    {
      id: 'tk_shaman',
      kind: 'enemy',
      label: 'Shaman',
      x: 3,
      y: 1,
      size: 1,
      visible: false,
      showHp: false,
      characterId: 'ch_1',
    },
    {
      id: 'tk_guard',
      kind: 'enemy',
      label: 'Drowned guard',
      x: 4,
      y: 1,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 9, max: 18 },
    },
    {
      id: 'tk_linked_manual',
      kind: 'enemy',
      label: 'Linked manual',
      x: 5,
      y: 1,
      size: 1,
      visible: true,
      showHp: true,
      characterId: 'ch_unavailable',
      manualVitals: { current: 2, max: 8 },
    },
  ],
});

function Harness({ withProvider = true }: { withProvider?: boolean }) {
  const [selection, setSelection] = useState<SceneSelection>(null);
  const panel = createElement(GmRunTokenPanel, {
    partyId: 'p_AAAAAAAAAA',
    scene: SCENE,
    selection,
    memberColors: { m_1: '#0B7285', m_2: '#C92A2A' },
    readOnly: false,
    active: false,
    onSelectToken: (tokenId) =>
      setSelection(tokenId === null ? null : { kind: 'token', id: tokenId }),
    onSceneChange: () => undefined,
    onShowActive: () => undefined,
    onAddPlayer: () => undefined,
  });
  return withProvider
    ? createElement(SceneMemberColorsProvider, { roster: ROSTER }, panel)
    : panel;
}

function row(label: string): HTMLElement {
  return screen
    .getAllByTestId('gm-run-token-row')
    .find((item) => item.textContent?.includes(label))!;
}

afterEach(cleanup);

describe('GmRunTokenPanel: живые HP листа', () => {
  it('строка списка показывает HP листа, fallback ручные и ручные несвязанных', () => {
    render(createElement(Harness, {}));
    expect(row('Mira Voss').textContent).toContain('38/45');
    expect(row('Kael Rourke').textContent).toContain('20/45');
    expect(row('Linked manual').textContent).toContain('2/8');
    expect(row('Drowned guard').textContent).toContain('9/18');
    expect(row('Shaman').textContent).not.toMatch(/\d+\/\d+/u);
  });

  it('выбранный связанный токен показывает живой HP и не даёт ручных полей', () => {
    render(createElement(Harness, {}));
    fireEvent.click(row('Mira Voss'));
    const linkedHp = screen.getByTestId('gm-run-linked-hp');
    expect(linkedHp.textContent).toContain('38/45');
    expect(screen.getByTestId('gm-run-token-editor').textContent).toContain(
      't:scenes.linkedVitalsHint',
    );
    expect(screen.queryByTestId('run-vitals-current')).toBeNull();
    expect(screen.getByTestId('gm-run-open-sheet')).toBeTruthy();
  });

  it('связанный токен с showHp:false не раскрывает HP листа', () => {
    render(createElement(Harness, {}));
    fireEvent.click(row('Shaman'));
    expect(screen.queryByTestId('gm-run-linked-hp')).toBeNull();
    expect(screen.getByTestId('gm-run-token-editor').textContent).toContain(
      't:scenes.linkedVitalsHint',
    );
  });

  it('недоступный лист — fallback на ручные виталии у выбранного токена', () => {
    render(createElement(Harness, {}));
    fireEvent.click(row('Linked manual'));
    expect(screen.getByTestId('gm-run-linked-hp').textContent).toContain('2/8');
  });

  it('несвязанный токен по-прежнему редактирует ручные виталии', () => {
    render(createElement(Harness, {}));
    fireEvent.click(row('Drowned guard'));
    expect(screen.queryByTestId('gm-run-linked-hp')).toBeNull();
    expect(screen.getByTestId('run-vitals-current')).toHaveValue(9);
    expect(screen.getByTestId('run-vitals-max')).toHaveValue(18);
  });

  it('без провайдера связанный токен не получает HP листа (прежнее поведение)', () => {
    render(createElement(Harness, { withProvider: false }));
    expect(row('Mira Voss').textContent).not.toContain('38/45');
    expect(row('Drowned guard').textContent).toContain('9/18');
    fireEvent.click(row('Mira Voss'));
    expect(screen.queryByTestId('gm-run-linked-hp')).toBeNull();
  });
});
