// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocationViewer } from '@/components/parties/location-viewer';
import type { SceneSummaryView } from '@/lib/scene';

import {
  location as makeLocation,
  sceneSummary as makeSceneSummary,
} from '@tests/support/layout-fixtures';

const { fetchSceneRecord } = vi.hoisted(() => ({ fetchSceneRecord: vi.fn() }));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name ? `${key}:${String(vars.name)}` : key,
  }),
}));

vi.mock('@/components/scene/scene-client', () => ({ fetchSceneRecord }));

vi.mock('@/components/parties/location-map', async () => {
  const { createElement: h } = await import('react');
  return {
    LocationMap: (props: {
      partyId: string;
      location: { id: string };
      scenes: readonly unknown[];
      activeSceneId: string | null;
      interactive?: boolean;
      layout?: boolean;
      panAnywhere?: boolean;
      portalsByScene?: ReadonlyMap<string, readonly { id: string }[]>;
      onPortalMove?: (
        sourceSceneId: string,
        portalId: string,
        x: number,
        y: number,
      ) => void;
      onSelect?: (sceneId: string) => void;
    }) =>
      h(
        'div',
        {
          'data-testid': 'location-map-mock',
          'data-party-id': props.partyId,
          'data-location-id': props.location.id,
          'data-scene-count': String(props.scenes.length),
          'data-active-scene': props.activeSceneId ?? '',
          'data-interactive': String(Boolean(props.interactive)),
          'data-layout': String(Boolean(props.layout)),
          'data-pan-anywhere': String(Boolean(props.panAnywhere)),
          'data-on-portal-move': String(Boolean(props.onPortalMove)),
          'data-portals': props.portalsByScene
            ? [...props.portalsByScene.entries()]
                .map(
                  ([sceneId, portals]) =>
                    `${sceneId}:${portals.map((portal) => portal.id).join('|')}`,
                )
                .join(',')
            : '',
        },
        h(
          'button',
          {
            type: 'button',
            'data-testid': 'location-map-tile-mock',
            onClick: () => props.onSelect?.('sc_hall'),
          },
          'scene tile',
        ),
      ),
  };
});

const sceneSummary: SceneSummaryView = makeSceneSummary({
  id: 'sc_hall',
  name: 'Hall of the drowned',
});

const location = makeLocation({
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  scenes: [{ sceneId: 'sc_hall', x: 0, y: 0 }],
});

function renderViewer(overrides: Record<string, unknown> = {}) {
  const onOpenScene = vi.fn();
  const onOpenOverview = vi.fn();
  const onClose = vi.fn();
  const view = render(
    createElement(LocationViewer, {
      partyId: 'party_1',
      location,
      scenes: [sceneSummary],
      activeSceneId: 'sc_hall',
      onOpenScene,
      onOpenOverview,
      onClose,
      ...overrides,
    }),
  );
  return { ...view, onOpenScene, onOpenOverview, onClose };
}

beforeEach(() => {
  fetchSceneRecord.mockReset();
  // По умолчанию запрос порталов не завершается: тесты без порталов не
  // должны получать state-обновление после unmount.
  fetchSceneRecord.mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
  document
    .querySelectorAll('[data-testid="scene-viewer"]')
    .forEach((node) => node.remove());
});

/**
 * ─── LANDMARK: LOCATION VIEWER ────────────────────────────────────────────
 * Просмотр локации — портальная оболочка над композитной картой: проверяем
 * атрибуты диалога, проброс карты (интерактивность, layout=false, активная
 * сцена), клик по плитке и клавиатурное поведение. Сцену поверх изображаем
 * порталом с тем же data-testid, что у SceneViewer: пока он в DOM, слой
 * локации не должен ни закрываться по Esc, ни перехватывать Tab.
 */
