// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlayerLocationMapPreview } from '@/components/parties/player-location-preview';
import type {
  PlayerLocationSummaryView,
  PlayerLocationView,
  SceneRecord,
} from '@/lib/scene';

const { resourceState } = vi.hoisted(() => ({
  resourceState: {
    data: undefined as { location?: PlayerLocationView } | undefined,
    failed: false,
    calls: [] as Array<{ url: string; enabled: boolean }>,
  },
}));

vi.mock('@/components/tables/data/use-table-resource', () => ({
  useTableResource: (url: string, enabled = true) => {
    resourceState.calls.push({ url, enabled });
    return {
      data: resourceState.data,
      failed: resourceState.failed,
      reload: () => undefined,
    };
  },
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/components/scene/scene-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneSvg: ({ scene }: { scene: SceneRecord }) =>
      h('div', {
        'data-testid': 'scene-svg-mock',
        'data-name': scene.name,
        'data-tokens': scene.tokens.length,
        'data-primitives': scene.primitives.length,
        'data-cols': scene.grid.cols,
        'data-rows': scene.grid.rows,
      }),
  };
});

const SUMMARY: PlayerLocationSummaryView = {
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  cols: 48,
  rows: 32,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  sceneCount: 1,
};

const DETAIL: PlayerLocationView = {
  id: SUMMARY.id,
  name: SUMMARY.name,
  cols: 48,
  rows: 32,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  scenes: [
    {
      id: 'sc_hall',
      name: 'Hall',
      x: 4,
      y: 2,
      grid: { cols: 12, rows: 8, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'off',
      primitives: [],
    },
  ],
};

afterEach(() => {
  cleanup();
  resourceState.data = undefined;
  resourceState.failed = false;
  resourceState.calls = [];
});

/**
 * ─── LANDMARK: PLAYER LOCATION PREVIEW ────────────────────────────────────
 * Превью локации в карточке игрока — тот же композитный кадр, что в
 * просмотрщике, но из allowlist-эндпоинта: без токенов, порталов и GM-данных.
 * Пустая локация не ходит в сеть и показывает то же пустое состояние, что у
 * мастера; ошибка оставляет карточку с кнопкой «Открыть локацию».
 */
describe('PlayerLocationMapPreview: композитная карта игрока', () => {
  it('непустая локация: композит без токенов из allowlist-эндпоинта', () => {
    resourceState.data = { location: DETAIL };
    render(
      createElement(PlayerLocationMapPreview, {
        partyId: 'p_TEST',
        location: SUMMARY,
      }),
    );
    expect(resourceState.calls[0]).toEqual({
      url: `/api/parties/p_TEST/locations/visible/${SUMMARY.id}`,
      enabled: true,
    });
    const map = screen.getByTestId('player-location-map');
    expect(map.getAttribute('data-preview-state')).toBe('ready');
    expect(map.getAttribute('data-empty')).toBeNull();
    const svg = screen.getByTestId('scene-svg-mock');
    // Композит собран из деталей локации; токенов в нём нет вовсе.
    expect(svg.getAttribute('data-name')).toBe('Flooded crypt');
    expect(svg.getAttribute('data-tokens')).toBe('0');
    // Одна метка имени сцены — и никаких токенов/порталов.
    expect(svg.getAttribute('data-primitives')).toBe('1');
    expect(svg.getAttribute('data-cols')).toBe('48');
    expect(screen.queryByTestId('location-map-empty')).toBeNull();
  });

  it('пустая локация не запрашивает детали и показывает пустое состояние', () => {
    render(
      createElement(PlayerLocationMapPreview, {
        partyId: 'p_TEST',
        location: { ...SUMMARY, sceneCount: 0 },
      }),
    );
    expect(resourceState.calls[0]?.enabled).toBe(false);
    const map = screen.getByTestId('player-location-map');
    expect(map.getAttribute('data-preview-state')).toBe('ready');
    expect(map.getAttribute('data-empty')).toBe('true');
    const svg = screen.getByTestId('scene-svg-mock');
    expect(svg.getAttribute('data-tokens')).toBe('0');
    expect(svg.getAttribute('data-primitives')).toBe('0');
    expect(screen.getByTestId('location-map-empty')).toBeTruthy();
  });

  it('ошибка загрузки не ломает карточку: состояние failed без пустого состояния', () => {
    resourceState.failed = true;
    render(
      createElement(PlayerLocationMapPreview, {
        partyId: 'p_TEST',
        location: SUMMARY,
      }),
    );
    const map = screen.getByTestId('player-location-map');
    expect(map.getAttribute('data-preview-state')).toBe('failed');
    expect(screen.queryByTestId('scene-svg-mock')).toBeNull();
    expect(screen.queryByTestId('location-map-empty')).toBeNull();
    expect(screen.getByText('scenes.thumbFailed')).toBeTruthy();
  });
});
