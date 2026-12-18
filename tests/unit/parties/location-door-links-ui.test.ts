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

import { DoorLinksControl } from '@/components/parties/door-links-control';
import {
  makeRect,
  type SceneGrid,
  type ScenePortal,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneSummaryView,
} from '@/lib/scene';

import { location as makeLocation } from '@tests/support/layout-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * UI-поток авто-связи дверей: свежие GM-записи → подтверждение с парами и
 * пропусками → последовательные PATCH через `saveScenePortals` → тост и
 * стрелки. Отдельно: «нечего связывать», ошибка с уже применёнными парами и
 * идемпотентный повтор, блокировка кнопок во время применения.
 */

const state = vi.hoisted(() => ({
  records: new Map<string, SceneRecord | null>(),
  fetchSceneRecord: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/components/scene/scene-client', () => ({
  fetchSceneRecord: (partyId: string, sceneId: string) =>
    state.fetchSceneRecord(partyId, sceneId),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: state.toast, dismiss: vi.fn() }),
}));
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

const PARTY = 'p_AAAAAAAAAA';
const WEST = 'sc_AAAAAAAAAA';
const MIDDLE = 'sc_BBBBBBBBBB';
const EAST = 'sc_CCCCCCCCCC';
const T = '2026-12-18T00:00:00.000Z';
const GRID: SceneGrid = { cols: 8, rows: 6, unit: 'ft', size: 5 };
const PORTAL_ID = /^po_[0-9A-HJKMNP-TV-Z]{10}$/;
function door(x: number): SceneShapePrimitive {
  const rect = makeRect(GRID, { x, y: 2 }, { x: x + 1, y: 4 }, 'door');
  if (!rect) throw new Error('дверь не создана');
  return rect;
}
const RIGHT_DOOR = door(7);
const LEFT_DOOR = door(0);
const MANUAL: ScenePortal = {
  id: 'po_AAAAAAAAAA',
  targetSceneId: EAST,
  x: 7.5,
  y: 3,
  label: 'Old passage',
};

function record(
  id: string,
  name: string,
  primitives: ScenePrimitive[],
  portals?: ScenePortal[],
): SceneRecord {
  return makeTestScene({
    id,
    name,
    grid: GRID,
    primitives,
    ...(portals === undefined ? {} : { portals }),
  });
}

const SUMMARY_BASE = {
  background: 'stone-dark' as const,
  texture: 'off' as const,
  rev: 1,
  createdAt: T,
  updatedAt: T,
  primitiveCount: 1,
  tokenCount: 0,
  visibleTokenCount: 0,
  active: false,
  visibleToPlayers: false,
};

function summary(id: string, name: string): SceneSummaryView {
  return { ...SUMMARY_BASE, id, name, grid: GRID };
}

const LOCATION = makeLocation({
  id: 'loc_AAAAAAAAAA',
  name: 'Flooded crypt',
  cols: 48,
  rows: 32,
  scenes: [
    { sceneId: WEST, x: 0, y: 0 },
    { sceneId: MIDDLE, x: 8, y: 0 },
    { sceneId: EAST, x: 16, y: 0 },
  ],
});
const SUMMARIES = [
  summary(WEST, 'West room'),
  summary(MIDDLE, 'Middle hall'),
  summary(EAST, 'East room'),
];

function makeLibrary(failAt?: number) {
  let calls = 0;
  const saveScenePortals = vi.fn(
    async (sceneId: string, portals: ScenePortal[]) => {
      calls += 1;
      if (calls === failAt) throw new Error('boom');
      const current = state.records.get(sceneId);
      if (!current) throw new Error(`нет записи ${sceneId}`);
      const saved: SceneRecord = {
        ...current,
        portals: portals.map((portal) => ({ ...portal })),
      };
      state.records.set(sceneId, saved);
      return saved;
    },
  );
  const reportError = vi.fn(() => ({
    key: 'scenes.layoutErrorGeneric' as const,
  }));
  return { saveScenePortals, reportError };
}

function mount(options: { failAt?: number; scenes?: SceneSummaryView[] } = {}) {
  const library = makeLibrary(options.failAt);
  const onPortalsSaved = vi.fn();
  const onError = vi.fn();
  const onClearError = vi.fn();
  render(
    createElement(DoorLinksControl, {
      partyId: PARTY,
      location: LOCATION,
      scenes: options.scenes ?? SUMMARIES,
      library,
      onPortalsSaved,
      onError,
      onClearError,
    }),
  );
  return { library, onPortalsSaved, onError, onClearError };
}

