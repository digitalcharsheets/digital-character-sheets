// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  linkableRosterOptions,
  occupiedPcSheetIds,
} from '@/components/scene/properties/fields';
import { SceneTokenPropertiesPanel } from '@/components/scene/properties/token-panel';
import type { SceneRosterEntry } from '@/components/scene/scene-roster';
import type { SceneRecord, SceneToken } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: PC TOKEN LINK FILTER ───────────────────────────────────────
 * Один лист — один связанный PC-токен: в списке привязки PC занятые другим
 * PC-токеном листы скрыты (свой лист разрешён), у NPC фильтра нет, а
 * унаследованная привязка к занятому листу показывает подсказку.
 */

const ROSTER: SceneRosterEntry[] = [
  {
    memberId: 'm_AAAAAAAAAA',
    memberColor: '#111111',
    characterId: 'ch_pc1',
    characterName: 'Mira',
    kind: 'pc',
    available: true,
  },
  {
    memberId: 'm_BBBBBBBBBB',
    memberColor: '#222222',
    characterId: 'ch_pc2',
    characterName: 'Kai',
    kind: 'pc',
    available: true,
  },
  {
    memberId: 'm_CCCCCCCCCC',
    memberColor: '#333333',
    characterId: 'ch_pc3',
    characterName: 'Busy',
    kind: 'pc',
    available: true,
  },
  {
    memberId: 'm_DDDDDDDDDD',
    memberColor: '#444444',
    characterId: 'ch_npc1',
    characterName: 'Guide',
    kind: 'npc',
    available: true,
  },
  {
    memberId: 'm_EEEEEEEEEE',
    memberColor: '#555555',
    characterId: 'ch_pc4',
    characterName: 'Gone',
    kind: 'pc',
    available: false,
  },
];

function pcToken(
  id: string,
  characterId?: string,
  memberId?: string,
): SceneToken {
  return {
    id,
    kind: 'pc',
    ...(characterId === undefined ? {} : { characterId }),
    ...(memberId === undefined ? {} : { memberId }),
    label: id,
    x: 1,
    y: 1,
    size: 1,
    visible: true,
    showHp: true,
  };
}

function linkScene(): SceneRecord {
  return {
    ...makeTestScene(),
    tokens: [
      pcToken('tk_AAAAAAAAAA', 'ch_pc1', 'm_AAAAAAAAAA'),
      pcToken('tk_BBBBBBBBBB'),
      {
        id: 'tk_CCCCCCCCCC',
        kind: 'enemy',
        characterId: 'ch_npc1',
        label: 'Enemy',
        x: 4,
        y: 4,
        size: 1,
        visible: true,
        showHp: false,
      },
      // Наследуемый дубль: два PC-токена на лист «Busy».
      pcToken('tk_DDDDDDDDDD', 'ch_pc3', 'm_CCCCCCCCCC'),
      pcToken('tk_EEEEEEEEEE', 'ch_pc3', 'm_CCCCCCCCCC'),
    ],
  };
}

function renderPanel(scene: SceneRecord, tokenId: string) {
  const token = scene.tokens.find((item) => item.id === tokenId)!;
  return render(
    createElement(SceneTokenPropertiesPanel, {
      scene,
      partyId: 'p_AAAAAAAAAA',
      token,
      readOnly: false,
      roster: ROSTER,
      onDeleteSelection: vi.fn(),
      onSceneChange: vi.fn(),
    }),
  );
}

afterEach(() => {
  cleanup();
});

describe('фильтр занятых PC-листов', () => {
  it('occupiedPcSheetIds исключает текущий токен и не считает NPC/врагов', () => {
    const scene = linkScene();
    expect([...occupiedPcSheetIds(scene, 'tk_BBBBBBBBBB')].sort()).toEqual([
      'ch_pc1',
      'ch_pc3',
    ]);
    // Свой лист не занят самим токеном; чужой дубль ch_pc3 — занят.
    expect([...occupiedPcSheetIds(scene, 'tk_AAAAAAAAAA')]).toEqual(['ch_pc3']);
  });

  it('linkableRosterOptions скрывает занятые листы у PC, но не у NPC', () => {
    const scene = linkScene();
    expect(
      linkableRosterOptions(ROSTER, 'pc', scene, 'tk_BBBBBBBBBB').map(
        (item) => item.characterId,
      ),
    ).toEqual(['ch_pc2']);
    // Свой лист текущего токена остаётся доступным.
    expect(
      linkableRosterOptions(ROSTER, 'pc', scene, 'tk_AAAAAAAAAA').map(
        (item) => item.characterId,
      ),
    ).toEqual(['ch_pc1', 'ch_pc2']);
    // У NPC/врагов фильтра занятости нет, недоступные листы отсекаются.
    expect(
      linkableRosterOptions(ROSTER, 'npc', scene, 'tk_CCCCCCCCCC').map(
        (item) => item.characterId,
      ),
    ).toEqual(['ch_npc1']);
  });
});

describe('подсказка о занятом листе', () => {
  it('показывает занятый лист и подсказку унаследованного дубля', () => {
    const scene = linkScene();
    renderPanel(scene, 'tk_DDDDDDDDDD');
    const trigger = screen.getByRole('combobox', {
      name: 'scenes.linkCharacter',
    });
    expect(trigger).toHaveAttribute('aria-describedby', 'token-link-busy');
    expect(trigger).toHaveTextContent('Busy');
    expect(screen.getByTestId('token-link-busy')).toHaveTextContent(
      'scenes.linkSheetBusy',
    );
  });

  it('не показывает подсказку у обычной связи и у несвязанного PC', () => {
    const scene = linkScene();
    const first = renderPanel(scene, 'tk_AAAAAAAAAA');
    expect(screen.queryByTestId('token-link-busy')).toBeNull();
    expect(
      screen.getByRole('combobox', { name: 'scenes.linkCharacter' }),
    ).toHaveTextContent('Mira');
    first.unmount();

    renderPanel(scene, 'tk_BBBBBBBBBB');
    expect(screen.queryByTestId('token-link-busy')).toBeNull();
  });
});
