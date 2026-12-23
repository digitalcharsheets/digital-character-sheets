// @vitest-environment jsdom
import { createElement } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocationOverview } from '@/components/parties/location-overview';
import type { SceneLibraryController } from '@/components/parties/use-scene-library';
import type { ScenePortal } from '@/lib/scene';

import {
  chapter as makeChapter,
  location as makeLocation,
  sceneSummary,
} from '@tests/support/layout-fixtures';

/**
 * Перенос порталов из обзора: карта отдаёт локальные координаты, обзор
 * собирает новый массив `portals` и сохраняет его PATCH-ем сцены. Здесь
 * проверяем оптимистичную точку, композицию быстрых сдвигов и откат при
 * ошибке (карта возвращается к `portalsByScene`, ложной точки не остаётся).
 */

const state = vi.hoisted(() => ({
  portalsByScene: new Map<string, ScenePortal[]>(),
  setScenePortals: vi.fn(),
  reload: vi.fn(),
  onPortalMove: undefined as
    | undefined
    | ((sourceSceneId: string, portalId: string, x: number, y: number) => void),
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    language: 'en',
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name ? `${key}:${String(vars.name)}` : key,
  }),
}));

vi.mock('@/components/parties/use-location-portals', () => ({
  useLocationPortals: () => ({
    portalsByScene: state.portalsByScene,
    loading: false,
    failed: false,
    setScenePortals: state.setScenePortals,
    reload: state.reload,
  }),
}));

vi.mock('@/components/parties/location-map', async () => {
  const { createElement: h } = await import('react');
  return {
    LocationMap: (props: {
      portalsByScene?: ReadonlyMap<
        string,
        readonly { id: string; x: number; y: number }[]
      >;
      selectedSceneId?: string | null;
      onPortalMove?: (
        sourceSceneId: string,
        portalId: string,
        x: number,
        y: number,
      ) => void;
    }) => {
      state.onPortalMove = props.onPortalMove;
      const portals = props.portalsByScene
        ? [...props.portalsByScene.entries()]
            .map(
              ([sceneId, list]) =>
                `${sceneId}:${list
                  .map((portal) => `${portal.id}@${portal.x},${portal.y}`)
                  .join('|')}`,
            )
            .join(',')
        : '';
      return h('div', {
        'data-testid': 'location-map-mock',
        'data-portals': portals,
        'data-selected': props.selectedSceneId ?? '',
      });
    },
  };
});

vi.mock('@/components/parties/add-scene-dialog', () => ({
  AddSceneDialog: () => null,
}));
vi.mock('@/components/parties/confirm-dialog', () => ({
  ConfirmDialog: () => null,
}));
vi.mock('@/components/parties/location-dialog', () => ({
  LocationDialog: () => null,
}));
vi.mock('@/components/parties/location-portal-dialog', () => ({
  LocationPortalDialog: () => null,
}));
vi.mock('@/components/parties/location-portals-section', () => ({
  LocationPortalsSection: () =>
    createElement('div', { 'data-testid': 'location-portals-mock' }),
}));
vi.mock('@/components/parties/location-scene-row', () => ({
  LocationSceneRow: () => null,
}));
vi.mock('@/components/parties/location-selected-scene', () => ({
  LocationSelectedScene: () => null,
}));
vi.mock('@/components/parties/place-scene-dialog', () => ({
  PlaceSceneDialog: () => null,
}));

const HALL = sceneSummary({ id: 'sc_hall', name: 'Hall' });
const EAST = sceneSummary({
  ...HALL,
  id: 'sc_east',
  name: 'East chamber',
  grid: { cols: 12, rows: 8, unit: 'ft', size: 5 },
});

const PORTAL: ScenePortal = {
  id: 'po_1',
  targetSceneId: 'sc_east',
  x: 2,
  y: 3,
  label: 'To the east',
};

type SavePortals = (
  sceneId: string,
  portals: ScenePortal[],
) => Promise<{ portals: ScenePortal[] }>;

