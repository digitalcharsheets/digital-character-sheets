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
import type { SceneRecord, SceneSummaryView } from '@/lib/scene';

import {
  location as makeLocation,
  sceneSummary as makeSceneSummary,
} from '@tests/support/layout-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

const { fetchSceneRecord } = vi.hoisted(() => ({ fetchSceneRecord: vi.fn() }));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name ? `${key}:${String(vars.name)}` : key,
  }),
}));

vi.mock('@/components/scene/scene-client', () => ({ fetchSceneRecord }));

// Метрики канваса в jsdom нулевые; для клика по области сцены подменяем
// геометрию: 1 клетка = 40 px от левого верхнего угла кадра.
vi.mock('@/components/scene/scene-canvas-math', () => ({
  canvasMetrics: () => ({
    rect: { left: 0, top: 0, width: 960, height: 640 },
    fit: 1,
    offsetX: 0,
    offsetY: 0,
    cx: 480,
    cy: 320,
  }),
  cellPointFromClient: (event: { clientX: number; clientY: number }) => ({
    x: event.clientX / 40,
    y: event.clientY / 40,
  }),
  clientFromCellPoint: (point: { x: number; y: number }) => ({
    left: point.x * 40,
    top: point.y * 40,
  }),
}));

vi.mock('@/components/scene/scene-canvas', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneCanvas: () =>
      h('div', { 'data-testid': 'scene-canvas' }, 'composite map'),
  };
});

function sceneRecord(
  id: string,
  name: string,
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return makeTestScene({ id, name, ...overrides });
}

const HALL_NAME = 'Hall of the drowned';
const sceneSummary: SceneSummaryView = makeSceneSummary({
  id: 'sc_AAAAAAAAAA',
  name: HALL_NAME,
});

const location = makeLocation({
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 }],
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
      activeSceneId: 'sc_AAAAAAAAAA',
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
  fetchSceneRecord.mockImplementation(async (_partyId: string, id: string) =>
    sceneRecord(id, id === 'sc_AAAAAAAAAA' ? HALL_NAME : 'Collapsed corridor'),
  );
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
 * Просмотр локации мастера — общий `ViewerShell` над композитной картой:
 * записи сцен (примитивы/токены/порталы) читаются по id размещённых сцен,
 * карта рисуется `SceneCanvas`/`SceneSvg` (в юните канвас замокан), переходы
 * — маркерами поверх, клик по области сцены открывает её. Проверяем шапку,
 * статус эфира, порталы, ошибку загрузки и клавиатурный жизненный цикл.
 */
describe('LocationViewer', () => {
  it('рендерит диалог в body, композит и шапку; клик по области открывает сцену', async () => {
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

    const frame = await waitFor(() =>
      screen.getByTestId('location-viewer-frame'),
    );
    expect(screen.getByTestId('scene-canvas')).toBeTruthy();
    expect(fetchSceneRecord).toHaveBeenCalledWith('party_1', 'sc_AAAAAAAAAA');

    // Клик в клетке (0.5, 0.5) — внутри сцены в (0,0).
    fireEvent.click(frame, { clientX: 20, clientY: 20 });
    expect(onOpenScene).toHaveBeenCalledWith('sc_AAAAAAAAAA');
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
    expect(screen.queryByTestId('location-row-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-selected-on-tv')).toBeNull();
    expect(screen.queryByTestId('location-on-tv')).toBeNull();

    cleanup();
    renderViewer({ activeSceneId: null });
    expect(screen.getByTestId('location-viewer-on-tv').textContent).toBe(
      'scenes.notOnAir',
    );
  });

  it('загружает записи только сцен локации и показывает переходы без drag', async () => {
    const corridor: SceneSummaryView = {
      ...sceneSummary,
      id: 'sc_BBBBBBBBBB',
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
        { sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 },
        { sceneId: 'sc_BBBBBBBBBB', x: 24, y: 0 },
      ],
    });
    fetchSceneRecord.mockImplementation(async (_partyId: string, id: string) =>
      sceneRecord(
        id,
        id === 'sc_AAAAAAAAAA' ? HALL_NAME : 'Collapsed corridor',
        {
          locationId: 'loc_AAAAAAAAAA',
          portals:
            id === 'sc_AAAAAAAAAA'
              ? [{ id: 'po_hall', targetSceneId: 'sc_BBBBBBBBBB', x: 2, y: 3 }]
              : [
                  {
                    id: 'po_corridor',
                    targetSceneId: 'sc_AAAAAAAAAA',
                    x: 1,
                    y: 1,
                  },
                ],
        },
      ),
    );
    renderViewer({
      location: locationWithTwo,
      scenes: [sceneSummary, corridor, other],
    });
    await waitFor(() =>
      expect(screen.getAllByTestId('scene-portal-marker')).toHaveLength(2),
    );
    const asked = fetchSceneRecord.mock.calls.map((call) => call[1]);
    expect(asked.sort()).toEqual(['sc_AAAAAAAAAA', 'sc_BBBBBBBBBB']);
    expect(asked).not.toContain('sc_other');
    // Переходы в просмотре — только маркеры, не кнопки перехода.
    expect(screen.queryByRole('button', { name: /portal/i })).toBeNull();
  });

  it('ошибка загрузки записей не ломает просмотр: карта остаётся, клик молчит', async () => {
    fetchSceneRecord.mockRejectedValue(new Error('network down'));
    const { onOpenScene } = renderViewer();
    const frame = await waitFor(() =>
      screen.getByTestId('location-viewer-frame'),
    );
    expect(screen.getByTestId('location-viewer')).toBeTruthy();
    fireEvent.click(frame, { clientX: 20, clientY: 20 });
    expect(onOpenScene).not.toHaveBeenCalled();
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
      const fit = screen.getByRole('button', { name: 'scenes.zoomFit' });
      // Первый focusable — «Открыть обзор», последний — «Вписать».
      fit.focus();
      fireEvent.keyDown(document, { key: 'Tab' });
      expect(document.activeElement).toBe(overview);
      overview.focus();
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(fit);

      // Сцена поверх: Tab не перехватывается слоем локации.
      const sceneViewer = document.createElement('div');
      sceneViewer.setAttribute('data-testid', 'scene-viewer');
      document.body.appendChild(sceneViewer);
      fit.focus();
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      document.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(document.activeElement).toBe(fit);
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
