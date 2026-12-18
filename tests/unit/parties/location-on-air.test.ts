// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocationMap } from '@/components/parties/location-map';
import { LocationSceneRow } from '@/components/parties/location-scene-row';
import { LocationSelectedScene } from '@/components/parties/location-selected-scene';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import {
  location as makeLocation,
  sceneSummary,
} from '@tests/support/layout-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

vi.mock('@/components/parties/scene-preview', () => ({
  ScenePreview: () => null,
}));

afterEach(() => cleanup());

/**
 * ─── LANDMARK: LOCATION ON AIR ────────────────────────────────────────────
 * В обзоре локации статус эфира показывает один индикатор в секции «Сцены в
 * локации». Плитка, строка и панель выбранной сцены отмечают активную только
 * кольцом/фоном и `aria-current`, без текста «В эфире» и без бейджей; кнопка
 * «Показать» у активной скрыта.
 */

const HALL = sceneSummary({ id: 'sc_hall', name: 'Hall', active: true });
const EAST = sceneSummary({ ...HALL, id: 'sc_east', name: 'East chamber' });

function withLanguage(node: ReturnType<typeof createElement>) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: 'en' as const, initialMessages: enTranslations },
      node,
    ),
  );
}

function renderRow(active: boolean) {
  const onShow = vi.fn();
  render(
    withLanguage(
      createElement(LocationSceneRow, {
        partyId: 'party_1',
        scene: HALL,
        x: 0,
        y: 0,
        active,
        selected: true,
        layout: false,
        canEdit: true,
        onShow,
        onEdit: vi.fn(),
        onMove: vi.fn(),
        onPlace: vi.fn(async () => undefined),
        onNotice: vi.fn(),
      }),
    ),
  );
  return { onShow };
}

describe('LocationSceneRow: активная строка без бейджа', () => {
  it('активная: aria-current и подсветка, кнопки «Показать» нет', () => {
    renderRow(true);
    const row = screen.getByTestId('location-scene-row');
    expect(row).toHaveAttribute('data-active', 'true');
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row.className).toContain('border-primary');
    expect(screen.queryByTestId('location-row-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-show')).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
  });

  it('неактивная: «Show live» с aria-label по новому ключу', () => {
    const { onShow } = renderRow(false);
    const row = screen.getByTestId('location-scene-row');
    expect(row).not.toHaveAttribute('aria-current');
    const show = screen.getByTestId('location-show');
    expect(show).toHaveAttribute('title', 'Show live');
    expect(show).toHaveAttribute('aria-label', 'Show scene “Hall” live');
    fireEvent.click(show);
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});

describe('LocationSelectedScene: панель выбранной сцены', () => {
  function renderSelected(active: boolean) {
    const onShow = vi.fn();
    render(
      withLanguage(
        createElement(LocationSelectedScene, {
          scene: { name: HALL.name, grid: HALL.grid },
          x: 0,
          y: 0,
          active,
          canEdit: true,
          onShow,
          onEdit: vi.fn(),
        }),
      ),
    );
    return { onShow };
  }

  it('активная: кольцо и aria-current, бейджа и кнопки «Показать» нет', () => {
    renderSelected(true);
    const panel = screen.getByTestId('location-selected-scene');
    expect(panel).toHaveAttribute('data-active', 'true');
    expect(panel).toHaveAttribute('aria-current', 'true');
    expect(panel.className).toContain('ring-2');
    expect(screen.queryByTestId('location-selected-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-selected-show')).toBeNull();
    expect(screen.queryByText('Live')).toBeNull();
  });

  it('неактивная: «Show live» и aria-current отсутствует', () => {
    const { onShow } = renderSelected(false);
    const panel = screen.getByTestId('location-selected-scene');
    expect(panel).not.toHaveAttribute('aria-current');
    expect(panel).not.toHaveAttribute('data-active');
    const show = screen.getByTestId('location-selected-show');
    expect(show).toHaveAttribute('title', 'Show live');
    expect(show).toHaveAttribute('aria-label', 'Show scene “Hall” live');
    fireEvent.click(show);
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});

describe('LocationMap: активная плитка без текстового бейджа', () => {
  const LOCATION = makeLocation({
    id: 'loc_AAAAAAAAAA',
    name: 'Flooded crypt',
    cols: 48,
    rows: 32,
    scenes: [
      { sceneId: HALL.id, x: 0, y: 0 },
      { sceneId: EAST.id, x: 16, y: 0 },
    ],
  });

  function renderMap() {
    render(
      withLanguage(
        createElement(LocationMap, {
          partyId: 'party_1',
          location: LOCATION,
          scenes: [HALL, EAST],
          activeSceneId: HALL.id,
          interactive: true,
          onSelect: vi.fn(),
        }),
      ),
    );
  }

  it('плитка активной сцены: aria-current, кольцо и «live» в подписи', () => {
    renderMap();
    const hall = screen
      .getAllByTestId('location-map-tile')
      .find((tile) => tile.getAttribute('data-scene-id') === HALL.id);
    const east = screen
      .getAllByTestId('location-map-tile')
      .find((tile) => tile.getAttribute('data-scene-id') === EAST.id);
    expect(hall).toHaveAttribute('data-active', 'true');
    expect(hall).toHaveAttribute('aria-current', 'true');
    expect(hall).toHaveAttribute('aria-label', 'Scene “Hall” at 0,0, live');
    expect(east).not.toHaveAttribute('aria-current');
    const wrap = screen
      .getAllByTestId('location-map-tile-wrap')
      .find((node) => node.getAttribute('data-scene-id') === HALL.id);
    // Активная плитка — зелёное кольцо, без текста.
    expect(wrap?.className).toContain('ring-2');
    expect(wrap?.className).toContain('ring-success');
    expect(wrap?.textContent).not.toContain('Live');
    expect(screen.queryByText('Live')).toBeNull();
  });
});