describe('LocationViewer', () => {
  it('рендерит диалог в body и прокидывает карту', () => {
    const { onOpenScene, onOpenOverview, onClose } = renderViewer();
    const viewer = screen.getByTestId('location-viewer');
    expect(viewer.parentElement).toBe(document.body);
    expect(viewer.getAttribute('role')).toBe('dialog');
    expect(viewer.getAttribute('aria-modal')).toBe('true');
    expect(viewer.getAttribute('aria-label')).toBe(
      'scenes.locationViewerTitle:Flooded crypt',
    );
    expect(screen.getByTestId('location-viewer-title').textContent).toBe(
      'Flooded crypt',
    );
    const meta = screen.getByTestId('location-viewer-meta').textContent ?? '';
    expect(meta).toContain('scenes.locationMeta');
    expect(meta).toContain('scenes.locationViewerHint');

    const map = screen.getByTestId('location-map-mock');
    expect(map.getAttribute('data-party-id')).toBe('party_1');
    expect(map.getAttribute('data-location-id')).toBe('loc_AAAAAAAAAA');
    expect(map.getAttribute('data-scene-count')).toBe('1');
    expect(map.getAttribute('data-active-scene')).toBe('sc_hall');
    expect(map.getAttribute('data-interactive')).toBe('true');
    expect(map.getAttribute('data-layout')).toBe('false');
    // Просмотрщик тянет карту с любого места и не даёт редактировать переходы.
    expect(map.getAttribute('data-pan-anywhere')).toBe('true');
    expect(map.getAttribute('data-on-portal-move')).toBe('false');
    expect(map.getAttribute('data-portals')).toBe('');

    fireEvent.click(screen.getByTestId('location-map-tile-mock'));
    expect(onOpenScene).toHaveBeenCalledWith('sc_hall');
    fireEvent.click(screen.getByTestId('location-viewer-overview'));
    expect(onOpenOverview).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('location-viewer-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('показывает статус эфира одним индикатором в шапке', () => {
    renderViewer();
    const live = screen.getByTestId('location-viewer-on-tv');
    expect(live.textContent).toBe('scenes.onAirNamed:Hall of the drowned');
    expect(screen.getAllByTestId('location-viewer-on-tv')).toHaveLength(1);
    // Бейджей на плитке/строке/панели больше нет: статус только в шапке.
    expect(screen.queryByTestId('location-row-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-selected-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-on-tv')).toBeNull();

    cleanup();
    renderViewer({ activeSceneId: null });
    expect(screen.getByTestId('location-viewer-on-tv').textContent).toBe(
      'scenes.notOnAir',
    );
  });

  it('загружает переходы только сцен локации и показывает их без drag', async () => {
    const corridor: SceneSummaryView = {
      ...sceneSummary,
      id: 'sc_corridor',
      name: 'Collapsed corridor',
    };
    const other: SceneSummaryView = {
      ...sceneSummary,
      id: 'sc_other',
      name: 'Elsewhere',
    };
    const locationWithTwo = makeLocation({
      id: 'loc_AAAAAAAAAA',
      name: 'Flooded crypt',
      scenes: [
        { sceneId: 'sc_hall', x: 0, y: 0 },
        { sceneId: 'sc_corridor', x: 16, y: 0 },
      ],
    });
    fetchSceneRecord.mockImplementation(
      async (_partyId: string, sceneId: string) => ({
        portals:
          sceneId === 'sc_hall'
            ? [{ id: 'po_hall', targetSceneId: 'sc_corridor', x: 2, y: 3 }]
            : [{ id: 'po_corridor', targetSceneId: 'sc_hall', x: 1, y: 1 }],
      }),
    );
    renderViewer({
      location: locationWithTwo,
      scenes: [sceneSummary, corridor, other],
    });
    const map = screen.getByTestId('location-map-mock');
    await waitFor(() =>
      expect(map.getAttribute('data-portals')).toBe(
        'sc_hall:po_hall,sc_corridor:po_corridor',
      ),
    );
    expect(map.getAttribute('data-on-portal-move')).toBe('false');
    const asked = fetchSceneRecord.mock.calls.map((call) => call[1]);
    expect(asked.sort()).toEqual(['sc_corridor', 'sc_hall']);
    expect(asked).not.toContain('sc_other');
  });

  it('ошибка загрузки переходов не ломает просмотр карты', async () => {
    fetchSceneRecord.mockRejectedValue(new Error('network down'));
    const { onOpenScene } = renderViewer();
    const map = screen.getByTestId('location-map-mock');
    await waitFor(() =>
      expect(fetchSceneRecord).toHaveBeenCalledWith('party_1', 'sc_hall'),
    );
    expect(screen.getByTestId('location-viewer')).toBeTruthy();
    expect(map.getAttribute('data-portals')).toBe('');
    fireEvent.click(screen.getByTestId('location-map-tile-mock'));
    expect(onOpenScene).toHaveBeenCalledWith('sc_hall');
  });

  it('Esc закрывает просмотр, только когда поверх нет сцены', () => {
    const { onClose } = renderViewer();
    const sceneViewer = document.createElement('div');
    sceneViewer.setAttribute('data-testid', 'scene-viewer');
    document.body.appendChild(sceneViewer);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    sceneViewer.remove();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Tab замыкается в просмотре и молчит, пока поверх открыта сцена', () => {
    renderViewer();
    // jsdom не считает offsetParent; для focus trap считаем видимыми
    // подключённые к документу узлы.
    const original = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetParent',
    );
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get() {
        return this.isConnected ? document.body : null;
      },
    });
    try {
      const overview = screen.getByTestId('location-viewer-overview');
      const close = screen.getByTestId('location-viewer-close');
      const tile = screen.getByTestId('location-map-tile-mock');
      // Первый focusable — «Открыть обзор», последний — плитка сцены.
      tile.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(overview);
      overview.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(tile);
      expect(close).not.toBe(document.activeElement);

      // Сцена поверх: Tab не перехватывается слоем локации.
      const sceneViewer = document.createElement('div');
      sceneViewer.setAttribute('data-testid', 'scene-viewer');
      document.body.appendChild(sceneViewer);
      tile.focus();
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(tile);
    } finally {
      if (original) {
        Object.defineProperty(HTMLElement.prototype, 'offsetParent', original);
      }
    }
  });

  it('блокирует прокрутку body и возвращает фокус на источник', () => {
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'preview';
    document.body.appendChild(trigger);
    trigger.focus();
    const { unmount } = renderViewer();

    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByTestId('location-viewer-close')).toBe(
      document.activeElement,
    );

    unmount();
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });
});
