import { createElement } from 'react';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';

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

import { location as makeLocation } from './layout-fixtures';
import { makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: DOOR LINKS UI HARNESS ──────────────────────────────────────
 * Общая обвязка jsdom-тестов авто-связи дверей: in-memory «сервер» сцен с
 * управляемыми PATCH-ошибками, моки `fetchSceneRecord`/тоста/переводов и
 * `mount` контроллера. Моки объявлены здесь, потому что `vi.mock` поднимается
 * только в модуле, где вызван; тесты импортируют этот харнесс первым и
 * получают уже замоканные хуки.
 * Сценарий-фикстура: West room, Middle hall, East room в ряд; ручной переход
 * Middle→East с подписью стоит в точке правой двери Middle и не должен
 * считаться авто-порталом.
 */

export const PARTY = 'p_AAAAAAAAAA';
export const WEST = 'sc_AAAAAAAAAA';
export const MIDDLE = 'sc_BBBBBBBBBB';
export const EAST = 'sc_CCCCCCCCCC';
export const T = '2026-12-18T00:00:00.000Z';
export const GRID: SceneGrid = { cols: 8, rows: 6, unit: 'ft', size: 5 };
export const PORTAL_ID = /^po_[0-9A-HJKMNP-TV-Z]{10}$/;

function door(x: number): SceneShapePrimitive {
  const rect = makeRect(GRID, { x, y: 2 }, { x: x + 1, y: 4 }, 'door');
  if (!rect) throw new Error('дверь не создана');
  return rect;
}

export const RIGHT_DOOR = door(7);
export const LEFT_DOOR = door(0);
export const MANUAL: ScenePortal = {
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

export const LOCATION = makeLocation({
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
export const SUMMARIES = [
  summary(WEST, 'West room'),
  summary(MIDDLE, 'Middle hall'),
  summary(EAST, 'East room'),
];

export const doorLinksUiState = {
  records: new Map<string, SceneRecord | null>(),
  fetchSceneRecord: vi.fn(),
  toast: vi.fn(),
};

vi.mock('@/components/scene/scene-client', () => ({
  fetchSceneRecord: (partyId: string, sceneId: string) =>
    doorLinksUiState.fetchSceneRecord(partyId, sceneId),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: doorLinksUiState.toast, dismiss: vi.fn() }),
}));
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

function makeLibrary(failAt?: number) {
  let calls = 0;
  const saveScenePortals = vi.fn(
    async (sceneId: string, portals: ScenePortal[]) => {
      calls += 1;
      if (calls === failAt) throw new Error('boom');
      const current = doorLinksUiState.records.get(sceneId);
      if (!current) throw new Error(`нет записи ${sceneId}`);
      const saved: SceneRecord = {
        ...current,
        portals: portals.map((portal) => ({ ...portal })),
      };
      doorLinksUiState.records.set(sceneId, saved);
      return saved;
    },
  );
  const reportError = vi.fn(() => ({
    key: 'scenes.layoutErrorGeneric' as const,
  }));
  return { saveScenePortals, reportError };
}

export function mount(
  options: { failAt?: number; scenes?: SceneSummaryView[] } = {},
) {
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

export function seedWorld(portals: {
  west?: ScenePortal[];
  middle?: ScenePortal[];
  east?: ScenePortal[];
}) {
  doorLinksUiState.records = new Map<string, SceneRecord | null>([
    [WEST, record(WEST, 'West room', [RIGHT_DOOR], portals.west)],
    [
      MIDDLE,
      record(MIDDLE, 'Middle hall', [LEFT_DOOR, RIGHT_DOOR], portals.middle),
    ],
    [EAST, record(EAST, 'East room', [LEFT_DOOR], portals.east)],
  ]);
  doorLinksUiState.fetchSceneRecord.mockImplementation(
    async (_partyId: string, sceneId: string) =>
      doorLinksUiState.records.get(sceneId) ?? null,
  );
}

/** Сброс шпионов и мира по умолчанию: ручной переход Middle→East на месте. */
export function resetDoorLinksUi(): void {
  doorLinksUiState.fetchSceneRecord.mockReset();
  doorLinksUiState.toast.mockReset();
  seedWorld({ middle: [MANUAL] });
}

/**
 * Сценарий «нечего связывать»: запуск действия даёт тост `doorLinksNothing`,
 * диалог не открывается, PATCH и ошибок нет.
 */
export async function expectNothingToLink(
  portals?: Parameters<typeof seedWorld>[0],
): Promise<void> {
  if (portals) seedWorld(portals);
  const { library, onError } = mount();
  fireEvent.click(screen.getByTestId('location-link-doors'));
  await waitFor(() =>
    expect(doorLinksUiState.toast).toHaveBeenCalledWith({
      title: 'scenes.doorLinksNothing',
      description: 'scenes.doorLinksNothingDesc',
    }),
  );
  expect(screen.queryByTestId('door-links-dialog')).toBeNull();
  expect(library.saveScenePortals).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
}
