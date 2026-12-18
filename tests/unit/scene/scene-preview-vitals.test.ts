// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScenePreview } from '@/components/parties/scene-preview';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import { SCENE_PALETTE, type SceneRecord, type SceneToken } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE PREVIEW VITALS ───────────────────────────────────────
 * GM-превью получает живые HP связанного листа из ростера провайдера;
 * fallback на ручные виталии, showHp и отсутствие провайдера не меняют
 * прежнее поведение, а player-путь по-прежнему читает allowlist-вид.
 * `SceneSvg` настоящий: проверяем кольцо HP в DOM, а не подменённую модель.
 */

const previewMock = vi.hoisted(() => vi.fn());

vi.mock('@/components/scene/scene-client', () => ({
  fetchScenePreview: previewMock,
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

const PARTY = 'p_AAAAAAAAAA';
const SCENE = 'sc_AAAAAAAAAA';

const LINKED: SceneToken = {
  id: 'tk_linked',
  kind: 'pc',
  label: 'Mira Voss',
  x: 2,
  y: 2,
  size: 1,
  visible: true,
  showHp: true,
  memberId: 'm_1',
  characterId: 'ch_1',
  manualVitals: { current: 1, max: 10 },
};

function roster(hp: string): SceneRosterEntry[] {
  return [
    {
      memberId: 'm_1',
      memberColor: '#0B7285',
      characterId: 'ch_1',
      characterName: 'Mira Voss',
      kind: 'pc',
      available: true,
      summary: { healthVitalId: 'hp', vitals: [{ id: 'hp', value: hp }] },
    },
  ];
}

function record(tokens: SceneToken[]): SceneRecord {
  return makeTestScene({ id: SCENE, name: 'Bridge', tokens });
}

function showPreview(
  audience: 'gm' | 'player',
  tokens: SceneToken[],
  rosterData?: SceneRosterEntry[],
) {
  previewMock.mockResolvedValue(record(tokens));
  const preview = createElement(ScenePreview, {
    partyId: PARTY,
    sceneId: SCENE,
    rev: 3,
    audience,
  });
  return render(
    rosterData
      ? createElement(
          SceneMemberColorsProvider,
          { roster: rosterData },
          preview,
        )
      : preview,
  );
}

function tokenGroup(id: string): Element {
  const group = document.querySelector(`[data-token-id="${id}"]`);
  if (!group) throw new Error(`токен ${id} не отрисован`);
  return group;
}

function hpArcStroke(group: Element): string | null {
  return (
    group
      .querySelector('[data-testid="token-hp-arc"]')
      ?.getAttribute('stroke') ?? null
  );
}

const PLAYER_VIEW = {
  id: SCENE,
  name: 'Bridge',
  grid: { cols: 8, rows: 6, unit: 'm', size: 1 },
  background: 'stone-dark',
  texture: 'off',
  primitives: [],
  rev: 3,
  tokens: [
    {
      id: LINKED.id,
      kind: 'pc',
      label: 'Mira Voss',
      x: 2,
      y: 2,
      size: 1,
      showHp: true,
      characterId: 'ch_1',
      color: '#C92A2A',
      vitals: [{ id: 'hp', value: '5/10', isHealth: true }],
    },
  ],
};

async function ready(): Promise<void> {
  await waitFor(() =>
    expect(screen.getByTestId('scene-preview')).toHaveAttribute(
      'data-preview-state',
      'ready',
    ),
  );
}

beforeEach(() => previewMock.mockReset());
afterEach(cleanup);

describe('ScenePreview: живые HP листа у мастера', () => {
  it('связанный PC получает HP листа из ростера, а не ручные виталии', async () => {
    showPreview('gm', [LINKED], roster('27/45'));
    await ready();
    const group = tokenGroup(LINKED.id);
    // 27/45 = 0.6 → средний тон; ручные 1/10 дали бы low.
    expect(hpArcStroke(group)).toBe(SCENE_PALETTE.hpMid);
    expect(group.querySelector('[data-testid="token-hp-ring"]')).not.toBeNull();
  });

  it('лист недоступен (нет summary) — fallback на ручные виталии', async () => {
    const withoutSummary = roster('27/45').map(
      ({ summary: _s, ...entry }) => entry,
    );
    showPreview('gm', [LINKED], withoutSummary);
    await ready();
    expect(hpArcStroke(tokenGroup(LINKED.id))).toBe(SCENE_PALETTE.hpLow);
  });

  it('showHp:false скрывает кольцо даже при живом HP листа', async () => {
    showPreview(
      'gm',
      [{ ...LINKED, showHp: false, manualVitals: undefined }],
      roster('27/45'),
    );
    await ready();
    expect(
      tokenGroup(LINKED.id).querySelector('[data-testid="token-hp-ring"]'),
    ).toBeNull();
  });

  it('без провайдера связанный токен HP не получает (прежнее поведение)', async () => {
    showPreview('gm', [LINKED]);
    await ready();
    expect(
      tokenGroup(LINKED.id).querySelector('[data-testid="token-hp-ring"]'),
    ).toBeNull();
  });

  it('несвязанный токен остаётся на ручных виталиях', async () => {
    showPreview(
      'gm',
      [
        {
          ...LINKED,
          id: 'tk_manual',
          characterId: undefined,
          manualVitals: { current: 5, max: 10 },
        },
      ],
      roster('27/45'),
    );
    await ready();
    expect(hpArcStroke(tokenGroup('tk_manual'))).toBe(SCENE_PALETTE.hpMid);
  });
});

describe('ScenePreview: player-путь не читает GM-ростер', () => {
  it('игрок получает HP из allowlist-вида, а не из ростера провайдера', async () => {
    previewMock.mockResolvedValue(PLAYER_VIEW);
    render(
      createElement(
        SceneMemberColorsProvider,
        { roster: roster('40/45') },
        createElement(ScenePreview, {
          partyId: PARTY,
          sceneId: SCENE,
          rev: 't1',
          audience: 'player',
        }),
      ),
    );
    await ready();
    const group = tokenGroup(LINKED.id);
    // В allowlist-виде 5/10 (mid), в ростере 40/45 (high): тон обязан быть mid.
    expect(hpArcStroke(group)).toBe(SCENE_PALETTE.hpMid);
    expect(
      group.querySelector('[data-testid="token-base"]')?.getAttribute('fill'),
    ).toBe('#C92A2A');
  });
});
