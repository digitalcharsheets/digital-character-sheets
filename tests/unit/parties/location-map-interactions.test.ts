// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocationMap } from '@/components/parties/location-map';
import type { ScenePortal, SceneSummaryView } from '@/lib/scene';

import { location as makeLocation } from '@tests/support/layout-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, vars?: Record<string, unknown>) =>
      vars && 'from' in vars
        ? `${key}:${String(vars.from)}→${String(vars.to)}`
        : key,
  }),
}));

vi.mock('@/components/parties/scene-preview', () => ({
  ScenePreview: () => null,
}));

/**
 * Интеракции карты локации: перетаскивание ручек переходов (локальные
 * координаты исходной сцены, clamp, шаг 0.5, клавиатура, layout). Панорама
 * и различение клика/drag — в `location-map-pan.test.ts`.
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

/** 48×32 при 960×640: одна клетка холста — ровно 20 px. */
function clientForCell(x: number, y: number) {
  return {
    clientX: MAP_RECT.left + x * 20,
    clientY: MAP_RECT.top + y * 20,
  };
}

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

const PORTALS: ReadonlyMap<string, readonly ScenePortal[]> = new Map([
  [
    'sc_hall',
    [
      {
        id: 'po_1',
        targetSceneId: 'sc_east',
        x: 4,
        y: 5,
        label: 'To the east',
      },
    ],
  ],
]);

