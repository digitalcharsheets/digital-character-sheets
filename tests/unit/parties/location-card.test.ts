// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocationCard } from '@/components/parties/location-card';
import type { PlayerLocationSummaryView, SceneSummaryView } from '@/lib/scene';

import {
  location as makeLocation,
  sceneSummary,
} from '@tests/support/layout-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name ? `${key}:${String(vars.name)}` : key,
  }),
}));

vi.mock('@/components/parties/player-location-preview', async () => {
  const { createElement: h } = await import('react');
  return {
    PlayerLocationMapPreview: ({
      location,
    }: {
      location: { name: string; cols: number; rows: number };
    }) =>
      h('div', {
        'data-testid': 'player-location-map-mock',
        'data-location-name': location.name,
        'data-cols': location.cols,
        'data-rows': location.rows,
      }),
  };
});

vi.mock('@/components/parties/location-map', async () => {
  const { createElement: h } = await import('react');
  return {
    LocationMap: (props: {
      interactive?: boolean;
      location: { name: string };
      activeSceneId?: string | null;
    }) =>
      h('div', {
        'data-testid': 'location-map-mock',
        'data-interactive': String(Boolean(props.interactive)),
        'data-location-name': props.location.name,
        'data-active-scene': props.activeSceneId ?? '',
      }),
  };
});

const location = makeLocation({
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  scenes: [],
});
const noScenes: SceneSummaryView[] = [];

function renderCard(
  overrides: {
    activeSceneId?: string | null;
    scenes?: SceneSummaryView[];
  } = {},
) {
  const onPreview = vi.fn();
  const onOpen = vi.fn();
  const onEdit = vi.fn();
  render(
    createElement(LocationCard, {
      partyId: 'party_1',
      location,
      scenes: overrides.scenes ?? noScenes,
      activeSceneId: overrides.activeSceneId ?? null,
      canManage: false,
      onPreview,
      onOpen,
      onEdit,
      onMoveUp: vi.fn(),
      onMoveDown: vi.fn(),
      canMoveUp: false,
      canMoveDown: false,
      onDelete: vi.fn(),
    }),
  );
  return { onPreview, onOpen, onEdit };
}

afterEach(() => {
  cleanup();
});

/**
 * ─── LANDMARK: LOCATION CARD ──────────────────────────────────────────────
 * Клик по картинке локации открывает полноэкранный просмотр, а обзор остаётся
 * за отдельной кнопкой «Открыть»: это два разных действия, и тест
 * стережёт, чтобы они не слились обратно.
 */
describe('LocationCard: просмотр и обзор', () => {
  it('картинка вызывает onPreview и не открывает обзор', () => {
    const { onPreview, onOpen, onEdit } = renderCard();
    const map = screen.getByTestId('location-map-mock');
    expect(map.getAttribute('data-interactive')).toBe('false');

    const preview = screen.getByTestId('location-preview');
    expect(preview.getAttribute('aria-label')).toBe(
      'scenes.previewLocationNamed:Flooded crypt',
    );
    fireEvent.click(preview);
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('кнопка «Открыть» остаётся переходом в обзор', () => {
    const { onPreview, onOpen } = renderCard();
    const open = screen.getByTestId('location-open-button');
    expect(open.textContent).toContain('scenes.open');
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('активная сцена не рисует бейдж на карточке: статус остаётся на карте', () => {
    const activeScene = sceneSummary({
      id: 'sc_hall',
      name: 'Hall',
      active: true,
    });
    renderCard({ activeSceneId: activeScene.id, scenes: [activeScene] });
    expect(screen.queryByTestId('location-on-tv')).toBeNull();
    expect(screen.queryByText(/scenes\.(onTv|onAir)/)).toBeNull();
    expect(
      screen.getByTestId('location-map-mock').getAttribute('data-active-scene'),
    ).toBe('sc_hall');
  });
});

/**
 * Игрок видит тот же шаблон карточки локации (превью, название, счётчики,
 * «Открыть»), но без меню мастера: доступ и кнопки отличаются
 * пропсами, а не второй вёрсткой.
 */
describe('LocationCard: шаблон игрока', () => {
  const playerLocation: PlayerLocationSummaryView = {
    id: 'loc_AAAAAAAAAA',
    name: 'Flooded crypt',
    cols: 48,
    rows: 32,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    sceneCount: 3,
  };

  function renderPlayerCard() {
    const onPreview = vi.fn();
    const onOpen = vi.fn();
    render(
      createElement(LocationCard, {
        partyId: 'party_1',
        audience: 'player',
        location: playerLocation,
        canManage: false,
        onPreview,
        onOpen,
      }),
    );
    return { onPreview, onOpen };
  }

  it('рисует шаблон мастера без меню и GM-контролов', () => {
    const { onPreview, onOpen } = renderPlayerCard();
    const card = screen.getByTestId('player-location-card');
    expect(card.getAttribute('data-audience')).toBe('player');
    expect(screen.queryByTestId('location-card')).toBeNull();
    expect(screen.queryByTestId('location-menu')).toBeNull();
    expect(screen.queryByTestId('location-preview')).toBeNull();
    expect(screen.queryByTestId('location-open-button')).toBeNull();
    expect(screen.queryByTestId('location-edit')).toBeNull();
    expect(screen.queryByTestId('location-delete')).toBeNull();
    // Превью — композитная карта игрока (без токенов), а не GM-карта.
    const preview = screen.getByTestId('player-location-map-mock');
    expect(preview.getAttribute('data-location-name')).toBe('Flooded crypt');
    expect(preview.getAttribute('data-cols')).toBe('48');
    expect(screen.queryByTestId('location-map-mock')).toBeNull();
    // Та же мета и та же вторая строка сетки/фона, что у мастера.
    expect(screen.getByTestId('location-meta').textContent).toContain(
      'scenes.locationSceneCount',
    );
    expect(card.textContent).toContain('scenes.unitFt');
    expect(card.textContent).toContain('scenes.backgroundStone');
    // Клик по превью — только просмотр, кнопка — только «Открыть».
    fireEvent.click(screen.getByTestId('player-location-preview'));
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('player-location-open'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenCalledTimes(1);
  });

  it('игрок не получает меню, даже если canManage передан', () => {
    render(
      createElement(LocationCard, {
        partyId: 'party_1',
        audience: 'player',
        location: playerLocation,
        canManage: true,
        onPreview: vi.fn(),
        onOpen: vi.fn(),
        onEdit: vi.fn(),
        onMoveUp: vi.fn(),
        onMoveDown: vi.fn(),
        onDelete: vi.fn(),
      }),
    );
    expect(screen.queryByTestId('location-menu')).toBeNull();
    expect(screen.queryByTestId('location-edit')).toBeNull();
  });
});

describe('LocationCard: действия мастера', () => {
  it('правка — отдельной кнопкой, меню остаётся для порядка и удаления', () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      createElement(LocationCard, {
        partyId: 'party_1',
        location,
        scenes: noScenes,
        canManage: true,
        onPreview: vi.fn(),
        onOpen: vi.fn(),
        onEdit,
        onMoveUp: vi.fn(),
        onMoveDown: vi.fn(),
        onDelete,
      }),
    );

    const edit = screen.getByTestId('location-edit');
    expect(edit.getAttribute('aria-label')).toBe(
      'scenes.editLocationNamed:Flooded crypt',
    );
    fireEvent.click(edit);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId('location-edit')).toHaveLength(1);
    expect(screen.getByTestId('location-menu')).toBeInTheDocument();
  });
});