function seedWorld(portals: {
  west?: ScenePortal[];
  middle?: ScenePortal[];
  east?: ScenePortal[];
}) {
  state.records = new Map<string, SceneRecord | null>([
    [WEST, record(WEST, 'West room', [RIGHT_DOOR], portals.west)],
    [
      MIDDLE,
      record(MIDDLE, 'Middle hall', [LEFT_DOOR, RIGHT_DOOR], portals.middle),
    ],
    [EAST, record(EAST, 'East room', [LEFT_DOOR], portals.east)],
  ]);
  state.fetchSceneRecord.mockImplementation(
    async (_partyId: string, sceneId: string) =>
      state.records.get(sceneId) ?? null,
  );
}

beforeEach(() => {
  state.fetchSceneRecord.mockReset();
  state.toast.mockReset();
  seedWorld({ middle: [MANUAL] });
});

afterEach(() => {
  cleanup();
});

const confirmButton = () => screen.getByTestId('door-link-confirm');
const dialogClosed = () =>
  waitFor(() => expect(screen.queryByTestId('door-links-dialog')).toBeNull());
const doneToast = () =>
  expect(state.toast).toHaveBeenCalledWith({ title: 'scenes.doorLinksDone' });

describe('DoorLinksControl: подтверждение и применение', () => {
  it('строит план по свежим записям, сохраняет взаимные порталы и не трогает ручной', async () => {
    const { library, onPortalsSaved, onError, onClearError } = mount();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    const dialog = await screen.findByTestId('door-links-dialog');
    expect(dialog).toBeInTheDocument();
    expect(state.fetchSceneRecord).toHaveBeenCalledTimes(3);

    // Пара West → Middle; Middle–East уже связан ручным переходом.
    const pairs = screen.getAllByTestId('door-link-pair');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toHaveAttribute('data-source-scene-id', WEST);
    expect(pairs[0]).toHaveAttribute('data-target-scene-id', MIDDLE);
    const skips = screen.getAllByTestId('door-link-skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]).toHaveAttribute('data-reason', 'already-linked');
    expect(skips[0]).toHaveAttribute('data-source-scene-id', MIDDLE);
    expect(skips[0]).toHaveAttribute('data-target-scene-id', EAST);
    expect(confirmButton()).toHaveTextContent('scenes.doorLinksConfirm');

    fireEvent.click(confirmButton());
    await dialogClosed();

    expect(library.saveScenePortals).toHaveBeenCalledTimes(2);
    const westCall = library.saveScenePortals.mock.calls[0];
    expect(westCall[0]).toBe(WEST);
    expect(westCall[1]).toEqual([
      {
        id: expect.stringMatching(PORTAL_ID),
        targetSceneId: MIDDLE,
        x: 7.5,
        y: 3,
      },
    ]);
    const middleCall = library.saveScenePortals.mock.calls[1];
    expect(middleCall[0]).toBe(MIDDLE);
    expect(middleCall[1]).toEqual([
      MANUAL,
      {
        id: expect.stringMatching(PORTAL_ID),
        targetSceneId: WEST,
        x: 0.5,
        y: 3,
      },
    ]);
    const westPortal = westCall[1][0];
    const middlePortal = middleCall[1][1];
    expect(westPortal.id).not.toBe(middlePortal.id);
    // Ручной переход не перезаписан и не удалён; обратный портал добавлен.
    expect(state.records.get(MIDDLE)?.portals).toEqual([
      MANUAL,
      { id: middlePortal.id, targetSceneId: WEST, x: 0.5, y: 3 },
    ]);
    expect(state.records.get(WEST)?.portals).toEqual([
      { id: westPortal.id, targetSceneId: MIDDLE, x: 7.5, y: 3 },
    ]);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);

    expect(onPortalsSaved).toHaveBeenCalledWith(WEST, [
      { id: westPortal.id, targetSceneId: MIDDLE, x: 7.5, y: 3 },
    ]);
    expect(onPortalsSaved).toHaveBeenCalledWith(MIDDLE, [
      MANUAL,
      { id: middlePortal.id, targetSceneId: WEST, x: 0.5, y: 3 },
    ]);
    doneToast();
    expect(onError).not.toHaveBeenCalled();
    expect(onClearError).toHaveBeenCalled();
  });

  it('нечего связывать: тост и никаких PATCH, диалог не открывается', async () => {
    seedWorld({
      west: [{ id: 'po_0000000001', targetSceneId: MIDDLE, x: 7.5, y: 3 }],
      middle: [
        MANUAL,
        { id: 'po_0000000002', targetSceneId: WEST, x: 0.5, y: 3 },
      ],
    });
    const { library, onError } = mount();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith({
        title: 'scenes.doorLinksNothing',
        description: 'scenes.doorLinksNothingDesc',
      }),
    );
    expect(screen.queryByTestId('door-links-dialog')).toBeNull();
    expect(library.saveScenePortals).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it('ошибка PATCH: показывает ошибку, уже созданное остаётся, повтор доводит', async () => {
    seedWorld({});
    const { library, onPortalsSaved, onError, onClearError } = mount({
      failAt: 3,
    });
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    expect(screen.getAllByTestId('door-link-pair')).toHaveLength(2);

    // Третий PATCH (Middle → East) падает: West↔Middle уже сохранены.
    fireEvent.click(screen.getByTestId('door-link-confirm'));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('door-links-dialog')).toBeNull();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(3);
    expect(library.reportError).toHaveBeenCalledWith(expect.any(Error), {
      canvas: { cols: 48, rows: 32 },
      locationName: 'Flooded crypt',
    });
    expect(onError).toHaveBeenCalledWith({
      key: 'scenes.layoutErrorGeneric',
    });
    expect(state.toast).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.doorLinksFailed',
      description: 'scenes.doorLinksPartial',
    });
    expect(onPortalsSaved).toHaveBeenCalledTimes(2);
    expect(state.records.get(WEST)?.portals).toHaveLength(1);
    expect(state.records.get(MIDDLE)?.portals).toHaveLength(1);
    expect(state.records.get(EAST)?.portals ?? []).toEqual([]);

    // Повтор: West–Middle уже связан, Middle–East ещё нет.
    state.toast.mockClear();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    const pairs = screen.getAllByTestId('door-link-pair');
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toHaveAttribute('data-source-scene-id', MIDDLE);
    expect(pairs[0]).toHaveAttribute('data-target-scene-id', EAST);
    const skips = screen.getAllByTestId('door-link-skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]).toHaveAttribute('data-reason', 'already-linked');
    expect(skips[0]).toHaveAttribute('data-source-scene-id', WEST);

    fireEvent.click(confirmButton());
    await dialogClosed();
    expect(library.saveScenePortals).toHaveBeenCalledTimes(5);
    doneToast();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onClearError).toHaveBeenCalledTimes(4);
    // Итог: оба взаимных перехода на месте, Middle хранит оба портала.
    const middlePortals = state.records.get(MIDDLE)?.portals ?? [];
    expect(middlePortals).toHaveLength(2);
    expect(middlePortals.map((portal) => portal.targetSceneId).sort()).toEqual(
      [WEST, EAST].sort(),
    );
    expect(state.records.get(WEST)?.portals).toHaveLength(1);
    expect(state.records.get(EAST)?.portals).toHaveLength(1);
  });

  it('во время применения кнопки заблокированы, диалог не закрывается', async () => {
    seedWorld({});
    const { library } = mount();
    const pending: Array<() => void> = [];
    library.saveScenePortals.mockImplementation(
      (sceneId: string, portals: ScenePortal[]) =>
        new Promise((resolve) => {
          pending.push(() => {
            const current = state.records.get(sceneId)!;
            const saved: SceneRecord = {
              ...current,
              portals: portals.map((portal) => ({ ...portal })),
            };
            state.records.set(sceneId, saved);
            resolve(saved);
          });
        }),
    );
    fireEvent.click(screen.getByTestId('location-link-doors'));
    await screen.findByTestId('door-links-dialog');
    fireEvent.click(confirmButton());
    await waitFor(() => expect(pending).toHaveLength(1));

    expect(confirmButton()).toBeDisabled();
    expect(confirmButton()).toHaveTextContent('scenes.doorLinksApplying');
    expect(screen.getByTestId('door-link-cancel')).toBeDisabled();
    expect(screen.getByTestId('location-link-doors')).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('door-links-dialog')).toBeInTheDocument();

    // Две пары дают четыре последовательных PATCH: W→M, M→W, M→E, E→M.
    for (let index = 0; index < 4; index += 1) {
      await waitFor(() => expect(pending.length).toBeGreaterThan(index));
      pending[index]();
    }
    await dialogClosed();
    doneToast();
  });

  it('меньше двух сцен: кнопка недоступна и записи не читаются', () => {
    const { library } = mount({ scenes: [SUMMARIES[0]] });
    expect(screen.getByTestId('location-link-doors')).toBeDisabled();
    fireEvent.click(screen.getByTestId('location-link-doors'));
    expect(state.fetchSceneRecord).not.toHaveBeenCalled();
    expect(library.saveScenePortals).not.toHaveBeenCalled();
  });
});
