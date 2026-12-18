// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocationMap } from '@/components/parties/location-map';
import type { SceneSummaryView } from '@/lib/scene';

import { location as makeLocation } from '@tests/support/layout-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string) => key,
  }),
}));

vi.mock('@/components/parties/scene-preview', () => ({
  ScenePreview: () => null,
}));

/**
 * Панорамирование просмотрщика: при `panAnywhere` карта тянется с плитки
 * сцены (и с фона), но короткий клик по плитке по-прежнему открывает сцену.
 * Порог в 4 px отличает жест панорамы от клика; после панорамы click
 * подавляется. В обзоре (без `panAnywhere`) плитка не панорамирует.
 */

const MAP_RECT = {
  left: 10,
  top: 20,
  right: 970,
  bottom: 660,
  width: 960,
  height: 640,
  x: 10,
  y: 20,
  toJSON: () => ({}),
} as DOMRect;

const HALL: SceneSummaryView = {
  id: 'sc_hall',
  name: 'Hall',
  grid: { cols: 16, rows: 10, unit: 'ft', size: 5 },
  background: 'stone-dark',
  texture: 'off',
  rev: 1,
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
  primitiveCount: 0,
  tokenCount: 0,
  visibleTokenCount: 0,
  active: false,
  visibleToPlayers: true,
};

const EAST: SceneSummaryView = {
  ...HALL,
  id: 'sc_east',
  name: 'East chamber',
  grid: { cols: 12, rows: 8, unit: 'ft', size: 5 },
};

const LOCATION = makeLocation({
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  cols: 48,
  rows: 32,
  scenes: [
    { sceneId: 'sc_hall', x: 0, y: 0 },
    { sceneId: 'sc_east', x: 16, y: 0 },
  ],
});

function renderMap(overrides: Partial<Parameters<typeof LocationMap>[0]> = {}) {
  const onSelect = vi.fn();
  const view = render(
    createElement(LocationMap, {
      partyId: 'party_1',
      location: LOCATION,
      scenes: [HALL, EAST],
      activeSceneId: null,
      interactive: true,
      onSelect,
      ...overrides,
    }),
  );
  return { ...view, onSelect };
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute('data-testid') === 'location-map'
        ? MAP_RECT
        : ({ ...MAP_RECT, width: 0, height: 0 } as DOMRect);
    },
  );
  Element.prototype.setPointerCapture = vi.fn(() => undefined);
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
  Element.prototype.hasPointerCapture = vi.fn(() => true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('панорамирование просмотрщика (panAnywhere)', () => {
  it('drag по плитке панорамирует, не открывает сцену; короткий клик открывает', () => {
    const { onSelect } = renderMap({ panAnywhere: true });
    const map = screen.getByTestId('location-map');
    const tile = screen.getAllByTestId('location-map-tile')[0];
    fireEvent.click(screen.getByTestId('location-map-zoom-in'));
    expect(map.getAttribute('data-zoom')).toBe('1.25');
    expect(map.getAttribute('data-pan')).toBe('0.00,0.00');

    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 10,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(tile, {
      pointerId: 10,
      clientX: 260,
      clientY: 230,
    });
    expect(map.getAttribute('data-pan')).toBe('60.00,30.00');
    fireEvent.pointerUp(tile, {
      pointerId: 10,
      clientX: 260,
      clientY: 230,
    });
    expect(map.getAttribute('data-zoom')).toBe('1.25');

    // Click после панорамы подавлен: сцена не открылась.
    fireEvent.click(tile);
    expect(onSelect).not.toHaveBeenCalled();

    // Короткий клик без сдвига: сцена открывается.
    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 11,
      clientX: 300,
      clientY: 300,
    });
    fireEvent.pointerUp(tile, {
      pointerId: 11,
      clientX: 300,
      clientY: 300,
    });
    fireEvent.click(tile);
    expect(onSelect).toHaveBeenCalledWith('sc_hall');

    fireEvent.click(screen.getByTestId('location-map-zoom-fit'));
    expect(map.getAttribute('data-pan')).toBe('0.00,0.00');
  });

  it('дрожание меньше порога не панорамирует и не гасит клик', () => {
    const { onSelect } = renderMap({ panAnywhere: true });
    const map = screen.getByTestId('location-map');
    const tile = screen.getAllByTestId('location-map-tile')[0];
    fireEvent.click(screen.getByTestId('location-map-zoom-in'));
    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 1,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(tile, {
      pointerId: 1,
      clientX: 203,
      clientY: 202,
    });
    expect(map.getAttribute('data-pan')).toBe('0.00,0.00');
    fireEvent.pointerUp(tile, {
      pointerId: 1,
      clientX: 203,
      clientY: 202,
    });
    fireEvent.click(tile);
    expect(onSelect).toHaveBeenCalledWith('sc_hall');
  });

  it('touch-drag по плитке панорамирует и не открывает сцену', () => {
    const { onSelect } = renderMap({ panAnywhere: true });
    const map = screen.getByTestId('location-map');
    const tile = screen.getAllByTestId('location-map-tile')[0];
    fireEvent.click(screen.getByTestId('location-map-zoom-in'));
    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 7,
      pointerType: 'touch',
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(tile, {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 250,
      clientY: 220,
    });
    fireEvent.pointerUp(tile, {
      pointerId: 7,
      pointerType: 'touch',
      clientX: 250,
      clientY: 220,
    });
    expect(map.getAttribute('data-pan')).toBe('50.00,20.00');
    fireEvent.click(tile);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('в обзоре (panAnywhere=false) плитка не панорамирует, фон панорамирует', () => {
    const { onSelect } = renderMap();
    const map = screen.getByTestId('location-map');
    const tile = screen.getAllByTestId('location-map-tile')[0];
    fireEvent.click(screen.getByTestId('location-map-zoom-in'));

    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 1,
      clientX: 200,
      clientY: 200,
    });
    fireEvent.pointerMove(tile, {
      pointerId: 1,
      clientX: 260,
      clientY: 230,
    });
    fireEvent.pointerUp(tile, {
      pointerId: 1,
      clientX: 260,
      clientY: 230,
    });
    expect(map.getAttribute('data-pan')).toBe('0.00,0.00');
    fireEvent.click(tile);
    expect(onSelect).toHaveBeenCalledWith('sc_hall');

    // Фон (сам корень карты) по-прежнему панорамируется.
    fireEvent.pointerDown(map, {
      button: 0,
      pointerId: 2,
      clientX: 500,
      clientY: 400,
    });
    fireEvent.pointerMove(map, {
      pointerId: 2,
      clientX: 560,
      clientY: 430,
    });
    fireEvent.pointerUp(map, {
      pointerId: 2,
      clientX: 560,
      clientY: 430,
    });
    expect(map.getAttribute('data-pan')).toBe('60.00,30.00');
  });
});
