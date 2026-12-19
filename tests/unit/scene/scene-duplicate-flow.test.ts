// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSceneSceneActions } from '@/components/parties/use-scene-scene-actions';
import { type SceneRecord } from '@/lib/scene';

import {
  ACTION_PARTY,
  actionList,
  createActionServer,
  CREATED_SCENE_ID,
  createLibraryStub,
  expectDestructiveToast,
  expectFailedCreationCleanup,
  expectSceneOpenedAfterPlacementFailure,
  installActionFetch,
  type ActionServer,
  type LocationSeed,
} from '@tests/support/scene-actions-harness';
import {
  G5_IDS,
  G5_TOKENS,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';
import { languageWrapper, toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);

/**
 * Дублирование сцены (G5.3), сценарий контроллера: `GET` источника → план
 * ядра (новые id, без порталов, инициатива ремаплена) → `POST` настроек →
 * `PATCH` содержимого → размещение в ту же локацию/главу → открытие копии.
 * Проверяются сохранение ссылок своей таблицы, отказ без места/лимита,
 * откат копии при сбое PATCH и тосты ошибок.
 */

afterEach(() => {
  cleanup();
  toastMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const COPY_NAME = 'Layers workshop (copy)';

const WIDE_HALL: LocationSeed = {
  id: G5_IDS.location,
  name: 'Wide hall',
  cols: 48,
  rows: 32,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  scenes: [{ sceneId: G5_IDS.scene, x: 0, y: 0 }],
};

function locationSource(): SceneRecord {
  return g5LayersScene({
    locationId: G5_IDS.location,
    portals: [
      { id: G5_IDS.portal, targetSceneId: 'sc_AAAA000002', x: 2, y: 2 },
    ],
    initiative: {
      enabled: true,
      round: 2,
      turnTokenId: G5_IDS.pcToken,
      entries: [
        { tokenId: G5_IDS.pcToken, value: 18 },
        { tokenId: G5_IDS.enemyToken, value: 9 },
      ],
    },
    tokens: G5_TOKENS.map((token) =>
      token.id === G5_IDS.pcToken
        ? { ...token, memberId: 'm_AAAA000001', characterId: 'char_a' }
        : token,
    ),
  });
}

function setup(
  options: {
    scenes?: SceneRecord[];
    locations?: LocationSeed[];
    readOnly?: boolean;
  } = {},
) {
  const server: ActionServer = createActionServer({
    scenes: options.scenes ?? [locationSource()],
    locations: options.locations ?? [WIDE_HALL],
  });
  installActionFetch(server);
  const stub = createLibraryStub(server);
  const list = actionList(server);
  const openSceneEditor = vi.fn();
  const loadList = vi.fn(async () => undefined);
  const { result } = renderHook(
    () =>
      useSceneSceneActions({
        partyId: ACTION_PARTY,
        readOnly: options.readOnly ?? false,
        list,
        createContext: { kind: 'none' },
        library: stub.library,
        openSceneEditor,
        loadList,
      }),
    { wrapper: languageWrapper },
  );
  return { server, stub, openSceneEditor, loadList, result };
}

const calls = (server: ActionServer, method: string) =>
  server.calls.filter((call) => call.method === method);

describe('дублирование сцены: успешный путь', () => {
  it('дубликат сцены в локации: те же локация/настройки, без порталов, инициатива ремаплена', async () => {
    const { server, stub, openSceneEditor, loadList, result } = setup();
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(true);
    expect(calls(server, 'GET')).toHaveLength(1);
    const post = calls(server, 'POST')[0];
    expect(post.body).toEqual({
      name: COPY_NAME,
      grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'soft',
    });
    const patch = calls(server, 'PATCH')[0];
    expect(patch.ifMatch).toBe('"1"');
    const primitives = patch.body.primitives as Array<Record<string, unknown>>;
    const tokens = patch.body.tokens as Array<Record<string, unknown>>;
    expect(primitives).toHaveLength(5);
    expect(tokens).toHaveLength(3);
    expect(primitives.map((item) => item.id)).not.toContain(G5_IDS.floor);
    expect(tokens.map((item) => item.id)).not.toContain(G5_IDS.pcToken);
    // Своя таблица: привязка PC к листу/участнику сохраняется.
    const pc = tokens.find((token) => token.label === 'Mira')!;
    expect(pc).toMatchObject({
      kind: 'pc',
      memberId: 'm_AAAA000001',
      characterId: 'char_a',
    });
    // Инициатива указывает на новые id токенов, ход — на новую Mira.
    const initiative = patch.body.initiative as {
      enabled: boolean;
      round: number;
      turnTokenId: string | null;
      entries: Array<{ tokenId: string; value: number }>;
    };
    expect(initiative.enabled).toBe(true);
    expect(initiative.round).toBe(2);
    expect(initiative.turnTokenId).toBe(pc.id);
    expect(initiative.entries).toEqual([
      { tokenId: pc.id, value: 18 },
      {
        tokenId: tokens.find((token) => token.label === 'Raider')!.id,
        value: 9,
      },
    ]);
    expect(patch.body).not.toHaveProperty('portals');
    expect(patch.body).not.toHaveProperty('name');
    // Та же локация: копия поставлена в свободную клетку рядом.
    expect(stub.placements).toHaveLength(1);
    expect(stub.placements[0].sceneId).toBe(CREATED_SCENE_ID);
    expect(stub.placements[0].target).toMatchObject({
      kind: 'location',
      locationId: G5_IDS.location,
    });
    expect(server.locations[0].scenes).toHaveLength(2);
    expect(server.scenes.get(CREATED_SCENE_ID)?.locationId).toBe(
      G5_IDS.location,
    );
    expect(stub.refresh).toHaveBeenCalledTimes(1);
    expect(openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
    expect(loadList).not.toHaveBeenCalled();
    expect(toastMock).toHaveBeenCalledWith({
      title: `Scene duplicated: “${COPY_NAME}”`,
    });
  });

  it('одиночная сцена в главе остаётся в той же главе', async () => {
    const { server, stub, openSceneEditor, result } = setup({
      scenes: [g5LayersScene({ chapterId: G5_IDS.chapter })],
      locations: [],
    });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(true);
    expect(stub.placements).toEqual([
      {
        sceneId: CREATED_SCENE_ID,
        target: { kind: 'chapter', chapterId: G5_IDS.chapter },
      },
    ]);
    expect(server.scenes.get(CREATED_SCENE_ID)?.chapterId).toBe(G5_IDS.chapter);
    expect(openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
  });

  it('сцена без родителя копируется без размещения', async () => {
    const { server, stub, openSceneEditor, result } = setup({
      scenes: [g5LayersScene({ chapterId: undefined })],
      locations: [],
    });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(true);
    expect(stub.placements).toHaveLength(0);
    expect(calls(server, 'PUT')).toHaveLength(0);
    expect(server.scenes.get(CREATED_SCENE_ID)?.chapterId).toBeUndefined();
    expect(server.scenes.get(CREATED_SCENE_ID)?.locationId).toBeUndefined();
    expect(openSceneEditor).toHaveBeenCalledWith(CREATED_SCENE_ID);
  });
});

describe('дублирование сцены: отказы и тосты', () => {
  it('нет свободного места в локации — тост, копия не создаётся', async () => {
    const fullLocation: LocationSeed = {
      ...WIDE_HALL,
      cols: 16,
      rows: 12,
    };
    const source = g5LayersScene({ locationId: G5_IDS.location });
    const { server, openSceneEditor, result } = setup({
      scenes: [source],
      locations: [fullLocation],
    });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(false);
    expect(calls(server, 'POST')).toHaveLength(0);
    expect(openSceneEditor).not.toHaveBeenCalled();
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title:
        'No free space on the location canvas for this scene. Move or shrink a scene, or enlarge the canvas.',
    });
  });

  it('лимит 20 сцен в локации — тост до создания', async () => {
    const scenes = Array.from({ length: 20 }, (_, index) => ({
      sceneId: `sc_AAAA${String(index).padStart(6, '0')}`,
      x: 0,
      y: 0,
    }));
    const { server, result } = setup({
      scenes: [locationSource()],
      locations: [{ ...WIDE_HALL, scenes }],
    });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(false);
    expect(calls(server, 'POST')).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'A location holds at most 20 scenes.',
    });
  });

  it('источник не найден — тост и ни одного POST', async () => {
    const { server, result } = setup();
    const created = await result.current.duplicateScene('sc_AAAA999999');
    expect(created).toBe(false);
    expect(calls(server, 'POST')).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title:
        'The item was not found: it may have been deleted in another window. The list has been refreshed.',
    });
  });

  it('невалидный источник (polygon из двух точек) — отказ плана без сети', async () => {
    const broken = g5LayersScene({
      chapterId: G5_IDS.chapter,
      primitives: [
        {
          id: 'sp_AAAA000001',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [
            { x: 1, y: 1 },
            { x: 2, y: 2 },
          ],
        },
      ],
    });
    const { server, result } = setup({ scenes: [broken], locations: [] });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(false);
    expect(calls(server, 'POST')).toHaveLength(0);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title:
        'This scene cannot be duplicated: its content is not valid for a copy.',
    });
  });

  it('сбой POST: тост, список перечитан, копия не открыта', async () => {
    const { server, openSceneEditor, loadList, result } = setup();
    server.failures.post = true;
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(false);
    expect(calls(server, 'PATCH')).toHaveLength(0);
    expect(openSceneEditor).not.toHaveBeenCalled();
    expect(loadList).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'Could not save the scene.',
      description: 'Could not save the changes. Try again.',
    });
  });

  it('сбой PATCH содержимого: копия удаляется, тост, список перечитан', async () => {
    const { server, stub, openSceneEditor, loadList, result } = setup();
    server.failures.patch = true;
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expectFailedCreationCleanup(
      {
        server,
        stub,
        openSceneEditor,
        loadList,
        created,
      },
      'Could not duplicate the scene. The copy was not created.',
      { patch: false },
    );
  });

  it('копия создана, но разместить не удалось: копия не теряется и открывается', async () => {
    const { server, openSceneEditor, loadList, result } = setup();
    server.failures.put = true;
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expectSceneOpenedAfterPlacementFailure(created, {
      server,
      openSceneEditor,
      loadList,
    });
    expectDestructiveToast('Could not save the scene.');
  });

  it('readOnly ничего не дублирует', async () => {
    const { server, result } = setup({ readOnly: true });
    const created = await result.current.duplicateScene(G5_IDS.scene);
    expect(created).toBe(false);
    expect(server.calls).toHaveLength(0);
  });
});