function renderOverview(
  overrides: {
    saveScenePortals?: SavePortals;
    reportError?: (error: unknown, context?: unknown) => { key: string };
    readOnly?: boolean;
    activeSceneId?: string | null;
  } = {},
) {
  const saveScenePortals =
    overrides.saveScenePortals ??
    vi.fn(async (_sceneId: string, portals: ScenePortal[]) => ({ portals }));
  const reportError =
    overrides.reportError ??
    vi.fn(() => ({ key: 'scenes.layoutErrorGeneric' }));
  const library = {
    saveScenePortals,
    reportError,
  } as unknown as SceneLibraryController;
  const view = render(
    createElement(LocationOverview, {
      partyId: 'party_1',
      list: {
        scenes: [HALL, EAST],
        chapters: [],
        locations: [],
        activeSceneId: overrides.activeSceneId ?? null,
        scenesRev: 1,
      },
      location: makeLocation({
        id: 'loc_AAAAAAAAAA',
        name: 'Flooded crypt',
        cols: 48,
        rows: 32,
        scenes: [
          { sceneId: 'sc_hall', x: 0, y: 0 },
          { sceneId: 'sc_east', x: 16, y: 0 },
        ],
      }),
      chapter: makeChapter(),
      readOnly: overrides.readOnly ?? false,
      library,
      onBack: vi.fn(),
      onOpenEditor: vi.fn(),
      onShowActive: vi.fn(),
      onCreateScene: vi.fn(),
    }),
  );
  return { ...view, saveScenePortals, reportError };
}

beforeEach(() => {
  state.portalsByScene = new Map([['sc_hall', [{ ...PORTAL }]]]);
  state.setScenePortals.mockReset();
  state.setScenePortals.mockImplementation(
    (sceneId: string, portals: ScenePortal[]) => {
      const next = new Map(state.portalsByScene);
      next.set(
        sceneId,
        portals.map((portal) => ({ ...portal })),
      );
      state.portalsByScene = next;
    },
  );
  state.reload.mockReset();
  state.onPortalMove = undefined;
});

afterEach(() => {
  cleanup();
});

