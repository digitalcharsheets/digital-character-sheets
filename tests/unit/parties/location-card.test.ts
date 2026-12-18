// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocationCard } from '@/components/parties/location-card';
import type { SceneSummaryView } from '@/lib/scene';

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
 * за отдельной кнопкой «Открыть локацию»: это два разных действия, и тест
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

  it('кнопка «Открыть локацию» остаётся переходом в обзор', () => {
    const { onPreview, onOpen } = renderCard();
    const open = screen.getByTestId('location-open-button');
    expect(open.textContent).toContain('scenes.openLocation');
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