function renderMap(overrides: Partial<Parameters<typeof LocationMap>[0]> = {}) {
  const onSelect = vi.fn();
  const onPortalMove = vi.fn();
  const onMove = vi.fn();
  const view = render(
    createElement(LocationMap, {
      partyId: 'party_1',
      location: LOCATION,
      scenes: [HALL, EAST],
      activeSceneId: null,
      interactive: true,
      portalsByScene: PORTALS,
      onSelect,
      onPortalMove,
      onMove,
      ...overrides,
    }),
  );
  return { ...view, onSelect, onPortalMove, onMove };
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

describe('ручки переходов', () => {
  it('показываются только при onPortalMove и стоят в точке перехода', () => {
    const { rerender } = renderMap();
    const handle = screen.getByTestId('location-portal-handle');
    expect(handle.getAttribute('data-portal-id')).toBe('po_1');
    expect(handle.getAttribute('data-source-scene-id')).toBe('sc_hall');
    expect(handle.getAttribute('data-target-scene-id')).toBe('sc_east');
    expect(handle.getAttribute('aria-label')).toBe(
      'scenes.portalDragLabel:Hall→East chamber',
    );
    expect(handle.getAttribute('data-x')).toBe('4');
    expect(handle.getAttribute('data-y')).toBe('5');
    expect(parseFloat(handle.style.left)).toBeCloseTo((4 / 48) * 100, 4);
    expect(parseFloat(handle.style.top)).toBeCloseTo((5 / 32) * 100, 4);
    expect(screen.getAllByTestId('location-portal-link')).toHaveLength(1);

    // Без onPortalMove (viewer/readOnly) остаются только стрелка и подпись.
    rerender(
      createElement(LocationMap, {
        partyId: 'party_1',
        location: LOCATION,
        scenes: [HALL, EAST],
        activeSceneId: null,
        interactive: true,
        portalsByScene: PORTALS,
      }),
    );
    expect(screen.queryByTestId('location-portal-handle')).toBeNull();
    expect(screen.getAllByTestId('location-portal-link')).toHaveLength(1);
  });

  it('drag считает локальные координаты, округляет до 0.5 и не выбирает сцену', () => {
    const { onPortalMove, onSelect } = renderMap();
    const handle = () => screen.getByTestId('location-portal-handle');
    const from = clientForCell(4, 5);
    fireEvent.pointerDown(handle(), {
      button: 0,
      pointerId: 1,
      ...from,
    });
    expect(handle().getAttribute('data-dragging')).toBe('true');
    // Canvas (7.2, 3.3) → локально (7.2, 3.3) → шаг 0.5 → (7, 3.5).
    const to = clientForCell(7.2, 3.3);
    fireEvent.pointerMove(handle(), { pointerId: 1, ...to });
    expect(handle().getAttribute('data-x')).toBe('7');
    expect(handle().getAttribute('data-y')).toBe('3.5');
    fireEvent.pointerUp(handle(), { pointerId: 1, ...to });

    expect(onPortalMove).toHaveBeenCalledTimes(1);
    expect(onPortalMove).toHaveBeenCalledWith('sc_hall', 'po_1', 7, 3.5);
    expect(onSelect).not.toHaveBeenCalled();
    expect(handle().getAttribute('data-dragging')).toBeNull();
  });

  it('drag зажимает точку в сетку исходной сцены; отмена и клик не сохраняют', () => {
    const { onPortalMove } = renderMap();
    const handle = () => screen.getByTestId('location-portal-handle');
    const start = clientForCell(4, 5);

    fireEvent.pointerDown(handle(), { button: 0, pointerId: 2, ...start });
    // Canvas (-3, 12) → локально (-3, 12) → clamp в 16×10 → (0, 10).
    fireEvent.pointerMove(handle(), {
      pointerId: 2,
      ...clientForCell(-3, 12),
    });
    expect(handle().getAttribute('data-x')).toBe('0');
    expect(handle().getAttribute('data-y')).toBe('10');
    fireEvent.pointerCancel(handle(), { pointerId: 2 });
    expect(handle().getAttribute('data-dragging')).toBeNull();
    expect(onPortalMove).not.toHaveBeenCalled();

    // Нажатие без движения — не перенос.
    fireEvent.pointerDown(handle(), { button: 0, pointerId: 3, ...start });
    fireEvent.pointerUp(handle(), { pointerId: 3, ...start });
    expect(onPortalMove).not.toHaveBeenCalled();
  });

  it('стрелки на ручке сдвигают на 0.5 в пределах сетки', () => {
    const { onPortalMove } = renderMap();
    const handle = screen.getByTestId('location-portal-handle');
    handle.focus();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onPortalMove).toHaveBeenLastCalledWith('sc_hall', 'po_1', 4.5, 5);
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(onPortalMove).toHaveBeenLastCalledWith('sc_hall', 'po_1', 4, 4.5);
    fireEvent.keyDown(handle, { key: 'ArrowRight', ctrlKey: true });
    expect(onPortalMove).toHaveBeenCalledTimes(2);
  });

  it('стрелки не выходят за границы сцены', () => {
    const { onPortalMove } = renderMap({
      portalsByScene: new Map([
        ['sc_hall', [{ id: 'po_1', targetSceneId: 'sc_east', x: 0, y: 10 }]],
      ]),
    });
    const handle = screen.getByTestId('location-portal-handle');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    fireEvent.keyDown(handle, { key: 'ArrowDown' });
    expect(onPortalMove).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onPortalMove).toHaveBeenCalledWith('sc_hall', 'po_1', 0.5, 10);
  });

  it('в режиме расстановки drag ручки не двигает плитку, а плитка тянется как раньше', () => {
    const { onPortalMove, onMove, onSelect } = renderMap({ layout: true });
    const handle = () => screen.getByTestId('location-portal-handle');
    fireEvent.pointerDown(handle(), {
      button: 0,
      pointerId: 5,
      ...clientForCell(4, 5),
    });
    fireEvent.pointerMove(handle(), {
      pointerId: 5,
      ...clientForCell(6, 7),
    });
    fireEvent.pointerUp(handle(), { pointerId: 5, ...clientForCell(6, 7) });
    expect(onPortalMove).toHaveBeenCalledWith('sc_hall', 'po_1', 6, 7);
    expect(onMove).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();

    // Плитка Hall (0,0) тянется вниз на 40 px = 2 клетки, без наложения.
    const tile = screen.getAllByTestId('location-map-tile')[0];
    fireEvent.pointerDown(tile, {
      button: 0,
      pointerId: 6,
      ...clientForCell(8, 5),
    });
    fireEvent.pointerMove(tile, {
      pointerId: 6,
      ...clientForCell(8, 7),
    });
    fireEvent.pointerUp(tile, { pointerId: 6, ...clientForCell(8, 7) });
    expect(onMove).toHaveBeenCalledWith('sc_hall', 0, 2);
  });
});