describe('перенос портала в обзоре', () => {
  it('показывает ожидаемую точку, сохраняет её и выбирает исходную сцену', async () => {
    let resolveSave: (() => void) | null = null;
    const saveScenePortals = vi.fn<SavePortals>(
      (_sceneId, portals) =>
        new Promise((resolve) => {
          resolveSave = () => resolve({ portals });
        }),
    );
    renderOverview({ saveScenePortals });
    const map = () => screen.getByTestId('location-map-mock');
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@2,3');
    expect(state.onPortalMove).toBeTypeOf('function');

    await act(async () => {
      void state.onPortalMove!('sc_hall', 'po_1', 5, 6.5);
    });
    // Пока PATCH в пути, карта уже показывает ожидаемую точку и выбор.
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@5,6.5');
    expect(map().getAttribute('data-selected')).toBe('sc_hall');
    expect(saveScenePortals).toHaveBeenCalledWith('sc_hall', [
      { ...PORTAL, x: 5, y: 6.5 },
    ]);

    await act(async () => {
      resolveSave?.();
    });
    await waitFor(() =>
      expect(state.setScenePortals).toHaveBeenCalledWith('sc_hall', [
        { ...PORTAL, x: 5, y: 6.5 },
      ]),
    );
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@5,6.5');
    expect(screen.queryByTestId('layout-error')).toBeNull();
  });

  it('при ошибке показывает уведомление и возвращает карту к portalsByScene', async () => {
    const error = new Error('boom');
    const saveScenePortals = vi.fn<SavePortals>(async () => {
      throw error;
    });
    const reportError = vi.fn(() => ({ key: 'scenes.layoutErrorGeneric' }));
    renderOverview({ saveScenePortals, reportError });
    const map = () => screen.getByTestId('location-map-mock');

    await act(async () => {
      await state.onPortalMove!('sc_hall', 'po_1', 5, 6.5);
    });

    expect(saveScenePortals).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(error, {
      canvas: { cols: 48, rows: 32 },
      locationName: 'Flooded crypt',
    });
    expect(state.setScenePortals).not.toHaveBeenCalled();
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@2,3');
    expect(screen.getByTestId('layout-error').textContent).toContain(
      'scenes.layoutErrorGeneric',
    );
  });

  it('быстрые сдвиги складываются поверх ожидающей позиции', async () => {
    const resolvers: Array<() => void> = [];
    const saveScenePortals = vi.fn<SavePortals>(
      (_sceneId, portals) =>
        new Promise((resolve) => {
          resolvers.push(() => resolve({ portals }));
        }),
    );
    renderOverview({ saveScenePortals });
    const map = () => screen.getByTestId('location-map-mock');

    await act(async () => {
      void state.onPortalMove!('sc_hall', 'po_1', 5, 6.5);
    });
    await act(async () => {
      void state.onPortalMove!('sc_hall', 'po_1', 5.5, 6.5);
    });
    expect(saveScenePortals).toHaveBeenCalledTimes(2);
    expect(saveScenePortals.mock.calls[0][1]).toEqual([
      { ...PORTAL, x: 5, y: 6.5 },
    ]);
    expect(saveScenePortals.mock.calls[1][1]).toEqual([
      { ...PORTAL, x: 5.5, y: 6.5 },
    ]);
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@5.5,6.5');

    // Первый PATCH завершился: новый сдвиг ещё в очереди и остаётся на карте.
    await act(async () => {
      resolvers[0]();
    });
    await waitFor(() => expect(state.setScenePortals).toHaveBeenCalledTimes(1));
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@5.5,6.5');

    await act(async () => {
      resolvers[1]();
    });
    await waitFor(() => expect(state.setScenePortals).toHaveBeenCalledTimes(2));
    expect(state.setScenePortals).toHaveBeenLastCalledWith('sc_hall', [
      { ...PORTAL, x: 5.5, y: 6.5 },
    ]);
    expect(map().getAttribute('data-portals')).toBe('sc_hall:po_1@5.5,6.5');
  });

  it('кнопка «Связать двери» есть у мастера и скрыта в режиме только чтения', () => {
    const first = renderOverview();
    expect(screen.getByTestId('location-link-doors')).toBeEnabled();
    first.unmount();
    renderOverview({ readOnly: true });
    expect(screen.queryByTestId('location-link-doors')).toBeNull();
  });

  it('индикатор эфира один и живёт в секции «Сцены в локации»', () => {
    const view = renderOverview({ activeSceneId: 'sc_hall' });
    const indicators = screen.getAllByTestId('overview-on-tv');
    expect(indicators).toHaveLength(1);
    const indicator = indicators[0];
    expect(indicator.textContent).toBe('scenes.onAirNamed:Hall');
    // Не в шапке локации, а во вкладке «Сцены в локации» боковой панели.
    expect(indicator.closest('aside')).not.toBeNull();
    expect(screen.getByTestId('location-title').closest('aside')).toBeNull();
    expect(
      screen.getByRole('tab', { name: 'scenes.locationScenes' }),
    ).toHaveAttribute('aria-selected', 'true');
    const panel = screen.getByTestId('location-panel-scenes');
    expect(panel.contains(indicator)).toBe(true);
    // Старых бейджей и подписей «На ТВ» в обзоре нет.
    expect(screen.queryByTestId('location-on-tv')).toBeNull();
    expect(screen.queryByText('scenes.onTv')).toBeNull();
    view.unmount();

    renderOverview({ activeSceneId: null });
    expect(screen.getByTestId('overview-on-tv').textContent).toBe(
      'scenes.notOnAir',
    );
  });

  it('сцены и переходы — две вкладки: сцены по умолчанию, переходы по клику', () => {
    const view = renderOverview();
    const scenesTab = screen.getByRole('tab', {
      name: 'scenes.locationScenes',
    });
    const portalsTab = screen.getByRole('tab', { name: 'scenes.portalsTitle' });
    expect(scenesTab).toHaveAttribute('aria-selected', 'true');
    expect(portalsTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('location-scene-list')).toBeTruthy();
    expect(screen.queryByTestId('location-portals-mock')).toBeNull();

    // Radix Tabs переключает вкладку по нажатию кнопки мыши.
    fireEvent.mouseDown(portalsTab, { button: 0 });
    expect(portalsTab).toHaveAttribute('aria-selected', 'true');
    expect(scenesTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('location-portals-mock')).toBeTruthy();
    expect(screen.getByTestId('location-panel-portals')).toBeTruthy();
    expect(screen.queryByTestId('location-scene-list')).toBeNull();

    // Обратно к сценам: панель переходов размонтируется, список сцен — нет.
    fireEvent.mouseDown(scenesTab, { button: 0 });
    expect(scenesTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('location-panel-scenes')).toBeTruthy();
    expect(screen.queryByTestId('location-portals-mock')).toBeNull();
    view.unmount();
  });
});
