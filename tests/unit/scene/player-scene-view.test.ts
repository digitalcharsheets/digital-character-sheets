// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlayerSceneView } from '@/components/parties/player-scene-view';
import { OCCLUSION_STORAGE_KEY } from '@/components/scene/use-occlusion-mode';
import type { DisplaySceneView } from '@/lib/parties/shared';
import type { SceneRecord, SceneRenderModel } from '@/lib/scene';

const { listData, viewerView } = vi.hoisted(() => ({
  listData: {
    scenes: [
      {
        id: 'sc_VISIBLE001',
        name: 'Bridge',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ],
    activeSceneId: 'sc_VISIBLE001',
  },
  viewerView: {
    id: 'sc_VISIBLE001',
    name: 'Bridge',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    rev: 3,
    tokens: [
      {
        id: 'tk_pc',
        kind: 'pc',
        memberId: 'm_1',
        color: '#C92A2A',
        label: 'Mira Voss',
        x: 2,
        y: 2,
        size: 1,
        showHp: true,
        vitals: [
          {
            id: 'hp',
            labelKey: 'display.vitalsHp',
            value: '5/10',
            isHealth: true,
          },
        ],
      },
      {
        id: 'tk_enemy',
        kind: 'enemy',
        label: 'Harpy',
        x: 8,
        y: 4,
        size: 1,
        showHp: true,
        manualVitals: undefined,
      },
    ],
  },
}));

vi.mock('@/components/tables/data/use-table-resource', () => ({
  useTableResource: (url: string) => {
    if (url.endsWith('/scenes/visible')) {
      return { data: listData, failed: false, reload: () => undefined };
    }
    return { data: { scene: viewerView }, failed: false };
  },
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/components/parties/display-link-box', async () => {
  const { createElement: h } = await import('react');
  return {
    DisplayLinkBox: () => h('div', { 'data-testid': 'display-link-box' }),
  };
});

vi.mock('@/components/parties/scenes-gallery', async () => {
  const { createElement: h } = await import('react');
  return {
    ScenesGallery: ({ onOpen }: { onOpen: (id: string) => void }) =>
      h(
        'button',
        {
          type: 'button',
          'data-testid': 'open-scene',
          onClick: () => onOpen('sc_VISIBLE001'),
        },
        'open',
      ),
  };
});

vi.mock('@/components/scene/scene-viewer', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneViewer: ({
      scene,
      renderModel,
      occlusionMode,
    }: {
      scene: SceneRecord;
      renderModel?: SceneRenderModel;
      occlusionMode?: string;
    }) => {
      const token = renderModel?.tokens[0];
      const extra = Object.keys(scene.tokens[0]).sort().join(',');
      return h(
        'div',
        {
          'data-testid': 'viewer-mock',
          'data-scene-id': scene.id,
          'data-occlusion-mode': occlusionMode ?? '',
        },
        h('span', { 'data-testid': 'viewer-color' }, token?.presentation.color),
        h(
          'span',
          { 'data-testid': 'viewer-hp' },
          token?.presentation.hp
            ? `${token.presentation.hp.ratio}:${token.presentation.hp.tone}`
            : 'none',
        ),
        h('span', { 'data-testid': 'viewer-token-keys' }, extra),
        h(
          'span',
          { 'data-testid': 'viewer-texture' },
          renderModel?.texture ?? '',
        ),
      );
    },
  };
});

const VIEW = viewerView as DisplaySceneView;

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * ─── LANDMARK: PLAYER SCENE VIEWER ────────────────────────────────────────
 * Вкладка игрока получает allowlist-вид и собирает из него запись для
 * канваса; цвет PC и HP-кольца приходят отдельной render-моделью, а не
 * теряются вместе с display-полями записи.
 */
describe('PlayerSceneView: просмотрщик игрока', () => {
  it('передаёт в просмотрщик render-модель allowlist-вида с цветом PC и HP', () => {
    render(createElement(PlayerSceneView, { partyId: 'p_TEST' }));
    fireEvent.click(screen.getByTestId('open-scene'));

    expect(
      screen.getByTestId('viewer-mock').getAttribute('data-scene-id'),
    ).toBe('sc_VISIBLE001');
    // Цвет PC и кольцо HP взяты из allowlist-вида, а не из avatarColor(memberId).
    expect(screen.getByTestId('viewer-color').textContent).toBe('#C92A2A');
    expect(screen.getByTestId('viewer-hp').textContent).toBe('0.5:mid');
    // Display-поля не протащены в запись сцены: там только поля SceneToken.
    expect(screen.getByTestId('viewer-token-keys').textContent).toBe(
      'id,kind,label,memberId,showHp,size,visible,x,y',
    );
    // Фактура из allowlist-вида доезжает до render-модели без подмены.
    expect(screen.getByTestId('viewer-texture').textContent).toBe('off');
    // По умолчанию игрок получает тактический режим устройства.
    expect(
      screen.getByTestId('viewer-mock').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(VIEW.tokens[0].vitals).toBeDefined();
  });

  it('читает общий локальный режим устройства и передаёт его в просмотрщик', () => {
    window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'cinematic');
    render(createElement(PlayerSceneView, { partyId: 'p_TEST' }));
    fireEvent.click(screen.getByTestId('open-scene'));

    expect(
      screen.getByTestId('viewer-mock').getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
  });
});
